/**
 * route.ts — POST /api/discussion : l'assistant génie civil (côté serveur, la clé reste sur le serveur)
 * Le navigateur envoie : { question, projet, historique }   Réponse : { reponse, propositions } ou { erreur }
 */

import { z } from "zod";
import { garderRouteIA } from "@/lib/securite";
import { demanderGenieCivil } from "@/lib/ia/genie-civil";
import { messageErreur } from "@/lib/ia/moteur";
import { utilisateurDe } from "@/lib/ia/suivi";
import { MessageDiscussionSchema, ProjetSchema } from "@/lib/modele/schema";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

const RequeteSchema = z.object({
  question: z.string().trim().min(2, "Question trop courte").max(3000, "Question trop longue (3000 caractères max)"),
  projet: ProjetSchema,
  historique: z.array(MessageDiscussionSchema).max(200).default([]),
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
    return Response.json(await demanderGenieCivil(lu.data.question, lu.data.projet, lu.data.historique, utilisateurDe(requete)));
  } catch (e) {
    const { code, message, statut, detail, retourVers } = messageErreur(e);
    return Response.json({ code, erreur: code === "reponse_invalide" ? "L'assistant a renvoyé une réponse illisible. Reformulez votre question." : message, detail, retourVers }, { status: statut });
  }
}
