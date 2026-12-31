/**
 * toitures/index.ts — LE MOTEUR DE TOITURES
 * ========================================
 *
 * Principe (exact pour les plans orthogonaux en L, T, U…) :
 *  1. l'emprise à couvrir est découpée en RECTANGLES (grille des abscisses et ordonnées des angles) ;
 *  2. chaque rectangle reçoit la forme choisie : un petit nombre de VERSANTS plans
 *     (z = a·x + b·y + c) chacun valable dans une région convexe du rectangle ;
 *  3. là où les rectangles se recouvrent, on garde en chaque point le versant le plus HAUT
 *     (« enveloppe supérieure ») : les NOUES et les ARÊTIERS apparaissent d'eux-mêmes.
 *     Pour les 4 versants, les rectangles sont prolongés au maximum (résultat identique au
 *     « squelette droit », méthode de référence) ; pour les 2 versants, chaque aile est prolongée
 *     jusqu'au faîtage de sa voisine.
 *  4. les arêtes des versants visibles sont classées : faîtage, arêtier, noue, égout, rive, acrotère.
 *
 * Toutes les longueurs en mètres, pentes en fraction (0,30 = 30 %).
 */

import type { Point, Projet, Toiture, ZoneToiture } from "../modele/schema";
import { ToitureSchema } from "../modele/schema";
import { difference, intersection, union, estOrthogonal, dilater, aireAnneau, simplifier, pointDansPoly, type Poly } from "../geo/polygones";
import { empreinteNiveau, infosNiveau, niveauxTries } from "../niveaux";
import { couverture } from "../catalogue/v2";
import { regles } from "../regles";

export type Point3 = { x: number; y: number; z: number };
export type FormeToit = Toiture["type"];
type Plan = { a: number; b: number; c: number }; // z = a x + b y + c
type Rect = { x0: number; y0: number; x1: number; y1: number };
export type FaceToit = { plan: Plan; region: Point[]; nom: string };
export type Versant = { nom: string; pts: Point3[]; trous: Point3[][]; plan: Plan; pente: number; surfaceProjetee: number; descente: Point | null };
export type GenreArete = "faitage" | "aretier" | "egout" | "rive" | "acrotere" | "noue";
export type Arete = { a: Point3; b: Point3; genre: GenreArete };
export type Pignon = { a: Point; b: Point; profil: { t: number; z: number }[] }; // mur sous le toit (z du dessous de la couverture)

export type PartieToit = {
  id: string;
  niveauId: string;
  nom: string;
  reglages: Toiture;
  forme: FormeToit;
  couverture: string; // id du catalogue
  pente: number; // fraction
  murs: Poly; // emprise (faces extérieures des murs)
  bord: Point[]; // contour extérieur (débords compris)
  zArase: number; // haut des murs (altitude absolue)
  zEgout: number;
  zHaut: number;
  epaisseur: number;
  acrotere: number; // terrasse : hauteur au-dessus de la dalle
  accessible: boolean;
  versants: Versant[];
  aretes: Arete[];
  pignons: Pignon[];
  verticales: { a: Point; b: Point; z0: number; z1: number }[]; // vitrages verticaux des sheds
  bordsAcrotere: [Point, Point][]; // acrotère (terrasse) : arêtes du contour, sauf contre un mur plus haut
  gouttieres: { a: Point; b: Point }[];
  descentes: { p: Point; diametre: number }[];
  fleches: { p: Point; dir: Point; pente: number }[]; // sens d'écoulement (plan de toiture)
  surfaceProjetee: number;
  surfaceRampant: number;
  hauteur: (x: number, y: number) => number | null;
};

const EPS = 1e-4;
const r4 = (v: number) => Math.round(v * 10000) / 10000;
const zDe = (p: Plan, x: number, y: number) => p.a * x + p.b * y + p.c;

/** Découpe un polygone convexe par le demi-plan A·x + B·y + C ≤ 0 */
function couper(poly: Point[], A: number, B: number, C: number): Point[] {
  const res: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const fp = A * p.x + B * p.y + C, fq = A * q.x + B * q.y + C;
    if (fp <= 1e-9) res.push(p);
    if ((fp < -1e-9 && fq > 1e-9) || (fp > 1e-9 && fq < -1e-9)) {
      const t = fp / (fp - fq);
      res.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
  }
  return res.length >= 3 && aireAnneau(res) > 1e-6 ? res : [];
}
const rectPts = (r: Rect): Point[] => [{ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y0 }, { x: r.x1, y: r.y1 }, { x: r.x0, y: r.y1 }];

/** Versants d'une forme sur un rectangle (z0 = altitude de l'égout au bord du rectangle) */
export function facesRectangle(r: Rect, forme: FormeToit, s: number, z0: number, o: { faitageX: boolean; bas?: "nord" | "sud" | "est" | "ouest" }): FaceToit[] {
  const L = r.x1 - r.x0, P = r.y1 - r.y0;
  const sud: Plan = { a: 0, b: s, c: z0 - s * r.y0 };
  const nord: Plan = { a: 0, b: -s, c: z0 + s * r.y1 };
  const ouest: Plan = { a: s, b: 0, c: z0 - s * r.x0 };
  const est: Plan = { a: -s, b: 0, c: z0 + s * r.x1 };
  const decaler = (p: Plan, dz: number): Plan => ({ ...p, c: p.c + dz });
  const pente = (p: Plan, k: number, ref: Plan): Plan => ({ a: p.a * k, b: p.b * k, c: ref.c }); // même bord, pente × k (rempli ci-dessous)
  void pente;
  let planes: { p: Plan; nom: string }[];
  let mode: "min" | "max" = "min";
  if (forme === "terrasse") return [{ plan: { a: 0, b: 0, c: z0 }, region: rectPts(r), nom: "Toiture-terrasse" }];
  if (forme === "1-pan") {
    const bas = o.bas ?? "sud";
    const p = bas === "sud" ? sud : bas === "nord" ? nord : bas === "ouest" ? ouest : est;
    return [{ plan: p, region: rectPts(r), nom: "Versant unique" }];
  }
  if (forme === "sheds") {
    // dents de scie : bandes perpendiculaires au grand côté, vitrage vertical tourné vers le nord (ou l'est)
    const faces: FaceToit[] = [];
    const suivantY = o.faitageX; // bandes empilées selon Y
    const D = suivantY ? P : L;
    const n = Math.max(1, Math.round(D / 4));
    const pas = D / n;
    for (let k = 0; k < n; k++) {
      if (suivantY) {
        const y0 = r.y0 + k * pas;
        faces.push({ plan: { a: 0, b: s, c: z0 - s * y0 }, region: rectPts({ x0: r.x0, x1: r.x1, y0, y1: y0 + pas }), nom: `Shed ${k + 1}` });
      } else {
        const x0 = r.x0 + k * pas;
        faces.push({ plan: { a: s, b: 0, c: z0 - s * x0 }, region: rectPts({ x0, x1: x0 + pas, y0: r.y0, y1: r.y1 }), nom: `Shed ${k + 1}` });
      }
    }
    return faces;
  }
  if (forme === "2-pans") planes = o.faitageX ? [{ p: sud, nom: "Versant sud" }, { p: nord, nom: "Versant nord" }] : [{ p: ouest, nom: "Versant ouest" }, { p: est, nom: "Versant est" }];
  else if (forme === "4-pans" || forme === "pyramidale")
    planes = [{ p: sud, nom: "Versant sud" }, { p: nord, nom: "Versant nord" }, { p: ouest, nom: "Croupe ouest" }, { p: est, nom: "Croupe est" }];
  else if (forme === "demi-croupe") {
    // pignons dont le haut est abattu : croupe plus pentue qui commence à mi-hauteur du faîtage
    const hF = s * (o.faitageX ? P : L) / 2;
    const k = 2.2;
    const bouts: { p: Plan; nom: string }[] = o.faitageX
      ? [{ p: { a: s * k, b: 0, c: z0 + hF * 0.55 - s * k * r.x0 }, nom: "Demi-croupe ouest" }, { p: { a: -s * k, b: 0, c: z0 + hF * 0.55 + s * k * r.x1 }, nom: "Demi-croupe est" }]
      : [{ p: { a: 0, b: s * k, c: z0 + hF * 0.55 - s * k * r.y0 }, nom: "Demi-croupe sud" }, { p: { a: 0, b: -s * k, c: z0 + hF * 0.55 + s * k * r.y1 }, nom: "Demi-croupe nord" }];
    planes = [...(o.faitageX ? [{ p: sud, nom: "Versant sud" }, { p: nord, nom: "Versant nord" }] : [{ p: ouest, nom: "Versant ouest" }, { p: est, nom: "Versant est" }]), ...bouts];
  } else if (forme === "mansarde") {
    // brisis très pentu (≈ 70°) sur 0,9 m, puis terrasson à la pente choisie (au plus 35 %)
    const sb = 2.75;
    const st = Math.min(s, 0.35);
    const db = Math.min(0.9, Math.min(L, P) / 4);
    const hb = sb * db;
    const bris = (p: Plan, k: number): Plan => ({ a: p.a * k, b: p.b * k, c: z0 + (p.c - z0) * k });
    const ter = (p: Plan): Plan => {
      const q = bris(p, st / s);
      return decaler(q, hb - st * db);
    };
    planes = [
      { p: bris(sud, sb / s), nom: "Brisis sud" }, { p: bris(nord, sb / s), nom: "Brisis nord" }, { p: bris(ouest, sb / s), nom: "Brisis ouest" }, { p: bris(est, sb / s), nom: "Brisis est" },
      { p: ter(sud), nom: "Terrasson sud" }, { p: ter(nord), nom: "Terrasson nord" }, { p: ter(ouest), nom: "Terrasson ouest" }, { p: ter(est), nom: "Terrasson est" },
    ];
  } else {
    // papillon : deux versants qui descendent vers une noue centrale (égouts hauts)
    mode = "max";
    if (o.faitageX) {
      const yc = (r.y0 + r.y1) / 2;
      planes = [{ p: { a: 0, b: -s, c: z0 + s * yc }, nom: "Versant sud" }, { p: { a: 0, b: s, c: z0 - s * yc }, nom: "Versant nord" }];
    } else {
      const xc = (r.x0 + r.x1) / 2;
      planes = [{ p: { a: -s, b: 0, c: z0 + s * xc }, nom: "Versant ouest" }, { p: { a: s, b: 0, c: z0 - s * xc }, nom: "Versant est" }];
    }
  }
  const faces: FaceToit[] = [];
  for (let i = 0; i < planes.length; i++) {
    let reg = rectPts(r);
    for (let j = 0; j < planes.length && reg.length; j++) {
      if (j === i) continue;
      const pi = planes[i].p, pj = planes[j].p;
      // min : p_i ≤ p_j ; max : p_i ≥ p_j (égalité : le plus petit indice gagne)
      const sg = mode === "min" ? 1 : -1;
      const da = pi.a - pj.a, db = pi.b - pj.b, dc = pi.c - pj.c;
      if (Math.abs(da) < 1e-9 && Math.abs(db) < 1e-9 && Math.abs(dc) < 1e-7) {
        if (j < i) reg = []; // plans identiques : le premier gagne
        continue;
      }
      reg = couper(reg, sg * da, sg * db, sg * dc);
    }
    if (reg.length) faces.push({ plan: planes[i].p, region: reg, nom: planes[i].nom });
  }
  return faces;
}

// ---------------------------------------------------------------------------
// Découpage en rectangles
// ---------------------------------------------------------------------------

/** Découpe un polygone orthogonal en rectangles (partition) et prolonge chacun (maximaux ou ailes) */
export function decouper(poly: Poly, mode: "partition" | "maximaux" | "ailes", faitage: "auto" | "x" | "y" = "auto"): Rect[] {
  const pts = poly.contour;
  if (!estOrthogonal(pts) || poly.trous.length) {
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return [{ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }];
  }
  const xs = [...new Set(pts.map((p) => r4(p.x)))].sort((a, b) => a - b);
  const ys = [...new Set(pts.map((p) => r4(p.y)))].sort((a, b) => a - b);
  const nx = xs.length - 1, ny = ys.length - 1;
  const dedans: boolean[][] = [];
  for (let i = 0; i < nx; i++) {
    dedans.push([]);
    for (let j = 0; j < ny; j++) dedans[i].push(pointDansPoly({ x: (xs[i] + xs[i + 1]) / 2, y: (ys[j] + ys[j + 1]) / 2 }, poly));
  }
  const plein = (i0: number, i1: number, j0: number, j1: number, libre?: boolean[][]) => {
    for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) if (!dedans[i][j] || (libre && !libre[i][j])) return false;
    return true;
  };
  // partition gloutonne : le plus grand rectangle libre d'abord
  const libre = dedans.map((c) => [...c]);
  const parts: [number, number, number, number][] = [];
  for (let garde = 0; garde < 50; garde++) {
    let best: [number, number, number, number] | null = null;
    let bestA = 0;
    for (let i0 = 0; i0 < nx; i0++)
      for (let j0 = 0; j0 < ny; j0++) {
        if (!libre[i0][j0]) continue;
        for (let i1 = i0 + 1; i1 <= nx; i1++) {
          if (!libre[i1 - 1][j0]) break;
          for (let j1 = j0 + 1; j1 <= ny; j1++) {
            if (!plein(i0, i1, j0, j1, libre)) break;
            const A = (xs[i1] - xs[i0]) * (ys[j1] - ys[j0]);
            if (A > bestA + 1e-9) (bestA = A), (best = [i0, i1, j0, j1]);
          }
        }
      }
    if (!best) break;
    parts.push(best);
    for (let i = best[0]; i < best[1]; i++) for (let j = best[2]; j < best[3]; j++) libre[i][j] = false;
  }
  const versRect = ([i0, i1, j0, j1]: number[]): Rect => ({ x0: xs[i0], x1: xs[i1], y0: ys[j0], y1: ys[j1] });
  if (mode === "partition") return parts.map(versRect);
  if (mode === "maximaux") {
    // chaque rectangle est agrandi tant que l'agrandissement reste dans le polygone (d'abord dans le sens de sa longueur)
    const res: Rect[] = [];
    const vus = new Set<string>();
    for (const p of parts) {
      let [i0, i1, j0, j1] = p;
      const long = xs[i1] - xs[i0] >= ys[j1] - ys[j0];
      for (let tour = 0; tour < 2; tour++) {
        const axeX = tour === 0 ? long : !long;
        let change = true;
        while (change) {
          change = false;
          if (axeX) {
            if (i0 > 0 && plein(i0 - 1, i0, j0, j1)) (i0--, (change = true));
            if (i1 < nx && plein(i1, i1 + 1, j0, j1)) (i1++, (change = true));
          } else {
            if (j0 > 0 && plein(i0, i1, j0 - 1, j0)) (j0--, (change = true));
            if (j1 < ny && plein(i0, i1, j1, j1 + 1)) (j1++, (change = true));
          }
        }
      }
      const k = `${i0},${i1},${j0},${j1}`;
      if (!vus.has(k)) (vus.add(k), res.push(versRect([i0, i1, j0, j1])));
    }
    return res;
  }
  // ailes (2 versants) : chaque rectangle est prolongé dans le sens de son faîtage jusqu'au faîtage du voisin
  const rects = parts.map(versRect);
  return rects.map((r, k) => {
    const fx = faitage === "x" ? true : faitage === "y" ? false : r.x1 - r.x0 >= r.y1 - r.y0;
    const res = { ...r };
    for (const [m, autre] of rects.entries()) {
      if (m === k) continue;
      if (fx) {
        // voisin à l'est ou à l'ouest qui couvre toute la profondeur de r
        const couvre = autre.y0 <= r.y0 + EPS && autre.y1 >= r.y1 - EPS;
        if (!couvre) continue;
        const mi = (autre.x1 - autre.x0) / 2;
        if (Math.abs(autre.x0 - r.x1) < EPS) res.x1 = Math.max(res.x1, r.x1 + mi);
        if (Math.abs(autre.x1 - r.x0) < EPS) res.x0 = Math.min(res.x0, r.x0 - mi);
      } else {
        const couvre = autre.x0 <= r.x0 + EPS && autre.x1 >= r.x1 - EPS;
        if (!couvre) continue;
        const mi = (autre.y1 - autre.y0) / 2;
        if (Math.abs(autre.y0 - r.y1) < EPS) res.y1 = Math.max(res.y1, r.y1 + mi);
        if (Math.abs(autre.y1 - r.y0) < EPS) res.y0 = Math.min(res.y0, r.y0 - mi);
      }
    }
    return res;
  });
}

// ---------------------------------------------------------------------------
// Enveloppe supérieure et arêtes
// ---------------------------------------------------------------------------

type Visible = { pts: Point[]; trous: Point[][]; plan: Plan; nom: string };

/** Garde, en chaque point, le versant le plus haut (rectangles qui se recouvrent) */
function enveloppe(groupes: FaceToit[][]): Visible[] {
  const res: Visible[] = [];
  groupes.forEach((faces, i) => {
    for (const f of faces) {
      const masques: Point[][] = [];
      groupes.forEach((autres, j) => {
        if (j === i) return;
        for (const g of autres) {
          // région de g où g est plus haut que f (égalité : le plus petit indice gagne)
          const da = g.plan.a - f.plan.a, db = g.plan.b - f.plan.b, dc = g.plan.c - f.plan.c;
          if (Math.abs(da) < 1e-9 && Math.abs(db) < 1e-9 && Math.abs(dc) < 1e-7) {
            if (j < i) masques.push(g.region); // même plan : le premier rectangle gagne
            continue;
          }
          const m = couper(g.region, -da, -db, -dc);
          if (m.length) masques.push(m);
        }
      });
      const reste = masques.length ? difference([f.region], masques) : [{ contour: f.region, trous: [] }];
      for (const r of reste) {
        const aire = aireAnneau(r.contour);
        if (aire <= 1e-4) continue;
        // lamelle (moins de 5 cm de large) : reste de découpe, ignorée (elle fausserait égouts et descentes)
        const per = r.contour.reduce((s, q, i) => s + Math.hypot(r.contour[(i + 1) % r.contour.length].x - q.x, r.contour[(i + 1) % r.contour.length].y - q.y), 0);
        if (per > 0 && (2 * aire) / per < 0.025) continue;
        res.push({ pts: simplifier(r.contour, 1e-5), trous: r.trous, plan: f.plan, nom: f.nom });
      }
    }
  });
  return res;
}

function classerAretes(vis: Visible[], zEgout: number, plat: boolean): Arete[] {
  const cle = (p: Point) => `${r4(p.x).toFixed(4)},${r4(p.y).toFixed(4)}`;
  const sommets = new Map<string, Point>();
  for (const v of vis) for (const p of [...v.pts, ...v.trous.flat()]) sommets.set(cle(p), p);
  const tous = [...sommets.values()];
  type Bout = { face: number; a: Point; b: Point };
  const parCle = new Map<string, Bout[]>();
  vis.forEach((v, fi) => {
    for (const anneau of [v.pts, ...v.trous]) {
      for (let i = 0; i < anneau.length; i++) {
        const a = anneau[i], b = anneau[(i + 1) % anneau.length];
        const L = Math.hypot(b.x - a.x, b.y - a.y);
        if (L < 1e-6) continue;
        // découpe aux sommets des autres faces posés sur l'arête
        const ts = [0, 1];
        for (const q of tous) {
          const t = ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / (L * L);
          if (t <= 1e-6 || t >= 1 - 1e-6) continue;
          const px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t;
          if (Math.hypot(px - q.x, py - q.y) < 2e-4) ts.push(t);
        }
        ts.sort((x, y) => x - y);
        for (let k = 0; k + 1 < ts.length; k++) {
          const p = { x: a.x + (b.x - a.x) * ts[k], y: a.y + (b.y - a.y) * ts[k] };
          const q = { x: a.x + (b.x - a.x) * ts[k + 1], y: a.y + (b.y - a.y) * ts[k + 1] };
          if (Math.hypot(q.x - p.x, q.y - p.y) < 1e-4) continue;
          const c1 = cle(p), c2 = cle(q);
          const k2 = c1 < c2 ? `${c1}|${c2}` : `${c2}|${c1}`;
          parCle.set(k2, [...(parCle.get(k2) ?? []), { face: fi, a: p, b: q }]);
        }
      }
    }
  });
  const aretes: Arete[] = [];
  const P3 = (p: Point, f: number): Point3 => ({ x: p.x, y: p.y, z: zDe(vis[f].plan, p.x, p.y) });
  /** l'eau de la face f s'écoule-t-elle vers l'arête (a, b) ? */
  const versArete = (f: number, a: Point, b: Point) => {
    const { a: ga, b: gb } = vis[f].plan;
    if (Math.hypot(ga, gb) < 1e-6) return false;
    // normale de l'arête dirigée vers l'intérieur de la face (centre de la face)
    const c = vis[f].pts.reduce((s, q) => ({ x: s.x + q.x / vis[f].pts.length, y: s.y + q.y / vis[f].pts.length }), { x: 0, y: 0 });
    let nx = -(b.y - a.y), ny = b.x - a.x;
    if ((c.x - a.x) * nx + (c.y - a.y) * ny < 0) (nx = -nx), (ny = -ny);
    // descente = -gradient ; vers l'arête si elle va à l'opposé de la normale intérieure
    return -ga * nx + -gb * ny < -1e-9;
  };
  for (const bouts of parCle.values()) {
    const faces = [...new Set(bouts.map((b) => b.face))];
    const { a, b } = bouts[0];
    if (faces.length >= 2) {
      const f1 = faces[0], f2 = faces[1];
      const pa = P3(a, f1), pb = P3(b, f1);
      const memePlan = Math.abs(vis[f1].plan.a - vis[f2].plan.a) < 1e-6 && Math.abs(vis[f1].plan.b - vis[f2].plan.b) < 1e-6 && Math.abs(vis[f1].plan.c - vis[f2].plan.c) < 1e-5;
      if (memePlan) continue; // simple découpe interne d'un même versant
      const v1 = versArete(f1, a, b), v2 = versArete(f2, a, b);
      const horizontal = Math.abs(pa.z - pb.z) < 1e-4;
      let genre: GenreArete;
      if (v1 && v2) genre = "noue";
      else if (!v1 && !v2) genre = horizontal ? "faitage" : "aretier";
      else genre = horizontal ? "faitage" : "aretier";
      aretes.push({ a: pa, b: pb, genre });
    } else {
      const f = faces[0];
      const pa = P3(a, f), pb = P3(b, f);
      if (plat) aretes.push({ a: pa, b: pb, genre: "acrotere" });
      else {
        // tolérances au millimètre : les sommets arrondis (débords, demi-largeurs comme 4,225 m) décalent un peu les altitudes
        const horizontal = Math.abs(pa.z - pb.z) < 2e-3;
        const zmin = Math.min(...vis[f].pts.map((q) => zDe(vis[f].plan, q.x, q.y)));
        const bas = horizontal && Math.abs(Math.min(pa.z, pb.z) - zmin) < 5e-3;
        aretes.push({ a: pa, b: pb, genre: bas && pa.z <= zEgout + 0.5 ? "egout" : bas ? "egout" : "rive" });
      }
    }
  }
  return aretes;
}

/** Points d'intersection d'un segment avec les arêtes des versants : profil exact du toit le long d'un mur */
function profilLe(versants: Visible[], a: Point, b: Point, z: (x: number, y: number) => number | null): { t: number; z: number }[] {
  const ts = new Set<number>([0, 1]);
  const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  for (const v of versants) {
    for (let i = 0; i < v.pts.length; i++) {
      const p = v.pts[i], q = v.pts[(i + 1) % v.pts.length];
      const d1x = b.x - a.x, d1y = b.y - a.y, d2x = q.x - p.x, d2y = q.y - p.y;
      const den = d1x * d2y - d1y * d2x;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((p.x - a.x) * d2y - (p.y - a.y) * d2x) / den;
      const u = ((p.x - a.x) * d1y - (p.y - a.y) * d1x) / den;
      if (t > 1e-6 && t < 1 - 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) ts.add(Math.round(t * 1e6) / 1e6);
    }
  }
  void L2;
  return [...ts]
    .sort((x, y) => x - y)
    .map((t) => {
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
      return { t, z: z(x, y) ?? NaN };
    })
    .filter((q) => Number.isFinite(q.z));
}

const OPPOSE = { sud: "nord", nord: "sud", est: "ouest", ouest: "est" } as const;

/** Calcule une partie de toiture sur un polygone (emprise des murs), au-dessus de l'arase zArase */
export function calculerPartie(
  murs: Poly,
  t: Toiture,
  zArase: number,
  ctx: { id: string; niveauId: string; nom: string; voie?: "nord" | "sud" | "est" | "ouest"; contre?: Poly[]; surfaceParDescente?: number; penteTerrasse?: number },
): PartieToit {
  const terrasse = t.type === "terrasse";
  const sPente = terrasse ? (ctx.penteTerrasse ?? 1.5) / 100 : t.pente / 100;
  const deb = terrasse ? 0 : t.debord;
  const contourMurs = murs.contour;
  const bordPts = deb > 0 ? dilater(contourMurs, deb) : contourMurs;
  const bordPoly: Poly = { contour: bordPts, trous: [] };
  const epaisseur = terrasse ? 0.2 : t.materiau.startsWith("tuile") ? 0.25 : 0.18;
  const zDalle = zArase + (terrasse ? epaisseur : 0);
  // monopente : bas du côté opposé à la rue, ou à l'opposé du mur plus haut qui le borde
  let bas: "nord" | "sud" | "est" | "ouest" = t.basPente !== "auto" ? t.basPente : ctx.voie ? OPPOSE[ctx.voie] : "nord";
  const xs = contourMurs.map((p) => p.x), ys = contourMurs.map((p) => p.y);
  const bb = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  let forme: FormeToit = t.type;
  if (ctx.contre?.length && !terrasse && t.basPente === "auto") {
    // partie basse adossée à un étage : appentis (1 versant) qui s'éloigne du mur
    const touche = (x: number, y: number) => ctx.contre!.some((c) => pointDansPoly({ x, y }, c));
    const m = 0.3;
    const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
    const cotes: ["nord" | "sud" | "est" | "ouest", boolean][] = [
      ["nord", touche(cx, bb.y1 + m)],
      ["sud", touche(cx, bb.y0 - m)],
      ["est", touche(bb.x1 + m, cy)],
      ["ouest", touche(bb.x0 - m, cy)],
    ];
    const adosse = cotes.find(([, v]) => v);
    if (adosse) {
      forme = "1-pan";
      bas = OPPOSE[adosse[0]];
    }
  }
  const faitageX = t.faitage === "x" || (t.faitage === "auto" && bb.x1 - bb.x0 >= bb.y1 - bb.y0);
  // découpage du contour extérieur (débords compris), égout à zArase - pente × débord
  // papillon et sheds : les points bas (noue centrale, pied de chaque dent) passent au-dessus des murs
  const z0 = terrasse ? zDalle : forme === "papillon" || forme === "sheds" ? zArase + 0.05 : zArase - sPente * deb;
  const famille = forme === "4-pans" || forme === "pyramidale" || forme === "mansarde" ? "maximaux" : forme === "2-pans" || forme === "demi-croupe" ? "ailes" : "partition";
  const rects = decouper(bordPoly, famille, t.faitage);
  const groupes = rects.map((r) => {
    const fx = t.faitage === "x" ? true : t.faitage === "y" ? false : forme === "sheds" || forme === "papillon" || forme === "1-pan" ? faitageX : r.x1 - r.x0 >= r.y1 - r.y0;
    return facesRectangle(r, terrasse ? "terrasse" : forme, sPente, z0, { faitageX: fx, bas });
  });
  // terrasse : légère pente d'écoulement vers le côté bas (dessinée en flèches, la dalle reste plane en 3D)
  const vis = enveloppe(groupes).map((v) => {
    // on ne garde que ce qui est dans le contour (les ailes peuvent déborder d'un angle rentrant)
    const dans = intersection([{ contour: v.pts, trous: v.trous }], [bordPoly]);
    return dans.map((d) => ({ ...v, pts: simplifier(d.contour, 1e-5), trous: d.trous }));
  }).flat().filter((v) => v.pts.length >= 3);
  const hauteur = (x: number, y: number): number | null => {
    let best: number | null = null;
    for (const v of vis) if (pointDansPoly({ x, y }, { contour: v.pts, trous: v.trous })) best = Math.max(best ?? -Infinity, zDe(v.plan, x, y));
    return best;
  };
  const versants: Versant[] = vis.map((v) => {
    const g = Math.hypot(v.plan.a, v.plan.b);
    return {
      nom: v.nom,
      pts: v.pts.map((p) => ({ ...p, z: zDe(v.plan, p.x, p.y) })),
      trous: v.trous.map((tr) => tr.map((p) => ({ ...p, z: zDe(v.plan, p.x, p.y) }))),
      plan: v.plan,
      pente: g,
      surfaceProjetee: aireAnneau(v.pts) - v.trous.reduce((s, tr) => s + aireAnneau(tr), 0),
      descente: g > 1e-6 ? { x: -v.plan.a / g, y: -v.plan.b / g } : null,
    };
  });
  // regroupe les morceaux d'un même versant portant le même nom (numérotation lisible)
  const noms = new Map<string, number>();
  for (const v of versants) noms.set(v.nom, (noms.get(v.nom) ?? 0) + 1);
  const rang = new Map<string, number>();
  for (const v of versants) if ((noms.get(v.nom) ?? 0) > 1) {
    const k = (rang.get(v.nom) ?? 0) + 1;
    rang.set(v.nom, k);
    v.nom = `${v.nom} ${k}`;
  }
  const aretes = classerAretes(vis, z0, terrasse);
  // pignons : sous chaque mur extérieur, le toit est-il plus haut que l'arase ?
  const pignons: Pignon[] = [];
  if (!terrasse) {
    for (let i = 0; i < contourMurs.length; i++) {
      const a = contourMurs[i], b = contourMurs[(i + 1) % contourMurs.length];
      const prof = profilLe(vis, a, b, hauteur).map((q) => ({ t: q.t, z: q.z - epaisseur }));
      if (prof.some((q) => q.z > zArase + 0.05)) pignons.push({ a, b, profil: prof.map((q) => ({ t: q.t, z: Math.max(zArase, q.z) })) });
    }
  }
  // sheds : faces verticales vitrées entre deux bandes
  const verticales: PartieToit["verticales"] = [];
  if (forme === "sheds") {
    for (const g of groupes) for (const f of g) {
      const zs = f.region.map((p) => zDe(f.plan, p.x, p.y));
      const zmax = Math.max(...zs);
      const haut = f.region.filter((p) => Math.abs(zDe(f.plan, p.x, p.y) - zmax) < 1e-6);
      if (haut.length === 2) verticales.push({ a: haut[0], b: haut[1], z0: z0, z1: zmax });
    }
  }
  // terrasse : acrotère sur le contour, sauf contre un mur plus haut (étage, édicule)
  const bordsAcrotere: [Point, Point][] = [];
  if (terrasse) {
    for (let i = 0; i < contourMurs.length; i++) {
      const a = contourMurs[i], b = contourMurs[(i + 1) % contourMurs.length];
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const n = { x: (b.y - a.y) / L, y: -(b.x - a.x) / L };
      const contre = ctx.contre?.some((c) => pointDansPoly({ x: m.x + n.x * 0.15, y: m.y + n.y * 0.15 }, c) || pointDansPoly({ x: m.x - n.x * 0.15, y: m.y - n.y * 0.15 }, c));
      if (!contre) bordsAcrotere.push([a, b]);
    }
  }
  // gouttières (égouts) et descentes d'eaux pluviales
  const surfaceProjetee = aireAnneau(bordPts);
  const egouts = aretes.filter((a) => a.genre === "egout");
  const gouttieres = t.gouttieres && !terrasse ? egouts.map((e) => ({ a: { x: e.a.x, y: e.a.y }, b: { x: e.b.x, y: e.b.y } })) : [];
  const descentes: PartieToit["descentes"] = [];
  const parDescente = ctx.surfaceParDescente ?? 60;
  if (terrasse) {
    // pente vers le côté bas : 2 descentes au moins, aux angles de ce côté
    const n = Math.max(2, Math.ceil(surfaceProjetee / parDescente));
    const cote = bas;
    const pts = cote === "sud" ? [{ x: bb.x0, y: bb.y0 }, { x: bb.x1, y: bb.y0 }] : cote === "nord" ? [{ x: bb.x1, y: bb.y1 }, { x: bb.x0, y: bb.y1 }] : cote === "ouest" ? [{ x: bb.x0, y: bb.y1 }, { x: bb.x0, y: bb.y0 }] : [{ x: bb.x1, y: bb.y0 }, { x: bb.x1, y: bb.y1 }];
    for (let k = 0; k < n; k++) {
      const tt = n === 1 ? 0.5 : 0.08 + (0.84 * k) / (n - 1);
      const p = { x: pts[0].x + (pts[1].x - pts[0].x) * tt, y: pts[0].y + (pts[1].y - pts[0].y) * tt };
      if (pointDansPoly({ x: p.x + (cote === "ouest" ? 0.2 : cote === "est" ? -0.2 : 0), y: p.y + (cote === "sud" ? 0.2 : cote === "nord" ? -0.2 : 0) }, murs)) descentes.push({ p, diametre: surfaceProjetee / n > 50 ? 100 : 80 });
    }
    if (!descentes.length) descentes.push({ p: pts[0], diametre: 100 });
  } else {
    // par gouttière continue : 1 descente pour `parDescente` m² de versant, aux extrémités
    const lTot = egouts.reduce((s, e) => s + Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y), 0) || 1;
    for (const e of egouts) {
      const L = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
      if (L < 0.5) continue;
      const s = (surfaceProjetee * L) / lTot;
      const n = Math.max(1, Math.ceil(s / parDescente));
      const marge = Math.min(0.3, L / 4);
      for (let k = 0; k < n; k++) {
        const tt = n === 1 ? marge / L : (marge + ((L - 2 * marge) * k) / (n - 1)) / L;
        descentes.push({ p: { x: e.a.x + (e.b.x - e.a.x) * tt, y: e.a.y + (e.b.y - e.a.y) * tt }, diametre: s / n > 50 ? 100 : 80 });
      }
    }
  }
  // flèches d'écoulement
  const fleches: PartieToit["fleches"] = [];
  if (terrasse) {
    const dir = { sud: { x: 0, y: -1 }, nord: { x: 0, y: 1 }, ouest: { x: -1, y: 0 }, est: { x: 1, y: 0 } }[bas];
    fleches.push({ p: { x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2 }, dir, pente: sPente * 100 });
  } else {
    for (const v of versants) {
      if (!v.descente || v.surfaceProjetee < 0.6) continue;
      const c = v.pts.reduce((s, q) => ({ x: s.x + q.x / v.pts.length, y: s.y + q.y / v.pts.length }), { x: 0, y: 0 });
      fleches.push({ p: c, dir: v.descente, pente: v.pente * 100 });
    }
  }
  const surfaceRampant = versants.reduce((s, v) => s + v.surfaceProjetee * Math.sqrt(1 + v.pente * v.pente), 0);
  const zHaut = terrasse ? zDalle + t.acrotere : Math.max(...versants.flatMap((v) => v.pts.map((q) => q.z)), zArase);
  return {
    id: ctx.id,
    niveauId: ctx.niveauId,
    nom: ctx.nom,
    reglages: t,
    forme: terrasse ? "terrasse" : forme,
    couverture: terrasse ? (t.materiau === "vegetalisee" ? "vegetalisee" : "dalle") : t.materiau,
    pente: sPente,
    murs,
    bord: bordPts,
    zArase,
    zEgout: z0,
    zHaut,
    epaisseur,
    acrotere: terrasse ? t.acrotere : 0,
    accessible: terrasse && t.accessible,
    versants,
    aretes,
    pignons,
    verticales,
    bordsAcrotere,
    gouttieres,
    descentes,
    fleches,
    surfaceProjetee,
    surfaceRampant: terrasse ? surfaceProjetee : surfaceRampant,
    hauteur,
  };
}

/** Réglages de toiture complets (valeurs par défaut des règles) */
export function reglagesToiture(projet: Projet): Toiture {
  const R = regles(projet).toitures;
  const t = ToitureSchema.parse(projet.toiture ?? {});
  if (!projet.toiture) return { ...t, pente: R.penteDefaut, debord: R.debord };
  return t;
}

/**
 * Toutes les parties de toiture du projet : pour chaque niveau, la part de son emprise qui n'est pas
 * couverte par le niveau du dessus ; chaque zone (`projet.toitures`) remplace la forme générale.
 */
export function calculerToitures(projet: Projet, voie?: "nord" | "sud" | "est" | "ouest"): PartieToit[] {
  const R = regles(projet);
  const general = reglagesToiture(projet);
  const niveaux = niveauxTries(projet).filter((n) => n.type !== "vide-sanitaire" && n.type !== "sous-sol");
  const parties: PartieToit[] = [];
  const emprises = new Map(niveaux.map((n) => [n.id, empreinteNiveau(projet, n.id)]));
  niveaux.forEach((n, i) => {
    const ici = emprises.get(n.id) ?? [];
    if (!ici.length) return;
    const dessus = niveaux.slice(i + 1).flatMap((m) => emprises.get(m.id) ?? []);
    const aCouvrir = dessus.length ? difference(ici, dessus) : ici;
    const zArase = infosNiveau(n, projet).haut;
    // sous un niveau « terrasse » : toiture-terrasse accessible ; le niveau terrasse lui-même (édicule) : toit plat
    const sousTerrasse = niveaux[i + 1]?.type === "terrasse";
    const generalIci: Toiture =
      n.type === "terrasse"
        ? { ...general, type: "terrasse", materiau: "dalle", accessible: false, acrotere: R.gardeCorps.hauteurAcrotereNonAccessible }
        : sousTerrasse
          ? { ...general, type: "terrasse", materiau: general.type === "terrasse" ? general.materiau : "dalle", accessible: true, acrotere: general.type === "terrasse" ? general.acrotere : R.gardeCorps.hauteurAcrotereNonAccessible }
          : general;
    let k = 0;
    const ajouter = (morceaux: Poly[], t: Toiture, nom: string, zoneId: string) => {
      for (const m of morceaux) {
        if (aireAnneau(m.contour) < 0.5) continue;
        const contour = simplifier(m.contour, 0.005);
        if (contour.length < 3) continue;
        parties.push(
          calculerPartie({ contour, trous: [] }, t, zArase, {
            id: `${n.id}-${zoneId}-${++k}`,
            niveauId: n.id,
            nom,
            voie,
            contre: dessus,
            surfaceParDescente: R.toitures.surfaceParDescente,
            penteTerrasse: Math.min(R.toitures.penteTerrasseMax, Math.max(R.toitures.penteTerrasseMin, 1.5)),
          }),
        );
      }
    };
    let reste = aCouvrir;
    for (const z of projet.toitures ?? []) {
      const dedans = intersection(reste, [z.zone]);
      if (!dedans.length) continue;
      ajouter(dedans, zoneEnToiture(z), z.nom, z.id);
      reste = difference(reste, [z.zone]);
    }
    ajouter(reste, generalIci, niveaux.length > 1 && dessus.length ? `Toiture au-dessus du ${n.nom}` : "Toiture", "g");
  });
  return parties;
}

const zoneEnToiture = (z: ZoneToiture): Toiture => {
  const { id: _i, nom: _n, zone: _z, ...t } = z;
  void _i;
  void _n;
  void _z;
  return t;
};

/** Pente minimale (et maximale) conseillée selon la couverture : message si hors plage */
export function controlerPente(projet: Projet, t: Toiture): string | null {
  const R = regles(projet).toitures;
  if (t.type === "terrasse") return null;
  const min = R.penteMinParCouverture[t.materiau];
  const max = R.penteMaxParCouverture[t.materiau];
  const nom = couverture(t.materiau).nom.toLowerCase();
  if (min !== undefined && t.pente < min - 1e-6) return `Pente de ${t.pente} % trop faible pour une couverture en ${nom} : au moins ${min} % conseillé.`;
  if (max !== undefined && t.pente > max + 1e-6) return `Pente de ${t.pente} % trop forte pour une couverture en ${nom} : au plus ${max} %.`;
  return null;
}

export const degres = (pourcent: number) => (Math.atan(pourcent / 100) * 180) / Math.PI;
export const pourcent = (deg: number) => Math.tan((deg * Math.PI) / 180) * 100;
export { union as unionPolys };
