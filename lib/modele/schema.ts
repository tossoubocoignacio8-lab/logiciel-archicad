/**
 * schema.ts — LE MODÈLE DE BÂTIMENT (la « source de vérité »)
 * ===========================================================
 *
 * Tout le projet est décrit par UN SEUL objet JSON, de type `Projet`.
 * Le plan 2D, la 3D, les façades, la coupe et l'export IFC sont tous
 * calculés à partir de cet objet. L'IA, elle aussi, lit et renvoie cet objet.
 *
 * On utilise la bibliothèque Zod pour décrire la forme exacte de ce JSON.
 * Zod sert à deux choses :
 *   1. vérifier qu'un JSON (venant de l'IA ou du navigateur) est correct ;
 *   2. fournir les « types » TypeScript (l'éditeur de code nous aide alors).
 *
 * CONVENTIONS (importantes, l'IA les reçoit aussi) :
 *   - toutes les dimensions sont en MÈTRES ;
 *   - le plan est vu de dessus : l'axe X va vers l'EST, l'axe Y vers le NORD ;
 *   - un mur est défini par la ligne de son AXE (milieu de son épaisseur),
 *     de `debut` à `fin` ;
 *   - une porte ou une fenêtre est posée dans un mur : `position` est la
 *     distance (en m) entre le début du mur et le CENTRE de l'ouverture.
 */

import { z } from "zod";
import fr from "zod/v4/locales/fr.js";
import { verifierIdsCatalogue } from "../catalogue";

// Messages de validation en français (côté serveur comme dans le navigateur).
// Seulement le français : passer par l’objet « locales » de zod embarquait toutes les langues (+38 ko au démarrage).
z.config(fr());

// -----------------------------------------------------------------------------
// Matériaux, types et revêtements : ce sont des IDENTIFIANTS du catalogue
// (dossier « catalogue/ »). Les anciens noms (« béton », « parquet »...) restent acceptés.
// -----------------------------------------------------------------------------

// Un matériau absent ou illisible est remplacé par « beton »
const Materiau = z.string().min(1).max(60).catch("beton");

/** Revêtement posé sur une face de mur : identifiant du catalogue + couleur choisie (peinture) */
export const RevetementSchema = z.object({
  id: z.string().min(1).max(60),
  couleur: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional()
    .catch(undefined),
});

/** Protections possibles d'une fenêtre */
export const PROTECTIONS = ["aucune", "volets", "volet-roulant", "grille"] as const;

// Un nombre de mètres : positif, avec une valeur par défaut si absent
const metres = (defaut: number, min = 0.01, max = 200) =>
  z.coerce.number().min(min).max(max).default(defaut);

// Un point du plan
export const PointSchema = z.object({
  x: z.coerce.number().min(-1000).max(1000),
  y: z.coerce.number().min(-1000).max(1000),
});

// Un identifiant : un petit texte unique (ex. « mur-1 »)
const Id = z.string().min(1).max(60);

// -----------------------------------------------------------------------------
// Les éléments du bâtiment
// -----------------------------------------------------------------------------

/**
 * Un niveau (étage). Référence ±0,00 = sol fini du rez-de-chaussée.
 *   altitude      : altitude du sol fini (m) ;
 *   hauteurEtage  : du sol fini à la sous-face de la dalle du dessus (hauteur des murs, 2,80 m par défaut) ;
 *   epaisseurDalle: épaisseur de la dalle au-dessus de ce niveau (16 cm par défaut) ;
 *   → altitude du niveau suivant = altitude + hauteurEtage + epaisseurDalle (2,96 m par défaut) ;
 *   hauteur       : hauteur sous plafond CALCULÉE = hauteurEtage − faux plafond (gardée pour la compatibilité).
 */
export const TYPES_NIVEAU = ["sous-sol", "vide-sanitaire", "rdc", "etage", "terrasse"] as const;
export const NiveauSchema = z.object({
  id: Id,
  nom: z.string().default("Rez-de-chaussée"),
  type: z.enum(TYPES_NIVEAU).optional().catch(undefined),
  altitude: z.coerce.number().min(-30).max(200).default(0), // altitude du sol fini (m)
  hauteur: metres(2.7, 0.3, 10), // hauteur sous plafond (m), calculée
  hauteurEtage: z.coerce.number().min(0.3).max(10).optional(), // sol fini → sous-face de la dalle du dessus (m)
  epaisseurDalle: z.coerce.number().min(0.05).max(1).optional(), // dalle au-dessus (m)
  fauxPlafond: z.coerce.number().min(0).max(1.5).optional(), // retombée du faux plafond (m)
});

export const MurSchema = z.object({
  id: Id,
  niveauId: Id,
  debut: PointSchema,
  fin: PointSchema,
  epaisseur: metres(0.2, 0.05, 1.5),
  hauteur: metres(2.7, 0.3, 15),
  materiau: Materiau.default("parpaing"), // matériau principal (structure)
  typeId: z.string().max(60).optional(), // type de mur du catalogue (composition en couches)
  revetementGauche: RevetementSchema.nullable().optional(), // face à gauche du sens début → fin
  revetementDroite: RevetementSchema.nullable().optional(), // face à droite du sens début → fin
});

// Porte et fenêtre ont la même forme : une « ouverture » dans un mur
export const OuvertureSchema = z.object({
  id: Id,
  murId: Id,
  position: z.coerce.number().min(0).max(500), // distance début du mur → centre (m)
  largeur: metres(0.9, 0.3, 10),
  hauteur: metres(2.1, 0.3, 10),
  allege: z.coerce.number().min(0).max(10).default(0), // hauteur du bas de l'ouverture (m)
  materiau: Materiau.default("bois"),
  typeId: z.string().max(60).optional(), // type de porte ou de fenêtre du catalogue
  protection: z.enum(PROTECTIONS).optional().catch(undefined), // fenêtres : volets, grille...
  // V1.9 : protection solaire extérieure (auvent au-dessus, brise-soleil à lames verticales, claustra devant)
  pareSoleil: z.enum(["auvent", "brise-soleil", "claustra"]).optional().catch(undefined),
});

export const USAGES_DALLE = ["plancher", "dallage", "balcon", "loggia", "terrasse", "coursive"] as const;
export const DalleSchema = z.object({
  id: Id,
  niveauId: Id,
  contour: z.array(PointSchema).min(3),
  epaisseur: metres(0.2, 0.05, 2),
  materiau: Materiau.default("béton"),
  usage: z.enum(USAGES_DALLE).optional().catch(undefined), // balcon, terrasse... (extérieur : garde-corps exigé)
  pente: z.coerce.number().min(0).max(20).optional(), // pente d'écoulement (%) pour les dalles extérieures
});

export const PieceSchema = z.object({
  id: Id,
  niveauId: Id,
  nom: z.string().min(1).max(60).default("Pièce"),
  contour: z.array(PointSchema).min(3), // polygone qui suit l'axe des murs
  materiauSol: Materiau.default("sol-carrelage-45x45"), // revêtement de sol du catalogue
});

/**
 * Meuble ou objet de décoration posé sur le plan.
 * (x, y) = centre de l'objet ; rotation en degrés, sens inverse des aiguilles d'une montre.
 * À rotation 0, le DOS de l'objet est au nord et sa face avant regarde le sud.
 * Les dimensions absentes reprennent celles du catalogue.
 */
export const MobilierSchema = z.object({
  id: Id,
  niveauId: Id,
  catalogueId: z.string().min(1).max(60),
  x: z.coerce.number().min(-1000).max(1000),
  y: z.coerce.number().min(-1000).max(1000),
  rotation: z.coerce.number().min(-3600).max(3600).default(0),
  largeur: z.coerce.number().min(0.02).max(30).optional(),
  profondeur: z.coerce.number().min(0.01).max(30).optional(),
  hauteur: z.coerce.number().min(0.005).max(15).optional(),
  altitude: z.coerce.number().min(0).max(15).optional(),
  couleur: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional()
    .catch(undefined),
});

/** Cote (ligne de dimension) posée avec l'outil Cotation : de `debut` à `fin`, décalée sur le côté */
/**
 * Cotes posées à la main (outil Cotation, touche Q). Modes :
 *   alignee (parallèle aux deux points), horizontale, verticale : debut → fin, ligne décalée de `decalage` ;
 *   chaine, cumulee : `points` (2 ou plus) projetés sur une même ligne ; cumulee = distances depuis le 1er point ;
 *   angulaire : points = [sommet, a, b], `decalage` = rayon de l'arc ;
 *   rayon, diametre : points = [centre, point du cercle] ;
 *   niveau : debut = position du repère, `valeur` = altitude (sinon celle du sol du niveau) ;
 *   surface : debut = position de l'étiquette, `pieceId` = pièce mesurée (sinon la pièce sous l'étiquette).
 * `attaches` rend la cote ASSOCIATIVE : chaque point suit le mur ou l'ouverture sur lequel il a été posé.
 */
export const MODES_COTE = ["alignee", "horizontale", "verticale", "chaine", "cumulee", "angulaire", "rayon", "diametre", "niveau", "surface"] as const;
export const AttacheSchema = z.union([
  // point lié à un mur : à `t` mètres de son début (ou de sa fin), décalé de `o` vers la gauche du mur
  z.object({ murId: Id, depuis: z.enum(["debut", "fin"]), t: z.coerce.number().min(-50).max(500), o: z.coerce.number().min(-5).max(5).default(0) }),
  // point lié à un bord d'ouverture (porte ou fenêtre), décalé de `o` vers la gauche du mur
  z.object({ ouvertureId: Id, bord: z.enum(["debut", "fin", "centre"]), o: z.coerce.number().min(-5).max(5).default(0) }),
  z.null(),
]);
export const CoteSchema = z.object({
  id: Id,
  niveauId: Id,
  debut: PointSchema,
  fin: PointSchema,
  decalage: z.coerce.number().min(-20).max(20).default(0.4), // décalage de la ligne de cote (m, vers la gauche)
  mode: z.enum(MODES_COTE).optional().catch(undefined),
  points: z.array(PointSchema).max(40).optional(),
  attaches: z.array(AttacheSchema.catch(null)).max(40).optional(),
  valeur: z.coerce.number().min(-100).max(500).optional(),
  pieceId: z.string().max(60).optional(),
});

/** Texte libre posé sur le plan avec l'outil Texte */
export const TexteSchema = z.object({
  id: Id,
  niveauId: Id,
  position: PointSchema,
  texte: z.string().min(1).max(300),
  taille: z.coerce.number().min(0.05).max(5).default(0.25), // hauteur des lettres (m)
});

/** Structure (proposée par l'assistant génie civil, appliquée après confirmation) */
export const TYPES_FONDATION = ["semelle-filante", "semelles-isolees", "radier", "pieux"] as const;
export const StructureSchema = z.object({
  fondation: z
    .object({
      type: z.enum(TYPES_FONDATION).catch("semelle-filante"),
      largeur: metres(0.6, 0.2, 5), // largeur de la semelle (ou diamètre des pieux)
      hauteur: metres(0.3, 0.1, 3), // épaisseur de la semelle / du radier
      profondeur: metres(0.8, 0.2, 30), // profondeur d'ancrage (fond de fouille) ou longueur des pieux
      beton: z.string().max(20).default("C25/30"),
    })
    .optional(),
  chainages: z
    .object({
      horizontaux: z.boolean().default(true), // en tête de mur
      verticaux: z.boolean().default(true), // aux angles et jonctions
      section: z.string().max(20).default("20×20"), // cm
      armatures: z.string().max(60).default("4 HA10, cadres HA6 / 20 cm"),
    })
    .optional(),
  remarques: z.string().max(2000).optional(),
});

/** Résultats d'une étude de sol (formulaire « Étude de sol ») — tout est facultatif */
export const EtudeSolSchema = z.object({
  typeSol: z.string().max(80).optional(), // argile, sable, latérite, remblai...
  contrainteAdmissible: z.coerce.number().min(0).max(100).optional(), // bar
  nappe: z.coerce.number().min(0).max(100).optional(), // profondeur de la nappe (m)
  spt: z.string().max(200).optional(), // valeurs N par profondeur
  penetrometre: z.string().max(200).optional(), // résistance de pointe (MPa ou kg/cm²)
  pressiometre: z.string().max(200).optional(), // pression limite, module (MPa)
  granulometrie: z.string().max(200).optional(),
  atterberg: z.string().max(200).optional(), // WL, WP, IP
  remarques: z.string().max(2000).optional(),
});

/** Action proposée par l'assistant génie civil (appliquée seulement si l'utilisateur confirme) */
export const ACTIONS_PROPOSEES = ["fondation", "chainages", "type-murs-exterieurs", "type-cloisons", "epaisseur-dalle", "hauteur-murs"] as const;
export const PropositionSchema = z.object({
  libelle: z.string().min(2).max(200),
  action: z.enum(ACTIONS_PROPOSEES),
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).default({}),
  etat: z.enum(["proposee", "appliquee", "refusee"]).default("proposee"),
});

export const MessageDiscussionSchema = z.object({
  role: z.enum(["utilisateur", "assistant"]),
  texte: z.string().max(30000),
  date: z.string().max(40),
  propositions: z.array(PropositionSchema).max(6).optional(),
  ia: z.string().max(120).optional(), // l'IA qui a produit la réponse (affichée discrètement)
});

/** Meuble « sur mesure » (généré par l'IA ou dessiné) : enregistré dans le projet */
const Trois = z.tuple([z.coerce.number(), z.coerce.number(), z.coerce.number()]);
export const MeublePersoSchema = z.object({
  id: z.string().regex(/^perso-[a-z0-9-]+$/).max(60),
  nom: z.string().min(2).max(80),
  categorie: z.string().max(40).default("Mes meubles"),
  largeur: metres(1, 0.05, 20),
  profondeur: metres(0.6, 0.02, 20),
  hauteur: metres(0.8, 0.005, 10),
  couleur: z.string().regex(/^#[0-9a-fA-F]{6}$/).catch("#9a7b5a"),
  // solides en mètres, repère local du meuble (b = boîte, c = cylindre), comme catalogue/formes.json
  solides: z
    .array(
      z.discriminatedUnion("t", [
        z.object({ t: z.literal("b"), c: Trois, d: Trois, col: z.string().max(20).default("principal") }),
        z.object({ t: z.literal("c"), c: Trois, r: z.coerce.number().positive(), h: z.coerce.number().positive(), col: z.string().max(20).default("principal") }),
      ]),
    )
    .min(1)
    .max(40),
  modele3d: z.string().max(80).optional(), // modèle 3D importé (GLB/OBJ), gardé dans ce navigateur
});


// V1.8 — parcelle réelle : bornes, côtés, éléments existants, aménagements extérieurs
const Grand = z.coerce.number().min(-10_000_000).max(10_000_000); // coordonnées de géomètre (ex. UTM)
export const BorneSchema = z.object({ nom: z.string().max(12).default(""), x: Grand, y: Grand, z: z.coerce.number().min(-500).max(9000).optional().catch(undefined) });
export const TYPES_LIMITE = ["voie", "mitoyen", "libre"] as const;
export const LimiteSchema = z.object({
  type: z.enum(TYPES_LIMITE).catch("mitoyen").default("mitoyen"),
  largeurVoie: metres(8, 2, 80).catch(8),
  rang: z.enum(["principale", "secondaire"]).catch("principale").default("principale"),
  nomVoie: z.string().max(80).default(""),
  enLimite: z.boolean().default(false), // on peut construire en limite de ce côté (mitoyen)
});
export const TYPES_EXISTANT = ["arbre", "construction", "puits", "poteau", "eau", "electricite", "servitude"] as const;
export const ExistantSchema = z.object({
  id: Id,
  type: z.enum(TYPES_EXISTANT),
  nom: z.string().max(60).default(""),
  x: Grand,
  y: Grand,
  rayon: metres(2.5, 0.1, 30).catch(2.5), // arbre : rayon de la couronne ; puits : rayon de la margelle
  largeur: metres(4, 0.2, 100).catch(4), // construction, servitude (largeur du passage)
  profondeur: metres(4, 0.2, 100).catch(4),
  rotation: z.coerce.number().min(-360).max(360).catch(0).default(0),
  garder: z.boolean().default(true), // arbre à garder, construction conservée (sinon à démolir)
  hauteur: metres(3, 0.5, 40).catch(3),
  // servitude de passage : axe de bout en bout
  x2: Grand.optional().catch(undefined),
  y2: Grand.optional().catch(undefined),
});
export const TYPES_AMENAGEMENT = ["portail", "portillon", "allee", "stationnement", "cour", "terrasse", "fosse", "puisard", "jardin"] as const;
export const AmenagementSchema = z.object({
  id: Id,
  type: z.enum(TYPES_AMENAGEMENT),
  catalogueId: z.string().max(60).optional().catch(undefined),
  x: Grand, // centre (repère du géomètre)
  y: Grand,
  largeur: metres(3, 0.1, 200).catch(3), // le long de l'axe de l'objet
  profondeur: metres(3, 0.1, 200).catch(3),
  rotation: z.coerce.number().min(-360).max(360).catch(0).default(0), // ° dans le repère du géomètre
  places: z.coerce.number().int().min(0).max(10).optional().catch(undefined),
  // allée : tracé (repère du géomètre)
  points: z.array(z.object({ x: Grand, y: Grand })).max(20).optional().catch(undefined),
  // fosse : volume utile ; puisard : profondeur
  volume: z.coerce.number().min(0.5).max(60).optional().catch(undefined),
  auto: z.boolean().default(true), // placé automatiquement (recalculé à chaque implantation)
});

/**
 * Terrain (parcelle) — sert au plan de situation, au plan de masse et au plan d'implantation.
 * `origine` = angle sud-ouest de la parcelle dans le repère du plan (m). S'il est absent, la parcelle
 * est centrée sur le bâtiment. `reference` = point fixe (borne) pour le piquetage ; par défaut l'angle sud-ouest.
 */
export const COTES_TERRAIN = ["nord", "sud", "est", "ouest"] as const;
export const TerrainSchema = z.object({
  largeur: metres(20, 3, 500), // selon X (est-ouest)
  profondeur: metres(25, 3, 500), // selon Y (nord-sud)
  origine: PointSchema.optional(),
  voie: z.enum(COTES_TERRAIN).catch("sud").default("sud"), // côté de la rue
  nomVoie: z.string().max(120).default(""),
  acces: z.coerce.number().min(0).max(500).optional(), // position du portail le long de la limite côté rue (m)
  largeurAcces: metres(3, 0.8, 20),
  cloture: z.boolean().default(true),
  adresse: z.string().max(200).default(""),
  ville: z.string().max(80).default(""),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  reperes: z.string().max(600).default(""), // « à 300 m du carrefour… »
  reference: z.object({ nom: z.string().max(20).default("B1"), x: z.coerce.number(), y: z.coerce.number() }).optional(),
  implantationVerifiee: z.boolean().default(false), // vérifiée par un géomètre
  // altitude du terrain naturel au pied du bâtiment (par rapport au ±0,00 = sol fini du RDC)
  altitudeTN: z.coerce.number().min(-30).max(30).optional(),
  // terrain en pente : altitudes du terrain naturel aux 4 angles de la parcelle (m, par rapport au ±0,00)
  altitudes: z.object({ so: z.coerce.number(), se: z.coerce.number(), ne: z.coerce.number(), no: z.coerce.number() }).optional(),
  soutenement: z.boolean().default(false), // murs de soutènement au lieu de talus
  // ---------------------------------------------------------------------------
  // V1.8 — PARCELLE RÉELLE (« Ma parcelle »). Quand `bornes` est présent, la parcelle est un polygone :
  //   - `bornes` : sommets dans le repère du géomètre (X, Y en m ; altitudes `z` facultatives) ;
  //   - `limites[i]` : nature du côté bornes[i] → bornes[i+1] (voie, mitoyen, libre) ;
  //   - `implantation` : position de la borne 1 dans le plan et rotation (°, sens trigonométrique) ;
  //   - `nord` : angle (°, sens horaire) entre l'axe Y du géomètre et le nord vrai ;
  //   - `existants` et `amenagements` : dans le repère du géomètre (ils suivent la parcelle).
  // `largeur`, `profondeur`, `origine` et `voie` sont alors recalculés (voir lib/parcelle).
  saisie: z.enum(["rectangle", "polygone", "bornes", "dxf"]).catch("rectangle").default("rectangle"),
  bornes: z.array(BorneSchema).min(3).max(60).optional().catch(undefined),
  limites: z.array(LimiteSchema).max(60).optional().catch(undefined),
  cotesPolygone: z.array(z.object({ longueur: z.coerce.number().min(0.1).max(2000), angle: z.coerce.number().min(1).max(359) })).max(60).optional().catch(undefined),
  implantation: z.object({ x: z.coerce.number().min(-1000).max(1000), y: z.coerce.number().min(-1000).max(1000), rotation: z.coerce.number().min(-360).max(360).default(0) }).optional().catch(undefined),
  nord: z.coerce.number().min(-360).max(360).catch(0).default(0),
  existants: z.array(ExistantSchema).max(80).default([]).catch([]),
  amenagements: z.array(AmenagementSchema).max(80).default([]).catch([]),
  clotureHauteur: metres(2, 0.5, 4).catch(2),
  clotureMateriau: z.enum(["parpaing-enduit", "claustra", "grillage"]).catch("parpaing-enduit").default("parpaing-enduit"),
  places: z.coerce.number().int().min(0).max(10).catch(1).default(1), // places de stationnement
  orientationSejour: z.enum(["auto", "nord", "sud", "est", "ouest"]).catch("auto").default("auto"), // orientation préférée des pièces de jour
  voisins3D: z.boolean().default(false), // volumes voisins simplifiés en 3D
  variante: z.enum(["devant", "centre", "fond", "limite"]).catch("devant").default("devant"), // variante d'implantation retenue
});

/**
 * Toiture (calculée à partir de l'emprise de chaque niveau, voir lib/toitures) : forme, couverture, pente...
 * La même forme s'applique à tout le bâtiment, sauf dans les ZONES (`projet.toitures`) qui la remplacent
 * (ex. : terrasse sur le séjour, 2 versants sur les chambres).
 */
export const TYPES_TOITURE = ["terrasse", "1-pan", "2-pans", "4-pans", "demi-croupe", "pyramidale", "mansarde", "papillon", "sheds"] as const;
export const COUVERTURES = ["tole-bac", "tole-ondulee", "bac-alu", "tuile-terre-cuite", "tuile-beton", "bardeaux", "dalle", "vegetalisee"] as const;
const champsToiture = {
  type: z.enum(TYPES_TOITURE).catch("2-pans").default("2-pans"),
  // couverture (l'ancien « tole » devient « tole-bac »)
  materiau: z.preprocess((v) => (v === "tole" ? "tole-bac" : v), z.enum(COUVERTURES)).catch("tole-bac").default("tole-bac"),
  pente: z.coerce.number().min(0.5).max(300).default(30), // %
  debord: z.coerce.number().min(0).max(2).default(0.6), // m (avant-toit des toits en pente)
  acrotere: z.coerce.number().min(0).max(2).default(0.3), // m (toit-terrasse)
  faitage: z.enum(["auto", "x", "y"]).catch("auto").default("auto"), // direction du faîtage
  basPente: z.enum(["auto", "nord", "sud", "est", "ouest"]).catch("auto").default("auto"), // monopente : côté bas
  accessible: z.boolean().default(false), // toiture-terrasse accessible (acrotère ou garde-corps ≥ 1,00 m)
  gardeCorpsId: z.string().max(60).optional(), // protection d'une terrasse accessible (sinon acrotère)
  charpente: z.enum(["bois", "metal"]).catch("bois").default("bois"),
  fauxPlafond: z.boolean().default(true),
  gouttieres: z.boolean().default(true),
  // V1.9 : confort sous une toiture en tôle (absent = valeur des règles « climat.* »)
  isolation: z.boolean().optional().catch(undefined),
  ventilationCombles: z.boolean().optional().catch(undefined),
};
export const ToitureSchema = z.object(champsToiture);
export const ZoneToitureSchema = z.object({
  id: Id,
  nom: z.string().max(60).default("Zone de toiture"),
  zone: z.array(PointSchema).min(3), // polygone (plan) : partie du bâtiment couverte par cette toiture
  ...champsToiture,
});

// -----------------------------------------------------------------------------
// V2 : escaliers, garde-corps, luminaires, rampes
// -----------------------------------------------------------------------------

/**
 * Escalier : du niveau `niveauId` au niveau situé juste au-dessus.
 * (x, y) = milieu du bord avant de la première marche ; `rotation` (degrés) = direction de la montée
 * de la première volée (0 = vers l'est, 90 = vers le nord). `sens` = côté du virage (gauche ou droite).
 * Hauteur de marche, giron et nombre de marches sont calculés (lib/escaliers) sauf s'ils sont imposés.
 */
export const EscalierSchema = z.object({
  id: Id,
  niveauId: Id,
  catalogueId: z.string().min(1).max(60).default("escalier-droit"),
  x: z.coerce.number().min(-1000).max(1000),
  y: z.coerce.number().min(-1000).max(1000),
  rotation: z.coerce.number().min(-3600).max(3600).default(0),
  largeur: z.coerce.number().min(0.5).max(4).default(0.9),
  sens: z.enum(["gauche", "droite"]).catch("gauche").default("gauche"),
  materiau: z.enum(["beton", "bois", "metal", "mixte"]).catch("beton").optional(),
  revetement: z.enum(["aucun", "carrelage", "bois", "pierre"]).catch("carrelage").optional(),
  mainCourante: z.enum(["gauche", "droite", "deux", "aucune"]).catch("droite").default("droite"),
  gardeCorpsId: z.string().max(60).optional(), // garde-corps côté vide et autour de la trémie
  hauteurMarche: z.coerce.number().min(0.1).max(0.25).optional(), // imposée (sinon calculée)
  giron: z.coerce.number().min(0.18).max(0.4).optional(), // imposé (sinon calculé)
  diametre: z.coerce.number().min(1).max(4).optional(), // hélicoïdal
  hauteur: z.coerce.number().min(0.2).max(10).optional(), // hauteur à monter (sinon : jusqu'au niveau supérieur)
  exterieur: z.boolean().optional(),
});

/** Garde-corps (ou main courante) : une ligne brisée posée sur un niveau */
export const USAGES_GARDE_CORPS = ["escalier-interieur", "escalier-exterieur", "tremie", "mezzanine", "balcon", "loggia", "terrasse", "coursive", "rampe"] as const;
export const GardeCorpsSchema = z.object({
  id: Id,
  niveauId: Id,
  catalogueId: z.string().min(1).max(60).default("gc-barreaudage-metal"),
  points: z.array(PointSchema).min(2).max(60),
  hauteur: z.coerce.number().min(0.3).max(3).default(1.0),
  usage: z.enum(USAGES_GARDE_CORPS).catch("balcon").default("balcon"),
  altitude: z.coerce.number().min(-5).max(20).default(0), // pied du garde-corps au-dessus du sol du niveau
});

/** Luminaire (catalogue/eclairage.json) : point lumineux intérieur ou extérieur */
export const LuminaireSchema = z.object({
  id: Id,
  niveauId: Id,
  catalogueId: z.string().min(1).max(60).default("plafonnier-led"),
  x: z.coerce.number().min(-1000).max(1000),
  y: z.coerce.number().min(-1000).max(1000),
  rotation: z.coerce.number().min(-3600).max(3600).default(0),
  hauteurPose: z.coerce.number().min(0).max(15).optional(),
  puissance: z.coerce.number().min(0.5).max(1000).optional(), // W
  flux: z.coerce.number().min(10).max(100000).optional(), // lm
  temperature: z.coerce.number().min(1800).max(7000).optional(), // K : 2700 chaud, 4000 neutre, 6000 froid
});

/** Rampe (accès PMR, garage...) : de `debut` à `fin`, en montant de zDebut à zFin (m, par rapport au sol du niveau) */
export const RampeSchema = z.object({
  id: Id,
  niveauId: Id,
  type: z.enum(["pmr", "garage", "exterieure"]).catch("pmr").default("pmr"),
  debut: PointSchema,
  fin: PointSchema,
  largeur: z.coerce.number().min(0.6).max(10).default(1.4),
  zDebut: z.coerce.number().min(-10).max(10).default(-0.3),
  zFin: z.coerce.number().min(-10).max(10).default(0),
  gardeCorps: z.boolean().default(false),
});

/** Réglages du dossier de plans (cartouche, format, pièces retenues, prix, notice) */
export const FORMATS_PAPIER = ["A4", "A3", "A1"] as const;
/** Visa de la fiche de suivi (nom, qualité, date ; la signature est apposée sur le document imprimé) */
export const VisaSchema = z.object({ nom: z.string().max(80).default(""), qualite: z.string().max(80).default(""), date: z.string().max(10).default("") });
const VISA_VIDE = { nom: "", qualite: "", date: "" };
/** Instantané du modèle à une version (pour repérer les modifications à l'indice suivant) */
export const InstantaneSchema = z.object({
  murs: z.array(z.tuple([z.string(), z.number(), z.number(), z.number(), z.number(), z.number(), z.string()])).max(3000).default([]), // id, x1, y1, x2, y2, épaisseur, niveau
  ouvertures: z.array(z.tuple([z.string(), z.string(), z.number(), z.number(), z.number(), z.number()])).max(3000).default([]), // id, mur, position, largeur, hauteur, allège
  pieces: z.array(z.tuple([z.string(), z.string(), z.number()])).max(1000).default([]), // id, nom, surface
});
/** Version figée du projet : indice A, B, C…, date, description, auteur, résultat de la vérification */
export const VersionSchema = z.object({
  indice: z.string().max(10),
  date: z.string().max(30), // ISO
  description: z.string().max(400).default(""),
  auteur: z.string().max(120).default(""),
  verification: z.object({ erreurs: z.number().int().min(0), avertissements: z.number().int().min(0), resume: z.string().max(300).default("") }).optional(),
  prix: z.object({ debut: z.string().max(10).default(""), fin: z.string().max(10).default(""), exemples: z.number().int().min(0).default(0) }).optional(),
  instantane: InstantaneSchema.optional(),
});
/** Journal des actions importantes (date et heure), enregistré avec le projet */
export const EvenementJournalSchema = z.object({ date: z.string().max(30), action: z.string().max(300) });
export const DossierSchema = z.object({
  maitreOuvrage: z.string().max(120).default(""),
  adresseChantier: z.string().max(200).default(""),
  auteur: z.string().max(120).default(""),
  indice: z.string().max(10).default("A"),
  format: z.enum(FORMATS_PAPIER).catch("A3").default("A3"),
  orientation: z.enum(["auto", "portrait", "paysage"]).catch("auto").default("auto"),
  exclues: z.array(z.string().max(40)).max(80).default([]), // pièces décochées
  occupants: z.coerce.number().int().min(1).max(60).optional(),
  assainissement: z.enum(["fosse-puisard", "fosse-epandage", "reseau"]).catch("fosse-puisard").default("fosse-puisard"),
  prix: z.record(z.string(), z.coerce.number().min(0)).default({}), // prix unitaires modifiés (FCFA)
  // V1.7 : source, ville et date de relevé de chaque prix modifié (page « Bordereau des prix »)
  sourcesPrix: z
    .record(z.string(), z.object({ source: z.string().max(160).default(""), ville: z.string().max(80).default(""), date: z.string().max(10).default("") }).catch({ source: "", ville: "", date: "" }))
    .default({}),
  alertePrixMois: z.coerce.number().int().min(1).max(60).catch(6).default(6), // alerte si un prix est plus ancien
  devisValiditeMois: z.coerce.number().int().min(1).max(36).catch(3).default(3), // validité du devis
  // V1.7 : suivi du projet (fiche de suivi en tête du dossier)
  versions: z.array(VersionSchema).max(40).catch([]).default([]),
  marqueRevision: z.enum(["triangle", "nuage"]).catch("triangle").default("triangle"),
  visas: z
    .object({ architecte: VisaSchema.default(VISA_VIDE), ingenieur: VisaSchema.default(VISA_VIDE), client: VisaSchema.default(VISA_VIDE) })
    .default({ architecte: VISA_VIDE, ingenieur: VISA_VIDE, client: VISA_VIDE }),
  notice: z.string().max(30000).optional(),
  decalages: z.record(z.string(), z.object({ dx: z.coerce.number(), dy: z.coerce.number() })).default({}), // étiquettes déplacées (mm)
  coupes: z.array(z.object({ nom: z.string().max(10), a: PointSchema, b: PointSchema })).max(6).default([]), // coupes tracées par l'utilisateur
});

// -----------------------------------------------------------------------------
// Le projet complet
// -----------------------------------------------------------------------------

/**
 * Repère du dessin : origine des coordonnées affichées (règles, barre du bas), orientation du nord
 * et guides (lignes de repère tirées depuis les règles). N'influence pas la géométrie du bâtiment.
 *   nord : angle (degrés, sens des aiguilles d'une montre) entre le haut du plan (+Y) et le nord vrai.
 */
export const GuideSchema = z.object({ id: Id, axe: z.enum(["x", "y"]), valeur: z.coerce.number().min(-1000).max(1000) });
export const RepereSchema = z.object({
  origine: PointSchema.default({ x: 0, y: 0 }),
  nord: z.coerce.number().min(-360).max(360).default(0),
  guides: z.array(GuideSchema).max(60).default([]),
});

export const CotationSchema = z.object({
  unite: z.enum(["m", "cm"]).catch("m").default("m"),
  decimales: z.coerce.number().int().min(0).max(3).catch(2).default(2),
  style: z.enum(["obliques", "fleches"]).catch("obliques").default("obliques"),
  texte: z.coerce.number().min(0).max(6).catch(0).default(0), // mm imprimés ; 0 = selon l'échelle
});

// -----------------------------------------------------------------------------
// V1.9 : climat du projet, annexes et équipements extérieurs (varangue, cuisine extérieure, guérite…)
// -----------------------------------------------------------------------------

export const TYPES_ANNEXE = [
  "varangue",
  "cuisine-exterieure",
  "aire-lavage",
  "douche-exterieure",
  "wc-exterieur",
  "logement-gardien",
  "guerite",
  "citerne",
  "chateau-eau",
  "forage",
  "groupe-electrogene",
  "panneaux-solaires",
  "patio",
] as const;
export type TypeAnnexe = (typeof TYPES_ANNEXE)[number];
/**
 * Annexe : élément construit hors du volume principal. (x, y) = centre (repère du plan), `largeur` le long de l'axe
 * de l'annexe, `rotation` en degrés (sens inverse des aiguilles d'une montre). `attachee` : accolée au bâtiment
 * (varangue, cuisine extérieure…), elle suit la maison quand on la déplace et compte dans l'emprise au sol.
 */
export const AnnexeSchema = z.object({
  id: Id,
  type: z.enum(TYPES_ANNEXE),
  nom: z.string().max(60).optional().catch(undefined),
  catalogueId: z.string().max(60).optional().catch(undefined),
  niveauId: z.string().max(60).optional().catch(undefined),
  x: z.coerce.number().min(-1000).max(1000),
  y: z.coerce.number().min(-1000).max(1000),
  largeur: metres(3, 0.3, 60),
  profondeur: metres(3, 0.3, 60),
  rotation: z.coerce.number().min(-360).max(360).catch(0).default(0),
  hauteur: z.coerce.number().min(0.1).max(20).optional().catch(undefined),
  attachee: z.boolean().default(false),
  /** côté du bâtiment contre lequel l'annexe est accolée (direction de la façade, repère du plan) */
  cote: z.enum(["sud", "nord", "est", "ouest"]).optional().catch(undefined),
});
export type Annexe = z.infer<typeof AnnexeSchema>;
/**
 * V1.10 — Variantes d'un même programme. Chaque variante garde un projet complet (revalidé quand on la
 * choisit) ; `programme` est le programme normalisé rendu par l'IA (ou lu dans le texte), pour régénérer
 * une variante sans nouvel appel à l'IA. `choisie` : variante devenue le projet en cours.
 */
export const VarianteStockeeSchema = z.object({
  id: Id,
  famille: z.enum(["compacte", "L", "patio", "etage", "plain-pied"]).catch("compacte"),
  nom: z.string().max(160),
  description: z.string().max(400).default(""),
  date: z.string().max(30),
  favori: z.boolean().default(false),
  graine: z.coerce.number().int().min(0).max(50).catch(0).default(0),
  projet: z.unknown(),
  avertissements: z.array(z.string().max(600)).max(40).default([]).catch([]),
});
export const VariantesSchema = z.object({
  programme: z.unknown().optional(),
  demande: z.string().max(4000).optional().catch(undefined),
  liste: z.array(VarianteStockeeSchema).max(8).default([]),
  ecartees: z.array(z.object({ famille: z.string().max(30), nom: z.string().max(80), raison: z.string().max(600) })).max(10).default([]).catch([]),
  choisie: z.string().max(80).optional().catch(undefined),
  date: z.string().max(30).optional().catch(undefined),
});
export const ClimatSchema = z.object({
  ville: z.string().max(60).default("porto-novo"),
  trottoir: z.boolean().default(true), // trottoir périphérique en pente (évacuation des eaux)
});
export type Climat = z.infer<typeof ClimatSchema>;

// V1.11 : plan existant importé (DXF, image, PDF) — gardé en calque de fond et noté dans la fiche de suivi
export const SOURCES_IMPORT = ["dxf", "image", "pdf"] as const;
export const FondSchema = z.object({
  source: z.enum(SOURCES_IMPORT).catch("image"),
  fichier: z.string().max(200).default("plan"),
  date: z.string().max(40).default(""),
  image: z.string().max(6_000_000), // image du plan d'origine (data URL JPEG, PNG ou SVG)
  x: z.coerce.number().min(-1000).max(1000).default(0), // coin bas-gauche de l'image dans le plan (m)
  y: z.coerce.number().min(-1000).max(1000).default(0),
  largeur: z.coerce.number().min(0.5).max(2000), // taille réelle de l'image (m)
  hauteur: z.coerce.number().min(0.5).max(2000),
  opacite: z.coerce.number().min(0.05).max(1).catch(0.5).default(0.5),
  visible: z.boolean().catch(true).default(true),
  niveauId: z.string().max(60).optional().catch(undefined),
});
export const OrigineSchema = z.object({
  fichier: z.string().max(200),
  source: z.enum(SOURCES_IMPORT).catch("image"),
  date: z.string().max(40),
  detail: z.string().max(400).optional().catch(undefined),
});

export const ProjetSchema = z.object({
  version: z.literal(1).default(1),
  nom: z.string().max(120).default("Nouveau projet"),
  statut: z.enum(["brouillon", "valide"]).default("brouillon"),
  niveaux: z.array(NiveauSchema).min(1),
  murs: z.array(MurSchema).default([]),
  portes: z.array(OuvertureSchema).default([]),
  fenetres: z.array(OuvertureSchema).default([]),
  dalles: z.array(DalleSchema).default([]),
  pieces: z.array(PieceSchema).default([]),
  mobilier: z.array(MobilierSchema).default([]),
  cotes: z.array(CoteSchema).default([]),
  textes: z.array(TexteSchema).default([]),
  structure: StructureSchema.default({}),
  etudeSol: EtudeSolSchema.optional(),
  discussion: z.array(MessageDiscussionSchema).max(200).default([]),
  meublesPerso: z.array(MeublePersoSchema).max(100).default([]),
  repere: RepereSchema.optional(),
  terrain: TerrainSchema.optional(),
  toiture: ToitureSchema.optional(),
  dossier: DossierSchema.optional(),
  // V2
  escaliers: z.array(EscalierSchema).default([]),
  gardeCorps: z.array(GardeCorpsSchema).default([]),
  luminaires: z.array(LuminaireSchema).default([]),
  rampes: z.array(RampeSchema).default([]),
  toitures: z.array(ZoneToitureSchema).max(20).default([]), // zones de toiture différentes
  niveauActif: z.string().max(60).optional(), // niveau affiché dans le plan 2D
  regles: z.record(z.string(), z.coerce.number()).optional(), // règles modifiées (« escaliers.echappeeMin » → 2,1)
  // surface habitable demandée (m²) : au total (tous niveaux) ou par niveau
  cibleSurface: z.object({ valeur: z.coerce.number().min(5).max(5000), parNiveau: z.boolean().default(false) }).optional(),
  // V1.7 : réglages des cotes (unité, décimales, style des extrémités, taille du texte imprimé)
  cotation: CotationSchema.optional(),
  // V1.7 : journal des actions importantes (date et heure), enregistré avec le projet
  journal: z.array(EvenementJournalSchema).max(500).optional().catch(undefined),
  // V1.9 : climat (ville, trottoir) et annexes extérieures
  climat: ClimatSchema.optional().catch(undefined),
  annexes: z.array(AnnexeSchema).max(40).optional().catch(undefined),
  // V1.10 : variantes gardées (onglet Variantes) et programme qui les a produites (régénération sans IA)
  variantes: VariantesSchema.optional().catch(undefined),
  // V1.11 : plan d'origine importé (calque de fond affichable ou masquable) et référence du fichier
  fond: FondSchema.optional().catch(undefined),
  origine: OrigineSchema.optional().catch(undefined),
});

// Les « types » TypeScript, déduits automatiquement des schémas
export type Point = z.infer<typeof PointSchema>;
export type Repere = z.infer<typeof RepereSchema>;
export type Guide = z.infer<typeof GuideSchema>;
export type Niveau = z.infer<typeof NiveauSchema>;
export type Mur = z.infer<typeof MurSchema>;
export type Ouverture = z.infer<typeof OuvertureSchema>;
export type Dalle = z.infer<typeof DalleSchema>;
export type Piece = z.infer<typeof PieceSchema>;
export type Mobilier = z.infer<typeof MobilierSchema>;
export type Revetement = z.infer<typeof RevetementSchema>;
export type Protection = (typeof PROTECTIONS)[number];
export type Projet = z.infer<typeof ProjetSchema>;
export type Fond = z.infer<typeof FondSchema>;
export type Origine = z.infer<typeof OrigineSchema>;
export type Cote = z.infer<typeof CoteSchema>;
export type Attache = NonNullable<z.infer<typeof AttacheSchema>>;
export type ModeCote = (typeof MODES_COTE)[number];
export type Texte = z.infer<typeof TexteSchema>;
export type Structure = z.infer<typeof StructureSchema>;
export type EtudeSol = z.infer<typeof EtudeSolSchema>;
export type Proposition = z.infer<typeof PropositionSchema>;
export type MessageDiscussion = z.infer<typeof MessageDiscussionSchema>;
export type MeublePerso = z.infer<typeof MeublePersoSchema>;
export type Terrain = z.infer<typeof TerrainSchema>;
export type Borne = z.infer<typeof BorneSchema>;
export type Limite = z.infer<typeof LimiteSchema>;
export type Existant = z.infer<typeof ExistantSchema>;
export type Amenagement = z.infer<typeof AmenagementSchema>;
export type Toiture = z.infer<typeof ToitureSchema>;
export type ReglagesDossier = z.infer<typeof DossierSchema>;
export type ZoneToiture = z.infer<typeof ZoneToitureSchema>;
export type Escalier = z.infer<typeof EscalierSchema>;
export type GardeCorps = z.infer<typeof GardeCorpsSchema>;
export type Luminaire = z.infer<typeof LuminaireSchema>;
export type Rampe = z.infer<typeof RampeSchema>;
export type TypeNiveau = (typeof TYPES_NIVEAU)[number];

// Les familles d'éléments sélectionnables dans l'éditeur
export type Famille = "murs" | "portes" | "fenetres" | "dalles" | "pieces" | "mobilier" | "cotes" | "textes" | "escaliers" | "gardeCorps" | "luminaires" | "rampes";
export const FAMILLES: Famille[] = ["murs", "portes", "fenetres", "dalles", "pieces", "mobilier", "cotes", "textes", "escaliers", "gardeCorps", "luminaires", "rampes"];
/** Familles posées sur un niveau (champ niveauId) */
export const FAMILLES_NIVEAU = ["murs", "dalles", "pieces", "mobilier", "cotes", "textes", "escaliers", "gardeCorps", "luminaires", "rampes"] as const;
export type Selection = { famille: Famille; id: string } | null;

// -----------------------------------------------------------------------------
// Vérification complète : la forme (Zod) + la cohérence (références, positions)
// -----------------------------------------------------------------------------

export type ResultatVerification =
  | { ok: true; projet: Projet }
  | { ok: false; erreurs: string[] };

export function verifierProjet(donnees: unknown): ResultatVerification {
  const resultat = ProjetSchema.safeParse(donnees);
  if (!resultat.success) {
    const erreurs = resultat.error.issues
      .slice(0, 15)
      .map((i) => `${i.path.join(".") || "(racine)"} : ${i.message}`);
    return { ok: false, erreurs };
  }
  const projet = resultat.data;
  const erreurs: string[] = [];

  // 1. Les identifiants doivent être uniques
  const vus = new Set<string>();
  for (const famille of ["niveaux", "murs", "portes", "fenetres", "dalles", "pieces", "mobilier", "cotes", "textes", "escaliers", "gardeCorps", "luminaires", "rampes"] as const) {
    for (const el of projet[famille]) {
      if (vus.has(el.id)) erreurs.push(`identifiant en double : « ${el.id} »`);
      vus.add(el.id);
    }
  }

  // 2. Les références doivent exister
  const niveaux = new Set(projet.niveaux.map((n) => n.id));
  const murs = new Map(projet.murs.map((m) => [m.id, m]));
  for (const el of [...projet.murs, ...projet.dalles, ...projet.pieces, ...projet.mobilier, ...projet.cotes, ...projet.textes, ...projet.escaliers, ...projet.gardeCorps, ...projet.luminaires, ...projet.rampes]) {
    if (!niveaux.has(el.niveauId)) erreurs.push(`« ${el.id} » : niveau « ${el.niveauId} » inconnu`);
  }
  for (const m of projet.murs) {
    if (Math.hypot(m.fin.x - m.debut.x, m.fin.y - m.debut.y) < 0.05) {
      erreurs.push(`mur « ${m.id} » : longueur nulle`);
    }
  }

  // 3. Chaque porte / fenêtre doit tenir dans son mur
  for (const o of [...projet.portes, ...projet.fenetres]) {
    const mur = murs.get(o.murId);
    if (!mur) {
      erreurs.push(`« ${o.id} » : mur « ${o.murId} » inconnu`);
      continue;
    }
    const longueur = Math.hypot(mur.fin.x - mur.debut.x, mur.fin.y - mur.debut.y);
    if (o.position - o.largeur / 2 < -0.01 || o.position + o.largeur / 2 > longueur + 0.01) {
      erreurs.push(
        `« ${o.id} » : l'ouverture (centre à ${o.position} m, largeur ${o.largeur} m) dépasse du mur « ${mur.id} » (longueur ${longueur.toFixed(2)} m)`,
      );
    }
    if (o.allege + o.hauteur > mur.hauteur + 0.01) {
      erreurs.push(`« ${o.id} » : l'ouverture est plus haute que le mur « ${mur.id} »`);
    }
  }

  // 4. Les éléments du catalogue doivent exister (meubles inconnus...)
  erreurs.push(...verifierIdsCatalogue(projet));

  return erreurs.length ? { ok: false, erreurs: erreurs.slice(0, 15) } : { ok: true, projet };
}
