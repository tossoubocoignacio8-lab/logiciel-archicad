/**
 * catalogue/index.ts — LES BIBLIOTHÈQUES D'ÉLÉMENTS
 * ==================================================
 *
 * Les données sont dans le dossier « catalogue/ » à la racine du projet (fichiers JSON).
 * Ce fichier :
 *   1. lit ces fichiers et VÉRIFIE leur forme (Zod) : une faute de frappe dans un JSON
 *      donne une erreur claire au démarrage et dans « npm test » ;
 *   2. fournit des fonctions pour retrouver un élément, ses couleurs, ses couches, sa forme 3D.
 *
 * Pour ajouter un élément : voir LISEZMOI.md, partie « Ajouter un élément au catalogue ».
 */

import annexesJSON from "../../catalogue/annexes.json";
import { z } from "zod";
import type { MeublePerso, Mobilier, Mur, Point, Projet } from "../modele/schema";

import materiauxJSON from "../../catalogue/materiaux.json";
import mursJSON from "../../catalogue/murs.json";
import portesJSON from "../../catalogue/portes.json";
import fenetresJSON from "../../catalogue/fenetres.json";
import solsJSON from "../../catalogue/sols.json";
import revetementsJSON from "../../catalogue/revetements-muraux.json";
import mobilierJSON from "../../catalogue/mobilier.json";
import decorationJSON from "../../catalogue/decoration.json";
import formesJSON from "../../catalogue/formes.json";
import mobilierMondeJSON from "../../catalogue/mobilier-monde.json";
import formesMondeJSON from "../../catalogue/formes-monde.json";
import { TYPES_ESCALIERS, TYPES_GARDE_CORPS, TYPES_LUMINAIRES } from "./v2";

// ---------------------------------------------------------------------------
// 1. La forme attendue de chaque fichier
// ---------------------------------------------------------------------------

const Couleur = z.string().regex(/^#[0-9a-fA-F]{6}$/, "couleur attendue au format #RRGGBB");
const Id = z.string().regex(/^[a-z0-9-]+$/, "identifiant : minuscules, chiffres et tirets uniquement");
const Base = {
  id: Id,
  nom: z.string().min(2),
  categorie: z.string().min(2),
  motsCles: z.array(z.string()).optional(),
  description: z.string().optional(), // phrase courte affichée dans le panneau des propriétés
};
const Format = z.tuple([z.number().positive(), z.number().positive()]);

export const MateriauCatSchema = z.object({
  ...Base,
  couleur: Couleur,
  motif: z.enum(["uni", "blocs", "briques", "pierre", "bois", "tole", "tuiles", "isolant"]).default("uni"),
  alias: z.array(z.string()).optional(),
  ifc: z.object({ categorie: z.string(), masseVolumique: z.number().positive(), conductivite: z.number().positive() }),
});

export const CoucheSchema = z.object({
  materiau: Id,
  epaisseur: z.number().positive().max(1),
  fonction: z.enum(["structure", "enduit", "isolant", "parement", "finition", "air"]),
});

export const TypeMurSchema = z.object({
  ...Base,
  hauteur: z.number().positive().default(2.7),
  enduit: z.boolean(),
  couches: z.array(CoucheSchema).min(1),
  ifc: z.object({
    typePredefini: z.enum(["STANDARD", "SOLIDWALL", "PARTITIONING", "SHEAR", "PARAPET", "USERDEFINED"]),
    porteur: z.boolean(),
    exterieur: z.boolean(),
  }),
});

export const TypePorteSchema = z.object({
  ...Base,
  largeur: z.number().min(0.3).max(10),
  hauteur: z.number().min(0.3).max(10),
  materiau: Id,
  couleur: Couleur,
  fonctionnement: z.enum(["battant", "double-battant", "coulissant", "galandage", "pliant", "sectionnelle", "basculante"]),
  vitrage: z.number().min(0).max(1).default(0),
  ifc: z.object({
    typePredefini: z.enum(["DOOR", "GATE"]),
    operation: z.string(),
    operationLibre: z.string().optional(),
    exterieur: z.boolean(),
  }),
});

export const TypeFenetreSchema = z.object({
  ...Base,
  largeur: z.number().min(0.3).max(10),
  hauteur: z.number().min(0.3).max(10),
  allege: z.number().min(0).max(5),
  materiau: Id,
  couleur: Couleur,
  fonctionnement: z.enum(["battant", "coulissant", "oscillo-battant", "fixe", "soufflet", "nacos", "toit", "claustra"]),
  vantaux: z.number().int().min(1).max(6),
  protection: z.enum(["aucune", "volets", "volet-roulant", "grille"]),
  ifc: z.object({
    typePredefini: z.enum(["WINDOW", "SKYLIGHT"]),
    partitionnement: z.string(),
    operation: z.string(),
  }),
});

export const SolSchema = z.object({
  ...Base,
  couleur: Couleur,
  motif: z.enum(["carreaux", "lames", "uni", "terrazzo", "dalles"]),
  format: Format.optional(),
  epaisseur: z.number().positive(),
  alias: z.array(z.string()).optional(),
  ifc: z.object({ materiau: z.string() }),
});

export const RevetementMuralSchema = z.object({
  ...Base,
  couleur: Couleur,
  couleurModifiable: z.boolean(),
  motif: z.enum(["uni", "carreaux", "pierre", "lames", "motifs"]),
  format: Format.optional(),
  epaisseur: z.number().positive(),
  ifc: z.object({ materiau: z.string() }),
});

export const ObjetSchema = z.object({
  ...Base,
  forme: z.string(),
  largeur: z.number().positive(),
  profondeur: z.number().positive(),
  hauteur: z.number().positive(),
  altitude: z.number().min(0).default(0),
  couleurs: z.object({ principal: Couleur, secondaire: Couleur.optional(), accent: Couleur.optional() }),
  ifc: z.object({
    classe: z.enum(["IfcFurniture", "IfcSanitaryTerminal", "IfcElectricAppliance", "IfcLightFixture", "IfcTank"]),
    typePredefini: z.string(),
  }),
  styles: z.array(z.string()).optional(), // « scandinave », « japonais »... (filtre de la bibliothèque)
  pieces: z.array(z.string()).optional(), // pièces où on le trouve (filtre « par pièce »)
  // règles de pose pour le vérificateur (sinon déduites de la forme : voir lib/verification/regles.ts)
  pose: z
    .object({
      contreMur: z.boolean().optional(),
      avant: z.number().min(0).max(3).optional(),
      cotes: z.number().min(0).max(3).optional(),
      siege: z.boolean().optional(),
      table: z.boolean().optional(),
      mural: z.boolean().optional(),
      exterieur: z.boolean().optional(),
    })
    .optional(),
});

const Trois = z.tuple([z.number(), z.number(), z.number()]);
const SolideRecette = z.discriminatedUnion("t", [
  z.object({ t: z.literal("b"), c: Trois, d: Trois, col: z.string(), op: z.number().optional(), pointille: z.boolean().optional() }),
  z.object({ t: z.literal("c"), c: Trois, r: z.number().positive(), h: z.number().positive(), col: z.string(), op: z.number().optional(), pointille: z.boolean().optional() }),
]);
const TraitPlan = z.discriminatedUnion("t", [
  z.object({ t: z.literal("l"), p: z.tuple([z.number(), z.number(), z.number(), z.number()]) }),
  z.object({ t: z.literal("o"), c: z.tuple([z.number(), z.number()]), r: z.number().positive() }),
  z.object({ t: z.literal("r"), c: z.tuple([z.number(), z.number()]), d: z.tuple([z.number(), z.number()]) }),
  z.object({ t: z.literal("pl"), p: z.array(z.number()).min(4) }),
]);
export const RecetteSchema = z.object({ ref: Trois, solides: z.array(SolideRecette).min(1), plan: z.array(TraitPlan).optional() });

export type MateriauCat = z.infer<typeof MateriauCatSchema>;
export type Couche = z.infer<typeof CoucheSchema>;
export type TypeMur = z.infer<typeof TypeMurSchema>;
export type TypePorte = z.infer<typeof TypePorteSchema>;
export type TypeFenetre = z.infer<typeof TypeFenetreSchema>;
export type Sol = z.infer<typeof SolSchema>;
export type RevetementMural = z.infer<typeof RevetementMuralSchema>;
export type Objet = z.infer<typeof ObjetSchema>;
export type Recette = z.infer<typeof RecetteSchema>;

// ---------------------------------------------------------------------------
// 2. Lecture des fichiers (avec un message clair en cas d'erreur)
// ---------------------------------------------------------------------------

function lire<T extends z.ZodTypeAny>(fichier: string, schema: T, donnees: { elements: unknown[] }): z.infer<T>[] {
  return donnees.elements.map((el, i) => {
    const r = schema.safeParse(el);
    if (!r.success) {
      const id = (el as { id?: string })?.id ?? `n°${i + 1}`;
      const pb = r.error.issues.map((x) => `${x.path.join(".")} : ${x.message}`).join(" ; ");
      throw new Error(`Catalogue « ${fichier} », élément « ${id} » invalide : ${pb}`);
    }
    return r.data;
  });
}

export const MATERIAUX: MateriauCat[] = lire("materiaux.json", MateriauCatSchema, materiauxJSON);
export const TYPES_MURS: TypeMur[] = lire("murs.json", TypeMurSchema, mursJSON);
export const TYPES_PORTES: TypePorte[] = lire("portes.json", TypePorteSchema, portesJSON);
export const TYPES_FENETRES: TypeFenetre[] = lire("fenetres.json", TypeFenetreSchema, fenetresJSON);
export const SOLS: Sol[] = lire("sols.json", SolSchema, solsJSON);
export const REVETEMENTS_MURAUX: RevetementMural[] = lire("revetements-muraux.json", RevetementMuralSchema, revetementsJSON);
export const MOBILIER: Objet[] = [...lire("mobilier.json", ObjetSchema, mobilierJSON), ...lire("mobilier-monde.json", ObjetSchema, mobilierMondeJSON)];
export const DECORATION: Objet[] = lire("decoration.json", ObjetSchema, decorationJSON);
export const FORMES: Record<string, Recette> = Object.fromEntries(
  Object.entries({ ...formesJSON.formes, ...formesMondeJSON.formes }).map(([nom, f]) => {
    const r = RecetteSchema.safeParse(f);
    if (!r.success) throw new Error(`Catalogue « formes.json », forme « ${nom} » invalide : ${r.error.issues[0]?.message}`);
    return [nom, r.data];
  }),
);

/** Les 8 bibliothèques, dans l'ordre du panneau « Bibliothèque » */
export type Genre = "murs" | "portes" | "fenetres" | "materiaux" | "sols" | "revetements" | "mobilier" | "decoration" | "escaliers" | "gardecorps" | "eclairage" | "annexes";
export type ElementBiblio = { id: string; nom: string; categorie: string; motsCles?: string[]; styles?: string[]; pieces?: string[]; largeur?: number; profondeur?: number; climat?: boolean };

/** V1.9 : éléments mis en avant pour le climat chaud et humide (BTC, claustras, enduits clairs, portes à imposte) */
export function adapteAuClimat(genre: Genre, e: ElementBiblio): boolean {
  if (genre === "annexes") return true;
  if (genre === "murs") return /btc|terre/i.test(`${e.id} ${e.categorie}`) || /enduit chaux/i.test(e.nom);
  if (genre === "fenetres") return /claustra|persienne|nacos/i.test(`${e.id} ${e.nom} ${e.categorie}`);
  if (genre === "portes") return /imposte|persienne/i.test(`${e.id} ${e.nom}`);
  if (genre === "materiaux") return ["btc", "enduit-chaux", "claustra-beton"].includes(e.id) || /^peinture-(blanc|blanche|claire)/.test(e.id);
  if (genre === "revetements") return /chaux|clair|blanc/i.test(`${e.id} ${e.nom}`);
  return false;
}
export const BIBLIOTHEQUES: { genre: Genre; nom: string; elements: ElementBiblio[] }[] = [
  { genre: "mobilier", nom: "Mobilier", elements: MOBILIER },
  { genre: "decoration", nom: "Décoration", elements: DECORATION },
  { genre: "murs", nom: "Murs", elements: TYPES_MURS },
  { genre: "portes", nom: "Portes", elements: TYPES_PORTES },
  { genre: "fenetres", nom: "Fenêtres", elements: TYPES_FENETRES },
  { genre: "sols", nom: "Sols", elements: SOLS },
  { genre: "revetements", nom: "Revêtements muraux", elements: REVETEMENTS_MURAUX },
  { genre: "materiaux", nom: "Matériaux", elements: MATERIAUX },
  // V2 : escaliers, garde-corps et éclairage (catalogue/escaliers.json, garde-corps.json, eclairage.json)
  { genre: "escaliers", nom: "Escaliers", elements: TYPES_ESCALIERS.map((t) => ({ id: t.id, nom: t.nom, categorie: t.categorie ?? "Escaliers", largeur: t.largeur })) },
  { genre: "gardecorps", nom: "Garde-corps", elements: TYPES_GARDE_CORPS.map((t) => ({ id: t.id, nom: t.nom, categorie: t.categorie ?? "Garde-corps" })) },
  { genre: "eclairage", nom: "Éclairage", elements: TYPES_LUMINAIRES.map((t) => ({ id: t.id, nom: t.nom, categorie: t.categorie ?? "Éclairage", largeur: t.longueur ?? t.diametre, profondeur: t.diametre })) },
  // V1.9 : espaces et équipements extérieurs (catalogue/annexes.json)
  {
    genre: "annexes",
    nom: "Extérieurs",
    elements: (annexesJSON.annexes as { type: string; nom: string; largeur: number; profondeur: number; description: string; metre: string }[]).map((a) => ({
      id: `annexe-${a.type}`,
      nom: a.nom,
      categorie: ["citerne", "chateau-eau", "forage", "groupe-electrogene", "panneaux-solaires"].includes(a.type) ? "Équipements" : "Espaces extérieurs",
      motsCles: [a.description, a.type.replace(/-/g, " ")],
      largeur: a.largeur,
      profondeur: a.profondeur,
    })),
  },
];

// Index : identifiant → élément (tous genres confondus)
const INDEX = new Map<string, { genre: Genre; element: unknown }>();
for (const b of BIBLIOTHEQUES) {
  for (const el of b.elements) {
    if (INDEX.has(el.id)) throw new Error(`Catalogue : identifiant « ${el.id} » utilisé deux fois`);
    INDEX.set(el.id, { genre: b.genre, element: el });
  }
}
// Chaque meuble doit avoir une forme connue
for (const o of [...MOBILIER, ...DECORATION]) {
  if (!FORMES[o.forme]) throw new Error(`Catalogue : le meuble « ${o.id} » utilise une forme inconnue « ${o.forme} »`);
}
// Chaque couche, porte et fenêtre doit utiliser un matériau connu
for (const t of TYPES_MURS) for (const c of t.couches) {
  if (!MATERIAUX.some((m) => m.id === c.materiau)) throw new Error(`Catalogue : le mur « ${t.id} » utilise un matériau inconnu « ${c.materiau} »`);
}
for (const t of [...TYPES_PORTES, ...TYPES_FENETRES]) {
  if (!MATERIAUX.some((m) => m.id === t.materiau)) throw new Error(`Catalogue : « ${t.id} » utilise un matériau inconnu « ${t.materiau} »`);
}

/** Genre d'un identifiant du catalogue (ou null s'il n'existe pas) */
export function genreDe(id: string): Genre | null {
  return INDEX.get(id)?.genre ?? (MEUBLES_PERSO.has(id) ? "mobilier" : null);
}

// Éléments proposés par défaut
export const DEFAUTS = {
  mur: "mur-parpaing-20-enduit",
  cloison: "cloison-platre-72",
  porte: "porte-battante-83",
  fenetre: "fenetre-battante-2v-120",
  sol: "sol-carrelage-45x45",
} as const;

// ---------------------------------------------------------------------------
// 3. Recherches
// ---------------------------------------------------------------------------

const simplifier = (t: string) =>
  t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[×x]/g, "x");

/** Matériau à partir de son identifiant ou d'un ancien nom (« béton », « bois »...) */
export function trouverMateriau(nom: string | undefined): MateriauCat | undefined {
  if (!nom) return undefined;
  const s = simplifier(nom);
  return MATERIAUX.find((m) => m.id === nom || m.alias?.some((a) => simplifier(a) === s) || simplifier(m.nom) === s);
}
export const typeMur = (id?: string) => (id ? TYPES_MURS.find((t) => t.id === id) : undefined);
export const typePorte = (id?: string) => (id ? TYPES_PORTES.find((t) => t.id === id) : undefined);
export const typeFenetre = (id?: string) => (id ? TYPES_FENETRES.find((t) => t.id === id) : undefined);
export const revetementMural = (id?: string) => (id ? REVETEMENTS_MURAUX.find((t) => t.id === id) : undefined);
export const objetCatalogue = (id?: string): Objet | undefined =>
  id ? MOBILIER.find((o) => o.id === id) ?? DECORATION.find((o) => o.id === id) ?? MEUBLES_PERSO.get(id)?.objet : undefined;

// ---------------------------------------------------------------------------
// Meubles « sur mesure » (générés par l'IA ou importés) : enregistrés dans le projet
// ---------------------------------------------------------------------------

const MEUBLES_PERSO = new Map<string, { objet: Objet; recette: Recette; source: MeublePerso }>();

/** Le meuble perso tel qu'enregistré (pour le recopier dans un projet qui ne l'a pas encore) */
export const meublePersoSource = (id: string): MeublePerso | undefined => MEUBLES_PERSO.get(id)?.source;

/** Transforme un meuble perso du projet en élément de catalogue (avec sa forme) */
export function objetPerso(m: MeublePerso): { objet: Objet; recette: Recette } {
  const objet: Objet = {
    id: m.id,
    nom: m.nom,
    categorie: m.categorie,
    forme: m.id,
    largeur: m.largeur,
    profondeur: m.profondeur,
    hauteur: m.hauteur,
    altitude: 0,
    couleurs: { principal: m.couleur },
    ifc: { classe: "IfcFurniture", typePredefini: "USERDEFINED" },
    motsCles: ["sur mesure", "perso"],
  };
  const recette: Recette = { ref: [m.largeur, m.profondeur, m.hauteur], solides: m.solides.map((s) => ({ ...s })) as Recette["solides"] };
  return { objet, recette };
}

/** Déclare les meubles perso d'un projet (à appeler quand le projet change) */
export function enregistrerMeublesPerso(liste: MeublePerso[] | undefined) {
  for (const m of liste ?? []) {
    const r = objetPerso(m);
    MEUBLES_PERSO.set(m.id, { ...r, source: m });
    FORMES[m.id] = r.recette;
  }
}

/** Styles proposés dans le filtre de la bibliothèque */
export const STYLES = ["scandinave", "japonais", "industriel", "marocain", "africain contemporain", "classique français", "américain", "méditerranéen", "tropical", "minimaliste"];

/** Pièces où l'on trouve un meuble (champ « pieces », sinon sa catégorie) */
export function piecesDe(o: { categorie: string; pieces?: string[] }): string[] {
  if (o.pieces?.length) return o.pieces;
  const c = o.categorie;
  const table: Record<string, string[]> = { "Salle à manger": ["Salle à manger"], Plantes: ["Salon"], Tapis: ["Salon", "Chambre"], Luminaires: ["Salon", "Chambre"], Rideaux: ["Salon", "Chambre"], "Cadres et miroirs": ["Salon", "Chambre", "Salle d'eau"], Rangements: ["Salon", "Chambre"], Textiles: ["Salon", "Chambre"] };
  return table[c] ?? [c];
}

/** Revêtement de sol à partir de son identifiant ou d'un ancien nom (« carrelage », « parquet ») */
export function trouverSol(id: string | undefined): Sol | undefined {
  if (!id) return undefined;
  const s = simplifier(id);
  return SOLS.find((x) => x.id === id || x.alias?.some((a) => simplifier(a) === s));
}

/** Recherche plein texte (nom, catégorie, identifiant, mots-clés), sans tenir compte des accents */
export function rechercher<T extends { id: string; nom: string; categorie: string; motsCles?: string[] }>(elements: T[], texte: string): T[] {
  const mots = simplifier(texte).split(/\s+/).filter(Boolean);
  if (!mots.length) return elements;
  return elements.filter((el) => {
    const t = simplifier([el.nom, el.categorie, el.id, ...(el.motsCles ?? [])].join(" "));
    return mots.every((m) => t.includes(m));
  });
}

// ---------------------------------------------------------------------------
// 4. Couleurs
// ---------------------------------------------------------------------------

// Anciennes couleurs (projets V1) pour les noms qui ne sont plus dans le catalogue
const COULEURS_ANCIENNES: Record<string, string> = { carrelage: "#d9d2c3", parquet: "#d4a96a" };

/** Couleur d'un matériau, d'un sol ou d'un revêtement (gris si inconnu) */
export function couleurMateriau(nom: string | undefined): string {
  if (!nom) return "#b0b0b0";
  return (
    trouverMateriau(nom)?.couleur ??
    trouverSol(nom)?.couleur ??
    revetementMural(nom)?.couleur ??
    COULEURS_ANCIENNES[nom] ??
    "#b0b0b0"
  );
}

/** Mélange deux couleurs #RRGGBB (t = 0 → a, t = 1 → b) */
export function melanger(a: string, b: string, t: number): string {
  const ca = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const cb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return "#" + ca.map((v, i) => Math.round(v + (cb[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------------------
// 5. Murs : composition en couches
// ---------------------------------------------------------------------------

export type CoucheMur = Couche & { couleur: string; nom: string };

/**
 * Les couches réelles d'un mur, de la face DROITE vers la face GAUCHE.
 * Si l'épaisseur du mur a été modifiée à la main, la couche « structure » absorbe la différence.
 * Un mur sans type est fait d'une seule couche de son matériau.
 */
export function couchesDuMur(mur: Pick<Mur, "typeId" | "epaisseur" | "materiau">): CoucheMur[] {
  const type = typeMur(mur.typeId);
  const habiller = (c: Couche): CoucheMur => {
    const m = trouverMateriau(c.materiau);
    return { ...c, couleur: m?.couleur ?? couleurMateriau(c.materiau), nom: m?.nom ?? c.materiau };
  };
  if (!type) {
    const m = trouverMateriau(mur.materiau);
    return [habiller({ materiau: m?.id ?? mur.materiau, epaisseur: mur.epaisseur, fonction: "structure" })];
  }
  const couches = type.couches.map((c) => ({ ...c }));
  const total = couches.reduce((s, c) => s + c.epaisseur, 0);
  const diff = mur.epaisseur - total;
  if (Math.abs(diff) > 1e-6) {
    const i = Math.max(0, couches.findIndex((c) => c.fonction === "structure"));
    const nouvelle = couches[i].epaisseur + diff;
    if (nouvelle >= 0.005) couches[i].epaisseur = nouvelle;
    else {
      const f = mur.epaisseur / total; // mur très fin : on réduit tout proportionnellement
      couches.forEach((c) => (c.epaisseur *= f));
    }
  }
  return couches.map(habiller);
}

/** Épaisseur totale d'un type de mur */
export const epaisseurType = (t: TypeMur) => Math.round(t.couches.reduce((s, c) => s + c.epaisseur, 0) * 10000) / 10000;

/** Matériau principal (structure) d'un type de mur */
export const materiauStructure = (t: TypeMur) => (t.couches.find((c) => c.fonction === "structure") ?? t.couches[0]).materiau;

/** Couleur visible d'une face de mur : revêtement s'il y en a un, sinon la couche extérieure */
export function couleurFace(mur: Mur, face: "gauche" | "droite"): string {
  const rev = face === "gauche" ? mur.revetementGauche : mur.revetementDroite;
  if (rev) return rev.couleur ?? revetementMural(rev.id)?.couleur ?? "#cccccc";
  const couches = couchesDuMur(mur);
  return (face === "droite" ? couches[0] : couches[couches.length - 1]).couleur;
}

// ---------------------------------------------------------------------------
// 6. Mobilier : dimensions, formes et position
// ---------------------------------------------------------------------------

/** Dimensions réelles d'un meuble (celles du projet, sinon celles du catalogue) */
export function dimensionsMobilier(m: Mobilier) {
  const o = objetCatalogue(m.catalogueId);
  return {
    largeur: m.largeur ?? o?.largeur ?? 0.5,
    profondeur: m.profondeur ?? o?.profondeur ?? 0.5,
    hauteur: m.hauteur ?? o?.hauteur ?? 0.5,
    altitude: m.altitude ?? o?.altitude ?? 0,
  };
}

export type Solide =
  | { t: "b"; cx: number; cy: number; z: number; dx: number; dy: number; dz: number; couleur: string; opacite: number; pointille: boolean }
  | { t: "c"; cx: number; cy: number; z: number; r: number; h: number; couleur: string; opacite: number; pointille: boolean };
export type TraitLocal =
  | { t: "l"; p: [number, number, number, number] }
  | { t: "o"; c: [number, number]; r: number }
  | { t: "r"; c: [number, number]; d: [number, number] }
  | { t: "pl"; p: number[] };

/**
 * Les solides d'un meuble dans son repère LOCAL (mètres, mis à l'échelle),
 * z compté depuis le bas de l'objet (ajouter l'altitude pour la hauteur réelle).
 */
export function formeMobilier(m: Mobilier): { solides: Solide[]; traits: TraitLocal[] } {
  const o = objetCatalogue(m.catalogueId);
  const recette = o ? FORMES[o.forme] : undefined;
  const d = dimensionsMobilier(m);
  if (!o || !recette) {
    // objet inconnu : une simple boîte
    return {
      solides: [{ t: "b", cx: 0, cy: 0, z: 0, dx: d.largeur, dy: d.profondeur, dz: d.hauteur, couleur: m.couleur ?? "#b0b0b0", opacite: 1, pointille: false }],
      traits: [],
    };
  }
  const [rl, rp, rh] = recette.ref;
  const sx = d.largeur / rl;
  const sy = d.profondeur / rp;
  const sz = d.hauteur / rh;
  const sr = Math.min(sx, sy);
  const principal = m.couleur ?? o.couleurs.principal;
  const secondaire = o.couleurs.secondaire ?? melanger(principal, "#000000", 0.25);
  const accent = o.couleurs.accent ?? secondaire;
  const couleur = (c: string) => (c === "principal" ? principal : c === "secondaire" ? secondaire : c === "accent" ? accent : c);
  const solides: Solide[] = recette.solides.map((s) =>
    s.t === "b"
      ? { t: "b", cx: s.c[0] * sx, cy: s.c[1] * sy, z: s.c[2] * sz, dx: s.d[0] * sx, dy: s.d[1] * sy, dz: s.d[2] * sz, couleur: couleur(s.col), opacite: s.op ?? 1, pointille: Boolean(s.pointille) }
      : { t: "c", cx: s.c[0] * sx, cy: s.c[1] * sy, z: s.c[2] * sz, r: s.r * sr, h: s.h * sz, couleur: couleur(s.col), opacite: s.op ?? 1, pointille: Boolean(s.pointille) },
  );
  const traits: TraitLocal[] = (recette.plan ?? []).map((t) => {
    if (t.t === "l") return { t: "l", p: [t.p[0] * sx, t.p[1] * sy, t.p[2] * sx, t.p[3] * sy] };
    if (t.t === "o") return { t: "o", c: [t.c[0] * sx, t.c[1] * sy], r: t.r * sr };
    if (t.t === "r") return { t: "r", c: [t.c[0] * sx, t.c[1] * sy], d: [t.d[0] * sx, t.d[1] * sy] };
    return { t: "pl", p: t.p.map((v, i) => v * (i % 2 ? sy : sx)) };
  });
  return { solides, traits };
}

/** Convertit un point du repère local d'un meuble en point du plan */
export function localVersPlan(m: Pick<Mobilier, "x" | "y" | "rotation">, lx: number, ly: number): Point {
  const a = (m.rotation * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: m.x + lx * c - ly * s, y: m.y + lx * s + ly * c };
}

/** Convertit un point du plan dans le repère local d'un meuble */
export function planVersLocal(m: Pick<Mobilier, "x" | "y" | "rotation">, p: Point): Point {
  const a = (m.rotation * Math.PI) / 180;
  const dx = p.x - m.x;
  const dy = p.y - m.y;
  return { x: dx * Math.cos(a) + dy * Math.sin(a), y: -dx * Math.sin(a) + dy * Math.cos(a) };
}

/** Les 4 coins (sur le plan) de l'encombrement d'un meuble */
export function empreinteMobilier(m: Mobilier): Point[] {
  const { largeur: l, profondeur: p } = dimensionsMobilier(m);
  return [
    localVersPlan(m, -l / 2, -p / 2),
    localVersPlan(m, l / 2, -p / 2),
    localVersPlan(m, l / 2, p / 2),
    localVersPlan(m, -l / 2, p / 2),
  ];
}

/** Coins (sur le plan) d'un solide d'un meuble — boîte : 4 coins ; cylindre : 8 points du cercle */
export function coinsSolide(m: Mobilier, s: Solide): Point[] {
  if (s.t === "b") {
    return [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) => localVersPlan(m, s.cx + (a * s.dx) / 2, s.cy + (b * s.dy) / 2));
  }
  return Array.from({ length: 8 }, (_, i) => localVersPlan(m, s.cx + s.r * Math.cos((i * Math.PI) / 4), s.cy + s.r * Math.sin((i * Math.PI) / 4)));
}

// ---------------------------------------------------------------------------
// 7. Vérification d'un projet (appelée par verifierProjet)
// ---------------------------------------------------------------------------

export function verifierIdsCatalogue(projet: Projet): string[] {
  const erreurs: string[] = [];
  const perso = new Set((projet.meublesPerso ?? []).map((p) => p.id));
  for (const m of projet.mobilier ?? []) {
    if (!objetCatalogue(m.catalogueId) && !perso.has(m.catalogueId)) erreurs.push(`meuble « ${m.id} » : « ${m.catalogueId} » n'existe pas dans le catalogue`);
  }
  for (const m of projet.murs) {
    if (m.typeId && !typeMur(m.typeId)) erreurs.push(`mur « ${m.id} » : type « ${m.typeId} » inconnu`);
  }
  for (const o of projet.portes) {
    if (o.typeId && !typePorte(o.typeId)) erreurs.push(`porte « ${o.id} » : type « ${o.typeId} » inconnu`);
  }
  for (const o of projet.fenetres) {
    if (o.typeId && !typeFenetre(o.typeId)) erreurs.push(`fenêtre « ${o.id} » : type « ${o.typeId} » inconnu`);
  }
  return erreurs;
}

// ---------------------------------------------------------------------------
// 8. Résumé du catalogue pour l'IA (texte compact)
// ---------------------------------------------------------------------------

const f2 = (v: number) => Number(v.toFixed(3)).toString();

export function resumeCataloguePourIA(compact = false): string {
  if (compact) return resumeCompact();
  const lignes: string[] = [];
  lignes.push("TYPES DE MURS (champ \"typeId\" du mur ; l'épaisseur du mur = épaisseur du type) :");
  for (const t of TYPES_MURS) lignes.push(`- ${t.id} : ${t.nom}, ${t.categorie}, épaisseur ${f2(epaisseurType(t))}`);
  lignes.push("TYPES DE PORTES (champ \"typeId\" de la porte ; largeur × hauteur) :");
  for (const t of TYPES_PORTES) lignes.push(`- ${t.id} : ${t.nom}, ${f2(t.largeur)} × ${f2(t.hauteur)}`);
  lignes.push("TYPES DE FENÊTRES (champ \"typeId\" de la fenêtre ; largeur × hauteur, allège) :");
  for (const t of TYPES_FENETRES) lignes.push(`- ${t.id} : ${t.nom}, ${f2(t.largeur)} × ${f2(t.hauteur)}, allège ${f2(t.allege)}`);
  lignes.push("REVÊTEMENTS DE SOL (champ \"materiauSol\" de la pièce) :");
  lignes.push(SOLS.map((s) => `${s.id} (${s.nom})`).join(" ; "));
  lignes.push("REVÊTEMENTS MURAUX (champs \"revetementGauche\" / \"revetementDroite\" du mur : {\"id\": \"...\", \"couleur\": \"#RRGGBB\" facultatif}) :");
  lignes.push(REVETEMENTS_MURAUX.map((s) => `${s.id} (${s.nom})`).join(" ; "));
  lignes.push("MOBILIER ET DÉCORATION (champ \"catalogueId\" ; largeur × profondeur × hauteur) :");
  for (const groupe of [MOBILIER, DECORATION]) {
    const cats = [...new Set(groupe.map((o) => o.categorie))];
    for (const c of cats) {
      lignes.push(`  ${c} : ` + groupe.filter((o) => o.categorie === c).map((o) => `${o.id} (${f2(o.largeur)}×${f2(o.profondeur)}×${f2(o.hauteur)})`).join(", "));
    }
  }
  return lignes.join("\n");
}

/** Version courte pour les retouches (identifiants et dimensions seulement : la consigne reste sous ~2 000 tokens) */
function resumeCompact(): string {
  const c = (n: number) => Math.round(n * 100);
  return [
    `MURS (typeId épaisseur cm) : ${TYPES_MURS.map((t) => `${t.id} ${c(epaisseurType(t))}`).join(", ")}`,
    `PORTES (typeId l×h cm) : ${TYPES_PORTES.map((t) => `${t.id} ${c(t.largeur)}×${c(t.hauteur)}`).join(", ")}`,
    `FENÊTRES (typeId l×h allège cm) : ${TYPES_FENETRES.map((t) => `${t.id} ${c(t.largeur)}×${c(t.hauteur)}/${c(t.allege)}`).join(", ")}`,
    `SOLS (materiauSol) : ${SOLS.map((x) => x.id).join(", ")}`,
    `REVÊTEMENTS MURAUX : ${REVETEMENTS_MURAUX.map((x) => x.id).join(", ")}`,
    `MOBILIER (catalogueId l×p cm) : ${[...MOBILIER, ...DECORATION].map((o) => `${o.id} ${c(o.largeur)}×${c(o.profondeur)}`).join(", ")}`,
  ].join("\n");
}
