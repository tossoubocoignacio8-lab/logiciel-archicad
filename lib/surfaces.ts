/**
 * surfaces.ts — SURFACE HABITABLE ET CIRCULATIONS D'UN PROJET
 * ===========================================================
 *
 * Utilisé par le rapport de vérification et par le générateur de plans (qui vise la surface demandée).
 *
 * - Surface habitable (au sens du Code de la construction, simplifié) : surface des pièces mesurée
 *   ENTRE LES FACES DES MURS (on retire une demi-épaisseur de mur le long de chaque bord), sans les
 *   marches et cages d'escalier, sans garage ni terrasse, et sans le niveau « Terrasse » (toit).
 * - Circulations : dégagements, couloirs et paliers (l'entrée, pièce demandée, n'en fait pas partie).
 * - Cible : `projet.cibleSurface` (surface demandée, au total ou par niveau), tolérance dans les règles
 *   (`surfaces.toleranceMoins` / `surfaces.tolerancePlus`, en %).
 */

import type { Mur, Piece, Point, Projet } from "./modele/schema";
import { surfacePolygone, pointDansPolygone } from "./modele/geometrie";
import { geometrieEscalier } from "./escaliers";
import { regles } from "./regles";

const sansAccent = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const estCirculation = (nom: string) => /degagement|couloir|circulation|palier/.test(sansAccent(nom));
export const nonHabitable = (nom: string) => /garage|parking|terrasse|veranda|varangue|balcon|loggia|auvent|edicule|boutique|local commercial|commerce/.test(sansAccent(nom));
const r1 = (v: number) => Math.round(v * 10) / 10;

export type BilanNiveau = { id: string; nom: string; habitable: number; circulations: number };
export type BilanSurfaces = {
  niveaux: BilanNiveau[];
  habitable: number; // m², tous niveaux
  circulations: number; // m²
  partCirculations: number; // % de la surface habitable
  circulationsMax: number; // % (règle)
  cible?: {
    valeur: number;
    parNiveau: boolean;
    attendu: number; // surface habitable totale attendue
    ecart: number; // % (positif : plus grand que demandé)
    dansTolerance: boolean;
    toleranceMoins: number;
    tolerancePlus: number;
    interpretation: string; // « 120 m² habitables au total, soit environ 60 m² par niveau »
  };
};

/** Demi-épaisseur du mur qui longe le segment [a, b] (0 si aucun mur : bord ouvert) */
function demiMur(murs: Mur[], a: Point, b: Point): number {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L < 1e-6) return 0;
  const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
  let e = 0;
  for (const m of murs) {
    // mur parallèle et sur la même droite
    const mx = m.fin.x - m.debut.x, my = m.fin.y - m.debut.y;
    const ml = Math.hypot(mx, my);
    if (ml < 1e-6 || Math.abs(mx * uy - my * ux) / ml > 1e-3) continue;
    const dist = Math.abs((m.debut.x - a.x) * uy - (m.debut.y - a.y) * ux);
    if (dist > 0.02) continue;
    const t0 = (m.debut.x - a.x) * ux + (m.debut.y - a.y) * uy;
    const t1 = (m.fin.x - a.x) * ux + (m.fin.y - a.y) * uy;
    const rec = Math.min(L, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1));
    if (rec > L * 0.5) e = Math.max(e, m.epaisseur / 2);
  }
  return e;
}

/** Surface d'une pièce entre les faces des murs (m²) */
export function surfaceUtile(piece: Piece, murs: Mur[]): number {
  const c = piece.contour;
  const n = c.length;
  const aire = surfacePolygone(c);
  if (n < 3) return aire;
  // orientation du contour (aire signée)
  let s = 0;
  for (let i = 0; i < n; i++) s += c[i].x * c[(i + 1) % n].y - c[(i + 1) % n].x * c[i].y;
  const sens = Math.sign(s) || 1;
  const e = c.map((p, i) => demiMur(murs, p, c[(i + 1) % n]));
  let u = aire;
  for (let i = 0; i < n; i++) u -= Math.hypot(c[(i + 1) % n].x - c[i].x, c[(i + 1) % n].y - c[i].y) * e[i];
  // angles : on rajoute (angle saillant) ou retire (angle rentrant) le petit carré compté deux fois
  for (let i = 0; i < n; i++) {
    const p = c[(i + n - 1) % n], q = c[i], r = c[(i + 1) % n];
    const cross = (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x);
    if (Math.abs(cross) < 1e-9) continue;
    u += (Math.sign(cross) === sens ? 1 : -1) * e[(i + n - 1) % n] * e[i];
  }
  return Math.max(0, u);
}

/** Emprise au sol des escaliers d'un niveau et de ceux qui y arrivent (trémie), par pièce */
export function escaliersParPiece(projet: Projet, niveauId: string, pieces: Piece[]): Map<string, number> {
  const res = new Map<string, number>();
  const ordre = projet.niveaux.map((n) => n.id);
  const dessous = ordre[ordre.indexOf(niveauId) - 1];
  const vus = new Set<string>();
  for (const e of projet.escaliers ?? []) {
    if (e.niveauId !== niveauId && e.niveauId !== dessous) continue;
    let pts: Point[];
    try {
      pts = geometrieEscalier(projet, e).marches.flatMap((m) => m.pts);
    } catch {
      continue;
    }
    if (!pts.length) continue;
    const x0 = Math.min(...pts.map((q) => q.x)), x1 = Math.max(...pts.map((q) => q.x));
    const y0 = Math.min(...pts.map((q) => q.y)), y1 = Math.max(...pts.map((q) => q.y));
    const cle = `${x0.toFixed(2)}|${y0.toFixed(2)}|${x1.toFixed(2)}|${y1.toFixed(2)}`;
    if (vus.has(cle)) continue; // même cage (escalier du niveau et trémie de celui du dessous)
    vus.add(cle);
    const centre = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    const piece = pieces.find((p) => pointDansPolygone(centre, p.contour));
    if (piece) res.set(piece.id, (res.get(piece.id) ?? 0) + (x1 - x0) * (y1 - y0));
  }
  return res;
}

/** Texte de l'interprétation retenue pour la surface demandée */
export function texteInterpretation(valeur: number, parNiveau: boolean, nbNiveaux: number): string {
  const v = Math.round(valeur);
  if (nbNiveaux <= 1) return `${v} m² habitables (plain-pied)`;
  return parNiveau
    ? `${v} m² habitables par niveau, soit environ ${Math.round(valeur * nbNiveaux)} m² au total sur ${nbNiveaux} niveaux`
    : `${v} m² habitables au total, soit environ ${Math.round(valeur / nbNiveaux)} m² par niveau`;
}

/** Bilan des surfaces du projet (et écart à la surface demandée s'il y en a une) */
export function bilanSurfaces(projet: Projet): BilanSurfaces {
  const R = regles(projet).surfaces;
  const niveaux: BilanNiveau[] = [];
  for (const n of projet.niveaux) {
    if (n.type === "terrasse") continue;
    const pieces = projet.pieces.filter((p) => (p.niveauId ?? projet.niveaux[0].id) === n.id);
    if (!pieces.length) continue;
    const murs = projet.murs.filter((m) => (m.niveauId ?? projet.niveaux[0].id) === n.id);
    const esc = escaliersParPiece(projet, n.id, pieces);
    let hab = 0, circ = 0;
    for (const p of pieces) {
      if (nonHabitable(p.nom)) continue;
      const u = Math.max(0, surfaceUtile(p, murs) - (esc.get(p.id) ?? 0));
      hab += u;
      if (estCirculation(p.nom)) circ += u;
    }
    niveaux.push({ id: n.id, nom: n.nom, habitable: r1(hab), circulations: r1(circ) });
  }
  const habitable = r1(niveaux.reduce((s, x) => s + x.habitable, 0));
  const circulations = r1(niveaux.reduce((s, x) => s + x.circulations, 0));
  const bilan: BilanSurfaces = {
    niveaux,
    habitable,
    circulations,
    partCirculations: habitable ? r1((circulations / habitable) * 100) : 0,
    circulationsMax: R.circulationsMax,
  };
  const c = projet.cibleSurface;
  if (c && niveaux.length) {
    const attendu = c.parNiveau ? c.valeur * niveaux.length : c.valeur;
    const ecart = r1(((habitable - attendu) / attendu) * 100);
    bilan.cible = {
      valeur: c.valeur,
      parNiveau: c.parNiveau,
      attendu: r1(attendu),
      ecart,
      dansTolerance: ecart >= -R.toleranceMoins - 1e-9 && ecart <= R.tolerancePlus + 1e-9,
      toleranceMoins: R.toleranceMoins,
      tolerancePlus: R.tolerancePlus,
      interpretation: texteInterpretation(c.valeur, c.parNiveau, niveaux.length),
    };
  }
  return bilan;
}
