/**
 * route.ts — GET /api/sante : contrôle de santé des IA du relais (tâche planifiée)
 *
 * Appelé toutes les 5 minutes par l'action GitHub « .github/workflows/sante-ia.yml » (gratuite pour un dépôt
 * public ; l'offre Vercel Hobby ne permet qu'un passage par jour, déclaré aussi dans vercel.json).
 * Chaque modèle n'est testé que si son contrôle est dû (voir lib/ia/sante.ts) : un appel trop rapproché ne
 * coûte rien. Si la variable CRON_SECRET est définie dans Vercel, l'appel doit porter « Authorization: Bearer … ».
 * Aucune clé n'est renvoyée : seulement l'état de chaque modèle.
 */

import { controlerTout } from "@/lib/ia/sante";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(requete: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && requete.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ erreur: "Accès refusé." }, { status: 401 });
  const debut = Date.now();
  const controles = await controlerTout({ forcer: process.env.IA_TESTS === "1" && new URL(requete.url).searchParams.has("forcer") });
  return Response.json({ ok: true, dureeMs: Date.now() - debut, controles, heure: new Date().toISOString() });
}
