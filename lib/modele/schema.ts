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

// -----------------------------------------------------------------------------
// Les matériaux proposés dans le panneau des propriétés
// -----------------------------------------------------------------------------
export const MATERIAUX = [
  "béton",
  "brique",
  "parpaing",
  "pierre",
  "bois",
  "plâtre",
  "verre",
  "aluminium",
  "carrelage",
  "parquet",
] as const;

// Un matériau inconnu (proposé par l'IA par exemple) est remplacé par « béton »
const Materiau = z.string().catch("béton");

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

export const NiveauSchema = z.object({
  id: Id,
  nom: z.string().default("Rez-de-chaussée"),
  altitude: z.coerce.number().default(0), // hauteur du sol de ce niveau (m)
  hauteur: metres(2.7, 1.8, 10), // hauteur sous plafond par défaut (m)
});

export const MurSchema = z.object({
  id: Id,
  niveauId: Id,
  debut: PointSchema,
  fin: PointSchema,
  epaisseur: metres(0.2, 0.05, 1.5),
  hauteur: metres(2.7, 0.3, 15),
  materiau: Materiau.default("parpaing"),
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
});

export const DalleSchema = z.object({
  id: Id,
  niveauId: Id,
  contour: z.array(PointSchema).min(3),
  epaisseur: metres(0.2, 0.05, 2),
  materiau: Materiau.default("béton"),
});

export const PieceSchema = z.object({
  id: Id,
  niveauId: Id,
  nom: z.string().min(1).max(60).default("Pièce"),
  contour: z.array(PointSchema).min(3), // polygone qui suit l'axe des murs
  materiauSol: Materiau.default("carrelage"),
});

// -----------------------------------------------------------------------------
// Le projet complet
// -----------------------------------------------------------------------------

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
});

// Les « types » TypeScript, déduits automatiquement des schémas
export type Point = z.infer<typeof PointSchema>;
export type Niveau = z.infer<typeof NiveauSchema>;
export type Mur = z.infer<typeof MurSchema>;
export type Ouverture = z.infer<typeof OuvertureSchema>;
export type Dalle = z.infer<typeof DalleSchema>;
export type Piece = z.infer<typeof PieceSchema>;
export type Projet = z.infer<typeof ProjetSchema>;

// Les familles d'éléments sélectionnables dans l'éditeur
export type Famille = "murs" | "portes" | "fenetres" | "dalles" | "pieces";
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
  for (const famille of ["niveaux", "murs", "portes", "fenetres", "dalles", "pieces"] as const) {
    for (const el of projet[famille]) {
      if (vus.has(el.id)) erreurs.push(`identifiant en double : « ${el.id} »`);
      vus.add(el.id);
    }
  }

  // 2. Les références doivent exister
  const niveaux = new Set(projet.niveaux.map((n) => n.id));
  const murs = new Map(projet.murs.map((m) => [m.id, m]));
  for (const el of [...projet.murs, ...projet.dalles, ...projet.pieces]) {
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

  return erreurs.length ? { ok: false, erreurs: erreurs.slice(0, 15) } : { ok: true, projet };
}
