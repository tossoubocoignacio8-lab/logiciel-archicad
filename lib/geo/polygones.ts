/**
 * polygones.ts — OPÉRATIONS SUR LES POLYGONES (union, différence, intersection)
 *
 * S'appuie sur la petite bibliothèque « polygon-clipping » (calcul exact, sans dépendance).
 * Un polygone = un contour extérieur + des trous éventuels : { contour: Point[]; trous: Point[][] }.
 */

import pc from "polygon-clipping";
import type { Point } from "../modele/schema";

export type Poly = { contour: Point[]; trous: Point[][] };
type Anneau = [number, number][];
type PC = Anneau[][]; // MultiPolygon

// coordonnées arrondies au 1/1 000 000 de mètre : évite les échecs de calcul sur des nombres presque égaux
const arr = (v: number) => Math.round(v * 1e6) / 1e6;
const versAnneau = (pts: Point[]): Anneau => pts.map((p) => [arr(p.x), arr(p.y)] as [number, number]);
const depuisAnneau = (a: Anneau): Point[] => {
  const pts = a.map(([x, y]) => ({ x, y }));
  // polygon-clipping ferme les anneaux (dernier point = premier) : on retire le doublon
  if (pts.length > 1 && Math.abs(pts[0].x - pts[pts.length - 1].x) < 1e-9 && Math.abs(pts[0].y - pts[pts.length - 1].y) < 1e-9) pts.pop();
  return pts;
};
const versPC = (polys: (Poly | Point[])[]): PC =>
  polys.filter((p) => (Array.isArray(p) ? p.length >= 3 : p.contour.length >= 3)).map((p) => (Array.isArray(p) ? [versAnneau(p)] : [versAnneau(p.contour), ...p.trous.map(versAnneau)]));
const depuisPC = (m: PC): Poly[] => m.map((poly) => ({ contour: depuisAnneau(poly[0]), trous: poly.slice(1).map(depuisAnneau) })).filter((p) => p.contour.length >= 3);

function sur(f: () => PC): Poly[] {
  try {
    return depuisPC(f());
  } catch {
    return [];
  }
}

export function union(polys: (Poly | Point[])[]): Poly[] {
  const l = versPC(polys);
  if (!l.length) return [];
  return sur(() => pc.union(l[0] as never, ...(l.slice(1) as never[])) as unknown as PC);
}
export function difference(a: (Poly | Point[])[], b: (Poly | Point[])[]): Poly[] {
  const A = versPC(a);
  if (!A.length) return [];
  const B = versPC(b);
  if (!B.length) return union(a);
  return sur(() => pc.difference(A as never, ...(B as never[])) as unknown as PC);
}
export function intersection(a: (Poly | Point[])[], b: (Poly | Point[])[]): Poly[] {
  const A = versPC(a);
  const B = versPC(b);
  if (!A.length || !B.length) return [];
  return sur(() => pc.intersection(A as never, B as never) as unknown as PC);
}

/** Aire (positive) d'un anneau */
export function aireAnneau(pts: Point[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}
export const aire = (p: Poly) => aireAnneau(p.contour) - p.trous.reduce((s, t) => s + aireAnneau(t), 0);
export const aireTotale = (l: Poly[]) => l.reduce((s, p) => s + aire(p), 0);

/** Rectangle épais autour d'un segment (mur, garde-corps...) */
export function rectangleSegment(a: Point, b: Point, epaisseur: number, prolonger = true): Point[] {
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1e-9;
  const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
  const e = epaisseur / 2;
  const p = prolonger ? e : 0;
  const A = { x: a.x - ux * p, y: a.y - uy * p };
  const B = { x: b.x + ux * p, y: b.y + uy * p };
  return [
    { x: A.x - uy * e, y: A.y + ux * e },
    { x: A.x + uy * e, y: A.y - ux * e },
    { x: B.x + uy * e, y: B.y - ux * e },
    { x: B.x - uy * e, y: B.y + ux * e },
  ];
}

/** Retire les points alignés (et les doublons) d'un anneau */
export function simplifier(pts: Point[], tol = 1e-4): Point[] {
  let l = pts.filter((p, i) => {
    const q = pts[(i + 1) % pts.length];
    return Math.abs(p.x - q.x) > tol || Math.abs(p.y - q.y) > tol;
  });
  let change = true;
  while (change && l.length > 3) {
    change = false;
    for (let i = 0; i < l.length; i++) {
      const a = l[(i - 1 + l.length) % l.length], b = l[i], c = l[(i + 1) % l.length];
      const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      if (Math.abs(cross) < tol * Math.max(1, Math.hypot(c.x - a.x, c.y - a.y))) {
        l = l.filter((_, j) => j !== i);
        change = true;
        break;
      }
    }
  }
  return l;
}

/** Point dans un polygone avec trous */
export function pointDansPoly(p: Point, poly: Poly): boolean {
  const dans = (pts: Point[]) => {
    let r = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) r = !r;
    }
    return r;
  };
  return dans(poly.contour) && !poly.trous.some(dans);
}

/** Le polygone est-il orthogonal (côtés parallèles aux axes) ? */
export function estOrthogonal(pts: Point[], tol = 0.01): boolean {
  return pts.every((p, i) => {
    const q = pts[(i + 1) % pts.length];
    return Math.abs(p.x - q.x) < tol || Math.abs(p.y - q.y) < tol;
  });
}

/** Distance d'un point à un segment */
export function distanceSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Arêtes d'un anneau */
export const aretes = (pts: Point[]): [Point, Point][] => pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);

/** Décale un polygone orthogonal (ou convexe) vers l'extérieur de d (approximation par offset des arêtes) */
export function dilater(pts: Point[], d: number): Point[] {
  const n = pts.length;
  // orientation : on veut un décalage vers l'extérieur
  let s = 0;
  for (let i = 0; i < n; i++) s += pts[i].x * pts[(i + 1) % n].y - pts[(i + 1) % n].x * pts[i].y;
  const sens = s > 0 ? 1 : -1; // anti-horaire : la normale extérieure est à droite
  const lignes = pts.map((a, i) => {
    const b = pts[(i + 1) % n];
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1e-9;
    const nx = ((b.y - a.y) / L) * sens, ny = (-(b.x - a.x) / L) * sens;
    return { a: { x: a.x + nx * d, y: a.y + ny * d }, u: { x: (b.x - a.x) / L, y: (b.y - a.y) / L } };
  });
  return pts.map((p, i) => {
    const l1 = lignes[(i - 1 + n) % n], l2 = lignes[i];
    const det = l1.u.x * l2.u.y - l1.u.y * l2.u.x;
    if (Math.abs(det) < 1e-9) return l2.a;
    const t = ((l2.a.x - l1.a.x) * l2.u.y - (l2.a.y - l1.a.y) * l2.u.x) / det;
    return { x: l1.a.x + l1.u.x * t, y: l1.a.y + l1.u.y * t };
  });
}
