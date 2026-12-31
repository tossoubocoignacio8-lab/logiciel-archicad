/**
 * import/image.ts — LECTURE D'UN PLAN EN IMAGE (V1.11) : scan, photo, croquis
 * ==========================================================================
 * Tout se fait dans le navigateur, sur une image en niveaux de gris (aucun envoi) :
 *   - redressement de la perspective (4 coins placés par l'utilisateur, homographie, rééchantillonnage) ;
 *   - calage de l'échelle (deux points + distance réelle) ;
 *   - encre : seuil adaptatif (moyenne locale) combiné au seuil global d'Otsu, robuste à un éclairage inégal ;
 *   - murs pleins (plan scanné) : ouverture morphologique (on garde ce qui est plus épais que 6 cm), puis
 *     bandes horizontales et verticales → morceaux de murs avec leur épaisseur ;
 *   - murs en double trait (croquis, plan au trait) : traits fins horizontaux et verticaux, puis paires de
 *     lignes parallèles (même méthode que le DXF) ;
 *   - ouvertures : ruptures des murs, arc de porte ou châssis cherchés dans l'image au droit de la rupture.
 * Seuls les murs horizontaux et verticaux (après redressement) sont reconnus automatiquement ; les autres se
 * décalquent à la main ou viennent de la lecture par l'IA.
 */

import type { Pt, SegDXF } from "./dxf";
import { apparier } from "./analyse-dxf";
import { assemblerMurs, resumeProposition, separerChassis, traitsDansMurs, type Morceau, type Proposition, type TypeOuverture } from "./murs";

export type Gris = { l: number; h: number; px: Uint8Array };
export type Masque = { l: number; h: number; m: Uint8Array };

/** Niveaux de gris depuis des pixels RVBA (canvas) */
export function grisDepuisRVBA(data: Uint8ClampedArray | Uint8Array, l: number, h: number): Gris {
  const px = new Uint8Array(l * h);
  for (let i = 0, j = 0; i < px.length; i++, j += 4) {
    const a = data[j + 3] / 255;
    px[i] = Math.round((0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2]) * a + 255 * (1 - a));
  }
  return { l, h, px };
}

/** Seuil d'Otsu */
export function seuilOtsu(g: Gris): number {
  const hist = new Float64Array(256);
  for (const v of g.px) hist[v]++;
  const n = g.px.length;
  let somme = 0;
  for (let i = 0; i < 256; i++) somme += i * hist[i];
  let sB = 0, wB = 0, mieux = 0, seuil = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = n - wB;
    if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB, mF = (somme - sB) / wF;
    const v = wB * wF * (mB - mF) ** 2;
    if (v > mieux) (mieux = v), (seuil = t);
  }
  return seuil;
}

/** Image intégrale (sommes cumulées) d'un tableau l × h */
function integrale(v: ArrayLike<number>, l: number, h: number): Float64Array {
  const I = new Float64Array((l + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let ligne = 0;
    for (let x = 0; x < l; x++) {
      ligne += v[y * l + x];
      I[(y + 1) * (l + 1) + x + 1] = I[y * (l + 1) + x + 1] + ligne;
    }
  }
  return I;
}
const boite = (I: Float64Array, l: number, x0: number, y0: number, x1: number, y1: number) => I[y1 * (l + 1) + x1] - I[y0 * (l + 1) + x1] - I[y1 * (l + 1) + x0] + I[y0 * (l + 1) + x0];

/** Encre : plus sombre que la moyenne locale (fenêtre ~ 1/12 de l'image) et que le seuil global relevé */
export function encre(g: Gris, o: { fenetre?: number; contraste?: number } = {}): Masque {
  const { l, h, px } = g;
  const otsu = seuilOtsu(g);
  const r = Math.max(8, Math.round(o.fenetre ?? Math.max(l, h) / 24));
  const k = o.contraste ?? 0.16;
  const I = integrale(px, l, h);
  const m = new Uint8Array(l * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < l; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(l, x + r + 1);
      const moy = boite(I, l, x0, y0, x1, y1) / ((x1 - x0) * (y1 - y0));
      const v = px[y * l + x];
      m[y * l + x] = v < moy * (1 - k) && v < Math.max(otsu + 30, 150) ? 1 : 0;
    }
  }
  return { l, h, m };
}

/** Érosion puis dilatation par un carré de côté c : garde les zones d'encre plus épaisses que c */
export function ouverture(M: Masque, c: number): Masque {
  const { l, h, m } = M;
  const I = integrale(m, l, h);
  const a = Math.floor(c / 2), b = c - a;
  const ero = new Uint8Array(l * h);
  for (let y = a; y < h - b + 1; y++) for (let x = a; x < l - b + 1; x++) if (boite(I, l, x - a, y - a, x + b, y + b) === c * c) ero[y * l + x] = 1;
  // l'encre érodée en e recouvrait [e − a, e + b[ : on la rétablit
  return dilater({ l, h, m: ero }, a, b - 1, a, b - 1);
}

/** Dilatation rectangulaire : chaque pixel d'encre s'étend de g à gauche, d à droite, hA en haut, bA en bas */
export function dilater(M: Masque, g: number, d: number, hA: number, bA: number): Masque {
  const { l, h, m } = M;
  const I = integrale(m, l, h);
  const r = new Uint8Array(l * h);
  for (let y = 0; y < h; y++) {
    // un pixel est atteint par l'encre située entre y − bA et y + hA (et x − d, x + g)
    const y0 = Math.max(0, y - bA), y1 = Math.min(h, y + hA + 1);
    for (let x = 0; x < l; x++) {
      const x0 = Math.max(0, x - d), x1 = Math.min(l, x + g + 1);
      if (boite(I, l, x0, y0, x1, y1) > 0) r[y * l + x] = 1;
    }
  }
  return { l, h, m: r };
}

type Bande = { y0: number; y1: number; runs: [number, number][] };

/** Bandes d'encre horizontales : suites de lignes de pixels ayant des segments qui se recouvrent */
function bandes(M: Masque, longMin: number, horizontal: boolean): Bande[] {
  const L = horizontal ? M.l : M.h, N = horizontal ? M.h : M.l;
  const at = (i: number, j: number) => (horizontal ? M.m[j * M.l + i] : M.m[i * M.l + j]);
  const finies: Bande[] = [];
  let actives: Bande[] = [];
  for (let j = 0; j < N; j++) {
    const runs: [number, number][] = [];
    let debut = -1;
    for (let i = 0; i <= L; i++) {
      const v = i < L ? at(i, j) : 0;
      if (v && debut < 0) debut = i;
      else if (!v && debut >= 0) {
        if (i - debut >= longMin) runs.push([debut, i]);
        debut = -1;
      }
    }
    const suivantes: Bande[] = [];
    for (const r of runs) {
      const b = actives.find((x) => {
        const [p0, p1] = x.runs[x.runs.length - 1];
        const rec = Math.min(p1, r[1]) - Math.max(p0, r[0]);
        // même segment d'une ligne à l'autre : recouvrement d'au moins 60 % du plus long (un mur perpendiculaire
        // qui part du bord du mur ne prolonge pas la bande)
        return rec >= 0.6 * Math.max(p1 - p0, r[1] - r[0]) && !suivantes.includes(x);
      });
      if (b) {
        b.y1 = j;
        b.runs.push(r);
        suivantes.push(b);
      } else suivantes.push({ y0: j, y1: j, runs: [r] });
    }
    for (const b of actives) if (!suivantes.includes(b)) finies.push(b);
    actives = suivantes;
  }
  return [...finies, ...actives];
}

/**
 * Traits : composantes connexes des segments de pixels assez longs (un trait légèrement penché ou tremblé reste
 * d'un seul tenant). Renvoie, pour chaque composante, son étendue et sa position moyenne (pondérée par l'encre).
 */
function traits(M: Masque, longMin: number, horizontal: boolean): { x0: number; x1: number; y: number; ep: number }[] {
  const L = horizontal ? M.l : M.h, N = horizontal ? M.h : M.l;
  const at = (i: number, j: number) => (horizontal ? M.m[j * M.l + i] : M.m[i * M.l + j]);
  type Run = { j: number; a: number; b: number; id: number };
  const parent: number[] = [];
  const trouver = (i: number): number => (parent[i] === i ? i : (parent[i] = trouver(parent[i])));
  const tous: Run[] = [];
  let prec: Run[] = [];
  for (let j = 0; j < N; j++) {
    const cour: Run[] = [];
    let debut = -1;
    for (let i = 0; i <= L; i++) {
      const v = i < L ? at(i, j) : 0;
      if (v && debut < 0) debut = i;
      else if (!v && debut >= 0) {
        if (i - debut >= longMin) {
          const r: Run = { j, a: debut, b: i, id: parent.length };
          parent.push(r.id);
          for (const q of prec) if (Math.min(q.b, r.b) - Math.max(q.a, r.a) > 0) parent[trouver(q.id)] = trouver(r.id);
          cour.push(r);
          tous.push(r);
        }
        debut = -1;
      }
    }
    prec = cour;
  }
  const comps = new Map<number, { x0: number; x1: number; j0: number; j1: number; s: number; w: number }>();
  for (const r of tous) {
    const c = trouver(r.id);
    const k = comps.get(c) ?? { x0: Infinity, x1: -Infinity, j0: Infinity, j1: -Infinity, s: 0, w: 0 };
    k.x0 = Math.min(k.x0, r.a);
    k.x1 = Math.max(k.x1, r.b);
    k.j0 = Math.min(k.j0, r.j);
    k.j1 = Math.max(k.j1, r.j);
    k.s += (r.j + 0.5) * (r.b - r.a);
    k.w += r.b - r.a;
    comps.set(c, k);
  }
  return [...comps.values()].map((k) => ({ x0: k.x0, x1: k.x1, y: k.s / k.w, ep: k.j1 - k.j0 + 1 }));
}

/** Étendue d'une bande : lignes de pixels de longueur typique (on écarte les lignes coupées par un mur voisin) */
function etendueBande(b: Bande): [number, number] {
  const longs = b.runs.map((r) => r[1] - r[0]);
  const max = Math.max(...longs);
  const bons = b.runs.filter((r) => r[1] - r[0] >= 0.6 * max);
  const x0 = bons.map((r) => r[0]).sort((a, c) => a - c);
  const x1 = bons.map((r) => r[1]).sort((a, c) => a - c);
  return [x0[Math.floor(x0.length * 0.2)], x1[Math.ceil(x1.length * 0.8) - 1]];
}

export type ResultatImage = { proposition: Proposition; mursPleins: number; traits: number; ms: number };
export type OptionsImage = { pxParM: number; progres?: (etape: string, part: number) => void | Promise<void> };

/** Pixel (x vers la droite, y vers le bas) → mètres (y vers le haut) */
export const versMetres = (q: Pt, pxParM: number, h: number): Pt => ({ x: q.x / pxParM, y: (h - q.y) / pxParM });
export const versPixels = (q: Pt, pxParM: number, h: number): Pt => ({ x: q.x * pxParM, y: h - q.y * pxParM });

/** Proposition de murs et d'ouvertures à partir d'une image redressée et calée */
export async function analyserImage(g: Gris, o: OptionsImage): Promise<ResultatImage> {
  const t0 = Date.now();
  const k = o.pxParM;
  const etape = async (e: string, part: number) => {
    await o.progres?.(e, part);
    await new Promise((r) => setTimeout(r, 0)); // laisse l'écran se rafraîchir (indicateur de progression)
  };
  await etape("Repérage de l'encre", 0.05);
  const ink = encre(g);
  await etape("Murs pleins", 0.25);
  const c = Math.max(3, Math.round(0.06 * k));
  const pleins = ouverture(ink, c);
  const morceaux: Morceau[] = [];
  // longueur minimale d'un morceau de mur plein : 15 cm (bouts de mur entre une porte et un angle)
  const L0 = Math.max(6, Math.round(0.15 * k));
  for (const horizontal of [true, false]) {
    for (const b of bandes(pleins, L0, horizontal)) {
      const ep = b.y1 - b.y0 + 1;
      if (ep < c || ep > 0.62 * k) continue;
      const [x0, x1] = etendueBande(b);
      if (x1 - x0 < Math.max(L0, ep)) continue; // plus long qu'épais : sinon c'est un mur de l'autre sens
      const ym = (b.y0 + b.y1 + 1) / 2;
      const A = horizontal ? { x: x0, y: ym } : { x: ym, y: x0 }, B = horizontal ? { x: x1, y: ym } : { x: ym, y: x1 };
      morceaux.push({ a: versMetres(A, k, g.h), b: versMetres(B, k, g.h), e: ep / k, source: "mur plein dans l'image" });
    }
  }
  const nPleins = morceaux.length;
  await etape("Traits", 0.5);
  // traits fins : encre hors des murs pleins, épaissie de 2 cm perpendiculairement pour suivre un trait tremblé
  const autour = dilater(pleins, 2, 2, 2, 2);
  const fins: Masque = { l: g.l, h: g.h, m: ink.m.map((v, i) => (v && !autour.m[i] ? 1 : 0)) };
  const r = Math.max(1, Math.round(0.02 * k));
  const segs: SegDXF[] = [];
  const Ls = Math.max(6, Math.round(0.28 * k));
  for (const horizontal of [true, false]) {
    const ep = horizontal ? dilater(fins, 0, 0, r, r) : dilater(fins, r, r, 0, 0);
    for (const t of traits(ep, Ls, horizontal)) {
      if (t.ep > 2 * r + 0.07 * k) continue; // trop épais pour un trait (hachures, texte, traits fusionnés)
      const A = horizontal ? { x: t.x0, y: t.y } : { x: t.y, y: t.x0 }, B = horizontal ? { x: t.x1, y: t.y } : { x: t.y, y: t.x1 };
      segs.push({ a: versMetres(A, k, g.h), b: versMetres(B, k, g.h), calque: "traits" });
    }
  }
  await etape("Paires de traits", 0.65);
  morceaux.push(...apparier(segs, 1, 0.07, 0.5).map((x) => ({ ...x, source: "double trait dans l'image" })));
  const sep = separerChassis(morceaux);
  sep.indices.push(...traitsDansMurs(segs, sep.murs));
  await etape("Ouvertures", 0.8);
  // une rupture de mur : arc de porte ou châssis cherché dans l'encre
  const encreEn = (q: Pt) => {
    const p = versPixels(q, k, g.h);
    const x = Math.round(p.x), y = Math.round(p.y);
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < g.l && yy < g.h && ink.m[yy * g.l + xx]) return true;
    }
    return false;
  };
  const testerRupture = (w: { u: Pt; n: Pt; d: number; e: number }, ta: number, tb: number): TypeOuverture | { type: TypeOuverture; cote: number } | null => {
    const L = tb - ta;
    const P = (t: number, dn: number) => ({ x: w.n.x * (w.d + dn) + w.u.x * t, y: w.n.y * (w.d + dn) + w.u.y * t });
    // arc de porte : centré sur un tableau, d'un côté du mur, rayon = largeur de la rupture
    for (const [tc, sens] of [[ta, 1], [tb, -1]] as const) {
      for (const cote of [1, -1]) {
        const c = P(tc, (cote * w.e) / 2);
        let n = 0, oui = 0;
        for (let a = 12; a <= 78; a += 6) {
          const r0 = (a * Math.PI) / 180;
          const q = { x: c.x + L * (Math.cos(r0) * w.u.x * sens + Math.sin(r0) * w.n.x * cote), y: c.y + L * (Math.cos(r0) * w.u.y * sens + Math.sin(r0) * w.n.y * cote) };
          n++;
          if (encreEn(q)) oui++;
        }
        if (oui >= 0.6 * n) return { type: "porte", cote };
      }
    }
    // châssis : trait le long de l'axe dans la rupture
    let n = 0, oui = 0;
    for (let t = ta + 0.12 * L; t <= tb - 0.12 * L; t += Math.max(0.03, L / 20)) {
      n++;
      if (encreEn(P(t, 0))) oui++;
    }
    return n && oui >= 0.6 * n ? "fenetre" : null;
  };
  const { murs, ouvertures } = assemblerMurs(sep.murs, sep.indices, { testerRupture });
  await etape("Terminé", 1);
  const proposition: Proposition = { murs, ouvertures: ouvertures.map((x) => ({ ...x, type: x.type ?? "fenetre" })), etiquettes: [], meubles: [], avertissements: [] };
  if (!murs.length) proposition.avertissements.push("Aucun mur reconnu dans l'image : décalquez à la main, ou essayez la lecture par l'IA.");
  proposition.resume = resumeProposition(proposition);
  return { proposition, mursPleins: nPleins, traits: segs.length, ms: Date.now() - t0 };
}

/** Échelle (pixels par mètre) à partir de deux points cliqués et de la distance réelle */
export function echelleDeuxPoints(a: Pt, b: Pt, distanceM: number): number {
  return Math.hypot(b.x - a.x, b.y - a.y) / distanceM;
}

/** Homographie qui envoie les 4 points src sur les 4 points dst (matrice 3×3 à plat, h33 = 1) */
export function homographie(src: Pt[], dst: Pt[]): number[] {
  const A: number[][] = [];
  const B: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    B.push(v);
  }
  // élimination de Gauss avec pivot partiel
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    [B[c], B[p]] = [B[p], B[c]];
    if (Math.abs(A[c][c]) < 1e-12) throw new Error("Les 4 coins sont alignés : placez-les aux 4 angles du plan.");
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      B[r] -= f * B[c];
    }
  }
  return [...B.map((b, i) => b / A[i][i]), 1];
}

export const appliquerH = (H: number[], q: Pt): Pt => {
  const w = H[6] * q.x + H[7] * q.y + H[8];
  return { x: (H[0] * q.x + H[1] * q.y + H[2]) / w, y: (H[3] * q.x + H[4] * q.y + H[5]) / w };
};

/**
 * Redresse une photo prise de travers : les 4 coins (haut-gauche, haut-droit, bas-droit, bas-gauche) d'un
 * rectangle connu du plan deviennent un rectangle de largeurM × hauteurM, à pxParM pixels par mètre, avec une
 * marge autour. Rééchantillonnage bilinéaire.
 */
export function redresser(g: Gris, coins: Pt[], largeurM: number, hauteurM: number, pxParM: number, margeM = 1): { image: Gris; pxParM: number } {
  const m = margeM * pxParM;
  const W = Math.round(largeurM * pxParM + 2 * m), Hh = Math.round(hauteurM * pxParM + 2 * m);
  const dst = [
    { x: m, y: m },
    { x: m + largeurM * pxParM, y: m },
    { x: m + largeurM * pxParM, y: m + hauteurM * pxParM },
    { x: m, y: m + hauteurM * pxParM },
  ];
  const H = homographie(dst, coins); // de l'image redressée vers la photo
  const px = new Uint8Array(W * Hh);
  for (let y = 0; y < Hh; y++) {
    for (let x = 0; x < W; x++) {
      const s = appliquerH(H, { x: x + 0.5, y: y + 0.5 });
      const sx = s.x - 0.5, sy = s.y - 0.5;
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      if (x0 < 0 || y0 < 0 || x0 + 1 >= g.l || y0 + 1 >= g.h) {
        px[y * W + x] = 255;
        continue;
      }
      const fx = sx - x0, fy = sy - y0;
      const i = y0 * g.l + x0;
      const v = g.px[i] * (1 - fx) * (1 - fy) + g.px[i + 1] * fx * (1 - fy) + g.px[i + g.l] * (1 - fx) * fy + g.px[i + g.l + 1] * fx * fy;
      px[y * W + x] = Math.round(v);
    }
  }
  return { image: { l: W, h: Hh, px }, pxParM };
}

/** Réduit une image trop grande (moyenne par blocs) : l'analyse se fait sur 2 400 px au plus */
export function reduire(g: Gris, maxPx = 2400): { image: Gris; facteur: number } {
  const f = Math.max(g.l, g.h) / maxPx;
  if (f <= 1) return { image: g, facteur: 1 };
  const l = Math.round(g.l / f), h = Math.round(g.h / f);
  const px = new Uint8Array(l * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < l; x++) {
      const sx0 = Math.floor(x * f), sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * f)), sy0 = Math.floor(y * f), sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * f));
      let s = 0, n = 0;
      for (let yy = sy0; yy < Math.min(sy1, g.h); yy++) for (let xx = sx0; xx < Math.min(sx1, g.l); xx++) (s += g.px[yy * g.l + xx]), n++;
      px[y * l + x] = n ? Math.round(s / n) : 255;
    }
  }
  return { image: { l, h, px }, facteur: f };
}
