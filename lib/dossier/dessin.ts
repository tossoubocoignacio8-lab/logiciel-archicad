/**
 * dessin.ts — LE FORMAT DE DESSIN COMMUN DU DOSSIER DE PLANS
 * ==========================================================
 *
 * Chaque planche est une simple liste de PRIMITIVES (traits, polygones, cercles, textes, images)
 * exprimées en MILLIMÈTRES SUR LE PAPIER (origine en haut à gauche, y vers le bas).
 * Le même dessin sert ensuite à l'aperçu (SVG), au PDF (vectoriel) et au DXF (calques) :
 * ce qu'on voit à l'écran est exactement ce qui est imprimé.
 *
 * Les hachures sont calculées ici (traits découpés dans le polygone) pour être identiques partout.
 * Les épaisseurs de traits suivent l'usage des dessinateurs :
 *   0,70 mm murs coupés · 0,50 mm contours forts · 0,35 mm éléments vus · 0,25 mm fins · 0,18 mm cotes et hachures.
 */

import type { Point } from "../modele/schema";

export type Calque =
  | "cadre"
  | "cartouche"
  | "murs"
  | "ouvertures"
  | "cotes"
  | "textes"
  | "mobilier"
  | "reseaux"
  | "structure"
  | "hachures"
  | "terrain"
  | "toiture"
  | "axes"
  | "images";

export const CALQUES: { id: Calque; nom: string; couleurDXF: number }[] = [
  { id: "cadre", nom: "CADRE", couleurDXF: 7 },
  { id: "cartouche", nom: "CARTOUCHE", couleurDXF: 7 },
  { id: "murs", nom: "MURS", couleurDXF: 7 },
  { id: "ouvertures", nom: "OUVERTURES", couleurDXF: 4 },
  { id: "cotes", nom: "COTATIONS", couleurDXF: 3 },
  { id: "textes", nom: "TEXTES", couleurDXF: 7 },
  { id: "mobilier", nom: "MOBILIER", couleurDXF: 8 },
  { id: "reseaux", nom: "RESEAUX", couleurDXF: 1 },
  { id: "structure", nom: "STRUCTURE", couleurDXF: 6 },
  { id: "hachures", nom: "HACHURES", couleurDXF: 8 },
  { id: "terrain", nom: "TERRAIN", couleurDXF: 2 },
  { id: "toiture", nom: "TOITURE", couleurDXF: 5 },
  { id: "axes", nom: "AXES", couleurDXF: 1 },
  { id: "images", nom: "IMAGES", couleurDXF: 8 },
];

/** Épaisseurs normalisées (mm) */
export const EP = { tresFort: 0.7, fort: 0.5, moyen: 0.35, fin: 0.25, tresFin: 0.18, cote: 0.13 } as const;

export type Style = "plein" | "tirets" | "pointilles" | "mixte";

type Base = { c: Calque; ep: number; st?: Style; col?: string };
export type Prim =
  | (Base & { t: "l"; x1: number; y1: number; x2: number; y2: number })
  | (Base & { t: "pl"; pts: number[]; ferme?: boolean; fond?: string })
  | (Base & { t: "cercle"; x: number; y: number; r: number; fond?: string })
  | {
      t: "txt";
      c: Calque;
      x: number;
      y: number;
      h: number; // hauteur des lettres (mm)
      s: string;
      ali?: "g" | "c" | "d";
      rot?: number; // degrés, sens inverse des aiguilles d'une montre
      gras?: boolean;
      col?: string;
      halo?: boolean; // fond blanc sous le texte (lisible sur les hachures)
      id?: string; // étiquette déplaçable (aperçu) : décalage enregistré dans le projet
      cote?: boolean; // texte d'une cote (vérification de lisibilité)
      longueurCote?: number; // longueur de la ligne de cote (mm)
    }
  | { t: "img"; x: number; y: number; w: number; h: number; data: string; c: Calque };

/** Largeur approximative d'un texte (police Helvetica) */
export function largeurTexte(s: string, h: number, gras = false): number {
  let l = 0;
  for (const ch of s) {
    if (/[il.,:;'!|]/.test(ch)) l += 0.28;
    else if (/[mwMW]/.test(ch)) l += 0.85;
    else if (/[A-Z]/.test(ch)) l += 0.68;
    else if (ch === " ") l += 0.28;
    else if (/[0-9]/.test(ch)) l += 0.556;
    else l += 0.53;
  }
  return l * h * (gras ? 1.06 : 1);
}

/** Boîte englobante d'un texte (sans rotation ou à ±90°) */
export function boiteTexte(p: Extract<Prim, { t: "txt" }>): { x1: number; y1: number; x2: number; y2: number } {
  const w = largeurTexte(p.s, p.h, p.gras);
  const dx = p.ali === "c" ? -w / 2 : p.ali === "d" ? -w : 0;
  const rot = ((p.rot ?? 0) % 360 + 360) % 360;
  if (Math.abs(rot - 90) < 1) return { x1: p.x - p.h, y1: p.y - (dx + w), x2: p.x + p.h * 0.2, y2: p.y - dx };
  if (Math.abs(rot - 270) < 1) return { x1: p.x - p.h * 0.2, y1: p.y + dx, x2: p.x + p.h, y2: p.y + dx + w };
  return { x1: p.x + dx, y1: p.y - p.h, x2: p.x + dx + w, y2: p.y + p.h * 0.22 };
}

// ============================================================================
// Hachures : traits parallèles découpés dans un polygone (règle pair-impair)
// ============================================================================

export type Motif = "beton" | "maconnerie" | "terre" | "beton-maigre" | "isolant" | "poche" | "gravier" | "bois";

/** Segments d'une famille de traits (angle en degrés, pas en mm) découpés dans le polygone */
export function hachuresPolygone(pts: Point[], angle: number, pas: number): [number, number, number, number][] {
  if (pts.length < 3 || pas <= 0) return [];
  const a = (angle * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  // on tourne le polygone pour que les hachures deviennent horizontales
  const r = pts.map((p) => ({ x: p.x * c + p.y * s, y: -p.x * s + p.y * c }));
  const ymin = Math.min(...r.map((p) => p.y)), ymax = Math.max(...r.map((p) => p.y));
  const res: [number, number, number, number][] = [];
  const debut = Math.ceil(ymin / pas) * pas;
  for (let y = debut; y <= ymax; y += pas) {
    const xs: number[] = [];
    for (let i = 0; i < r.length; i++) {
      const p = r[i], q = r[(i + 1) % r.length];
      if ((p.y <= y && q.y > y) || (q.y <= y && p.y > y)) xs.push(p.x + ((y - p.y) / (q.y - p.y)) * (q.x - p.x));
    }
    xs.sort((m, n) => m - n);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      if (xs[i + 1] - xs[i] < 0.05) continue;
      // retour dans le repère du papier
      const x1 = xs[i] * c - y * s, y1 = xs[i] * s + y * c;
      const x2 = xs[i + 1] * c - y * s, y2 = xs[i + 1] * s + y * c;
      res.push([x1, y1, x2, y2]);
    }
    if (res.length > 4000) break; // sécurité
  }
  return res;
}

// ============================================================================
// La feuille : on y ajoute les primitives, avec une « vue » (modèle → papier)
// ============================================================================

/** Passage du modèle (mètres, Y vers le nord) au papier (mm, y vers le bas) */
export type Vue = { echelle: number; ox: number; oy: number };

export class Feuille {
  prims: Prim[] = [];
  vue: Vue = { echelle: 100, ox: 0, oy: 0 };

  /** mm de papier pour un mètre réel */
  get k() {
    return 1000 / this.vue.echelle;
  }
  X(x: number) {
    return this.vue.ox + x * this.k;
  }
  Y(y: number) {
    return this.vue.oy - y * this.k;
  }
  P(p: Point): Point {
    return { x: this.X(p.x), y: this.Y(p.y) };
  }

  // --- primitives en coordonnées PAPIER (mm)
  ligneP(x1: number, y1: number, x2: number, y2: number, c: Calque, ep: number = EP.fin, st?: Style, col?: string) {
    this.prims.push({ t: "l", x1, y1, x2, y2, c, ep, st, col });
  }
  polyP(pts: Point[], c: Calque, ep: number = EP.fin, o: { ferme?: boolean; fond?: string; st?: Style; col?: string } = {}) {
    this.prims.push({ t: "pl", pts: pts.flatMap((p) => [p.x, p.y]), ferme: o.ferme ?? true, fond: o.fond, c, ep, st: o.st, col: o.col });
  }
  rectP(x: number, y: number, w: number, h: number, c: Calque, ep: number = EP.fin, o: { fond?: string; st?: Style; col?: string } = {}) {
    this.polyP([{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], c, ep, o);
  }
  cercleP(x: number, y: number, r: number, c: Calque, ep: number = EP.fin, o: { fond?: string; st?: Style; col?: string } = {}) {
    this.prims.push({ t: "cercle", x, y, r, c, ep, fond: o.fond, st: o.st, col: o.col });
  }
  texteP(x: number, y: number, s: string, h: number, o: Partial<Omit<Extract<Prim, { t: "txt" }>, "t" | "x" | "y" | "s" | "h">> = {}) {
    if (!s) return;
    this.prims.push({ t: "txt", x, y, s, h, c: o.c ?? "textes", ...o });
  }
  hachuresP(pts: Point[], motif: Motif, col?: string) {
    const famille = (angle: number, pas: number, ep: number = EP.tresFin) => {
      for (const [x1, y1, x2, y2] of hachuresPolygone(pts, angle, pas)) this.ligneP(x1, y1, x2, y2, "hachures", ep, undefined, col);
    };
    const k = Math.max(0.6, Math.min(1.6, this.k / 20)); // pas des hachures selon l'échelle
    switch (motif) {
      case "beton":
        famille(45, 1.2 * k);
        break;
      case "maconnerie":
        famille(45, 1.4 * k);
        famille(135, 1.4 * k);
        break;
      case "terre":
        famille(45, 2.2 * k);
        famille(135, 6.6 * k);
        break;
      case "beton-maigre":
        famille(45, 2.6 * k);
        famille(135, 5.2 * k);
        break;
      case "isolant":
        famille(0, 1.6 * k);
        break;
      case "gravier":
        famille(30, 1.8 * k);
        famille(150, 1.8 * k);
        break;
      case "bois":
        famille(0, 0.9 * k);
        break;
      case "poche":
        this.polyP(pts, "hachures", EP.tresFin, { fond: col ?? "#3b3f45" });
        break;
    }
  }

  // --- primitives en coordonnées du MODÈLE (mètres)
  ligne(a: Point, b: Point, c: Calque, ep: number = EP.fin, st?: Style, col?: string) {
    this.ligneP(this.X(a.x), this.Y(a.y), this.X(b.x), this.Y(b.y), c, ep, st, col);
  }
  poly(pts: Point[], c: Calque, ep: number = EP.fin, o: { ferme?: boolean; fond?: string; st?: Style; col?: string } = {}) {
    this.polyP(pts.map((p) => this.P(p)), c, ep, o);
  }
  cercle(p: Point, r: number, c: Calque, ep: number = EP.fin, o: { fond?: string; st?: Style; col?: string } = {}) {
    this.cercleP(this.X(p.x), this.Y(p.y), r * this.k, c, ep, o);
  }
  texte(p: Point, s: string, h: number, o: Partial<Omit<Extract<Prim, { t: "txt" }>, "t" | "x" | "y" | "s" | "h">> = {}) {
    this.texteP(this.X(p.x), this.Y(p.y), s, h, o);
  }
  hachures(pts: Point[], motif: Motif, col?: string) {
    this.hachuresP(pts.map((p) => this.P(p)), motif, col);
  }
  /** Arc approché par une polyligne (angles en degrés, repère du modèle) */
  arc(c: Point, r: number, a1: number, a2: number, calque: Calque, ep: number = EP.tresFin, st?: Style) {
    const n = Math.max(6, Math.ceil(Math.abs(a2 - a1) / 8));
    const pts: Point[] = [];
    for (let i = 0; i <= n; i++) {
      const a = ((a1 + ((a2 - a1) * i) / n) * Math.PI) / 180;
      pts.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
    }
    this.poly(pts, calque, ep, { ferme: false, st });
  }

  /**
   * Cote (ligne de dimension) entre a et b (modèle), décalée de `dec` mm sur le papier vers la gauche
   * de a→b. Traits d'attache, petits traits obliques à 45°, valeur en mètres au-dessus de la ligne.
   */
  cote(a: Point, b: Point, dec: number, o: { texte?: string; h?: number; id?: string; ep?: number; attache?: boolean } = {}) {
    const A = this.P(a), B = this.P(b);
    const L = Math.hypot(B.x - A.x, B.y - A.y);
    if (L < 0.3) return;
    const ux = (B.x - A.x) / L, uy = (B.y - A.y) / L;
    // gauche de a→b sur le papier (y vers le bas) : (uy, -ux)
    const nx = uy, ny = -ux;
    const A2 = { x: A.x + nx * dec, y: A.y + ny * dec }, B2 = { x: B.x + nx * dec, y: B.y + ny * dec };
    const s = Math.sign(dec) || 1;
    if (o.attache !== false) {
      this.ligneP(A.x + nx * s * 1, A.y + ny * s * 1, A2.x + nx * s * 1.5, A2.y + ny * s * 1.5, "cotes", EP.cote);
      this.ligneP(B.x + nx * s * 1, B.y + ny * s * 1, B2.x + nx * s * 1.5, B2.y + ny * s * 1.5, "cotes", EP.cote);
    }
    this.ligneP(A2.x - ux * 1.2, A2.y - uy * 1.2, B2.x + ux * 1.2, B2.y + uy * 1.2, "cotes", o.ep ?? EP.cote);
    const ob = 1.1;
    for (const P of [A2, B2]) this.ligneP(P.x - (ux + nx) * ob * 0.7, P.y - (uy + ny) * ob * 0.7, P.x + (ux + nx) * ob * 0.7, P.y + (uy + ny) * ob * 0.7, "cotes", EP.fin);
    const valeur = o.texte ?? fmt(Math.hypot(b.x - a.x, b.y - a.y), 2);
    const h = o.h ?? 2.2;
    // texte parallèle à la cote, lisible de bas en haut ou de gauche à droite
    let ang = (Math.atan2(-uy, ux) * 180) / Math.PI; // angle papier → angle trigo (y vers le haut)
    if (ang > 90.5) ang -= 180;
    if (ang <= -89.5) ang += 180;
    let m = { x: (A2.x + B2.x) / 2, y: (A2.y + B2.y) / 2 };
    // cote trop courte pour son texte : le texte est reporté au-delà de l'extrémité
    const wt = largeurTexte(valeur, h);
    let longueurTexte = L;
    if (wt > L - 1) {
      m = { x: B2.x + ux * (wt / 2 + 2), y: B2.y + uy * (wt / 2 + 2) };
      longueurTexte = wt + 2;
    }
    // décalage du texte « au-dessus » de la ligne (vers le haut du texte)
    const ar = (ang * Math.PI) / 180;
    const haut = { x: -Math.sin(ar), y: -Math.cos(ar) };
    this.texteP(m.x + haut.x * 0.8, m.y + haut.y * 0.8, valeur, h, { ali: "c", rot: Math.round(ang * 100) / 100, c: "cotes", cote: true, longueurCote: longueurTexte, id: o.id, halo: true });
  }

  /** Repère de niveau : triangle + texte (« ±0,00 », « +2,70 ») au point papier (x, y) */
  niveauP(x: number, y: number, valeur: number, libelle = "", vers: "g" | "d" = "d") {
    const s = vers === "d" ? 1 : -1;
    this.polyP([{ x, y }, { x: x - 1.4, y: y - 2.2 }, { x: x + 1.4, y: y - 2.2 }], "cotes", EP.tresFin, { fond: "#111111" });
    this.ligneP(x, y, x + s * 14, y, "cotes", EP.tresFin);
    const t = (valeur >= 0 ? (Math.abs(valeur) < 0.005 ? "±" : "+") : "−") + fmt(Math.abs(valeur), 2);
    this.texteP(x + s * 2, y - 0.9, t, 2.2, { ali: vers === "d" ? "g" : "d", c: "cotes", gras: true });
    if (libelle) this.texteP(x + s * 2, y + 3, libelle, 1.8, { ali: vers === "d" ? "g" : "d", c: "cotes" });
  }

  /** Flèche du nord (angle = rotation du nord, degrés, sens horaire) */
  nordP(x: number, y: number, angle = 0, taille = 12) {
    const a = (angle * Math.PI) / 180;
    const R = (dx: number, dy: number) => ({ x: x + dx * Math.cos(a) - dy * Math.sin(a), y: y + dx * Math.sin(a) + dy * Math.cos(a) });
    this.cercleP(x, y, taille / 2, "cadre", EP.tresFin);
    this.polyP([R(0, -taille / 2), R(taille / 5, taille / 3), R(0, taille / 6), R(-taille / 5, taille / 3)], "cadre", EP.tresFin, { fond: "#111111" });
    const n = R(0, -taille / 2 - 3);
    this.texteP(n.x, n.y, "N", 3, { ali: "c", gras: true, c: "cadre" });
  }

  /** Échelle graphique (en mètres réels) */
  echelleGraphiqueP(x: number, y: number) {
    const choix = [1, 2, 5, 10, 20, 50, 100];
    const L = choix.find((l) => l * this.k >= 25) ?? 100;
    const w = L * this.k;
    for (let i = 0; i < 4; i++) this.rectP(x + (i * w) / 4, y, w / 4, 1.6, "cadre", EP.tresFin, { fond: i % 2 ? "#ffffff" : "#111111" });
    this.texteP(x, y + 4.6, "0", 1.9, { ali: "c", c: "cadre" });
    this.texteP(x + w / 2, y + 4.6, fmt(L / 2, L / 2 < 1 ? 1 : 0), 1.9, { ali: "c", c: "cadre" });
    this.texteP(x + w, y + 4.6, `${fmt(L, 0)} m`, 1.9, { ali: "c", c: "cadre" });
  }

  /**
   * Tableau : colonnes de largeurs `l` (mm). Première ligne = en-tête (gras, grisé).
   * Renvoie la hauteur occupée. `alignement` : par colonne (g, c, d).
   */
  tableauP(x: number, y: number, l: number[], lignes: string[][], o: { h?: number; alignement?: ("g" | "c" | "d")[]; titre?: string; totalGras?: boolean } = {}): number {
    const h = o.h ?? 2.2;
    const H = h * 2.1;
    let yy = y;
    if (o.titre) {
      this.texteP(x, yy + h * 1.4, o.titre, h * 1.3, { gras: true });
      yy += h * 2.4;
    }
    const W = l.reduce((s, v) => s + v, 0);
    lignes.forEach((ligne, i) => {
      if (i === 0) this.rectP(x, yy, W, H, "cartouche", EP.tresFin, { fond: "#e8eaed" });
      let xx = x;
      ligne.forEach((cel, j) => {
        const ali = o.alignement?.[j] ?? (j === 0 ? "g" : "d");
        const tx = ali === "g" ? xx + 1.2 : ali === "c" ? xx + l[j] / 2 : xx + l[j] - 1.2;
        // texte trop long : on le raccourcit pour qu'il tienne dans sa case
        let t = cel;
        while (t.length > 3 && largeurTexte(t, h, i === 0) > l[j] - 2) t = t.slice(0, -2) + "…";
        this.texteP(tx, yy + H * 0.68, t, h, { ali, gras: i === 0 || (o.totalGras && i === lignes.length - 1), c: "textes" });
        xx += l[j];
      });
      this.ligneP(x, yy + H, x + W, yy + H, "cartouche", EP.tresFin);
      yy += H;
    });
    // contour et séparations verticales
    this.rectP(x, y + (o.titre ? h * 2.4 : 0), W, yy - y - (o.titre ? h * 2.4 : 0), "cartouche", EP.fin);
    let xx = x;
    for (const w of l.slice(0, -1)) {
      xx += w;
      this.ligneP(xx, y + (o.titre ? h * 2.4 : 0), xx, yy, "cartouche", EP.tresFin);
    }
    return yy - y;
  }
}

/** Nombre au format français : 2,70 */
export function fmt(v: number, d = 2): string {
  const [ent, dec] = Math.abs(v).toFixed(d).split(".");
  const e = ent.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return (v < 0 && Number(v.toFixed(d)) !== 0 ? "−" : "") + e + (dec ? "," + dec : "");
}

/** Montant en FCFA : 1 250 000 */
export function fcfa(v: number): string {
  return Math.round(v)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/** Emprise (en mm papier) d'une liste de primitives */
export function emprisePrims(prims: Prim[]): { x1: number; y1: number; x2: number; y2: number } | null {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const ajouter = (x: number, y: number) => {
    x1 = Math.min(x1, x);
    y1 = Math.min(y1, y);
    x2 = Math.max(x2, x);
    y2 = Math.max(y2, y);
  };
  for (const p of prims) {
    if (p.t === "l") {
      ajouter(p.x1, p.y1);
      ajouter(p.x2, p.y2);
    } else if (p.t === "pl") for (let i = 0; i + 1 < p.pts.length; i += 2) ajouter(p.pts[i], p.pts[i + 1]);
    else if (p.t === "cercle") {
      ajouter(p.x - p.r, p.y - p.r);
      ajouter(p.x + p.r, p.y + p.r);
    } else if (p.t === "txt") {
      const b = boiteTexte(p);
      ajouter(b.x1, b.y1);
      ajouter(b.x2, b.y2);
    } else {
      ajouter(p.x, p.y);
      ajouter(p.x + p.w, p.y + p.h);
    }
  }
  return x1 === Infinity ? null : { x1, y1, x2, y2 };
}
