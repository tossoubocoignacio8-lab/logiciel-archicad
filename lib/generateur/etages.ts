/**
 * etages.ts — GÉNÉRATEUR DE BÂTIMENTS À ÉTAGES (R+1, R+2… et terrasse), code sans IA
 * ===================================================================================
 *
 * Même principe « en bandes » que le plain-pied (generer.ts), empilé sur plusieurs niveaux :
 *
 *        nord   ┌───────┬──────┬───────────┬──────────┐
 *               │ cage  │ SdE  │ Chambre 3 │ Chambre 4│   bande nord : cage d'escalier
 *               │ d'esc.├──────┴───────────┴──────────┤   (identique à tous les niveaux),
 *               │       │  palier / dégagement         │   pièces d'eau contre la cage
 *               ├───────┴──────┬───────────┬──────────┤   (donc superposées)
 *               │  Chambre 1   │ Chambre 2 │ (balcon) │   bande sud
 *        sud    └──────────────┴───────────┴──────────┘
 *
 * - la cage d'escalier (demi-tournant par défaut) et sa trémie sont au même endroit à chaque niveau ;
 * - les murs extérieurs sont superposés (structure continue) ; les cloisons suivent les pièces ;
 * - plan en L : la dernière pièce de la bande sud avance de 3 m (mêmes murs à tous les niveaux) ;
 * - balcon : dalle devant la chambre principale, porte-fenêtre et garde-corps ;
 * - toiture-terrasse accessible : niveau « Terrasse » avec l'édicule de l'escalier, garde-corps ou acrotère ;
 * - à la fin : garde-corps obligatoires, toiture choisie, luminaires, terrain en pente et rampe d'accès.
 */

import { adapterAuClimat } from "../climat/adapter";
import { placerAnnexes } from "../climat/placer";
import type { Dalle, Escalier, Mur, Niveau, Ouverture, Piece, Point, Projet } from "../modele/schema";
import { DEFAUTS, epaisseurType, materiauStructure, typeFenetre, typeMur, typePorte } from "../catalogue";
import { projetVide } from "../modele/operations";
import { coteExterieur, directionMur, pointSurMur, projeterSurMur, longueurMur } from "../modele/geometrie";
import { intervallesLibres, intersecter, placerDansIntervalles } from "../verification/outils";
import { corrigerPlan } from "../verification/corriger";
import { verifierPlan, type OptionsVerification } from "../verification/verifier";
import { meubler } from "./meubler";
import { surfaceMaxRef, surfacesReference, type PieceNormalisee, type ProgrammeNormalise, type TypePiece } from "./programme";
import { geometrieEscalier } from "../escaliers";
import { typeEscalier } from "../catalogue/v2";
import { nomNiveau, recalculerNiveaux, niveauRDC } from "../niveaux";
import { regles } from "../regles";
import { union, simplifier } from "../geo/polygones";
import { placerEclairage } from "../eclairage";
import { altitudeTerrain, altitudesPourPente, longueurRampePMR, terrainComplet } from "../pentes";
import { ProgrammeImpossible, type ResultatPlan } from "./generer";

const PAS = 0.05;
const COULOIR = 1.1; // couloir et palier : 1,10 m à l’axe, soit 1,00 m entre cloisons
const CLOISON = "cloison-parpaing-10";
const r2 = (v: number) => Math.round(v * 100) / 100;
const auDessus = (v: number) => Math.ceil(v / PAS - 1e-9) * PAS;
const somme = (l: number[]) => l.reduce((s, x) => s + x, 0);

const COTE_MIN: Record<TypePiece, number> = {
  chambre: 2.9,
  sejour: 3.6,
  "sejour-cuisine": 3.6,
  cuisine: 2.4,
  "salle-eau": 1.9,
  wc: 1.1, // porte de 73 cm + 15 cm de mur plein de chaque côté
  bureau: 2.4,
  buanderie: 1.6,
  cellier: 1.2,
  entree: 1.6,
  dressing: 1.4,
  "salon-reception": 3.6,
  magasin: 1.6,
  boutique: 2.8,
};
const JOUR: TypePiece[] = ["sejour", "sejour-cuisine", "cuisine", "entree", "salon-reception", "boutique"];
const EAU: TypePiece[] = ["salle-eau", "wc", "buanderie", "cellier", "magasin"];
/** Pièces principales : elles reçoivent la place en trop (jamais les WC, salles d'eau ou rangements) */
const PRINCIPALES: TypePiece[] = ["sejour", "sejour-cuisine", "salon-reception", "cuisine", "chambre", "bureau", "boutique"];
/** Ordre des pièces de la façade principale : boutique (sur la rue), salon de réception, séjour, cuisine */
const RANG_SUD: Partial<Record<TypePiece, number>> = { boutique: 0, "salon-reception": 0.5, sejour: 1, "sejour-cuisine": 1, cuisine: 2 };

function sol(type: TypePiece | "degagement"): string {
  if (type === "sejour" || type === "sejour-cuisine" || type === "entree" || type === "degagement" || type === "salon-reception" || type === "boutique") return "sol-carrelage-60x60";
  if (type === "salle-eau" || type === "wc" || type === "buanderie") return "sol-carrelage-30x30";
  return DEFAUTS.sol;
}

type Rect = { x0: number; x1: number; y0: number; y1: number };
type Salle = PieceNormalisee & { id: string; rect: Rect };
/** Une pièce dessinée : un ou plusieurs rectangles (le dégagement englobe la cage d'escalier) */
type Local = { id: string; nom: string; type: TypePiece | "degagement"; rects: Rect[]; salle?: Salle };
type Bord = { o: "h" | "v"; c: number; a: number; b: number; local: string; cote: 1 | -1 };

// ---------------------------------------------------------------------------
// Répartition des pièces par niveau
// ---------------------------------------------------------------------------

function repartirNiveaux(p: ProgrammeNormalise, avertissements: string[]): PieceNormalisee[][] {
  const N = p.niveaux;
  const niveaux: PieceNormalisee[][] = Array.from({ length: N + 1 }, () => []);
  const libres: PieceNormalisee[] = [];
  for (const x of p.pieces) {
    if (x.niveau !== undefined && x.niveau >= 0) niveaux[Math.min(N, x.niveau)].push(x);
    else libres.push(x);
  }
  const chambres = libres.filter((x) => x.type === "chambre");
  const sde = libres.filter((x) => x.type === "salle-eau");
  const wcs = libres.filter((x) => x.type === "wc");
  for (const x of libres) {
    if (JOUR.includes(x.type) || x.type === "buanderie" || x.type === "cellier" || x.type === "magasin") niveaux[0].push(x);
  }
  // chambres : réparties sur les étages, du bas vers le haut
  const parEtage = Math.ceil(chambres.length / Math.max(1, N));
  chambres.forEach((c, i) => niveaux[Math.min(N, 1 + Math.floor(i / Math.max(1, parEtage)))].push(c));
  // une salle d'eau par étage de chambres, le reste au premier étage
  const etagesChambres = niveaux.map((l, i) => (i > 0 && l.some((x) => x.type === "chambre") ? i : -1)).filter((i) => i > 0);
  sde.forEach((s, i) => niveaux[etagesChambres[i] ?? etagesChambres[0] ?? Math.min(1, N)].push(s));
  // WC : un au rez-de-chaussée, les autres aux étages
  wcs.forEach((w, i) => niveaux[i === 0 ? 0 : (etagesChambres[i - 1] ?? 0)].push(w));
  for (const x of libres) if (x.type === "dressing") niveaux[etagesChambres[0] ?? 0].push(x);
  // bureau(x) : au niveau le moins chargé (surfaces des pièces), pour équilibrer les niveaux
  for (const x of libres)
    if (x.type === "bureau") {
      const charges = niveaux.map((l) => l.reduce((t, y) => t + y.cible, 0));
      niveaux[charges.indexOf(Math.min(...charges))].push(x);
    }
  // étage de chambres sans salle d'eau : on en ajoute une
  for (const i of etagesChambres)
    if (!niveaux[i].some((x) => x.type === "salle-eau")) {
      niveaux[i].push({ type: "salle-eau", nom: "Salle d'eau", cible: 4.5, min: 3.6, meubles: p.meuble ? ["douche-80", "meuble-vasque", "wc"] : [] });
      avertissements.push(`Une salle d'eau a été ajoutée au niveau R+${i} (chambres sans salle d'eau à cet étage).`);
    }
  // étage vide : un bureau
  for (let i = 1; i <= N; i++)
    if (!niveaux[i].length) {
      niveaux[i].push({ type: "bureau", nom: "Bureau", cible: 10, min: 6, meubles: p.meuble ? ["bureau", "chaise"] : [] });
      avertissements.push(`Niveau R+${i} : pas de pièce demandée, un bureau y est placé.`);
    }
  // noms uniques par projet (« Salle d'eau 2 »…)
  const vus = new Map<string, number>();
  for (const l of niveaux)
    for (const x of l) {
      const n = (vus.get(x.nom) ?? 0) + 1;
      vus.set(x.nom, n);
      if (n > 1 && !/\d$/.test(x.nom)) x.nom = `${x.nom} ${n}`;
    }
  return niveaux;
}

// ---------------------------------------------------------------------------
// Murs à partir des rectangles des pièces
// ---------------------------------------------------------------------------

/** Côtés des rectangles d'un local (le local est du côté `cote` : +1 = au-dessus / à droite) */
function bords(l: Local): Bord[] {
  const res: Bord[] = [];
  for (const r of l.rects) {
    res.push({ o: "h", c: r.y0, a: r.x0, b: r.x1, local: l.id, cote: 1 });
    res.push({ o: "h", c: r.y1, a: r.x0, b: r.x1, local: l.id, cote: -1 });
    res.push({ o: "v", c: r.x0, a: r.y0, b: r.y1, local: l.id, cote: 1 });
    res.push({ o: "v", c: r.x1, a: r.y0, b: r.y1, local: l.id, cote: -1 });
  }
  return res;
}

/** Soustrait des intervalles [a, b] */
function moins(base: [number, number][], retirer: [number, number][]): [number, number][] {
  let res = base;
  for (const [a, b] of retirer) {
    const n: [number, number][] = [];
    for (const [x, y] of res) {
      if (b <= x + 1e-6 || a >= y - 1e-6) n.push([x, y]);
      else {
        if (a > x + 1e-6) n.push([x, a]);
        if (b < y - 1e-6) n.push([b, y]);
      }
    }
    res = n;
  }
  return res.filter(([a, b]) => b - a > 1e-3);
}

type Plan = {
  murs: Mur[];
  cloisons: { a: string; b: string; mur: Mur }[];
  facades: { local: string; mur: Mur; span: [number, number] }[];
};

/** Construit murs extérieurs (fusionnés par façade) et cloisons (une par paire de pièces) */
function construireMurs(locaux: Local[], niveauId: string, prefixe: string, ext: string, hauteur: number, servi: (a: string, b: string) => string): Plan {
  const tous = locaux.flatMap(bords);
  const murs: Mur[] = [];
  const cloisons: Plan["cloisons"] = [];
  let n = 0;
  const nouveau = (debut: Point, fin: Point, typeId: string): Mur => {
    const t = typeMur(typeId)!;
    const m: Mur = { id: `${prefixe}mur-${++n}`, niveauId, debut: { x: r2(debut.x), y: r2(debut.y) }, fin: { x: r2(fin.x), y: r2(fin.y) }, epaisseur: epaisseurType(t), hauteur, materiau: materiauStructure(t), typeId };
    murs.push(m);
    return m;
  };
  const exterieurs: Bord[] = [];
  for (const e of tous) {
    const opposes = tous.filter((f) => f.o === e.o && Math.abs(f.c - e.c) < 1e-6 && f.cote === -e.cote && f.b > e.a + 1e-6 && f.a < e.b - 1e-6);
    // cloisons : traitées une fois (depuis le côté « en dessous / à gauche »)
    if (e.cote === -1)
      for (const f of opposes) {
        if (f.local === e.local) continue;
        const a = Math.max(e.a, f.a), b = Math.min(e.b, f.b);
        if (b - a < 0.05) continue;
        const bas = e.local, haut = f.local; // e : local en dessous (h) ou à gauche (v)
        const s = servi(bas, haut);
        // la face GAUCHE du mur donne sur la pièce desservie (sens d'ouverture des portes)
        let debut: Point, fin: Point;
        if (e.o === "h") [debut, fin] = s === haut ? [{ x: a, y: e.c }, { x: b, y: e.c }] : [{ x: b, y: e.c }, { x: a, y: e.c }];
        else [debut, fin] = s === bas ? [{ x: e.c, y: a }, { x: e.c, y: b }] : [{ x: e.c, y: b }, { x: e.c, y: a }];
        const existe = cloisons.find((c) => ((c.a === bas && c.b === haut) || (c.a === haut && c.b === bas)) && Math.abs((e.o === "h" ? c.mur.debut.y : c.mur.debut.x) - e.c) < 1e-6 && (e.o === "h" ? Math.abs(c.mur.debut.y - c.mur.fin.y) < 1e-6 : Math.abs(c.mur.debut.x - c.mur.fin.x) < 1e-6));
        if (existe) continue;
        cloisons.push({ a: bas, b: haut, mur: nouveau(debut, fin, CLOISON) });
      }
    const reste = moins([[e.a, e.b]], opposes.map((f) => [f.a, f.b] as [number, number]));
    for (const [a, b] of reste) exterieurs.push({ ...e, a, b });
  }
  // façades : segments extérieurs alignés et contigus fusionnés
  const groupes = new Map<string, Bord[]>();
  for (const e of exterieurs) {
    const k = `${e.o}|${e.c.toFixed(3)}|${e.cote}`;
    groupes.set(k, [...(groupes.get(k) ?? []), e]);
  }
  const facades: Plan["facades"] = [];
  for (const l of groupes.values()) {
    l.sort((x, y) => x.a - y.a);
    const morceaux: { a: number; b: number; parts: Bord[] }[] = [];
    for (const e of l) {
      const der = morceaux[morceaux.length - 1];
      if (der && e.a <= der.b + 1e-6) {
        der.b = Math.max(der.b, e.b);
        der.parts.push(e);
      } else morceaux.push({ a: e.a, b: e.b, parts: [e] });
    }
    for (const mo of morceaux) {
      const e = mo.parts[0];
      let debut: Point, fin: Point;
      // intérieur à GAUCHE du sens de parcours (contour dans le sens inverse des aiguilles d'une montre)
      if (e.o === "h") [debut, fin] = e.cote === 1 ? [{ x: mo.a, y: e.c }, { x: mo.b, y: e.c }] : [{ x: mo.b, y: e.c }, { x: mo.a, y: e.c }];
      else [debut, fin] = e.cote === 1 ? [{ x: e.c, y: mo.b }, { x: e.c, y: mo.a }] : [{ x: e.c, y: mo.a }, { x: e.c, y: mo.b }];
      const m = nouveau(debut, fin, ext);
      for (const part of mo.parts) {
        const d1 = projeterSurMur(m, e.o === "h" ? { x: part.a, y: e.c } : { x: e.c, y: part.a }).t;
        const d2 = projeterSurMur(m, e.o === "h" ? { x: part.b, y: e.c } : { x: e.c, y: part.b }).t;
        facades.push({ local: part.local, mur: m, span: [Math.min(d1, d2), Math.max(d1, d2)] });
      }
    }
  }
  return { murs, cloisons, facades };
}

// ---------------------------------------------------------------------------
// Ouvertures
// ---------------------------------------------------------------------------

function ajouterOuverture(projet: Projet, famille: "portes" | "fenetres", m: Mur, span: [number, number], types: string[], prefere: number | "centre", hauteurEtage: number, prefixe: string): boolean {
  for (const typeId of types) {
    const t = famille === "portes" ? typePorte(typeId) : typeFenetre(typeId);
    if (!t) continue;
    const libres = intersecter(intervallesLibres(projet, m), [span]);
    const pref = prefere === "centre" ? (span[0] + span[1]) / 2 : prefere;
    const pos = placerDansIntervalles(libres, t.largeur, pref);
    if (pos === null) continue;
    const allege = famille === "portes" ? 0 : (t as { allege: number }).allege;
    const o: Ouverture = {
      id: `${prefixe}${famille === "portes" ? "porte" : "fenetre"}-${projet[famille].length + 1}`,
      murId: m.id,
      position: pos,
      largeur: t.largeur,
      hauteur: Math.min(t.hauteur, hauteurEtage - allege - 0.05),
      allege,
      materiau: t.materiau as Ouverture["materiau"],
      typeId,
    };
    projet[famille].push(o);
    return true;
  }
  return false;
}

const FENETRES: Partial<Record<TypePiece, string[][]>> = {
  sejour: [["baie-vitree-240", "fenetre-battante-2v-140", "fenetre-battante-2v-120"], ["fenetre-battante-2v-120", "fenetre-battante-1v-80"]],
  "sejour-cuisine": [["baie-vitree-240", "fenetre-battante-2v-140", "fenetre-battante-2v-120"], ["fenetre-battante-2v-120", "fenetre-battante-1v-80"]],
  cuisine: [["fenetre-battante-2v-120", "fenetre-battante-1v-80"]],
  chambre: [["fenetre-battante-2v-140", "fenetre-battante-2v-120", "fenetre-battante-1v-80"]],
  bureau: [["fenetre-battante-2v-120", "fenetre-battante-1v-80"]],
  "salle-eau": [["fenetre-soufflet-60", "fenetre-fixe-60"]],
  buanderie: [["fenetre-soufflet-60"]],
  "salon-reception": [["fenetre-battante-2v-140", "fenetre-battante-2v-120"], ["fenetre-battante-2v-120", "fenetre-battante-1v-80"]],
  boutique: [["baie-vitree-240", "fenetre-battante-2v-140", "fenetre-battante-2v-120"]],
  magasin: [["claustra-beton-60"]],
};

// ---------------------------------------------------------------------------
// Point d'entrée
// ---------------------------------------------------------------------------

type ConfigEtages = {
  cageEst: boolean;
  Ds: number;
  inverser: boolean;
  /** surface visée d'un niveau (largeur × profondeur, à l'axe des murs) ; absente : d'après les pièces */
  aire?: number;
  /** couloir arrêté à la dernière pièce desservie (sinon : sur toute la largeur) */
  raccourcir?: boolean;
};

export function genererEtages(p: ProgrammeNormalise, variante: number, options: OptionsVerification): ResultatPlan {
  const configs: ConfigEtages[] = [
    { cageEst: false, Ds: 4.2, inverser: false },
    { cageEst: true, Ds: 4.2, inverser: true },
    { cageEst: false, Ds: 4.6, inverser: true },
  ];
  const v = ((variante % 3) + 3) % 3;
  const base = [configs[v], ...configs.filter((_, i) => i !== v)];
  // repli : couloir sur toute la largeur
  const essais = [...base, ...base.map((c) => ({ ...c, raccourcir: false }))];
  return chercherSurface(p, (cfg) => construireEtages(p, cfg, options, v), essais);
}

/**
 * Essaie les dispositions l'une après l'autre ; avec une surface demandée, chacune est recalée (2 à 3 essais,
 * en code, sans IA) jusqu'à tomber dans la tolérance (−5 % / +10 % par défaut). Le premier plan sans erreur
 * et dans la tolérance est gardé ; sinon le meilleur, et l'écart est signalé dans le rapport.
 */
function chercherSurface(p: ProgrammeNormalise, construire: (cfg: ConfigEtages) => ResultatPlan, essais: ConfigEtages[]): ResultatPlan {
  const R = regles(null).surfaces;
  const cible = p.cible;
  const niveauxHab = p.niveaux + 1;
  const viseNiveau = cible ? (cible.parNiveau ? cible.valeur : cible.valeur / niveauxHab) : 0;
  const avecCible = (r: ResultatPlan): ResultatPlan => {
    if (!cible) return r;
    const projet = { ...r.projet, cibleSurface: { valeur: cible.valeur, parNiveau: cible.parNiveau } };
    return { ...r, projet, rapport: verifierPlan(projet, optionsDe(r)) };
  };
  const ecartDe = (r: ResultatPlan) => r.rapport.surfaces?.cible?.ecart ?? 0;
  const dansTol = (e: number) => e >= -R.toleranceMoins && e <= R.tolerancePlus;
  const milieu = (R.tolerancePlus - R.toleranceMoins) / 2; // +2,5 % par défaut
  const circOk = (r: ResultatPlan) => (r.rapport.surfaces?.partCirculations ?? 0) <= R.circulationsMax;
  // meilleur = moins d'erreurs, puis dans la tolérance, puis circulations limitées, puis le plus proche du milieu
  // une autre disposition que celle de la variante demandée (elle ressemblerait à une autre variante) : pénalité
  const note = (r: ResultatPlan) =>
    (r.repli ? 30 : 0) +
    r.rapport.nbErreurs * 1000 + (cible && !dansTol(ecartDe(r)) ? 200 : 0) + (circOk(r) ? 0 : 20 + (r.rapport.surfaces?.partCirculations ?? 0)) + (cible ? Math.abs(ecartDe(r) - milieu) : 0);
  let meilleur: ResultatPlan | null = null;
  const garder = (r: ResultatPlan) => {
    if (!meilleur || note(r) < note(meilleur)) meilleur = r;
  };
  for (const [rang, cfg] of essais.entries()) {
    const repli = rang % 3 !== 0 ? rang : 0; // essais = 3 dispositions, puis les mêmes avec couloir plein
    const construireR = (c: ConfigEtages) => ({ ...construire(c), repli });
    let r = avecCible(construireR(cfg));
    garder(r);
    if (cible) {
      let c = cfg;
      // recalage : on vise le milieu de la tolérance (écart de ±3 % accepté)
      for (let k = 0; k < 4 && Math.abs(ecartDe(r) - milieu) > 3; k++) {
        const b = r.rapport.surfaces;
        if (!b || !b.niveaux.length) break;
        const moy = b.habitable / b.niveaux.length;
        const aire = r.aireAxe ?? emprise(r.projet);
        // la surface habitable croît à peu près comme l'emprise (murs et escalier retirés)
        const vise = viseNiveau * (1 + milieu / 100);
        const nouvelle = (aire * (vise + 4)) / (moy + 4);
        if (!Number.isFinite(nouvelle) || nouvelle <= 10 || Math.abs(nouvelle - aire) < 0.5) break;
        c = { ...c, aire: nouvelle };
        r = avecCible(construireR(c));
        garder(r);
      }
    }
    const best = meilleur as ResultatPlan | null;
    if (best && best.rapport.nbErreurs === 0 && (!cible || dansTol(ecartDe(best))) && circOk(best)) return best;
  }
  const m = meilleur as ResultatPlan | null;
  if (m && cible && !dansTol(ecartDe(m))) m.avertissements.push(`Surface habitable hors tolérance malgré plusieurs dispositions (écart ${ecartDe(m) > 0 ? "+" : ""}${ecartDe(m).toFixed(1).replace(".", ",")} %) : le programme demandé ne remplit pas bien cette surface.`);
  return m!;
}

/** Options de vérification gardées par le résultat (surfaces minimales en erreur ou en conseil) */
function optionsDe(r: ResultatPlan): OptionsVerification {
  return r.options ?? {};
}

/** Aire moyenne d'un niveau à l'axe des murs extérieurs (largeur × profondeur, hors aile du plan en L) */
function emprise(projet: Projet): number {
  const rdc = projet.niveaux[0]?.id;
  const murs = projet.murs.filter((m) => m.niveauId === rdc);
  const xs = murs.flatMap((m) => [m.debut.x, m.fin.x]), ys = murs.flatMap((m) => [m.debut.y, m.fin.y]);
  return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
}

function construireEtages(p: ProgrammeNormalise, cfg: ConfigEtages, options: OptionsVerification, variante: number): ResultatPlan {
  const avertissements: string[] = [];
  const R = regles(null);
  const he = R.niveaux.hauteurEtage;
  const ed = R.niveaux.epaisseurDalle;
  const parNiveau = repartirNiveaux(p, avertissements);
  const N = p.niveaux;
  const ext = p.murExterieur ?? DEFAUTS.mur;
  const eExt = epaisseurType(typeMur(ext)!);
  const eCl = epaisseurType(typeMur(CLOISON)!);

  // --- escalier : encombrement réel (géométrie du catalogue), long côté vers le nord
  const typeEsc = typeEscalier(p.escalier);
  const droit = typeEsc.forme === "droit";
  const nivTest: Niveau[] = [
    { id: "a", nom: "a", altitude: 0, hauteur: he, hauteurEtage: he, epaisseurDalle: ed },
    { id: "b", nom: "b", altitude: he + ed, hauteur: he, hauteurEtage: he, epaisseurDalle: ed },
  ];
  const escTest: Escalier = { id: "t", niveauId: "a", catalogueId: typeEsc.id, x: 0, y: 0, rotation: droit ? 0 : 90, largeur: Math.max(0.9, typeEsc.largeur), sens: "droite", mainCourante: "droite" };
  const gTest = geometrieEscalier({ ...projetVide(), niveaux: nivTest } as Projet, escTest);
  const pts = gTest.marches.flatMap((m) => m.pts);
  const bb = { x0: Math.min(...pts.map((q) => q.x)), x1: Math.max(...pts.map((q) => q.x)), y0: Math.min(...pts.map((q) => q.y)), y1: Math.max(...pts.map((q) => q.y)) };
  const larg = bb.x1 - bb.x0, prof = bb.y1 - bb.y0;
  // cage (axes des murs) : escalier + jeu de 5 cm de chaque côté ; un escalier droit longe le couloir et garde un palier d'arrivée
  const cw = auDessus(larg + eExt / 2 + eCl / 2 + 0.1 + (droit ? 1.0 : 0));
  const DnMin = auDessus((droit ? 0 : prof) + eExt / 2 + 0.1);
  const Ds0 = cfg.Ds;

  // --- bandes de chaque niveau : nord = cage + pièces d'eau + autres, sud = séjour / chambres
  type Bandes = { sud: Salle[]; nord: Salle[] };
  let n = 0;
  const bandes: Bandes[] = parNiveau.map((liste, i) => {
    const salles: Salle[] = liste.map((x) => ({ ...x, meubles: [...x.meubles], id: `n${i}-piece-${++n}`, rect: { x0: 0, x1: 0, y0: 0, y1: 0 } }));
    const sud: Salle[] = [];
    const nord: Salle[] = [];
    // l'entrée va au nord, contre la cage d'escalier (hall) : le séjour garde toute la façade sud
    const jour = salles.filter((s) => JOUR.includes(s.type) && s.type !== "entree").sort((a, b) => (RANG_SUD[a.type] ?? 1) - (RANG_SUD[b.type] ?? 1));
    sud.push(...jour);
    nord.push(...salles.filter((s) => s.type === "entree"));
    nord.push(...salles.filter((s) => EAU.includes(s.type)).sort((a, b) => EAU.indexOf(a.type) - EAU.indexOf(b.type)));
    const reste = salles.filter((s) => !JOUR.includes(s.type) && !EAU.includes(s.type)).sort((a, b) => b.cible - a.cible);
    const largeur = (l: Salle[], D: number) => somme(l.map((s) => Math.max(COTE_MIN[s.type], s.cible / D)));
    for (const s of reste) {
      // la pièce va dans la bande la moins large (la cage compte dans la bande nord)
      if (largeur(sud, Ds0) <= largeur(nord, 3.7) + cw) sud.push(s);
      else nord.push(s);
    }
    // V1.10 — plan en U : il faut trois pièces au sud (deux ailes et le fond du patio) ; une chambre y descend
    if (p.forme === "U" && sud.length < 3) {
      const ch = [...nord].reverse().find((x) => PRINCIPALES.includes(x.type) && x.type !== "cuisine");
      if (ch && nord.length >= 2) {
        nord.splice(nord.indexOf(ch), 1);
        sud.push(ch);
      }
    }
    return { sud, nord };
  });
  // largeur commune à tous les niveaux
  const largeurBande = (l: Salle[], D: number) => somme(l.map((s) => Math.max(COTE_MIN[s.type], s.cible / D)));
  const minBande = (l: Salle[]) => somme(l.map((s) => COTE_MIN[s.type]));
  let Dn = Math.max(3.7, DnMin);
  let Ds = Ds0;
  let W = Math.max(7, ...bandes.map((b) => Math.max(largeurBande(b.sud, Ds), cw + largeurBande(b.nord, Dn))));
  // surface visée (cfg.aire = largeur × profondeur à l'axe des murs) : on ajuste la largeur, puis au besoin les profondeurs
  if (cfg.aire) {
    const Wmin = Math.max(6, ...bandes.map((b) => Math.max(minBande(b.sud), cw + minBande(b.nord))));
    const DsMin = Math.max(3.0, ...bandes.flatMap((b) => b.sud.map((s) => (s.type === "chambre" || s.type === "bureau" ? 3.0 : COTE_MIN[s.type]))));
    const DnBas = Math.max(DnMin, ...bandes.flatMap((b) => b.nord.map((s) => (s.type === "chambre" || s.type === "bureau" ? 3.0 : 2.4))));
    W = cfg.aire / (Ds + COULOIR + Dn);
    if (W < Wmin) {
      W = Wmin;
      const D = cfg.aire / W - COULOIR;
      // on réduit les deux bandes dans la même proportion, sans passer sous leurs minimums
      const k = D / (Ds + Dn);
      Ds = Math.max(DsMin, auDessus(Ds * k));
      Dn = Math.max(DnBas, auDessus(Dn * k));
    }
    // bâtiment trop long et étroit : on approfondit plutôt
    if (W > 2.2 * (Ds + COULOIR + Dn)) {
      const D = Math.sqrt(cfg.aire / 2.0);
      const k = (D - COULOIR) / (Ds + Dn);
      Ds = auDessus(Ds * k);
      Dn = auDessus(Dn * k);
      W = Math.max(Wmin, cfg.aire / (Ds + COULOIR + Dn));
    }
  }
  W = auDessus(W);
  // V1.10 — plan en U : deux ailes de 3,40 m et un patio d'au moins 3,20 m entre elles ; le corps s'élargit
  // et la bande sud s'amincit d'autant (les ailes rendent la surface prise)
  const WU = 2 * 3.4 + 3.2;
  if (p.forme === "U" && W < WU && bandes.some((b) => b.sud.length >= 3)) {
    const aire = W * (Ds + COULOIR + Dn) - 2 * 3.4 * 3.4;
    W = WU;
    const DsU = Math.max(3.0, ...bandes.flatMap((b) => b.sud.map((x) => (x.type === "chambre" ? 3.0 : COTE_MIN[x.type]))));
    Ds = Math.max(DsU, auDessus(aire / W - COULOIR - Dn));
  }
  // V1.8 : terrain donné (zone constructible de la parcelle) — largeur plafonnée, le bâtiment s'approfondit
  if (p.terrain) {
    const tourne = p.sejour === "est" || p.sejour === "ouest";
    const Lmax = (tourne ? p.terrain.profondeur : p.terrain.largeur) - eExt;
    const Pmax = (tourne ? p.terrain.largeur : p.terrain.profondeur) - eExt;
    if (W > Lmax + 1e-6) {
      const aire = W * (Ds + COULOIR + Dn);
      const Wmin = Math.max(6, ...bandes.map((b) => Math.max(minBande(b.sud), cw + minBande(b.nord))));
      if (Wmin > Lmax + 1e-6) throw new ProgrammeImpossible(`Le bâtiment à étages ne tient pas dans la largeur disponible de ${r2(Lmax + eExt)} m.`);
      W = Math.floor(Lmax / 0.05) * 0.05;
      const k = (aire / W - COULOIR) / (Ds + Dn);
      Ds = auDessus(Ds * k);
      Dn = auDessus(Dn * k);
    }
    if (Ds + COULOIR + Dn + (p.forme === "L" ? 3.0 : p.forme === "U" ? 3.4 : 0) > Pmax + 1e-6) throw new ProgrammeImpossible(`Le bâtiment à étages ne tient pas dans la profondeur disponible de ${r2(Pmax + eExt)} m.`);
  }
  // V1.10 : plan en L (une aile au sud) ou en U (deux ailes autour d'un patio ouvert au sud)
  const enU = p.forme === "U";
  const aile = p.forme === "L" ? 3.0 : enU ? 3.4 : 0;
  const largeurAile = enU ? 3.4 : 3.6;
  let patio: Rect | null = null;
  const yN0 = r2(Ds + COULOIR);
  const D = r2(yN0 + Dn);
  // cage : à l'ouest (ou à l'est)
  const cage: Rect = cfg.cageEst ? { x0: r2(W - cw), x1: W, y0: yN0, y1: D } : { x0: 0, x1: cw, y0: yN0, y1: D };

  /** Largeur au-delà de laquelle une pièce dépasserait sa surface de référence maximale */
  const largeurMax = (x: Salle, D: number) => Math.max(COTE_MIN[x.type], (surfaceMaxRef(x.type) * ((x as Salle & { agrandir?: number }).agrandir ?? 1)) / D);
  /**
   * Répartit des pièces sur [x0, x1] (profondeur D) : largeur ∝ surface, au moins le côté minimal.
   * La place en trop va d'abord aux pièces encore sous leur surface maximale de référence.
   */
  const etaler = (salles: Salle[], x0: number, x1: number, D: number, y0: number, y1: number) => {
    if (!salles.length) return;
    const L = x1 - x0;
    const mins = salles.map((s) => COTE_MIN[s.type]);
    let w = salles.map((s, i) => Math.max(mins[i], s.cible / D));
    const total = somme(w);
    if (total > L) {
      const marge = somme(w.map((x, i) => x - mins[i]));
      w = w.map((x, i) => x - (marge > 0 ? ((x - mins[i]) * (total - L)) / marge : (total - L) / salles.length));
    } else {
      const poids = salles.map((s) => (s.type === "wc" || s.type === "cellier" ? 0.1 : ["salle-eau", "dressing", "buanderie", "entree"].includes(s.type) ? 0.35 : 1));
      const maxi = salles.map((s) => largeurMax(s, D));
      // remplissage par étapes : les pièces arrivées à leur maximum ne grandissent plus
      for (let tour = 0; tour < 6; tour++) {
        const reste = L - somme(w);
        if (reste < 1e-3) break;
        const libres = salles.map((_, i) => w[i] < maxi[i] - 1e-6);
        const ps = somme(poids.map((q, i) => (libres[i] ? q * w[i] : 0)));
        if (ps <= 0) break;
        w = w.map((x, i) => (libres[i] ? Math.min(maxi[i], x + (reste * poids[i] * x) / ps) : x));
      }
      // tout le monde au maximum et encore de la place : les pièces principales (séjour, cuisine, chambres…)
      // grandissent encore ; jamais un WC ou une salle d'eau quand une pièce principale peut la prendre
      const reste = L - somme(w);
      if (reste > 1e-3) {
        const principales = salles.map((s) => PRINCIPALES.includes(s.type));
        const pf = principales.some(Boolean) ? poids.map((q, i) => (principales[i] ? q : 0)) : poids;
        const ps = somme(pf.map((q, i) => q * w[i]));
        w = w.map((x, i) => x + (reste * pf[i] * x) / ps);
      }
    }
    let x = x0;
    salles.forEach((s, i) => {
      const fin = i === salles.length - 1 ? x1 : r2(Math.round((x + w[i]) / PAS) * PAS);
      s.rect = { x0: r2(x), x1: r2(fin), y0, y1 };
      x = fin;
    });
  };

  const projet: Projet = { ...projetVide(), nom: p.nom, niveaux: [], murs: [], portes: [], fenetres: [], pieces: [], dalles: [], mobilier: [] };
  const niveaux: Niveau[] = [];
  const idsNiveaux: string[] = [];
  for (let i = 0; i <= N; i++) {
    const id = `niv-${i}`;
    idsNiveaux.push(id);
    niveaux.push({ id, nom: nomNiveau(i === 0 ? "rdc" : "etage", i), altitude: i * (he + ed), hauteur: he, type: i === 0 ? "rdc" : "etage", hauteurEtage: he, epaisseurDalle: ed });
  }
  if (p.terrasse) {
    idsNiveaux.push("niv-t");
    niveaux.push({ id: "niv-t", nom: "Terrasse", altitude: (N + 1) * (he + ed), hauteur: 2.5, type: "terrasse", hauteurEtage: 2.5, epaisseurDalle: ed });
  }
  projet.niveaux = niveaux;

  const escaliers: Escalier[] = [];
  // position de l'escalier : même place à chaque niveau (repère de test translaté dans la cage)
  const xEsc = r2((cfg.cageEst ? cage.x1 - eExt / 2 - 0.05 - larg - (droit ? 1.0 : 0) : cage.x0 + eExt / 2 + 0.05) - bb.x0);
  const yEsc = r2(yN0 + (droit ? 0.05 : 0) - bb.y0);

  for (let i = 0; i <= N; i++) {
    const { sud, nord } = bandes[i];
    const niveauId = idsNiveaux[i];
    const prefixe = `n${i}-`;
    // V1.9 — PLACE EN TROP : plus de « pièce polyvalente » non demandée. Dans l'ordre :
    //   1. le séjour (et le salon) s'agrandit, 2. puis la cuisine, 3. puis un magasin (réserve) de 6 m² au plus,
    //   4. puis les chambres ; ce qui reste va encore aux pièces principales (jamais aux WC ni aux salles d'eau).
    //   La surface totale reste visée par le recalage de l'emprise (tolérance −5 % / +10 %) : quand la place vient
    //   de l'emprise commune à tous les niveaux, l'emprise ne peut pas être réduite sans déborder à l'autre niveau.
    const redistribuer = (bande: Salle[], L: number, D: number, cote: "sud" | "nord") => {
      const place = () => L - somme(bande.map((s) => largeurMax(s, D)));
      if (place() * D < 1) return;
      const agrandir = (types: TypePiece[], facteur: number) => {
        for (const s of bande) if (types.includes(s.type)) (s as Salle & { agrandir?: number }).agrandir = facteur;
      };
      agrandir(["sejour", "sejour-cuisine", "salon-reception"], 1.6);
      if (place() * D < 1) return;
      agrandir(["cuisine"], 1.6);
      if (place() * D < 1) return;
      const pl = place();
      // un seul magasin par niveau (demandé ou ajouté)
      if (![...sud, ...nord].some((s) => s.type === "magasin" || (s.type === "cellier" && bande.includes(s))) && pl >= COTE_MIN.magasin && pl * D >= 3) {
        const cibleM = r2(Math.min(6, pl * D));
        // 6 m² au plus : ce n'est pas une pièce polyvalente déguisée
        bande.push({ id: `${prefixe}magasin-${cote}`, nom: "Magasin", type: "magasin", cible: cibleM, min: 3, meubles: [], niveau: i, rect: { x0: 0, x1: 0, y0: 0, y1: 0 }, agrandir: 6 / surfaceMaxRef("magasin") } as Salle);
        const grandi = bande.some((s) => ["sejour", "sejour-cuisine", "salon-reception", "cuisine"].includes(s.type));
        avertissements.push(`${niveaux[i].nom} : place disponible dans la bande ${cote}${grandi ? ", séjour et cuisine agrandis" : ""}, magasin (réserve) ajouté plutôt qu'une pièce non demandée.`);
        if (place() * D < 1) return;
      }
      agrandir(["chambre", "bureau"], 1.4);
      // une boutique prend le reste de sa bande (local commercial plus grand plutôt qu'une pièce vide)
      agrandir(["boutique"], 3);
    };
    // bande nord sans pièce principale (entrée, WC…) alors qu'il y reste de la place : la cuisine passe au nord
    // (côté service, comme souvent au Bénin) et le séjour garde toute la façade sud
    const placeNord = W - cw - somme(nord.map((s) => largeurMax(s, Dn)));
    const cuisineSud = sud.find((s) => s.type === "cuisine");
    if (p.forme === "rectangle" && placeNord * Dn >= 6 && cuisineSud && !nord.some((s) => PRINCIPALES.includes(s.type)) && sud.length >= 2 && placeNord >= COTE_MIN.cuisine) {
      sud.splice(sud.indexOf(cuisineSud), 1);
      nord.push(cuisineSud);
    }
    const deuxAiles = enU && sud.length >= 3 && W - 2 * largeurAile >= 3;
    redistribuer(sud, deuxAiles ? W - 2 * largeurAile : aile && sud.length >= 2 ? W - largeurAile : W, Ds, "sud");
    redistribuer(nord, W - cw, Dn, "nord");
    const ordreSud = cfg.inverser ? [...sud].reverse() : sud;
    if (deuxAiles) {
      // plan en U : les deux pièces des bouts deviennent des ailes ; le patio est entre elles, devant les autres
      const [a1, a2] = [ordreSud[0], ordreSud[ordreSud.length - 1]];
      etaler(ordreSud.slice(1, -1), largeurAile, r2(W - largeurAile), Ds, 0, Ds);
      a1.rect = { x0: 0, x1: largeurAile, y0: -aile, y1: Ds };
      a2.rect = { x0: r2(W - largeurAile), x1: W, y0: -aile, y1: Ds };
      if (i === 0) patio = { x0: largeurAile, x1: r2(W - largeurAile), y0: -aile, y1: 0 };
    } else if (aile && ordreSud.length >= 2) {
      // plan en L : l'aile (même largeur à tous les niveaux) prolonge la pièce du bout vers le sud
      const coteAile = cfg.cageEst ? ordreSud[0] : ordreSud[ordreSud.length - 1];
      const autres = ordreSud.filter((s) => s !== coteAile);
      if (cfg.cageEst) {
        etaler(autres, largeurAile, W, Ds, 0, Ds);
        coteAile.rect = { x0: 0, x1: largeurAile, y0: -aile, y1: Ds };
      } else {
        etaler(autres, 0, r2(W - largeurAile), Ds, 0, Ds);
        coteAile.rect = { x0: r2(W - largeurAile), x1: W, y0: -aile, y1: Ds };
      }
    } else {
      etaler(ordreSud, 0, W, Ds, 0, Ds);
      if (aile && ordreSud[0]) avertissements.push(`${niveaux[i].nom} : une seule pièce au sud, plan en L non appliqué à ce niveau.`);
    }
    if (enU && !deuxAiles && i === 0) avertissements.push(`${niveaux[i].nom} : trop peu de pièces au sud pour un plan en U, plan en L à la place.`);
    const ordreNord = cfg.cageEst ? [...nord].reverse() : nord;
    if (cfg.cageEst) etaler(ordreNord, 0, cage.x0, Dn, yN0, D);
    else etaler(ordreNord, cage.x1, W, Dn, yN0, D);
    // couloir : il s'arrête à la dernière pièce du nord, qui prend la bande restante (porte en bout de couloir) ;
    // les pièces du sud doivent toutes garder au moins 1,15 m le long du couloir pour leur porte
    const couloir = raccourcirCouloir(ordreSud, ordreNord, cfg, W, Ds, yN0, cfg.raccourcir !== false);
    // WC dans une bande profonde : il garde 1,60 m de profondeur, un rangement prend le fond (WC de 1,5 m² au lieu de 3,5)
    const annexes: Salle[] = [];
    for (const x of ordreNord)
      if (x.type === "wc" && Math.abs(x.rect.y0 - yN0) < 1e-6 && D - yN0 > 2.9) {
        const yc = r2(yN0 + 1.6);
        annexes.push({ ...x, id: `${x.id}-rangement`, nom: "Rangement", type: "cellier", cible: r2((x.rect.x1 - x.rect.x0) * (D - yc)), min: 1, meubles: [], rect: { x0: x.rect.x0, x1: x.rect.x1, y0: yc, y1: D } });
        x.rect = { ...x.rect, y1: yc };
      }
    const degagement: Local = { id: `${prefixe}degagement`, nom: i === 0 ? "Dégagement" : "Palier", type: "degagement", rects: [couloir, cage] };
    const locaux: Local[] = [...ordreSud, ...ordreNord, ...annexes].map((s) => ({ id: s.id, nom: s.nom, type: s.type, rects: [s.rect], salle: s }));
    locaux.push(degagement);
    const typeDe = (id: string) => locaux.find((l) => l.id === id)?.type;
    // la pièce desservie par une cloison (côté d'ouverture de la porte)
    const servi = (a: string, b: string) => {
      const ta = typeDe(a), tb = typeDe(b);
      if (ta === "degagement") return b;
      if (tb === "degagement") return a;
      if (ta === "sejour" || ta === "entree" || ta === "sejour-cuisine") return b;
      return a;
    };
    const plan = construireMurs(locaux, niveauId, prefixe, ext, he, servi);
    const local: Projet = { ...projet, murs: plan.murs, portes: [], fenetres: [], pieces: [], dalles: [], mobilier: [] };
    // pièces
    for (const l of locaux) {
      const contour = l.rects.length === 1 ? rectPts(l.rects[0]) : simplifier(union(l.rects.map(rectPts))[0]?.contour ?? rectPts(l.rects[0]), 0.005).map((q) => ({ x: r2(q.x), y: r2(q.y) }));
      local.pieces.push({ id: l.id, niveauId, nom: l.nom, contour, materiauSol: sol(l.type) } satisfies Piece);
    }
    // portes : entrée (RDC), puis de proche en proche depuis le dégagement / la pièce d'accueil
    const INT = ["porte-battante-83", "porte-battante-73"];
    const relies = new Set<string>([degagement.id]);
    // V1.9 : boutique autonome, ouverte sur la rue par sa propre porte (aucune porte vers le logement)
    const autonomes = new Set<string>();
    for (const b of ordreSud.filter((s) => s.type === "boutique")) {
      const fb = plan.facades.filter((x) => x.local === b.id).sort((x, y) => Number(estSud(y.mur)) - Number(estSud(x.mur)) || y.span[1] - y.span[0] - (x.span[1] - x.span[0]))[0];
      if (fb && ajouterOuverture(local, "portes", fb.mur, fb.span, ["porte-entree-vitree-90", "porte-entree-pleine-90"], fb.span[0] + Math.min(1.0, (fb.span[1] - fb.span[0]) / 4), he, prefixe)) {
        relies.add(b.id);
        autonomes.add(b.id);
      }
    }
    if (i === 0) {
      const hub = [...ordreNord, ...ordreSud].find((s) => s.type === "entree") ?? ordreSud.find((s) => s.type.startsWith("sejour")) ?? ordreSud.find((s) => s.type !== "boutique") ?? ordreNord[0];
      const f = plan.facades.find((x) => x.local === hub.id && Math.abs(x.mur.debut.y - x.mur.fin.y) < 1e-6 && x.mur.debut.y <= hub.rect.y0 + 1e-6);
      const fa = f ?? plan.facades.find((x) => x.local === hub.id);
      if (fa) ajouterOuverture(local, "portes", fa.mur, fa.span, ["porte-entree-pleine-90", "porte-entree-pleine-100"], hub.type === "entree" ? "centre" : fa.span[0] + Math.min(1.2, (fa.span[1] - fa.span[0]) / 3), he, prefixe);
      else avertissements.push("Porte d'entrée : aucun mur extérieur disponible.");
    }
    for (let tour = 0; tour < locaux.length * 2; tour++) {
      let progres = false;
      for (const l of locaux) {
        if (relies.has(l.id)) continue;
        const candidats = plan.cloisons
          .filter((c) => (c.a === l.id && relies.has(c.b) && !autonomes.has(c.b)) || (c.b === l.id && relies.has(c.a) && !autonomes.has(c.a)))
          .map((c) => ({ c, autre: c.a === l.id ? c.b : c.a }))
          .sort((x, y) => score(typeDe(y.autre), l.type) - score(typeDe(x.autre), l.type));
        for (const { c } of candidats) {
          const L = longueurMur(c.mur);
          if (L < 1.0) continue;
          if (ajouterOuverture(local, "portes", c.mur, [0, L], l.type === "wc" ? ["porte-battante-73", "porte-battante-83"] : INT, "centre", he, prefixe)) {
            relies.add(l.id);
            progres = true;
            break;
          }
        }
      }
      if (!progres) break;
    }
    // la pièce d'accueil du RDC est reliée au dégagement par une porte (déjà faite si elle le touche)
    for (const l of locaux) if (!relies.has(l.id)) avertissements.push(`${niveaux[i].nom} : « ${l.nom} » n'a pas pu être reliée aux autres pièces.`);
    // balcon(s) : devant la plus grande chambre de la façade sud
    const balconIci = i > 0 && i <= p.balcons ? ordreSud.filter((s) => s.type === "chambre" && s.rect.y0 === 0 && s.rect.x1 - s.rect.x0 >= 2.4).sort((a, b) => b.cible - a.cible)[0] : undefined;
    // fenêtres (et porte-fenêtre du balcon)
    for (const l of locaux) {
      const types = l.salle ? FENETRES[l.salle.type] : undefined;
      if (!types) continue;
      const fac = plan.facades.filter((f) => f.local === l.id).sort((a, b) => b.span[1] - b.span[0] - (a.span[1] - a.span[0]));
      // façade sud d'abord (soleil), sauf pour les pièces d'eau
      fac.sort((a, b) => Number(estSud(b.mur)) - Number(estSud(a.mur)));
      types.forEach((liste, k) => {
        const ordre = k === 0 ? fac : [...fac.slice(1), fac[0]].filter(Boolean);
        for (const f of ordre) {
          if (k > 0 && f === fac[0] && f.span[1] - f.span[0] < 6.5) continue;
          if (balconIci && l.id === balconIci.id && k === 0 && estSud(f.mur)) {
            if (ajouterOuverture(local, "portes", f.mur, f.span, ["porte-fenetre-2v-140", "porte-fenetre-1v-90"], "centre", he, prefixe)) break;
          }
          if (ajouterOuverture(local, "fenetres", f.mur, f.span, liste, "centre", he, prefixe)) break;
        }
      });
    }
    // dalle : dallage au RDC, plancher aux étages (contour extérieur du niveau)
    const contourExt = union(locaux.flatMap((l) => l.rects.map((r) => rectPts({ x0: r.x0 - eExt / 2, x1: r.x1 + eExt / 2, y0: r.y0 - eExt / 2, y1: r.y1 + eExt / 2 }))))[0];
    if (contourExt) local.dalles.push({ id: `${prefixe}dalle`, niveauId, contour: simplifier(contourExt.contour, 0.005).map((q) => ({ x: r2(q.x), y: r2(q.y) })), epaisseur: i === 0 ? 0.2 : ed, materiau: "beton", usage: i === 0 ? "dallage" : "plancher" } satisfies Dalle);
    if (balconIci) {
      const r = balconIci.rect;
      local.dalles.push({ id: `${prefixe}balcon`, niveauId, contour: rectPts({ x0: r2(r.x0 + 0.3), x1: r2(r.x1 - 0.3), y0: r2(-eExt / 2 - 1.4), y1: r2(-eExt / 2) }), epaisseur: ed, materiau: "beton", usage: "balcon", pente: 1.5 });
    }
    // mobilier
    if (p.meuble) {
      const demandes = locaux.filter((l) => l.salle).map((l) => ({ piece: local.pieces.find((x) => x.id === l.id)!, type: l.salle!.type, meubles: l.salle!.meubles }));
      const m = meubler(local, demandes);
      local.mobilier = m.projet.mobilier.map((x) => ({ ...x, id: `${prefixe}${x.id}` })); // ids uniques entre niveaux
      if (m.nonPlaces.length) avertissements.push(`${niveaux[i].nom} : faute de place, non posé : ${m.nonPlaces.join(", ")}.`);
    }
    projet.murs.push(...local.murs);
    projet.portes.push(...local.portes);
    projet.fenetres.push(...local.fenetres);
    projet.pieces.push(...local.pieces);
    projet.dalles.push(...local.dalles);
    projet.mobilier.push(...local.mobilier);
    // escalier vers le niveau du dessus (le dernier étage monte à la terrasse si elle existe)
    if (i < N || p.terrasse) escaliers.push({ id: `esc-${i}`, niveauId, catalogueId: typeEsc.id, x: xEsc, y: yEsc, rotation: droit ? 0 : 90, largeur: escTest.largeur, sens: "droite", materiau: typeEsc.materiau, revetement: "carrelage", mainCourante: "droite" });
  }

  // --- terrasse accessible : édicule de l'escalier (cage + palier d'arrivée)
  if (p.terrasse) {
    const ed2: Local = { id: "nt-edicule", nom: "Édicule (escalier)", type: "degagement", rects: [{ ...cage, y0: Ds }] };
    // édicule léger (cloisons maçonnées de 10 cm) : il repose sur la dalle de toiture
    const plan = construireMurs([ed2], "niv-t", "nt-", CLOISON, 2.5, (a) => a);
    const local: Projet = { ...projet, murs: plan.murs, portes: [], fenetres: [] };
    const f = plan.facades.find((x) => estSud(x.mur)) ?? plan.facades[0];
    if (f) ajouterOuverture(local, "portes", f.mur, f.span, ["porte-battante-83"], "centre", 2.5, "nt-");
    projet.murs.push(...plan.murs);
    projet.portes.push(...local.portes);
    projet.pieces.push({ id: ed2.id, niveauId: "niv-t", nom: ed2.nom, contour: rectPts(ed2.rects[0]), materiauSol: sol("degagement") });
  }
  projet.escaliers = escaliers;
  projet.niveauActif = "niv-0";
  // V1.10 : patio (cour intérieure) entre les deux ailes du plan en U, aux faces intérieures des murs
  if (patio) {
    const pt = patio as Rect;
    const L = r2(pt.x1 - pt.x0 - eExt), P = r2(pt.y1 - pt.y0 - eExt / 2);
    if (L >= 2 && P >= 2) projet.annexes = [{ id: "patio-1", type: "patio", nom: "Patio", x: r2((pt.x0 + pt.x1) / 2), y: r2(pt.y0 + P / 2), largeur: L, profondeur: P, rotation: 0, attachee: true, cote: "sud" }];
  }
  let final = recalculerNiveaux(projet);
  // toiture
  final = { ...final, toiture: toitureDuProgramme(p) };
  // corrections (par niveau) + garde-corps obligatoires
  const c = corrigerPlan(final, options);
  final = c.projet;
  const angle = { sud: 0, est: 90, nord: 180, ouest: 270 }[p.sejour];
  final = tournerProjetV2(final, angle);
  const fin = finaliserV2(final, p, avertissements);
  const rapport = verifierPlan(fin, options);
  return { projet: fin, rapport, corrections: c.corrections, variante, nbVariantes: 3, avertissements, options, aireAxe: W * D };
}

/**
 * Couloir au plus court : il part de la cage d'escalier et s'arrête dès que toutes les pièces sont desservies.
 * La bande de couloir restante est donnée à la pièce du bout (au nord ou au sud), dont la porte s'ouvre alors
 * en bout de couloir. Pour cela, l'autre pièce du bout doit garder 1,15 m le long du couloir (place de sa
 * porte) ; au besoin on déplace d'un peu la cloison entre deux pièces voisines, sans dépasser les surfaces de
 * référence. Repère : distance à la cage (la cage est à l'ouest, ou à l'est si cfg.cageEst).
 */
function raccourcirCouloir(sud: Salle[], nord: Salle[], cfg: ConfigEtages, W: number, Ds: number, yN0: number, actif: boolean): Rect {
  const plein: Rect = { x0: 0, x1: W, y0: Ds, y1: yN0 };
  if (!actif || !sud.length || !nord.length) return plein;
  const PORTE = 1.15;
  // repère « distance à la cage »
  const d0 = (s: Salle) => (cfg.cageEst ? W - s.rect.x1 : s.rect.x0);
  const parDistance = (l: Salle[]) => [...l].sort((a, b) => d0(a) - d0(b));
  const S = parDistance(sud), Nn = parDistance(nord);
  const sBout = S[S.length - 1], nBout = Nn[Nn.length - 1];
  const regle = (x: Salle, largeur: number, D: number) => {
    const [mi, ma] = surfacesReference(x.type);
    const aire = largeur * D;
    return largeur >= COTE_MIN[x.type] - 1e-6 && aire >= mi * 0.95 && aire <= ma * 1.3 * ((x as Salle & { agrandir?: number }).agrandir ?? 1);
  };
  /** Déplace la limite (repère cage) entre une pièce et sa voisine côté cage ; false si une règle serait violée */
  const deplacer = (l: Salle[], x: Salle, nouvelle: number, D: number): boolean => {
    const i = l.indexOf(x);
    const voisin = l[i - 1];
    if (!voisin) return false;
    const fin = cfg.cageEst ? W - x.rect.x0 : x.rect.x1; // bout de la pièce (repère cage)
    const debutVoisin = d0(voisin);
    if (!regle(x, fin - nouvelle, D) || !regle(voisin, nouvelle - debutVoisin, D)) return false;
    const xr = r2(cfg.cageEst ? W - nouvelle : nouvelle);
    if (cfg.cageEst) {
      x.rect = { ...x.rect, x1: xr };
      voisin.rect = { ...voisin.rect, x0: xr };
    } else {
      x.rect = { ...x.rect, x0: xr };
      voisin.rect = { ...voisin.rect, x1: xr };
    }
    return true;
  };
  const Dsud = sBout.rect.y1 - Math.max(0, sBout.rect.y0);
  const Dnord = nBout.rect.y1 - nBout.rect.y0;
  const vers = (fin: number): Rect => (cfg.cageEst ? { x0: r2(W - fin), x1: W, y0: Ds, y1: yN0 } : { x0: 0, x1: r2(fin), y0: Ds, y1: yN0 });
  const gainMin = 1.0;
  // A) la pièce du bout au nord prend la bande ; B) celle du sud
  for (const cote of ["nord", "sud"] as const) {
    const [bout, autre, lb, la, Db, Da] = cote === "nord" ? [nBout, sBout, Nn, S, Dnord, Dsud] : [sBout, nBout, S, Nn, Dsud, Dnord];
    if (bout.type === "wc" || bout.type === "cellier") continue;
    if (W - d0(bout) < gainMin) continue;
    // l'autre pièce du bout doit longer le couloir sur 1,15 m : sinon on essaie de déplacer une cloison
    if (d0(bout) - d0(autre) < PORTE - 1e-6) {
      const ok = deplacer(la, autre, r2(d0(bout) - PORTE), Da) || deplacer(lb, bout, r2(d0(autre) + PORTE), Db);
      if (!ok) continue;
    }
    // toutes les autres pièces doivent aussi longer le couloir
    const fin = d0(bout);
    const tous = [...S, ...Nn].filter((x) => x !== bout);
    const finDe = (x: Salle) => (cfg.cageEst ? W - x.rect.x0 : x.rect.x1);
    // (une pièce étroite entièrement le long du couloir, comme un WC, garde toute sa longueur)
    if (!tous.every((x) => Math.min(fin, finDe(x)) - d0(x) >= Math.min(PORTE, finDe(x) - d0(x)) - 1e-6)) continue;
    if (W - fin < gainMin) continue;
    if (cote === "nord") bout.rect = { ...bout.rect, y0: Ds };
    else bout.rect = { ...bout.rect, y1: yN0 };
    return vers(fin);
  }
  return plein;
}

const rectPts = (r: Rect): Point[] => [
  { x: r2(r.x0), y: r2(r.y0) },
  { x: r2(r.x1), y: r2(r.y0) },
  { x: r2(r.x1), y: r2(r.y1) },
  { x: r2(r.x0), y: r2(r.y1) },
];
const estSud = (m: Mur) => Math.abs(m.debut.y - m.fin.y) < 1e-6 && m.fin.x > m.debut.x; // contour CCW : façade sud parcourue vers l'est

/** Préférence de liaison : couloir d'abord, séjour ensuite ; pas de sanitaires ouverts sur la cuisine */
function score(t: string | undefined, pour: string): number {
  if (t === "degagement") return 5;
  if (t === "entree") return 4;
  if (t === "sejour" || t === "sejour-cuisine") return pour === "wc" || pour === "salle-eau" ? 1 : 3;
  if (t === "cuisine") return pour === "wc" || pour === "salle-eau" ? -5 : 2;
  return 0;
}

/** Réglages de toiture tirés du programme */
export function toitureDuProgramme(p: ProgrammeNormalise): Projet["toiture"] {
  const R = regles(null);
  const t = p.toiture;
  if (!t) return undefined;
  const terrasse = t.type === "terrasse";
  const acrotereAcc = t.protection === "acrotere" ? R.gardeCorps.hauteurAcrotereAccessible : R.gardeCorps.hauteurAcrotereNonAccessible;
  return {
    type: t.type,
    materiau: t.couverture,
    pente: t.pente ?? (terrasse ? 1.5 : Math.max(R.toitures.penteDefaut, R.toitures.penteMinParCouverture[t.couverture] ?? 0)),
    debord: terrasse ? 0 : R.toitures.debord,
    acrotere: terrasse ? (t.accessible ? acrotereAcc : R.gardeCorps.hauteurAcrotereNonAccessible) : 0.3,
    faitage: "auto",
    basPente: "auto",
    accessible: t.accessible,
    charpente: "bois",
    fauxPlafond: true,
    gouttieres: true,
  };
}

/** Rotation du plan complet, éléments V2 compris (voir tournerProjet) */
function tournerProjetV2(projet: Projet, angle: number): Projet {
  if (!angle) return projet;
  const a = (angle * Math.PI) / 180;
  const c = Math.round(Math.cos(a));
  const s = Math.round(Math.sin(a));
  const rot = (q: Point): Point => ({ x: q.x * c - q.y * s, y: q.x * s + q.y * c });
  const pts = projet.murs.flatMap((m) => [m.debut, m.fin]).map(rot);
  const dx = -Math.min(...pts.map((q) => q.x));
  const dy = -Math.min(...pts.map((q) => q.y));
  const t = (q: Point): Point => {
    const r = rot(q);
    return { x: r2(r.x + dx), y: r2(r.y + dy) };
  };
  return {
    ...projet,
    murs: projet.murs.map((m) => ({ ...m, debut: t(m.debut), fin: t(m.fin) })),
    pieces: projet.pieces.map((x) => ({ ...x, contour: x.contour.map(t) })),
    dalles: projet.dalles.map((x) => ({ ...x, contour: x.contour.map(t) })),
    mobilier: projet.mobilier.map((m) => ({ ...m, ...t(m), rotation: (m.rotation + angle) % 360 })),
    escaliers: projet.escaliers.map((e) => ({ ...e, ...t(e), rotation: (e.rotation + angle) % 360 })),
    gardeCorps: projet.gardeCorps.map((g) => ({ ...g, points: g.points.map(t) })),
    luminaires: projet.luminaires.map((l) => ({ ...l, ...t(l), rotation: (l.rotation + angle) % 360 })),
    rampes: projet.rampes.map((r) => ({ ...r, debut: t(r.debut), fin: t(r.fin) })),
    ...(projet.annexes ? { annexes: projet.annexes.map((x) => ({ ...x, ...t(x), rotation: ((x.rotation ?? 0) + angle) % 360 })) } : {}),
  };
}

/**
 * Dernière étape commune (plain-pied et étages) : toiture, terrain en pente (et rampe d'accès),
 * éclairage automatique.
 */
export function finaliserV2(projet: Projet, p: ProgrammeNormalise, avertissements: string[]): Projet {
  let res = projet;
  if (p.toiture && !res.toiture) res = { ...res, toiture: toitureDuProgramme(p) };
  // terrain en pente : altitudes aux angles, centrées pour que le terrain naturel soit à −0,20 au pied du bâtiment
  if (p.penteTerrain > 0) {
    const t0 = terrainComplet(res);
    let alt = altitudesPourPente(t0, p.penteTerrain, t0.voie, 0);
    const xs = res.murs.map((m) => m.debut.x), ys = res.murs.map((m) => m.debut.y);
    const centre = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    const zc = altitudeTerrain(res, { ...t0, altitudes: alt }, centre);
    const dz = -0.2 - zc;
    alt = { so: r2(alt.so + dz), se: r2(alt.se + dz), ne: r2(alt.ne + dz), no: r2(alt.no + dz) };
    res = { ...res, terrain: { ...t0, altitudes: alt, altitudeTN: -0.2 } };
    // rampe d'accès PMR devant la porte d'entrée si la dénivelée dépasse le seuil
    const R = regles(res).pentes;
    const rdc = niveauRDC(res);
    const porte = res.portes.find((o) => /porte-entree/.test(o.typeId ?? "") && res.murs.some((m) => m.id === o.murId && m.niveauId === rdc.id));
    const mur = porte && res.murs.find((m) => m.id === porte.murId);
    if (porte && mur) {
      const vueRdc = { ...res, pieces: res.pieces.filter((x) => x.niveauId === rdc.id) };
      const cote = coteExterieur(vueRdc, mur);
      const u = directionMur(mur);
      const s = cote === "gauche" ? 1 : -1;
      const nrm = { x: -u.y * s, y: u.x * s };
      const c = pointSurMur(mur, porte.position);
      const t = terrainComplet(res);
      // la rampe longe la façade (le terrain y est le plus plat), du côté où le mur est le plus long
      const Lm = longueurMur(mur);
      const side = Lm - porte.position >= porte.position ? 1 : -1;
      const off = mur.epaisseur / 2 + 0.2 + 0.7;
      const debut = {
        x: r2(c.x + nrm.x * off + u.x * side * (porte.largeur / 2 + 0.6)),
        y: r2(c.y + nrm.y * off + u.y * side * (porte.largeur / 2 + 0.6)),
      };
      const zDevant = altitudeTerrain(res, t, { x: c.x + nrm.x * off, y: c.y + nrm.y * off });
      let L = longueurRampePMR(res, Math.abs(zDevant));
      let zFin = zDevant;
      for (let k = 0; k < 4; k++) {
        zFin = altitudeTerrain(res, t, { x: debut.x + u.x * side * L, y: debut.y + u.y * side * L });
        L = Math.max(1.5, longueurRampePMR(res, Math.abs(zFin)));
      }
      if (Math.abs(zFin) > R.seuilExterieur + 0.05) {
        if (L <= 18) {
          const fin = { x: r2(debut.x + u.x * side * L), y: r2(debut.y + u.y * side * L) };
          res = { ...res, rampes: [...res.rampes, { id: "rampe-entree", niveauId: rdc.id, type: "pmr", debut, fin, largeur: 1.4, zDebut: 0, zFin: r2(zFin), gardeCorps: Math.abs(zFin) > 0.4 }] };
          avertissements.push(`Terrain en pente : rampe d'accès PMR de ${L.toFixed(1).replace(".", ",")} m le long de la façade d'entrée (dénivelée ${Math.abs(zFin).toFixed(2).replace(".", ",")} m).`);
        } else avertissements.push(`Terrain en pente : dénivelée de ${Math.abs(zFin).toFixed(2).replace(".", ",")} m à l'entrée, prévoir des marches (rampe PMR trop longue).`);
      }
    }
  }
  // V1.9 : annexes (varangue, cuisine extérieure, guérite, citerne…), puis adaptation au climat chaud et humide
  if (p.annexes?.length) {
    const a = placerAnnexes(res, p.annexes, { varangue: p.varangue });
    res = a.projet;
    avertissements.push(...a.avertissements);
  }
  res = adapterAuClimat(res).projet;
  if (p.eclairage) res = placerEclairage(res).projet;
  return res;
}
