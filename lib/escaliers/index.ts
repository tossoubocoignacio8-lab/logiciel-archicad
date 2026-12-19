/**
 * escaliers/index.ts — CALCUL ET GÉOMÉTRIE DES ESCALIERS
 * =====================================================
 *
 * 1. Calcul selon la hauteur à monter (du sol fini du niveau au sol fini du niveau supérieur) :
 *    hauteur de marche h entre 16 et 18 cm, giron g entre 25 et 30 cm, formule de Blondel 2h + g entre
 *    60 et 64 cm, échappée ≥ 2,00 m, largeur ≥ 0,90 m (maison). Valeurs modifiables (lib/regles).
 * 2. Géométrie des marches dans un repère local (u = sens de la montée de la 1re volée, v = à gauche),
 *    avec une « tortue » qui enchaîne volées droites, paliers et marches dansantes (balancées).
 * 3. Trémie : réunion des marches dont l'échappée sous la dalle du dessus serait < 2,00 m.
 *
 * Toutes les dimensions sont en mètres. Un escalier « à droite » est le symétrique d'un escalier « à gauche ».
 */

import type { Escalier, Point, Projet } from "../modele/schema";
import { typeEscalier, type FormeEscalier, type TypeEscalier } from "../catalogue/v2";
import { regles, type Regles } from "../regles";
import { infosNiveau, niveauAuDessus } from "../niveaux";
import { union, type Poly } from "../geo/polygones";

export type Point3 = { x: number; y: number; z: number };
export type Marche = { pts: Point[]; z: number; h: number; numero: number; palier: boolean; dansante: boolean };
export type BordEscalier = { pts: Point3[]; cote: "gauche" | "droite" };

export type CalculEscalier = {
  hauteur: number; // hauteur à monter (m)
  plafond: number; // hauteur libre sous la dalle du dessus, au départ (m)
  nbContremarches: number;
  nbMarches: number; // girons (hors arrivée)
  hauteurMarche: number;
  giron: number;
  blondel: number;
  largeur: number;
  avertissements: string[];
};

export type GeoEscalier = CalculEscalier & {
  type: TypeEscalier;
  forme: FormeEscalier;
  marches: Marche[];
  contour: Poly[]; // emprise au sol
  tremie: Poly[]; // ouverture dans la dalle du dessus (repère du plan)
  arrivee: [Point, Point]; // bord d'arrivée (nez de la dernière marche sur le niveau supérieur)
  depart: [Point, Point];
  ligneFoulee: Point[]; // ligne de foulée (flèche du plan)
  bords: BordEscalier[]; // côtés de l'escalier (garde-corps ou main courante)
  echappee: number; // échappée minimale obtenue (m)
  longueurFoulee: number;
  noyau?: { c: Point; r: number }; // fût central (hélicoïdal)
  niveauHautId: string | null;
};

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Nombre de contremarches, hauteur de marche et giron pour une hauteur donnée */
export function calculerMarches(hauteur: number, R: Regles["escaliers"], impose?: { hauteurMarche?: number; giron?: number }): Pick<CalculEscalier, "nbContremarches" | "nbMarches" | "hauteurMarche" | "giron" | "blondel" | "avertissements"> {
  const av: string[] = [];
  let n: number;
  if (impose?.hauteurMarche) n = Math.max(1, Math.round(hauteur / impose.hauteurMarche));
  else {
    // le nombre de contremarches qui donne une hauteur dans la plage, au plus près de la cible
    const candidats = [];
    for (let k = Math.max(1, Math.floor(hauteur / R.hauteurMarcheMax) - 1); k <= Math.ceil(hauteur / R.hauteurMarcheMin) + 1; k++) candidats.push(k);
    const dans = candidats.filter((k) => hauteur / k >= R.hauteurMarcheMin - 1e-9 && hauteur / k <= R.hauteurMarcheMax + 1e-9);
    const liste = dans.length ? dans : candidats;
    n = liste.sort((a, b) => Math.abs(hauteur / a - R.hauteurMarcheCible) - Math.abs(hauteur / b - R.hauteurMarcheCible))[0];
  }
  const h = hauteur / n;
  // giron : formule de Blondel visée à 63 cm, bornée par la plage autorisée
  let g = impose?.giron ?? Math.round(Math.min(R.gironMax, Math.max(R.gironMin, 0.63 - 2 * h)) * 100) / 100;
  if (!impose?.giron && 2 * h + g < R.blondelMin) g = Math.min(R.gironMax, Math.ceil((R.blondelMin - 2 * h) * 100) / 100);
  const blondel = 2 * h + g;
  const cm = (v: number) => (v * 100).toFixed(1).replace(".", ",").replace(",0", "");
  if (h < R.hauteurMarcheMin - 1e-6 || h > R.hauteurMarcheMax + 1e-6) av.push(`Hauteur de marche ${cm(h)} cm hors de la plage ${cm(R.hauteurMarcheMin)}–${cm(R.hauteurMarcheMax)} cm.`);
  if (g < R.gironMin - 1e-6 || g > R.gironMax + 1e-6) av.push(`Giron ${cm(g)} cm hors de la plage ${cm(R.gironMin)}–${cm(R.gironMax)} cm.`);
  if (blondel < R.blondelMin - 1e-6 || blondel > R.blondelMax + 1e-6) av.push(`Formule de Blondel 2H + G = ${cm(blondel)} cm hors de la plage ${cm(R.blondelMin)}–${cm(R.blondelMax)} cm.`);
  return { nbContremarches: n, nbMarches: n - 1, hauteurMarche: r3(h), giron: r3(g), blondel: r3(blondel), avertissements: av };
}

// ---------------------------------------------------------------------------
// Géométrie locale : la « tortue »
// ---------------------------------------------------------------------------
type V = { x: number; y: number };
const add = (a: V, b: V, k = 1): V => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const lerp = (a: V, b: V, t: number): V => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

type MarcheLocale = { pts: V[]; palier: boolean; dansante: boolean };
type Trace = { marches: MarcheLocale[]; bordG: V[][]; bordD: V[][]; foulee: V[]; arrivee: [V, V]; noyau?: { c: V; r: number } };

/** Point situé à une fraction t (0 à 1) de la longueur d'une ligne brisée */
function pointSur(chemin: V[], t: number): V {
  const L: number[] = [];
  let tot = 0;
  for (let i = 0; i + 1 < chemin.length; i++) {
    const l = Math.hypot(chemin[i + 1].x - chemin[i].x, chemin[i + 1].y - chemin[i].y);
    L.push(l);
    tot += l;
  }
  if (tot < 1e-9) return chemin[0];
  let d = t * tot;
  for (let i = 0; i < L.length; i++) {
    if (d <= L[i] + 1e-12) return lerp(chemin[i], chemin[i + 1], L[i] ? d / L[i] : 0);
    d -= L[i];
  }
  return chemin[chemin.length - 1];
}
/** Sommets d'une ligne brisée strictement entre les fractions t0 et t1 */
function sommetsEntre(chemin: V[], t0: number, t1: number): V[] {
  const L: number[] = [0];
  for (let i = 0; i + 1 < chemin.length; i++) L.push(L[i] + Math.hypot(chemin[i + 1].x - chemin[i].x, chemin[i + 1].y - chemin[i].y));
  const tot = L[L.length - 1] || 1;
  return chemin.filter((_, i) => L[i] / tot > t0 + 1e-9 && L[i] / tot < t1 - 1e-9);
}

function tracer(forme: FormeEscalier, nbMarches: number, g: number, w: number, diametre: number): Trace {
  const marches: MarcheLocale[] = [];
  const bordG: V[][] = [];
  const bordD: V[][] = [];
  const foulee: V[] = [];
  let S: V = { x: 0, y: 0 }; // milieu du bord de départ de la volée courante
  let d: V = { x: 1, y: 0 }; // sens de la montée
  let l: V = { x: 0, y: 1 }; // à gauche
  foulee.push(S);
  const volee = (k: number) => {
    if (k <= 0) return;
    const g0 = add(S, l, w / 2), d0 = add(S, l, -w / 2);
    for (let i = 0; i < k; i++) {
      const a = add(S, d, i * g), b = add(S, d, (i + 1) * g);
      marches.push({ pts: [add(a, l, -w / 2), add(b, l, -w / 2), add(b, l, w / 2), add(a, l, w / 2)], palier: false, dansante: false });
    }
    S = add(S, d, k * g);
    bordG.push([g0, add(S, l, w / 2)]);
    bordD.push([d0, add(S, l, -w / 2)]);
    foulee.push(S);
  };
  const tournerGauche = () => {
    const nd = l;
    l = { x: -d.x, y: -d.y };
    d = nd;
  };
  /** palier carré (escalier en L) puis virage à gauche */
  const palierL = () => {
    const a = add(S, l, -w / 2), b = add(add(S, d, w), l, -w / 2), c = add(add(S, d, w), l, w / 2), e = add(S, l, w / 2);
    marches.push({ pts: [a, b, c, e], palier: true, dansante: false });
    bordD.push([a, b, c]);
    const centre = add(add(S, d, w / 2), l, 0);
    foulee.push(centre);
    S = add(add(S, d, w / 2), l, w / 2);
    tournerGauche();
    foulee.push(S);
  };
  /** palier de demi-tour (escalier en U) : retour en sens inverse, décalé de w + jour */
  const palierU = (jour: number) => {
    const a = add(S, l, -w / 2), b = add(add(S, d, w), l, -w / 2), c = add(add(S, d, w), l, w / 2 + w + jour), e = add(S, l, w / 2 + w + jour);
    marches.push({ pts: [a, b, c, e], palier: true, dansante: false });
    bordD.push([a, b, c]);
    foulee.push(add(add(S, d, w / 2), l, (w + jour) / 2));
    S = add(S, l, w + jour);
    d = { x: -d.x, y: -d.y };
    l = { x: -l.x, y: -l.y };
    foulee.push(S);
  };
  /** virage à gauche par N marches dansantes ; e = girons droits inclus avant et après (balancement) */
  const virage = (N: number, e: number) => {
    const S0 = add(S, d, -e * g);
    const C = add(S, l, w / 2);
    const interieur = [add(S0, l, w / 2), C, add(C, l, e * g)];
    const exterieur = [add(S0, l, -w / 2), add(add(S, d, w), l, -w / 2), add(add(S, d, w), l, w / 2 + e * g)];
    for (let k = 0; k < N; k++) {
      const t0 = k / N, t1 = (k + 1) / N;
      const pts = [pointSur(interieur, t0), pointSur(exterieur, t0), ...sommetsEntre(exterieur, t0, t1), pointSur(exterieur, t1), pointSur(interieur, t1), ...sommetsEntre(interieur, t0, t1).reverse()];
      marches.push({ pts: pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 1e-6), palier: false, dansante: true });
    }
    bordD.push(exterieur);
    foulee.push(add(add(S, d, w / 2), l, 0));
    S = add(add(S, d, w / 2), l, w / 2 + e * g);
    tournerGauche();
    foulee.push(S);
  };

  const t = nbMarches;
  if (forme === "droit") volee(t);
  else if (forme === "l-palier") {
    // le palier compte comme une marche (un niveau de plus)
    const k = Math.ceil((t - 1) / 2);
    volee(k);
    palierL();
    volee(t - 1 - k);
  } else if (forme === "demi-tournant") {
    const k = Math.ceil((t - 1) / 2);
    volee(k);
    palierU(0.1);
    volee(t - 1 - k);
  } else if (forme === "quart-tournant" || forme === "balance") {
    const N = forme === "balance" ? 5 : 3;
    const e = forme === "balance" ? 1 : 0;
    const reste = Math.max(0, t - N);
    const a = Math.ceil(reste / 2);
    volee(a);
    virage(N, e);
    volee(reste - a);
  } else if (forme === "deux-quarts") {
    const reste = Math.max(0, t - 6);
    const c = Math.min(2, reste);
    const a = Math.ceil((reste - c) / 2);
    volee(a);
    virage(3, 0);
    volee(c);
    virage(3, 0);
    volee(reste - c - a);
  } else {
    // hélicoïdal : marches en éventail autour d'un fût (centre à gauche du départ)
    const R = diametre / 2;
    const r0 = 0.1;
    const rw = r0 + (R - r0) * 0.6;
    const O: V = { x: 0, y: (r0 + R) / 2 };
    const alpha = g / rw;
    const th0 = -Math.PI / 2;
    const P = (r: number, th: number): V => ({ x: O.x + r * Math.cos(th), y: O.y + r * Math.sin(th) });
    for (let i = 0; i < t; i++) {
      const a0 = th0 + i * alpha, a1 = th0 + (i + 1) * alpha;
      marches.push({ pts: [P(r0, a0), P(R, a0), P(R, (a0 + a1) / 2), P(R, a1), P(r0, a1)], palier: false, dansante: true });
      foulee.push(P(rw, a1));
    }
    const ext: V[] = [];
    for (let i = 0; i <= t * 2; i++) ext.push(P(R, th0 + (i * alpha) / 2));
    bordD.push(ext);
    const aF = th0 + t * alpha;
    return { marches, bordG: [], bordD, foulee: [{ x: 0, y: 0 }, ...foulee.slice(1)], arrivee: [P(R, aF), P(r0, aF)], noyau: { c: O, r: r0 } };
  }
  return { marches, bordG, bordD, foulee, arrivee: [add(S, l, -w / 2), add(S, l, w / 2)] };
}

/** Hauteur à monter et hauteur libre sous la dalle du dessus */
export function hauteursEscalier(projet: Projet, e: Escalier): { hauteur: number; plafond: number; hautId: string | null } {
  const n = projet.niveaux.find((x) => x.id === e.niveauId);
  const R = regles(projet).niveaux;
  if (!n) return { hauteur: e.hauteur ?? R.hauteurEtage + R.epaisseurDalle, plafond: R.hauteurEtage, hautId: null };
  const inf = infosNiveau(n, projet);
  const haut = niveauAuDessus(projet, n.id);
  const hauteur = e.hauteur ?? (haut ? haut.altitude - n.altitude : inf.pas);
  return { hauteur: r3(hauteur), plafond: inf.hauteurEtage, hautId: haut?.id ?? null };
}

/** Géométrie complète d'un escalier (repère du plan) */
export function geometrieEscalier(projet: Projet, e: Escalier): GeoEscalier {
  const R = regles(projet);
  const type = typeEscalier(e.catalogueId);
  const forme = type.forme;
  const { hauteur, plafond, hautId } = hauteursEscalier(projet, e);
  const calc = calculerMarches(hauteur, R.escaliers, { hauteurMarche: e.hauteurMarche, giron: e.giron });
  const w = e.largeur;
  const av = [...calc.avertissements];
  if (w < R.escaliers.largeurMinMaison - 1e-6) av.push(`Largeur ${w.toFixed(2).replace(".", ",")} m inférieure au minimum de ${R.escaliers.largeurMinMaison.toFixed(2).replace(".", ",")} m.`);
  if ((forme === "droit" || forme === "quart-tournant" || forme === "balance") && calc.nbContremarches > R.escaliers.nombreMaxMarchesSansPalier) av.push(`${calc.nbContremarches} marches d'une seule traite : un palier est conseillé (escalier en L ou en U).`);
  const diametre = e.diametre ?? type.diametre ?? 1.6;
  const tr = tracer(forme, calc.nbMarches, calc.giron, forme === "helicoidal" ? diametre / 2 - 0.1 : w, diametre);
  // repère local → plan : rotation, symétrie si le virage est à droite
  const a = (e.rotation * Math.PI) / 180;
  const ca = Math.cos(a), sa = Math.sin(a);
  const sv = e.sens === "droite" ? -1 : 1;
  const P = (q: V): Point => ({ x: r3(e.x + q.x * ca - q.y * sv * sa), y: r3(e.y + q.x * sa + q.y * sv * ca) });
  const h = calc.hauteurMarche;
  const marches: Marche[] = tr.marches.map((m, i) => {
    const pts = m.pts.map(P);
    return { pts: sv < 0 ? pts.reverse() : pts, z: r3((i + 1) * h), h, numero: i + 1, palier: m.palier, dansante: m.dansante };
  });
  const contour = union(marches.map((m) => m.pts));
  // trémie : marches dont la hauteur libre sous la dalle serait inférieure à l'échappée
  const lim = plafond - R.escaliers.echappeeMin;
  const sousTremie = marches.filter((m) => m.z > lim + 1e-6);
  const tremie = hautId && sousTremie.length ? union(sousTremie.map((m) => m.pts)) : [];
  const horsTremie = marches.filter((m) => m.z <= lim + 1e-6);
  const echappee = horsTremie.length ? r3(plafond - Math.max(...horsTremie.map((m) => m.z))) : r3(plafond);
  // bords (gauche / droite après symétrie) avec leur altitude le long de la montée
  const zLe = (p: Point) => {
    // altitude du dessus de la marche la plus proche du point
    let best = 0, dmin = Infinity;
    for (const m of marches) {
      const c = m.pts.reduce((s, q) => ({ x: s.x + q.x / m.pts.length, y: s.y + q.y / m.pts.length }), { x: 0, y: 0 });
      const dd = Math.hypot(c.x - p.x, c.y - p.y);
      if (dd < dmin) (dmin = dd), (best = m.z);
    }
    return best;
  };
  const bord = (l: V[], cote: "gauche" | "droite"): BordEscalier => {
    const pts = l.map(P);
    return { pts: pts.map((p) => ({ ...p, z: zLe(p) })), cote };
  };
  const coteG: "gauche" | "droite" = sv > 0 ? "gauche" : "droite";
  const coteD: "gauche" | "droite" = sv > 0 ? "droite" : "gauche";
  const bords = [...tr.bordG.map((l) => bord(l, coteG)), ...tr.bordD.map((l) => bord(l, coteD))];
  const foulee = tr.foulee.map(P);
  let longueurFoulee = 0;
  for (let i = 0; i + 1 < foulee.length; i++) longueurFoulee += Math.hypot(foulee[i + 1].x - foulee[i].x, foulee[i + 1].y - foulee[i].y);
  if (!hautId && !e.hauteur) av.push("Aucun niveau au-dessus : l'escalier n'arrive nulle part (ajoutez un niveau).");
  if (forme === "helicoidal" && diametre < 1.4) av.push("Diamètre d'escalier hélicoïdal inférieur à 1,40 m : passage difficile.");
  return {
    ...calc,
    avertissements: av,
    hauteur,
    plafond,
    largeur: w,
    type,
    forme,
    marches,
    contour,
    tremie,
    arrivee: [P(tr.arrivee[0]), P(tr.arrivee[1])],
    depart: [P({ x: 0, y: -w / 2 }), P({ x: 0, y: w / 2 })],
    ligneFoulee: foulee,
    bords,
    echappee,
    longueurFoulee: r3(longueurFoulee),
    noyau: tr.noyau ? { c: P(tr.noyau.c), r: tr.noyau.r } : undefined,
    niveauHautId: hautId,
  };
}

/** Encombrement d'un escalier avant pose (longueur × largeur en plan, pour l'aperçu et le générateur) */
export function encombrement(forme: FormeEscalier, hauteur: number, largeur: number, R: Regles["escaliers"], diametre = 1.6): { long: number; large: number } {
  const c = calculerMarches(hauteur, R);
  const g = c.giron, t = c.nbMarches;
  if (forme === "droit") return { long: t * g, large: largeur };
  if (forme === "demi-tournant") return { long: Math.ceil((t - 1) / 2) * g + largeur, large: 2 * largeur + 0.1 };
  if (forme === "l-palier") return { long: Math.ceil((t - 1) / 2) * g + largeur, large: (t - 1 - Math.ceil((t - 1) / 2)) * g + largeur };
  if (forme === "helicoidal") return { long: diametre, large: diametre };
  const reste = Math.max(0, t - 3);
  return { long: Math.ceil(reste / 2) * g + largeur, large: (reste - Math.ceil(reste / 2)) * g + largeur };
}

/** Trémies (ouvertures dans le plancher) d'un niveau : celles des escaliers du niveau du dessous */
export function tremiesDuNiveau(projet: Projet, niveauId: string): { escalier: Escalier; geo: GeoEscalier }[] {
  const res: { escalier: Escalier; geo: GeoEscalier }[] = [];
  for (const e of projet.escaliers) {
    const g = geometrieEscalier(projet, e);
    if (g.niveauHautId === niveauId && g.tremie.length) res.push({ escalier: e, geo: g });
  }
  return res;
}
