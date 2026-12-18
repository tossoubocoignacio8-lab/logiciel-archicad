/**
 * verification/outils.ts — PETITS OUTILS GÉOMÉTRIQUES DU VÉRIFICATEUR
 * ===================================================================
 *
 * Rectangles tournés, test de chevauchement (méthode des axes séparateurs),
 * zones devant les portes et les fenêtres, intervalles libres le long d'un mur.
 * Tout est en mètres, dans le repère du plan (X est, Y nord).
 */

import type { Mobilier, Mur, Piece, Point, Projet } from "../modele/schema";
import { directionMur, longueurMur, pointDansPolygone, pointSurMur } from "../modele/geometrie";
import { dimensionsMobilier, localVersPlan, objetCatalogue, typePorte } from "../catalogue";

export type Poly = Point[];
export type Intervalle = [number, number];

// ---------------------------------------------------------------------------
// Polygones
// ---------------------------------------------------------------------------

/** Deux polygones CONVEXES se chevauchent-ils ? (axes séparateurs ; un simple contact ne compte pas) */
export function polysSeCoupent(a: Poly, b: Poly, tolerance = 0.002): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const nx = -(q.y - p.y);
      const ny = q.x - p.x;
      const l = Math.hypot(nx, ny);
      if (l < 1e-9) continue;
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (const s of a) {
        const v = (s.x * nx + s.y * ny) / l;
        minA = Math.min(minA, v);
        maxA = Math.max(maxA, v);
      }
      for (const s of b) {
        const v = (s.x * nx + s.y * ny) / l;
        minB = Math.min(minB, v);
        maxB = Math.max(maxB, v);
      }
      if (maxA <= minB + tolerance || maxB <= minA + tolerance) return false;
    }
  }
  return true;
}

export function distancePointSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Distance d'un point à un polygone convexe (0 s'il est dedans) */
export function distancePointPoly(p: Point, poly: Poly): number {
  if (pointDansPolygone(p, poly)) return 0;
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) d = Math.min(d, distancePointSegment(p, poly[i], poly[(i + 1) % poly.length]));
  return d;
}

/** Distance d'un point au bord d'un polygone */
export function distanceAuBord(p: Point, poly: Poly): number {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) d = Math.min(d, distancePointSegment(p, poly[i], poly[(i + 1) % poly.length]));
  return d;
}

export function centre(poly: Poly): Point {
  return { x: poly.reduce((s, p) => s + p.x, 0) / poly.length, y: poly.reduce((s, p) => s + p.y, 0) / poly.length };
}

// ---------------------------------------------------------------------------
// Murs
// ---------------------------------------------------------------------------

/** Point à la distance d du début du mur, décalé de `decalage` vers la GAUCHE du mur */
export function pointDecale(mur: Mur, d: number, decalage: number): Point {
  const u = directionMur(mur);
  const c = pointSurMur(mur, d);
  return { x: c.x - u.y * decalage, y: c.y + u.x * decalage };
}

/** Bande le long d'un mur, de d1 à d2, entre deux décalages (gauche positive) */
export function bandeMur(mur: Mur, d1: number, d2: number, o1: number, o2: number): Poly {
  return [pointDecale(mur, d1, o1), pointDecale(mur, d2, o1), pointDecale(mur, d2, o2), pointDecale(mur, d1, o2)];
}

/** Le « corps » d'un mur (rectangle de son épaisseur), légèrement rétréci pour ignorer les contacts */
export function corpsMur(mur: Mur, retrait = 0.005): Poly {
  const e = mur.epaisseur / 2 - retrait;
  return bandeMur(mur, 0, longueurMur(mur), -e, e);
}

/** La pièce qui contient un point (ou null : extérieur) */
export function pieceAuPoint(projet: Projet, p: Point, niveauId?: string): Piece | null {
  return projet.pieces.find((x) => (!niveauId || x.niveauId === niveauId) && pointDansPolygone(p, x.contour)) ?? null;
}

/** Les pièces de part et d'autre d'un mur, à la distance d de son début */
export function piecesDeChaqueCote(projet: Projet, mur: Mur, d: number): { gauche: Piece | null; droite: Piece | null } {
  const o = mur.epaisseur / 2 + 0.1;
  return {
    gauche: pieceAuPoint(projet, pointDecale(mur, d, o), mur.niveauId),
    droite: pieceAuPoint(projet, pointDecale(mur, d, -o), mur.niveauId),
  };
}

/**
 * Zones d'un mur où l'on ne peut pas percer : ses extrémités et chaque croisement
 * avec un autre mur (angle, mur en T), élargies de `marge` (0,10 m par défaut).
 */
export function zonesJonction(projet: Projet, mur: Mur, marge = 0.1): Intervalle[] {
  const L = longueurMur(mur);
  const u = directionMur(mur);
  const zones: Intervalle[] = [
    [-1, 0.05],
    [L - 0.05, L + 1],
  ];
  for (const o of projet.murs) {
    if (o.id === mur.id || o.niveauId !== mur.niveauId) continue;
    const v = directionMur(o);
    const Lo = longueurMur(o);
    const croix = u.x * v.y - u.y * v.x;
    if (Math.abs(croix) < 0.1) continue; // murs parallèles : pas de jonction en travers
    // intersection des deux axes : debut + u·t = o.debut + v·s
    const wx = o.debut.x - mur.debut.x;
    const wy = o.debut.y - mur.debut.y;
    const t = (wx * v.y - wy * v.x) / croix;
    const s = (wx * u.y - wy * u.x) / croix;
    const ho = o.epaisseur / 2 / Math.abs(croix); // demi-largeur de l'autre mur, mesurée le long de ce mur
    if (t < -ho - 0.02 || t > L + ho + 0.02) continue;
    if (s < -mur.epaisseur / 2 - 0.02 || s > Lo + mur.epaisseur / 2 + 0.02) continue;
    zones.push([t - ho - marge, t + ho + marge]);
  }
  return zones;
}

/** Intervalles [a, b] d'un mur encore libres (sans jonction ni autre ouverture) */
export function intervallesLibres(projet: Projet, mur: Mur, ignorer: Set<string> = new Set(), ecart = 0.1): Intervalle[] {
  const L = longueurMur(mur);
  const interdits = zonesJonction(projet, mur, 0.1);
  for (const o of [...projet.portes, ...projet.fenetres]) {
    if (o.murId !== mur.id || ignorer.has(o.id)) continue;
    interdits.push([o.position - o.largeur / 2 - ecart, o.position + o.largeur / 2 + ecart]);
  }
  return soustraire([[0, L]], interdits);
}

/** Retire des intervalles une liste de zones interdites */
export function soustraire(base: Intervalle[], interdits: Intervalle[]): Intervalle[] {
  let res = base.map((i) => [...i] as Intervalle);
  for (const [a, b] of interdits) {
    const suivant: Intervalle[] = [];
    for (const [c, d] of res) {
      if (b <= c || a >= d) suivant.push([c, d]);
      else {
        if (a > c) suivant.push([c, a]);
        if (b < d) suivant.push([b, d]);
      }
    }
    res = suivant;
  }
  return res.filter(([a, b]) => b - a > 1e-6);
}

export function intersecter(a: Intervalle[], b: Intervalle[]): Intervalle[] {
  const res: Intervalle[] = [];
  for (const [x1, x2] of a) for (const [y1, y2] of b) {
    const lo = Math.max(x1, y1);
    const hi = Math.min(x2, y2);
    if (hi - lo > 1e-6) res.push([lo, hi]);
  }
  return res;
}

/** Position (centre) la plus proche de `prefere` où une ouverture de largeur `l` tient dans un intervalle libre */
export function placerDansIntervalles(intervalles: Intervalle[], l: number, prefere: number): number | null {
  let meilleur: number | null = null;
  for (const [a, b] of intervalles) {
    if (b - a < l - 1e-6) continue;
    const c = Math.min(Math.max(prefere, a + l / 2), b - l / 2);
    if (meilleur === null || Math.abs(c - prefere) < Math.abs(meilleur - prefere)) meilleur = c;
  }
  return meilleur === null ? null : Math.round(meilleur * 100) / 100;
}

/**
 * Portions d'un mur qui séparent la pièce `piece` de l'extérieur (exterieur = true)
 * ou de la pièce `autre`. Échantillonnage tous les 5 cm.
 */
export function portionsVers(projet: Projet, mur: Mur, piece: Piece, autre: Piece | null): Intervalle[] {
  const L = longueurMur(mur);
  const pas = 0.05;
  const res: Intervalle[] = [];
  let debut: number | null = null;
  for (let d = 0; d <= L + 1e-9; d += pas) {
    const c = piecesDeChaqueCote(projet, mur, d);
    const ok =
      (c.gauche?.id === piece.id && (autre ? c.droite?.id === autre.id : !c.droite)) ||
      (c.droite?.id === piece.id && (autre ? c.gauche?.id === autre.id : !c.gauche));
    if (ok && debut === null) debut = d;
    if (!ok && debut !== null) {
      res.push([debut, d - pas]);
      debut = null;
    }
  }
  if (debut !== null) res.push([debut, L]);
  return res.filter(([a, b]) => b - a > 0.05);
}

// ---------------------------------------------------------------------------
// Portes et fenêtres : zones à garder libres
// ---------------------------------------------------------------------------

/** Côté (gauche = +1, droite = −1) vers lequel une porte s'ouvre (même règle que le dessin du plan) */
export function coteInterieur(projet: Projet, mur: Mur, d: number): 1 | -1 {
  const c = piecesDeChaqueCote(projet, mur, d);
  if (c.gauche && !c.droite) return 1;
  if (c.droite && !c.gauche) return -1;
  return 1; // mur intérieur : vers la gauche (comme le dessin)
}

/** Zones d'une porte à garder libres : le débattement côté intérieur et un palier de 50 cm de l'autre côté */
export function zonesPorte(projet: Projet, mur: Mur, o: { position: number; largeur: number; typeId?: string }): Poly[] {
  const s = coteInterieur(projet, mur, o.position);
  const e2 = mur.epaisseur / 2;
  const d1 = o.position - o.largeur / 2;
  const d2 = o.position + o.largeur / 2;
  const f = typePorte(o.typeId)?.fonctionnement ?? "battant";
  const profondeur = f === "battant" ? o.largeur : f === "double-battant" ? o.largeur / 2 : 0.5;
  return [bandeMur(mur, d1, d2, s * e2, s * (e2 + profondeur)), bandeMur(mur, d1, d2, -s * e2, -s * (e2 + 0.5))];
}

/** Zone de 40 cm devant une fenêtre, côté intérieur (ou des deux côtés pour un mur intérieur) */
export function zonesFenetre(projet: Projet, mur: Mur, o: { position: number; largeur: number }): Poly[] {
  const c = piecesDeChaqueCote(projet, mur, o.position);
  const e2 = mur.epaisseur / 2;
  const d1 = o.position - o.largeur / 2;
  const d2 = o.position + o.largeur / 2;
  const res: Poly[] = [];
  if (c.gauche) res.push(bandeMur(mur, d1, d2, e2, e2 + 0.4));
  if (c.droite) res.push(bandeMur(mur, d1, d2, -e2, -e2 - 0.4));
  return res;
}

// ---------------------------------------------------------------------------
// Meubles
// ---------------------------------------------------------------------------

/** Rectangle du repère local d'un meuble, converti sur le plan */
export function rectLocal(m: Pick<Mobilier, "x" | "y" | "rotation">, x0: number, y0: number, x1: number, y1: number): Poly {
  return [localVersPlan(m, x0, y0), localVersPlan(m, x1, y0), localVersPlan(m, x1, y1), localVersPlan(m, x0, y1)];
}

/** Encombrement d'un meuble (rétréci de `retrait` pour tolérer les contacts) */
export function empreinte(m: Mobilier, retrait = 0.01): Poly {
  const { largeur: l, profondeur: p } = dimensionsMobilier(m);
  const r = Math.min(retrait, l / 4, p / 4);
  return rectLocal(m, -l / 2 + r, -p / 2 + r, l / 2 - r, p / 2 - r);
}

export const formeDe = (m: Mobilier) => objetCatalogue(m.catalogueId)?.forme ?? "";
export const nomMeuble = (m: Mobilier) => objetCatalogue(m.catalogueId)?.nom ?? m.catalogueId;
