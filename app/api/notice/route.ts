/**
 * route.ts — POST /api/notice : notice descriptive rédigée par l'IA (côté serveur, les clés restent sur le serveur)
 * Le navigateur envoie : { projet }   Réponse : { notice, ia } ou { erreur }
 */

import { z } from "zod";
import { garderRouteIA } from "@/lib/securite";
import { messageErreur } from "@/lib/ia/moteur";
import { redigerNotice } from "@/lib/ia/notice";
import { utilisateurDe } from "@/lib/ia/suivi";
import { ProjetSchema } from "@/lib/modele/schema";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

const RequeteSchema = z.object({ projet: ProjetSchema });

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
    return Response.json(await redigerNotice(lu.data.projet, utilisateurDe(requete)));
  } catch (e) {
    const { code, message, statut, detail, retourVers } = messageErreur(e);
    return Response.json({ code, erreur: message, detail, retourVers }, { status: statut });
  }
}
