/**
 * route.ts — GET /api/etat-ia : l'état des IA gratuites (page « État des IA »)
 *
 *   /api/etat-ia               → fournisseurs actifs ou épuisés, consommation du jour, dernière IA ayant répondu
 *   /api/etat-ia?catalogues=1  → en plus : les modèles annoncés par chaque fournisseur, pour vérifier
 *                                 les identifiants de lib/ia/config.ts
 *   /api/etat-ia?essai=1       → envoie un tout petit message à chaque modèle : OK ou erreur précise,
 *                                 temps du premier morceau, temps total, modèle utilisé
 *   /api/etat-ia?essai=zai     → idem pour un seul fournisseur (bouton « Tester ») ou un seul modèle
 *                                 (compte dans la limite quotidienne de l'utilisateur)
 *   /api/etat-ia?essai=zai-glm-flash&id=glm-5.3-flash&premier=30000
 *                              → diagnostic : essaie un autre identifiant chez le même fournisseur
 *                                 et/ou attend plus longtemps le premier morceau (au plus 45 s) ;
 *                                 &extras=0 : sans les paramètres en plus (pour voir la réflexion par défaut)
 *
 * Aucune clé n'est jamais renvoyée : seulement « clé présente : oui / non ».
 */

import { ID_SUIVANT, listerModeles, appelerGemini, appelerOpenAI } from "@/lib/ia/clients";
import { FOURNISSEURS, MODELES, REGLAGES, ROUTES, aUneCle, fournisseurDe, type Modele } from "@/lib/ia/config";
import { ErreurIA } from "@/lib/ia/erreurs";
import { garderRouteIA } from "@/lib/securite";
import { compterUtilisateur, rapportEtat, reinitialiserSuivi, utilisateurDe } from "@/lib/ia/suivi";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(requete: Request) {
  const url = new URL(requete.url);
  // les essais et catalogues appellent les fournisseurs : mêmes protections que les routes IA
  if (url.searchParams.get("essai") || url.searchParams.get("catalogues")) {
    const refus = await garderRouteIA(requete, { adresseTapee: true });
    if (refus) return refus;
  }
  const etat = await rapportEtat();
  const res: Record<string, unknown> = { ...etat, routes: ROUTES, methodeConception: REGLAGES.methodeConception, limiteParJour: REGLAGES.limiteParJour, maintenant: new Date().toISOString() };

  if (url.searchParams.get("catalogues")) {
    const catalogues: Record<string, unknown> = {};
    await Promise.all(
      FOURNISSEURS.filter(aUneCle).map(async (f) => {
        try {
          const ids = await listerModeles(f);
          const candidats = MODELES.filter((m) => m.fournisseur === f.id).flatMap((m) => m.ids);
          catalogues[f.id] = {
            nombre: ids.length,
            candidatsPresents: candidats.filter((c) => ids.includes(c) || ids.includes(`models/${c}`)),
            candidatsAbsents: candidats.filter((c) => !ids.includes(c) && !ids.includes(`models/${c}`)),
            // extrait utile : modèles des familles demandées
            familles: url.searchParams.get("catalogues") === "complet" ? ids : ids.filter((i) => /deepseek|kimi|glm|qwen|gpt-oss|gemini.*flash|:free/i.test(i)).slice(0, 80),
          };
        } catch (e) {
          catalogues[f.id] = { erreur: e instanceof Error ? e.message.slice(0, 200) : "erreur" };
        }
      }),
    );
    res.catalogues = catalogues;
  }

  const essai = url.searchParams.get("essai");
  if (essai) {
    const u = await compterUtilisateur(utilisateurDe(requete), "discussion");
    if (!u.ok) return Response.json({ ...res, essais: "limite quotidienne atteinte" }, { status: 429 });
    // « 1 » ou « tous » : tous les modèles ; sinon un fournisseur (« zai ») ou un modèle (« groq-qwen »)
    const choisis = MODELES.filter((m) => ["1", "tous"].includes(essai) || m.fournisseur === essai || m.cle === essai);
    if (!choisis.length) return Response.json({ erreur: `Fournisseur ou modèle inconnu : ${essai}` }, { status: 400 });
    // diagnostic : autre identifiant (même fournisseur) et attente du premier morceau
    const idForce = url.searchParams.get("id");
    if (idForce && (!/^[\w.\/:~-]{1,100}$/.test(idForce) || choisis.length !== 1)) return Response.json({ erreur: "Paramètre id invalide (un seul modèle à la fois)." }, { status: 400 });
    const premier = Math.min(45_000, Math.max(1000, Number(url.searchParams.get("premier")) || REGLAGES.premierMorceauMs));
    const sansExtras = url.searchParams.get("extras") === "0"; // compare avec / sans « réflexion désactivée »
    res.essais = await Promise.all(choisis.map((m) => essayerModele({ ...m, ...(idForce ? { ids: [idForce] } : {}), ...(sansExtras ? { extra: undefined } : {}) }, premier)));
  }
  return Response.json(res);
}

/**
 * Envoie une toute petite requête à un modèle (sans passer par le relais : ni exclusion, ni cache)
 * et mesure le temps du premier morceau, le temps total, la « réflexion » éventuelle et le réglage accepté.
 * Les identifiants de secours sont essayés tant que le modèle est « introuvable ».
 */
async function essayerModele(m: Modele, premierMorceauMs = REGLAGES.premierMorceauMs) {
  const f = fournisseurDe(m);
  const base = { cle: m.cle, modele: m.nom, fournisseur: f.nom };
  if (!aUneCle(f)) return { ...base, ok: false, code: "cle_absente", erreur: `Clé ${f.cle} absente : fournisseur ignoré` };
  const appel = f.format === "gemini" ? appelerGemini : appelerOpenAI;
  const tentatives: { id: string; code: string; erreur: string; ms: number }[] = [];
  for (const id of m.ids) {
    const debut = Date.now();
    try {
      const r = await appel(f, m, id, "Réponds uniquement par un objet JSON.", 'Renvoie exactement {"ok":true}', {
        json: true,
        tokensMax: 300,
        delaiMs: Math.max(premierMorceauMs + 5000, Math.min(m.delaiMs ?? Infinity, REGLAGES.delaiParTacheMs.conception)),
        premierMorceauMs,
      });
      return { ...base, ok: true, id, ms: r.totalMs, premierMorceauMs: r.premierMorceauMs, reflexion: r.reflexion, reglages: r.reglages, texte: r.texte.slice(0, 80), avant: tentatives };
    } catch (e) {
      const code = e instanceof ErreurIA ? e.code : "erreur";
      tentatives.push({ id, code, erreur: e instanceof Error ? e.message.slice(0, 220) : "erreur", ms: Date.now() - debut });
      if (code !== "modele_introuvable" && !(code === "surcharge" && (m.fournisseur === "openrouter" || (e instanceof Error && e.message.includes(ID_SUIVANT))))) break;
    }
  }
  const der = tentatives[tentatives.length - 1];
  return { ...base, ok: false, id: der?.id, ms: der?.ms, code: der?.code, erreur: der?.erreur, avant: tentatives.slice(0, -1) };
}

/** POST /api/etat-ia : remise à zéro des compteurs, réservée aux tests automatiques (IA_TESTS=1) */
export async function POST() {
  if (process.env.IA_TESTS !== "1") return Response.json({ erreur: "Indisponible." }, { status: 404 });
  reinitialiserSuivi();
  return Response.json({ ok: true });
}
