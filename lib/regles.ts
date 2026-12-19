/**
 * regles.ts — LES RÈGLES DE CONSTRUCTION (valeurs par défaut modifiables)
 * ======================================================================
 *
 * Les valeurs sont dans « catalogue/regles-construction.json » (hauteur d'étage, marches, Blondel,
 * échappée, garde-corps, pentes, rampes...). Un projet peut en remplacer certaines :
 * `projet.regles = { "escaliers.echappeeMin": 2.1 }`. Toutes les vérifications passent par `regles(projet)`.
 */

import { z } from "zod";
import reglesJSON from "../catalogue/regles-construction.json";
import type { Projet } from "./modele/schema";

const N = z.number();
const ReglesSchema = z.object({
  niveaux: z.object({ hauteurEtage: N, epaisseurDalle: N, fauxPlafond: N, hauteurSousSol: N, hauteurVideSanitaire: N, altitudeTerrainNaturel: N, nombreMaxEtages: N }),
  escaliers: z.object({
    hauteurMarcheMin: N,
    hauteurMarcheMax: N,
    hauteurMarcheCible: N,
    gironMin: N,
    gironMax: N,
    blondelMin: N,
    blondelMax: N,
    echappeeMin: N,
    largeurMinMaison: N,
    largeurMinCollectif: N,
    hauteurMainCourante: N,
    nombreMaxMarchesSansPalier: N,
  }),
  gardeCorps: z.object({
    hauteurMin: N,
    hauteurMinAvecMurBahutEpais: N,
    espacementBarreauxMax: N,
    hauteurChuteExigeant: N,
    hauteurAcrotereAccessible: N,
    hauteurAcrotereNonAccessible: N,
    enfantsPresents: z.boolean(),
  }),
  toitures: z.object({
    debord: N,
    penteDefaut: N,
    penteTerrasseMin: N,
    penteTerrasseMax: N,
    surfaceParDescente: N,
    espacementFermes: N,
    espacementPannes: N,
    penteMinParCouverture: z.record(z.string(), N),
    penteMaxParCouverture: z.record(z.string(), N),
  }),
  pentes: z.object({
    rampePMRMax: N,
    rampePMRMaxCourte: N,
    rampePMRLongueurCourte: N,
    rampePMRLongueurMaxSansPalier: N,
    rampePMRLongueurPalier: N,
    rampePMRLargeurMin: N,
    rampeGarageMax: N,
    ecoulementTerrasse: N,
    ecoulementSolsExterieurs: N,
    talusPente: N,
    hauteurSoutenementMin: N,
    seuilExterieur: N,
  }),
  eclairage: z.object({
    pointsMinParPiece: N,
    luxSejour: N,
    luxCuisine: N,
    luxChambre: N,
    luxSalleEau: N,
    luxCirculation: N,
    lumieresReellesBasse: N,
    lumieresReellesMoyenne: N,
    lumieresReellesHaute: N,
  }),
  structure: z.object({ toleranceAlignement: N, porteAFauxMax: N }),
  // surfaces de référence (m²), tolérance sur la surface demandée (%), part maximale des circulations (%)
  surfaces: z.object({
    chambreMin: N,
    chambreMax: N,
    sejourMin: N,
    sejourMax: N,
    cuisineMin: N,
    cuisineMax: N,
    salleEauMin: N,
    salleEauMax: N,
    wcMin: N,
    wcMax: N,
    toleranceMoins: N,
    tolerancePlus: N,
    circulationsMax: N,
    couloirLargeurMin: N,
    couloirLargeurMax: N,
  }),
});
export type Regles = z.infer<typeof ReglesSchema>;

/** Les règles par défaut (fichier JSON vérifié au chargement) */
export const REGLES_DEFAUT: Regles = (() => {
  const r = ReglesSchema.safeParse(reglesJSON);
  if (!r.success) throw new Error(`catalogue/regles-construction.json invalide : ${r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(" ; ")}`);
  return r.data;
})();

/** Libellés des règles modifiables dans l'interface (clé « groupe.nom ») */
export const REGLES_MODIFIABLES: { cle: string; nom: string; unite: string }[] = [
  { cle: "niveaux.hauteurEtage", nom: "Hauteur d'étage par défaut", unite: "m" },
  { cle: "niveaux.epaisseurDalle", nom: "Épaisseur de dalle par défaut", unite: "m" },
  { cle: "escaliers.hauteurMarcheMin", nom: "Hauteur de marche minimale", unite: "m" },
  { cle: "escaliers.hauteurMarcheMax", nom: "Hauteur de marche maximale", unite: "m" },
  { cle: "escaliers.gironMin", nom: "Giron minimal", unite: "m" },
  { cle: "escaliers.gironMax", nom: "Giron maximal", unite: "m" },
  { cle: "escaliers.blondelMin", nom: "Blondel (2H + G) minimal", unite: "m" },
  { cle: "escaliers.blondelMax", nom: "Blondel (2H + G) maximal", unite: "m" },
  { cle: "escaliers.echappeeMin", nom: "Échappée minimale", unite: "m" },
  { cle: "escaliers.largeurMinMaison", nom: "Largeur d'escalier minimale (maison)", unite: "m" },
  { cle: "escaliers.hauteurMainCourante", nom: "Hauteur de la main courante", unite: "m" },
  { cle: "gardeCorps.hauteurMin", nom: "Hauteur minimale des garde-corps", unite: "m" },
  { cle: "gardeCorps.espacementBarreauxMax", nom: "Espacement maximal entre barreaux", unite: "m" },
  { cle: "gardeCorps.hauteurChuteExigeant", nom: "Hauteur de chute exigeant un garde-corps", unite: "m" },
  { cle: "gardeCorps.hauteurAcrotereAccessible", nom: "Acrotère d'une terrasse accessible", unite: "m" },
  { cle: "toitures.debord", nom: "Débord de toit par défaut", unite: "m" },
  { cle: "toitures.penteTerrasseMin", nom: "Pente minimale d'une toiture-terrasse", unite: "%" },
  { cle: "toitures.penteTerrasseMax", nom: "Pente maximale d'une toiture-terrasse", unite: "%" },
  { cle: "pentes.rampePMRMax", nom: "Pente maximale d'une rampe PMR", unite: "%" },
  { cle: "pentes.rampePMRLongueurMaxSansPalier", nom: "Longueur de rampe PMR sans palier", unite: "m" },
  { cle: "pentes.rampeGarageMax", nom: "Pente maximale d'une rampe de garage", unite: "%" },
  { cle: "pentes.ecoulementSolsExterieurs", nom: "Pente d'écoulement des sols extérieurs", unite: "%" },
  { cle: "surfaces.chambreMin", nom: "Surface de chambre minimale", unite: "m²" },
  { cle: "surfaces.chambreMax", nom: "Surface de chambre maximale (générateur)", unite: "m²" },
  { cle: "surfaces.sejourMin", nom: "Surface de séjour minimale", unite: "m²" },
  { cle: "surfaces.sejourMax", nom: "Surface de séjour maximale (générateur)", unite: "m²" },
  { cle: "surfaces.cuisineMin", nom: "Surface de cuisine minimale", unite: "m²" },
  { cle: "surfaces.cuisineMax", nom: "Surface de cuisine maximale (générateur)", unite: "m²" },
  { cle: "surfaces.salleEauMin", nom: "Surface de salle d'eau minimale", unite: "m²" },
  { cle: "surfaces.salleEauMax", nom: "Surface de salle d'eau maximale (générateur)", unite: "m²" },
  { cle: "surfaces.wcMin", nom: "Surface de WC minimale", unite: "m²" },
  { cle: "surfaces.wcMax", nom: "Surface de WC maximale (générateur)", unite: "m²" },
  { cle: "surfaces.toleranceMoins", nom: "Surface habitable : écart toléré en moins", unite: "%" },
  { cle: "surfaces.tolerancePlus", nom: "Surface habitable : écart toléré en plus", unite: "%" },
  { cle: "surfaces.circulationsMax", nom: "Part maximale des circulations", unite: "%" },
];

/** Les règles d'un projet : valeurs par défaut, remplacées par celles du projet */
const cacheRegles = new WeakMap<object, Regles>();
export function regles(projet?: Pick<Projet, "regles"> | null): Regles {
  const mod = projet?.regles;
  if (!mod || !Object.keys(mod).length) return REGLES_DEFAUT;
  const c = cacheRegles.get(mod);
  if (c) return c;
  const res = calculerRegles(mod);
  cacheRegles.set(mod, res);
  return res;
}
function calculerRegles(mod: Record<string, number>): Regles {
  const r = structuredClone(REGLES_DEFAUT) as unknown as Record<string, Record<string, unknown>>;
  for (const [cle, v] of Object.entries(mod)) {
    const [g, n] = cle.split(".");
    if (r[g] && typeof r[g][n] === "number" && Number.isFinite(v)) r[g][n] = v;
  }
  return r as unknown as Regles;
}

/** Valeur d'une règle par sa clé (« escaliers.echappeeMin ») */
export function valeurRegle(r: Regles, cle: string): number {
  const [g, n] = cle.split(".");
  const v = (r as unknown as Record<string, Record<string, unknown>>)[g]?.[n];
  return typeof v === "number" ? v : NaN;
}
