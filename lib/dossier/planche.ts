/**
 * planche.ts — MISE EN PAGE D'UNE PLANCHE : formats, cadre, cartouche, mention « indicatif », échelle
 */

import type { Point } from "../modele/schema";
import { EP, Feuille, fmt, largeurTexte, type Prim } from "./dessin";

export type Format = "A4" | "A3" | "A1";
export type Orientation = "portrait" | "paysage";
/** Dimensions en mm, en paysage */
export const PAPIER: Record<Format, [number, number]> = { A4: [297, 210], A3: [420, 297], A1: [841, 594] };
export const FORMATS_CROISSANTS: Format[] = ["A4", "A3", "A1"];
export const ECHELLES = [20, 50, 100, 200, 500, 1000, 2000];

export type Categorie = "garde" | "architecture" | "technique" | "finition" | "documents";
export const NOMS_CATEGORIES: Record<Categorie, string> = {
  garde: "Index",
  architecture: "Plans d'architecture",
  technique: "Plans techniques (indicatifs)",
  finition: "Plans de finition",
  documents: "Vues et documents",
};

export const MENTION_INDICATIVE = "DOCUMENT INDICATIF — À FAIRE VALIDER PAR UN ARCHITECTE ET UN INGÉNIEUR QUALIFIÉS AVANT TOUTE EXÉCUTION";
/** Petite mention portée sur TOUTES les planches (plans, façades, coupes, perspectives, tableaux…) */
export const MENTION_OSSATURE = "Projet généré par Ossature — à faire vérifier et viser par un architecte avant toute utilisation";

/** Tableau de données d'une planche (exporté aussi en CSV) */
export type Tableau = { nom: string; lignes: string[][] };

export type Planche = {
  id: string;
  numero: string;
  titre: string;
  categorie: Categorie;
  format: Format;
  orientation: Orientation;
  largeur: number; // mm
  hauteur: number; // mm
  echelle: number | null; // échelle principale (1/echelle), null pour un document sans échelle
  indicatif: boolean;
  prims: Prim[];
  zone: Zone; // zone de dessin (hors cadre, cartouche et mention)
  tableaux: Tableau[];
  formatAgrandi?: boolean; // le format demandé était trop petit pour l'échelle voulue
  remarques: string[]; // hypothèses, simplifications (affichées dans l'aperçu)
};

export type Zone = { x: number; y: number; w: number; h: number };

export type InfosCartouche = {
  projet: string;
  maitreOuvrage: string;
  adresse: string;
  auteur: string;
  indice: string;
  date: string;
};

export const MARGE = 10;
const HAUTEUR_CARTOUCHE = 42;
const LARGEUR_CARTOUCHE = 190;

export function dimensions(format: Format, orientation: Orientation): [number, number] {
  const [a, b] = PAPIER[format];
  return orientation === "paysage" ? [a, b] : [b, a];
}

/** Zone de dessin disponible sur une feuille (au-dessus du cartouche, sous la mention éventuelle) */
export function zoneUtile(format: Format, orientation: Orientation, indicatif: boolean): Zone {
  const [W, H] = dimensions(format, orientation);
  const haut = MARGE + 2 + (indicatif ? 11 : 0);
  return { x: MARGE + 3, y: haut, w: W - 2 * MARGE - 6, h: H - haut - MARGE - HAUTEUR_CARTOUCHE - 4 };
}

/**
 * Choisit l'échelle la plus grande (1/20 avant 1/50…) pour qu'une emprise de `w` × `h` mètres
 * tienne dans `zone` (avec `reserve` mm autour pour les cotes). Renvoie null si aucune ne convient.
 */
export function choisirEchelle(w: number, h: number, zone: Zone, candidates: number[], reserve = 0): number | null {
  for (const e of candidates) {
    const k = 1000 / e;
    if (w * k + 2 * reserve <= zone.w && h * k + 2 * reserve <= zone.h) return e;
  }
  return null;
}

/** Centre une emprise (modèle) dans un rectangle papier, à l'échelle donnée */
export function centrer(f: Feuille, min: Point, max: Point, zone: Zone, echelle: number) {
  const k = 1000 / echelle;
  const cx = zone.x + zone.w / 2, cy = zone.y + zone.h / 2;
  f.vue = { echelle, ox: cx - ((min.x + max.x) / 2) * k, oy: cy + ((min.y + max.y) / 2) * k };
}

/** Cadre, mention « indicatif » et cartouche (ajoutés à la fin, par-dessus le dessin) */
export function habiller(f: Feuille, p: Pick<Planche, "largeur" | "hauteur" | "titre" | "numero" | "echelle" | "indicatif" | "format">, infos: InfosCartouche, rang: number, total: number, renvoiNormes?: string) {
  const W = p.largeur, H = p.hauteur;
  // cadre
  f.rectP(MARGE, MARGE, W - 2 * MARGE, H - 2 * MARGE, "cadre", EP.fort);
  // mention indicative
  if (p.indicatif) {
    const h = W < 300 ? 2.6 : 3.2;
    const w = Math.min(W - 2 * MARGE - 8, largeurTexte(MENTION_INDICATIVE, h, true) + 8);
    const x = (W - w) / 2;
    f.rectP(x, MARGE + 2, w, 8.5, "cadre", EP.fort, { fond: "#fdecea", col: "#c62828" });
    f.texteP(W / 2, MARGE + 2 + 5.9, MENTION_INDICATIVE, h, { ali: "c", gras: true, col: "#c62828", c: "cadre" });
  }
  // cartouche (en bas à droite, ou toute la largeur sur une feuille étroite)
  const lc = Math.min(LARGEUR_CARTOUCHE, W - 2 * MARGE);
  const x0 = W - MARGE - lc, y0 = H - MARGE - HAUTEUR_CARTOUCHE;
  f.rectP(x0, y0, lc, HAUTEUR_CARTOUCHE, "cartouche", EP.fort, { fond: "#ffffff" });
  // petite mention, juste au-dessus du cartouche (dans la bande de 4 mm laissée libre sous la zone de dessin)
  f.texteP(x0 + lc - 0.5, y0 - 1.1, MENTION_OSSATURE, 1.9, { ali: "d", col: "#5f6b76", c: "cartouche" });
  const c1 = x0 + lc * 0.36, c2 = x0 + lc * 0.74;
  // colonne 1 : projet, maître d'ouvrage, adresse, auteur
  f.ligneP(c1, y0, c1, y0 + HAUTEUR_CARTOUCHE, "cartouche", EP.fin);
  f.ligneP(c2, y0, c2, y0 + HAUTEUR_CARTOUCHE, "cartouche", EP.fin);
  const champ = (x: number, y: number, w: number, etiquette: string, valeur: string, h = 2.3, gras = false) => {
    f.texteP(x + 1.2, y + 2.6, etiquette, 1.5, { col: "#5f6b76", c: "cartouche" });
    let v = valeur || "—";
    while (v.length > 4 && largeurTexte(v, h, gras) > w - 2.4) v = v.slice(0, -2) + "…";
    f.texteP(x + 1.2, y + 6.4, v, h, { gras, c: "cartouche" });
  };
  const hl = HAUTEUR_CARTOUCHE / 4;
  for (let i = 1; i < 4; i++) f.ligneP(x0, y0 + i * hl, c1, y0 + i * hl, "cartouche", EP.tresFin);
  champ(x0, y0, c1 - x0, "PROJET", infos.projet, 2.4, true);
  champ(x0, y0 + hl, c1 - x0, "MAÎTRE D'OUVRAGE", infos.maitreOuvrage);
  champ(x0, y0 + 2 * hl, c1 - x0, "ADRESSE", infos.adresse);
  champ(x0, y0 + 3 * hl, c1 - x0, "AUTEUR", infos.auteur);
  // colonne 2 : titre (grand), numéro, échelle, date, indice
  f.texteP(c1 + 1.2, y0 + 2.6, "TITRE DE LA PLANCHE", 1.5, { col: "#5f6b76", c: "cartouche" });
  let titre = p.titre.toUpperCase();
  let ht = 3.4;
  while (ht > 2 && largeurTexte(titre, ht, true) > c2 - c1 - 3) ht -= 0.2;
  while (titre.length > 4 && largeurTexte(titre, ht, true) > c2 - c1 - 3) titre = titre.slice(0, -2) + "…";
  f.texteP(c1 + 1.2, y0 + 9.5, titre, ht, { gras: true, c: "cartouche" });
  const yb = y0 + HAUTEUR_CARTOUCHE * 0.5;
  f.ligneP(c1, yb, c2, yb, "cartouche", EP.tresFin);
  const lw = (c2 - c1) / 3;
  for (let i = 1; i < 3; i++) f.ligneP(c1 + i * lw, yb, c1 + i * lw, y0 + HAUTEUR_CARTOUCHE, "cartouche", EP.tresFin);
  const ym = yb + (y0 + HAUTEUR_CARTOUCHE - yb) / 2;
  f.ligneP(c1, ym, c2, ym, "cartouche", EP.tresFin);
  champ(c1, yb, lw, "PLANCHE", p.numero, 2.6, true);
  champ(c1 + lw, yb, lw, "ÉCHELLE", p.echelle ? `1/${p.echelle}` : "—", 2.6, true);
  champ(c1 + 2 * lw, yb, lw, "FORMAT", p.format);
  champ(c1, ym, lw, "DATE", infos.date);
  champ(c1 + lw, ym, lw, "INDICE", infos.indice || "A", 2.6, true);
  champ(c1 + 2 * lw, ym, lw, "FEUILLE", `${rang} / ${total}`);
  // colonne 3 : visas (zones vides)
  const lv = (x0 + lc - c2) / 2;
  f.ligneP(c2 + lv, y0, c2 + lv, y0 + HAUTEUR_CARTOUCHE, "cartouche", EP.tresFin);
  f.texteP(c2 + 1.2, y0 + 3, "VISA ARCHITECTE", 1.6, { gras: true, c: "cartouche" });
  f.texteP(c2 + lv + 1.2, y0 + 3, "VISA INGÉNIEUR", 1.6, { gras: true, c: "cartouche" });
  // renvoi aux hypothèses de calcul (planches techniques, métré, devis)
  if (renvoiNormes) {
    f.texteP(c2 + lv + 1.2, y0 + HAUTEUR_CARTOUCHE - 4.6, "Voir planche Normes", 1.5, { col: "#b3261e", c: "cartouche" });
    f.texteP(c2 + lv + 1.2, y0 + HAUTEUR_CARTOUCHE - 2.4, `et hypothèses (${renvoiNormes})`, 1.5, { col: "#b3261e", c: "cartouche" });
  }
}

/** Libellé lisible d'une échelle */
export const texteEchelle = (e: number | null) => (e ? `1/${e}` : "sans échelle");

/** Date du jour au format jj/mm/aaaa */
export function dateDuJour(d = new Date()): string {
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

export { fmt };
