/**
 * mesures.ts — RÈGLES, GRADUATIONS ET COTATIONS AUTOMATIQUES (sans dépendance au navigateur)
 * ==========================================================================================
 *
 *   - graduations des règles : pas choisi selon le zoom (1 cm … 100 m), chiffres toujours lisibles ;
 *   - cotes d'ensemble : longueur et largeur totales du bâtiment (faces extérieures des murs) ;
 *   - chaînes de cotes extérieures : longueur de chaque mur et position des portes et fenêtres ;
 *   - cotes intérieures des pièces : longueur × largeur entre les faces des murs, et surface utile ;
 *   - dessin SVG de tout cela (le même code sert à l'écran et dans les exports).
 *
 * Unités : mètres. Repère du plan : X vers l'est, Y vers le nord ; en SVG on dessine (x, −y).
 * Simplification : les chaînes de cotes ne concernent que les murs horizontaux et verticaux.
 */

import type { Mur, Point, Projet, Repere } from "../modele/schema";
import { parcellePlan } from "../parcelle/geometrie";
import { directionMur, formatM, longueurMur, ouverturesDuMur, pointDansPolygone, pointSurMur, surfacePolygone, centrePolygone } from "../modele/geometrie";

// ============================================================================
// 1. Règles graduées
// ============================================================================

/** Pas possibles des graduations (mètres) */
export const PAS_POSSIBLES = [0.01, 0.05, 0.1, 0.5, 1, 5, 10, 50, 100];

export type Pas = {
  /** pas des chiffres (graduations longues) */
  etiquettes: number;
  /** pas des graduations moyennes */
  moyen: number;
  /** pas des graduations courtes */
  mineur: number;
};

/**
 * Choisit les pas des graduations pour un zoom donné (pixels par mètre) :
 * un chiffre au moins tous les 56 px (lisible), un petit trait au moins tous les 7 px.
 */
export function pasDesGraduations(zoom: number): Pas {
  const premier = (px: number) => PAS_POSSIBLES.find((p) => p * zoom >= px) ?? PAS_POSSIBLES[PAS_POSSIBLES.length - 1];
  const etiquettes = premier(56);
  const mineur = Math.min(premier(7), etiquettes);
  const moyen = Math.min(Math.max(premier(22), mineur), etiquettes);
  return { etiquettes, moyen, mineur };
}

export type Graduation = { valeur: number; niveau: "majeur" | "moyen" | "mineur"; etiquette?: string };

const multiple = (v: number, pas: number) => Math.abs(v / pas - Math.round(v / pas)) < 1e-6;

/** Texte d'une graduation : « 3 », « 3,5 », « 3,10 »… (en mètres) ; « 0 » à l'origine */
export function etiquetteGraduation(v: number, pas: number): string {
  const dec = pas >= 1 ? 0 : pas >= 0.1 ? 1 : 2;
  const t = (Math.abs(v) < 1e-9 ? 0 : v).toFixed(dec).replace(".", ",");
  return t === "-0" ? "0" : t;
}

/**
 * Graduations entre `debut` et `fin` (mètres, déjà exprimés par rapport à l'origine).
 * Au plus 2 000 graduations (au-delà, le pas est trop fin pour l'écran).
 */
export function graduations(debut: number, fin: number, zoom: number): Graduation[] {
  const pas = pasDesGraduations(zoom);
  const res: Graduation[] = [];
  const k0 = Math.ceil(Math.min(debut, fin) / pas.mineur - 1e-9);
  const k1 = Math.floor(Math.max(debut, fin) / pas.mineur + 1e-9);
  if (k1 - k0 > 2000) return res;
  for (let k = k0; k <= k1; k++) {
    const v = Math.round(k * pas.mineur * 1e6) / 1e6;
    if (multiple(v, pas.etiquettes)) res.push({ valeur: v, niveau: "majeur", etiquette: etiquetteGraduation(v, pas.etiquettes) });
    else if (multiple(v, pas.moyen)) res.push({ valeur: v, niveau: "moyen" });
    else res.push({ valeur: v, niveau: "mineur" });
  }
  return res;
}

/** Longueur de l'échelle graphique : une valeur « ronde » qui fait environ 70 à 160 px */
export function longueurEchelle(zoom: number): number {
  const choix = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];
  return choix.find((l) => l * zoom >= 70) ?? 100;
}

/** Repère du projet, avec ses valeurs par défaut */
export function repereDe(projet: Pick<Projet, "repere"> & { terrain?: Projet["terrain"]; regles?: Projet["regles"] }): Repere {
  // V1.8 : sur une vraie parcelle, le nord vient de la parcelle (nord saisi − rotation de la parcelle sur le plan)
  const nord = projet.terrain?.bornes && projet.terrain.bornes.length >= 3 ? parcellePlan({ terrain: projet.terrain, regles: projet.regles }).nordPlan : (projet.repere?.nord ?? 0);
  return { origine: projet.repere?.origine ?? { x: 0, y: 0 }, nord, guides: projet.repere?.guides ?? [] };
}

/** Coordonnées affichées (par rapport à l'origine choisie) */
export function coordonneesAffichees(p: Point, repere: Pick<Repere, "origine">): Point {
  return { x: Math.round((p.x - repere.origine.x) * 1e6) / 1e6, y: Math.round((p.y - repere.origine.y) * 1e6) / 1e6 };
}

// ============================================================================
// 2. Cotations automatiques
// ============================================================================

/**
 * Une cote : `p1`, `p2` = points mesurés sur le bâtiment ; `q1`, `q2` = extrémités de la ligne de cote
 * (décalée à l'extérieur) ; `valeur` = distance mesurée (m).
 */
export type CoteAuto = { p1: Point; p2: Point; q1: Point; q2: Point; valeur: number; genre: "ensemble" | "murs" | "ouvertures" };

export type CotePiece = { pieceId: string; nom: string; centre: Point; longueur: number; largeur: number; surface: number; rectangle: boolean };

const EPS = 0.02;
const horizontal = (m: Mur) => Math.abs(m.debut.y - m.fin.y) < 1e-3 && Math.abs(m.debut.x - m.fin.x) > 1e-3;
const vertical = (m: Mur) => Math.abs(m.debut.x - m.fin.x) < 1e-3 && Math.abs(m.debut.y - m.fin.y) > 1e-3;

/** Rectangle englobant des murs, faces extérieures comprises (null : aucun mur) */
export function emprise(projet: Projet): { min: Point; max: Point } | null {
  if (!projet.murs.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const m of projet.murs) {
    const u = directionMur(m);
    const e = m.epaisseur / 2;
    // les 4 coins du rectangle du mur (l'axe prolongé de e/2 aux deux bouts, comme un angle de murs)
    for (const p of [m.debut, m.fin]) {
      for (const s of [-1, 1]) {
        for (const t of [-1, 1]) {
          const x = p.x + s * u.x * e + t * -u.y * e;
          const y = p.y + s * u.y * e + t * u.x * e;
          minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
      }
    }
  }
  // (simplification : un bout de mur libre est lui aussi prolongé de e/2)
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  return { min: { x: r(minX), y: r(minY) }, max: { x: r(maxX), y: r(maxY) } };
}

type Cote4 = "sud" | "nord" | "ouest" | "est";
const NORMALE: Record<Cote4, Point> = { sud: { x: 0, y: -1 }, nord: { x: 0, y: 1 }, ouest: { x: -1, y: 0 }, est: { x: 1, y: 0 } };

/** Le mur est-il une façade du côté `c` ? (dehors de ce côté, une pièce de l'autre côté) */
function estFacade(projet: Projet, m: Mur, c: Cote4, boite: { min: Point; max: Point }): boolean {
  const ok = c === "sud" || c === "nord" ? horizontal(m) : vertical(m);
  if (!ok) return false;
  const n = NORMALE[c];
  const e = m.epaisseur / 2;
  if (!projet.pieces.length) {
    // pas de pièce dessinée : on prend les murs qui touchent le rectangle englobant
    const face = c === "sud" ? m.debut.y - e : c === "nord" ? m.debut.y + e : c === "ouest" ? m.debut.x - e : m.debut.x + e;
    const bord = c === "sud" ? boite.min.y : c === "nord" ? boite.max.y : c === "ouest" ? boite.min.x : boite.max.x;
    return Math.abs(face - bord) < 0.05;
  }
  // on teste plusieurs points le long du mur (une façade peut longer plusieurs pièces)
  const L = longueurMur(m);
  let dehors = 0, dedans = 0;
  for (const f of [0.25, 0.5, 0.75]) {
    const p = pointSurMur(m, L * f);
    const ext = { x: p.x + n.x * (e + 0.15), y: p.y + n.y * (e + 0.15) };
    const int = { x: p.x - n.x * (e + 0.15), y: p.y - n.y * (e + 0.15) };
    if (!projet.pieces.some((pc) => pointDansPolygone(ext, pc.contour))) dehors++;
    if (projet.pieces.some((pc) => pointDansPolygone(int, pc.contour))) dedans++;
  }
  return dehors >= 2 && dedans >= 1;
}

/** Arrondit au millimètre et supprime les doublons (à 1 cm près) d'une liste de positions */
function positionsUniques(v: number[]): number[] {
  const tri = [...v].map((x) => Math.round(x * 1000) / 1000).sort((a, b) => a - b);
  return tri.filter((x, i) => i === 0 || x - tri[i - 1] > 0.01);
}

export type OptionsCotes = { ensemble?: boolean; detail?: boolean };

/** Décalages des lignes de cote par rapport à la face extérieure (m) */
export const DECALAGES = { ouvertures: 0.6, murs: 1.1, ensemble: 1.6 };

/**
 * Cotes d'ensemble (2 cotes : longueur au sud, largeur à l'ouest) et chaînes de cotes extérieures
 * (sur les 4 côtés : une chaîne des murs et une chaîne des ouvertures).
 */
export function cotesAutomatiques(projet: Projet, o: OptionsCotes = { ensemble: true, detail: true }): CoteAuto[] {
  const boite = emprise(projet);
  if (!boite) return [];
  const res: CoteAuto[] = [];
  const { min, max } = boite;

  /** Cote le long d'un côté : positions `a` → `b` (x pour sud/nord, y pour ouest/est) */
  const cote = (c: Cote4, a: number, b: number, decalage: number, genre: CoteAuto["genre"]): CoteAuto => {
    if (c === "sud" || c === "nord") {
      const yFace = c === "sud" ? min.y : max.y;
      const yLigne = c === "sud" ? min.y - decalage : max.y + decalage;
      return { p1: { x: a, y: yFace }, p2: { x: b, y: yFace }, q1: { x: a, y: yLigne }, q2: { x: b, y: yLigne }, valeur: Math.round((b - a) * 1000) / 1000, genre };
    }
    const xFace = c === "ouest" ? min.x : max.x;
    const xLigne = c === "ouest" ? min.x - decalage : max.x + decalage;
    return { p1: { x: xFace, y: a }, p2: { x: xFace, y: b }, q1: { x: xLigne, y: a }, q2: { x: xLigne, y: b }, valeur: Math.round((b - a) * 1000) / 1000, genre };
  };

  if (o.ensemble) {
    res.push(cote("sud", min.x, max.x, DECALAGES.ensemble, "ensemble"));
    res.push(cote("ouest", min.y, max.y, DECALAGES.ensemble, "ensemble"));
  }
  if (!o.detail) return res;

  for (const c of ["sud", "nord", "ouest", "est"] as Cote4[]) {
    const lelong = c === "sud" || c === "nord";
    const bornes: [number, number] = lelong ? [min.x, max.x] : [min.y, max.y];
    const facades = projet.murs.filter((m) => estFacade(projet, m, c, boite));
    if (!facades.length) continue;
    const coord = (p: Point) => (lelong ? p.x : p.y);
    // extrémités des murs : un bout proche du rectangle englobant (angle) est prolongé jusqu'à la face extérieure
    const cale = (v: number, e: number) => (Math.abs(v - bornes[0]) <= e + EPS ? bornes[0] : Math.abs(v - bornes[1]) <= e + EPS ? bornes[1] : v);
    const ptsMurs: number[] = [];
    const ptsOuv: number[] = [];
    for (const m of facades) {
      const e = m.epaisseur / 2;
      const a = cale(coord(m.debut), e);
      const b = cale(coord(m.fin), e);
      ptsMurs.push(a, b);
      ptsOuv.push(a, b);
      for (const ouv of ouverturesDuMur(projet, m.id)) {
        ptsOuv.push(coord(pointSurMur(m, ouv.position - ouv.largeur / 2)), coord(pointSurMur(m, ouv.position + ouv.largeur / 2)));
      }
    }
    const murs = positionsUniques(ptsMurs);
    const ouv = positionsUniques(ptsOuv);
    for (let i = 1; i < murs.length; i++) res.push(cote(c, murs[i - 1], murs[i], DECALAGES.murs, "murs"));
    if (ouv.length > murs.length) for (let i = 1; i < ouv.length; i++) res.push(cote(c, ouv[i - 1], ouv[i], DECALAGES.ouvertures, "ouvertures"));
  }
  return res;
}

/**
 * Cotes intérieures d'une pièce : longueur (est-ouest) × largeur (nord-sud) entre les FACES des murs.
 * Le contour d'une pièce suit l'axe des murs : on retire la demi-épaisseur du mur qui longe chaque bord.
 * Pièce non rectangulaire : dimensions de son rectangle englobant, surface du polygone (à l'axe).
 */
export function cotesPieces(projet: Projet): CotePiece[] {
  return projet.pieces.map((p) => {
    const xs = p.contour.map((q) => q.x);
    const ys = p.contour.map((q) => q.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const rectangle = p.contour.length === 4 && p.contour.every((q) => (Math.abs(q.x - x0) < 1e-3 || Math.abs(q.x - x1) < 1e-3) && (Math.abs(q.y - y0) < 1e-3 || Math.abs(q.y - y1) < 1e-3));
    /** demi-épaisseur du mur qui longe ce bord (0 si le bord est ouvert sur une autre pièce) */
    const demi = (axe: "x" | "y", v: number, de: number, a: number) => {
      let e = 0;
      for (const m of projet.murs) {
        const ok = axe === "y" ? horizontal(m) && Math.abs(m.debut.y - v) < EPS : vertical(m) && Math.abs(m.debut.x - v) < EPS;
        if (!ok) continue;
        const [m0, m1] = axe === "y" ? [Math.min(m.debut.x, m.fin.x), Math.max(m.debut.x, m.fin.x)] : [Math.min(m.debut.y, m.fin.y), Math.max(m.debut.y, m.fin.y)];
        const recouvrement = Math.min(m1, a) - Math.max(m0, de);
        if (recouvrement > (a - de) * 0.5) e = Math.max(e, m.epaisseur / 2);
      }
      return e;
    };
    const longueur = x1 - x0 - demi("x", x0, y0, y1) - demi("x", x1, y0, y1);
    const largeur = y1 - y0 - demi("y", y0, x0, x1) - demi("y", y1, x0, x1);
    const r = (v: number) => Math.round(v * 1000) / 1000;
    return {
      pieceId: p.id,
      nom: p.nom,
      centre: centrePolygone(p.contour),
      longueur: r(longueur),
      largeur: r(largeur),
      surface: r(rectangle ? longueur * largeur : surfacePolygone(p.contour)),
      rectangle,
    };
  });
}

// ============================================================================
// 3. Dessin SVG
// ============================================================================

export type OptionsMesures = { ensemble: boolean; detail: boolean; pieces: boolean };
export type CouleursMesures = { cote: string; coteEnsemble: string; fond: string; texte: string; police: string };

const n = (v: number) => Number(v.toFixed(4));
const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Dessine une cote (lignes d'attache, ligne de cote, petits traits obliques, valeur) */
function svgCote(c: CoteAuto, t: number, coul: CouleursMesures): string {
  if (c.valeur < 0.005) return "";
  const couleur = c.genre === "ensemble" ? coul.coteEnsemble : coul.cote;
  const trait = t * 0.06;
  const vert = Math.abs(c.q1.x - c.q2.x) < 1e-6;
  const dx = vert ? 0 : 1, dy = vert ? 1 : 0;
  // attaches : de 10 cm après le bâtiment jusqu'à 10 cm au-delà de la ligne de cote
  const att = (p: Point, q: Point) => {
    const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const ux = (q.x - p.x) / l, uy = (q.y - p.y) / l;
    return `<line x1="${n(p.x + ux * 0.08)}" y1="${n(-(p.y + uy * 0.08))}" x2="${n(q.x + ux * 0.1)}" y2="${n(-(q.y + uy * 0.1))}"/>`;
  };
  const o = t * 0.32; // petits traits obliques (45°)
  const oblique = (q: Point) => `<line x1="${n(q.x - (dx + dy) * o * 0.5)}" y1="${n(-(q.y - (dy - dx) * o * 0.5))}" x2="${n(q.x + (dx + dy) * o * 0.5)}" y2="${n(-(q.y + (dy - dx) * o * 0.5))}" stroke-width="${n(trait * 2)}"/>`;
  const m = { x: (c.q1.x + c.q2.x) / 2, y: (c.q1.y + c.q2.y) / 2 };
  const texte = formatM(c.valeur);
  const taille = t * (c.genre === "ensemble" ? 0.95 : 0.8);
  // le texte se place au-dessus de la ligne (à gauche pour une cote verticale, lisible de bas en haut)
  const tx = vert ? m.x - taille * 0.35 : m.x;
  const ty = vert ? m.y : m.y + taille * 0.3;
  const rot = vert ? ` transform="rotate(-90 ${n(tx)} ${n(-ty)})"` : "";
  const place = Math.abs(c.valeur) >= texte.length * taille * 0.55 + 0.05;
  return `<g stroke="${couleur}" stroke-width="${n(trait)}" data-cote-auto="${c.genre}">${att(c.p1, c.q1)}${att(c.p2, c.q2)}<line x1="${n(c.q1.x)}" y1="${n(-c.q1.y)}" x2="${n(c.q2.x)}" y2="${n(-c.q2.y)}"/>${oblique(c.q1)}${oblique(c.q2)}${
    place ? `<text x="${n(tx)}" y="${n(-ty)}"${rot} font-size="${n(taille)}" text-anchor="middle" font-family="${echapper(coul.police)}" fill="${couleur}" stroke="${coul.fond}" stroke-width="${n(taille * 0.25)}" paint-order="stroke" font-weight="${c.genre === "ensemble" ? 700 : 500}">${texte}</text>` : ""
  }</g>`;
}

/** Les mesures (cotes d'ensemble, chaînes, cotes des pièces) en SVG ; `t` = hauteur des textes (m) */
export function dessinerMesures(projet: Projet, o: OptionsMesures, t: number, coul: CouleursMesures): string {
  const parties: string[] = [];
  for (const c of cotesAutomatiques(projet, { ensemble: o.ensemble, detail: o.detail })) parties.push(svgCote(c, t, coul));
  if (o.pieces) {
    for (const c of cotesPieces(projet)) {
      // sous le nom et la surface déjà écrits au centre de la pièce ; le texte se réduit
      // (ou passe sur deux lignes) pour tenir dans la largeur de la pièce, sinon il est omis
      const dims = `${c.rectangle ? "" : "≈ "}${formatM(c.longueur)} × ${formatM(c.largeur)} m`;
      const utile = `${formatM(c.surface, 1)} m² utiles`;
      const largeurTexte = (s: string, taille: number) => s.length * taille * 0.56;
      const dispo = c.longueur * 0.92;
      let lignes = [`${dims} · ${utile}`];
      let taille = t * 0.72;
      if (largeurTexte(lignes[0], taille) > dispo) {
        lignes = [dims, utile];
        const plusLong = Math.max(largeurTexte(dims, 1), largeurTexte(utile, 1));
        taille = Math.min(taille, dispo / plusLong);
      }
      // place verticale : le texte ne doit pas sortir de la pièce
      const hauteurDispo = c.largeur / 2 - t * 2.35 + t * 0.6;
      if (lignes.length === 2 && hauteurDispo < taille * 2.2) lignes = [dims];
      if (taille < t * 0.42 || hauteurDispo < taille) continue;
      const y = -c.centre.y + t * 2.35;
      const tspans = lignes.map((l, i) => `<tspan x="${n(c.centre.x)}" dy="${i === 0 ? 0 : n(taille * 1.15)}">${l}</tspan>`).join("");
      parties.push(
        `<text x="${n(c.centre.x)}" y="${n(y)}" font-size="${n(taille)}" text-anchor="middle" font-family="${echapper(coul.police)}" fill="${coul.cote}" stroke="${coul.fond}" stroke-width="${n(t * 0.18)}" paint-order="stroke" data-cote-piece="${echapper(c.pieceId)}">${tspans}</text>`,
      );
    }
  }
  return parties.join("\n");
}
