/**
 * catalogue/v2.ts — CATALOGUES DE LA V2 : escaliers, garde-corps, toitures, éclairage
 * ==================================================================================
 *
 * Données dans « catalogue/escaliers.json », « garde-corps.json », « toitures.json », « eclairage.json ».
 * Comme pour le mobilier : un fichier JSON par famille, vérifié au chargement (Zod).
 * Pour ajouter un élément : copier une ligne du fichier, changer l'identifiant et les valeurs.
 */

import { z } from "zod";
import escaliersJSON from "../../catalogue/escaliers.json";
import gardeCorpsJSON from "../../catalogue/garde-corps.json";
import toituresJSON from "../../catalogue/toitures.json";
import eclairageJSON from "../../catalogue/eclairage.json";

const Couleur = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const Id = z.string().regex(/^[a-z0-9-]+$/);
const Base = { id: Id, nom: z.string().min(2), categorie: z.string().min(2).optional(), description: z.string().optional() };

export const FORMES_ESCALIER = ["droit", "quart-tournant", "balance", "deux-quarts", "demi-tournant", "l-palier", "helicoidal"] as const;
export type FormeEscalier = (typeof FORMES_ESCALIER)[number];
export const TypeEscalierSchema = z.object({
  ...Base,
  forme: z.enum(FORMES_ESCALIER),
  rendu: z.enum(["massif", "paillasse", "limons", "limon-central", "suspendu", "helice", "caillebotis"]),
  materiau: z.enum(["beton", "bois", "metal", "mixte"]),
  largeur: z.number().min(0.5).max(4),
  diametre: z.number().min(1).max(4).optional(),
});
export type TypeEscalier = z.infer<typeof TypeEscalierSchema>;

export const TypeGardeCorpsSchema = z.object({
  ...Base,
  remplissage: z.enum(["barreaux", "verre", "cables", "plein", "claustra", "mixte", "lisses", "aucun"]),
  espacement: z.number().min(0.02).max(0.5).optional(),
  hauteurMuret: z.number().min(0.1).max(1.5).optional(),
  materiau: z.string(),
  couleur: Couleur,
  epaisseur: z.number().min(0.01).max(0.5),
  mainCourante: z.boolean(),
  escaladable: z.boolean(),
  decor: z.boolean().optional(),
  mural: z.boolean().optional(),
  usages: z.array(z.string()),
});
export type TypeGardeCorps = z.infer<typeof TypeGardeCorpsSchema>;

export const FormeToitureSchema = z.object({ id: Id, nom: z.string(), description: z.string() });
export const CouvertureSchema = z.object({ id: Id, nom: z.string(), couleur: Couleur, materiau: z.string(), poids: z.number() });
export type Couverture = z.infer<typeof CouvertureSchema>;

export const TypeLuminaireSchema = z.object({
  ...Base,
  pose: z.enum(["plafond", "suspendu", "encastre", "mur", "sol", "meuble", "marche", "poteau"]),
  hauteur: z.number().min(0).max(15),
  puissance: z.number().positive(),
  flux: z.number().positive(),
  temperature: z.number().min(1800).max(7000),
  portee: z.number().positive(),
  diametre: z.number().positive(),
  longueur: z.number().positive().optional(),
  couleur: Couleur,
  exterieur: z.boolean().optional(),
  solaire: z.boolean().optional(),
});
export type TypeLuminaire = z.infer<typeof TypeLuminaireSchema>;

function lire<T>(nom: string, schema: z.ZodType<T>, donnees: unknown): T {
  const r = schema.safeParse(donnees);
  if (!r.success) throw new Error(`catalogue/${nom} invalide : ${r.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} ${i.message}`).join(" ; ")}`);
  return r.data;
}

const esc = lire(
  "escaliers.json",
  z.object({ types: z.array(TypeEscalierSchema), materiaux: z.array(z.object({ id: z.string(), nom: z.string(), couleur: Couleur })), revetements: z.array(z.object({ id: z.string(), nom: z.string(), couleur: Couleur })) }),
  escaliersJSON,
);
const gc = lire("garde-corps.json", z.object({ types: z.array(TypeGardeCorpsSchema), usages: z.array(z.object({ id: z.string(), nom: z.string() })) }), gardeCorpsJSON);
const toit = lire("toitures.json", z.object({ formes: z.array(FormeToitureSchema), couvertures: z.array(CouvertureSchema) }), toituresJSON);
const lum = lire("eclairage.json", z.object({ types: z.array(TypeLuminaireSchema) }), eclairageJSON);

export const TYPES_ESCALIERS = esc.types;
export const MATERIAUX_ESCALIER = esc.materiaux;
export const REVETEMENTS_MARCHE = esc.revetements;
export const TYPES_GARDE_CORPS = gc.types;
export const USAGES_GC = gc.usages;
export const FORMES_TOITURE = toit.formes;
export const COUVERTURES_TOIT = toit.couvertures;
export const TYPES_LUMINAIRES = lum.types;

export const typeEscalier = (id?: string) => TYPES_ESCALIERS.find((t) => t.id === id) ?? TYPES_ESCALIERS[0];
export const typeGardeCorps = (id?: string) => TYPES_GARDE_CORPS.find((t) => t.id === id) ?? TYPES_GARDE_CORPS[0];
export const typeLuminaire = (id?: string) => TYPES_LUMINAIRES.find((t) => t.id === id) ?? TYPES_LUMINAIRES[0];
export const couverture = (id?: string) => COUVERTURES_TOIT.find((t) => t.id === id) ?? COUVERTURES_TOIT[0];
export const formeToiture = (id?: string) => FORMES_TOITURE.find((t) => t.id === id) ?? FORMES_TOITURE[0];
export const couleurMateriauEscalier = (id?: string) => MATERIAUX_ESCALIER.find((m) => m.id === id)?.couleur ?? "#b9b4aa";
export const couleurRevetementMarche = (id?: string) => REVETEMENTS_MARCHE.find((m) => m.id === id)?.couleur;

/** Couleur de la lumière selon la température (K) */
export function couleurLumiere(k: number): string {
  if (k <= 2800) return "#ffcf8a";
  if (k <= 3300) return "#ffdca8";
  if (k <= 4500) return "#fff3e0";
  return "#e6f0ff";
}
export function nomTemperature(k: number): string {
  return k <= 3300 ? "blanc chaud" : k <= 4500 ? "blanc neutre" : "blanc froid";
}
