/**
 * suivi.ts — COMPTEURS, EXCLUSIONS, CACHE ET LIMITE PAR UTILISATEUR (côté serveur)
 * =================================================================================
 *
 * Pour chaque modèle : requêtes et tokens du jour, erreurs récentes, et « exclusion »
 * (fournisseur épuisé pendant 10 minutes, ou jusqu'au renouvellement du quota du jour).
 * Les données vont dans stockage.ts (Upstash Redis si configuré, sinon mémoire).
 */

import "server-only";
import { createHash } from "node:crypto";
import { reinitialiserStockage, stockage } from "./stockage";
import { FOURNISSEURS, fournisseurDe, MODELES, REGLAGES, type Fournisseur, type Modele, type Tache } from "./config";

const P = "oss:"; // préfixe de toutes les clés
const JOUR_S = 3 * 24 * 3600;

/** « Jour » d'un fournisseur : change à son heure de renouvellement (UTC) */
export function jourDe(f: Fournisseur, maintenant = Date.now()): string {
  return new Date(maintenant - f.renouvellementUTC * 3600_000).toISOString().slice(0, 10);
}

/** Prochain renouvellement du quota du jour (horodatage) */
export function prochainRenouvellement(f: Fournisseur, maintenant = Date.now()): number {
  const d = new Date(maintenant);
  const r = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), f.renouvellementUTC, 5);
  return r > maintenant ? r : r + 24 * 3600_000;
}

/**
 * Une exclusion touche tout le fournisseur (quota ou crédit partagés entre ses modèles : OpenRouter, NVIDIA)
 * ou un seul modèle (lenteur, surcharge, réponse invalide, ou quotas propres à chaque modèle : Groq, Gemini).
 */
export type NiveauExclusion = "fournisseur" | "modele";
export const QUOTA_PARTAGE = ["openrouter", "nvidia"];
const cleExclusion = (m: Modele, niveau: NiveauExclusion) => (niveau === "fournisseur" ? `f:${m.fournisseur}` : `m:${m.cle}`);

export type EtatModele = {
  exclusJusqua?: number;
  raison?: string;
  requetes: number;
  tokens: number;
  erreurs: number;
  requetesFournisseur: number;
  idsIntrouvables: string[];
};

/** État de plusieurs modèles en une seule lecture */
export async function etatsModeles(liste: Modele[]): Promise<Map<string, EtatModele>> {
  const cles: string[] = [];
  for (const m of liste) {
    const f = fournisseurDe(m);
    const j = jourDe(f);
    cles.push(`${P}ex:${cleExclusion(m, "fournisseur")}`, `${P}ex:${cleExclusion(m, "modele")}`, `${P}j:${j}:${m.cle}:req`, `${P}j:${j}:${m.cle}:tok`, `${P}j:${j}:${m.cle}:err`, `${P}jf:${j}:${f.id}:req`, ...m.ids.map((id) => `${P}nf:${m.cle}:${id}`));
  }
  const valeurs = await stockage().mget(cles);
  const res = new Map<string, EtatModele>();
  let i = 0;
  for (const m of liste) {
    const exclusions = [valeurs[i++], valeurs[i++]];
    const e: EtatModele = { requetes: Number(valeurs[i++] ?? 0), tokens: Number(valeurs[i++] ?? 0), erreurs: Number(valeurs[i++] ?? 0), requetesFournisseur: Number(valeurs[i++] ?? 0), idsIntrouvables: [] };
    for (const id of m.ids) if (valeurs[i++]) e.idsIntrouvables.push(id);
    for (const ex of exclusions) {
      if (!ex) continue;
      try {
        const x = JSON.parse(ex) as { jusqua: number; raison: string };
        if (x.jusqua > Date.now() && x.jusqua > (e.exclusJusqua ?? 0)) {
          e.exclusJusqua = x.jusqua;
          e.raison = x.raison;
        }
      } catch {
        /* valeur abîmée : ignorée */
      }
    }
    res.set(m.cle, e);
  }
  return res;
}

/** Met un fournisseur (ou un modèle) de côté jusqu'à `jusqua` */
export async function exclure(m: Modele, jusqua: number, raison: string, niveau: NiveauExclusion = "modele") {
  await stockage().set(`${P}ex:${cleExclusion(m, niveau)}`, JSON.stringify({ jusqua, raison }), Math.max(1, (jusqua - Date.now()) / 1000));
}

/**
 * Échecs passagers d'affilée (délai, surcharge, réponse invalide) : un modèle n'est mis de côté
 * qu'au 2e échec consécutif. Le compteur est remis à zéro à la première réponse correcte.
 */
export async function noterEchecPassager(m: Modele): Promise<number> {
  return stockage().incrby(`${P}ec:${m.cle}`, 1, 3600);
}
export async function effacerEchecs(m: Modele) {
  await stockage().set(`${P}ec:${m.cle}`, "0", 60);
}

/** Retient qu'un identifiant de modèle n'existe pas (24 h) */
export async function noterIntrouvable(m: Modele, id: string) {
  await stockage().set(`${P}nf:${m.cle}:${id}`, "1", 24 * 3600);
}

// --- fenêtres d'une minute (en mémoire : suffisant pour éviter les rafales)
const minute = new Map<string, { t: number; tokens: number }[]>();
function fenetre(cle: string) {
  const l = (minute.get(cle) ?? []).filter((x) => x.t > Date.now() - 60_000);
  minute.set(cle, l);
  return l;
}

/** Tests uniquement : oublie toutes les exclusions, compteurs et fenêtres d'une minute */
export function reinitialiserSuivi() {
  minute.clear();
  reinitialiserStockage();
}

/** Le modèle peut-il recevoir une requête de `tokens` tokens maintenant ? Sinon, pourquoi. */
export function placeDansLaMinute(m: Modele, tokens: number): string | null {
  const f = fournisseurDe(m);
  if (f.requetesParMinute && fenetre(`f:${f.id}`).length >= f.requetesParMinute) return `${f.requetesParMinute} requêtes/minute atteintes`;
  const lm = fenetre(`m:${m.cle}`);
  if (m.requetesParMinute && lm.length >= m.requetesParMinute) return `${m.requetesParMinute} requêtes/minute atteintes`;
  if (m.tokensParMinute && lm.reduce((s, x) => s + x.tokens, 0) + tokens > m.tokensParMinute) return `${m.tokensParMinute} tokens/minute atteints`;
  return null;
}

/** Quota du jour déjà atteint d'après nos compteurs ? */
export function quotaJourAtteint(m: Modele, e: EtatModele, tokens: number): boolean {
  const f = fournisseurDe(m);
  if (f.requetesParJour && e.requetesFournisseur >= f.requetesParJour) return true;
  if (m.requetesParJour && e.requetes >= m.requetesParJour) return true;
  if (m.tokensParJour && e.tokens + tokens > m.tokensParJour) return true;
  return false;
}

/** Une requête part : on la compte tout de suite (fenêtre d'une minute) */
export function noterDepart(m: Modele, tokens: number) {
  const f = fournisseurDe(m);
  fenetre(`f:${f.id}`).push({ t: Date.now(), tokens });
  fenetre(`m:${m.cle}`).push({ t: Date.now(), tokens });
}

export type InfoIA = { fournisseur: string; modele: string; id: string };

/** Réponse obtenue : compteurs du jour + « dernière réponse » */
export async function noterSucces(m: Modele, id: string, tokens: number, tache: Tache) {
  const f = fournisseurDe(m);
  const j = jourDe(f);
  const s = stockage();
  await Promise.all([
    s.incrby(`${P}j:${j}:${m.cle}:req`, 1, JOUR_S),
    s.incrby(`${P}j:${j}:${m.cle}:tok`, tokens, JOUR_S),
    s.incrby(`${P}jf:${j}:${f.id}:req`, 1, JOUR_S),
    s.set(`${P}der`, JSON.stringify({ t: Date.now(), tache, fournisseur: f.nom, modele: m.nom, id }), JOUR_S),
  ]);
}

/** Erreur : compteur du jour + liste des erreurs récentes */
export async function noterErreur(m: Modele, id: string, code: string, message: string, compterRequete: boolean) {
  const f = fournisseurDe(m);
  const j = jourDe(f);
  const s = stockage();
  // le message ne contient jamais de clé (ce sont les textes d'erreur des fournisseurs)
  await Promise.all([
    s.incrby(`${P}j:${j}:${m.cle}:err`, 1, JOUR_S),
    ...(compterRequete ? [s.incrby(`${P}j:${j}:${m.cle}:req`, 1, JOUR_S), s.incrby(`${P}jf:${j}:${f.id}:req`, 1, JOUR_S)] : []),
    s.lpush(`${P}err`, JSON.stringify({ t: Date.now(), fournisseur: f.nom, modele: m.nom, id, code, message: message.slice(0, 200) }), 20, JOUR_S),
  ]);
}

// --- cache des réponses
const hash = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 32);
export const cleCache = (tache: Tache, consigne: string, message: string) => `${P}cache:${tache}:${hash(consigne + "\u0000" + message)}`;

export async function lireCache(cle: string): Promise<{ texte: string; ia: InfoIA } | null> {
  const [v] = await stockage().mget([cle]);
  if (!v) return null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}
export async function ecrireCache(cle: string, texte: string, ia: InfoIA) {
  if (texte.length > 200_000) return;
  await stockage().set(cle, JSON.stringify({ texte, ia }), REGLAGES.cacheSecondes);
}

// --- limite douce par utilisateur (adresse IP anonymisée)
export async function compterUtilisateur(utilisateur: string, tache: Tache): Promise<{ ok: boolean; compte: number; limite: number }> {
  const limite = REGLAGES.limiteParJour[tache];
  const jour = new Date().toISOString().slice(0, 10);
  const compte = await stockage().incrby(`${P}u:${jour}:${hash(utilisateur)}:${tache}`, 1, 2 * 24 * 3600);
  return { ok: compte <= limite, compte, limite };
}

/** Identifie l'utilisateur par son adresse IP (jamais stockée en clair) */
export function utilisateurDe(requete: Request): string {
  return requete.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || requete.headers.get("x-real-ip") || "inconnu";
}

// --- page « État des IA »
export async function rapportEtat() {
  const etats = await etatsModeles(MODELES);
  const s = stockage();
  const [der] = await s.mget([`${P}der`]);
  const erreurs = (await s.lrange(`${P}err`, 15)).map((e) => {
    try {
      return JSON.parse(e);
    } catch {
      return null;
    }
  }).filter(Boolean);
  return {
    stockage: s.nom,
    stockageOk: await s.verifier(),
    fournisseurs: FOURNISSEURS.map((f) => ({
      id: f.id,
      nom: f.nom,
      cle: Boolean(process.env[f.cle]),
      remarque: f.remarque,
      requetesParJour: f.requetesParJour,
      requetesParMinute: f.requetesParMinute,
      modeles: MODELES.filter((m) => m.fournisseur === f.id).map((m) => {
        const e = etats.get(m.cle)!;
        return {
          cle: m.cle,
          nom: m.nom,
          ids: m.ids,
          idsIntrouvables: e.idsIntrouvables,
          requetes: e.requetes,
          tokens: e.tokens,
          erreurs: e.erreurs,
          exclusJusqua: e.exclusJusqua,
          raison: e.raison,
          limites: { requetesParJour: m.requetesParJour, tokensParJour: m.tokensParJour, tokensParMinute: m.tokensParMinute, simultanees: m.simultanees },
        };
      }),
    })),
    derniere: der ? JSON.parse(der) : null,
    erreurs,
  };
}
