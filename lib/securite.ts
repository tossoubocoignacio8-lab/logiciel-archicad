/**
 * securite.ts — PROTECTION DES ROUTES IA (côté serveur)
 * =====================================================
 *
 * Les quotas gratuits des IA sont partagés par tous les utilisateurs : il ne faut pas qu'un script puisse
 * appeler les routes /api/ia, /api/discussion, /api/meuble, /api/notice (et les essais de /api/etat-ia) en boucle.
 *
 *   1. Origine : la requête doit venir des pages d'Ossature elles-mêmes (en-têtes Sec-Fetch-Site, Origin
 *      ou Referer du même site). Un script peut imiter ces en-têtes, mais pas un autre site web.
 *   2. Débit : au plus REGLAGES.limiteParMinute requêtes IA par minute et par adresse IP (compteur Upstash,
 *      fenêtre d'une minute ; en mémoire si Upstash n'est pas relié). S'ajoute à la limite quotidienne.
 *   3. Taille : corps de requête limité (un projet très grand reste bien en dessous).
 */

import "server-only";
import { createHash } from "node:crypto";
import { REGLAGES } from "./ia/config";
import { utilisateurDe } from "./ia/suivi";
import { stockage } from "./ia/stockage";

const TAILLE_MAX = 3 * 1024 * 1024; // 3 Mo

const refus = (statut: number, code: string, erreur: string, entetes: Record<string, string> = {}) =>
  Response.json({ code, erreur }, { status: statut, headers: entetes });

/** La requête vient-elle d'une page du même site ? */
export function origineAutorisee(requete: Request, opts: { adresseTapee?: boolean } = {}): boolean {
  const h = requete.headers;
  const hote = h.get("x-forwarded-host") ?? h.get("host") ?? new URL(requete.url).host;
  const site = h.get("sec-fetch-site");
  if (site) {
    if (site === "same-origin") return true;
    // « none » : adresse tapée dans la barre du navigateur (diagnostic GET de /api/etat-ia)
    if (site === "none" && opts.adresseTapee) return true;
    return false;
  }
  // navigateurs sans Sec-Fetch-Site : Origin, sinon Referer
  const source = h.get("origin") ?? h.get("referer");
  if (!source) return false;
  try {
    return new URL(source).host === hote;
  } catch {
    return false;
  }
}

/** Compte une requête IA pour cette adresse IP ; vrai si la limite par minute est dépassée */
export async function debitDepasse(requete: Request): Promise<{ depasse: boolean; compte: number; limite: number; reessaiS: number }> {
  const limite = REGLAGES.limiteParMinute;
  const maintenant = Date.now();
  const minute = Math.floor(maintenant / 60_000);
  const ip = createHash("sha256").update(utilisateurDe(requete)).digest("hex").slice(0, 24);
  let compte = 0;
  try {
    compte = await stockage().incrby(`oss:rl:${minute}:${ip}`, 1, 90);
  } catch {
    return { depasse: false, compte: 0, limite, reessaiS: 0 }; // stockage injoignable : on ne bloque pas
  }
  return { depasse: compte > limite, compte, limite, reessaiS: 60 - Math.floor((maintenant % 60_000) / 1000) };
}

/**
 * Contrôles communs aux routes IA : renvoie une réponse d'erreur (403, 413 ou 429) ou null si tout va bien.
 * Désactivé pour les tests automatiques de bout en bout (IA_TESTS=1), qui enchaînent des dizaines de requêtes.
 */
export async function garderRouteIA(requete: Request, opts: { adresseTapee?: boolean } = {}): Promise<Response | null> {
  if (process.env.IA_TESTS === "1") return null;
  if (!origineAutorisee(requete, opts)) return refus(403, "origine_refusee", "Requête refusée : elle doit venir des pages d'Ossature.");
  const taille = Number(requete.headers.get("content-length") ?? 0);
  if (taille > TAILLE_MAX) return refus(413, "requete_trop_grande", "Requête trop volumineuse (3 Mo au plus).");
  const d = await debitDepasse(requete);
  if (d.depasse)
    return refus(429, "limite_minute_utilisateur", `Trop de demandes à l'IA en une minute (${d.limite} au plus). Réessayez dans ${d.reessaiS} s ; « Je dessine » reste utilisable.`, {
      "retry-after": String(d.reessaiS),
    });
  return null;
}
