/**
 * relais.ts — LE RELAIS ENTRE LES IA GRATUITES (côté serveur)
 * ===========================================================
 *
 * appelerAvecRelais(tache, consigne, message, { valider }) :
 *   1. cache : une demande identique déjà traitée ne rappelle pas l'IA ;
 *   2. essaie les modèles dans l'ordre de ROUTES[tache] (config.ts), en sautant ceux
 *      sans clé, exclus (épuisés), ou dont la limite par minute / par jour est atteinte ;
 *   3. passe au suivant en cas de 429, 402, 503, de réponse invalide (JSON illisible ou refusé
 *      par la vérification Zod), si aucun morceau de réponse n'arrive en 8 s (streaming),
 *      ou si la réponse complète dépasse le délai de la tâche (20 s ; 45 s pour la conception) ;
 *   4. met de côté : tout de suite après un 429 / 402 / clé refusée (10 min, ou jusqu'au
 *      renouvellement du quota du jour) ; après 2 échecs passagers d'affilée (délai, surcharge,
 *      réponse invalide) pendant 10 minutes ;
 *   5. si personne ne répond : erreur « tous_epuises » avec l'heure approximative de retour.
 *   6. santé (sante.ts) : un modèle marqué « en panne » ou « trop lent » est sauté sans attendre (essayé seulement
 *      en dernier recours) et retesté en arrière-plan ; chaque essai réel met à jour son état.
 */

import "server-only";
import { ErreurIA } from "./erreurs";
import { ID_SUIVANT, appelerGemini, appelerOpenAI, estimerTokens, type ImageJointe } from "./clients";
import { createHash } from "node:crypto";
import { aEviter, etatDepuisErreur, lireSantes, NOMS_ETATS, noterSante, retesterSiDu, type Sante } from "./sante";
import { aUneCle, fournisseurDe, modele as modeleDe, REGLAGES, ROUTES, type Modele, type Tache } from "./config";
import {
  cleCache,
  compterUtilisateur,
  ecrireCache,
  etatsModeles,
  exclure,
  lireCache,
  noterDepart,
  effacerEchecs,
  noterEchecPassager,
  noterErreur,
  noterIntrouvable,
  noterSucces,
  noterJournal,
  noterQuotaAnnonce,
  partBudget,
  placeDansLaMinute,
  prochainRenouvellement,
  QUOTA_PARTAGE,
  quotaJourAtteint,
  type InfoIA,
} from "./suivi";

export type { InfoIA } from "./suivi";

export type OptionsRelais<T> = {
  /** Lit et vérifie le texte : lève une erreur si la réponse ne convient pas (→ fournisseur suivant) */
  valider: (texte: string) => T;
  /** Heure limite globale (Date.now() + ...) */
  finAvant?: number;
  /** Utilisateur (adresse IP) pour la limite douce par jour ; absent = pas de limite */
  utilisateur?: string;
  /** false : ne pas utiliser le cache (tours de correction) */
  cache?: boolean;
  /** réponse JSON attendue (par défaut : oui) */
  json?: boolean;
  /** image jointe (lecture d'un plan) : seuls les modèles qui lisent les images sont essayés */
  image?: ImageJointe;
};

export type ResultatRelais<T> = {
  resultat: T;
  ia: InfoIA;
  depuisCache: boolean;
  /** journal des essais (« Groq (id) : delai », « Gemini (id) : OK »…) */
  essais: string[];
  /** nombre de requêtes réellement envoyées aux IA pour cette demande */
  appels: number;
  /** durée de la réponse retenue (ms) et temps de son premier morceau */
  dureeMs?: number;
  premierMorceauMs?: number;
};

/** Échecs « passagers » : comptés, mais un seul ne suffit pas à mettre le modèle de côté */
const PASSAGERS = ["delai", "surcharge", "reponse_invalide"];

// --- File d'attente des modèles « une requête à la fois » (Z.ai)
const files = new Map<string, Promise<unknown>>();
async function dansLaFile<R>(m: Modele, travail: () => Promise<R>): Promise<R> {
  if (!m.simultanees) return travail();
  const avant = files.get(m.cle) ?? Promise.resolve();
  let liberer!: () => void;
  const tour = new Promise<void>((r) => (liberer = r));
  files.set(m.cle, avant.then(() => tour));
  // on n'attend pas indéfiniment : passé le délai, on laisse la place au fournisseur suivant
  const pret = await Promise.race([avant.then(() => true, () => true), new Promise<boolean>((r) => setTimeout(() => r(false), REGLAGES.attenteFileMs))]);
  if (!pret) {
    avant.finally(liberer);
    throw new ErreurIA("limite_minute", `${m.nom} : file d'attente pleine`, 15, true);
  }
  try {
    return await travail();
  } finally {
    liberer();
  }
}

/** Texte court de l'heure de retour, pour les journaux */
const heure = (t: number) => new Date(t).toISOString().slice(11, 16) + " UTC";

export async function appelerAvecRelais<T>(tache: Tache, consigne: string, message: string, o: OptionsRelais<T>): Promise<ResultatRelais<T>> {
  const json = o.json !== false;
  const finAvant = o.finAvant ?? Date.now() + 240_000;
  // l'empreinte de l'image fait partie de la clé du cache (deux plans différents, même consigne)
  const cle = cleCache(tache, consigne, o.image ? message + "\n#image:" + createHash("sha256").update(o.image.base64).digest("hex") : message);

  // 1. cache
  if (o.cache !== false) {
    const c = await lireCache(cle);
    if (c) {
      try {
        const resultat = o.valider(c.texte);
        await noterJournal("cache", tache).catch(() => undefined);
        return { resultat, ia: c.ia, depuisCache: true, essais: [], appels: 0 };
      } catch {
        /* réponse en cache devenue invalide : on rappelle l'IA */
      }
    }
  }

  // 2. limite douce par utilisateur
  if (o.utilisateur) {
    const u = await compterUtilisateur(o.utilisateur, tache);
    if (!u.ok) throw new ErreurIA("limite_utilisateur", `Limite de ${u.limite} demandes par jour atteinte pour « ${tache} ».`);
  }

  const liste = ROUTES[tache].map(modeleDe).filter((m): m is Modele => !!m && (!o.image || !!m.vision));
  const avecCle = liste.filter((m) => aUneCle(fournisseurDe(m)));
  if (!avecCle.length) throw new ErreurIA("cle_absente", "Aucune clé d'IA configurée sur le serveur");
  const [etats, santes] = await Promise.all([etatsModeles(avecCle), lireSantes(avecCle).catch(() => new Map<string, Sante>())]);
  const essais: string[] = [];
  // Santé : les modèles en panne ou trop lents passent en fin de liste (dernier recours) et sont retestés en arrière-plan
  const evites = avecCle.filter((m) => aEviter(santes.get(m.cle)));
  if (evites.length) {
    avecCle.splice(0, avecCle.length, ...avecCle.filter((m) => !evites.includes(m)), ...evites);
    for (const m of evites) {
      const sm = santes.get(m.cle)!;
      essais.push(`${m.nom} : ${NOMS_ETATS[sm.etat]} (${sm.source === "controle" ? "contrôle" : "essai"} de ${heure(sm.t)}), sauté`);
      retesterSiDu(m, sm);
    }
  }
  // Budget du jour : pour les tâches courantes, un modèle qui a consommé plus de 80 % de son quota passe en fin de
  // liste (Groq gpt-oss-120b reste ainsi disponible pour la conception)
  if (REGLAGES.tachesEconomes.includes(tache)) {
    const charge = (m: Modele) => partBudget(m, etats.get(m.cle)!);
    const tard = avecCle.filter((m) => charge(m) > REGLAGES.seuilBudget);
    if (tard.length && tard.length < avecCle.length) {
      const tot = avecCle.filter((m) => !tard.includes(m));
      avecCle.splice(0, avecCle.length, ...tot, ...tard);
      for (const m of tard) essais.push(`${m.nom} : ${Math.round(charge(m) * 100)} % du quota du jour, passé en fin de liste`);
    }
  }
  // Taille de réponse prévue : une retouche ne renvoie que les changements (quelques centaines de tokens), pas le plafond.
  // (Réserver le plafond de 12 000 tokens écartait Groq et ses 8 000 tokens par minute pour chaque retouche.)
  const entree = Math.ceil(estimerTokens(consigne + message) * 1.25) + (o.image ? 1300 : 0); // marge : le JSON (chiffres) compte plus de tokens que du texte
  const sortiePrevue = tache === "retouche" ? 2500 : REGLAGES.tokensMax[tache]; // retouche : seulement les changements
  const tokensPrevus = entree + sortiePrevue;
  /** Plafond de réponse envoyé au modèle : ce qui tient dans sa limite par minute (sans descendre sous la sortie prévue) */
  const plafond = (m: Modele) => (m.tokensParMinute ? Math.min(REGLAGES.tokensMax[tache], Math.max(sortiePrevue, m.tokensParMinute - entree - 200)) : REGLAGES.tokensMax[tache]);
  let retour = Infinity; // heure de retour la plus proche (si tout est épuisé)
  let derniere: ErreurIA | null = null;
  let appels = 0;

  /** Modèle saturé en permanence (Z.ai) : mis de côté dès le 1er échec, réessayé une fois par heure */
  const pause = async (m: Modele, code: string): Promise<number> => {
    const jusqua = Date.now() + (m.pauseApresEchecMs ?? REGLAGES.exclusionMs);
    await exclure(m, jusqua, `${code} — réessai dans ${Math.round((m.pauseApresEchecMs ?? 0) / 60_000)} min`, "modele");
    return jusqua;
  };
  /** Échec passager : exclusion seulement au 2e d'affilée */
  const echecPassager = async (m: Modele, code: string): Promise<number | null> => {
    if (m.pauseApresEchecMs) return pause(m, code);
    const n = await noterEchecPassager(m);
    if (n < REGLAGES.echecsAvantExclusion) return null;
    const jusqua = Date.now() + REGLAGES.exclusionMs;
    await exclure(m, jusqua, `${code} (${n} échecs d'affilée)`, "modele");
    return jusqua;
  };

  for (const m of avecCle) {
    const f = fournisseurDe(m);
    const e = etats.get(m.cle)!;
    if (e.exclusJusqua) {
      retour = Math.min(retour, e.exclusJusqua);
      essais.push(`${m.nom} : exclu jusqu'à ${heure(e.exclusJusqua)} (${e.raison})`);
      continue;
    }
    if (quotaJourAtteint(m, e, tokensPrevus)) {
      const r = prochainRenouvellement(f);
      retour = Math.min(retour, r);
      const partage = QUOTA_PARTAGE.includes(m.fournisseur) && !!f.requetesParJour && e.requetesFournisseur >= f.requetesParJour;
      await exclure(m, r, "quota du jour (compteur)", partage ? "fournisseur" : "modele");
      essais.push(`${m.nom} : quota du jour atteint`);
      continue;
    }
    const minute = placeDansLaMinute(m, tokensPrevus);
    if (minute) {
      retour = Math.min(retour, Date.now() + 60_000);
      essais.push(`${m.nom} : ${minute}`);
      continue;
    }
    const ids = m.ids.filter((id) => !e.idsIntrouvables.includes(id));
    if (!ids.length) {
      essais.push(`${m.nom} : aucun identifiant de modèle valide`);
      continue;
    }

    // essai du modèle (et de ses identifiants de secours si l'identifiant n'existe pas)
    for (const id of ids) {
      const reste = finAvant - Date.now();
      if (reste < 4000) throw derniere ?? new ErreurIA("delai", "Délai dépassé");
      const delaiMs = Math.min(m.delaiMs ?? Infinity, REGLAGES.delaiParTacheMs[tache], REGLAGES.delaiMaxMs, reste);
      let texte: string;
      let tokens: number;
      let mesures: { totalMs: number; premierMorceauMs: number };
      const debutEssai = Date.now();
      try {
        const appel = f.format === "gemini" ? appelerGemini : appelerOpenAI;
        noterDepart(m, tokensPrevus);
        await noterJournal(f.id, tache).catch(() => undefined);
        const r = await dansLaFile(m, () => {
          appels++;
          return appel(f, m, id, consigne, message, { json, tokensMax: plafond(m), delaiMs, image: o.image });
        });
        ({ texte, tokens } = r);
        mesures = r;
      } catch (err) {
        const ex = err instanceof ErreurIA ? err : new ErreurIA("surcharge", String(err));
        derniere = ex;
        essais.push(`${m.nom} (${id}) : ${ex.code}${ex.code === "delai" ? ` — ${ex.message.replace(/^[^:]*: /, "")}` : ""}`);
        console.warn(`[IA] ${tache} — ${f.nom} ${id} : ${ex.code} — ${ex.message.slice(0, 160)}`);
        if (ex.quotaAnnonce?.parJour) await noterQuotaAnnonce(m, ex.quotaAnnonce.valeur).catch(() => undefined);
        if (ex.code === "modele_introuvable") {
          await Promise.all([noterIntrouvable(m, id), noterErreur(m, id, ex.code, ex.message, false)]);
          continue; // identifiant suivant du même modèle
        }
        // OpenRouter : chaque identifiant gratuit est servi par un hébergeur différent → on essaie le suivant
        // NVIDIA : identifiant « dégradé » chez le fournisseur → identifiant de secours du même modèle
        if (ex.code === "surcharge" && (m.fournisseur === "openrouter" || ex.message.includes(ID_SUIVANT)) && id !== ids[ids.length - 1]) {
          await noterErreur(m, id, ex.code, ex.message, true);
          continue;
        }
        let jusqua: number | null = null;
        if (ex.code === "quota_jour") jusqua = prochainRenouvellement(f);
        else if (ex.code === "cle_invalide") jusqua = Date.now() + REGLAGES.exclusionLongueMs;
        else if (ex.code === "limite_minute" && ex.message.includes("file d'attente")) jusqua = null; // la file se vide d'elle-même
        else if (ex.code === "limite_minute" && ex.attenteSecondes) jusqua = Date.now() + Math.min(REGLAGES.exclusionMs, Math.max(20, ex.attenteSecondes) * 1000);
        else if (["limite_minute", "credit"].includes(ex.code)) jusqua = Date.now() + REGLAGES.exclusionMs;
        if (jusqua) {
          // quota, crédit ou clé : tout le fournisseur s'il partage son quota ; sinon ce modèle seulement
          const partage = QUOTA_PARTAGE.includes(m.fournisseur) && ["quota_jour", "limite_minute", "credit", "cle_invalide"].includes(ex.code);
          await exclure(m, jusqua, ex.code, partage || ex.code === "cle_invalide" ? "fournisseur" : "modele");
        } else if (PASSAGERS.includes(ex.code)) {
          jusqua = await echecPassager(m, ex.code);
        }
        // Z.ai : au moindre échec (même un 429 de 10 min), pas de nouvel essai avant une heure
        if (m.pauseApresEchecMs && !(ex.code === "limite_minute" && ex.message.includes("file d'attente")) && ex.code !== "cle_invalide") jusqua = Math.max(jusqua ?? 0, await pause(m, ex.code));
        if (jusqua) retour = Math.min(retour, jusqua);
        const fileZai = ex.code === "limite_minute" && ex.message.includes("file d'attente"); // pas une panne du fournisseur
        await Promise.all([
          noterErreur(m, id, ex.code, ex.message, ex.code !== "cle_invalide"),
          fileZai ? undefined : noterSante(m, { etat: etatDepuisErreur(ex.code, ex.message), ms: Date.now() - debutEssai, source: "requete", detail: `${ex.code} : ${ex.message}` }).catch(() => undefined),
        ]);
        break; // modèle suivant
      }
      // réponse reçue : on la vérifie
      try {
        const resultat = o.valider(texte);
        const ia: InfoIA = { fournisseur: f.nom, modele: m.nom, id };
        await Promise.all([noterSucces(m, id, tokens, tache), effacerEchecs(m), noterSante(m, { etat: "disponible", ms: mesures.premierMorceauMs >= 0 ? mesures.premierMorceauMs : mesures.totalMs, source: "requete", detail: id }).catch(() => undefined)]);
        if (o.cache !== false) await ecrireCache(cle, texte, ia);
        essais.push(`${m.nom} (${id}) : OK en ${(mesures.totalMs / 1000).toFixed(1)} s`);
        return { resultat, ia, depuisCache: false, essais, appels, dureeMs: mesures.totalMs, premierMorceauMs: mesures.premierMorceauMs };
      } catch (err) {
        derniere = err instanceof ErreurIA ? err : new ErreurIA("reponse_invalide", `${f.nom} : ${err instanceof Error ? err.message : "réponse invalide"}`);
        essais.push(`${m.nom} (${id}) : réponse invalide`);
        console.warn(`[IA] ${tache} — ${f.nom} ${id} : réponse invalide — ${derniere.message.slice(0, 160)}`);
        const jusqua = await echecPassager(m, "reponse_invalide");
        if (jusqua) retour = Math.min(retour, jusqua);
        await Promise.all([noterSucces(m, id, tokens, tache), noterErreur(m, id, "reponse_invalide", derniere.message, false)]);
        break; // modèle suivant
      }
    }
  }

  console.error(`[IA] ${tache} : aucun fournisseur n'a abouti — ${essais.join(" | ")}`);
  if (derniere && ["reponse_invalide", "delai"].includes(derniere.code) && !Number.isFinite(retour)) throw derniere;
  const quand = Number.isFinite(retour) ? new Date(retour).toISOString() : new Date(Date.now() + REGLAGES.exclusionMs).toISOString();
  throw new ErreurIA("tous_epuises", `Aucune IA disponible (${essais.slice(-3).join(" ; ")})`, undefined, false, quand);
}

/** Lit l'objet JSON d'un texte (enlève les éventuels ```json ... ```) */
export function lireJSON(texte: string): unknown {
  const t = texte.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const debut = t.indexOf("{");
  const fin = t.lastIndexOf("}");
  if (debut === -1 || fin <= debut) throw new Error("aucun objet JSON trouvé");
  return JSON.parse(t.slice(debut, fin + 1));
}
