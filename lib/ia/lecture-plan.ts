/**
 * lecture-plan.ts — LECTURE D'UN PLAN EN IMAGE PAR L'IA (côté serveur uniquement, V1.11)
 * ======================================================================================
 * L'image (déjà réduite à 1 280 px par le navigateur) est envoyée, APRÈS accord de l'utilisateur, à un modèle
 * gratuit capable de lire les images (Gemini Flash-Lite d'abord). Il propose murs, portes, fenêtres et noms de
 * pièces en coordonnées normalisées 0–1000 (x vers la droite, y vers le bas de l'image). La réponse est vérifiée
 * (Zod) ; le navigateur la convertit en mètres avec l'échelle calée, puis l'utilisateur valide chaque élément.
 */

import "server-only";
import { z } from "zod";
import { ErreurIA } from "./erreurs";
import { appelerAvecRelais, lireJSON, type InfoIA } from "./relais";

const CONSIGNE = `Tu lis des plans d'architecture (vue de dessus) : scans, photos, croquis à la main.
On te donne l'image d'un plan. Repère les éléments construits et renvoie leurs positions dans l'image, en coordonnées
NORMALISÉES de 0 à 1000 : x de 0 (bord gauche) à 1000 (bord droit), y de 0 (bord haut) à 1000 (bord bas).
- murs : chaque mur droit, par son AXE (milieu de l'épaisseur), d'une extrémité à l'autre, en suivant les angles ;
  "ep" = épaisseur dans la même unité normalisée (rapportée à la largeur de l'image) ; "ext" = true pour un mur de façade.
  Un mur coupé par une porte ou une fenêtre reste UN seul mur (les ouvertures sont listées à part).
- portes : centre de l'ouverture (sur l'axe du mur) et largeur ; un arc de cercle marque une porte.
- fenetres : centre et largeur ; un trait fin ou double dans l'épaisseur du mur marque une fenêtre.
- pieces : nom écrit dans la pièce (ou nom déduit de l'usage s'il n'est pas écrit) et position du texte.
- cote : si une cote chiffrée est lisible, les deux extrémités mesurées et la valeur en mètres.
N'invente rien qui n'est pas dessiné. Ignore cartouche, mobilier, hachures, textes hors du plan.
FORMAT : uniquement un objet JSON, sans texte autour :
{"murs":[{"x1":0,"y1":0,"x2":0,"y2":0,"ep":0,"ext":true}],"portes":[{"x":0,"y":0,"largeur":0}],"fenetres":[{"x":0,"y":0,"largeur":0}],"pieces":[{"nom":"Séjour","x":0,"y":0}],"cote":{"x1":0,"y1":0,"x2":0,"y2":0,"valeur":0}}`;

const N = z.coerce.number().min(-50).max(1050);
const LecturePlanSchema = z.object({
  murs: z.array(z.object({ x1: N, y1: N, x2: N, y2: N, ep: z.coerce.number().min(0).max(80).catch(0), ext: z.boolean().catch(false).default(false) }).catch(null as never)).max(300).default([]),
  portes: z.array(z.object({ x: N, y: N, largeur: z.coerce.number().min(1).max(300) }).catch(null as never)).max(200).default([]),
  fenetres: z.array(z.object({ x: N, y: N, largeur: z.coerce.number().min(1).max(400) }).catch(null as never)).max(200).default([]),
  pieces: z.array(z.object({ nom: z.string().trim().min(1).max(40), x: N, y: N }).catch(null as never)).max(80).default([]),
  cote: z.object({ x1: N, y1: N, x2: N, y2: N, valeur: z.coerce.number().min(0.3).max(500) }).optional().catch(undefined),
});
export type LecturePlan = z.infer<typeof LecturePlanSchema>;

/** Vérifie et nettoie la réponse de l'IA (les éléments illisibles sont écartés un par un) */
export function lireReponseLecture(texte: string): LecturePlan {
  let brut: unknown;
  try {
    brut = lireJSON(texte);
  } catch {
    throw new ErreurIA("reponse_invalide", "lecture du plan illisible");
  }
  const lu = LecturePlanSchema.safeParse(brut);
  if (!lu.success) throw new ErreurIA("reponse_invalide", `lecture du plan invalide : ${lu.error.issues[0]?.message}`);
  const p = lu.data;
  const r = {
    murs: p.murs.filter((m) => m && Math.hypot(m.x2 - m.x1, m.y2 - m.y1) >= 5),
    portes: p.portes.filter(Boolean),
    fenetres: p.fenetres.filter(Boolean),
    pieces: p.pieces.filter(Boolean),
    cote: p.cote,
  };
  if (r.murs.length < 3) throw new ErreurIA("reponse_invalide", "l'IA n'a pas trouvé de murs dans l'image");
  return r;
}

export async function lirePlanImage(image: { mime: "image/jpeg" | "image/png"; base64: string }, utilisateur?: string): Promise<{ lecture: LecturePlan; ia: InfoIA }> {
  const r = await appelerAvecRelais("lecture-plan", CONSIGNE, "Voici le plan à lire (image jointe). Réponds uniquement par le JSON demandé.", {
    valider: lireReponseLecture,
    finAvant: Date.now() + 80_000,
    utilisateur,
    image,
  });
  return { lecture: r.resultat, ia: r.ia };
}
