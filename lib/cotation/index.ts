/**
 * cotation/index.ts — LE MOTEUR DE COTATION (plans de niveau)
 * ===========================================================
 *
 * Calcule TOUTES les cotes d'un plan de niveau, comme les poserait un dessinateur, puis les PLACE sans
 * chevauchement (entre elles, avec les noms des pièces et avec le mobilier). Le résultat est une liste de
 * primitives en coordonnées du modèle (mètres, Y vers le nord) : le même résultat sert à l'écran (SVG),
 * au dossier (PDF vectoriel) et au DXF (calque « COTATIONS »). Les cotes sont recalculées à chaque
 * changement du modèle : elles sont donc associatives (un mur déplacé, et toutes les cotes suivent).
 *
 * Familles (activables séparément) :
 *   exterieures  3 chaînes par façade : ouvertures et trumeaux (la plus proche), décrochements, cote totale ;
 *   interieures  chaînes intérieures : épaisseurs des murs et cloisons, distances entre cloisons (= dimensions des pièces) ;
 *   ouvertures   « FE1 120 × 125, all. 95 » pour les fenêtres, « PO1 90 × 215 » pour les portes (repère du tableau) ;
 *   niveaux      repère de niveau normalisé (±0,00, sol fini de chaque pièce, seuils, rampes) ;
 *   hsp          hauteur sous plafond dans chaque pièce ;
 *   axes         grille des axes de structure (A, B… / 1, 2…) et cotes entre axes ;
 *   escaliers    nombre de marches, hauteur × giron, ligne de foulée et flèche du sens de montée ;
 *   pentes       flèche et pente en % (rampes, balcons, terrasses) ;
 *   surfaces     surface de chaque pièce et surface habitable du niveau ;
 *   manuelles    cotes posées avec l'outil Cotation (Q) : linéaires, alignées, en chaîne, cumulées,
 *                angulaires, rayon, diamètre, niveau, étiquette de surface.
 *
 * Unités internes : mètres. Les tailles « papier » (texte, décalages des chaînes) sont données en mm et
 * converties avec `mmEnM` (mètres réels par mm de papier : 0,1 au 1/100 ; à l'écran, selon le zoom).
 * Simplification : chaînes extérieures et intérieures calculées pour les murs horizontaux et verticaux.
 */

import type { Cote, Mur, Point, Projet } from "../modele/schema";
import { centrePolygone, coteExterieur, directionMur, longueurMur, ouverturesDuMur, pointDansPolygone, pointSurMur, surfacePolygone } from "../modele/geometrie";
import { empreinteNiveau, niveauActif } from "../niveaux";
import { surfaceUtile, bilanSurfaces } from "../surfaces";
import { geoEscalier } from "../garde-corps";
import { calculerRampe, flechesDalles } from "../pentes";
import { empreinteMobilier, typeMur } from "../catalogue";
import { regles } from "../regles";
import { largeurTexte } from "../dossier/dessin";
import { mursExterieurs, reperesMenuiseries } from "../menuiseries";
import { formatLongueur, formatNiveau, nombre, reglagesCotes, tailleTexteMm, TOUTES_FAMILLES, type FamilleCote, type Familles, type ReglagesCotes } from "./reglages";
import { pointsCote } from "./manuelles";

export * from "./reglages";

// ============================================================================
// Types
// ============================================================================

export type Trait = "cote" | "fin" | "moyen";
export type PrimCote =
  | { t: "l"; a: Point; b: Point; ep: Trait; st?: "mixte" | "tirets"; f: FamilleCote }
  | { t: "pl"; pts: Point[]; ferme: boolean; plein?: boolean; ep: Trait; f: FamilleCote }
  | { t: "c"; c: Point; r: number; plein?: boolean; ep: Trait; f: FamilleCote }
  | { t: "txt"; p: Point; s: string; h: number; rot: number; ali: "g" | "c" | "d"; gras?: boolean; f: FamilleCote; id: string; cote?: boolean; longueur?: number };
export type TexteCote = Extract<PrimCote, { t: "txt" }>;

export type Boite = { x1: number; y1: number; x2: number; y2: number };

/** Ce qui a été coté (pour les tests et le contrôle) */
export type InfoCote =
  | { famille: "exterieures"; genre: "chaine"; facade: "sud" | "nord" | "ouest" | "est"; rang: "ouvertures" | "decrochements" | "total"; positions: number[]; valeurs: number[] }
  | { famille: "interieures"; genre: "chaine"; axe: "x" | "y"; a: number; positions: number[]; segments: { de: number; a: number; mur: boolean }[] }
  | { famille: "ouvertures"; id: string; repere: string; texte: string }
  | { famille: "niveaux"; z: number; texte: string; ou: string }
  | { famille: "hsp"; pieceId: string; valeur: number; texte: string }
  | { famille: "axes"; nom: string; axe: "x" | "y"; position: number }
  | { famille: "escaliers"; id: string; texte: string }
  | { famille: "pentes"; texte: string; pente: number }
  | { famille: "surfaces"; pieceId?: string; valeur: number; texte: string }
  | { famille: "manuelles"; id: string; mode: string; valeurs: number[]; texte: string[] };

export type OptionsCotation = {
  /** mètres réels par millimètre de papier (0,1 au 1/100) */
  mmEnM: number;
  echelle?: number;
  reglages?: ReglagesCotes;
  familles?: Partial<Familles>;
  /** projet complet (tous niveaux) : repères des menuiseries, escaliers, surface habitable */
  complet?: Projet;
  /** les noms des pièces sont écrits au centre par l'appelant : leur place est réservée (hauteur en mm) */
  nomsPieces?: { h: number; surfaceSous?: boolean } | false;
  /** chaînes extérieures à dessiner (plans techniques : seulement la cote totale) */
  chaines?: ("ouvertures" | "decrochements" | "total")[];
  /** dessiner la ligne de foulée et la flèche des escaliers (false : déjà dessinées par le plan, seul le texte est posé) */
  symbolesEscaliers?: boolean;
  /** préfixe des identifiants des textes (étiquettes déplaçables du dossier) */
  prefixe?: string;
};

export type ResultatCotation = {
  prims: PrimCote[];
  infos: InfoCote[];
  /** textes qui n'ont pas trouvé de place libre (non dessinés) */
  omis: string[];
  /** encombrement des cotes autour du bâtiment (m) : pour cadrer l'écran ou la planche */
  boite: Boite | null;
};

// ============================================================================
// Outils
// ============================================================================

const EPS = 1e-3;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const horizontal = (m: Mur) => Math.abs(m.debut.y - m.fin.y) < EPS && Math.abs(m.debut.x - m.fin.x) > EPS;
const vertical = (m: Mur) => Math.abs(m.debut.x - m.fin.x) < EPS && Math.abs(m.debut.y - m.fin.y) > EPS;
const add = (a: Point, b: Point, k = 1): Point => ({ x: a.x + b.x * k, y: a.y + b.y * k });

/** Boîte d'un texte (ancré sur sa ligne de base), tourné de `rot` degrés (sens trigonométrique) */
export function boiteTexteCote(p: Point, s: string, h: number, rot: number, ali: "g" | "c" | "d", gras = false): Boite {
  const w = largeurTexte(s, h, gras);
  const dx = ali === "c" ? -w / 2 : ali === "d" ? -w : 0;
  const a = (rot * Math.PI) / 180;
  const u = { x: Math.cos(a), y: Math.sin(a) }, v = { x: -Math.sin(a), y: Math.cos(a) };
  const xs: number[] = [], ys: number[] = [];
  for (const t of [dx, dx + w]) for (const k of [-0.22 * h, h]) {
    xs.push(p.x + u.x * t + v.x * k);
    ys.push(p.y + u.y * t + v.y * k);
  }
  return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
}
const seCoupent = (a: Boite, b: Boite, marge = 0) => a.x1 < b.x2 - marge && b.x1 < a.x2 - marge && a.y1 < b.y2 - marge && b.y1 < a.y2 - marge;
const boitePoly = (pts: Point[]): Boite => ({ x1: Math.min(...pts.map((p) => p.x)), y1: Math.min(...pts.map((p) => p.y)), x2: Math.max(...pts.map((p) => p.x)), y2: Math.max(...pts.map((p) => p.y)) });
const elargir = (b: Boite, d: number): Boite => ({ x1: b.x1 - d, y1: b.y1 - d, x2: b.x2 + d, y2: b.y2 + d });

/** Angle lisible (par le bas ou par la droite) pour une direction : dans ]−90° ; 90°] */
function angleLisible(u: Point): number {
  let a = (Math.atan2(u.y, u.x) * 180) / Math.PI;
  if (a > 90.5) a -= 180;
  if (a <= -89.5) a += 180;
  return Math.round(a * 100) / 100;
}

/** Positions uniques (à 5 mm près), triées */
function uniques(v: number[], tol = 0.005): number[] {
  const t = [...v].map(r3).sort((a, b) => a - b);
  return t.filter((x, i) => i === 0 || x - t[i - 1] > tol);
}

/** Grille de points à l'intérieur d'un contour, du plus proche au plus éloigné du centre (au plus 60) */
function pointsDansPiece(contour: Point[], c: Point, pas: number): Point[] {
  const b = boitePoly(contour);
  const res: Point[] = [];
  if (pas <= 0) return res;
  const nx = Math.min(30, Math.floor((b.x2 - b.x1) / pas)), ny = Math.min(30, Math.floor((b.y2 - b.y1) / pas));
  for (let i = 1; i < nx; i++) for (let j = 1; j < ny; j++) {
    const p = { x: b.x1 + i * pas, y: b.y1 + j * pas };
    if (pointDansPolygone(p, contour)) res.push(p);
  }
  return res.sort((p, q) => Math.hypot(p.x - c.x, p.y - c.y) - Math.hypot(q.x - c.x, q.y - c.y)).slice(0, 60);
}

/** Murs porteurs du niveau : façades, et refends épais ou déclarés porteurs au catalogue */
export function mursPorteurs(projet: Projet): Mur[] {
  const ext = mursExterieurs(projet);
  return projet.murs.filter((m) => {
    if (ext.has(m.id)) return true;
    const t = typeMur(m.typeId);
    return t ? t.ifc.porteur && m.epaisseur >= 0.14 : m.epaisseur >= 0.15;
  });
}

/** Axes de structure : alignements des murs porteurs (A, B… d'ouest en est ; 1, 2… du sud au nord) */
export function axesStructure(projet: Projet): { x: { nom: string; v: number }[]; y: { nom: string; v: number }[] } {
  const porteurs = mursPorteurs(projet);
  const regrouper = (vals: number[]) => {
    const t = [...vals].sort((a, b) => a - b);
    const res: number[] = [];
    for (const v of t) if (!res.length || v - res[res.length - 1] > 0.05) res.push(v);
    return res;
  };
  const xs = regrouper(porteurs.filter(vertical).map((m) => m.debut.x));
  const ys = regrouper(porteurs.filter(horizontal).map((m) => m.debut.y));
  const lettre = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(65 + Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));
  return { x: xs.map((v, i) => ({ nom: lettre(i), v: r3(v) })), y: ys.map((v, i) => ({ nom: String(i + 1), v: r3(v) })) };
}

// ============================================================================
// Le moteur
// ============================================================================

type Facade = "sud" | "nord" | "ouest" | "est";
/** Repère d'une façade : direction de la chaîne et normale vers l'extérieur */
const REPERES: Record<Facade, { dir: Point; n: Point }> = {
  sud: { dir: { x: 1, y: 0 }, n: { x: 0, y: -1 } },
  nord: { dir: { x: 1, y: 0 }, n: { x: 0, y: 1 } },
  ouest: { dir: { x: 0, y: 1 }, n: { x: -1, y: 0 } },
  est: { dir: { x: 0, y: 1 }, n: { x: 1, y: 0 } },
};

/** Décalages des chaînes extérieures depuis la façade la plus saillante (mm de papier) */
export const DECALAGES_MM = { premiere: 8, pas: 6, axes: 5, bulle: 3 };

export function coterPlan(projet: Projet, o: OptionsCotation): ResultatCotation {
  const R = o.reglages ?? reglagesCotes(o.complet ?? projet);
  const F: Familles = { ...TOUTES_FAMILLES, ...(o.familles ?? {}) };
  const mm = o.mmEnM;
  const h = tailleTexteMm(R, o.echelle) * mm; // hauteur du texte des cotes (m)
  const complet = o.complet ?? projet;
  const niveau = niveauActif(projet);
  const prims: PrimCote[] = [];
  const infos: InfoCote[] = [];
  const omis: string[] = [];
  const occupe: Boite[] = [];
  const meubles: Boite[] = projet.mobilier.map((m) => boitePoly(empreinteMobilier(m)));
  const pref = o.prefixe ?? "";
  let nId = 0;
  const id = (k: string) => `${pref}${k}-${nId++}`;
  const libre = (b: Boite, avecMeubles = true) => !occupe.some((x) => seCoupent(x, b, 0.05 * mm)) && (!avecMeubles || !meubles.some((x) => seCoupent(x, b, 0.1 * mm)));

  // noms des pièces (écrits par l'appelant) : place réservée
  const hNom = o.nomsPieces ? o.nomsPieces.h * mm : 0;
  if (o.nomsPieces) {
    for (const p of projet.pieces) {
      const c = centrePolygone(p.contour);
      occupe.push(elargir(boiteTexteCote(c, p.nom, hNom, 0, "c", true), 0.4 * mm));
    }
  }

  /** Pose d'un texte : première position libre parmi les candidates ; sinon un peu plus petit ; sinon omis */
  const poser = (
    s: string,
    f: FamilleCote,
    candidats: { p: Point; rot: number; ali?: "g" | "c" | "d" }[],
    opts: { h?: number; gras?: boolean; cote?: boolean; longueur?: number; meubles?: boolean; cle?: string } = {},
  ): TexteCote | null => {
    for (const k of [1, 0.85]) {
      const hh = (opts.h ?? h) * k;
      if (hh < 1.4 * mm && o.echelle) continue; // trop petit pour être imprimé
      for (const c of candidats) {
        const ali = c.ali ?? "c";
        const b = boiteTexteCote(c.p, s, hh, c.rot, ali, opts.gras);
        if (!libre(b, opts.meubles !== false)) continue;
        occupe.push(b);
        const t: TexteCote = { t: "txt", p: c.p, s, h: hh, rot: c.rot, ali, gras: opts.gras, f, id: id(opts.cle ?? f), cote: opts.cote, longueur: opts.longueur };
        prims.push(t);
        return t;
      }
    }
    omis.push(s);
    return null;
  };

  /** Extrémité d'une cote : trait oblique à 45° ou flèche pleine (u = direction de la ligne vers l'extérieur de la cote) */
  const extremite = (p: Point, u: Point, f: FamilleCote) => {
    if (R.style === "fleches") {
      const L = 2.5 * mm, l = 0.45 * mm;
      const b = add(p, u, -L);
      const n = { x: -u.y, y: u.x };
      prims.push({ t: "pl", pts: [p, add(b, n, l), add(b, n, -l)], ferme: true, plein: true, ep: "cote", f });
    } else {
      const k = 1.1 * mm;
      const d = { x: (u.x - u.y) * Math.SQRT1_2, y: (u.y + u.x) * Math.SQRT1_2 }; // 45° par rapport à la ligne
      prims.push({ t: "l", a: add(p, d, -k), b: add(p, d, k), ep: "fin", f });
    }
  };

  /**
   * Chaîne de cotes : positions `s` le long de `dir`, ligne de cote à la distance `w` (le long de `n`) ;
   * `faces` = distance de l'objet coté pour chaque position (ligne d'attache), null = pas de ligne d'attache.
   */
  const chaine = (
    f: FamilleCote,
    dir: Point,
    n: Point,
    positions: number[],
    w: number,
    faces: (number | null)[] | null,
    textes: string[],
    cle: string,
  ) => {
    const P = (s: number, ww: number): Point => ({ x: dir.x * s + n.x * ww, y: dir.y * s + n.y * ww });
    const s0 = positions[0], s1 = positions[positions.length - 1];
    // ligne de cote (dépasse un peu des lignes d'attache avec les traits obliques)
    const dep = R.style === "obliques" ? 1.2 * mm : 0;
    prims.push({ t: "l", a: P(s0 - dep, w), b: P(s1 + dep, w), ep: "cote", f });
    positions.forEach((s, i) => {
      const fa = faces?.[i];
      if (fa !== null && fa !== undefined) {
        const sens = Math.sign(w - fa) || 1;
        prims.push({ t: "l", a: P(s, fa + sens * 1 * mm), b: P(s, w + sens * 1.5 * mm), ep: "cote", f });
      }
      if (R.style === "obliques") extremite(P(s, w), dir, f);
      else {
        if (i > 0) extremite(P(s, w), dir, f);
        if (i < positions.length - 1) extremite(P(s, w), { x: -dir.x, y: -dir.y }, f);
      }
    });
    // textes : au-dessus de la ligne (côté « haut » du texte), lisibles par le bas ou par la droite
    const rot = angleLisible(dir);
    const ar = (rot * Math.PI) / 180;
    const ut = { x: Math.cos(ar), y: Math.sin(ar) }; // direction du texte
    const haut = { x: -Math.sin(ar), y: Math.cos(ar) };
    const sensDir = ut.x * dir.x + ut.y * dir.y >= 0 ? 1 : -1;
    for (let i = 1; i < positions.length; i++) {
      const a = positions[i - 1], b = positions[i];
      const L = b - a;
      if (L < 0.004) continue;
      const s = textes[i - 1];
      const w0 = largeurTexte(s, h);
      const milieu = P((a + b) / 2, w);
      const audessus = (q: Point, k = 0.7) => add(q, haut, k * mm);
      const dessous = (q: Point) => add(q, haut, -(0.7 * mm + h));
      const tient = w0 <= L - 1.2 * mm;
      const apres = add(P(sensDir > 0 ? b : a, w), ut, w0 / 2 + 1.6 * mm);
      const avant = add(P(sensDir > 0 ? a : b, w), ut, -(w0 / 2 + 1.6 * mm));
      const cand = tient
        ? [audessus(milieu), dessous(milieu), audessus(milieu, 0.7 + h / mm + 0.4)]
        : [audessus(apres), audessus(avant), dessous(milieu), dessous(apres), dessous(avant), audessus(milieu, 0.7 + h / mm + 0.4), audessus(apres, 0.7 + h / mm + 0.4)];
      poser(s, f, cand.map((p) => ({ p, rot })), { cote: true, longueur: tient ? L / mm : w0 / mm + 2, meubles: f !== "exterieures" && f !== "axes", cle });
    }
  };

  const texteL = (v: number) => formatLongueur(v, R);

  // --------------------------------------------------------------------------
  // Emprise du niveau (faces extérieures)
  // --------------------------------------------------------------------------
  // emprise du niveau ; ses sommets (arrondis au cm par l'union) sont recalés sur les faces exactes des murs
  const facesX = projet.murs.filter(vertical).flatMap((m) => [m.debut.x - m.epaisseur / 2, m.debut.x + m.epaisseur / 2]);
  const facesY = projet.murs.filter(horizontal).flatMap((m) => [m.debut.y - m.epaisseur / 2, m.debut.y + m.epaisseur / 2]);
  const finsX = projet.murs.filter(horizontal).flatMap((m) => [Math.min(m.debut.x, m.fin.x) - m.epaisseur / 2, Math.max(m.debut.x, m.fin.x) + m.epaisseur / 2]);
  const finsY = projet.murs.filter(vertical).flatMap((m) => [Math.min(m.debut.y, m.fin.y) - m.epaisseur / 2, Math.max(m.debut.y, m.fin.y) + m.epaisseur / 2]);
  const recaler = (v: number, l: number[]) => {
    let best = v, d = 0.012;
    for (const c of l) if (Math.abs(c - v) < d) { d = Math.abs(c - v); best = c; }
    return r3(best);
  };
  const polys = (projet.murs.length ? empreinteNiveau(projet, niveau.id) : []).map((pl) => ({
    ...pl,
    contour: pl.contour.map((q) => ({ x: recaler(q.x, [...facesX, ...finsX]), y: recaler(q.y, [...facesY, ...finsY]) })),
  }));
  const pts = polys.flatMap((p) => p.contour);
  const B = pts.length ? boitePoly(pts) : null;
  let encombre: Boite | null = B ? { ...B } : null;
  const etendre = (b: Boite) => {
    encombre = encombre ? { x1: Math.min(encombre.x1, b.x1), y1: Math.min(encombre.y1, b.y1), x2: Math.max(encombre.x2, b.x2), y2: Math.max(encombre.y2, b.y2) } : b;
  };
  /** distance « extérieure » (le long de n) de la façade la plus saillante */
  const bord = (c: Facade) => (!B ? 0 : c === "sud" ? -B.y1 : c === "nord" ? B.y2 : c === "ouest" ? -B.x1 : B.x2);
  const rangsUtilises: Record<Facade, number> = { sud: 0, nord: 0, ouest: 0, est: 0 };

  // --------------------------------------------------------------------------
  // 1. Cotes extérieures : 3 chaînes par façade
  // --------------------------------------------------------------------------
  if (F.exterieures && B) {
    const voulues = o.chaines ?? ["ouvertures", "decrochements", "total"];
    for (const c of ["sud", "nord", "ouest", "est"] as Facade[]) {
      const { dir, n } = REPERES[c];
      const sPt = (p: Point) => p.x * dir.x + p.y * dir.y;
      const wPt = (p: Point) => p.x * n.x + p.y * n.y;
      // arêtes de l'emprise tournées vers cette façade
      const faces = new Map<number, number>(); // position → distance de la face (la plus saillante)
      const aretes: { s0: number; s1: number; w: number }[] = [];
      for (const poly of polys) {
        const cont = poly.contour;
        let aire = 0;
        for (let i = 0; i < cont.length; i++) aire += cont[i].x * cont[(i + 1) % cont.length].y - cont[(i + 1) % cont.length].x * cont[i].y;
        const sens = Math.sign(aire) || 1;
        for (let i = 0; i < cont.length; i++) {
          const a = cont[i], b = cont[(i + 1) % cont.length];
          const L = Math.hypot(b.x - a.x, b.y - a.y);
          if (L < 0.01) continue;
          // normale extérieure d'un contour orienté dans le sens trigonométrique : (dy, −dx)
          const ne = { x: (sens * (b.y - a.y)) / L, y: (sens * -(b.x - a.x)) / L };
          if (ne.x * n.x + ne.y * n.y < 0.99) continue;
          const s0 = Math.min(sPt(a), sPt(b)), s1 = Math.max(sPt(a), sPt(b));
          aretes.push({ s0, s1, w: wPt(a) });
          for (const s of [s0, s1]) faces.set(r3(s), Math.max(faces.get(r3(s)) ?? -Infinity, wPt(a)));
        }
      }
      if (!aretes.length) continue;
      const decro = uniques([...faces.keys()]);
      const total = [decro[0], decro[decro.length - 1]];
      // ouvertures des murs dont la face extérieure est sur une de ces arêtes
      const ouv: { s: number; w: number }[] = [];
      for (const m of projet.murs) {
        if (!(c === "sud" || c === "nord" ? horizontal(m) : vertical(m))) continue;
        const wFace = wPt(m.debut) + m.epaisseur / 2;
        const sa = Math.min(sPt(m.debut), sPt(m.fin)), sb = Math.max(sPt(m.debut), sPt(m.fin));
        if (!aretes.some((ar) => Math.abs(ar.w - wFace) < 0.02 && ar.s0 < sb - 0.05 && ar.s1 > sa + 0.05)) continue;
        for (const ov of ouverturesDuMur(projet, m.id)) {
          for (const d of [ov.position - ov.largeur / 2, ov.position + ov.largeur / 2]) ouv.push({ s: sPt(pointSurMur(m, d)), w: wFace });
        }
      }
      const pOuv = uniques([...decro, ...ouv.map((x) => x.s)]);
      const faceDe = (s: number) => {
        const f = faces.get(r3(s));
        if (f !== undefined) return f;
        const q = ouv.find((x) => Math.abs(x.s - s) < 0.006);
        return q ? q.w : bord(c);
      };
      const listes: { rang: "ouvertures" | "decrochements" | "total"; pos: number[] }[] = [];
      if (voulues.includes("ouvertures") && pOuv.length > decro.length) listes.push({ rang: "ouvertures", pos: pOuv });
      if (voulues.includes("decrochements") && decro.length > 2) listes.push({ rang: "decrochements", pos: decro });
      if (voulues.includes("total")) listes.push({ rang: "total", pos: total });
      listes.forEach((l, i) => {
        const w = bord(c) + (DECALAGES_MM.premiere + i * DECALAGES_MM.pas) * mm;
        const valeurs = l.pos.slice(1).map((s, k) => r3(s - l.pos[k]));
        chaine("exterieures", dir, n, l.pos, w, l.pos.map(faceDe), valeurs.map(texteL), `ext-${c}-${l.rang}`);
        infos.push({ famille: "exterieures", genre: "chaine", facade: c, rang: l.rang, positions: l.pos, valeurs });
        const q1 = { x: dir.x * l.pos[0] + n.x * (w + 3 * mm), y: dir.y * l.pos[0] + n.y * (w + 3 * mm) };
        etendre(boitePoly([q1, { x: q1.x + dir.x * (total[1] - total[0]), y: q1.y + dir.y * (total[1] - total[0]) }]));
      });
      rangsUtilises[c] = listes.length;
    }
  }

  // --------------------------------------------------------------------------
  // 2. Axes de structure (bulles au nord et à l'ouest, cotes entre axes)
  // --------------------------------------------------------------------------
  if (F.axes && B) {
    const ax = axesStructure(projet);
    const familleAxe = "axes" as const;
    for (const [liste, c, opp] of [[ax.x, "nord", "sud"], [ax.y, "ouest", "est"]] as const) {
      if (liste.length < 2) continue;
      const { dir, n } = REPERES[c];
      const wCote = bord(c) + (DECALAGES_MM.premiere + Math.max(0, rangsUtilises[c] - 1) * DECALAGES_MM.pas + DECALAGES_MM.axes) * mm;
      const wBulle = wCote + (DECALAGES_MM.pas + DECALAGES_MM.bulle - 2) * mm;
      const wOpp = bord(opp) + 2 * mm; // les axes traversent le bâtiment jusqu'en face
      const pos = liste.map((a) => a.v);
      const valeurs = pos.slice(1).map((s, k) => r3(s - pos[k]));
      chaine(familleAxe, dir, n, pos, wCote, null, valeurs.map(texteL), `axes-${c}`);
      for (const a of liste) {
        const P = (ww: number): Point => ({ x: dir.x * a.v + n.x * ww, y: dir.y * a.v + n.y * ww });
        prims.push({ t: "l", a: P(wBulle - DECALAGES_MM.bulle * mm), b: { x: dir.x * a.v - n.x * wOpp, y: dir.y * a.v - n.y * wOpp }, ep: "cote", st: "mixte", f: familleAxe });
        const cb = P(wBulle);
        prims.push({ t: "c", c: cb, r: DECALAGES_MM.bulle * mm, ep: "fin", f: familleAxe });
        const ht = 2.4 * mm;
        const t: TexteCote = { t: "txt", p: { x: cb.x, y: cb.y - ht * 0.38 }, s: a.nom, h: ht, rot: 0, ali: "c", gras: true, f: familleAxe, id: id("axe") };
        prims.push(t);
        occupe.push(boiteTexteCote(t.p, t.s, ht, 0, "c", true));
        infos.push({ famille: "axes", nom: a.nom, axe: c === "nord" ? "x" : "y", position: a.v });
        etendre(elargir(boitePoly([cb]), (DECALAGES_MM.bulle + 1) * mm));
      }
    }
  }

  // --------------------------------------------------------------------------
  // 3. Ouvertures (priorité sur les cotes intérieures) : « FE1 120 × 125, all. 95 » côté intérieur
  // --------------------------------------------------------------------------
  if (F.ouvertures) {
    const reperes = reperesMenuiseries(complet);
    const cm = { unite: "cm", decimales: 0 } as const; // usage : menuiseries cotées en cm (« 120 × 125, all. 95 »)
    for (const m of projet.murs) {
      const u = directionMur(m);
      const g = { x: -u.y, y: u.x };
      const s = coteExterieur(projet, m) === "droite" ? 1 : -1; // côté intérieur (+1 = gauche)
      const rot = angleLisible(u);
      const ar = (rot * Math.PI) / 180;
      const ut = { x: Math.cos(ar), y: Math.sin(ar) }, haut = { x: -Math.sin(ar), y: Math.cos(ar) };
      for (const ov of ouverturesDuMur(projet, m.id)) {
        const rep = reperes.get(ov.id) ?? "";
        const dims = `${formatLongueur(ov.largeur, cm)} × ${formatLongueur(ov.hauteur, cm)}${ov.type === "fenetre" ? `, all. ${formatLongueur(ov.allege, cm)}` : ""}`;
        const ht = h * 0.9;
        const wRep = largeurTexte(rep, ht, true) + 1.2 * mm;
        const wDims = largeurTexte(dims, ht);
        const W = wRep + 0.8 * mm + wDims;
        let pose = false;
        const essais: [number, number][] = [];
        for (const off of [1.2, 3.8, 6.4, 9]) for (const gl of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) essais.push([off, gl]);
        for (const [off, gl] of essais) {
          // la ligne de base du texte : côté intérieur, à `off` mm de la face, glissée de `gl` × sa longueur le long du mur
          const base = add(add(pointSurMur(m, ov.position), g, s * (m.epaisseur / 2 + off * mm)), ut, gl * W * 0.5);
          // le texte « monte » vers l'intérieur si la normale intérieure va dans le sens du haut du texte
          const versHaut = (g.x * s * haut.x + g.y * s * haut.y) > 0;
          const p0 = versHaut ? base : add(base, haut, -ht);
          const debut = add(p0, ut, -W / 2);
          const bt = boiteTexteCote(add(debut, ut, W / 2), rep + " " + dims, ht, rot, "c", true);
          const bx = elargir(bt, 0.3 * mm);
          if (!libre(bx)) continue;
          occupe.push(bx);
          const pr = add(debut, ut, wRep / 2);
          // repère encadré (renvoi au tableau des menuiseries)
          const c1 = add(add(debut, haut, -0.35 * mm), ut, 0), c2 = add(c1, ut, wRep), c3 = add(c2, haut, ht + 0.7 * mm), c4 = add(c1, haut, ht + 0.7 * mm);
          if (rep) prims.push({ t: "pl", pts: [c1, c2, c3, c4], ferme: true, ep: "cote", f: "ouvertures" });
          if (rep) prims.push({ t: "txt", p: pr, s: rep, h: ht, rot, ali: "c", gras: true, f: "ouvertures", id: id("rep") });
          prims.push({ t: "txt", p: add(debut, ut, wRep + 0.8 * mm), s: dims, h: ht, rot, ali: "g", f: "ouvertures", id: id("ouv") });
          infos.push({ famille: "ouvertures", id: ov.id, repere: rep, texte: dims });
          pose = true;
          break;
        }
        if (!pose) omis.push(`${rep} ${dims}`);
      }
    }
  }

  // --------------------------------------------------------------------------
  // 4. Escaliers : ligne de foulée, flèche du sens de montée, marches et h × g
  // --------------------------------------------------------------------------
  if (F.escaliers) {
    for (const e of (projet.escaliers ?? []).filter((x) => x.niveauId === niveau.id)) {
      const g = geoEscalier(complet, e);
      const fl = g.ligneFoulee;
      if (fl.length >= 2 && o.symbolesEscaliers !== false) {
        prims.push({ t: "pl", pts: fl.slice(0, -1).concat([fl[fl.length - 1]]), ferme: false, ep: "fin", f: "escaliers" });
        prims.push({ t: "c", c: fl[0], r: 0.7 * mm, ep: "fin", f: "escaliers" });
        const a = fl[fl.length - 2], b = fl[fl.length - 1];
        const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
        const nn = { x: -u.y, y: u.x };
        const base = add(b, u, -2.6 * mm);
        prims.push({ t: "pl", pts: [b, add(base, nn, 0.8 * mm), add(base, nn, -0.8 * mm)], ferme: true, plein: true, ep: "cote", f: "escaliers" });
      }
      const s = `${g.nbContremarches} marches · ${nombre(g.hauteurMarche * 100, 1)} × ${nombre(g.giron * 100, 1)}`;
      const pts = g.marches.flatMap((x) => x.pts);
      if (!pts.length) continue;
      const bb = boitePoly(pts);
      const c = { x: (bb.x1 + bb.x2) / 2, y: (bb.y1 + bb.y2) / 2 };
      const long = bb.y2 - bb.y1 > bb.x2 - bb.x1;
      const t = poser(
        s,
        "escaliers",
        [
          { p: { x: c.x, y: c.y - h * 0.35 }, rot: long ? 90 : 0 },
          { p: { x: c.x + h * 1.2, y: c.y }, rot: long ? 90 : 0 },
          { p: { x: c.x - h * 1.2, y: c.y }, rot: long ? 90 : 0 },
          { p: { x: c.x, y: bb.y1 - h * 1.3 }, rot: 0 },
          { p: { x: c.x, y: bb.y2 + h * 0.5 }, rot: 0 },
          { p: { x: bb.x2 + h * 1.4, y: c.y }, rot: 90 },
          { p: { x: bb.x1 - h * 0.4, y: c.y }, rot: 90 },
        ],
        { h: h * 0.9, meubles: false, cle: "esc" },
      );
      if (t) infos.push({ famille: "escaliers", id: e.id, texte: s });
    }
  }

  // --------------------------------------------------------------------------
  // 5. Cotes posées à la main (outil Q), associatives : avant les cotes automatiques intérieures
  // --------------------------------------------------------------------------
  if (F.manuelles) for (const c of (projet.cotes ?? []).filter((x) => x.niveauId === niveau.id)) coteManuelle(c);

  // --------------------------------------------------------------------------
  // 6. Cotes intérieures : chaînes à travers le bâtiment (murs + distances entre cloisons)
  // --------------------------------------------------------------------------
  if (F.interieures && projet.murs.length) {
    const deja = new Set<string>();
    const couvert = { x: new Set<string>(), y: new Set<string>() };
    const dansBatiment = (p: Point) => projet.pieces.some((pc) => pointDansPolygone(p, pc.contour)) || polys.some((pl) => pointDansPolygone(p, pl.contour));
    /** Chaîne le long de X (axe "x") à l'ordonnée v, ou le long de Y (axe "y") à l'abscisse v */
    const segmentsA = (axe: "x" | "y", v: number) => {
      const intervalles: [number, number][] = [];
      for (const m of projet.murs) {
        const ok = axe === "x" ? vertical(m) : horizontal(m);
        if (!ok) continue;
        const [lo, hi] = axe === "x" ? [Math.min(m.debut.y, m.fin.y), Math.max(m.debut.y, m.fin.y)] : [Math.min(m.debut.x, m.fin.x), Math.max(m.debut.x, m.fin.x)];
        const e2 = m.epaisseur / 2;
        if (v < lo - e2 + 0.01 || v > hi + e2 - 0.01) continue;
        const c = axe === "x" ? m.debut.x : m.debut.y;
        intervalles.push([c - e2, c + e2]);
      }
      intervalles.sort((a, b) => a[0] - b[0]);
      const fusion: [number, number][] = [];
      for (const it of intervalles) {
        const d = fusion[fusion.length - 1];
        if (d && it[0] <= d[1] + 0.002) d[1] = Math.max(d[1], it[1]);
        else fusion.push([...it]);
      }
      // morceaux continus (on coupe la chaîne quand elle sort du bâtiment)
      const morceaux: { pos: number[]; segs: { de: number; a: number; mur: boolean }[] }[] = [];
      let cour: { pos: number[]; segs: { de: number; a: number; mur: boolean }[] } | null = null;
      fusion.forEach((it, i) => {
        if (!cour) cour = { pos: [], segs: [] };
        cour.pos.push(r3(it[0]), r3(it[1]));
        cour.segs.push({ de: r3(it[0]), a: r3(it[1]), mur: true });
        const suiv = fusion[i + 1];
        if (!suiv) return;
        const mil = (it[1] + suiv[0]) / 2;
        const p = axe === "x" ? { x: mil, y: v } : { x: v, y: mil };
        if (dansBatiment(p)) cour.segs.push({ de: r3(it[1]), a: r3(suiv[0]), mur: false });
        else {
          morceaux.push(cour);
          cour = null;
        }
      });
      if (cour) morceaux.push(cour);
      return morceaux.filter((x) => x.segs.length >= 2);
    };
    const pieces = [...projet.pieces].sort((a, b) => surfacePolygone(b.contour) - surfacePolygone(a.contour));
    for (const axe of ["x", "y"] as const) {
      for (const pc of pieces) {
        if (couvert[axe].has(pc.id)) continue;
        const bb = boitePoly(pc.contour);
        const [lo, hi] = axe === "x" ? [bb.y1, bb.y2] : [bb.x1, bb.x2];
        if (hi - lo < 0.6) continue;
        const centre = centrePolygone(pc.contour);
        const zoneNom = axe === "x" ? [centre.y - hNom * 3.2, centre.y + hNom * 1.6] : [centre.x - 0.3, centre.x + 0.3];
        let choisi: number | null = null;
        for (const f of [0.28, 0.72, 0.4, 0.6, 0.18, 0.82]) {
          const v = r3(lo + (hi - lo) * f);
          if (axe === "x" && v > zoneNom[0] && v < zoneNom[1]) continue;
          const p = axe === "x" ? { x: centre.x, y: v } : { x: v, y: centre.y };
          if (!pointDansPolygone(p, pc.contour)) continue;
          // la chaîne doit traverser cette pièce sans passer sur un meuble au milieu de la pièce
          const bt = boiteTexteCote(p, "0,00", h, axe === "x" ? 0 : 90, "c");
          if (meubles.some((m) => seCoupent(m, bt))) {
            if (choisi === null) choisi = v;
            continue;
          }
          choisi = v;
          break;
        }
        if (choisi === null) continue;
        for (const morceau of segmentsA(axe, choisi)) {
          const cle = `${axe}:${morceau.pos.join(",")}`;
          if (deja.has(cle)) continue;
          deja.add(cle);
          const dir = axe === "x" ? { x: 1, y: 0 } : { x: 0, y: 1 };
          const n = axe === "x" ? { x: 0, y: 1 } : { x: -1, y: 0 };
          const w = axe === "x" ? choisi : -choisi;
          const pos = uniques(morceau.pos, 0.0005);
          const valeurs = pos.slice(1).map((s, k) => r3(s - pos[k]));
          chaine("interieures", dir, n, pos, w, null, valeurs.map(texteL), `int-${axe}`);
          infos.push({ famille: "interieures", genre: "chaine", axe, a: choisi, positions: pos, segments: morceau.segs });
          // pièces couvertes : celles que la chaîne traverse
          for (const q of projet.pieces) {
            const bq = boitePoly(q.contour);
            const dedans = axe === "x" ? choisi > bq.y1 + 0.05 && choisi < bq.y2 - 0.05 : choisi > bq.x1 + 0.05 && choisi < bq.x2 - 0.05;
            if (!dedans) continue;
            const c = centrePolygone(q.contour);
            const ref = axe === "x" ? c.x : c.y;
            if (morceau.segs.some((s) => !s.mur && s.de < ref && s.a > ref)) couvert[axe].add(q.id);
          }
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // 7. Surfaces, hauteurs sous plafond et cotes de niveau dans les pièces
  // --------------------------------------------------------------------------
  const murs = projet.murs;
  for (const pc of projet.pieces) {
    const c = centrePolygone(pc.contour);
    const lignes: { s: string; f: FamilleCote; info: InfoCote }[] = [];
    if (F.surfaces) {
      const su = r3(surfaceUtile(pc, murs));
      const s = `${nombre(su, 2)} m²`;
      lignes.push({ s, f: "surfaces", info: { famille: "surfaces", pieceId: pc.id, valeur: su, texte: s } });
    }
    if (F.hsp) {
      const v = r3(niveau.hauteur);
      const s = `HSP ${formatLongueur(v, { unite: R.unite, decimales: R.unite === "cm" ? 0 : 2 })}`;
      lignes.push({ s, f: "hsp", info: { famille: "hsp", pieceId: pc.id, valeur: v, texte: s } });
    }
    // sous le nom de la pièce d'abord, puis les places libres les plus proches du centre
    let y = c.y - (hNom ? hNom * 0.3 : 0) - h * 1.15;
    const grille = pointsDansPiece(pc.contour, c, h * 1.4);
    for (const l of lignes) {
      const hh = h * 0.95;
      const cand = [{ x: c.x, y }, { x: c.x, y: y - hh * 1.3 }, { x: c.x, y: c.y + (hNom || h) * 1.35 + hh * 0.3 }, ...grille]
        .filter((q) => pointDansPolygone(q, pc.contour))
        .map((q) => ({ p: q, rot: 0 }));
      const t = poser(l.s, l.f, cand, { h: hh, cle: l.f });
      if (t) {
        infos.push(l.info);
        y = t.p.y - hh * 1.3;
      }
    }
  }
  if (F.surfaces && B && projet.pieces.length) {
    const bil = bilanSurfaces(complet);
    const sh = bil.niveaux.find((x) => x.id === niveau.id)?.habitable;
    if (sh !== undefined) {
      const s = `Surface habitable du niveau : ${nombre(sh, 2)} m²`;
      const w = B.y1 - (DECALAGES_MM.premiere + Math.max(0, rangsUtilises.sud - 1) * DECALAGES_MM.pas + 6) * mm - h;
      const t = poser(s, "surfaces", [{ p: { x: B.x1, y: w }, rot: 0, ali: "g" }, { p: { x: B.x1, y: w - h * 1.6 }, rot: 0, ali: "g" }], { h: h * 1.05, gras: true, meubles: false, cle: "sh" });
      if (t) {
        infos.push({ famille: "surfaces", valeur: sh, texte: s });
        etendre(boiteTexteCote(t.p, s, t.h, 0, "g", true));
      }
    }
  }

  /** Repère de niveau en plan : cercle à 4 quarts (2 pleins) et valeur à droite */
  function reperNiveau(pp: Point | Point[], z: number, ou: string, libelle?: string): boolean {
    const r = 1.3 * mm;
    const s = formatNiveau(z) + (libelle ? ` ${libelle}` : "");
    const ht = h * 0.95;
    const cands = [{ dx: 1, dy: 1 }, { dx: -1, dy: 1 }];
    for (const p of Array.isArray(pp) ? pp : [pp]) for (const k of cands) {
      const cp = p;
      const tp = { x: cp.x + k.dx * (r + 0.8 * mm), y: cp.y - ht * 0.35 };
      const bt = boiteTexteCote(tp, s, ht, 0, k.dx > 0 ? "g" : "d");
      const bs = elargir(boitePoly([cp]), r);
      if (!libre(bt) || !libre(bs)) continue;
      occupe.push(bt, bs);
      prims.push({ t: "c", c: cp, r, ep: "fin", f: "niveaux" });
      prims.push({ t: "pl", pts: [cp, { x: cp.x + r, y: cp.y }, { x: cp.x + r * 0.7071, y: cp.y + r * 0.7071 }, { x: cp.x, y: cp.y + r }], ferme: true, plein: true, ep: "cote", f: "niveaux" });
      prims.push({ t: "pl", pts: [cp, { x: cp.x - r, y: cp.y }, { x: cp.x - r * 0.7071, y: cp.y - r * 0.7071 }, { x: cp.x, y: cp.y - r }], ferme: true, plein: true, ep: "cote", f: "niveaux" });
      prims.push({ t: "l", a: { x: cp.x - r, y: cp.y }, b: { x: cp.x + r, y: cp.y }, ep: "cote", f: "niveaux" });
      prims.push({ t: "l", a: { x: cp.x, y: cp.y - r }, b: { x: cp.x, y: cp.y + r }, ep: "cote", f: "niveaux" });
      prims.push({ t: "txt", p: tp, s, h: ht, rot: 0, ali: k.dx > 0 ? "g" : "d", f: "niveaux", id: id("niv") });
      infos.push({ famille: "niveaux", z, texte: s, ou });
      return true;
    }
    omis.push(s);
    return false;
  }

  if (F.niveaux) {
    const z0 = niveau.altitude;
    for (const pc of projet.pieces) {
      const bb = boitePoly(pc.contour);
      const e = 0.12 + 4 * mm;
      const cx = (bb.x1 + bb.x2) / 2, cy = (bb.y1 + bb.y2) / 2;
      const coins = [
        { x: bb.x1 + e, y: bb.y1 + e }, { x: bb.x2 - e - 6 * mm, y: bb.y1 + e }, { x: bb.x1 + e, y: bb.y2 - e }, { x: bb.x2 - e - 6 * mm, y: bb.y2 - e },
        { x: bb.x1 + e, y: cy }, { x: cx - 3 * mm, y: bb.y1 + e }, { x: cx - 3 * mm, y: bb.y2 - e }, { x: bb.x2 - e - 6 * mm, y: cy },
        { x: cx - 3 * mm, y: cy - (hNom || h) * 2.6 }, { x: cx - 3 * mm, y: cy + (hNom || h) * 2.6 },
        ...pointsDansPiece(pc.contour, { x: cx, y: cy }, h * 1.6).reverse(),
      ];
      reperNiveau(coins.filter((q) => pointDansPolygone(q, pc.contour)), z0, pc.nom);
    }
    // seuils des portes extérieures du rez-de-chaussée : sol extérieur plus bas (règle « seuil extérieur »)
    const R_ = regles(complet).pentes;
    const ext = mursExterieurs(projet);
    const rdc = Math.abs(z0) < 0.01;
    for (const m of projet.murs) {
      if (!ext.has(m.id)) continue;
      const cote = coteExterieur(projet, m);
      const s = cote === "droite" ? -1 : 1; // +1 = gauche
      for (const ov of ouverturesDuMur(projet, m.id)) {
        if (ov.type !== "porte") continue;
        const u = directionMur(m);
        const g = { x: -u.y, y: u.x };
        const cands = [0, 0.6, -0.6, 1.2, -1.2].flatMap((gl) => [3, 7].map((k) => add(add(pointSurMur(m, ov.position), u, gl * (ov.largeur / 2 + 4 * mm)), g, s * (m.epaisseur / 2 + k * mm))));
        reperNiveau(cands, rdc ? z0 - R_.seuilExterieur : z0, `seuil ${ov.id}`, rdc ? "seuil" : undefined);
      }
    }
    // rampes : niveaux de départ et d'arrivée
    for (const r of (projet.rampes ?? []).filter((x) => x.niveauId === niveau.id)) {
      reperNiveau(r.debut, z0 + r.zDebut, `rampe ${r.id} départ`);
      reperNiveau(r.fin, z0 + r.zFin, `rampe ${r.id} arrivée`);
    }
  }

  // --------------------------------------------------------------------------
  // 8. Pentes : flèche (sens de l'écoulement ou de la descente) et pente en %
  // --------------------------------------------------------------------------
  if (F.pentes) {
    const fleche = (p: Point, dir: Point, pente: number, longueur: number) => {
      const L = Math.max(6 * mm, Math.min(longueur, 14 * mm));
      const a = add(p, dir, -L / 2), b = add(p, dir, L / 2);
      prims.push({ t: "l", a, b, ep: "fin", f: "pentes" });
      const nn = { x: -dir.y, y: dir.x };
      const base = add(b, dir, -2.2 * mm);
      prims.push({ t: "pl", pts: [b, add(base, nn, 0.7 * mm), add(base, nn, -0.7 * mm)], ferme: true, plein: true, ep: "cote", f: "pentes" });
      const s = `${nombre(pente, pente < 10 ? 1 : 0)} %`;
      const rot = angleLisible(dir);
      const ar = (rot * Math.PI) / 180;
      const haut = { x: -Math.sin(ar), y: Math.cos(ar) };
      const t = poser(s, "pentes", [{ p: add(p, haut, 0.8 * mm), rot }, { p: add(p, haut, -(0.8 * mm + h)), rot }], { h: h * 0.95, meubles: false, cle: "pente" });
      if (t) infos.push({ famille: "pentes", texte: s, pente });
    };
    for (const r of (projet.rampes ?? []).filter((x) => x.niveauId === niveau.id)) {
      const c = calculerRampe(complet, r);
      const L = Math.hypot(r.fin.x - r.debut.x, r.fin.y - r.debut.y) || 1;
      const versBas = r.zFin >= r.zDebut ? { x: (r.debut.x - r.fin.x) / L, y: (r.debut.y - r.fin.y) / L } : { x: (r.fin.x - r.debut.x) / L, y: (r.fin.y - r.debut.y) / L };
      fleche({ x: (r.debut.x + r.fin.x) / 2, y: (r.debut.y + r.fin.y) / 2 }, versBas, c.pente, L * 0.6);
    }
    for (const fd of flechesDalles(projet, niveau.id)) fleche(fd.p, fd.dir, fd.pente, 1);
  }

  function coteManuelle(c: Cote) {
    const mode = c.mode ?? "alignee";
    const pts = pointsCote(projet, c);
    const cle = `cu-${c.id}`;
    if (mode === "niveau") {
      const z = c.valeur ?? niveau.altitude;
      reperNiveau(pts[0], z, `cote ${c.id}`);
      infos.push({ famille: "manuelles", id: c.id, mode, valeurs: [z], texte: [formatNiveau(z)] });
      return;
    }
    if (mode === "surface") {
      const pc = projet.pieces.find((x) => x.id === c.pieceId) ?? projet.pieces.find((x) => pointDansPolygone(pts[0], x.contour));
      const v = pc ? r3(surfaceUtile(pc, projet.murs)) : 0;
      const s = pc ? `${pc.nom} — ${nombre(v, 2)} m²` : "Surface : cliquez dans une pièce";
      const t = poser(s, "manuelles", [{ p: pts[0], rot: 0 }, { p: { x: pts[0].x, y: pts[0].y - h * 1.4 }, rot: 0 }, { p: { x: pts[0].x, y: pts[0].y + h * 1.4 }, rot: 0 }], { gras: true, meubles: false, cle });
      if (t) {
        const b = elargir(boiteTexteCote(t.p, s, t.h, 0, "c", true), 0.8 * mm);
        prims.push({ t: "pl", pts: [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y1 }, { x: b.x2, y: b.y2 }, { x: b.x1, y: b.y2 }], ferme: true, ep: "cote", f: "manuelles" });
      }
      infos.push({ famille: "manuelles", id: c.id, mode, valeurs: [v], texte: [s] });
      return;
    }
    if (mode === "angulaire" && pts.length >= 3) {
      const [o0, a, b] = pts;
      const a1 = Math.atan2(a.y - o0.y, a.x - o0.x), a2 = Math.atan2(b.y - o0.y, b.x - o0.x);
      let d = a2 - a1;
      while (d <= -Math.PI) d += 2 * Math.PI;
      while (d > Math.PI) d -= 2 * Math.PI;
      const r = Math.abs(c.decalage) > 0.05 ? Math.abs(c.decalage) : Math.max(0.3, Math.min(Math.hypot(a.x - o0.x, a.y - o0.y), Math.hypot(b.x - o0.x, b.y - o0.y)) * 0.6);
      const arc: Point[] = [];
      const k = Math.max(8, Math.ceil(Math.abs(d) / 0.1));
      for (let i = 0; i <= k; i++) arc.push({ x: o0.x + r * Math.cos(a1 + (d * i) / k), y: o0.y + r * Math.sin(a1 + (d * i) / k) });
      prims.push({ t: "l", a: o0, b: add(o0, { x: Math.cos(a1), y: Math.sin(a1) }, r + 1.5 * mm), ep: "cote", f: "manuelles" });
      prims.push({ t: "l", a: o0, b: add(o0, { x: Math.cos(a2), y: Math.sin(a2) }, r + 1.5 * mm), ep: "cote", f: "manuelles" });
      prims.push({ t: "pl", pts: arc, ferme: false, ep: "cote", f: "manuelles" });
      const deg = Math.abs((d * 180) / Math.PI);
      extremite(arc[0], { x: Math.sin(a1) * Math.sign(d), y: -Math.cos(a1) * Math.sign(d) }, "manuelles");
      extremite(arc[arc.length - 1], { x: -Math.sin(a2) * Math.sign(d), y: Math.cos(a2) * Math.sign(d) }, "manuelles");
      const am = a1 + d / 2;
      const pm = { x: o0.x + (r + 1.2 * mm) * Math.cos(am), y: o0.y + (r + 1.2 * mm) * Math.sin(am) };
      const s = `${nombre(deg, 1)}°`;
      poser(s, "manuelles", [{ p: pm, rot: 0 }, { p: { x: pm.x, y: pm.y + h }, rot: 0 }, { p: { x: pm.x, y: pm.y - h }, rot: 0 }], { meubles: false, cle });
      infos.push({ famille: "manuelles", id: c.id, mode, valeurs: [r3(deg)], texte: [s] });
      return;
    }
    if ((mode === "rayon" || mode === "diametre") && pts.length >= 2) {
      const [ce, q] = pts;
      const r = Math.hypot(q.x - ce.x, q.y - ce.y);
      if (r < 0.01) return;
      const u = { x: (q.x - ce.x) / r, y: (q.y - ce.y) / r };
      const a = mode === "diametre" ? add(ce, u, -r) : ce;
      prims.push({ t: "l", a, b: q, ep: "cote", f: "manuelles" });
      const sauve = R.style;
      R.style = "fleches";
      extremite(q, u, "manuelles");
      if (mode === "diametre") extremite(a, { x: -u.x, y: -u.y }, "manuelles");
      R.style = sauve;
      const v = mode === "diametre" ? 2 * r : r;
      const s = `${mode === "diametre" ? "Ø" : "R"} ${texteL(v)}`;
      const rot = angleLisible(u);
      const ar = (rot * Math.PI) / 180;
      const haut = { x: -Math.sin(ar), y: Math.cos(ar) };
      const m = add(mode === "diametre" ? ce : add(ce, u, r / 2), haut, 0.7 * mm);
      poser(s, "manuelles", [{ p: m, rot }, { p: add(m, haut, -(1.4 * mm + h)), rot }, { p: add(q, u, largeurTexte(s, h) / 2 + 2 * mm), rot }], { cote: true, longueur: (mode === "diametre" ? 2 * r : r) / mm, meubles: false, cle });
      infos.push({ famille: "manuelles", id: c.id, mode, valeurs: [r3(v)], texte: [s] });
      return;
    }
    // linéaires : alignée, horizontale, verticale, en chaîne, cumulée
    if (pts.length < 2) return;
    let dir: Point;
    if (mode === "horizontale") dir = { x: Math.sign(pts[pts.length - 1].x - pts[0].x) || 1, y: 0 };
    else if (mode === "verticale") dir = { x: 0, y: Math.sign(pts[pts.length - 1].y - pts[0].y) || 1 };
    else {
      const a = pts[0], b = pts[pts.length - 1];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 0.005) return;
      dir = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    }
    const n = { x: -dir.y, y: dir.x }; // la ligne est décalée vers la gauche de debut → fin
    const s = pts.map((p) => p.x * dir.x + p.y * dir.y);
    const wObj = pts.map((p) => p.x * n.x + p.y * n.y);
    const w = (c.decalage >= 0 ? Math.max(...wObj) : Math.min(...wObj)) + c.decalage;
    const ordre = s.map((v, i) => ({ v, w: wObj[i] })).sort((a, b) => a.v - b.v);
    const pos = ordre.map((x) => x.v);
    if (mode === "cumulee") {
      // une ligne d'attache par point, une seule ligne de cote, valeurs cumulées depuis l'origine (petit cercle)
      const P = (sv: number, ww: number): Point => ({ x: dir.x * sv + n.x * ww, y: dir.y * sv + n.y * ww });
      prims.push({ t: "l", a: P(pos[0], w), b: P(pos[pos.length - 1], w), ep: "cote", f: "manuelles" });
      prims.push({ t: "c", c: P(pos[0], w), r: 0.8 * mm, ep: "fin", f: "manuelles" });
      const vals: number[] = [];
      ordre.forEach((x, i) => {
        const sens = Math.sign(w - x.w) || 1;
        prims.push({ t: "l", a: P(x.v, x.w + sens * 1 * mm), b: P(x.v, w + sens * 1.5 * mm), ep: "cote", f: "manuelles" });
        if (i === 0) return;
        extremite(P(x.v, w), dir, "manuelles");
        const v = r3(x.v - pos[0]);
        vals.push(v);
        const t = texteL(v);
        // texte le long de la ligne d'attache, lisible par la droite
        const rot = angleLisible(n);
        poser(t, "manuelles", [{ p: add(P(x.v, w + sens * 1.8 * mm), dir, -0.6 * mm), rot, ali: sens * (Math.cos((rot * Math.PI) / 180) * n.x + Math.sin((rot * Math.PI) / 180) * n.y) > 0 ? "g" : "d" }], { meubles: false, cle });
      });
      infos.push({ famille: "manuelles", id: c.id, mode, valeurs: vals, texte: vals.map(texteL) });
      return;
    }
    const valeurs = pos.slice(1).map((v, k) => r3(v - pos[k]));
    chaine("manuelles", dir, n, pos, w, ordre.map((x) => x.w), valeurs.map(texteL), cle);
    infos.push({ famille: "manuelles", id: c.id, mode, valeurs, texte: valeurs.map(texteL) });
  }

  // encombrement final : tout ce qui a été dessiné
  for (const p of prims) {
    if (p.t === "l") etendre(boitePoly([p.a, p.b]));
    else if (p.t === "pl") etendre(boitePoly(p.pts));
    else if (p.t === "c") etendre(elargir(boitePoly([p.c]), p.r));
    else etendre(boiteTexteCote(p.p, p.s, p.h, p.rot, p.ali, p.gras));
  }
  return { prims, infos, omis, boite: encombre };
}

/** Boîtes des textes posés (pour vérifier l'absence de chevauchement) */
export function boitesTextes(r: ResultatCotation): { s: string; b: Boite; f: FamilleCote }[] {
  return r.prims.filter((p): p is TexteCote => p.t === "txt").map((p) => ({ s: p.s, b: boiteTexteCote(p.p, p.s, p.h, p.rot, p.ali, p.gras), f: p.f }));
}
export { seCoupent as boitesSeCoupent };
