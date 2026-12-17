/**
 * route.ts — la « porte d'entrée » du moteur IA côté serveur : POST /api/ia
 *
 * Le navigateur envoie : { mode, demande, projet?, selection? }
 * Le serveur répond    : { projet, message }   ou   { erreur, code }
 *
 * La clé de l'IA reste sur le serveur (variables d'environnement Vercel).
 */

import { z } from "zod";
import { genererProjet, messageErreur } from "@/lib/ia/moteur";
import { descriptionFournisseur } from "@/lib/ia/fournisseur";
import { FAMILLES, ProjetSchema, type Famille } from "@/lib/modele/schema";

// Laisse jusqu'à 120 secondes à l'IA (une maison complète, meublée, peut prendre du temps).
// Possible sur l'offre gratuite de Vercel grâce à « Fluid compute » (activé par défaut).
export const maxDuration = 120;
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
});

export async function POST(requete: Request) {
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
    const resultat = await genererProjet(lu.data);
    return Response.json(resultat);
  } catch (e) {
    const { code, message, statut, detail } = messageErreur(e);
    return Response.json({ code, erreur: message, detail }, { status: statut });
  }
}

/** GET /api/ia : indique si le moteur IA est configuré (sans jamais révéler la clé) */
export async function GET() {
  const configure = Boolean(process.env.GEMINI_API_KEY || process.env.ANTHROPIC_API_KEY);
  return Response.json({ configure, fournisseur: descriptionFournisseur() });
}
