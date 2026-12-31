/**
 * import/pieces.ts — LES PIÈCES D'UN PLAN IMPORTÉ (V1.11)
 * ======================================================
 * Les pièces ne sont presque jamais dessinées comme des polygones dans un DXF ou une image : on les retrouve
 * à partir des axes des murs. Les axes sont tracés sur une grille de 5 cm (les ouvertures n'interrompent pas
 * les murs dans le modèle, donc les pièces sont fermées), l'extérieur est rempli depuis le bord, et chaque zone
 * fermée restante est une pièce. Son contour (sur l'axe des murs) est simplifié puis recalé sur les angles des
 * murs. Les murs qui ont une pièce d'un seul côté sont les murs extérieurs.
 */

import type { Pt } from "./murs";

export type MurAxe = { id: string; a: Pt; b: Pt; epaisseur: number };
export type PieceTrouvee = { contour: Pt[]; surface: number; centre: Pt };

const r2 = (v: number) => Math.round(v * 100) / 100;

function distSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export const aire = (pts: Pt[]) => pts.reduce((s, a, i) => s + a.x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * a.y, 0) / 2;

/** Douglas-Peucker sur un anneau fermé */
function simplifierAnneau(pts: Pt[], tol: number): Pt[] {
  if (pts.length <= 4) return pts;
  // on coupe l'anneau au point le plus éloigné du premier
  let k = 0, dmax = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
    if (d > dmax) (dmax = d), (k = i);
  }
  const dp = (l: Pt[]): Pt[] => {
    if (l.length <= 2) return l;
    let im = 0, dm = 0;
    for (let i = 1; i < l.length - 1; i++) {
      const d = distSeg(l[i], l[0], l[l.length - 1]);
      if (d > dm) (dm = d), (im = i);
    }
    if (dm <= tol) return [l[0], l[l.length - 1]];
    return [...dp(l.slice(0, im + 1)).slice(0, -1), ...dp(l.slice(im))];
  };
  const a = dp(pts.slice(0, k + 1));
  const b = dp([...pts.slice(k), pts[0]]);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

/** Points remarquables des axes : extrémités et croisements (pour recaler les angles des pièces) */
function noeuds(murs: MurAxe[]): Pt[] {
  const res: Pt[] = murs.flatMap((m) => [m.a, m.b]);
  for (let i = 0; i < murs.length; i++) {
    for (let j = i + 1; j < murs.length; j++) {
      const a = murs[i], b = murs[j];
      const u = { x: a.b.x - a.a.x, y: a.b.y - a.a.y }, v = { x: b.b.x - b.a.x, y: b.b.y - b.a.y };
      const det = u.x * v.y - u.y * v.x;
      if (Math.abs(det) < 1e-9) continue;
      const s = ((b.a.x - a.a.x) * v.y - (b.a.y - a.a.y) * v.x) / det;
      const t = ((b.a.x - a.a.x) * u.y - (b.a.y - a.a.y) * u.x) / det;
      if (s >= -0.02 && s <= 1.02 && t >= -0.02 && t <= 1.02) res.push({ x: a.a.x + u.x * s, y: a.a.y + u.y * s });
    }
  }
  return res;
}

/**
 * Pièces fermées par les axes des murs. `pas` : taille de la grille (5 cm ; agrandie pour les très grands plans).
 */
export function detecterPieces(murs: MurAxe[], o: { pas?: number; surfaceMin?: number } = {}): PieceTrouvee[] {
  if (!murs.length) return [];
  const xs = murs.flatMap((m) => [m.a.x, m.b.x]), ys = murs.flatMap((m) => [m.a.y, m.b.y]);
  const x0 = Math.min(...xs) - 0.5, y0 = Math.min(...ys) - 0.5;
  const W = Math.max(...xs) + 0.5 - x0, H = Math.max(...ys) + 0.5 - y0;
  let pas = o.pas ?? 0.05;
  while ((W / pas) * (H / pas) > 1_500_000) pas *= 1.5;
  const nx = Math.ceil(W / pas) + 1, ny = Math.ceil(H / pas) + 1;
  const bloque = new Uint8Array(nx * ny);
  const demi = pas * 0.75; // trait d'axe un peu épais : pas de fuite en diagonale
  for (const m of murs) {
    // les bouts sont prolongés de 12 cm : un raccord imparfait ne laisse pas fuir la pièce
    const L = Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y) || 1;
    const ux = (m.b.x - m.a.x) / L, uy = (m.b.y - m.a.y) / L;
    const a = { x: m.a.x - ux * 0.12, y: m.a.y - uy * 0.12 }, b = { x: m.b.x + ux * 0.12, y: m.b.y + uy * 0.12 };
    const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - demi - x0) / pas)), i1 = Math.min(nx - 1, Math.ceil((Math.max(a.x, b.x) + demi - x0) / pas));
    const j0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - demi - y0) / pas)), j1 = Math.min(ny - 1, Math.ceil((Math.max(a.y, b.y) + demi - y0) / pas));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (distSeg({ x: x0 + i * pas, y: y0 + j * pas }, a, b) <= demi) bloque[j * nx + i] = 1;
  }
  // étiquettes : 1 = extérieur, puis 2, 3… = pièces
  const lab = new Int32Array(nx * ny);
  const remplir = (depart: number, v: number): number => {
    const pile = [depart];
    lab[depart] = v;
    let n = 0;
    while (pile.length) {
      const k = pile.pop()!;
      n++;
      const i = k % nx, j = (k - i) / nx;
      if (i > 0 && !lab[k - 1] && !bloque[k - 1]) (lab[k - 1] = v), pile.push(k - 1);
      if (i < nx - 1 && !lab[k + 1] && !bloque[k + 1]) (lab[k + 1] = v), pile.push(k + 1);
      if (j > 0 && !lab[k - nx] && !bloque[k - nx]) (lab[k - nx] = v), pile.push(k - nx);
      if (j < ny - 1 && !lab[k + nx] && !bloque[k + nx]) (lab[k + nx] = v), pile.push(k + nx);
    }
    return n;
  };
  for (let i = 0; i < nx; i++) {
    if (!lab[i] && !bloque[i]) remplir(i, 1);
    const k = (ny - 1) * nx + i;
    if (!lab[k] && !bloque[k]) remplir(k, 1);
  }
  for (let j = 0; j < ny; j++) {
    if (!lab[j * nx] && !bloque[j * nx]) remplir(j * nx, 1);
    if (!lab[j * nx + nx - 1] && !bloque[j * nx + nx - 1]) remplir(j * nx + nx - 1, 1);
  }
  const zones: { v: number; n: number }[] = [];
  let v = 2;
  for (let k = 0; k < nx * ny; k++) if (!lab[k] && !bloque[k]) zones.push({ v, n: remplir(k, v++) });
  const smin = o.surfaceMin ?? 0.8;
  const pts = noeuds(murs);
  const res: PieceTrouvee[] = [];
  for (const z of zones) {
    if (z.n * pas * pas < smin * 0.6) continue;
    const contour = contourZone(lab, nx, ny, z.v, x0, y0, pas);
    if (!contour) continue;
    // le contour suit le bord intérieur du trait d'axe : on revient sur l'axe, puis on recale sur les angles
    let c = simplifierAnneau(contour, pas * 1.6);
    c = c.map((q) => {
      let best: Pt | null = null, bd = 0.22;
      for (const n of pts) {
        const d = Math.hypot(n.x - q.x, n.y - q.y);
        if (d < bd) (bd = d), (best = n);
      }
      return best ? { x: r2(best.x), y: r2(best.y) } : { x: r2(q.x), y: r2(q.y) };
    });
    c = c.filter((q, i) => {
      const p = c[(i + c.length - 1) % c.length];
      return Math.hypot(q.x - p.x, q.y - p.y) > 0.01;
    });
    // points alignés retirés
    c = c.filter((q, i) => {
      const a = c[(i + c.length - 1) % c.length], b = c[(i + 1) % c.length];
      return Math.abs((q.x - a.x) * (b.y - a.y) - (q.y - a.y) * (b.x - a.x)) > 0.004 * Math.hypot(b.x - a.x, b.y - a.y);
    });
    if (c.length < 3) continue;
    if (aire(c) < 0) c.reverse();
    const s = aire(c);
    if (s < smin) continue;
    res.push({ contour: c, surface: Math.round(s * 100) / 100, centre: centreInterieur(lab, nx, ny, z.v, x0, y0, pas) });
  }
  return res.sort((a, b) => b.surface - a.surface);
}

/** Contour (bords de cases) d'une zone de la grille : la plus longue boucle */
function contourZone(lab: Int32Array, nx: number, ny: number, v: number, x0: number, y0: number, pas: number): Pt[] | null {
  // arêtes orientées (sens trigonométrique autour des cases de la zone), indexées par leur point de départ
  const suivant = new Map<number, number[]>();
  const cle = (i: number, j: number) => j * (nx + 1) + i;
  const ajout = (a: number, b: number) => {
    const l = suivant.get(a);
    if (l) l.push(b);
    else suivant.set(a, [b]);
  };
  const dans = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < ny && lab[j * nx + i] === v;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (lab[j * nx + i] !== v) continue;
      if (!dans(i, j - 1)) ajout(cle(i, j), cle(i + 1, j));
      if (!dans(i + 1, j)) ajout(cle(i + 1, j), cle(i + 1, j + 1));
      if (!dans(i, j + 1)) ajout(cle(i + 1, j + 1), cle(i, j + 1));
      if (!dans(i - 1, j)) ajout(cle(i, j + 1), cle(i, j));
    }
  }
  let meilleure: number[] = [];
  while (suivant.size) {
    const [depart] = suivant.keys();
    const boucle = [depart];
    let k = depart;
    for (let garde = 0; garde < 4_000_000; garde++) {
      const l = suivant.get(k);
      if (!l || !l.length) break;
      const n = l.pop()!;
      if (!l.length) suivant.delete(k);
      if (n === depart) break;
      boucle.push(n);
      k = n;
    }
    if (boucle.length > meilleure.length) meilleure = boucle;
  }
  if (meilleure.length < 4) return null;
  // les cases sont centrées sur les nœuds de la grille : coin de case = nœud − pas/2
  return meilleure.map((c) => {
    const i = c % (nx + 1), j = (c - i) / (nx + 1);
    return { x: x0 + (i - 0.5) * pas, y: y0 + (j - 0.5) * pas };
  });
}

/** Point bien à l'intérieur de la zone (pour l'étiquette) : la case la plus éloignée des bords, approchée */
function centreInterieur(lab: Int32Array, nx: number, ny: number, v: number, x0: number, y0: number, pas: number): Pt {
  let sx = 0, sy = 0, n = 0;
  for (let k = 0; k < nx * ny; k++) {
    if (lab[k] !== v) continue;
    const i = k % nx, j = (k - i) / nx;
    sx += i;
    sy += j;
    n++;
  }
  let ci = Math.round(sx / n), cj = Math.round(sy / n);
  if (lab[cj * nx + ci] !== v) {
    // zone en L : la case de la zone la plus proche du centre de gravité
    let bd = Infinity;
    for (let k = 0; k < nx * ny; k++) {
      if (lab[k] !== v) continue;
      const i = k % nx, j = (k - i) / nx;
      const d = (i - ci) ** 2 + (j - cj) ** 2;
      if (d < bd) (bd = d), (ci = i), (cj = j);
    }
  }
  return { x: r2(x0 + ci * pas), y: r2(y0 + cj * pas) };
}

/** Point dans un polygone */
export function dansPolygone(p: Pt, pts: Pt[]): boolean {
  let r = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) r = !r;
  }
  return r;
}

/** Murs extérieurs : une pièce d'un seul côté (essai au milieu et aux quarts du mur) */
export function mursExterieurs(murs: MurAxe[], pieces: PieceTrouvee[]): Set<string> {
  const ext = new Set<string>();
  for (const m of murs) {
    const L = Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y) || 1;
    const n = { x: -(m.b.y - m.a.y) / L, y: (m.b.x - m.a.x) / L };
    let unCote = 0, essais = 0;
    for (const f of [0.25, 0.5, 0.75]) {
      const c = { x: m.a.x + (m.b.x - m.a.x) * f, y: m.a.y + (m.b.y - m.a.y) * f };
      const d = m.epaisseur / 2 + 0.2;
      const g = pieces.some((p) => dansPolygone({ x: c.x + n.x * d, y: c.y + n.y * d }, p.contour));
      const dr = pieces.some((p) => dansPolygone({ x: c.x - n.x * d, y: c.y - n.y * d }, p.contour));
      if (g || dr) essais++;
      if (g !== dr) unCote++;
    }
    if (essais === 0 || unCote * 2 >= Math.max(1, essais)) ext.add(m.id);
  }
  return ext;
}
