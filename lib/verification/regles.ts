/**
 * verification/regles.ts — RÈGLES DE POSE DU MOBILIER
 * ===================================================
 *
 * Pour chaque meuble : est-ce un obstacle au sol ? se met-il contre un mur ?
 * quels dégagements faut-il devant / sur les côtés ?
 * Les valeurs viennent de la FORME du meuble (catalogue/formes.json) ;
 * un élément du catalogue peut les préciser avec son champ « pose ».
 */

import type { Mobilier } from "../modele/schema";
import { dimensionsMobilier, objetCatalogue } from "../catalogue";

export type RegleMeuble = {
  obstacle: boolean; // gêne le passage au sol
  mural: boolean; // accroché au mur (rideau, cadre...) : on ne vérifie que la pièce
  exterieur: boolean; // mobilier de jardin : se pose hors des pièces
  siege: boolean; // chaise, tabouret : peut se glisser sous une table
  table: boolean; // table, bureau, îlot : accepte des sièges dessous
  contreMur: boolean; // se pose dos à un mur
  lit: boolean;
  avant: number; // dégagement libre devant (m)
  cotes: number; // dégagement libre sur les côtés (m)
};

// Dégagements par forme : [devant, côtés]
const DEGAGEMENTS: [RegExp, number, number][] = [
  [/^lit|^futon|^lit-enfant|^lits-superposes/, 0, 0.7],
  [/^plan-travail|^evier|^plaques|^refrigerateur|^ilot|^lave-vaisselle|^cuisine/, 1.0, 0],
  [/^wc/, 0.6, 0],
  [/^lavabo|^meuble-vasque|^meuble-double-vasque|^lave-mains/, 0.7, 0],
  [/^douche|^baignoire/, 0.6, 0],
  [/^armoire|^dressing|^penderie/, 0.7, 0],
  [/^commode/, 0.6, 0],
  [/^bureau/, 0.7, 0],
  [/^lave-linge|^seche-linge/, 0.8, 0],
];
const CONTRE_MUR = /^lit|^armoire|^commode|^buffet|^meuble-tv|^canape-[23]|^plan-travail|^evier|^plaques|^refrigerateur|^wc|^lavabo|^meuble-vasque|^meuble-double-vasque|^douche|^baignoire|^bureau|^chevet|^bibliotheque|^dressing|^lave-linge|^seche-linge|^banquette|^etagere-magasin|^autel|^paravent/;
const SIEGES = /^chaise|^tabouret|^pouf|^zabuton/;
const TABLES = /^table|^bureau|^ilot|^comptoir|^salon-jardin|^plan-travail|^chabudai/;
const MURAUX = /^rideau|^cadre|^miroir$|^etagere$|^tenture|^lanterne-murale|^tableau/;

export function regleMeuble(m: Mobilier): RegleMeuble {
  const o = objetCatalogue(m.catalogueId);
  const forme = o?.forme ?? "";
  const d = dimensionsMobilier(m);
  const pose = (o as { pose?: Partial<RegleMeuble> } | undefined)?.pose ?? {};
  const deg = DEGAGEMENTS.find(([r]) => r.test(forme));
  const mural = pose.mural ?? MURAUX.test(forme);
  return {
    mural,
    // tapis (très fin), objets posés en hauteur (lampe, coussins, suspension) : pas d'obstacle
    obstacle: !mural && d.hauteur >= 0.03 && d.altitude < 0.3,
    exterieur: pose.exterieur ?? o?.categorie === "Extérieur",
    siege: pose.siege ?? SIEGES.test(forme),
    table: pose.table ?? TABLES.test(forme),
    contreMur: pose.contreMur ?? CONTRE_MUR.test(forme),
    lit: pose.lit ?? /^lit|^futon/.test(forme),
    avant: pose.avant ?? deg?.[1] ?? 0,
    cotes: pose.cotes ?? deg?.[2] ?? 0,
  };
}

/** Deux meubles peuvent-ils se superposer (chaise sous une table...) ? */
export function superpositionPermise(a: RegleMeuble, b: RegleMeuble): boolean {
  return (a.siege && b.table) || (b.siege && a.table);
}
