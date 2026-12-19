/**
 * elevation.ts — FAÇADES ET COUPES COTÉES DU DOSSIER
 * ==================================================
 *
 * Les façades et coupes sont des listes de FACES planes et convexes, vues de face : (h, z) + profondeur.
 * Les lignes cachées sont enlevées en code : chaque trait d'une face est découpé par toutes les faces
 * plus proches qui le recouvrent (polygones convexes). Le résultat est un dessin au trait,
 * identique à l'écran, dans le PDF et dans le DXF.
 *
 *   - façades : murs, menuiseries, protections, soubassement, pignons et toiture ;
 *   - coupes : éléments coupés (murs, dallage, semelles, soubassement, toiture ou dalle) hachurés,
 *     éléments vus au-delà en trait fin, terrain naturel, niveaux et hauteurs sous plafond.
 */

import type { Point, Projet } from "../modele/schema";
import { calculerCoupe, calculerFacade, type Orientation } from "../vues/elevations";
import { couchesDuMur } from "../catalogue";
import { EP, Feuille, fmt, type Motif } from "./dessin";
import { nomMateriau, type Analyse } from "./analyse";
import type { GeoToiture, Point3 } from "./toiture";
import type { Structure } from "./structure";

type P2 = [number, number];
export type Face = {
  pts: P2[]; // polygone convexe (h, z)
  prof: number; // distance à l'observateur (plus petit = plus proche) ; −1 : coupé
  ep: number;
  col?: string;
  fond?: string;
  motif?: Motif;
  details?: [number, number, number, number][];
  st?: "tirets";
};

export type Repere = { h: (p: Point) => number; p: (p: Point) => number };
export const REPERES: Record<Orientation, Repere> = {
  sud: { h: (q) => q.x, p: (q) => q.y },
  nord: { h: (q) => -q.x, p: (q) => -q.y },
  est: { h: (q) => q.y, p: (q) => -q.x },
  ouest: { h: (q) => -q.y, p: (q) => q.x },
};

const rect = (x1: number, x2: number, z1: number, z2: number): P2[] => [
  [x1, z1],
  [x2, z1],
  [x2, z2],
  [x1, z2],
];

/** Enveloppe convexe (chaîne monotone) */
function enveloppe(pts: P2[]): P2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const bas: P2[] = [];
  for (const q of p) {
    while (bas.length >= 2 && cross(bas[bas.length - 2], bas[bas.length - 1], q) <= 1e-12) bas.pop();
    bas.push(q);
  }
  const haut: P2[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (haut.length >= 2 && cross(haut[haut.length - 2], haut[haut.length - 1], q) <= 1e-12) haut.pop();
    haut.push(q);
  }
  return bas.slice(0, -1).concat(haut.slice(0, -1));
}

const aire = (pts: P2[]) => {
  let s = 0;
  for (let i = 0; i < pts.length; i++) s += pts[i][0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * pts[i][1];
  return s / 2;
};

/** Intervalle de paramètres [t1, t2] du segment a→b strictement à l'intérieur du polygone convexe (sens trigo) */
function interieur(a: P2, b: P2, poly: P2[]): [number, number] | null {
  let t1 = 0, t2 = 1;
  const eps = 1e-4;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const ex = q[0] - p[0], ey = q[1] - p[1];
    const L = Math.hypot(ex, ey);
    if (L < 1e-9) continue;
    // distance signée vers l'intérieur (gauche de p→q)
    const da = (ex * (a[1] - p[1]) - ey * (a[0] - p[0])) / L - eps;
    const db = (ex * (b[1] - p[1]) - ey * (b[0] - p[0])) / L - eps;
    if (da < 0 && db < 0) return null;
    if (da < 0) t1 = Math.max(t1, da / (da - db));
    else if (db < 0) t2 = Math.min(t2, da / (da - db));
    if (t1 >= t2) return null;
  }
  return [t1, t2];
}

type Boite = [number, number, number, number];
const boite = (pts: P2[]): Boite => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];

/** Traits visibles de toutes les faces (lignes cachées enlevées) */
export function traitsVisibles(faces: Face[]): { a: P2; b: P2; face: Face }[] {
  // polygones en sens trigonométrique
  const fs = faces
    .filter((f) => f.pts.length >= 3 && Math.abs(aire(f.pts)) > 1e-6)
    .map((f) => ({ f, pts: aire(f.pts) < 0 ? [...f.pts].reverse() : f.pts, b: boite(f.pts) }));
  const res: { a: P2; b: P2; face: Face }[] = [];
  for (const F of fs) {
    const segs: [P2, P2][] = [];
    for (let i = 0; i < F.pts.length; i++) segs.push([F.pts[i], F.pts[(i + 1) % F.pts.length]]);
    for (const d of F.f.details ?? []) segs.push([[d[0], d[1]], [d[2], d[3]]]);
    const devant = fs.filter((G) => G !== F && G.f.prof < F.f.prof - 1e-3 && G.b[0] < F.b[2] && G.b[2] > F.b[0] && G.b[1] < F.b[3] && G.b[3] > F.b[1]);
    for (const [a, b] of segs) {
      let vis: [number, number][] = [[0, 1]];
      const sb: Boite = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      for (const G of devant) {
        if (G.b[0] > sb[2] || G.b[2] < sb[0] || G.b[1] > sb[3] || G.b[3] < sb[1]) continue;
        const it = interieur(a, b, G.pts);
        if (!it) continue;
        const suivant: [number, number][] = [];
        for (const [u, v] of vis) {
          if (it[1] <= u || it[0] >= v) suivant.push([u, v]);
          else {
            if (it[0] > u) suivant.push([u, it[0]]);
            if (it[1] < v) suivant.push([it[1], v]);
          }
        }
        vis = suivant;
        if (!vis.length) break;
      }
      for (const [u, v] of vis) {
        if (v - u < 1e-4) continue;
        res.push({ a: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], b: [a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v], face: F.f });
      }
    }
  }
  return res;
}

// ============================================================================
// Toiture et pignons vus en élévation
// ============================================================================

function facesToiture(toit: GeoToiture, r: Repere, filtre?: (p: Point3) => boolean): Face[] {
  const res: Face[] = [];
  const proj = (q: Point3): P2 => [r.h(q), q.z];
  // V2 : une toiture par partie du bâtiment (terrasse sur le séjour, 2 versants sur les chambres...)
  for (const p of toit.parties) {
    if (p.forme === "terrasse") {
      const hs = p.bord.map(r.h);
      res.push({ pts: rect(Math.min(...hs), Math.max(...hs), p.zArase, p.zHaut), prof: Math.min(...p.bord.map(r.p)) - 0.001, ep: EP.moyen, details: [[Math.min(...hs), p.zArase + p.epaisseur, Math.max(...hs), p.zArase + p.epaisseur]] });
      continue;
    }
    for (const v of p.versants) {
      if (filtre && !v.pts.some(filtre)) continue;
      const pts: P2[] = [];
      for (const q of v.pts) {
        pts.push(proj(q));
        pts.push(proj({ ...q, z: q.z - p.epaisseur }));
      }
      const env = enveloppe(pts);
      if (env.length < 3) continue;
      res.push({ pts: env, prof: Math.min(...v.pts.map((q) => r.p(q))), ep: EP.moyen, fond: "#f1f2f4" });
    }
    // pignons : maçonnerie entre l'arase des murs et la sous-face de la couverture
    for (const pg of p.pignons) {
      const pts: P2[] = [];
      let haut = 0;
      for (const s0 of pg.profil) {
        const q = { x: pg.a.x + (pg.b.x - pg.a.x) * s0.t, y: pg.a.y + (pg.b.y - pg.a.y) * s0.t };
        const z = Math.max(p.zArase, s0.z);
        haut = Math.max(haut, z - p.zArase);
        pts.push([r.h(q), z], [r.h(q), p.zArase]);
      }
      if (haut < 0.03) continue;
      const env = enveloppe(pts);
      if (env.length < 3 || Math.abs(aire(env)) < 0.01) continue;
      res.push({ pts: env, prof: Math.min(r.p(pg.a), r.p(pg.b)) + 0.002, ep: EP.moyen });
    }
  }
  return res;
}

// ============================================================================
// Façades
// ============================================================================

export type DessinElevation = { faces: Face[]; hmin: number; hmax: number; zmin: number; zmax: number };

export function facesFacade(a: Analyse, toit: GeoToiture, orientation: Orientation): DessinElevation {
  const r = REPERES[orientation];
  const elev = calculerFacade(a.projet, orientation);
  const faces: Face[] = [];
  for (const x of elev.rectangles) {
    if (x.type === "mobilier") continue;
    if (x.type === "dalle") {
      // dallage du RDC : soubassement jusqu'au terrain ; plancher d'étage ou balcon : nez de dalle
      if (x.z2 <= 0.01) faces.push({ pts: rect(x.x1, x.x2, a.alti.tn, 0), prof: x.profondeur, ep: EP.moyen });
      else faces.push({ pts: rect(x.x1, x.x2, x.z1, x.z2), prof: x.profondeur, ep: EP.moyen });
      continue;
    }
    const fond = x.type === "fenetre" ? "#e3eef8" : x.type === "volet" && x.remplissage !== "none" ? "#eef0ea" : undefined;
    faces.push({ pts: rect(x.x1, x.x2, x.z1, x.z2), prof: x.profondeur, ep: x.type === "mur" ? EP.moyen : EP.fin, fond, details: x.details });
  }
  faces.push(...facesToiture(toit, r));
  const hs = faces.flatMap((f) => f.pts.map((p) => p[0]));
  const zs = faces.flatMap((f) => f.pts.map((p) => p[1]));
  return { faces, hmin: Math.min(...hs), hmax: Math.max(...hs), zmin: Math.min(a.alti.tn, ...zs), zmax: Math.max(...zs) };
}

/** Matériaux principaux des façades (pour les étiquettes) */
export function materiauxFacade(a: Analyse, toit: GeoToiture): string[] {
  const res: string[] = [];
  const mur = a.projet.murs.find((m) => a.exterieurs.has(m.id));
  if (mur) {
    const couches = couchesDuMur(mur);
    const ext = couches[0];
    const st = couches.find((c) => c.fonction === "structure");
    if (ext && ext.fonction === "enduit") res.push(`Murs : ${nomMateriau(ext.materiau).toLowerCase()} peint sur ${nomMateriau(st?.materiau ?? mur.materiau).toLowerCase()}`);
    else res.push(`Murs : ${nomMateriau(st?.materiau ?? mur.materiau).toLowerCase()} apparent`);
  }
  const fen = a.groupes.filter((g) => g.genre === "fenetre").map((g) => g.materiau.toLowerCase());
  if (fen.length) res.push(`Menuiseries : ${[...new Set(fen)].join(", ")}`);
  res.push(toit.type === "terrasse" ? "Acrotère béton enduit, couvertine" : `Couverture : ${toit.materiau === "tole" ? "tôle bac acier" : "dalle béton"}`);
  res.push("Soubassement : enduit ciment taloché");
  return res;
}

/** Dessine une élévation (faces → traits visibles) à l'origine de la feuille (h → x, z → y) */
export function dessinerFaces(f: Feuille, faces: Face[]) {
  // fonds (verre, toiture) dans l'ordre du plus loin au plus proche
  for (const fc of [...faces].sort((x, y) => y.prof - x.prof)) {
    if (fc.fond && fc.prof >= 0) f.poly(fc.pts.map(([h, z]) => ({ x: h, y: z })), "hachures", 0, { fond: fc.fond });
  }
  for (const t of traitsVisibles(faces)) {
    const c = t.face.prof < 0 ? "murs" : t.face.ep >= EP.moyen ? "murs" : "ouvertures";
    f.ligne({ x: t.a[0], y: t.a[1] }, { x: t.b[0], y: t.b[1] }, c, t.face.ep, t.face.st, t.face.col);
  }
  // hachures des éléments coupés
  for (const fc of faces) if (fc.motif) f.hachures(fc.pts.map(([h, z]) => ({ x: h, y: z })), fc.motif);
}

// ============================================================================
// Coupes
// ============================================================================

export type LigneCoupe = { nom: string; a: Point; b: Point; auto: boolean };

/** Coupes automatiques : une longitudinale et une transversale, là où elles coupent le plus d'ouvertures et de pièces */
export function coupesAutomatiques(a: Analyse): LigneCoupe[] {
  const { min, max } = a.boite;
  const projet = a.projet;
  const marge = 1.5;
  const score = (A: Point, B: Point) => {
    let s = 0;
    for (const m of projet.murs) {
      for (const o of [...projet.portes, ...projet.fenetres].filter((x) => x.murId === m.id)) {
        const L = Math.hypot(m.fin.x - m.debut.x, m.fin.y - m.debut.y);
        const ux = (m.fin.x - m.debut.x) / L, uy = (m.fin.y - m.debut.y) / L;
        const p1 = { x: m.debut.x + ux * (o.position - o.largeur / 2 + 0.1), y: m.debut.y + uy * (o.position - o.largeur / 2 + 0.1) };
        const p2 = { x: m.debut.x + ux * (o.position + o.largeur / 2 - 0.1), y: m.debut.y + uy * (o.position + o.largeur / 2 - 0.1) };
        // la coupe passe-t-elle par l'ouverture ?
        const d1 = (B.x - A.x) * (p1.y - A.y) - (B.y - A.y) * (p1.x - A.x);
        const d2 = (B.x - A.x) * (p2.y - A.y) - (B.y - A.y) * (p2.x - A.x);
        if (d1 * d2 < 0) s += projet.fenetres.includes(o) ? 3 : 2;
      }
    }
    // éviter de longer un mur parallèle (moins de 35 cm)
    for (const m of projet.murs) {
      const horiz = Math.abs(m.debut.y - m.fin.y) < 1e-3, vert = Math.abs(m.debut.x - m.fin.x) < 1e-3;
      if (Math.abs(A.y - B.y) < 1e-6 && horiz && Math.abs(m.debut.y - A.y) < 0.35 + m.epaisseur / 2) s -= 10;
      if (Math.abs(A.x - B.x) < 1e-6 && vert && Math.abs(m.debut.x - A.x) < 0.35 + m.epaisseur / 2) s -= 10;
    }
    return s;
  };
  const meilleure = (axe: "x" | "y") => {
    let best: { A: Point; B: Point; s: number } | null = null;
    const [lo, hi] = axe === "x" ? [min.y, max.y] : [min.x, max.x];
    for (let v = lo + 0.6; v <= hi - 0.6; v += 0.1) {
      const A = axe === "x" ? { x: min.x - marge, y: v } : { x: v, y: max.y + marge };
      const B = axe === "x" ? { x: max.x + marge, y: v } : { x: v, y: min.y - marge };
      const s = score(A, B) - Math.abs(v - (lo + hi) / 2) * 0.05; // à score égal : près du milieu
      if (!best || s > best.s) best = { A, B, s };
    }
    return best!;
  };
  const longueX = max.x - min.x >= max.y - min.y;
  const lg = meilleure(longueX ? "x" : "y");
  const tr = meilleure(longueX ? "y" : "x");
  return [
    { nom: "A", a: lg.A, b: lg.B, auto: true },
    { nom: "B", a: tr.A, b: tr.B, auto: true },
  ];
}

export function facesCoupe(a: Analyse, toit: GeoToiture, st: Structure, c: LigneCoupe): DessinElevation & { coupes: { h1: number; h2: number; murId?: string }[]; L: number; plafonds: [number, number, number][] } {
  const projet: Projet = a.projet;
  const A = c.a, B = c.b;
  const L = Math.hypot(B.x - A.x, B.y - A.y) || 1;
  const u = { x: (B.x - A.x) / L, y: (B.y - A.y) / L };
  const g = { x: -u.y, y: u.x };
  const r: Repere = { h: (q) => (q.x - A.x) * u.x + (q.y - A.y) * u.y, p: (q) => (q.x - A.x) * g.x + (q.y - A.y) * g.y };
  const elev = calculerCoupe(projet, A, B);
  const faces: Face[] = [];
  const murs: { h1: number; h2: number }[] = [];
  for (const x of elev.rectangles) {
    if (x.type === "mobilier" || x.type === "dalle") continue;
    if (x.profondeur < 0) {
      if (x.type === "coupe") {
        if (x.dalle) {
          // dallage du RDC : redessiné plus bas ; planchers d'étage et marches : béton coupé
          if (x.z2 > 0.01) faces.push({ pts: rect(x.x1, x.x2, x.z1, x.z2), prof: -1, ep: EP.fort, motif: "beton" });
          continue;
        }
        if (x.z1 < -0.001) continue;
        faces.push({ pts: rect(x.x1, x.x2, x.z1, x.z2), prof: -1, ep: EP.tresFort, motif: "maconnerie" });
        if (x.z1 < 0.5) murs.push({ h1: x.x1, h2: x.x2 }); // murs du RDC (fondations), y compris au droit d'une ouverture
      } else faces.push({ pts: rect(x.x1, x.x2, x.z1, x.z2), prof: -0.9, ep: EP.moyen, fond: x.type === "fenetre" ? "#cfe3f3" : undefined });
      continue;
    }
    faces.push({ pts: rect(x.x1, x.x2, x.z1, x.z2), prof: x.profondeur, ep: EP.tresFin, col: "#6b737b", details: x.details });
  }
  murs.sort((m1, m2) => m1.h1 - m2.h1);
  // fusion des murs coupés qui se touchent
  const mursF: { h1: number; h2: number }[] = [];
  for (const m of murs) {
    const d = mursF[mursF.length - 1];
    if (d && m.h1 <= d.h2 + 0.01) d.h2 = Math.max(d.h2, m.h2);
    else mursF.push({ ...m });
  }
  const tn = a.alti.tn, ep = st.dallage;
  // fondations sous chaque mur coupé
  for (const m of mursF) {
    const hc = (m.h1 + m.h2) / 2;
    const e = m.h2 - m.h1;
    // semelle du mur le plus proche de la coupe
    const sem = st.semelles.reduce<{ s: (typeof st.semelles)[number] | null; d: number }>(
      (acc, s) => {
        const q = { x: A.x + u.x * hc, y: A.y + u.y * hc };
        const lx = s.b.x - s.a.x, ly = s.b.y - s.a.y, l2 = lx * lx + ly * ly || 1;
        const t = Math.max(0, Math.min(1, ((q.x - s.a.x) * lx + (q.y - s.a.y) * ly) / l2));
        const d = Math.hypot(q.x - (s.a.x + lx * t), q.y - (s.a.y + ly * t));
        return d < acc.d ? { s, d } : acc;
      },
      { s: null, d: Infinity },
    ).s;
    const Bs = Math.max(e + 0.1, sem?.largeur ?? 0.5), Hs = sem?.hauteur ?? 0.25;
    const fond = tn - st.profondeur;
    faces.push({ pts: rect(hc - Bs / 2 - 0.05, hc + Bs / 2 + 0.05, fond - 0.05, fond), prof: -1, ep: EP.fin, motif: "beton-maigre" });
    faces.push({ pts: rect(hc - Bs / 2, hc + Bs / 2, fond, fond + Hs), prof: -1, ep: EP.fort, motif: "beton" });
    faces.push({ pts: rect(m.h1, m.h2, fond + Hs, -0.2), prof: -1, ep: EP.fort, motif: "maconnerie" });
    faces.push({ pts: rect(m.h1, m.h2, -0.2, 0), prof: -1, ep: EP.fort, motif: "beton" });
  }
  // dallage et hérisson entre les murs coupés (à l'intérieur du bâtiment)
  for (let i = 0; i + 1 < mursF.length; i++) {
    const h1 = mursF[i].h2, h2 = mursF[i + 1].h1;
    if (h2 - h1 < 0.05) continue;
    const milieu = { x: A.x + u.x * ((h1 + h2) / 2), y: A.y + u.y * ((h1 + h2) / 2) };
    const dedans = projet.pieces.some((p) => {
      let ins = false;
      const poly = p.contour;
      for (let k = 0, j = poly.length - 1; k < poly.length; j = k++) {
        const pi = poly[k], pj = poly[j];
        if (pi.y > milieu.y !== pj.y > milieu.y && milieu.x < ((pj.x - pi.x) * (milieu.y - pi.y)) / (pj.y - pi.y) + pi.x) ins = !ins;
      }
      return ins;
    });
    if (!dedans) continue;
    faces.push({ pts: rect(h1, h2, -ep, 0), prof: -1, ep: EP.fort, motif: "beton" });
    faces.push({ pts: rect(h1, h2, -ep - 0.15, -ep), prof: -1, ep: EP.fin, motif: "gravier" });
  }
  // toiture coupée : chaque partie traversée par la ligne de coupe
  const plafonds: [number, number, number][] = [];
  const pas = 0.05;
  const enPlan = (h: number) => ({ x: A.x + u.x * h, y: A.y + u.y * h });
  const dansPoly = (q: Point, poly: Point[]) => {
    let ins = false;
    for (let k = 0, j = poly.length - 1; k < poly.length; j = k++) {
      const pi = poly[k], pj = poly[j];
      if (pi.y > q.y !== pj.y > q.y && q.x < ((pj.x - pi.x) * (q.y - pi.y)) / (pj.y - pi.y) + pi.x) ins = !ins;
    }
    return ins;
  };
  for (const p of toit.parties) {
    // portions de la ligne de coupe sous cette partie
    const portions: [number, number][] = [];
    let debut: number | null = null;
    for (let h = 0; h <= L + 1e-9; h += pas) {
      const dedans = dansPoly(enPlan(h), p.bord);
      if (dedans && debut === null) debut = h;
      if ((!dedans || h + pas > L + 1e-9) && debut !== null) {
        portions.push([debut, dedans ? h : h - pas]);
        debut = null;
      }
    }
    for (const [h1, h2] of portions) {
      if (h2 - h1 < 0.1) continue;
      if (p.forme === "terrasse") {
        faces.push({ pts: rect(h1, h2, p.zArase, p.zArase + p.epaisseur), prof: -1, ep: EP.fort, motif: "beton" });
        // acrotères aux extrémités (sauf contre un niveau plus haut)
        const haut = p.zArase + p.epaisseur + p.acrotere;
        if (p.acrotere > 0.02) {
          faces.push({ pts: rect(h1, h1 + 0.1, p.zArase + p.epaisseur, haut), prof: -1, ep: EP.fort, motif: "beton" });
          faces.push({ pts: rect(h2 - 0.1, h2, p.zArase + p.epaisseur, haut), prof: -1, ep: EP.fort, motif: "beton" });
        }
        faces.push({ pts: rect(h1 + 0.1, h2 - 0.1, p.zArase + p.epaisseur, p.zArase + p.epaisseur + 0.05), prof: -1, ep: EP.fin });
        continue;
      }
      // profil du toit, découpé en morceaux de pente constante
      const echant: { h: number; z: number }[] = [];
      for (let h = h1; h <= h2 + 1e-9; h += pas) {
        const q = enPlan(h);
        const z = p.hauteur(q.x, q.y);
        if (z !== null) echant.push({ h, z });
      }
      let i0 = 0;
      for (let i = 1; i < echant.length; i++) {
        const pente = (k: number) => (echant[k].z - echant[k - 1].z) / Math.max(1e-6, echant[k].h - echant[k - 1].h);
        const fin = i === echant.length - 1 || Math.abs(pente(i + 1) - pente(i)) > 1e-4;
        if (!fin) continue;
        const p1 = echant[i0], p2 = echant[i];
        faces.push({ pts: [[p1.h, p1.z - p.epaisseur], [p2.h, p2.z - p.epaisseur], [p2.h, p2.z], [p1.h, p1.z]], prof: -1, ep: EP.fort, motif: "poche" });
        i0 = i;
      }
      // pignons : les murs extérieurs coupés sous une partie haute montent jusqu'à la sous-face
      const zs = (h: number) => {
        const q = enPlan(h);
        const z = p.hauteur(q.x, q.y);
        return z === null ? p.zArase : Math.max(p.zArase, z - p.epaisseur);
      };
      const sous = mursF.filter((m) => m.h2 > h1 && m.h1 < h2);
      for (const m of sous.length > 1 ? [sous[0], sous[sous.length - 1]] : sous) {
        const z1 = zs(m.h1), z2 = zs(m.h2);
        if (Math.max(z1, z2) > p.zArase + 0.05) faces.push({ pts: [[m.h1, p.zArase], [m.h2, p.zArase], [m.h2, z2], [m.h1, z1]], prof: -1, ep: EP.tresFort, motif: "maconnerie" });
      }
      const zPlafond = (projet.niveaux.find((n) => n.id === p.niveauId)?.altitude ?? 0) + a.alti.hsp;
      for (let i = 0; i + 1 < sous.length; i++) plafonds.push([sous[i].h2, sous[i + 1].h1, zPlafond]);
    }
  }
  const hs = faces.flatMap((f) => f.pts.map((p) => p[0]));
  const zs = faces.flatMap((f) => f.pts.map((p) => p[1]));
  void r;
  return { faces, hmin: Math.min(0, ...hs), hmax: Math.max(L, ...hs), zmin: Math.min(tn - st.profondeur - 0.1, ...zs), zmax: Math.max(...zs), coupes: mursF, L, plafonds };
}

/** Repère de niveau côté gauche ou droit d'une élévation */
export function niveaux(f: Feuille, x: number, valeurs: { z: number; libelle: string }[], vers: "g" | "d") {
  let precedent: { y: number; decale: boolean } | null = null;
  for (const v of [...valeurs].sort((p, q) => p.z - q.z)) {
    const y = f.Y(v.z);
    // deux repères trop proches : on décale un repère sur deux
    const decale: boolean = !!precedent && Math.abs(precedent.y - y) < 6 && !precedent.decale;
    // décalage vers l'extérieur, sauf si le repère sortirait de la feuille (près du bord gauche)
    const sens = vers === "d" ? 1 : x - 18 < 40 ? 1 : -1;
    f.niveauP(x + (decale ? 18 * sens : 0), y, v.z, v.libelle, vers);
    precedent = { y, decale };
  }
}

export { fmt };
