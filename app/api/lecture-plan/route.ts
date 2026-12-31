/**
 * route.ts — POST /api/lecture-plan : lecture d'un plan en image par une IA gratuite (côté serveur, V1.11)
 * Le navigateur envoie : { accord: true, image: "data:image/jpeg;base64,…" }   Réponse : { lecture, ia } ou { erreur }
 * Sans accord explicite de l'utilisateur, rien n'est envoyé à l'IA (refus 400).
 */

import { z } from "zod";
import { garderRouteIA } from "@/lib/securite";
import { lirePlanImage } from "@/lib/ia/lecture-plan";
import { messageErreur } from "@/lib/ia/moteur";
import { utilisateurDe } from "@/lib/ia/suivi";

export const maxDuration = 90;
export const dynamic = "force-dynamic";

/** 1 280 px en JPEG : quelques centaines de Ko ; 3 Mo au plus (après encodage base64) */
const TAILLE_MAX = 3_000_000;
const RequeteSchema = z.object({
  accord: z.literal(true, { message: "L'accord de l'utilisateur est nécessaire avant d'envoyer l'image à l'IA." }),
  image: z
    .string()
    .max(TAILLE_MAX, "Image trop lourde pour la lecture par l'IA (3 Mo au plus).")
    .regex(/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/, "Image illisible (JPEG ou PNG attendu)."),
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
  const [, mime, base64] = lu.data.image.match(/^data:(image\/(?:jpeg|png));base64,(.+)$/)!;
  try {
    return Response.json(await lirePlanImage({ mime: mime as "image/jpeg" | "image/png", base64 }, utilisateurDe(requete)));
  } catch (e) {
    const { code, message, statut, detail, retourVers } = messageErreur(e);
    return Response.json({ code, erreur: code === "reponse_invalide" ? "L'IA n'a pas su lire ce plan. Le décalque à la main reste possible." : message, detail, retourVers }, { status: statut });
  }
}
