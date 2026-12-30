/**
 * route.ts — la « porte d'entrée » du moteur IA côté serveur : POST /api/ia
 *
 * Le navigateur envoie : { mode, demande, projet?, selection? }
 * Le serveur répond    : { projet, message }   ou   { erreur, code }
 *
 * La clé de l'IA reste sur le serveur (variables d'environnement Vercel).
 */

import { z } from "zod";
import { garderRouteIA } from "@/lib/securite";
import { genererProjet, messageErreur } from "@/lib/ia/moteur";
import { fournisseursActifs, REGLAGES } from "@/lib/ia/config";
import { utilisateurDe } from "@/lib/ia/suivi";
import { FAMILLES, ProjetSchema, TerrainSchema, type Famille } from "@/lib/modele/schema";

// Laisse jusqu'à 300 secondes : relais entre fournisseurs (45 s max chacun en conception, 20 s en retouche) puis un tour de correction.
// Possible sur l'offre gratuite de Vercel grâce à « Fluid compute » (activé par défaut).
export const maxDuration = 300;
export const dynamic = "force-dynamic";

// Forme attendue de la requête envoyée par le navigateur
const RequeteSchema = z.object({
  mode: z.enum(["concevoir", "modifier"]),
  demande: z.string().trim().min(3, "Demande trop courte").max(2000, "Demande trop longue (2000 caractères max)"),
  projet: ProjetSchema.optional(),
  selection: z
    .object({ famille: z.enum(FAMILLES as [Famille, ...Famille[]]), id: z.string() })
    .nullable()
    .optional(),
  // V1.8 : la parcelle saisie dans « Ma parcelle » (bornes, limites, nord, existants…) et les règles de la commune
  parcelle: z.object({ terrain: TerrainSchema, regles: z.record(z.string(), z.number()).optional() }).optional(),
});

export async function POST(requete: Request) {
  const refus = await garderRouteIA(requete);
  if (refus) return refus;
  let corps: unknown;
  try {
    corps = await requete.json();
  } catch {
    return Response.json({ code: "requete_invalide", erreur: "Requête illisible." }, { status: 400 });
  }

  const lu = RequeteSchema.safeParse(corps);
  if (!lu.success) {
    const premier = lu.error.issues[0];
    return Response.json(
      { code: "requete_invalide", erreur: premier?.message ?? "Requête invalide." },
      { status: 400 },
    );
  }

  try {
    const resultat = await genererProjet(lu.data, utilisateurDe(requete));
    return Response.json(resultat);
  } catch (e) {
    const { code, message, statut, detail, retourVers, donnees } = messageErreur(e);
    return Response.json({ code, erreur: message, detail, retourVers, donnees }, { status: statut });
  }
}

/** GET /api/ia : quelles IA sont configurées (sans jamais révéler une clé) */
export async function GET() {
  const actifs = fournisseursActifs();
  return Response.json({ configure: actifs.length > 0, fournisseurs: actifs.map((f) => f.nom), fournisseur: actifs.map((f) => f.nom).join(", ") || "aucun", methode: REGLAGES.methodeConception });
}
