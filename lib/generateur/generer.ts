/**
 * generer.ts — LE GÉNÉRATEUR DE PLANS (code déterministe, sans IA)
 * ================================================================
 *
 * Il transforme un PROGRAMME (liste de pièces et de surfaces, voir programme.ts) en plan complet.
 * Disposition « en bandes », classique pour une maison de plain-pied :
 *
 *        nord   ┌──────────┬──────┬──────────┬──────┐
 *               │ Chambre 1│ SdE  │ Chambre 2│ Bur. │   bande « nuit »
 *               ├────┬─────┴──────┴──────────┴──────┤
 *               │ WC │           couloir            │   (si au moins 2 pièces de nuit)
 *               ├────┴─────┬───────────────┬────────┤
 *               │  Entrée  │    Séjour     │Cuisine │   bande « jour » (façade du séjour)
 *        sud    └──────────┴───────────────┴────────┘
 *
 * Étapes : dimensions des bandes → murs extérieurs et cloisons → portes (entrée, couloir,
 * pièces voisines) → fenêtres sur les murs extérieurs → dalle → mobilier par règles (meubler.ts)
 * → vérificateur V1.3 et corrections automatiques → rotation selon l'orientation demandée.
 * Plusieurs VARIANTES (ordre des pièces, miroir, proportions) sont possibles sans nouvel appel à l'IA.
 */

import type { Mur, Ouverture, Piece, Point, Projet } from "../modele/schema";
import { DEFAUTS, epaisseurType, materiauStructure, typeFenetre, typeMur, typePorte } from "../catalogue";
import { projetVide } from "../modele/operations";
import { intervallesLibres, intersecter, placerDansIntervalles } from "../verification/outils";
import { corrigerPlan } from "../verification/corriger";
import { verifierPlan, type OptionsVerification, type Rapport } from "../verification/verifier";
import { meubler } from "./meubler";
import { finaliserV2, genererEtages } from "./etages";
import { regles } from "../regles";
import { normaliserProgramme, surfaceMaxRef, type Orientation, type PieceNormalisee, type Programme, type ProgrammeNormalise, type TypePiece } from "./programme";

export const NB_VARIANTES = 3;
const COULOIR = 1.2; // largeur du couloir (axe à axe)
const PAS = 0.05; // trame de 5 cm
const CLOISON = "cloison-parpaing-10";

const r2 = (v: number) => Math.round(v * 100) / 100;
const versTrame = (v: number) => Math.round(v / PAS) * PAS;
const auDessus = (v: number) => Math.ceil(v / PAS - 1e-9) * PAS;
const somme = (l: number[]) => l.reduce((s, x) => s + x, 0);

/** Le programme ne peut pas être dessiné (ex. : il ne tient pas sur le terrain) */
export class ProgrammeImpossible extends Error {}

export type ResultatPlan = {
  projet: Projet;
  rapport: Rapport;
  corrections: string[];
  variante: number;
  nbVariantes: number;
  avertissements: string[];
  /** options de vérification utilisées (pour revérifier après un changement) */
  options?: OptionsVerification;
  /** (interne) largeur × profondeur d'un niveau à l'axe des murs */
  aireAxe?: number;
  /** (interne) rang de la disposition essayée qui a été gardée (0 = celle de la variante demandée) */
  repli?: number;
};

type Salle = PieceNormalisee & { id: string; x0: number; x1: number; y0: number; y1: number };
type Config = { inverser: boolean; eauAuMilieu: boolean; dn: number; wcBoite: boolean; miroir?: boolean };

/** Côté minimal d'une pièce (m, d'axe à axe) */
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
const JOUR: TypePiece[] = ["sejour", "sejour-cuisine", "cuisine", "entree", "salon-reception", "boutique", "magasin"];
const ANGLES: Record<Orientation, number> = { sud: 0, est: 90, nord: 180, ouest: 270 };

/** Revêtement de sol selon la pièce */
function sol(type: TypePiece): string {
  if (type === "sejour" || type === "sejour-cuisine" || type === "entree" || type === "salon-reception" || type === "boutique") return "sol-carrelage-60x60";
  if (type === "salle-eau" || type === "wc" || type === "buanderie") return "sol-carrelage-30x30";
  return DEFAUTS.sol;
}

// ============================================================================
// Point d'entrée
// ============================================================================

/** Options de vérification : surfaces minimales en simple avertissement pour les petits programmes */
export function optionsProgramme(p: ProgrammeNormalise): OptionsVerification {
  return { surfaces: p.surfaceTotale < 45 || p.pieces.some((x) => (x.type === "chambre" && x.cible < 9) || (x.type.startsWith("sejour") && x.cible < 18)) ? "avertissement" : "erreur" };
}

/**
 * Dessine le plan d'un programme. `variante` (0, 1, 2…) change l'ordre et les proportions.
 * Lève ProgrammeImpossible si le programme ne peut pas être dessiné.
 */
export function genererPlan(programme: Programme | ProgrammeNormalise, variante = 0): ResultatPlan {
  const p = "surfaceTotale" in programme ? programme : normaliserProgramme(programme);
  const v = ((variante % NB_VARIANTES) + NB_VARIANTES) % NB_VARIANTES;
  const options = optionsProgramme(p);
  // V2 : bâtiment à étages (R+1, R+2…)
  // V1.10 : plan en L ou en U (patio) : générateur par bandes à ailes, aussi de plain-pied
  if (p.niveaux > 0 || p.forme !== "rectangle") return genererEtages(p, v, options);
  const cible = p.cible;
  if (!cible) return genererPlainPied(p, v, options);
  // surface demandée : les pièces sont agrandies ou réduites ensemble jusqu'à tomber dans la tolérance (sans IA)
  const R = regles(null).surfaces;
  const milieu = (R.tolerancePlus - R.toleranceMoins) / 2;
  const avecCible = (r: ResultatPlan): ResultatPlan => {
    const projet = { ...r.projet, cibleSurface: { valeur: cible.valeur, parNiveau: cible.parNiveau } };
    return { ...r, projet, rapport: verifierPlan(projet, options) };
  };
  const ecartDe = (r: ResultatPlan) => r.rapport.surfaces?.cible?.ecart ?? 0;
  // une disposition de repli (identique à une autre variante) n'est gardée que si elle est nettement meilleure
  const note = (r: ResultatPlan) => r.rapport.nbErreurs * 1000 + (r.rapport.surfaces?.cible?.dansTolerance ? 0 : 200) + (r.repli ? 50 : 0) + Math.abs(ecartDe(r) - milieu);
  const pr = redistribuerSurface(p, cible.valeur);
  // V1.10 : si la première répartition ne se dessine pas (pièces trop grandes pour la trame), on réduit un peu
  // toutes les pièces avant d'abandonner ; le recalage ci-dessous ramène ensuite vers la surface demandée
  let r: ResultatPlan | null = null;
  let k = 1;
  for (const f of [1, 0.92, 0.85]) {
    try {
      k = f;
      const pf: ProgrammeNormalise = f === 1 ? pr : { ...pr, pieces: pr.pieces.map((x) => ({ ...x, cible: Math.max(x.min, x.cible * f) })) };
      r = avecCible(genererPlainPied(pf, v, optionsProgramme(pf)));
      break;
    } catch (e) {
      if (!(e instanceof ProgrammeImpossible) || f === 0.85) throw e;
    }
  }
  if (!r) throw new ProgrammeImpossible("Le programme n'a pas pu être dessiné.");
  let meilleur = r;
  for (let essai = 0; essai < 5 && (Math.abs(ecartDe(r) - milieu) > 3 || r.repli); essai++) {
    const sh = r.rapport.surfaces?.habitable ?? 0;
    if (sh <= 0) break;
    k *= (cible.valeur * (1 + milieu / 100) + 3) / (sh + 3);
    const p2: ProgrammeNormalise = { ...pr, pieces: pr.pieces.map((x) => ({ ...x, cible: Math.max(x.min, x.cible * k) })) };
    try {
      r = avecCible(genererPlainPied(p2, v, optionsProgramme(p2)));
    } catch (e) {
      if (e instanceof ProgrammeImpossible) break;
      throw e;
    }
    if (note(r) < note(meilleur)) meilleur = r;
  }
  if (!meilleur.rapport.surfaces?.cible?.dansTolerance) meilleur.avertissements.push(`Surface habitable hors tolérance (écart ${ecartDe(meilleur) > 0 ? "+" : ""}${ecartDe(meilleur).toFixed(1).replace(".", ",")} %) : le programme ne remplit pas bien la surface demandée.`);
  return meilleur;
}

/**
 * V1.9 — Surface demandée plus grande que le programme : la différence va d'abord au séjour (et au salon),
 * puis à la cuisine, puis à un magasin (réserve) de 6 m² au plus, puis aux chambres. Jamais de pièce
 * polyvalente non demandée ; le recalage final (toutes les pièces ensemble) ne corrige plus que le reste.
 */
export function redistribuerSurface(p: ProgrammeNormalise, valeur: number): ProgrammeNormalise {
  const pieces = p.pieces.map((x) => ({ ...x }));
  let manque = valeur * 0.88 - somme(pieces.map((x) => x.cible)); // ≈ 12 % de circulations et de murs
  if (manque <= 1) return p;
  const agrandir = (types: TypePiece[], facteur: number) => {
    for (const x of pieces) {
      if (manque <= 0 || !types.includes(x.type)) continue;
      const ajout = Math.max(0, Math.min(manque, surfaceMaxRef(x.type) * facteur - x.cible));
      x.cible = r2(x.cible + ajout);
      manque -= ajout;
    }
  };
  agrandir(["sejour", "sejour-cuisine", "salon-reception"], 1.6);
  agrandir(["cuisine"], 1.6);
  if (manque >= 3 && !pieces.some((x) => x.type === "magasin" || x.type === "cellier")) {
    const s = r2(Math.min(6, manque));
    pieces.push({ type: "magasin", nom: "Magasin", cible: s, min: 3, meubles: [] });
    manque -= s;
  }
  agrandir(["chambre"], 1.4);
  return { ...p, pieces, surfaceTotale: somme(pieces.map((x) => x.cible)) };
}

/** Plan de plain-pied (essaie plusieurs dispositions jusqu'à un plan sans erreur) */
function genererPlainPied(p: ProgrammeNormalise, v: number, options: OptionsVerification): ResultatPlan {
  const bases: Config[] = [
    { inverser: false, eauAuMilieu: true, dn: 3.7, wcBoite: true },
    { inverser: true, eauAuMilieu: true, dn: 3.7, wcBoite: true },
    { inverser: false, eauAuMilieu: false, dn: 4.2, wcBoite: true, miroir: true },
  ];
  // la variante demandée d'abord, puis des solutions de repli
  const essais: Config[] = [bases[v], { ...bases[v], wcBoite: false }, ...bases.filter((_, i) => i !== v), { ...bases[v], dn: 3.3 }, { ...bases[v], dn: 4.5, wcBoite: false }];
  let meilleur: ResultatPlan | null = null;
  let impossible: ProgrammeImpossible | null = null;
  for (const [rang, cfg] of essais.entries()) {
    let r: ResultatPlan | null;
    try {
      r = construire(p, cfg, options, v);
      if (r) r.repli = rang > 1 ? rang : 0;
    } catch (e) {
      if (e instanceof ProgrammeImpossible) {
        impossible = e;
        continue;
      }
      throw e;
    }
    if (!r) continue;
    if (r.rapport.nbErreurs === 0) return r;
    if (!meilleur || r.rapport.nbErreurs < meilleur.rapport.nbErreurs) meilleur = r;
  }
  if (meilleur) return meilleur;
  throw impossible ?? new ProgrammeImpossible("Le programme n'a pas pu être dessiné (pièces trop nombreuses ou trop petites).");
}

/** Les variantes d'un même programme (sans IA) */
export function genererVariantes(programme: Programme | ProgrammeNormalise): ResultatPlan[] {
  return Array.from({ length: NB_VARIANTES }, (_, i) => genererPlan(programme, i));
}

// ============================================================================
// Construction d'une configuration
// ============================================================================

function construire(p: ProgrammeNormalise, cfg: Config, options: OptionsVerification, variante: number): ResultatPlan | null {
  const avertissements: string[] = [];
  let n = 0;
  const salles: Salle[] = p.pieces.map((x) => ({ ...x, meubles: [...x.meubles], id: `piece-${++n}`, x0: 0, x1: 0, y0: 0, y1: 0 }));
  const jour = salles.filter((s) => JOUR.includes(s.type));
  let nuit = salles.filter((s) => !JOUR.includes(s.type));
  const wcs = nuit.filter((s) => s.type === "wc");
  const couloir = nuit.length - wcs.length >= 2;
  let boite: Salle | null = couloir && cfg.wcBoite && wcs.length ? wcs[0] : null;
  if (boite) nuit = nuit.filter((s) => s !== boite);

  // --- entrée : façade du séjour, ou côté (gauche/droite de la façade)
  const angle = ANGLES[p.sejour];
  const coteEntree = p.entree ? relatif(p.entree, angle) : "sud";
  const hub = jour.find((s) => s.type === "entree") ?? jour.find((s) => s.type.startsWith("sejour"))!;
  // V1.9 : boutique autonome (porte sur la rue, aucune porte vers le logement)
  const estBoutique = (s: Salle) => s.type === "boutique";

  // --- ordre des pièces de jour : entrée, séjour, cuisine
  const ordreJour = [...jour].sort((a, b) => rangJour(a) - rangJour(b));
  // --- ordre des pièces de nuit
  const chambres = nuit.filter((s) => s.type === "chambre").sort((a, b) => b.cible - a.cible);
  const eau = nuit.filter((s) => s.type === "salle-eau");
  const autres = nuit.filter((s) => s.type !== "chambre" && s.type !== "salle-eau");
  let ordreNuit: Salle[];
  if (cfg.eauAuMilieu) {
    ordreNuit = [];
    const e = [...eau];
    chambres.forEach((c, i) => {
      ordreNuit.push(c);
      if ((i === 0 || i === 2) && e.length) ordreNuit.push(e.shift()!);
    });
    ordreNuit.push(...e, ...autres);
  } else ordreNuit = [...eau, ...autres, ...chambres];
  if (cfg.inverser) {
    ordreJour.reverse();
    ordreNuit.reverse();
  }
  // entrée sur un côté : la pièce d'accueil va à ce bout
  if (coteEntree === "ouest" || coteEntree === "est" || coteEntree === "nord") {
    const i = ordreJour.indexOf(hub);
    ordreJour.splice(i, 1);
    if (coteEntree === "est") ordreJour.push(hub);
    else ordreJour.unshift(hub);
    if (coteEntree === "nord") avertissements.push("Entrée demandée à l'opposé du séjour : elle est placée sur le côté du bâtiment.");
  }

  // --- dimensions
  const sJ = somme(ordreJour.map((s) => s.cible));
  let sN = somme(ordreNuit.map((s) => s.cible));
  const habitable = ordreNuit.some((s) => s.type === "chambre" || s.type === "bureau");
  const dnCible = ordreNuit.length ? (habitable ? cfg.dn : cfg.eauAuMilieu ? 2.2 : 2.6) : 0;
  const total = sJ + sN + (boite?.cible ?? 0);
  let W = Math.max(
    ordreNuit.length ? sN / dnCible : 0,
    sJ / 6.5,
    somme(ordreJour.map((s) => COTE_MIN[s.type])),
    somme(ordreNuit.map((s) => COTE_MIN[s.type])),
    Math.sqrt(total) * 0.8,
    3.6,
  );
  // terrain : largeur disponible le long de la façade
  const eExt = epaisseurType(typeMur(p.murExterieur ?? DEFAUTS.mur)!);
  const tourne = angle === 90 || angle === 270;
  const terrainL = p.terrain ? (tourne ? p.terrain.profondeur : p.terrain.largeur) - eExt : Infinity;
  const terrainP = p.terrain ? (tourne ? p.terrain.largeur : p.terrain.profondeur) - eExt : Infinity;
  if (W > terrainL) W = terrainL;
  W = Math.min(auDessus(W), Math.floor(terrainL / PAS) * PAS);

  let Dn = 0;
  let Ds = 0;
  for (let essai = 0; essai < 40; essai++) {
    Dn = ordreNuit.length ? auDessus(Math.max(sN / W, ...ordreNuit.map((s) => COTE_MIN[s.type]), habitable ? 3.0 : 1.9)) : 0;
    Ds = auDessus(Math.max(sJ / W, ...ordreJour.map((s) => COTE_MIN[s.type]), 3.2));
    // petit programme : une bande de nuit trop grande reçoit un rangement
    if (ordreNuit.length && !habitable && W * Dn - sN > 2.5 && !ordreNuit.some((s) => s.nom === "Rangement")) {
      const r: Salle = { type: "cellier", nom: "Rangement", cible: W * Dn - sN, min: 1.5, meubles: [], id: `piece-${++n}`, x0: 0, x1: 0, y0: 0, y1: 0 };
      if (cfg.inverser) ordreNuit.unshift(r);
      else ordreNuit.push(r);
      sN += r.cible;
    }
    if (repartir(ordreJour, W, Ds) && repartir(ordreNuit, W, Dn)) break;
    if (W + 0.5 > terrainL) throw new ProgrammeImpossible(impossible(p, terrainL + eExt, terrainP + eExt, tourne));
    W = auDessus(W + 0.5);
    if (essai === 39) return null;
  }
  const yN0 = r2(Ds + (couloir ? COULOIR : 0));
  const D = ordreNuit.length ? r2(yN0 + Dn) : Ds;
  if (D > terrainP + 1e-6) throw new ProgrammeImpossible(impossible(p, terrainL + eExt, terrainP + eExt, tourne));
  for (const s of ordreJour) Object.assign(s, { y0: 0, y1: Ds });
  for (const s of ordreNuit) Object.assign(s, { y0: yN0, y1: D });

  // --- WC dans le couloir, au bout où la chambre est assez large
  let boiteOuest = true;
  if (boite) {
    const wcW = Math.max(1.3, auDessus(boite.cible / COULOIR));
    const premier = ordreNuit[0];
    const dernier = ordreNuit[ordreNuit.length - 1];
    const assez = (s: Salle) => s.x1 - s.x0 >= wcW + 1.35;
    const hubLibre = (ouest: boolean) => (ouest ? hub.x1 - Math.max(hub.x0, wcW) : Math.min(hub.x1, W - wcW) - hub.x0) >= 1.4;
    if (assez(premier) && hubLibre(true)) boiteOuest = true;
    else if (assez(dernier) && hubLibre(false)) boiteOuest = false;
    else return null; // pas de place : configuration suivante (WC dans la bande de nuit)
    Object.assign(boite, boiteOuest ? { x0: 0, x1: wcW } : { x0: r2(W - wcW), x1: W }, { y0: Ds, y1: yN0 });
  }

  // ==========================================================================
  // Murs et pièces
  // ==========================================================================
  const projet: Projet = { ...projetVide(), nom: p.nom };
  let nm = 0;
  const mur = (a: Point, b: Point, typeId: string): Mur => {
    const t = typeMur(typeId)!;
    const m: Mur = { id: `mur-${++nm}`, niveauId: "niv-0", debut: { x: r2(a.x), y: r2(a.y) }, fin: { x: r2(b.x), y: r2(b.y) }, epaisseur: epaisseurType(t), hauteur: 2.7, materiau: materiauStructure(t), typeId };
    projet.murs.push(m);
    return m;
  };
  const ext = p.murExterieur ?? DEFAUTS.mur;
  // contour dans le sens inverse des aiguilles d'une montre : la face droite est l'extérieur
  const sud = mur({ x: 0, y: 0 }, { x: W, y: 0 }, ext);
  const est = mur({ x: W, y: 0 }, { x: W, y: D }, ext);
  const nord = mur({ x: W, y: D }, { x: 0, y: D }, ext);
  const ouest = mur({ x: 0, y: D }, { x: 0, y: 0 }, ext);
  let murCouloirSud: Mur | null = null;
  let murCouloirNord: Mur | null = null;
  let murJourNuit: Mur | null = null;
  // le sens des cloisons fixe le côté d'ouverture des portes (côté gauche) : vers la pièce desservie
  if (couloir) {
    murCouloirSud = mur({ x: W, y: Ds }, { x: 0, y: Ds }, CLOISON);
    murCouloirNord = mur({ x: 0, y: yN0 }, { x: W, y: yN0 }, CLOISON);
  } else if (ordreNuit.length) {
    // sans chambre (studio) : les portes s'ouvrent vers le séjour, la petite salle d'eau garde sa place
    murJourNuit = habitable ? mur({ x: 0, y: Ds }, { x: W, y: Ds }, CLOISON) : mur({ x: W, y: Ds }, { x: 0, y: Ds }, CLOISON);
  }
  const verticales = new Map<string, Mur>(); // « gauche|droite » → cloison entre deux pièces
  const cloisonsBande = (bande: Salle[], y0: number, y1: number) => {
    for (let i = 0; i < bande.length - 1; i++) verticales.set(`${bande[i].id}|${bande[i + 1].id}`, mur({ x: bande[i].x1, y: y0 }, { x: bande[i].x1, y: y1 }, CLOISON));
  };
  cloisonsBande(ordreJour, 0, Ds);
  if (ordreNuit.length) cloisonsBande(ordreNuit, yN0, D);
  let murBoite: Mur | null = null;
  // porte du WC ouverte vers le couloir : la cuvette garde sa place dans ce petit local
  if (boite) murBoite = boiteOuest ? mur({ x: boite.x1, y: yN0 }, { x: boite.x1, y: Ds }, CLOISON) : mur({ x: boite.x0, y: Ds }, { x: boite.x0, y: yN0 }, CLOISON);

  const rect = (s: { x0: number; x1: number; y0: number; y1: number }): Point[] => [
    { x: r2(s.x0), y: r2(s.y0) },
    { x: r2(s.x1), y: r2(s.y0) },
    { x: r2(s.x1), y: r2(s.y1) },
    { x: r2(s.x0), y: r2(s.y1) },
  ];
  const piece = (s: Salle): Piece => ({ id: s.id, niveauId: "niv-0", nom: s.nom, contour: rect(s), materiauSol: sol(s.type) });
  const toutes = [...ordreJour, ...ordreNuit, ...(boite ? [boite] : [])];
  projet.pieces = toutes.map(piece);
  const xc0 = boite && boiteOuest ? boite.x1 : 0;
  const xc1 = boite && !boiteOuest ? boite.x0 : W;
  const idCouloir = `piece-${++n}`;
  if (couloir) projet.pieces.push({ id: idCouloir, niveauId: "niv-0", nom: "Dégagement", contour: rect({ x0: xc0, x1: xc1, y0: Ds, y1: yN0 }), materiauSol: "sol-carrelage-60x60" });

  // ==========================================================================
  // Portes
  // ==========================================================================
  let no = 0;
  /** Portion d'un mur entre deux abscisses x (murs horizontaux) ou ordonnées y (verticaux) */
  const portion = (m: Mur, a: number, b: number): [number, number] => {
    const horizontal = Math.abs(m.fin.y - m.debut.y) < 1e-6;
    const d0 = horizontal ? m.debut.x : m.debut.y;
    const sens = (horizontal ? m.fin.x - m.debut.x : m.fin.y - m.debut.y) > 0 ? 1 : -1;
    const u = (sens * (a - d0));
    const w = (sens * (b - d0));
    return [Math.min(u, w), Math.max(u, w)];
  };
  const ouverture = (famille: "portes" | "fenetres", m: Mur, span: [number, number], types: string[], prefere: number | "centre"): boolean => {
    for (const typeId of types) {
      const t = famille === "portes" ? typePorte(typeId) : typeFenetre(typeId);
      if (!t) continue;
      const libres = intersecter(intervallesLibres(projet, m), [span]);
      const pref = prefere === "centre" ? (span[0] + span[1]) / 2 : prefere;
      const pos = placerDansIntervalles(libres, t.largeur, pref);
      if (pos === null) continue;
      const allege = famille === "portes" ? 0 : (t as { allege: number }).allege;
      const o: Ouverture = {
        id: `${famille === "portes" ? "porte" : "fenetre"}-${++no}`,
        murId: m.id,
        position: pos,
        largeur: t.largeur,
        hauteur: Math.min(t.hauteur, 2.7 - allege - 0.05),
        allege,
        materiau: t.materiau as Ouverture["materiau"],
        typeId,
      };
      projet[famille].push(o);
      return true;
    }
    return false;
  };
  const porte = (m: Mur, span: [number, number], types: string[], pref: number | "centre") => ouverture("portes", m, span, types, pref);
  const INT = ["porte-battante-83", "porte-battante-73"];

  // 1. porte d'entrée
  const entreeTypes = ["porte-entree-pleine-90", "porte-entree-pleine-100"];
  let ok = false;
  if (coteEntree === "ouest" && ordreJour[0] === hub) ok = porte(ouest, portion(ouest, 0, Ds), entreeTypes, "centre");
  else if (coteEntree === "est" && ordreJour.at(-1) === hub) ok = porte(est, portion(est, 0, Ds), entreeTypes, "centre");
  else if (coteEntree === "nord") ok = porte(ordreJour[0] === hub ? ouest : est, ordreJour[0] === hub ? portion(ouest, 0, Ds) : portion(est, 0, Ds), entreeTypes, "centre");
  if (!ok) {
    const s = portion(sud, hub.x0, hub.x1);
    ok = porte(sud, s, entreeTypes, hub.type === "entree" ? "centre" : s[0] + Math.min(1.2, (s[1] - s[0]) / 3));
  }
  if (!ok) return null;
  for (const b of ordreJour.filter(estBoutique)) {
    const sb = portion(sud, b.x0, b.x1);
    if (!porte(sud, sb, ["porte-entree-vitree-90", "porte-entree-pleine-90"], sb[0] + Math.min(1.0, (sb[1] - sb[0]) / 4))) return null;
  }

  const relies = new Set<string>([hub.id, ...ordreJour.filter(estBoutique).map((b) => b.id)]);
  // 2. pièces de jour entre elles (à partir de la pièce d'accueil)
  for (let k = 0; k < ordreJour.length; k++) {
    for (let i = 0; i < ordreJour.length - 1; i++) {
      const a = ordreJour[i];
      const b = ordreJour[i + 1];
      if (relies.has(a.id) === relies.has(b.id) || estBoutique(a) || estBoutique(b)) continue;
      // l'entrée ne dessert pas directement la cuisine si le séjour est entre les deux
      const m = verticales.get(`${a.id}|${b.id}`)!;
      if (porte(m, portion(m, 0, Ds), INT, "centre")) {
        relies.add(a.id);
        relies.add(b.id);
      }
    }
  }
  // 3. couloir
  if (couloir) {
    const candidats = [hub, ...ordreJour.filter((s) => s.type.startsWith("sejour")), ...ordreJour].filter((s) => relies.has(s.id) && !estBoutique(s));
    let relieCouloir = false;
    for (const s of candidats) {
      const a = Math.max(s.x0, xc0);
      const b = Math.min(s.x1, xc1);
      if (b - a < 1.1) continue;
      if (porte(murCouloirSud!, portion(murCouloirSud!, a, b), INT, "centre")) {
        relieCouloir = true;
        break;
      }
    }
    if (!relieCouloir) return null;
    relies.add(idCouloir);
    for (const s of ordreNuit) {
      const a = Math.max(s.x0, xc0);
      const b = Math.min(s.x1, xc1);
      const span = portion(murCouloirNord!, a, b);
      // près d'un angle de la pièce : le lit trouve plus facilement un mur plein
      if (b - a < 0.9 || !porte(murCouloirNord!, span, INT, span[0] + 0.6)) return null;
      relies.add(s.id);
    }
    if (boite && murBoite) {
      if (!porte(murBoite, portion(murBoite, Ds, yN0), ["porte-battante-73", "porte-battante-83"], "centre")) return null;
      relies.add(boite.id);
    }
  } else if (murJourNuit) {
    for (const s of ordreNuit) {
      // vers la pièce de jour qui la touche le plus (de préférence le séjour)
      const voisines = ordreJour
        .map((j) => ({ j, a: Math.max(s.x0, j.x0), b: Math.min(s.x1, j.x1) }))
        .filter((x) => x.b - x.a >= 1.1 && relies.has(x.j.id) && !estBoutique(x.j))
        .sort((x, y) => Number(y.j.type.startsWith("sejour")) - Number(x.j.type.startsWith("sejour")) || y.b - y.a - (x.b - x.a));
      if (!voisines.some((x) => porte(murJourNuit!, portion(murJourNuit!, x.a, x.b), INT, "centre"))) return null;
      relies.add(s.id);
    }
  }
  // pièces de jour encore isolées : par le couloir
  for (const s of ordreJour) {
    if (relies.has(s.id)) continue;
    if (!couloir) return null;
    const a = Math.max(s.x0, xc0);
    const b = Math.min(s.x1, xc1);
    if (b - a < 1.1 || !porte(murCouloirSud!, portion(murCouloirSud!, a, b), INT, "centre")) return null;
    relies.add(s.id);
  }

  // ==========================================================================
  // Fenêtres (murs extérieurs seulement)
  // ==========================================================================
  const fenetre = (m: Mur, span: [number, number], types: string[]) => ouverture("fenetres", m, span, types, "centre");
  /** Murs extérieurs d'une pièce, avec la portion qui la borde */
  const facades = (s: Salle): [Mur, [number, number]][] => {
    const res: [Mur, [number, number]][] = [];
    if (s.y0 === 0) res.push([sud, portion(sud, s.x0, s.x1)]);
    if (Math.abs(s.y1 - D) < 1e-6) res.push([nord, portion(nord, s.x0, s.x1)]);
    if (s.x0 === 0) res.push([ouest, portion(ouest, s.y0, s.y1)]);
    if (Math.abs(s.x1 - W) < 1e-6) res.push([est, portion(est, s.y0, s.y1)]);
    return res;
  };
  const TYPES_FENETRES: Partial<Record<TypePiece, string[][]>> = {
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
  for (const s of toutes) {
    const listes = TYPES_FENETRES[s.type];
    if (!listes) continue;
    const murs = facades(s);
    listes.forEach((types, i) => {
      // 1re fenêtre sur la façade principale, 2e sur une autre façade (ou la même si elle est longue)
      const ordre = i === 0 ? murs : [...murs.slice(1), murs[0]].filter(Boolean);
      for (const [m, span] of ordre) {
        if (i > 0 && m === murs[0]?.[0] && span[1] - span[0] < 6.5) continue;
        if (fenetre(m, span, types)) break;
      }
    });
  }

  // dalle sous le bâtiment
  const e2 = eExt / 2;
  projet.dalles = [{ id: "dalle-1", niveauId: "niv-0", contour: rect({ x0: -e2, x1: W + e2, y0: -e2, y1: D + e2 }), epaisseur: 0.2, materiau: "beton" }];

  // ==========================================================================
  // Mobilier, vérification, rotation
  // ==========================================================================
  let resultat: Projet = projet;
  if (p.meuble) {
    const m = meubler(
      projet,
      toutes.map((s) => ({ piece: projet.pieces.find((x) => x.id === s.id)!, type: s.type, meubles: s.meubles })),
    );
    resultat = m.projet;
    if (m.nonPlaces.length) avertissements.push(`Faute de place, non posé : ${m.nonPlaces.join(", ")}.`);
  }
  // passages : on retire au besoin les meubles les moins utiles
  resultat = degagerPassages(resultat, options, avertissements);
  const c = corrigerPlan(resultat, options);
  // variante « miroir » (sauf si l'entrée est imposée sur un côté)
  const miroir = cfg.miroir && (coteEntree === "sud" || !p.entree) ? miroirProjet(c.projet, W) : c.projet;
  const final = finaliserV2(tournerProjet(miroir, angle), p, avertissements);
  const rapport = verifierPlan(final, options);
  return { projet: final, rapport, corrections: c.corrections, variante, nbVariantes: NB_VARIANTES, avertissements };
}

/** Ordre des pièces de jour : boutique (au bout, sur la rue), entrée, salon de réception, séjour, cuisine */
function rangJour(s: Salle): number {
  return s.type === "boutique" ? -1 : s.type === "entree" ? 0 : s.type === "salon-reception" ? 0.5 : s.type === "cuisine" ? 2 : s.type === "magasin" ? 3 : 1;
}

/** Direction d'une façade, vue dans le repère du plan « séjour au sud » */
function relatif(o: Orientation, angle: number): Orientation {
  const vers = (ANGLES[o] - angle + 360) % 360;
  return (Object.keys(ANGLES) as Orientation[]).find((k) => ANGLES[k] === vers) ?? "sud";
}

function impossible(p: ProgrammeNormalise, L: number, P: number, tourne: boolean): string {
  const [a, b] = tourne ? [P, L] : [L, P];
  return `Les ${Math.round(p.surfaceTotale)} m² de pièces demandés ne tiennent pas sur le terrain de ${r2(a)} × ${r2(b)} m (plain-pied). Réduisez les surfaces ou le nombre de pièces.`;
}

/** Répartit les pièces d'une bande sur la largeur W ; false si elles ne tiennent pas */
function repartir(salles: Salle[], W: number, D: number): boolean {
  if (!salles.length) return true;
  const mins = salles.map((s) => Math.max(COTE_MIN[s.type], s.min / D));
  let w = salles.map((s, i) => Math.max(mins[i], s.cible / D));
  const total = somme(w);
  if (total > W + 1e-9) {
    const marge = somme(w.map((x, i) => x - mins[i]));
    const exces = total - W;
    if (marge < exces - 1e-9) return false;
    w = w.map((x, i) => x - ((x - mins[i]) * exces) / marge);
  } else if (total < W) {
    const poids = salles.map((s) => (s.type === "wc" || s.type === "cellier" ? 0.15 : ["salle-eau", "dressing", "buanderie", "entree"].includes(s.type) ? 0.4 : 1));
    const ps = somme(poids.map((q, i) => q * w[i]));
    const surplus = W - total;
    w = w.map((x, i) => x + (surplus * poids[i] * x) / ps);
  }
  let x = 0;
  salles.forEach((s, i) => {
    const fin = i === salles.length - 1 ? W : versTrame(x + w[i]);
    s.x0 = r2(x);
    s.x1 = r2(fin);
    x = fin;
  });
  return salles.every((s) => s.x1 - s.x0 >= COTE_MIN[s.type] - 0.051);
}

/** Retire des meubles secondaires tant qu'un passage de 90 cm est bloqué */
function degagerPassages(projet: Projet, options: OptionsVerification, avertissements: string[]): Projet {
  const SECONDAIRES = /^(table-basse|fauteuil|commode|chaise|buffet|chevet|table-|armoire|canape|bureau|meuble-tv)/;
  let p = projet;
  for (let k = 0; k < 12; k++) {
    const r = verifierPlan(p, { ...options, surfaces: "non" });
    const pb = r.problemes.find((x) => x.code === "passages" && x.gravite === "erreur");
    if (!pb) return p;
    const pieceId = pb.elements.find((e) => e.famille === "pieces")?.id;
    const contour = p.pieces.find((x) => x.id === pieceId)?.contour;
    const dans = (m: Projet["mobilier"][number]) => {
      if (!contour) return true;
      const xs = contour.map((q) => q.x);
      const ys = contour.map((q) => q.y);
      return m.x > Math.min(...xs) && m.x < Math.max(...xs) && m.y > Math.min(...ys) && m.y < Math.max(...ys);
    };
    const victime = [...p.mobilier].reverse().find((m) => dans(m) && SECONDAIRES.test(m.catalogueId));
    if (!victime) return p;
    avertissements.push(`Meuble retiré pour garder 90 cm de passage : ${victime.catalogueId}.`);
    p = { ...p, mobilier: p.mobilier.filter((m) => m !== victime) };
  }
  return p;
}

/**
 * Symétrie gauche-droite (x → W − x). Les murs sont retournés (début ↔ fin) pour garder le contour
 * extérieur dans le sens inverse des aiguilles d'une montre et le côté d'ouverture des portes.
 */
export function miroirProjet(projet: Projet, W: number): Projet {
  const s = (q: Point): Point => ({ x: r2(W - q.x), y: q.y });
  const longueurs = new Map(projet.murs.map((m) => [m.id, Math.hypot(m.fin.x - m.debut.x, m.fin.y - m.debut.y)]));
  const ouv = (o: Ouverture): Ouverture => ({ ...o, position: r2((longueurs.get(o.murId) ?? 0) - o.position) });
  return {
    ...projet,
    murs: projet.murs.map((m) => ({ ...m, debut: s(m.fin), fin: s(m.debut) })),
    portes: projet.portes.map(ouv),
    fenetres: projet.fenetres.map(ouv),
    pieces: projet.pieces.map((x) => ({ ...x, contour: x.contour.map(s).reverse() })),
    dalles: projet.dalles.map((x) => ({ ...x, contour: x.contour.map(s).reverse() })),
    mobilier: projet.mobilier.map((m) => ({ ...m, ...s(m), rotation: (360 - m.rotation) % 360 })),
    cotes: projet.cotes.map((x) => ({ ...x, debut: s(x.fin), fin: s(x.debut) })),
    textes: projet.textes.map((x) => ({ ...x, position: s(x.position) })),
    ...(projet.annexes ? { annexes: projet.annexes.map((a) => ({ ...a, ...s(a), rotation: (180 - (a.rotation ?? 0) + 360) % 360 })) } : {}),
  };
}

/** Tourne tout le plan (0, 90, 180 ou 270°), puis le ramène à l'origine */
export function tournerProjet(projet: Projet, angle: number): Projet {
  if (!angle) return projet;
  const a = (angle * Math.PI) / 180;
  const c = Math.round(Math.cos(a));
  const s = Math.round(Math.sin(a));
  const rot = (q: Point): Point => ({ x: q.x * c - q.y * s, y: q.x * s + q.y * c });
  const pts = [...projet.murs.flatMap((m) => [m.debut, m.fin])].map(rot);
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
    mobilier: projet.mobilier.map((m) => {
      const q = t(m);
      return { ...m, x: q.x, y: q.y, rotation: (m.rotation + angle) % 360 };
    }),
    cotes: projet.cotes.map((x) => ({ ...x, debut: t(x.debut), fin: t(x.fin) })),
    textes: projet.textes.map((x) => ({ ...x, position: t(x.position) })),
    escaliers: (projet.escaliers ?? []).map((e) => ({ ...e, ...t(e), rotation: (e.rotation + angle) % 360 })),
    gardeCorps: (projet.gardeCorps ?? []).map((g) => ({ ...g, points: g.points.map(t) })),
    luminaires: (projet.luminaires ?? []).map((l) => ({ ...l, ...t(l), rotation: (l.rotation + angle) % 360 })),
    rampes: (projet.rampes ?? []).map((r) => ({ ...r, debut: t(r.debut), fin: t(r.fin) })),
    toitures: (projet.toitures ?? []).map((z) => ({ ...z, zone: z.zone.map(t) })),
    ...(projet.annexes ? { annexes: projet.annexes.map((a) => ({ ...a, ...t(a), rotation: ((a.rotation ?? 0) + angle) % 360 })) } : {}),
  };
}
