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
  // V1.8 : implantation sur la parcelle (valeurs par défaut — à vérifier auprès de la mairie ou du lotissement)
  implantation: z.object({
    reculVoie: N,
    reculVoieSecondaire: N,
    reculLimites: N,
    constructionEnLimite: N, // 1 : autorisée sur les côtés déclarés « constructibles en limite », 0 : interdite
    cesMax: N, // %
    hauteurMax: N, // m
    niveauxMax: N,
    fosseLimite: N,
    fosseBatiment: N,
    fossePuits: N,
    puisardLimite: N,
    puisardBatiment: N,
    puisardPuits: N,
    vidangeMax: N, // distance maximale fosse — voie (accès du camion de vidange)
    margeArbre: N, // distance entre le bâtiment et la couronne d'un arbre gardé
    margeExistant: N, // distance entre le bâtiment et une construction existante gardée
  }),
  // V1.9 : climat chaud et humide (valeurs par défaut — à vérifier)
  climat: z.object({
    ventsDominants: N, // azimut D'OÙ vient le vent (°, 0 = nord, sens horaire) : 225 = Sud-Ouest
    debordToiture: N, // m
    surelevationSol: N, // m (sol fini au-dessus du terrain)
    largeurMaxBaieEstOuest: N, // m
    partOuverturesEstOuestMax: N, // % des surfaces vitrées
    largeurTrottoir: N, // m (trottoir périphérique)
    penteTrottoir: N, // %
    intensitePluie: N, // mm/h (averse de calcul)
    sectionDescenteParM2: N, // cm² de descente par m² de toiture en plan
    surfaceToitureParDescente: N, // m² de toiture en plan par descente
    fauxPlafondSousTole: N, // 1 = proposé par défaut
    isolationSousTole: N,
    ventilationCombles: N,
    profondeurVarangue: N, // m
    profondeurAuvent: N, // m
  }),
});
export type Regles = z.infer<typeof ReglesSchema>;

/** Les règles par défaut (fichier JSON vérifié au chargement) */
export const REGLES_DEFAUT: Regles = (() => {
  const r = ReglesSchema.safeParse(reglesJSON);
  if (!r.success) throw new Error(`catalogue/regles-construction.json invalide : ${r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(" ; ")}`);
  return r.data;
})();

/** V1.8 — règles d'implantation modifiables (« Ma parcelle → Règles d'implantation ») */
export const REGLES_IMPLANTATION: { cle: string; nom: string; unite: string }[] = [
  { cle: "implantation.reculVoie", nom: "Recul par rapport à la voie principale", unite: "m" },
  { cle: "implantation.reculVoieSecondaire", nom: "Recul par rapport à une voie secondaire", unite: "m" },
  { cle: "implantation.reculLimites", nom: "Recul par rapport aux limites séparatives", unite: "m" },
  { cle: "implantation.constructionEnLimite", nom: "Construction en limite autorisée (1 = oui, 0 = non)", unite: "" },
  { cle: "implantation.cesMax", nom: "Coefficient d'emprise au sol maximal", unite: "%" },
  { cle: "implantation.hauteurMax", nom: "Hauteur maximale du bâtiment", unite: "m" },
  { cle: "implantation.niveauxMax", nom: "Nombre de niveaux maximal (rez-de-chaussée compris)", unite: "" },
  { cle: "implantation.fosseLimite", nom: "Fosse septique : distance aux limites", unite: "m" },
  { cle: "implantation.fosseBatiment", nom: "Fosse septique : distance au bâtiment", unite: "m" },
  { cle: "implantation.fossePuits", nom: "Fosse septique : distance à un puits", unite: "m" },
  { cle: "implantation.puisardLimite", nom: "Puisard : distance aux limites", unite: "m" },
  { cle: "implantation.puisardBatiment", nom: "Puisard : distance au bâtiment", unite: "m" },
  { cle: "implantation.puisardPuits", nom: "Puisard : distance à un puits", unite: "m" },
  { cle: "implantation.vidangeMax", nom: "Fosse : distance maximale à la voie (vidange)", unite: "m" },
];

/** V1.9 — règles climatiques modifiables (onglet Climat) */
export const REGLES_CLIMAT: { cle: string; nom: string; unite: string }[] = [
  { cle: "climat.ventsDominants", nom: "Direction d'où viennent les vents dominants (0 = nord, 90 = est, 180 = sud, 270 = ouest)", unite: "°" },
  { cle: "climat.debordToiture", nom: "Débord de toiture", unite: "m" },
  { cle: "climat.surelevationSol", nom: "Sol fini au-dessus du terrain", unite: "m" },
  { cle: "climat.largeurMaxBaieEstOuest", nom: "Largeur maximale d'une baie à l'Est ou à l'Ouest", unite: "m" },
  { cle: "climat.partOuverturesEstOuestMax", nom: "Part maximale des surfaces vitrées à l'Est et à l'Ouest", unite: "%" },
  { cle: "climat.largeurTrottoir", nom: "Largeur du trottoir périphérique", unite: "m" },
  { cle: "climat.penteTrottoir", nom: "Pente d'évacuation autour de la maison", unite: "%" },
  { cle: "climat.intensitePluie", nom: "Intensité de l'averse de calcul", unite: "mm/h" },
  { cle: "climat.sectionDescenteParM2", nom: "Section de descente par m² de toiture", unite: "cm²/m²" },
  { cle: "climat.surfaceToitureParDescente", nom: "Surface de toiture par descente", unite: "m²" },
  { cle: "climat.fauxPlafondSousTole", nom: "Faux plafond sous toiture en tôle (1 = oui, 0 = non)", unite: "" },
  { cle: "climat.isolationSousTole", nom: "Isolation sous toiture en tôle (1 = oui, 0 = non)", unite: "" },
  { cle: "climat.ventilationCombles", nom: "Ventilation des combles (1 = oui, 0 = non)", unite: "" },
  { cle: "climat.profondeurVarangue", nom: "Profondeur d'une varangue", unite: "m" },
  { cle: "climat.profondeurAuvent", nom: "Avancée des auvents au-dessus des fenêtres", unite: "m" },
];
export const MENTION_DEFAUT_CLIMAT = "Valeurs par défaut — à vérifier selon la ville, le site et le projet";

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
  ...REGLES_IMPLANTATION,
  ...REGLES_CLIMAT,
];

export const MENTION_DEFAUT_IMPLANTATION = "Valeurs par défaut — à vérifier auprès de la mairie ou du règlement du lotissement";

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
