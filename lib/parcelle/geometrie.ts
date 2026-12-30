/**
 * parcelle/geometrie.ts — LA PARCELLE RÉELLE (V1.8) : forme, surface, repères, zone constructible
 * ===============================================================================================
 *
 * Deux repères :
 *   - le repère du GÉOMÈTRE : coordonnées des bornes telles qu'elles figurent sur son plan (X, Y en m) ;
 *   - le repère du PLAN : celui des murs (le bâtiment reste parallèle aux axes, comme le dessine le générateur).
 * Passage de l'un à l'autre : plan = implantation + rotation(rotation) × (géomètre − borne 1).
 * À l'implantation automatique, la parcelle est tournée pour que la voie principale soit en bas du plan :
 * la façade d'entrée de la maison lui fait face.
 *
 * Sans bornes, la parcelle est le rectangle largeur × profondeur des versions précédentes (rien ne change).
 */

import type { Borne, Existant, Limite, Point, Projet, Terrain } from "../modele/schema";
import { LimiteSchema, TerrainSchema } from "../modele/schema";
import { aireAnneau, difference, distanceSegment, pointDansPoly, type Poly } from "../geo/polygones";
import { regles, type Regles } from "../regles";

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const rad = Math.PI / 180;
export type XY = { x: number; y: number };

// ============================================================================
// Saisie de la forme
// ============================================================================

/** Bornes d'un rectangle largeur × profondeur (B1 au sud-ouest, sens trigonométrique) */
export function bornesRectangle(largeur: number, profondeur: number): Borne[] {
  return [
    { nom: "B1", x: 0, y: 0 },
    { nom: "B2", x: r3(largeur), y: 0 },
    { nom: "B3", x: r3(largeur), y: r3(profondeur) },
    { nom: "B4", x: 0, y: r3(profondeur) },
  ];
}

/**
 * Polygone saisi par la longueur des côtés et les angles intérieurs.
 * Côté i : de Bi à Bi+1 ; `angle` = angle intérieur à la borne Bi+1 (°). On part de B1 vers l'est,
 * en tournant à gauche (parcelle parcourue dans le sens trigonométrique). Le dernier côté referme la
 * parcelle sur B1 : l'écart de fermeture mesure l'erreur de saisie.
 */
export function bornesDepuisCotes(cotes: { longueur: number; angle: number }[]): { bornes: Borne[]; ecartFermeture: number; sommeAngles: number; sommeAttendue: number } {
  const pts: XY[] = [{ x: 0, y: 0 }];
  let cap = 0;
  for (let i = 0; i < cotes.length; i++) {
    const p = pts[pts.length - 1];
    const q = { x: p.x + cotes[i].longueur * Math.cos(cap * rad), y: p.y + cotes[i].longueur * Math.sin(cap * rad) };
    pts.push(q);
    cap += 180 - cotes[i].angle;
  }
  const fin = pts.pop()!;
  const ecart = Math.hypot(fin.x - pts[0].x, fin.y - pts[0].y);
  return {
    bornes: pts.map((p, i) => ({ nom: `B${i + 1}`, x: r3(p.x), y: r3(p.y) })),
    ecartFermeture: r3(ecart),
    sommeAngles: cotes.reduce((s, c) => s + c.angle, 0),
    sommeAttendue: (cotes.length - 2) * 180,
  };
}

/** Côtés (longueur, angle intérieur à la borne suivante) d'une liste de bornes */
export function cotesDepuisBornes(bornes: XY[]): { longueur: number; angle: number }[] {
  const n = bornes.length;
  const sens = aireSignee(bornes) >= 0 ? 1 : -1;
  return bornes.map((a, i) => {
    const b = bornes[(i + 1) % n], c = bornes[(i + 2) % n];
    const u = { x: b.x - a.x, y: b.y - a.y }, v = { x: c.x - b.x, y: c.y - b.y };
    const tour = Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y) / rad; // virage à gauche (+)
    return { longueur: r2(Math.hypot(u.x, u.y)), angle: r2(180 - tour * sens) };
  });
}

export function aireSignee(pts: XY[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Surface de la parcelle (m²) */
export const surfaceBornes = (bornes: XY[]) => r2(Math.abs(aireSignee(bornes)));

/** Les côtés se croisent-ils (polygone mal saisi) ? */
export function polygoneCroise(pts: XY[]): boolean {
  const n = pts.length;
  const coupe = (a: XY, b: XY, c: XY, d: XY) => {
    const o = (p: XY, q: XY, r: XY) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
    return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
  };
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (coupe(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
  return false;
}

// ============================================================================
// La parcelle dans le repère du plan
// ============================================================================

export type LimitePlan = Limite & { i: number; a: Point; b: Point; longueur: number; normale: Point; recul: number; nom: string };
export type BornePlan = { nom: string; p: Point; geo: XY; z?: number };
export type ParcellePlan = {
  reelle: boolean; // parcelle saisie avec ses bornes (V1.8)
  bornes: BornePlan[];
  contour: Point[];
  limites: LimitePlan[];
  surface: number;
  rotation: number; // ° (repère du géomètre → plan)
  nordPlan: number; // ° (sens horaire) entre le haut du plan et le nord vrai
  versPlan: (q: XY) => Point;
  versGeo: (p: Point) => XY;
  /** angle (°) d'un objet du repère du géomètre dans le plan */
  anglePlan: (a: number) => number;
  boite: { min: Point; max: Point };
};

/** Côtés complétés : un par côté de la parcelle (le premier donne sur la voie s'il n'y en a aucune) */
export function limitesCompletes(t: Pick<Terrain, "limites" | "bornes" | "voie" | "nomVoie">, n: number): Limite[] {
  const l: Limite[] = Array.from({ length: n }, (_, i) => LimiteSchema.parse(t.limites?.[i] ?? { type: "mitoyen" }));
  if (!t.limites?.length && !l.some((x) => x.type === "voie")) l[0] = { ...l[0], type: "voie", nomVoie: t.nomVoie ?? "" };
  return l;
}

/** Rotation qui met la voie principale en bas du plan (façade d'entrée vers la voie) */
export function rotationAuto(bornes: XY[], limites: Limite[]): number {
  const n = bornes.length;
  const sens = aireSignee(bornes) >= 0 ? 1 : -1;
  let k = limites.findIndex((l) => l.type === "voie" && l.rang === "principale");
  if (k < 0) k = limites.findIndex((l) => l.type === "voie");
  if (k < 0) return 0;
  const a = bornes[k], b = bornes[(k + 1) % n];
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  // normale extérieure (à droite pour un parcours trigonométrique)
  const nx = ((b.y - a.y) / L) * sens, ny = (-(b.x - a.x) / L) * sens;
  let rot = -90 - Math.atan2(ny, nx) / rad;
  rot = ((rot % 360) + 540) % 360 - 180;
  return r2(rot);
}

/** Recul imposé le long d'un côté (règles d'implantation) */
export function reculLimite(l: Limite, R: Regles["implantation"]): number {
  if (l.type === "voie") return l.rang === "secondaire" ? R.reculVoieSecondaire : R.reculVoie;
  if (l.type === "mitoyen" && l.enLimite && R.constructionEnLimite >= 0.5) return 0;
  return R.reculLimites;
}

const caches = new WeakMap<object, ParcellePlan>();

/** La parcelle (polygone, bornes, côtés) dans le repère du plan */
export function parcellePlan(projet: Pick<Projet, "terrain" | "regles">, origineDefaut?: Point): ParcellePlan {
  const cle = (projet.terrain ?? projet) as object;
  const deja = !origineDefaut ? caches.get(cle) : undefined;
  if (deja && (deja as ParcellePlan & { _r?: unknown })._r === projet.regles) return deja;
  const t = TerrainSchema.parse(projet.terrain ?? {});
  const reelle = !!t.bornes && t.bornes.length >= 3;
  const bornesGeo: Borne[] = reelle ? t.bornes! : bornesRectangle(t.largeur, t.profondeur);
  const b0 = bornesGeo[0];
  const limites = reelle ? limitesCompletes(t, bornesGeo.length) : limitesRectangle(t);
  let rotation = 0;
  let base: Point;
  if (reelle) {
    rotation = t.implantation?.rotation ?? rotationAuto(bornesGeo, limites);
    base = t.implantation ? { x: t.implantation.x, y: t.implantation.y } : { x: 0, y: 0 };
  } else base = t.origine ?? origineDefaut ?? { x: 0, y: 0 };
  const c = Math.cos(rotation * rad), s = Math.sin(rotation * rad);
  const versPlan = (q: XY): Point => {
    const dx = q.x - b0.x, dy = q.y - b0.y;
    return { x: r3(base.x + c * dx - s * dy), y: r3(base.y + s * dx + c * dy) };
  };
  const versGeo = (p: Point): XY => {
    const dx = p.x - base.x, dy = p.y - base.y;
    return { x: r3(b0.x + c * dx + s * dy), y: r3(b0.y - s * dx + c * dy) };
  };
  const bornes = bornesGeo.map((b, i) => ({ nom: b.nom || `B${i + 1}`, p: versPlan(b), geo: { x: b.x, y: b.y }, z: b.z }));
  const contour = bornes.map((b) => b.p);
  const sens = aireSignee(contour) >= 0 ? 1 : -1;
  const R = regles(projet).implantation;
  const n = contour.length;
  const lims: LimitePlan[] = limites.map((l, i) => {
    const a = contour[i], b = contour[(i + 1) % n];
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1e-9;
    return { ...l, i, a, b, longueur: r2(L), normale: { x: ((b.y - a.y) / L) * sens, y: (-(b.x - a.x) / L) * sens }, recul: reculLimite(l, R), nom: `${bornes[i].nom}–${bornes[(i + 1) % n].nom}` };
  });
  const xs = contour.map((p) => p.x), ys = contour.map((p) => p.y);
  const res: ParcellePlan = {
    reelle,
    bornes,
    contour,
    limites: lims,
    surface: surfaceBornes(contour),
    rotation,
    nordPlan: reelle ? r2(t.nord - rotation) : 0,
    versPlan,
    versGeo,
    anglePlan: (a: number) => a + rotation,
    boite: { min: { x: Math.min(...xs), y: Math.min(...ys) }, max: { x: Math.max(...xs), y: Math.max(...ys) } },
  };
  (res as ParcellePlan & { _r?: unknown })._r = projet.regles;
  if (!origineDefaut) caches.set(cle, res);
  return res;
}

/** Rectangle des versions précédentes : la voie sur le côté choisi */
function limitesRectangle(t: Terrain): Limite[] {
  const ordre = ["sud", "est", "nord", "ouest"] as const;
  return ordre.map((c) => LimiteSchema.parse(c === t.voie ? { type: "voie", nomVoie: t.nomVoie } : { type: "mitoyen" }));
}

/** Côté de la voie (nord, sud, est, ouest du plan) le plus proche de la normale de la voie principale */
export function coteVoiePlan(pp: ParcellePlan): "nord" | "sud" | "est" | "ouest" {
  const v = pp.limites.find((l) => l.type === "voie" && l.rang === "principale") ?? pp.limites.find((l) => l.type === "voie");
  if (!v) return "sud";
  const { x, y } = v.normale;
  return Math.abs(x) > Math.abs(y) ? (x > 0 ? "est" : "ouest") : y > 0 ? "nord" : "sud";
}

/** Voie principale (ou la première voie) */
export const voiePrincipale = (pp: ParcellePlan) => pp.limites.find((l) => l.type === "voie" && l.rang === "principale") ?? pp.limites.find((l) => l.type === "voie") ?? null;

// ============================================================================
// Zone constructible
// ============================================================================

/** Bande des points à moins de d d'un segment (rectangle + deux demi-disques) */
export function bande(a: Point, b: Point, d: number, n = 10): Point[] {
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1e-9;
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const pts: Point[] = [];
  for (let k = 0; k <= n; k++) {
    const t = ang - Math.PI / 2 + (Math.PI * k) / n;
    pts.push({ x: b.x + d * Math.cos(t), y: b.y + d * Math.sin(t) });
  }
  for (let k = 0; k <= n; k++) {
    const t = ang + Math.PI / 2 + (Math.PI * k) / n;
    pts.push({ x: a.x + d * Math.cos(t), y: a.y + d * Math.sin(t) });
  }
  return L > 0 ? pts : pts;
}

export function cercle(c: Point, r: number, n = 20): Point[] {
  return Array.from({ length: n }, (_, k) => ({ x: c.x + r * Math.cos((2 * Math.PI * k) / n), y: c.y + r * Math.sin((2 * Math.PI * k) / n) }));
}

/** Rectangle orienté (centre, dimensions, angle en degrés) */
export function rectangleOriente(c: Point, largeur: number, profondeur: number, angle: number): Point[] {
  const u = { x: Math.cos(angle * rad), y: Math.sin(angle * rad) }, v = { x: -u.y, y: u.x };
  const hl = largeur / 2, hp = profondeur / 2;
  return [
    { x: c.x - u.x * hl - v.x * hp, y: c.y - u.y * hl - v.y * hp },
    { x: c.x + u.x * hl - v.x * hp, y: c.y + u.y * hl - v.y * hp },
    { x: c.x + u.x * hl + v.x * hp, y: c.y + u.y * hl + v.y * hp },
    { x: c.x - u.x * hl + v.x * hp, y: c.y - u.y * hl + v.y * hp },
  ];
}

const plusGrand = (l: Poly[]): Poly | null => (l.length ? l.reduce((m, p) => (aireAnneau(p.contour) > aireAnneau(m.contour) ? p : m)) : null);

/** Zone constructible : parcelle moins les reculs (distance de chaque point à chaque limite ≥ son recul) */
export function zoneConstructible(pp: ParcellePlan): Poly | null {
  const bandes = pp.limites.filter((l) => l.recul > 1e-6).map((l) => bande(l.a, l.b, l.recul));
  return plusGrand(difference([pp.contour], bandes));
}

/** Existants dans le plan (polygone d'emprise, marge comprise pour ceux qu'on évite) */
export type ExistantPlan = Existant & { p: Point; poly: Point[]; obstacle: Point[] | null };
export function existantsPlan(projet: Pick<Projet, "terrain" | "regles">): ExistantPlan[] {
  const pp = parcellePlan(projet);
  const R = regles(projet).implantation;
  return (projet.terrain?.existants ?? []).map((e) => {
    const p = pp.versPlan(e);
    let poly: Point[];
    let obstacle: Point[] | null = null;
    if (e.type === "construction") {
      poly = rectangleOriente(p, e.largeur, e.profondeur, pp.anglePlan(e.rotation));
      if (e.garder) obstacle = rectangleOriente(p, e.largeur + 2 * R.margeExistant, e.profondeur + 2 * R.margeExistant, pp.anglePlan(e.rotation));
    } else if (e.type === "servitude") {
      const q = pp.versPlan({ x: e.x2 ?? e.x, y: e.y2 ?? e.y });
      poly = bande(p, q, e.largeur / 2, 2);
      obstacle = poly;
    } else if (e.type === "arbre") {
      poly = cercle(p, e.rayon);
      if (e.garder) obstacle = cercle(p, e.rayon + R.margeArbre);
    } else if (e.type === "puits") {
      poly = cercle(p, Math.max(0.6, e.rayon > 2 ? 0.75 : e.rayon));
      obstacle = cercle(p, 1.5);
    } else {
      poly = cercle(p, 0.3, 8);
      obstacle = e.type === "poteau" ? cercle(p, 0.8, 8) : null;
    }
    return { ...e, p, poly, obstacle };
  });
}

/** Zone libre pour le bâtiment : zone constructible moins les arbres gardés, constructions, servitudes, puits et poteaux (avec leur marge) */
export function zoneLibre(projet: Pick<Projet, "terrain" | "regles">): Poly | null {
  const zone = zoneConstructible(parcellePlan(projet));
  if (!zone) return null;
  const obst = existantsPlan(projet).filter((e) => e.obstacle).map((e) => e.obstacle!);
  if (!obst.length) return zone;
  return plusGrand(difference([zone], obst));
}

/** Plus grand rectangle parallèle aux axes contenu dans un polygone (trame de `pas` m) */
export function plusGrandRectangle(poly: Poly, pas = 0.25): { x0: number; y0: number; x1: number; y1: number } | null {
  const xs = poly.contour.map((p) => p.x), ys = poly.contour.map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const nx = Math.ceil((Math.max(...xs) - x0) / pas), ny = Math.ceil((Math.max(...ys) - y0) / pas);
  if (nx <= 0 || ny <= 0 || nx * ny > 400_000) return null;
  // cellule pleine si ses 4 coins (légèrement rentrés) sont dans le polygone
  const plein: boolean[][] = [];
  const e = 1e-4;
  for (let j = 0; j < ny; j++) {
    const ligne: boolean[] = [];
    for (let i = 0; i < nx; i++) {
      const cx0 = x0 + i * pas + e, cy0 = y0 + j * pas + e, cx1 = x0 + (i + 1) * pas - e, cy1 = y0 + (j + 1) * pas - e;
      ligne.push([{ x: cx0, y: cy0 }, { x: cx1, y: cy0 }, { x: cx1, y: cy1 }, { x: cx0, y: cy1 }].every((p) => pointDansPoly(p, poly)));
    }
    plein.push(ligne);
  }
  // histogrammes ligne par ligne
  const h = new Array(nx).fill(0);
  let best = { aire: 0, i0: 0, i1: 0, j0: 0, j1: 0 };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) h[i] = plein[j][i] ? h[i] + 1 : 0;
    const pile: number[] = [];
    for (let i = 0; i <= nx; i++) {
      const hi = i < nx ? h[i] : 0;
      while (pile.length && h[pile[pile.length - 1]] >= hi) {
        const top = pile.pop()!;
        const haut = h[top];
        const gauche = pile.length ? pile[pile.length - 1] + 1 : 0;
        const aire = haut * (i - gauche);
        if (aire > best.aire) best = { aire, i0: gauche, i1: i, j0: j - haut + 1, j1: j + 1 };
      }
      pile.push(i);
    }
  }
  if (!best.aire) return null;
  return { x0: r3(x0 + best.i0 * pas), y0: r3(y0 + best.j0 * pas), x1: r3(x0 + best.i1 * pas), y1: r3(y0 + best.j1 * pas) };
}

// ============================================================================
// Relief : altitudes aux bornes
// ============================================================================

/** Altitude du terrain naturel en un point du plan (plan moyen des bornes + correction près des bornes) */
export function altitudeParcelle(pp: ParcellePlan, p: Point): number | null {
  const pts = pp.bornes.filter((b) => typeof b.z === "number");
  if (pts.length < 3) return null;
  const plan = planMoyen(pp);
  if (!plan) return null;
  const zPlan = (q: Point) => plan.a * q.x + plan.b * q.y + plan.c;
  // correction pondérée par l'inverse du carré des distances (exacte aux bornes)
  let sw = 0, sz = 0;
  for (const b of pts) {
    const d2 = (b.p.x - p.x) ** 2 + (b.p.y - p.y) ** 2;
    if (d2 < 1e-8) return b.z!;
    const w = 1 / d2;
    sw += w;
    sz += w * (b.z! - zPlan(b.p));
  }
  return zPlan(p) + sz / sw;
}

const plans = new WeakMap<ParcellePlan, { a: number; b: number; c: number } | null>();
/** Plan moyen (moindres carrés) passant par les altitudes des bornes : z = a·x + b·y + c */
export function planMoyen(pp: ParcellePlan): { a: number; b: number; c: number } | null {
  if (plans.has(pp)) return plans.get(pp)!;
  const pts = pp.bornes.filter((b) => typeof b.z === "number");
  let res: { a: number; b: number; c: number } | null = null;
  if (pts.length >= 3) {
    const n = pts.length;
    const mx = pts.reduce((s, b) => s + b.p.x, 0) / n, my = pts.reduce((s, b) => s + b.p.y, 0) / n, mz = pts.reduce((s, b) => s + b.z!, 0) / n;
    let sxx = 0, sxy = 0, syy = 0, sxz = 0, syz = 0;
    for (const b of pts) {
      const x = b.p.x - mx, y = b.p.y - my, z = b.z! - mz;
      sxx += x * x;
      sxy += x * y;
      syy += y * y;
      sxz += x * z;
      syz += y * z;
    }
    const det = sxx * syy - sxy * sxy;
    if (Math.abs(det) > 1e-9) {
      const a = (sxz * syy - syz * sxy) / det, b = (syz * sxx - sxz * sxy) / det;
      res = { a, b, c: mz - a * mx - b * my };
    }
  }
  plans.set(pp, res);
  return res;
}

/** Pente moyenne de la parcelle (%) d'après les altitudes des bornes */
export function penteParcelle(pp: ParcellePlan): number {
  const p = planMoyen(pp);
  return p ? r2(Math.hypot(p.a, p.b) * 100) : 0;
}

// ============================================================================
// Distances
// ============================================================================

/** Distance d'un polygone (ou point) à une limite de la parcelle */
export function distanceAuSegment(pts: Point[], a: Point, b: Point): number {
  let d = Infinity;
  for (const p of pts) d = Math.min(d, distanceSegment(p, a, b));
  // segment qui traverse le polygone
  for (const q of [a, b]) if (pts.length >= 3 && pointDansPoly(q, { contour: pts, trous: [] })) return 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    d = Math.min(d, distanceSegment(a, p, q), distanceSegment(b, p, q));
  }
  return d;
}

/** Les segments [a, b] et [c, d] se coupent-ils ? */
function seCoupent(a: Point, b: Point, c: Point, d: Point): boolean {
  const o = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(a, b, c), d2 = o(a, b, d), d3 = o(c, d, a), d4 = o(c, d, b);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
const dansAnneau = (p: Point, pts: Point[]) => pointDansPoly(p, { contour: pts, trous: [] });

/** Distance entre deux polygones (0 s'ils se touchent ou se chevauchent) — calcul direct, rapide */
export function distancePolys(A: Point[], B: Point[]): number {
  if (!A.length || !B.length) return Infinity;
  if (dansAnneau(A[0], B) || dansAnneau(B[0], A)) return 0;
  let d = Infinity;
  for (let i = 0; i < A.length; i++) {
    const a = A[i], b = A[(i + 1) % A.length];
    for (let j = 0; j < B.length; j++) {
      const c = B[j], e = B[(j + 1) % B.length];
      if (seCoupent(a, b, c, e)) return 0;
      d = Math.min(d, distanceSegment(a, c, e), distanceSegment(c, a, b));
    }
  }
  return d;
}

/** Distance d'un point à un polygone (0 dedans) */
export function distancePointPoly(p: Point, A: Point[]): number {
  if (dansAnneau(p, A)) return 0;
  let d = Infinity;
  for (let i = 0; i < A.length; i++) d = Math.min(d, distanceSegment(p, A[i], A[(i + 1) % A.length]));
  return d;
}

/** Le polygone A est-il entièrement dans le polygone (sans trous) `zone` ? */
export function contenuDans(A: Point[], zone: Point[], tol = 1e-6): boolean {
  for (const p of A) if (!dansAnneau(p, zone) && distancePointPoly(p, zone) > tol) return false;
  for (const q of zone) if (dansAnneau(q, A) && distancePointPoly(q, A) > tol) return false;
  for (let i = 0; i < A.length; i++)
    for (let j = 0; j < zone.length; j++) if (seCoupent(A[i], A[(i + 1) % A.length], zone[j], zone[(j + 1) % zone.length])) return false;
  return true;
}

/** Part d'un polygone hors d'un autre (m²) */
export function aireHors(A: Point[], zone: Poly): number {
  return difference([A], [zone]).reduce((s, p) => s + aireAnneau(p.contour) - p.trous.reduce((t, h) => t + aireAnneau(h), 0), 0);
}
