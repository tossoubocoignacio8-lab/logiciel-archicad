/**
 * geometrie.ts — petits calculs de géométrie utilisés partout
 * (longueurs, surfaces, projections, intersections...)
 */

import type { Mur, Ouverture, Point, Projet } from "./schema";

/** Distance entre deux points */
export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Longueur d'un mur (le long de son axe) */
export function longueurMur(mur: Mur): number {
  return distance(mur.debut, mur.fin);
}

/** Direction d'un mur : vecteur de longueur 1 qui va du début vers la fin */
export function directionMur(mur: Mur): Point {
  const l = longueurMur(mur) || 1;
  return { x: (mur.fin.x - mur.debut.x) / l, y: (mur.fin.y - mur.debut.y) / l };
}

/** Point situé à `d` mètres du début du mur, sur son axe */
export function pointSurMur(mur: Mur, d: number): Point {
  const u = directionMur(mur);
  return { x: mur.debut.x + u.x * d, y: mur.debut.y + u.y * d };
}

/**
 * Projette un point sur l'axe d'un mur.
 * Renvoie la distance depuis le début du mur (`t`, limitée au mur)
 * et la distance entre le point et l'axe (`ecart`).
 */
export function projeterSurMur(mur: Mur, p: Point): { t: number; ecart: number } {
  const u = directionMur(mur);
  const l = longueurMur(mur);
  const t = Math.max(0, Math.min(l, (p.x - mur.debut.x) * u.x + (p.y - mur.debut.y) * u.y));
  const q = pointSurMur(mur, t);
  return { t, ecart: distance(p, q) };
}

/** Surface d'un polygone (formule du « lacet »), toujours positive */
export function surfacePolygone(points: Point[]): number {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/** Centre de gravité d'un polygone (pour placer le nom d'une pièce) */
export function centrePolygone(points: Point[]): Point {
  let aire = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const f = a.x * b.y - b.x * a.y;
    aire += f;
    cx += (a.x + b.x) * f;
    cy += (a.y + b.y) * f;
  }
  if (Math.abs(aire) < 1e-9) {
    // polygone plat : on prend la moyenne des points
    const n = points.length || 1;
    return { x: points.reduce((s, p) => s + p.x, 0) / n, y: points.reduce((s, p) => s + p.y, 0) / n };
  }
  return { x: cx / (3 * aire), y: cy / (3 * aire) };
}

/** Le point est-il à l'intérieur du polygone ? (méthode du rayon) */
export function pointDansPolygone(p: Point, poly: Point[]): boolean {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      dedans = !dedans;
    }
  }
  return dedans;
}

/**
 * Intersection de deux segments [a1,a2] et [b1,b2].
 * Renvoie la fraction le long du premier (ta) et du second (tb), ou null.
 */
export function intersectionSegments(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
): { ta: number; tb: number } | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const den = dax * dby - day * dbx;
  if (Math.abs(den) < 1e-12) return null; // segments parallèles
  const ta = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / den;
  const tb = ((b1.x - a1.x) * day - (b1.y - a1.y) * dax) / den;
  if (ta < 0 || ta > 1 || tb < 0 || tb > 1) return null;
  return { ta, tb };
}

/** Toutes les ouvertures (portes + fenêtres) d'un mur, triées le long du mur */
export function ouverturesDuMur(projet: Projet, murId: string): (Ouverture & { type: "porte" | "fenetre" })[] {
  return [
    ...projet.portes.filter((o) => o.murId === murId).map((o) => ({ ...o, type: "porte" as const })),
    ...projet.fenetres.filter((o) => o.murId === murId).map((o) => ({ ...o, type: "fenetre" as const })),
  ].sort((a, b) => a.position - b.position);
}

/** Rectangle englobant de tout le projet (murs + dalles + pièces) */
export function boiteEnglobante(projet: Projet): { min: Point; max: Point } | null {
  const pts: Point[] = [];
  for (const m of projet.murs) pts.push(m.debut, m.fin);
  for (const d of projet.dalles) pts.push(...d.contour);
  for (const p of projet.pieces) pts.push(...p.contour);
  if (!pts.length) return null;
  return {
    min: { x: Math.min(...pts.map((p) => p.x)), y: Math.min(...pts.map((p) => p.y)) },
    max: { x: Math.max(...pts.map((p) => p.x)), y: Math.max(...pts.map((p) => p.y)) },
  };
}

/** Arrondit au centimètre (évite les 3.0000000004) */
export function arrondi(v: number, pas = 0.01): number {
  const n = Math.round(v / pas) * pas;
  return Number(n.toFixed(6)); // supprime les poussières de calcul (1.4000000000000001 → 1.4)
}

/** Formate une valeur en mètres pour l'affichage (« 3,25 m ») */
export function formatM(v: number, decimales = 2): string {
  return v.toFixed(decimales).replace(".", ",");
}

/**
 * Découpe un mur en « morceaux pleins » autour de ses ouvertures.
 * Utilisé par la 3D, les façades et la coupe.
 * Chaque morceau : de `debut` à `fin` le long du mur, de `bas` à `haut` en hauteur.
 *
 * Simplification : le mur est prolongé d'une demi-épaisseur à chaque extrémité,
 * pour que les angles entre murs soient bien fermés.
 */
export function morceauxDeMur(
  projet: Projet,
  mur: Mur,
): { debut: number; fin: number; bas: number; haut: number }[] {
  const L = longueurMur(mur);
  const e2 = mur.epaisseur / 2;
  const H = mur.hauteur;
  const morceaux: { debut: number; fin: number; bas: number; haut: number }[] = [];
  let curseur = -e2;
  for (const o of ouverturesDuMur(projet, mur.id)) {
    const g = Math.max(curseur, o.position - o.largeur / 2);
    const d = Math.min(L + e2, o.position + o.largeur / 2);
    if (d <= g) continue;
    if (g > curseur) morceaux.push({ debut: curseur, fin: g, bas: 0, haut: H });
    if (o.allege > 0) morceaux.push({ debut: g, fin: d, bas: 0, haut: Math.min(H, o.allege) });
    const dessus = o.allege + o.hauteur;
    if (dessus < H) morceaux.push({ debut: g, fin: d, bas: dessus, haut: H });
    curseur = d;
  }
  if (curseur < L + e2) morceaux.push({ debut: curseur, fin: L + e2, bas: 0, haut: H });
  return morceaux;
}

/**
 * Côté d'un point par rapport à l'axe d'un mur :
 * « gauche » ou « droite » en regardant du début vers la fin du mur.
 */
export function coteDuMur(mur: Mur, p: Point): "gauche" | "droite" {
  const u = directionMur(mur);
  return u.x * (p.y - mur.debut.y) - u.y * (p.x - mur.debut.x) >= 0 ? "gauche" : "droite";
}

/** La pièce qui touche une face du mur (ou null si la face donne sur l'extérieur) */
export function pieceDuCote(projet: Projet, mur: Mur, cote: "gauche" | "droite") {
  const u = directionMur(mur);
  const s = cote === "gauche" ? 1 : -1;
  const d = mur.epaisseur / 2 + 0.05;
  // on teste plusieurs points le long du mur (une ouverture ou un angle peut tromper un seul point)
  for (const f of [0.5, 0.25, 0.75]) {
    const c = pointSurMur(mur, longueurMur(mur) * f);
    const q = { x: c.x - u.y * d * s, y: c.y + u.x * d * s };
    const piece = projet.pieces.find((p) => pointDansPolygone(q, p.contour));
    if (piece) return piece;
  }
  return null;
}

/**
 * Le côté EXTÉRIEUR d'un mur (là où on pose les volets, les grilles...).
 * C'est la face sans pièce ; si les deux faces (ou aucune) touchent une pièce : la droite.
 */
export function coteExterieur(projet: Projet, mur: Mur): "gauche" | "droite" {
  const g = pieceDuCote(projet, mur, "gauche");
  const d = pieceDuCote(projet, mur, "droite");
  if (g && !d) return "droite";
  if (d && !g) return "gauche";
  return "droite";
}
