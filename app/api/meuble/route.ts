/**
 * route.ts — POST /api/meuble : génère un « meuble sur mesure » avec l'IA (côté serveur)
 * Le navigateur envoie : { description, largeur?, profondeur?, hauteur? }   Réponse : { meuble } ou { erreur }
 */

import { z } from "zod";
import { garderRouteIA } from "@/lib/securite";
import { genererMeuble } from "@/lib/ia/meuble";
import { messageErreur } from "@/lib/ia/moteur";
import { utilisateurDe } from "@/lib/ia/suivi";

export const maxDuration = 90;
export const dynamic = "force-dynamic";

const Dim = z.coerce.number().min(0.05).max(10).optional().catch(undefined);
const RequeteSchema = z.object({
  description: z.string().trim().min(3, "Décrivez le meuble en quelques mots").max(600, "Description trop longue (600 caractères max)"),
  largeur: Dim,
  profondeur: Dim,
  hauteur: Dim,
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
  if (!lu.success) return Response.json({ code: "requete_invalide", erreur: lu.error.issues[0]?.message ?? "Requête invalide." }, { status: 400 });
  try {
    const { description, ...dims } = lu.data;
    return Response.json(await genererMeuble(description, dims, utilisateurDe(requete)));
  } catch (e) {
    const { code, message, statut, detail, retourVers } = messageErreur(e);
    return Response.json({ code, erreur: code === "reponse_invalide" ? "L'IA n'a pas réussi à dessiner ce meuble. Reformulez la description." : message, detail, retourVers }, { status: statut });
  }
}
