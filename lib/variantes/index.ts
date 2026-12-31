/**
 * variantes — V1.10 : VARIANTES VRAIMENT DIFFÉRENTES ET COMPARAISON (tout en code, sans IA)
 * ===========================================================================================
 * À partir du programme rendu par l'IA (et de la parcelle si elle est saisie), le générateur dessine des
 * FAMILLES de maisons différentes, pas seulement décalées :
 *   - « compacte »   : un rectangle (bande jour au sud, couloir, bande nuit au nord) ;
 *   - « L »          : une aile au sud, jardin abrité dans l'angle ;
 *   - « patio »      : plan en U, deux ailes autour d'une cour intérieure ;
 *   - « étage »      : R+1 (si la demande est de plain-pied) — moins d'emprise, plus de jardin ;
 *   - « plain-pied » : tout sur un niveau (si la demande est à étage) — sans escalier.
 * Chaque variante passe la vérification complète : seules celles SANS ERREUR (et dans la tolérance de surface
 * si une surface est demandée) sont proposées ; les autres sont écartées avec leur raison.
 * Les indicateurs (surface, emprise, circulations, coût, confort climatique, ventilation, stationnement,
 * jardin) et les points forts / points faibles sont calculés à partir des chiffres, sans IA.
 */

import type { Projet } from "../modele/schema";
import type { ProgrammeNormalise } from "../generateur/programme";
import { genererPlan, ProgrammeImpossible, type ResultatPlan } from "../generateur/generer";
import { concevoirSurParcelle, ParcelleTropPetite } from "../parcelle/implanter";
import { surParcelle, bilanImplantation } from "../parcelle/controles";
import { aireEmprise, empriseBatiment, nombreNiveaux } from "../parcelle/batiment";
import { amenagementsPlan } from "../parcelle/exterieurs";
import { aireAnneau } from "../geo/polygones";
import { contourAnnexe } from "../climat/annexes";
import { confortClimatique, ventilationParPiece } from "../climat";
import { verifierPlan } from "../verification/verifier";
import { analyser } from "../dossier/analyse";
import { calculerToiture } from "../dossier/toiture";
import { calculerStructure } from "../dossier/structure";
import { calculerAssainissement, calculerElectricite, calculerPlomberie } from "../dossier/reseaux";
import { calculerDevis, calculerMetre } from "../dossier/metre";
import { dateFr } from "../prix";
import { regles } from "../regles";

export const FAMILLES = ["compacte", "L", "patio", "etage", "plain-pied"] as const;
export type Famille = (typeof FAMILLES)[number];

export const NOMS_FAMILLES: Record<Famille, string> = {
  compacte: "Maison compacte",
  L: "Maison en L",
  patio: "Maison à patio",
  etage: "Maison à étage (R+1)",
  "plain-pied": "Maison de plain-pied",
};
export const DESCRIPTIONS_FAMILLES: Record<Famille, string> = {
  compacte: "Un seul volume rectangulaire : murs et toiture les plus courts, construction simple.",
  L: "Une aile prolonge la façade de jour : jardin abrité dans l'angle, séjour mieux séparé des chambres.",
  patio: "Deux ailes autour d'une cour intérieure : lumière et ventilation au cœur de la maison, intimité.",
  etage: "Les chambres à l'étage : emprise au sol réduite, plus de jardin, nuit séparée du jour.",
  "plain-pied": "Tout sur un niveau : aucun escalier, accessible, chantier plus simple.",
};

/** Une variante gardée dans le projet (onglet Variantes) */
export type Variante = {
  id: string;
  famille: Famille;
  nom: string;
  description: string;
  date: string; // AAAA-MM-JJTHH:MM
  favori: boolean;
  /** rang de la disposition dans la famille (« régénérer » passe à la suivante) */
  graine: number;
  projet: Projet;
  avertissements: string[];
};

export type Ecartee = { famille: Famille; nom: string; raison: string };

export type BaseParcelle = Pick<Projet, "terrain" | "regles">;

const r1 = (v: number) => Math.round(v * 10) / 10;
const f0 = (v: number) => Math.round(v).toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, " ");
const f1 = (v: number) => r1(v).toFixed(1).replace(".", ",");

// ============================================================================
// Génération
// ============================================================================

/** Les familles à essayer pour ce programme, la forme demandée d'abord */
export function famillesPour(p: ProgrammeNormalise): Famille[] {
  const propre: Famille = p.forme === "L" ? "L" : p.forme === "U" ? "patio" : "compacte";
  const autreNiveau: Famille = p.niveaux > 0 ? "plain-pied" : "etage";
  const toutes: Famille[] = [propre, ...(["compacte", "L", "patio"] as Famille[]).filter((x) => x !== propre), autreNiveau];
  // une boutique au rez-de-chaussée avec « logement à l'étage » : le plain-pied ne respecterait pas la demande
  if (autreNiveau === "plain-pied" && p.pieces.some((x) => x.type === "boutique")) return toutes.filter((x) => x !== "plain-pied");
  return toutes;
}

/** Le programme d'une famille (forme et nombre de niveaux) : le reste ne change pas */
export function programmeFamille(p: ProgrammeNormalise, famille: Famille, etage = false): ProgrammeNormalise {
  // repli : la forme ne tient pas de plain-pied (parcelle étroite) ; elle est essayée avec un étage
  if (etage && (famille === "L" || famille === "patio")) return { ...p, forme: famille === "L" ? "L" : "U", niveaux: Math.max(1, p.niveaux) };
  switch (famille) {
    case "compacte":
      return { ...p, forme: "rectangle" };
    case "L":
      return { ...p, forme: "L" };
    case "patio":
      // le patio : de plain-pied (les ailes à l'étage feraient de petites chambres en long)
      return { ...p, forme: "U", niveaux: 0, pieces: p.pieces.map((x) => ({ ...x, niveau: undefined })), balcons: 0, terrasse: false };
    case "etage":
      return { ...p, forme: "rectangle", niveaux: Math.max(1, p.niveaux) };
    case "plain-pied":
      return { ...p, forme: "rectangle", niveaux: 0, pieces: p.pieces.map((x) => ({ ...x, niveau: undefined })), balcons: 0, terrasse: false };
  }
}

/** Dessine une famille (sur la parcelle si elle existe) ; lève ProgrammeImpossible / ParcelleTropPetite */
export function dessinerFamille(p: ProgrammeNormalise, famille: Famille, graine: number, base?: BaseParcelle | null, etage = false): ResultatPlan {
  const pf = programmeFamille(p, famille, etage);
  return dessinerProgramme(pf, graine, base);
}

function dessinerProgramme(pf: ProgrammeNormalise, graine: number, base?: BaseParcelle | null): ResultatPlan {
  return base && surParcelle(base) ? concevoirSurParcelle(pf, base, graine, undefined, { solutions: false }) : genererPlan(pf, graine);
}

/**
 * Dessin d'une famille, avec un ajustement en code (toujours sans IA), noté dans les avertissements : sans
 * parcelle réelle, si seul le terrain supposé dans le programme empêche la forme (ex. plain-pied sur 15 × 20 m),
 * la variante est dessinée sans cette limite de terrain.
 */
export function dessinerFamilleAjustee(p: ProgrammeNormalise, famille: Famille, graine: number, base?: BaseParcelle | null, etage = false): ResultatPlan {
  let pf = programmeFamille(p, famille, etage);
  const notes: string[] = [];
  let r: ResultatPlan;
  try {
    r = dessinerProgramme(pf, graine, base);
  } catch (e) {
    if (!(e instanceof ProgrammeImpossible) || (base && surParcelle(base)) || !pf.terrain) throw e;
    notes.push(`Terrain supposé de ${pf.terrain.largeur} × ${pf.terrain.profondeur} m trop petit pour cette forme : variante dessinée sans limite de terrain (saisissez la parcelle pour vérifier).`);
    pf = { ...pf, terrain: undefined };
    r = dessinerProgramme(pf, graine, base);
  }
  // plain-pied rectangulaire hors tolérance : la répartition de la surface demandée repart de pièces plus petites
  // (le générateur redonne ensuite la surface au séjour et aux rangements) ; sans effet sur les plans à ailes
  for (const f of [0.9, 0.8]) {
    const c = r.rapport.surfaces?.cible;
    if (!c || c.dansTolerance || pf.niveaux > 0 || pf.forme !== "rectangle") break;
    const essai = { ...pf, pieces: pf.pieces.map((x) => ({ ...x, cible: Math.max(x.min, Math.round(x.cible * f * 10) / 10) })) };
    try {
      const r2 = dessinerProgramme({ ...essai, surfaceTotale: essai.pieces.reduce((t, x) => t + x.cible, 0) }, graine, base);
      if (r2.rapport.nbErreurs === 0 && r2.rapport.surfaces?.cible?.dansTolerance) r = r2;
    } catch {
      /* forme impossible avec ces surfaces : on garde le premier dessin */
    }
  }
  if (notes.length) r = { ...r, avertissements: [...(r.avertissements ?? []), ...notes] };
  return r;
}

/** Raison pour laquelle un résultat n'est pas proposé (null = proposable) */
export function raisonRejet(r: ResultatPlan, famille: Famille): string | null {
  if (r.rapport.nbErreurs > 0) {
    const e = r.rapport.problemes.find((x) => x.gravite === "erreur");
    return `${r.rapport.nbErreurs} erreur(s) à la vérification${e ? ` (${e.message.replace(/\.$/, "")})` : ""}`;
  }
  const c = r.rapport.surfaces?.cible;
  if (c && !c.dansTolerance) return `surface habitable hors tolérance (${c.ecart > 0 ? "+" : ""}${f1(c.ecart)} %)`;
  const n = nombreNiveaux(r.projet);
  if (famille === "etage" && n < 2) return "le règlement de la parcelle n'autorise pas d'étage";
  if (famille === "patio" && !(r.projet.annexes ?? []).some((a) => a.type === "patio")) return "trop peu de pièces pour entourer un patio";
  if (famille === "L" && !formeEnL(r.projet)) return "trop peu de pièces pour une aile";
  return null;
}

/** L'emprise du rez-de-chaussée a-t-elle plus de 4 angles (plan en L ou en U) ? */
function formeEnL(projet: Projet): boolean {
  const polys = empriseBatiment(projet);
  return polys.length === 1 && polys[0].length >= 6;
}

/** Nom affiché d'une variante (« Maison en L (R+1) » quand la forme a pris un étage) */
export function nomFamille(famille: Famille, projet: Projet): string {
  const n = nombreNiveaux(projet);
  return (famille === "L" || famille === "patio" || famille === "compacte") && n > 1 ? `${NOMS_FAMILLES[famille]} (R+${n - 1})` : NOMS_FAMILLES[famille];
}

/** Signature de forme (niveaux, emprise, dimensions) : deux variantes de même signature sont des doublons */
export function signature(projet: Projet): string {
  const polys = empriseBatiment(projet);
  const pts = polys.flat();
  if (!pts.length) return "vide";
  const L = Math.max(...pts.map((q) => q.x)) - Math.min(...pts.map((q) => q.x));
  const P = Math.max(...pts.map((q) => q.y)) - Math.min(...pts.map((q) => q.y));
  const [a, b] = [L, P].sort((x, y) => x - y);
  return `${nombreNiveaux(projet)}|${Math.round(aireEmprise(polys))}|${Math.round(a * 2)}x${Math.round(b * 2)}|${polys.length}:${pts.length}`;
}

const maintenant = () => new Date().toISOString().slice(0, 16);

/** Le projet gardé dans une variante : sans historique ni discussion ni variantes imbriquées */
function allege(projet: Projet): Projet {
  return { ...projet, variantes: undefined, journal: undefined, discussion: [], fond: undefined };
}

function creerVariante(famille: Famille, graine: number, r: ResultatPlan, nom: string): Variante {
  return {
    id: `var-${famille}-${graine}-${Math.random().toString(36).slice(2, 6)}`,
    famille,
    nom,
    description: DESCRIPTIONS_FAMILLES[famille],
    date: maintenant(),
    favori: false,
    graine,
    projet: allege({ ...r.projet, nom }),
    avertissements: r.avertissements,
  };
}

/**
 * Les variantes d'un même programme : 3 ou 4 familles différentes, chacune vérifiée.
 * `nomProjet` sert à nommer chaque variante (« Maison T3 — Maison en L »).
 */
export type OptionsVariantes = { base?: BaseParcelle | null; nomProjet?: string; max?: number };

/** Essaie une famille (plusieurs dispositions, puis avec un étage pour le L) : une variante ou la raison du rejet */
export function essayerFamille(p: ProgrammeNormalise, famille: Famille, vues: Set<string>, o: OptionsVariantes = {}): Variante | Ecartee {
  let raison = "";
  // de plain-pied d'abord ; une forme qui ne tient pas sur la parcelle est essayée avec un étage
  const essais: { graine: number; etage: boolean }[] = [0, 1, 2].map((graine) => ({ graine, etage: false }));
  if (p.niveaux === 0 && famille === "L") essais.push(...[0, 1].map((graine) => ({ graine, etage: true })));
  for (const { graine, etage } of essais) {
    let r: ResultatPlan;
    try {
      r = dessinerFamilleAjustee(p, famille, graine, o.base, etage);
    } catch (e) {
      if (e instanceof ProgrammeImpossible || e instanceof ParcelleTropPetite) {
        raison = e.message.replace(/\.\s*$/, "");
        if (!etage && essais.some((x) => x.etage)) continue;
        break;
      }
      throw e;
    }
    const rej = raisonRejet(r, famille);
    if (rej) {
      raison = rej;
      // surface très loin de la demande : les autres dispositions de la même forme n'y changeront rien
      if (Math.abs(r.rapport.surfaces?.cible?.ecart ?? 0) > 20 && !essais.some((x) => x.etage && !etage)) break;
      continue;
    }
    const sig = signature(r.projet);
    if (vues.has(sig)) {
      raison = "identique à une autre variante";
      continue;
    }
    vues.add(sig);
    return creerVariante(famille, graine + (etage ? 10 : 0), r, `${o.nomProjet ?? p.nom} — ${nomFamille(famille, r.projet)}`);
  }
  return { famille, nom: NOMS_FAMILLES[famille], raison: raison || "aucune disposition sans erreur" };
}

export const estVariante = (x: Variante | Ecartee): x is Variante => "projet" in x;

export function genererVariantesDistinctes(p: ProgrammeNormalise, o: OptionsVariantes = {}): { variantes: Variante[]; ecartees: Ecartee[] } {
  const variantes: Variante[] = [];
  const ecartees: Ecartee[] = [];
  const vues = new Set<string>();
  for (const famille of famillesPour(p)) {
    if (variantes.length >= (o.max ?? 4)) break;
    const r = essayerFamille(p, famille, vues, o);
    if (estVariante(r)) variantes.push(r);
    else ecartees.push(r);
  }
  return { variantes, ecartees };
}

/** Même chose, en rendant la main au navigateur entre deux familles (barre de progression) */
export async function genererVariantesProgressif(p: ProgrammeNormalise, o: OptionsVariantes, progres: (fait: number, total: number, nom: string) => void): Promise<{ variantes: Variante[]; ecartees: Ecartee[] }> {
  const variantes: Variante[] = [];
  const ecartees: Ecartee[] = [];
  const vues = new Set<string>();
  const familles = famillesPour(p);
  for (const [i, famille] of familles.entries()) {
    if (variantes.length >= (o.max ?? 4)) break;
    progres(i, familles.length, NOMS_FAMILLES[famille]);
    await new Promise((r) => setTimeout(r, 20));
    const r = essayerFamille(p, famille, vues, o);
    if (estVariante(r)) variantes.push(r);
    else ecartees.push(r);
  }
  progres(familles.length, familles.length, "");
  return { variantes, ecartees };
}

/**
 * « Régénérer » : une autre disposition de la même famille (graine suivante), différente de toutes les
 * variantes déjà gardées ; si la famille est épuisée, une famille pas encore proposée. Null si rien de neuf.
 */
export function regenererVariante(p: ProgrammeNormalise, actuelles: Variante[], cible: Variante, o: { base?: BaseParcelle | null; nomProjet?: string } = {}): Variante | null {
  const vues = new Set(actuelles.filter((v) => v.id !== cible.id).map((v) => signature(v.projet)));
  vues.add(signature(cible.projet));
  const essais: { famille: Famille; graine: number }[] = [];
  for (let k = 1; k <= 3; k++) essais.push({ famille: cible.famille, graine: cible.graine + k });
  for (const f of famillesPour(p)) if (!actuelles.some((v) => v.famille === f)) essais.push({ famille: f, graine: 0 });
  for (const e of essais) {
    let r: ResultatPlan;
    try {
      r = dessinerFamilleAjustee(p, e.famille, e.graine % 10, o.base, e.graine >= 10);
    } catch (err) {
      if (err instanceof ProgrammeImpossible || err instanceof ParcelleTropPetite) continue;
      throw err;
    }
    if (raisonRejet(r, e.famille)) continue;
    const sig = signature(r.projet);
    if (vues.has(sig)) continue;
    const memeFamille = actuelles.filter((v) => v.famille === e.famille && v.id !== cible.id).length;
    const nom = `${o.nomProjet ?? p.nom} — ${nomFamille(e.famille, r.projet)}${memeFamille ? ` (${memeFamille + 1})` : ""}`;
    return creerVariante(e.famille, e.graine, r, nom);
  }
  return null;
}

// ============================================================================
// Indicateurs (comparaison)
// ============================================================================

/** Devis rapide : la même chaîne de calcul que le dossier (métré puis devis), sans les planches */
export function devisRapide(projet: Projet) {
  const a = analyser(projet);
  const toit = calculerToiture(a);
  const st = calculerStructure(a, toit);
  const elec = calculerElectricite(a);
  const plomb = calculerPlomberie(a);
  const ass = calculerAssainissement(a, plomb);
  const metre = calculerMetre(a, st, toit, elec, plomb, ass);
  return calculerDevis(metre, a.reglages.prix, { sources: a.reglages.sourcesPrix, alerteMois: a.reglages.alertePrixMois, validiteMois: a.reglages.devisValiditeMois, indice: a.reglages.indice || "A" });
}

export type Indicateurs = {
  surfaceHabitable: number;
  ecartSurface: number | null; // % par rapport à la surface demandée
  emprise: number; // m² au sol (faces extérieures des murs du RDC)
  partCirculations: number; // %
  circulationsMax: number;
  nbPieces: number; // pièces hors dégagements et paliers
  nbChambres: number;
  niveaux: number;
  cout: number; // FCFA, imprévus compris
  coutM2: number;
  datePrix: string; // période des prix (« 19/12/2026 » ou « 01/2026 – 12/2026 »)
  sourcePrix: string;
  prixExemple: boolean;
  confort: number; // sur 100
  ventilationOui: number;
  ventilationTotal: number;
  stationnement: number | null; // places (null sans parcelle)
  jardin: number | null; // m² de jardin restant (null sans parcelle)
  surfaceParcelle: number | null;
  nbErreurs: number;
  nbAvertissements: number;
};

const cacheInd = new WeakMap<Projet, Indicateurs>();

export function indicateurs(projet: Projet): Indicateurs {
  const deja = cacheInd.get(projet);
  if (deja) return deja;
  const rapport = verifierPlan(projet);
  const s = rapport.surfaces;
  const devis = devisRapide(projet);
  const climat = rapport.climat ?? confortClimatique(projet);
  const vent = ventilationParPiece(projet);
  const pieces = projet.pieces.filter((x) => !/d[ée]gagement|palier|couloir|circulation|[ée]dicule/i.test(x.nom));
  const emprise = aireEmprise(empriseBatiment(projet));
  let stationnement: number | null = null;
  let jardin: number | null = null;
  let surfaceParcelle: number | null = null;
  const bi = surParcelle(projet) ? bilanImplantation(projet) : null;
  if (bi) {
    surfaceParcelle = bi.parcelle.surface;
    const am = amenagementsPlan(projet);
    stationnement = am.filter((a) => a.type === "stationnement").reduce((n, a) => n + (a.places ?? 1), 0);
    const dur = am.filter((a) => ["allee", "stationnement", "cour", "terrasse", "fosse", "puisard"].includes(a.type)).reduce((x, a) => x + aireAnneau(a.poly), 0);
    // les annexes construites (varangue, cuisine extérieure, guérite…) prennent du jardin ; le patio en reste un
    const annexes = (projet.annexes ?? []).filter((a) => a.type !== "patio").reduce((x, a) => x + aireAnneau(contourAnnexe(a)), 0);
    jardin = Math.max(0, bi.espacesLibres - dur - annexes);
  }
  const prix = devis.prix;
  const ind: Indicateurs = {
    surfaceHabitable: r1(s?.habitable ?? 0),
    ecartSurface: s?.cible ? r1(s.cible.ecart) : null,
    emprise: r1(emprise),
    partCirculations: r1(s?.partCirculations ?? 0),
    circulationsMax: regles(projet).surfaces.circulationsMax,
    nbPieces: pieces.length,
    nbChambres: projet.pieces.filter((x) => /^chambre/i.test(x.nom)).length,
    niveaux: nombreNiveaux(projet),
    cout: devis.totalGeneral,
    coutM2: s?.habitable ? Math.round(devis.totalGeneral / s.habitable) : 0,
    datePrix: prix.debut === prix.fin ? dateFr(prix.debut) : `${dateFr(prix.debut)} – ${dateFr(prix.fin)}`,
    sourcePrix: prix.sources.join(" ; "),
    prixExemple: prix.exemples.length > 0,
    confort: climat.score,
    ventilationOui: vent.filter((v) => v.traversante).length,
    ventilationTotal: vent.length,
    stationnement,
    jardin: jardin === null ? null : Math.round(jardin),
    surfaceParcelle,
    nbErreurs: rapport.nbErreurs,
    nbAvertissements: rapport.problemes.filter((x) => x.gravite === "avertissement").length,
  };
  cacheInd.set(projet, ind);
  return ind;
}

// ============================================================================
// Points forts et points faibles (en code, à partir des chiffres)
// ============================================================================

export type Appreciation = { forts: string[]; faibles: string[] };

/** Une ou deux lignes de points forts et de points faibles pour chaque variante, en comparant les chiffres */
export function appreciations(liste: { famille: Famille; ind: Indicateurs }[]): Appreciation[] {
  const n = liste.length;
  const vals = (k: (i: Indicateurs) => number | null) => liste.map((x) => k(x.ind)).filter((v): v is number => v !== null);
  const minDe = (k: (i: Indicateurs) => number | null) => Math.min(...vals(k));
  const maxDe = (k: (i: Indicateurs) => number | null) => Math.max(...vals(k));
  return liste.map(({ famille, ind }) => {
    const forts: { poids: number; texte: string }[] = [];
    const faibles: { poids: number; texte: string }[] = [];
    if (n > 1) {
      const cMin = minDe((i) => i.cout), cMax = maxDe((i) => i.cout);
      const ecartCout = cMax > 0 ? ((cMax - cMin) / cMax) * 100 : 0;
      if (ind.cout === cMin && ecartCout >= 2) forts.push({ poids: 10, texte: `La moins chère : ${f0(ind.cout)} FCFA, ${Math.round(ecartCout)} % de moins que la plus chère.` });
      if (ind.cout === cMax && ecartCout >= 2) faibles.push({ poids: 9, texte: `La plus chère : ${f0(ind.cout - cMin)} FCFA de plus que la moins chère.` });
      const conMax = maxDe((i) => i.confort), conMin = minDe((i) => i.confort);
      if (ind.confort === conMax && conMax - conMin >= 3) forts.push({ poids: 8, texte: `Meilleur confort climatique (${ind.confort}/100).` });
      if (ind.confort === conMin && conMax - conMin >= 3) faibles.push({ poids: 7, texte: `Confort climatique le plus faible (${ind.confort}/100, ${conMax - conMin} points de moins que la meilleure).` });
      const jardins = vals((i) => i.jardin);
      if (ind.jardin !== null && jardins.length > 1) {
        const jMax = Math.max(...jardins), jMin = Math.min(...jardins);
        if (ind.jardin === jMax && jMax - jMin >= 10) forts.push({ poids: 7, texte: `Le plus grand jardin : ${f0(ind.jardin)} m² restants.` });
        if (ind.jardin === jMin && jMax - jMin >= 10) faibles.push({ poids: 5, texte: `Le jardin le plus petit (${f0(ind.jardin)} m²).` });
      } else {
        const eMin = minDe((i) => i.emprise), eMax = maxDe((i) => i.emprise);
        if (ind.emprise === eMin && eMax - eMin >= 8) forts.push({ poids: 6, texte: `La plus petite emprise au sol (${f0(ind.emprise)} m²) : plus de place pour le jardin.` });
        if (ind.emprise === eMax && eMax - eMin >= 8) faibles.push({ poids: 4, texte: `La plus grande emprise au sol (${f0(ind.emprise)} m²).` });
      }
      const ciMin = minDe((i) => i.partCirculations);
      if (ind.partCirculations === ciMin && maxDe((i) => i.partCirculations) - ciMin >= 2) forts.push({ poids: 6, texte: `Couloirs les plus courts (${f1(ind.partCirculations)} % de circulations).` });
      const shMax = maxDe((i) => i.surfaceHabitable);
      if (ind.surfaceHabitable === shMax && shMax - minDe((i) => i.surfaceHabitable) >= 4) forts.push({ poids: 5, texte: `La plus grande surface habitable (${f1(ind.surfaceHabitable)} m²).` });
    }
    if (ind.partCirculations > ind.circulationsMax) faibles.push({ poids: 8, texte: `Trop de couloirs : ${f1(ind.partCirculations)} % de circulations (${ind.circulationsMax} % conseillés).` });
    if (ind.ventilationTotal && ind.ventilationOui < ind.ventilationTotal) faibles.push({ poids: 6, texte: `Ventilation traversante dans ${ind.ventilationOui} pièces sur ${ind.ventilationTotal}.` });
    else if (ind.ventilationTotal) forts.push({ poids: 3, texte: `Ventilation traversante dans toutes les pièces principales.` });
    if (ind.ecartSurface !== null && Math.abs(ind.ecartSurface) > 7) faibles.push({ poids: 3, texte: `Surface éloignée de la demande (${ind.ecartSurface > 0 ? "+" : ""}${f1(ind.ecartSurface)} %).` });
    // traits propres à la famille
    if (famille === "patio") forts.push({ poids: 4, texte: "Patio : lumière, ventilation et intimité au cœur de la maison." });
    if (famille === "patio") faibles.push({ poids: 2, texte: "Plus de façades, donc plus de murs et d'enduits à construire." });
    if (famille === "L") forts.push({ poids: 3, texte: "L'aile abrite un coin de jardin et sépare le séjour des chambres." });
    if (ind.niveaux > 1) faibles.push({ poids: 3, texte: "Un escalier à monter pour les chambres (moins pratique pour les personnes âgées)." });
    if (ind.niveaux === 1 && liste.some((x) => x.ind.niveaux > 1)) forts.push({ poids: 3, texte: "De plain-pied : aucun escalier, accessible à tous." });
    if (famille === "compacte") forts.push({ poids: 2, texte: "Volume simple : murs et toiture les plus courts à construire." });
    const tri = (l: { poids: number; texte: string }[]) => l.sort((a, b) => b.poids - a.poids).slice(0, 2).map((x) => x.texte);
    return { forts: tri(forts), faibles: tri(faibles) };
  });
}

/** Lignes du tableau de comparaison (libellé, puis une valeur par variante) */
export function tableauComparaison(liste: { nom: string; ind: Indicateurs }[]): string[][] {
  const parcelle = liste.some((x) => x.ind.surfaceParcelle !== null);
  const lignes: [string, (i: Indicateurs) => string][] = [
    ["Surface habitable", (i) => `${f1(i.surfaceHabitable)} m²${i.ecartSurface !== null ? ` (${i.ecartSurface > 0 ? "+" : ""}${f1(i.ecartSurface)} %)` : ""}`],
    ["Niveaux", (i) => (i.niveaux > 1 ? `R+${i.niveaux - 1}` : "plain-pied")],
    ["Emprise au sol", (i) => `${f0(i.emprise)} m²`],
    ["Part des circulations", (i) => `${f1(i.partCirculations)} %`],
    ["Nombre de pièces", (i) => `${i.nbPieces} (dont ${i.nbChambres} chambre${i.nbChambres > 1 ? "s" : ""})`],
    ["Coût estimé", (i) => `${f0(i.cout)} FCFA`],
    ["Coût au m² habitable", (i) => `${f0(i.coutM2)} FCFA/m²`],
    ["Confort climatique", (i) => `${i.confort}/100`],
    ["Ventilation traversante", (i) => `${i.ventilationOui}/${i.ventilationTotal} pièces`],
    ["Stationnement", (i) => (i.stationnement === null ? "— (pas de parcelle)" : `${i.stationnement} place${i.stationnement > 1 ? "s" : ""}`)],
    ["Jardin restant", (i) => (i.jardin === null ? "— (pas de parcelle)" : `${f0(i.jardin)} m²${i.surfaceParcelle ? ` (${Math.round((i.jardin / i.surfaceParcelle) * 100)} %)` : ""}`)],
    ["Vérification", (i) => (i.nbErreurs ? `${i.nbErreurs} erreur(s)` : `aucune erreur, ${i.nbAvertissements} conseil(s)`)],
  ];
  const res = [["", ...liste.map((x) => x.nom)], ...lignes.filter(([l]) => parcelle || (l !== "Stationnement" && l !== "Jardin restant")).map(([l, fn]) => [l, ...liste.map((x) => fn(x.ind))])];
  return res;
}

/** Source et date des prix utilisés (mention sous le tableau) */
export function mentionPrix(liste: Indicateurs[]): string {
  const sources = [...new Set(liste.flatMap((i) => i.sourcePrix.split(" ; ")).filter(Boolean))];
  const dates = [...new Set(liste.map((i) => i.datePrix))];
  const ex = liste.some((i) => i.prixExemple);
  return `Coût : devis rapide calculé sur le métré de chaque variante (imprévus de 10 % compris). Prix : ${sources.join(" ; ") || "bordereau du projet"}, ${dates.join(" / ")}${ex ? " — prix d'exemple à vérifier auprès d'entreprises locales" : ""}.`;
}
