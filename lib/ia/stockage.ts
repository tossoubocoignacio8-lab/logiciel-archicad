/**
 * stockage.ts — OÙ SONT GARDÉS LES COMPTEURS DES IA (côté serveur)
 * ================================================================
 *
 *   - Si une base Upstash Redis est reliée au projet Vercel (offre gratuite, sans carte bancaire),
 *     ses variables UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN (ou KV_REST_API_URL /
 *     KV_REST_API_TOKEN) sont utilisées : les compteurs sont partagés et survivent aux redémarrages.
 *   - Sinon : stockage en mémoire (compteurs propres à chaque instance du serveur, remis à zéro
 *     quand Vercel l'arrête). L'application fonctionne pareil, le suivi est seulement moins précis.
 *
 * Aucune bibliothèque : l'API REST d'Upstash s'appelle avec fetch().
 */

import "server-only";

export interface Stockage {
  nom: string;
  /** La base répond-elle ? (toujours vrai pour la mémoire) */
  verifier(): Promise<boolean>;
  mget(cles: string[]): Promise<(string | null)[]>;
  set(cle: string, valeur: string, ttlSecondes: number): Promise<void>;
  incrby(cle: string, n: number, ttlSecondes: number): Promise<number>;
  lpush(cle: string, valeur: string, garder: number, ttlSecondes: number): Promise<void>;
  lrange(cle: string, n: number): Promise<string[]>;
}

// ---------------------------------------------------------------------------
// En mémoire
// ---------------------------------------------------------------------------

class Memoire implements Stockage {
  nom = "mémoire du serveur";
  async verifier() {
    return true;
  }
  private valeurs = new Map<string, { v: string | string[]; fin: number }>();
  private lire(cle: string) {
    const e = this.valeurs.get(cle);
    if (!e) return undefined;
    if (e.fin < Date.now()) {
      this.valeurs.delete(cle);
      return undefined;
    }
    return e;
  }
  private nettoyer() {
    if (this.valeurs.size < 5000) return;
    for (const [k, e] of this.valeurs) if (e.fin < Date.now()) this.valeurs.delete(k);
  }
  async mget(cles: string[]) {
    return cles.map((c) => {
      const e = this.lire(c);
      return e && typeof e.v === "string" ? e.v : null;
    });
  }
  async set(cle: string, valeur: string, ttl: number) {
    this.nettoyer();
    this.valeurs.set(cle, { v: valeur, fin: Date.now() + ttl * 1000 });
  }
  async incrby(cle: string, n: number, ttl: number) {
    const e = this.lire(cle);
    const v = (e && typeof e.v === "string" ? Number(e.v) : 0) + n;
    this.valeurs.set(cle, { v: String(v), fin: e?.fin ?? Date.now() + ttl * 1000 });
    return v;
  }
  async lpush(cle: string, valeur: string, garder: number, ttl: number) {
    const e = this.lire(cle);
    const l = [valeur, ...(e && Array.isArray(e.v) ? e.v : [])].slice(0, garder);
    this.valeurs.set(cle, { v: l, fin: Date.now() + ttl * 1000 });
  }
  async lrange(cle: string, n: number) {
    const e = this.lire(cle);
    return e && Array.isArray(e.v) ? e.v.slice(0, n) : [];
  }
}

// ---------------------------------------------------------------------------
// Upstash Redis (API REST)
// ---------------------------------------------------------------------------

class Upstash implements Stockage {
  nom = "Upstash Redis";
  constructor(
    private url: string,
    private jeton: string,
    private secours: Memoire,
  ) {}
  private async pipeline(commandes: (string | number)[][]): Promise<unknown[]> {
    const rep = await fetch(`${this.url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.jeton}`, "content-type": "application/json" },
      body: JSON.stringify(commandes),
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
    if (!rep.ok) throw new Error(`Upstash ${rep.status}`);
    return ((await rep.json()) as { result: unknown }[]).map((r) => r.result);
  }
  async verifier() {
    try {
      const [r] = await this.pipeline([["PING"]]);
      return r === "PONG";
    } catch {
      return false;
    }
  }
  async mget(cles: string[]) {
    if (!cles.length) return [];
    try {
      const [r] = await this.pipeline([["MGET", ...cles]]);
      return (r as (string | null)[]) ?? cles.map(() => null);
    } catch {
      return this.secours.mget(cles);
    }
  }
  async set(cle: string, valeur: string, ttl: number) {
    await this.secours.set(cle, valeur, ttl);
    await this.pipeline([["SET", cle, valeur, "EX", Math.max(1, Math.round(ttl))]]).catch(() => undefined);
  }
  async incrby(cle: string, n: number, ttl: number) {
    try {
      const [v] = await this.pipeline([["INCRBY", cle, n], ["EXPIRE", cle, Math.round(ttl)]]);
      return Number(v);
    } catch {
      return this.secours.incrby(cle, n, ttl);
    }
  }
  async lpush(cle: string, valeur: string, garder: number, ttl: number) {
    await this.pipeline([["LPUSH", cle, valeur], ["LTRIM", cle, 0, garder - 1], ["EXPIRE", cle, Math.round(ttl)]]).catch(() => this.secours.lpush(cle, valeur, garder, ttl));
  }
  async lrange(cle: string, n: number) {
    try {
      const [r] = await this.pipeline([["LRANGE", cle, 0, n - 1]]);
      return (r as string[]) ?? [];
    } catch {
      return this.secours.lrange(cle, n);
    }
  }
}

let instance: Stockage | null = null;

export function stockage(): Stockage {
  if (instance) return instance;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const jeton = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  instance = url && jeton ? new Upstash(url, jeton, new Memoire()) : new Memoire();
  return instance;
}

/** Pour les tests : repart d'un stockage vide */
export function reinitialiserStockage() {
  instance = null;
}
