/**
 * toiture.ts — GÉNÉRATION SIMPLE DE LA TOITURE
 * ============================================
 *
 * La toiture est calculée à partir du RECTANGLE D'EMPRISE du bâtiment (faces extérieures des murs) :
 *   - toit-terrasse : dalle sur les murs, acrotère, pente de 2 % vers les descentes d'eaux pluviales ;
 *   - 1 pan : le toit descend vers le côté opposé à la rue ;
 *   - 2 pans : faîtage au milieu, dans le sens du grand côté (ou dans le sens choisi) ;
 *   - 4 pans : faîtage plus court et 4 arêtiers (pente identique sur les 4 côtés).
 *
 * Une seule formule donne la hauteur du dessus du toit en tout point (x, y) :
 *   z = arase des murs + pente × d,  d = distance (vers l'intérieur) au bord d'égout le plus proche.
 * Elle sert aux façades (pignons), aux coupes et à la 3D.
 *
 * Simplification : un bâtiment en L ou en T reçoit le toit de son rectangle englobant.
 */

import type { Point } from "../modele/schema";
import type { Analyse } from "./analyse";

export type Point3 = { x: number; y: number; z: number };
export type Pan = { nom: string; pts: Point3[]; descente: Point | null; surfaceProjetee: number };
export type AreteToit = { a: Point3; b: Point3; genre: "faitage" | "aretier" | "egout" | "rive" | "acrotere" | "noue" };

export type GeoToiture = {
  type: "terrasse" | "1-pan" | "2-pans" | "4-pans";
  materiau: "tole" | "dalle";
  pente: number; // fraction (0,20 = 20 %)
  debord: number;
  murs: { x0: number; y0: number; x1: number; y1: number }; // faces extérieures des murs
  bord: { x0: number; y0: number; x1: number; y1: number }; // contour extérieur du toit (débords compris)
  zArase: number; // haut des murs
  zEgout: number; // bord bas du toit (au nu du débord)
  zHaut: number; // point le plus haut (faîtage ou haut de l'acrotère)
  epaisseur: number; // épaisseur dessinée du toit (charpente + couverture, ou dalle)
  acrotere: number; // hauteur de l'acrotère au-dessus de la dalle (terrasse)
  pans: Pan[];
  aretes: AreteToit[];
  gouttieres: { a: Point; b: Point }[];
  descentes: { p: Point; diametre: number }[];
  surfaceProjetee: number;
  surfaceRampant: number;
  /** côtés d'égout (bas de pente) : sud, nord, ouest, est */
  egouts: ("sud" | "nord" | "ouest" | "est")[];
  /** hauteur du dessus du toit au point (x, y) — hors débords : null */
  hauteur: (x: number, y: number) => number;
};

const OPPOSE = { sud: "nord", nord: "sud", est: "ouest", ouest: "est" } as const;

export function calculerToiture(a: Analyse): GeoToiture {
  const t = a.toiture;
  const { min, max } = a.boite;
  const murs = { x0: min.x, y0: min.y, x1: max.x, y1: max.y };
  const L = max.x - min.x, W = max.y - min.y;
  const zArase = a.alti.hautMurs;
  const terrasse = t.type === "terrasse";
  const p = terrasse ? 0.02 : t.pente / 100;
  const deb = terrasse ? 0 : t.debord;
  const bord = { x0: min.x - deb, y0: min.y - deb, x1: max.x + deb, y1: max.y + deb };

  // côtés d'égout
  let egouts: GeoToiture["egouts"];
  const faitageX = t.faitage === "x" || (t.faitage === "auto" && L >= W); // faîtage parallèle à X
  if (t.type === "1-pan" || terrasse) egouts = [OPPOSE[a.terrain.voie]];
  else if (t.type === "2-pans") egouts = faitageX ? ["sud", "nord"] : ["ouest", "est"];
  else egouts = ["sud", "nord", "ouest", "est"];

  /** distance vers l'intérieur au bord d'égout le plus proche (négative dans le débord) */
  const d = (x: number, y: number) => {
    const ds: number[] = [];
    for (const e of egouts) ds.push(e === "sud" ? y - min.y : e === "nord" ? max.y - y : e === "ouest" ? x - min.x : max.x - x);
    return Math.min(...ds);
  };
  const epaisseur = terrasse ? 0.16 : 0.15;
  const zDalle = zArase + (terrasse ? epaisseur : 0); // dessus de la dalle de toiture
  const hauteur = (x: number, y: number) => (terrasse ? zDalle : zArase + p * d(x, y));
  const zEgout = terrasse ? zDalle : zArase - p * deb;

  const P = (x: number, y: number): Point3 => ({ x, y, z: terrasse ? zDalle : zArase + p * d(x, y) });
  const { x0, y0, x1, y1 } = bord;
  const pans: Pan[] = [];
  const aretes: AreteToit[] = [];
  const aire = (pts: Point3[]) => {
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      const u = pts[i], v = pts[(i + 1) % pts.length];
      s += u.x * v.y - v.x * u.y;
    }
    return Math.abs(s) / 2;
  };
  const ajouterPan = (nom: string, pts: Point3[], descente: Point | null) => pans.push({ nom, pts, descente, surfaceProjetee: aire(pts) });

  if (terrasse) {
    ajouterPan("Toiture-terrasse", [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)], null);
    for (const [u, v] of [[P(x0, y0), P(x1, y0)], [P(x1, y0), P(x1, y1)], [P(x1, y1), P(x0, y1)], [P(x0, y1), P(x0, y0)]] as const) aretes.push({ a: u, b: v, genre: "acrotere" });
  } else if (t.type === "1-pan") {
    const e = egouts[0];
    const dir = { sud: { x: 0, y: -1 }, nord: { x: 0, y: 1 }, ouest: { x: -1, y: 0 }, est: { x: 1, y: 0 } }[e];
    ajouterPan("Pan unique", [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)], dir);
    const coins = [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)];
    for (let i = 0; i < 4; i++) {
      const u = coins[i], v = coins[(i + 1) % 4];
      const bas = Math.abs(u.z - zEgout) < 1e-6 && Math.abs(v.z - zEgout) < 1e-6;
      aretes.push({ a: u, b: v, genre: bas ? "egout" : "rive" });
    }
  } else if (t.type === "2-pans") {
    if (faitageX) {
      const yc = (min.y + max.y) / 2;
      ajouterPan("Pan sud", [P(x0, y0), P(x1, y0), P(x1, yc), P(x0, yc)], { x: 0, y: -1 });
      ajouterPan("Pan nord", [P(x0, yc), P(x1, yc), P(x1, y1), P(x0, y1)], { x: 0, y: 1 });
      aretes.push({ a: P(x0, yc), b: P(x1, yc), genre: "faitage" });
      aretes.push({ a: P(x0, y0), b: P(x1, y0), genre: "egout" }, { a: P(x0, y1), b: P(x1, y1), genre: "egout" });
      aretes.push({ a: P(x0, y0), b: P(x0, yc), genre: "rive" }, { a: P(x0, yc), b: P(x0, y1), genre: "rive" });
      aretes.push({ a: P(x1, y0), b: P(x1, yc), genre: "rive" }, { a: P(x1, yc), b: P(x1, y1), genre: "rive" });
    } else {
      const xc = (min.x + max.x) / 2;
      ajouterPan("Pan ouest", [P(x0, y0), P(xc, y0), P(xc, y1), P(x0, y1)], { x: -1, y: 0 });
      ajouterPan("Pan est", [P(xc, y0), P(x1, y0), P(x1, y1), P(xc, y1)], { x: 1, y: 0 });
      aretes.push({ a: P(xc, y0), b: P(xc, y1), genre: "faitage" });
      aretes.push({ a: P(x0, y0), b: P(x0, y1), genre: "egout" }, { a: P(x1, y0), b: P(x1, y1), genre: "egout" });
      aretes.push({ a: P(x0, y0), b: P(xc, y0), genre: "rive" }, { a: P(xc, y0), b: P(x1, y0), genre: "rive" });
      aretes.push({ a: P(x0, y1), b: P(xc, y1), genre: "rive" }, { a: P(xc, y1), b: P(x1, y1), genre: "rive" });
    }
  } else {
    // 4 pans : faîtage dans le sens du grand côté, arêtiers à 45° en plan
    const lx = x1 - x0, ly = y1 - y0;
    if (lx >= ly) {
      const r = ly / 2, yc = (y0 + y1) / 2;
      const fa = P(x0 + r, yc), fb = P(x1 - r, yc);
      ajouterPan("Pan sud", [P(x0, y0), P(x1, y0), fb, fa], { x: 0, y: -1 });
      ajouterPan("Pan nord", [P(x1, y1), P(x0, y1), fa, fb], { x: 0, y: 1 });
      ajouterPan("Croupe ouest", [P(x0, y1), P(x0, y0), fa], { x: -1, y: 0 });
      ajouterPan("Croupe est", [P(x1, y0), P(x1, y1), fb], { x: 1, y: 0 });
      if (fb.x - fa.x > 0.01) aretes.push({ a: fa, b: fb, genre: "faitage" });
      aretes.push({ a: P(x0, y0), b: fa, genre: "aretier" }, { a: P(x0, y1), b: fa, genre: "aretier" }, { a: P(x1, y0), b: fb, genre: "aretier" }, { a: P(x1, y1), b: fb, genre: "aretier" });
    } else {
      const r = lx / 2, xc = (x0 + x1) / 2;
      const fa = P(xc, y0 + r), fb = P(xc, y1 - r);
      ajouterPan("Pan ouest", [P(x0, y1), P(x0, y0), fa, fb], { x: -1, y: 0 });
      ajouterPan("Pan est", [P(x1, y0), P(x1, y1), fb, fa], { x: 1, y: 0 });
      ajouterPan("Croupe sud", [P(x0, y0), P(x1, y0), fa], { x: 0, y: -1 });
      ajouterPan("Croupe nord", [P(x1, y1), P(x0, y1), fb], { x: 0, y: 1 });
      if (fb.y - fa.y > 0.01) aretes.push({ a: fa, b: fb, genre: "faitage" });
      aretes.push({ a: P(x0, y0), b: fa, genre: "aretier" }, { a: P(x1, y0), b: fa, genre: "aretier" }, { a: P(x0, y1), b: fb, genre: "aretier" }, { a: P(x1, y1), b: fb, genre: "aretier" });
    }
    aretes.push(
      { a: P(x0, y0), b: P(x1, y0), genre: "egout" },
      { a: P(x1, y0), b: P(x1, y1), genre: "egout" },
      { a: P(x1, y1), b: P(x0, y1), genre: "egout" },
      { a: P(x0, y1), b: P(x0, y0), genre: "egout" },
    );
  }

  // gouttières le long des égouts, descentes d'eaux pluviales (≈ 1 descente pour 60 m² de toit, Ø selon la surface)
  const surfaceProjetee = (x1 - x0) * (y1 - y0);
  const gouttieres: GeoToiture["gouttieres"] = [];
  const descentes: GeoToiture["descentes"] = [];
  const cotes = {
    sud: { a: { x: x0, y: y0 }, b: { x: x1, y: y0 } },
    nord: { a: { x: x1, y: y1 }, b: { x: x0, y: y1 } },
    ouest: { a: { x: x0, y: y1 }, b: { x: x0, y: y0 } },
    est: { a: { x: x1, y: y0 }, b: { x: x1, y: y1 } },
  };
  const parCote = surfaceProjetee / egouts.length;
  for (const e of egouts) {
    const { a: A, b: B } = cotes[e];
    if (!terrasse) gouttieres.push({ a: A, b: B });
    const n = Math.max(terrasse ? 2 : 1, Math.ceil(parCote / 60));
    const diametre = parCote / n > 50 ? 100 : 80;
    const Lc = Math.hypot(B.x - A.x, B.y - A.y);
    // descentes : aux extrémités, puis réparties (à 0,3 m des angles du bâtiment)
    const marge = deb + 0.3;
    const positions = n === 1 ? [marge] : Array.from({ length: n }, (_, i) => marge + ((Lc - 2 * marge) * i) / (n - 1));
    for (const s of positions) {
      const q = { x: A.x + ((B.x - A.x) * s) / Lc, y: A.y + ((B.y - A.y) * s) / Lc };
      // terrasse : la descente est contre le mur (gargouille ou traversée d'acrotère)
      descentes.push({ p: q, diametre });
    }
  }

  const cos = 1 / Math.sqrt(1 + p * p);
  const surfaceRampant = terrasse ? surfaceProjetee : surfaceProjetee / cos;
  const zHaut = terrasse ? zDalle + t.acrotere : Math.max(...pans.flatMap((pn) => pn.pts.map((q) => q.z)));
  return {
    type: t.type,
    materiau: terrasse ? "dalle" : t.materiau,
    pente: p,
    debord: deb,
    murs,
    bord,
    zArase,
    zEgout,
    zHaut,
    epaisseur,
    acrotere: terrasse ? t.acrotere : 0,
    pans,
    aretes,
    gouttieres,
    descentes,
    surfaceProjetee,
    surfaceRampant,
    egouts,
    hauteur,
  };
}

/** Libellé de la toiture (« 2 pans, tôle bac acier, pente 20 % ») */
export function libelleToiture(g: GeoToiture): string {
  if (g.type === "terrasse") return `Toiture-terrasse en dalle béton armé, étanchée, pente ${Math.round(g.pente * 100)} %, acrotère ${String(g.acrotere.toFixed(2)).replace(".", ",")} m`;
  const n = g.type === "1-pan" ? "1 pan" : g.type === "2-pans" ? "2 pans" : "4 pans";
  const m = g.materiau === "tole" ? "tôle bac acier sur charpente bois" : "dalle béton armé inclinée";
  return `Toiture ${n}, ${m}, pente ${Math.round(g.pente * 100)} %, débord ${g.debord.toFixed(2).replace(".", ",")} m`;
}
