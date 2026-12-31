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
import { lireControles, lireSantes, SANTE } from "./sante";
import { FOURNISSEURS, fournisseurDe, MODELES, REGLAGES, ROUTES, type Fournisseur, type Modele, type Tache } from "./config";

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
  /** quota du jour réel annoncé par le fournisseur (réponse 429), s'il a été relevé */
  quotaReel?: number;
};

/** État de plusieurs modèles en une seule lecture */
export async function etatsModeles(liste: Modele[]): Promise<Map<string, EtatModele>> {
  const cles: string[] = [];
  for (const m of liste) {
    const f = fournisseurDe(m);
    const j = jourDe(f);
    cles.push(`${P}ex:${cleExclusion(m, "fournisseur")}`, `${P}ex:${cleExclusion(m, "modele")}`, `${P}j:${j}:${m.cle}:req`, `${P}j:${j}:${m.cle}:tok`, `${P}j:${j}:${m.cle}:err`, `${P}jf:${j}:${f.id}:req`, `${P}q:${m.cle}:rpd`, ...m.ids.map((id) => `${P}nf:${m.cle}:${id}`));
  }
  const valeurs = await stockage().mget(cles);
  const res = new Map<string, EtatModele>();
  let i = 0;
  for (const m of liste) {
    const exclusions = [valeurs[i++], valeurs[i++]];
    const e: EtatModele = { requetes: Number(valeurs[i++] ?? 0), tokens: Number(valeurs[i++] ?? 0), erreurs: Number(valeurs[i++] ?? 0), requetesFournisseur: Number(valeurs[i++] ?? 0), idsIntrouvables: [] };
    const q = Number(valeurs[i++] ?? 0);
    if (q > 0) e.quotaReel = q;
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

/** Requêtes par jour du modèle : quota réel relevé chez le fournisseur, sinon celui de config.ts */
export const requetesParJourDe = (m: Modele, e?: Pick<EtatModele, "quotaReel">) => e?.quotaReel ?? m.requetesParJour;

/** Quota du jour déjà atteint d'après nos compteurs ? */
export function quotaJourAtteint(m: Modele, e: EtatModele, tokens: number): boolean {
  const f = fournisseurDe(m);
  if (f.requetesParJour && e.requetesFournisseur >= f.requetesParJour) return true;
  const rpd = requetesParJourDe(m, e);
  if (rpd && e.requetes >= rpd) return true;
  if (m.tokensParJour && e.tokens + tokens > m.tokensParJour) return true;
  return false;
}

/**
 * Part du quota du jour déjà consommée (0 à 1 ; la plus forte entre requêtes du modèle, tokens du modèle et
 * requêtes du fournisseur). 0 si aucune limite du jour n'est connue (NVIDIA, Z.ai).
 */
export function partBudget(m: Modele, e: EtatModele): number {
  const f = fournisseurDe(m);
  const rpd = requetesParJourDe(m, e);
  return Math.max(rpd ? e.requetes / rpd : 0, m.tokensParJour ? e.tokens / m.tokensParJour : 0, f.requetesParJour ? e.requetesFournisseur / f.requetesParJour : 0);
}

/** Quota du jour réel annoncé par le fournisseur (Gemini : « quotaValue » d'une réponse 429), gardé 30 jours */
export async function noterQuotaAnnonce(m: Modele, valeur: number) {
  if (valeur > 0 && valeur < 1_000_000) await stockage().set(`${P}q:${m.cle}:rpd`, String(valeur), 30 * 24 * 3600);
}

// --- journal quotidien de l'usage réel : requêtes par fournisseur et par tâche (30 jours)
const jourUTC = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const TACHES: Tache[] = ["conception", "retouche", "discussion", "meuble", "notice", "lecture-plan"];
/** Compte une requête envoyée à un fournisseur (ou servie par le cache : fournisseur « cache ») */
export async function noterJournal(fournisseur: string, tache: Tache) {
  await stockage().incrby(`${P}jr:${jourUTC()}:${fournisseur}:${tache}`, 1, (REGLAGES.joursJournal + 1) * 24 * 3600);
}
export type LigneJournal = { jour: string; parFournisseur: Record<string, Partial<Record<Tache, number>>>; total: number; /** contrôles de santé (comptés à part) */ controles: Record<string, number> };
/** Les `jours` derniers jours (le plus récent d'abord) */
export async function lireJournal(jours = REGLAGES.joursJournal): Promise<LigneJournal[]> {
  const fournisseurs = [...FOURNISSEURS.map((f) => f.id), "cache"];
  const dates = Array.from({ length: jours }, (_, k) => jourUTC(Date.now() - k * 24 * 3600_000));
  const cles: string[] = [];
  for (const d of dates) for (const f of fournisseurs) for (const t of TACHES) cles.push(`${P}jr:${d}:${f}:${t}`);
  const [v, controles] = await Promise.all([stockage().mget(cles), lireControles(dates, FOURNISSEURS.map((f) => f.id))]);
  let i = 0;
  return dates.map((jour) => {
    const parFournisseur: LigneJournal["parFournisseur"] = {};
    let total = 0;
    for (const f of fournisseurs)
      for (const t of TACHES) {
        const n = Number(v[i++] ?? 0);
        if (!n) continue;
        (parFournisseur[f] ??= {})[t] = n;
        if (f !== "cache") total += n;
      }
    return { jour, parFournisseur, total, controles: controles[jour] ?? {} };
  });
}

/**
 * Capacité restante aujourd'hui (approximative) : pour une tâche, somme des demandes encore possibles chez chaque
 * modèle de son relais (quota de requêtes et de tokens restants). Les modèles sans limite du jour connue (NVIDIA,
 * Z.ai) sont listés à part : ils ajoutent de la capacité, sans chiffre fiable.
 */
export function capaciteRestante(tache: Tache, etats: Map<string, EtatModele>, routes: string[]): { estime: number; sansLimite: string[]; detail: { modele: string; reste: number }[] } {
  let estime = 0;
  const sansLimite: string[] = [];
  const detail: { modele: string; reste: number }[] = [];
  const vusFournisseur = new Set<string>();
  for (const cle of routes) {
    const m = MODELES.find((x) => x.cle === cle);
    if (!m) continue;
    const f = fournisseurDe(m);
    if (!process.env[f.cle]) continue;
    const e = etats.get(m.cle);
    if (!e) continue;
    // exclu jusqu'au renouvellement du quota : rien aujourd'hui
    if (e.exclusJusqua && e.exclusJusqua >= prochainRenouvellement(f) - 60_000) continue;
    const restes: number[] = [];
    const rpd = requetesParJourDe(m, e);
    if (rpd) restes.push(rpd - e.requetes);
    if (m.tokensParJour) restes.push((m.tokensParJour - e.tokens) / REGLAGES.tokensParDemande[tache]);
    if (f.requetesParJour) {
      if (vusFournisseur.has(f.id)) continue; // quota partagé : compté une fois
      vusFournisseur.add(f.id);
      restes.push(f.requetesParJour - e.requetesFournisseur);
    }
    if (!restes.length) {
      sansLimite.push(`${f.nom} ${m.nom}`);
      continue;
    }
    const reste = Math.max(0, Math.floor(Math.min(...restes)));
    estime += reste;
    detail.push({ modele: `${f.nom} ${m.nom}`, reste });
  }
  return { estime, sansLimite, detail };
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
  const [etats, santes] = await Promise.all([etatsModeles(MODELES), lireSantes(MODELES)]);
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
          limites: { requetesParJour: requetesParJourDe(m, e), tokensParJour: m.tokensParJour, tokensParMinute: m.tokensParMinute, simultanees: m.simultanees },
          quotaReel: e.quotaReel,
          partBudget: Math.round(partBudget(m, e) * 100),
          sante: santes.get(m.cle) ?? null,
          dansLeRelais: Object.values(ROUTES).some((r) => r.includes(m.cle)),
        };
      }),
    })),
    derniere: der ? JSON.parse(der) : null,
    erreurs,
    capacite: {
      conception: capaciteRestante("conception", etats, ROUTES.conception),
      retouche: capaciteRestante("retouche", etats, ROUTES.retouche),
      discussion: capaciteRestante("discussion", etats, ROUTES.discussion),
    },
    seuilBudget: Math.round(REGLAGES.seuilBudget * 100),
    sante: { retestMinutes: SANTE.retestMs / 60_000, intervalleMinutes: SANTE.intervalleMs / 60_000, partQuota: Math.round(SANTE.partQuota * 100) },
    journal: await lireJournal(),
  };
}
