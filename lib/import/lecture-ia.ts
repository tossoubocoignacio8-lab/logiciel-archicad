/**
 * import/lecture-ia.ts — DE LA LECTURE PAR L'IA À LA PROPOSITION (V1.11, navigateur)
 * =================================================================================
 * L'IA renvoie des coordonnées normalisées 0–1000 dans l'image envoyée. On les ramène en pixels de l'image
 * analysée, puis en mètres (échelle calée), on redresse les murs presque horizontaux ou verticaux (6°), et on
 * réutilise l'assemblage commun (raccords d'angles, ouvertures posées sur le mur le plus proche).
 */

import type { Pt } from "./dxf";
import { assemblerMurs, resumeProposition, type EtiquettePropose, type Indice, type Morceau, type Proposition } from "./murs";
import { nomDePiece } from "./projet";
import { versMetres } from "./image";

export type LectureIA = {
  murs: { x1: number; y1: number; x2: number; y2: number; ep: number; ext: boolean }[];
  portes: { x: number; y: number; largeur: number }[];
  fenetres: { x: number; y: number; largeur: number }[];
  pieces: { nom: string; x: number; y: number }[];
  cote?: { x1: number; y1: number; x2: number; y2: number; valeur: number };
};

export function propositionDepuisLecture(lu: LectureIA, o: { l: number; h: number; pxParM: number }): { proposition: Proposition; coteIA?: { mesure: number; valeur: number } } {
  const P = (x: number, y: number): Pt => versMetres({ x: (x / 1000) * o.l, y: (y / 1000) * o.h }, o.pxParM, o.h);
  const long = (v: number) => ((v / 1000) * o.l) / o.pxParM;
  const morceaux: Morceau[] = [];
  for (const m of lu.murs) {
    let a = P(m.x1, m.y1), b = P(m.x2, m.y2);
    const ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    const r = ((ang % 180) + 180) % 180;
    // presque horizontal / vertical : on redresse (l'IA donne des points à quelques pixels près)
    if (Math.min(r, 180 - r) <= 6) {
      const y = (a.y + b.y) / 2;
      (a = { x: a.x, y }), (b = { x: b.x, y });
    } else if (Math.abs(r - 90) <= 6) {
      const x = (a.x + b.x) / 2;
      (a = { x, y: a.y }), (b = { x, y: b.y });
    }
    let e = long(m.ep);
    if (!(e >= 0.07 && e <= 0.5)) e = m.ext ? 0.2 : 0.1; // épaisseur absente ou invraisemblable : valeur courante
    morceaux.push({ a, b, e, source: "lecture par l'IA" });
  }
  // aligner les axes voisins (l'IA place deux morceaux d'un même mur à quelques cm d'écart)
  const indices: Indice[] = [
    ...lu.portes.map((p) => ({ type: "porte" as const, p: P(p.x, p.y), largeur: Math.min(2.5, Math.max(0.6, long(p.largeur))), source: "lecture par l'IA" })),
    ...lu.fenetres.map((p) => ({ type: "fenetre" as const, p: P(p.x, p.y), largeur: Math.min(4, Math.max(0.4, long(p.largeur))), source: "lecture par l'IA" })),
  ];
  const { murs, ouvertures } = assemblerMurs(morceaux, indices);
  const exterieurs = new Set<number>();
  lu.murs.forEach((m, i) => m.ext && exterieurs.add(i));
  const etiquettes: EtiquettePropose[] = [];
  for (const p of lu.pieces) {
    const nom = nomDePiece(p.nom);
    if (nom) etiquettes.push({ id: `imp-nom-${etiquettes.length + 1}`, nom, p: P(p.x, p.y), accepte: true, source: "lecture par l'IA" });
  }
  const proposition: Proposition = { murs, ouvertures: ouvertures.map((x) => ({ ...x, type: x.type ?? "fenetre" })), etiquettes, meubles: [], avertissements: [] };
  if (lu.murs.length && !murs.length) proposition.avertissements.push("Les murs proposés par l'IA n'ont pas pu être assemblés : décalquez à la main.");
  proposition.resume = resumeProposition(proposition);
  let coteIA: { mesure: number; valeur: number } | undefined;
  if (lu.cote) {
    const a = P(lu.cote.x1, lu.cote.y1), b = P(lu.cote.x2, lu.cote.y2);
    coteIA = { mesure: Math.hypot(b.x - a.x, b.y - a.y), valeur: lu.cote.valeur };
  }
  return { proposition, coteIA };
}
