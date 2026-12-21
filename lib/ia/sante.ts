/**
 * sante.ts — ÉTAT DE SANTÉ DES IA (côté serveur)
 * ===============================================
 *
 * But : ne jamais faire attendre l'utilisateur derrière une IA en panne ou trop lente.
 *
 * - Chaque vraie requête met à jour l'état du modèle : disponible, saturé, trop lent (aucun morceau de réponse
 *   en 8 s) ou en panne. Enregistré dans Upstash avec l'heure (clé « oss:sante:<modèle> »).
 * - Le relais SAUTE sans attendre tout modèle marqué « en panne » ou « trop lent » : il n'est essayé qu'en dernier
 *   recours, si tous les autres ont échoué.
 * - Un modèle marqué en panne est retesté en arrière-plan (après la réponse à l'utilisateur, ou par la tâche
 *   planifiée) au plus une fois toutes les 10 minutes, par une toute petite requête qui ne bloque personne.
 * - Contrôle planifié (GET /api/sante, appelé toutes les 5 minutes par une action GitHub gratuite) : teste les
 *   modèles du relais dont l'état date un peu, sans jamais dépasser 5 % de leur quota du jour.
 * - Les tests de santé sont comptés à part dans le journal (« contrôles »), et dans les compteurs de quota.
 */

import "server-only";
import { after } from "next/server";
import { ErreurIA } from "./erreurs";
import { ID_SUIVANT, appelerGemini, appelerOpenAI } from "./clients";
import { aUneCle, fournisseurDe, MODELES, REGLAGES, ROUTES, type Modele } from "./config";
import { stockage } from "./stockage";
import { jourDe } from "./suivi";

const P = "oss:";

export type EtatSante = "disponible" | "sature" | "lent" | "panne";
export type Sante = { etat: EtatSante; t: number; ms?: number; source: "requete" | "controle"; detail?: string };

export const SANTE = {
  /** Un modèle en panne ou trop lent est retesté (en arrière-plan) au plus une fois par période */
  retestMs: 10 * 60_000,
  /** Intervalle minimal entre deux contrôles d'un modèle en bonne santé (tâche planifiée) */
  intervalleMs: 5 * 60_000,
  /** Les contrôles d'un modèle en bonne santé ne prennent jamais plus que cette part de son quota du jour */
  partQuota: 0.05,
  /** Retests d'un modèle en panne (qui ne sert pas pendant ce temps) : au plus cette part de son quota du jour */
  partQuotaPanne: 0.25,
  /** Réponse demandée : quelques tokens */
  tokensMax: 16,
};

export const NOMS_ETATS: Record<EtatSante, string> = { disponible: "disponible", sature: "saturé", lent: "trop lent", panne: "en panne" };

/** Modèles utilisés par le relais (toutes tâches) */
export const modelesDuRelais = (): Modele[] => {
  const cles = new Set(Object.values(ROUTES).flat());
  return MODELES.filter((m) => cles.has(m.cle));
};

/** Classe une erreur d'appel en état de santé */
export function etatDepuisErreur(code: string, message = ""): EtatSante {
  if (code === "delai") return "lent";
  if (/injoignable/.test(message)) return "panne"; // serveur qui ne répond pas du tout (réseau, DNS)
  if (["limite_minute", "quota_jour", "credit", "surcharge"].includes(code)) return "sature";
  // le serveur a répondu (JSON abîmé, réponse vide d'un modèle qui « réfléchit ») : il fonctionne
  if (code === "reponse_invalide") return "disponible";
  return "panne";
}

/** Le relais doit-il sauter ce modèle (essayé seulement en dernier recours) ? */
export const aEviter = (s?: Sante | null) => !!s && (s.etat === "panne" || s.etat === "lent");

/** États enregistrés de plusieurs modèles, en une seule lecture */
export async function lireSantes(liste: Modele[]): Promise<Map<string, Sante>> {
  const v = await stockage().mget(liste.map((m) => `${P}sante:${m.cle}`));
  const res = new Map<string, Sante>();
  liste.forEach((m, i) => {
    if (!v[i]) return;
    try {
      res.set(m.cle, JSON.parse(v[i]!) as Sante);
    } catch {
      /* valeur abîmée : ignorée */
    }
  });
  return res;
}

export async function noterSante(m: Modele, s: Omit<Sante, "t"> & { t?: number }) {
  const v: Sante = { ...s, t: s.t ?? Date.now(), detail: s.detail?.slice(0, 160) };
  await stockage().set(`${P}sante:${m.cle}`, JSON.stringify(v), 3 * 24 * 3600);
}

/** Intervalle minimal entre deux contrôles de ce modèle, pour ne pas dépasser `part` de son quota du jour */
export function intervalleControle(m: Modele, part = SANTE.partQuota): number {
  const f = fournisseurDe(m);
  // quota partagé par le fournisseur (OpenRouter) : réparti entre ses modèles du relais
  const parJour = m.requetesParJour ?? (f.requetesParJour ? f.requetesParJour / Math.max(1, modelesDuRelais().filter((x) => x.fournisseur === f.id).length) : undefined);
  const budget = parJour ? (24 * 3600_000) / Math.max(1, parJour * part) : 0;
  return Math.max(SANTE.intervalleMs, budget);
}

/** Le contrôle de ce modèle est-il dû ? (modèle en panne : toutes les 10 min ; sinon selon son budget) */
export function controleDu(m: Modele, s: Sante | undefined, maintenant = Date.now()): boolean {
  if (!s) return true;
  const age = maintenant - s.t;
  return aEviter(s) ? age >= Math.max(SANTE.retestMs, intervalleControle(m, SANTE.partQuotaPanne)) : age >= intervalleControle(m);
}

/**
 * Verrou : le 1er qui incrémente le compteur gagne. Le nom contient l'heure de la marque de santé contrôlée :
 * deux requêtes simultanées ne lancent pas le même contrôle, et une nouvelle marque permet un nouveau contrôle.
 */
async function prendreVerrou(nom: string): Promise<boolean> {
  return (await stockage().incrby(`${P}verrou:${nom}`, 1, Math.ceil((2 * SANTE.retestMs) / 1000))) === 1;
}

/** Compte un contrôle dans le journal (à part) et dans les compteurs de quota du jour */
async function compterControle(m: Modele, tokens: number) {
  const f = fournisseurDe(m);
  const j = jourDe(f);
  const s = stockage();
  const jour = new Date().toISOString().slice(0, 10);
  const JOUR_S = 48 * 3600;
  await Promise.all([
    s.incrby(`${P}jrs:${jour}:${f.id}`, 1, (REGLAGES.joursJournal + 1) * 24 * 3600),
    s.incrby(`${P}j:${j}:${m.cle}:req`, 1, JOUR_S),
    s.incrby(`${P}j:${j}:${m.cle}:tok`, tokens, JOUR_S),
    s.incrby(`${P}jf:${j}:${f.id}:req`, 1, JOUR_S),
  ]);
}

/** Nombre de contrôles de santé par jour et par fournisseur (journal) */
export async function lireControles(jours: string[], fournisseurs: string[]): Promise<Record<string, Record<string, number>>> {
  const cles = jours.flatMap((d) => fournisseurs.map((f) => `${P}jrs:${d}:${f}`));
  const v = await stockage().mget(cles);
  const res: Record<string, Record<string, number>> = {};
  let i = 0;
  for (const d of jours)
    for (const f of fournisseurs) {
      const n = Number(v[i++] ?? 0);
      if (n) (res[d] ??= {})[f] = n;
    }
  return res;
}

/**
 * Teste un modèle par une toute petite requête (prompt minuscule, quelques tokens de réponse) et enregistre
 * son état. Ne lève jamais d'erreur.
 */
export async function controlerModele(m: Modele): Promise<Sante> {
  const f = fournisseurDe(m);
  if (!aUneCle(f)) return { etat: "panne", t: Date.now(), source: "controle", detail: "clé absente" };
  const appel = f.format === "gemini" ? appelerGemini : appelerOpenAI;
  const debut = Date.now();
  let resultat: Sante | null = null;
  for (const id of m.ids) {
    try {
      const r = await appel(f, m, id, "Réponds en un mot.", "Dis ok", {
        json: false,
        tokensMax: SANTE.tokensMax,
        delaiMs: REGLAGES.premierMorceauMs + 4000,
        premierMorceauMs: REGLAGES.premierMorceauMs,
      });
      await compterControle(m, r.tokens).catch(() => undefined);
      resultat = { etat: "disponible", t: Date.now(), ms: r.premierMorceauMs >= 0 ? r.premierMorceauMs : r.totalMs, source: "controle", detail: id };
      break;
    } catch (e) {
      const ex = e instanceof ErreurIA ? e : new ErreurIA("surcharge", String(e));
      await compterControle(m, 0).catch(() => undefined);
      // identifiant inexistant ou « dégradé » : on essaie l'identifiant de secours, comme le relais
      if (ex.code === "modele_introuvable" || (ex.code === "surcharge" && (m.fournisseur === "openrouter" || ex.message.includes(ID_SUIVANT)))) {
        resultat = { etat: etatDepuisErreur(ex.code, ex.message), t: Date.now(), ms: Date.now() - debut, source: "controle", detail: `${ex.code} : ${ex.message}` };
        continue;
      }
      resultat = { etat: etatDepuisErreur(ex.code, ex.message), t: Date.now(), ms: Date.now() - debut, source: "controle", detail: `${ex.code} : ${ex.message}` };
      break;
    }
  }
  const s = resultat ?? { etat: "panne" as const, t: Date.now(), source: "controle" as const, detail: "aucun identifiant" };
  await noterSante(m, s).catch(() => undefined);
  return s;
}

/**
 * Contrôle planifié : teste en parallèle les modèles du relais dont le contrôle est dû.
 * `forcer` : teste tout (bouton de la page État des IA, réservé aux tests).
 */
export async function controlerTout(o: { forcer?: boolean } = {}): Promise<{ modele: string; etat: EtatSante; ms?: number }[]> {
  const liste = modelesDuRelais().filter((m) => aUneCle(fournisseurDe(m)));
  const santes = await lireSantes(liste);
  const dus: Modele[] = [];
  for (const m of liste) {
    if (!o.forcer && !controleDu(m, santes.get(m.cle))) continue;
    if (await prendreVerrou(`controle:${m.cle}:${o.forcer ? Date.now() : (santes.get(m.cle)?.t ?? 0)}`)) dus.push(m);
  }
  const r = await Promise.all(dus.map(async (m) => ({ m, s: await controlerModele(m) })));
  return r.map(({ m, s }) => ({ modele: m.cle, etat: s.etat, ms: s.ms }));
}

/**
 * Lance un contrôle APRÈS la réponse à l'utilisateur (Next : after(), sinon en tâche de fond).
 * L'utilisateur n'attend jamais ce contrôle.
 */
export function enArrierePlan(travail: () => Promise<unknown>) {
  const tache = () => travail().then(() => undefined, () => undefined);
  try {
    after(tache);
  } catch {
    void tache(); // hors d'une requête Next (tests) : simplement en parallèle
  }
}

/** Retest en arrière-plan d'un modèle sauté, s'il est dû (au plus une fois toutes les 10 minutes) */
export function retesterSiDu(m: Modele, s: Sante | undefined) {
  if (!controleDu(m, s)) return;
  enArrierePlan(async () => {
    if (await prendreVerrou(`controle:${m.cle}:${s?.t ?? 0}`)) await controlerModele(m);
  });
}
