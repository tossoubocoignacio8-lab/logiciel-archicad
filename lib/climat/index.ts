/**
 * climat — CONFORT EN CLIMAT CHAUD ET HUMIDE (V1.9)
 * ==================================================
 * Analyse un projet selon les principes du climat tropical humide (sud du Bénin) :
 *
 *   1. VENTILATION TRAVERSANTE : chaque pièce principale (chambres, séjour, salon, cuisine, bureau)
 *      a-t-elle des ouvertures sur deux façades (opposées de préférence) — ou, à défaut, une porte à
 *      imposte ventilée vers un dégagement lui-même ouvert sur une autre façade ?
 *   2. PROTECTION SOLAIRE : près de l'équateur, le soleil de midi est haut (les débords de toiture
 *      protègent le nord et le sud) ; ce sont les façades EST et OUEST qui reçoivent le soleil bas
 *      du matin et du soir. On limite les grandes baies à l'est et à l'ouest et on les protège
 *      (brise-soleil, claustras, auvents).
 *   3. PLUIE : débords de toiture généreux, gouttières et descentes, sol fini surélevé, trottoir
 *      périphérique en pente.
 *   4. TOITURE EN TÔLE : faux plafond, isolation et ventilation des combles.
 *
 * Toutes les valeurs viennent du groupe de règles « climat » (catalogue/regles-construction.json),
 * valeurs par défaut — à vérifier, modifiables projet par projet.
 *
 * Orientation : le haut du plan (+y) fait l'angle `repereDe(projet).nord` avec le nord vrai.
 * Azimut réel d'une direction du plan = azimut dans le plan − nord (0 = nord, 90 = est, sens horaire).
 */

import type { Mur, Ouverture, Piece, Point, Projet } from "../modele/schema";
import { directionMur, longueurMur, pointSurMur } from "../modele/geometrie";
import { regles, type Regles } from "../regles";
import { repereDe } from "../vues/mesures";
import { typeFenetre, typePorte } from "../catalogue";
import { piecesDeChaqueCote } from "../verification/outils";
import { genrePiece, liaisonsPieces } from "../verification/verifier";
import { calculerToitures, reglagesToiture } from "../toitures";
import { niveauRDC } from "../niveaux";
import { contourAnnexe } from "./annexes";
import { pointDansPolygone } from "../modele/geometrie";
import villesJSON from "../../catalogue/villes.json";

// ---------------------------------------------------------------------------
// Villes et orientation
// ---------------------------------------------------------------------------

export type Ville = { id: string; nom: string; pays: string; latitude: number; longitude: number; fuseau: number; zone: string; climat: string };
export const VILLES: Ville[] = villesJSON.villes;
export const VILLE_DEFAUT: Ville = VILLES.find((v) => v.id === villesJSON.defaut) ?? VILLES[0];
export const villeDe = (projet: Pick<Projet, "climat">): Ville => VILLES.find((v) => v.id === projet.climat?.ville) ?? VILLE_DEFAUT;

export type Facade = "nord" | "est" | "sud" | "ouest";
export const NOMS_FACADES: Record<Facade, string> = { nord: "Nord", est: "Est", sud: "Sud", ouest: "Ouest" };

const norm360 = (a: number) => ((a % 360) + 360) % 360;
/** Écart d'angle (0 à 180°) */
export const ecartAngle = (a: number, b: number) => {
  const d = Math.abs(norm360(a) - norm360(b));
  return d > 180 ? 360 - d : d;
};
export function facadeDeAzimut(az: number): Facade {
  const a = norm360(az);
  return a >= 315 || a < 45 ? "nord" : a < 135 ? "est" : a < 225 ? "sud" : "ouest";
}
/** Nom de la direction d'un azimut, sur 8 secteurs (« Sud-Ouest ») */
export function directionTexte(az: number): string {
  const noms = ["Nord", "Nord-Est", "Est", "Sud-Est", "Sud", "Sud-Ouest", "Ouest", "Nord-Ouest"];
  return noms[Math.round(norm360(az) / 45) % 8];
}

/** Azimut réel (° depuis le nord, sens horaire) d'un vecteur du plan */
export function azimutReel(projet: Projet, v: Point): number {
  const azPlan = (Math.atan2(v.x, v.y) * 180) / Math.PI;
  return norm360(azPlan - repereDe(projet).nord);
}

// ---------------------------------------------------------------------------
// Ouvertures extérieures
// ---------------------------------------------------------------------------

export type OuvertureExt = {
  o: Ouverture;
  famille: "portes" | "fenetres";
  mur: Mur;
  piece: Piece;
  /** azimut réel de la normale extérieure */
  azimut: number;
  facade: Facade;
  /** vitrée (fenêtre, baie, porte-fenêtre) ; un claustra ventile sans vitrage */
  vitree: boolean;
  claustra: boolean;
  /** compte pour la ventilation (fenêtre ouvrante, claustra, porte-fenêtre ; pas une porte d'entrée pleine) */
  ventile: boolean;
};

const estPorteFenetre = (o: Ouverture) => /^porte-fenetre|baie/.test(o.typeId ?? "");

/** Toutes les ouvertures percées dans un mur extérieur, avec leur orientation réelle */
export function ouverturesExterieures(projet: Projet): OuvertureExt[] {
  const murs = new Map(projet.murs.map((m) => [m.id, m]));
  const res: OuvertureExt[] = [];
  const traiter = (o: Ouverture, famille: "portes" | "fenetres") => {
    const mur = murs.get(o.murId);
    if (!mur) return;
    const c = piecesDeChaqueCote(projet, mur, o.position);
    const piece = c.gauche && !c.droite ? c.gauche : c.droite && !c.gauche ? c.droite : null;
    if (!piece) return;
    const u = directionMur(mur);
    // normale vers l'extérieur : côté sans pièce (gauche = (-uy, ux))
    const n = c.gauche ? { x: u.y, y: -u.x } : { x: -u.y, y: u.x };
    const azimut = azimutReel(projet, n);
    const tf = famille === "fenetres" ? typeFenetre(o.typeId) : undefined;
    const claustra = tf?.fonctionnement === "claustra";
    const toit = tf?.fonctionnement === "toit";
    if (toit) return;
    const pf = famille === "portes" && (estPorteFenetre(o) || (typePorte(o.typeId)?.vitrage ?? 0) >= 0.6);
    const fixe = tf?.fonctionnement === "fixe";
    res.push({
      o,
      famille,
      mur,
      piece,
      azimut,
      facade: facadeDeAzimut(azimut),
      vitree: famille === "fenetres" ? !claustra : pf,
      claustra,
      ventile: famille === "fenetres" ? !fixe : pf,
    });
  };
  for (const f of projet.fenetres) traiter(f, "fenetres");
  for (const p of projet.portes) traiter(p, "portes");
  return res;
}

// ---------------------------------------------------------------------------
// 1. Ventilation traversante
// ---------------------------------------------------------------------------

export type NiveauVentilation = "facades-opposees" | "facades-angle" | "par-degagement" | "non";
export const TEXTE_VENTILATION: Record<NiveauVentilation, string> = {
  "facades-opposees": "oui — ouvertures sur deux façades opposées",
  "facades-angle": "oui — ouvertures sur deux façades en angle",
  "par-degagement": "oui — par la porte à imposte ventilée et le dégagement",
  non: "non",
};
export type VentilationPiece = {
  piece: Piece;
  niveau: NiveauVentilation;
  traversante: boolean;
  facades: Facade[];
  /** une ouverture face au vent dominant (± 45°) ou sous le vent (opposée) */
  dansAxeVent: boolean;
  conseil?: string;
};

/** Pièces principales (où l'on vit et dort) */
export function estPiecePrincipale(nom: string): boolean {
  const g = genrePiece(nom);
  if (g === "chambre" || g === "sejour" || g === "cuisine") return true;
  return /bureau|reception/.test(nom.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
}
const estImposte = (o: Ouverture) => /imposte/.test(o.typeId ?? "");

export function ventilationParPiece(projet: Projet, R: Regles = regles(projet)): VentilationPiece[] {
  const ext = ouverturesExterieures(projet);
  const liaisons = liaisonsPieces(projet);
  const parPiece = new Map<string, OuvertureExt[]>();
  for (const e of ext) if (e.ventile) parPiece.set(e.piece.id, [...(parPiece.get(e.piece.id) ?? []), e]);
  const porteParId = new Map(projet.portes.map((p) => [p.id, p]));
  const vent = R.climat.ventsDominants;
  const res: VentilationPiece[] = [];
  for (const piece of projet.pieces) {
    if (!estPiecePrincipale(piece.nom)) continue;
    // pièce ouverte sur une autre sans porte (séjour-cuisine, salon ouvert) : l'air passe librement
    const groupe = new Set([piece.id]);
    for (const l of liaisons) {
      if (l.porteId || l.b === "exterieur") continue;
      if (l.a === piece.id) groupe.add(l.b);
      else if (l.b === piece.id) groupe.add(l.a);
    }
    const ouv = [...groupe].flatMap((id) => parPiece.get(id) ?? []);
    const az = ouv.map((o) => o.azimut);
    let maxEcart = 0;
    for (let i = 0; i < az.length; i++) for (let j = i + 1; j < az.length; j++) maxEcart = Math.max(maxEcart, ecartAngle(az[i], az[j]));
    let niveau: NiveauVentilation = "non";
    if (az.length >= 2 && maxEcart >= 135) niveau = "facades-opposees";
    else if (az.length >= 2 && maxEcart >= 60) niveau = "facades-angle";
    else if (az.length >= 1) {
      // porte à imposte vers un dégagement (ou une pièce) ouvert sur une autre façade
      for (const l of liaisons) {
        if (!l.porteId || l.b === "exterieur") continue;
        const autre = l.a === piece.id ? l.b : l.b === piece.id ? l.a : null;
        const porte = porteParId.get(l.porteId);
        if (!autre || !porte || !estImposte(porte)) continue;
        const ouvAutre = (parPiece.get(autre) ?? []).concat(ext.filter((e) => e.piece.id === autre && e.claustra && !e.ventile));
        if (ouvAutre.some((o) => az.every((a) => ecartAngle(a, o.azimut) >= 60))) {
          niveau = "par-degagement";
          break;
        }
      }
    }
    const facades = [...new Set(ouv.map((o) => o.facade))];
    const dansAxeVent = niveau !== "non" && az.some((a) => ecartAngle(a, vent) <= 45 || ecartAngle(a, vent + 180) <= 45);
    const conseil =
      niveau === "non"
        ? az.length
          ? `Ajoutez une ouverture sur une autre façade de « ${piece.nom} », ou une porte à imposte ventilée vers un dégagement ouvert sur l'extérieur.`
          : `« ${piece.nom} » n'a aucune ouverture extérieure ouvrante.`
        : undefined;
    res.push({ piece, niveau, traversante: niveau !== "non", facades, dansAxeVent, conseil });
  }
  return res;
}

// ---------------------------------------------------------------------------
// 2. Protection solaire
// ---------------------------------------------------------------------------

export type BilanSoleil = {
  surfaceVitree: number;
  surfaceEstOuest: number;
  partEstOuest: number; // %
  baiesTropLarges: OuvertureExt[];
  nonProtegees: OuvertureExt[];
  protegees: number;
  aProteger: number;
};
/** Une ouverture est-elle protégée du soleil bas (brise-soleil, claustra, volets, ou varangue devant) ? */
function protegee(projet: Projet, e: OuvertureExt): boolean {
  if (e.claustra) return true;
  if (e.o.pareSoleil === "brise-soleil" || e.o.pareSoleil === "claustra") return true;
  const prot = e.o.protection ?? typeFenetre(e.o.typeId)?.protection;
  if (prot === "volets" || prot === "volet-roulant") return true;
  // sous une varangue : le point situé 0,5 m devant la fenêtre est couvert
  const c = pointSurMur(e.mur, e.o.position);
  const u = directionMur(e.mur);
  const az = (e.azimut + repereDe(projet).nord) * (Math.PI / 180);
  void u;
  const devant = { x: c.x + Math.sin(az) * (e.mur.epaisseur / 2 + 0.5), y: c.y + Math.cos(az) * (e.mur.epaisseur / 2 + 0.5) };
  return (projet.annexes ?? []).some((a) => a.type === "varangue" && pointDansPolygone(devant, contourAnnexe(a)));
}
export function bilanSoleil(projet: Projet, R: Regles = regles(projet)): BilanSoleil {
  const ext = ouverturesExterieures(projet).filter((e) => e.vitree || e.claustra);
  const vitrees = ext.filter((e) => e.vitree);
  const surf = (e: OuvertureExt) => e.o.largeur * e.o.hauteur;
  const eo = vitrees.filter((e) => e.facade === "est" || e.facade === "ouest");
  const surfaceVitree = vitrees.reduce((s, e) => s + surf(e), 0);
  const surfaceEstOuest = eo.reduce((s, e) => s + surf(e), 0);
  const baiesTropLarges = eo.filter((e) => e.o.largeur > R.climat.largeurMaxBaieEstOuest + 1e-6);
  // petites fenêtres hautes (soufflets, ≤ 60 cm) : protection facultative
  const aProteger = eo.filter((e) => e.o.largeur > 0.65);
  const nonProtegees = aProteger.filter((e) => !protegee(projet, e));
  return {
    surfaceVitree,
    surfaceEstOuest,
    partEstOuest: surfaceVitree > 0 ? (100 * surfaceEstOuest) / surfaceVitree : 0,
    baiesTropLarges,
    nonProtegees,
    protegees: aProteger.length - nonProtegees.length,
    aProteger: aProteger.length,
  };
}

// ---------------------------------------------------------------------------
// 3. Pluie et toiture
// ---------------------------------------------------------------------------

export type BilanPluie = {
  enPente: boolean;
  debord: number;
  debordConseille: number;
  gouttieres: boolean;
  descentes: number;
  descentesConseillees: number;
  /** les descentes posées suffisent : assez nombreuses, ou d'un diamètre suffisant pour leur part de toiture */
  descentesSuffisantes: boolean;
  surfaceToiture: number;
  sectionConseillee: number; // cm² par descente
  diametreConseille: number; // mm
  surelevation: number;
  surelevationConseillee: number;
  trottoir: boolean;
  tole: boolean;
  fauxPlafond: boolean;
  isolation: boolean;
  ventilationCombles: boolean;
  debitPointe: number; // L/s pour l'averse de calcul
};
export function bilanPluie(projet: Projet, R: Regles = regles(projet)): BilanPluie {
  const t = projet.murs.length ? reglagesToiture(projet) : projet.toiture;
  let parties: ReturnType<typeof calculerToitures> = [];
  try {
    parties = projet.murs.length ? calculerToitures(projet) : [];
  } catch {
    parties = [];
  }
  const enPente = t ? t.type !== "terrasse" : true;
  const surfaceToiture = parties.reduce((s, p) => s + p.surfaceProjetee, 0);
  const descentes = parties.reduce((s, p) => s + p.descentes.length, 0);
  const C = R.climat;
  const descentesConseillees = Math.max(surfaceToiture > 0 ? 2 : 0, Math.ceil(surfaceToiture / Math.max(1, C.surfaceToitureParDescente)));
  const sectionConseillee = descentes > 0 ? (surfaceToiture * C.sectionDescenteParM2) / descentes : surfaceToiture * C.sectionDescenteParM2;
  const diametreCalcule = Math.sqrt((4 * sectionConseillee) / Math.PI) * 10; // mm
  const diametreConseille = [80, 100, 125, 160, 200].find((d) => d >= diametreCalcule) ?? 200;
  const diametreMin = Math.min(...parties.flatMap((p) => p.descentes.map((d) => d.diametre)), 999);
  const descentesSuffisantes = !enPente || descentes >= descentesConseillees || (descentes >= 2 && diametreMin >= diametreCalcule);
  const rdc = projet.niveaux.length ? niveauRDC(projet) : undefined;
  const tn = projet.terrain?.altitudeTN ?? R.niveaux.altitudeTerrainNaturel;
  const tole = !!t && enPente && /tole|bac/.test(t.materiau);
  return {
    enPente,
    debord: t?.debord ?? 0,
    debordConseille: C.debordToiture,
    gouttieres: t ? t.gouttieres !== false : false,
    descentes,
    descentesConseillees,
    descentesSuffisantes,
    surfaceToiture,
    sectionConseillee,
    diametreConseille,
    surelevation: (rdc?.altitude ?? 0) - tn,
    surelevationConseillee: C.surelevationSol,
    trottoir: projet.climat?.trottoir !== false,
    tole,
    fauxPlafond: !!t?.fauxPlafond,
    isolation: t?.isolation ?? C.isolationSousTole >= 1,
    ventilationCombles: t?.ventilationCombles ?? C.ventilationCombles >= 1,
    debitPointe: (surfaceToiture * C.intensitePluie) / 3600,
  };
}

// ---------------------------------------------------------------------------
// 4. Score « Confort climatique »
// ---------------------------------------------------------------------------

export type PartieScore = { nom: string; points: number; max: number; explication: string };
export type ConfortClimatique = {
  score: number; // sur 100
  appreciation: "très bon" | "bon" | "moyen" | "à améliorer";
  parties: PartieScore[];
  conseils: string[];
  ventilation: VentilationPiece[];
  soleil: BilanSoleil;
  pluie: BilanPluie;
  ville: Ville;
  ventsDominants: number;
};

const arrondi = (v: number) => Math.round(v * 10) / 10;
const virgule = (v: number, d = 1) => v.toFixed(d).replace(".", ",");

export function confortClimatique(projet: Projet): ConfortClimatique {
  const R = regles(projet);
  const C = R.climat;
  const ventilation = ventilationParPiece(projet, R);
  const soleil = bilanSoleil(projet, R);
  const pluie = bilanPluie(projet, R);
  const conseils: string[] = [];

  // Ventilation : 40 points
  const valeur: Record<NiveauVentilation, number> = { "facades-opposees": 1, "facades-angle": 0.85, "par-degagement": 0.75, non: 0 };
  const ptsV = ventilation.length ? (40 * ventilation.reduce((s, v) => s + valeur[v.niveau], 0)) / ventilation.length : 40;
  const nbOk = ventilation.filter((v) => v.traversante).length;
  for (const v of ventilation) if (v.conseil) conseils.push(v.conseil);
  const enAxe = ventilation.filter((v) => v.dansAxeVent).length;
  if (ventilation.length && enAxe < nbOk) conseils.push(`Vents dominants du ${directionTexte(C.ventsDominants)} (à vérifier) : orientez de préférence les ouvertures face au vent et à l'opposé.`);

  // Protection solaire : 35 points
  const partMax = C.partOuverturesEstOuestMax;
  const ptsBaies = soleil.surfaceVitree > 0 ? 12 * Math.max(0, Math.min(1, 1 - (soleil.partEstOuest - partMax) / Math.max(1, 100 - partMax))) - Math.min(6, 2 * soleil.baiesTropLarges.length) : 12;
  const ptsProt = soleil.aProteger ? (8 * soleil.protegees) / soleil.aProteger : 8;
  const ptsDebord = pluie.enPente ? 7 * Math.min(1, pluie.debord / Math.max(0.01, C.debordToiture)) : 4;
  const ptsTole = pluie.tole ? (pluie.fauxPlafond ? 3 : 0) + (pluie.isolation ? 3 : 0) + (pluie.ventilationCombles ? 2 : 0) : 8;
  const ptsS = Math.max(0, ptsBaies) + ptsProt + ptsDebord + ptsTole;
  if (soleil.partEstOuest > partMax + 1e-6) conseils.push(`${virgule(soleil.partEstOuest, 0)} % des surfaces vitrées sont à l'Est ou à l'Ouest (${partMax} % au plus conseillés) : déplacez des fenêtres vers le Nord ou le Sud.`);
  for (const e of soleil.baiesTropLarges) conseils.push(`Baie de ${virgule(e.o.largeur, 2)} m à l'${e.facade === "est" ? "Est" : "Ouest"} (« ${e.piece.nom} ») : ${virgule(C.largeurMaxBaieEstOuest, 2)} m au plus conseillés.`);
  if (soleil.nonProtegees.length) conseils.push(`${soleil.nonProtegees.length} fenêtre(s) à l'Est ou à l'Ouest sans protection : ajoutez un brise-soleil, un claustra ou des volets.`);
  if (pluie.enPente && pluie.debord < C.debordToiture - 1e-6) conseils.push(`Débord de toiture de ${virgule(pluie.debord * 100, 0)} cm : ${virgule(C.debordToiture * 100, 0)} cm conseillés (ombre et pluie).`);
  if (pluie.tole && !pluie.fauxPlafond) conseils.push("Toiture en tôle sans faux plafond : la chaleur rayonne dans les pièces.");
  if (pluie.tole && !pluie.isolation) conseils.push("Ajoutez une isolation sous la tôle (laine minérale ou film réfléchissant).");
  if (pluie.tole && !pluie.ventilationCombles) conseils.push("Ventilez les combles (grilles en pignon, faîtière ventilée) pour évacuer l'air chaud.");

  // Pluie : 25 points
  const ptsPDebord = pluie.enPente ? 7 * Math.min(1, pluie.debord / Math.max(0.01, C.debordToiture)) : 5;
  const ptsGout = pluie.enPente ? (pluie.gouttieres ? 4 : 0) + (pluie.descentesSuffisantes ? 2 : pluie.descentes ? 1 : 0) : 6;
  const ptsSurel = pluie.surelevation >= C.surelevationSol - 1e-6 ? 6 : 6 * Math.max(0, pluie.surelevation / Math.max(0.01, C.surelevationSol));
  const ptsTrot = pluie.trottoir ? 6 : 0;
  const ptsP = ptsPDebord + ptsGout + ptsSurel + ptsTrot;
  if (pluie.enPente && !pluie.gouttieres) conseils.push("Prévoyez des gouttières : les fortes pluies ravinent le pied des murs.");
  if (pluie.enPente && !pluie.descentesSuffisantes) conseils.push(`${pluie.descentes} descente(s) d'eaux pluviales pour ${virgule(pluie.surfaceToiture, 0)} m² de toiture : ${pluie.descentesConseillees} conseillées.`);
  if (pluie.surelevation < C.surelevationSol - 1e-6) conseils.push(`Sol fini à ${virgule(pluie.surelevation * 100, 0)} cm au-dessus du terrain : ${virgule(C.surelevationSol * 100, 0)} cm conseillés.`);
  if (!pluie.trottoir) conseils.push(`Ajoutez un trottoir périphérique de ${virgule(C.largeurTrottoir * 100, 0)} cm en pente de ${virgule(C.penteTrottoir, 0)} % vers l'extérieur.`);

  const score = Math.round(Math.max(0, Math.min(100, ptsV + ptsS + ptsP)));
  const parties: PartieScore[] = [
    {
      nom: "Ventilation",
      points: arrondi(ptsV),
      max: 40,
      explication: ventilation.length ? `${nbOk} pièce(s) principale(s) sur ${ventilation.length} avec ventilation traversante.` : "Aucune pièce principale.",
    },
    {
      nom: "Protection solaire",
      points: arrondi(ptsS),
      max: 35,
      explication: `${virgule(soleil.partEstOuest, 0)} % des vitrages à l'Est et à l'Ouest ; ${soleil.protegees}/${soleil.aProteger} fenêtre(s) Est-Ouest protégée(s) ; débord ${virgule(pluie.debord * 100, 0)} cm${pluie.tole ? ` ; sous la tôle : ${[pluie.fauxPlafond && "faux plafond", pluie.isolation && "isolation", pluie.ventilationCombles && "combles ventilés"].filter(Boolean).join(", ") || "rien"}` : ""}.`,
    },
    {
      nom: "Pluie",
      points: arrondi(ptsP),
      max: 25,
      explication: `${pluie.enPente ? `${pluie.gouttieres ? "gouttières" : "pas de gouttières"}, ${pluie.descentes} descente(s) Ø ${pluie.diametreConseille} mm conseillé ; ` : "toiture-terrasse ; "}sol à ${virgule(pluie.surelevation * 100, 0)} cm du terrain ; ${pluie.trottoir ? "trottoir périphérique" : "pas de trottoir"}.`,
    },
  ];
  const appreciation = score >= 85 ? "très bon" : score >= 70 ? "bon" : score >= 50 ? "moyen" : "à améliorer";
  return { score, appreciation, parties, conseils: [...new Set(conseils)], ventilation, soleil, pluie, ville: villeDe(projet), ventsDominants: C.ventsDominants };
}

/** Longueur d'un mur (réexport utile aux tests) */
export { longueurMur };
