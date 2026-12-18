/**
 * route.ts — GET /api/etat-ia : l'état des IA gratuites (page « État des IA »)
 *
 *   /api/etat-ia               → fournisseurs actifs ou épuisés, consommation du jour, dernière IA ayant répondu
 *   /api/etat-ia?catalogues=1  → en plus : les modèles annoncés par chaque fournisseur, pour vérifier
 *                                 les identifiants de lib/ia/config.ts
 *   /api/etat-ia?essai=1       → envoie un tout petit message à chaque modèle et dit lequel répond
 *                                 (compte dans la limite quotidienne de l'utilisateur)
 *
 * Aucune clé n'est jamais renvoyée : seulement « clé présente : oui / non ».
 */

import { listerModeles, appelerGemini, appelerOpenAI } from "@/lib/ia/clients";
import { FOURNISSEURS, MODELES, REGLAGES, ROUTES, aUneCle, fournisseurDe } from "@/lib/ia/config";
import { compterUtilisateur, rapportEtat, reinitialiserSuivi, utilisateurDe } from "@/lib/ia/suivi";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(requete: Request) {
  const url = new URL(requete.url);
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

  if (url.searchParams.get("essai")) {
    const u = await compterUtilisateur(utilisateurDe(requete), "discussion");
    if (!u.ok) return Response.json({ ...res, essais: "limite quotidienne atteinte" }, { status: 429 });
    const essais: Record<string, unknown> = {};
    await Promise.all(
      MODELES.filter((m) => aUneCle(fournisseurDe(m))).map(async (m) => {
        const f = fournisseurDe(m);
        const appel = f.format === "gemini" ? appelerGemini : appelerOpenAI;
        const tentatives: unknown[] = [];
        // on essaie les identifiants candidats tant que le modèle est « introuvable »
        for (const id of m.ids) {
          const debut = Date.now();
          try {
            const r = await appel(f, m, id, "Réponds uniquement par un objet JSON.", 'Renvoie {"ok":true}', { json: true, tokensMax: 300, delaiMs: 40_000 });
            essais[m.cle] = { ok: true, id, ms: Date.now() - debut, texte: r.texte.slice(0, 80), avant: tentatives };
            return;
          } catch (e) {
            const code = (e as { code?: string }).code ?? "";
            tentatives.push({ id, code, erreur: e instanceof Error ? e.message.slice(0, 160) : "erreur" });
            if (code !== "modele_introuvable") break;
          }
        }
        essais[m.cle] = { ok: false, tentatives };
      }),
    );
    res.essais = essais;
  }
  return Response.json(res);
}

/** POST /api/etat-ia : remise à zéro des compteurs, réservée aux tests automatiques (IA_TESTS=1) */
export async function POST() {
  if (process.env.IA_TESTS !== "1") return Response.json({ erreur: "Indisponible." }, { status: 404 });
  reinitialiserSuivi();
  return Response.json({ ok: true });
}
