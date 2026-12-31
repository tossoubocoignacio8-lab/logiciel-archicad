/**
 * annexes — ESPACES ET ÉQUIPEMENTS EXTÉRIEURS (V1.9)
 * ===================================================
 * Varangue, cuisine extérieure, aire de lavage, douche et WC extérieurs, logement de gardien, guérite,
 * citerne, château d'eau, forage, groupe électrogène, panneaux solaires.
 *
 * Une annexe est un rectangle (centre x, y ; largeur × profondeur ; rotation en degrés, sens inverse des
 * aiguilles d'une montre) hors du volume habitable : elle ne compte pas dans la surface habitable, mais
 * figure au plan 2D, en 3D et au métré (codes de prix du catalogue).
 */

import type { Annexe, Point, Projet, TypeAnnexe } from "../modele/schema";
import annexesJSON from "../../catalogue/annexes.json";

export type ModeleAnnexe = {
  type: TypeAnnexe;
  nom: string;
  largeur: number;
  profondeur: number;
  hauteur: number;
  couleur: string;
  prix: string;
  metre: "surface" | "unite" | "volume";
  couvert: boolean;
  attachee: boolean;
  description: string;
};
export const MODELES_ANNEXES = annexesJSON.annexes as ModeleAnnexe[];
export const modeleAnnexe = (type: TypeAnnexe): ModeleAnnexe => MODELES_ANNEXES.find((m) => m.type === type) ?? MODELES_ANNEXES[0];
export const nomAnnexe = (a: Pick<Annexe, "type" | "nom">) => a.nom || modeleAnnexe(a.type).nom;

/** Contour (4 coins, sens trigonométrique) d'une annexe */
export function contourAnnexe(a: Pick<Annexe, "x" | "y" | "largeur" | "profondeur" | "rotation">): Point[] {
  const t = ((a.rotation ?? 0) * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const l = a.largeur / 2;
  const p = a.profondeur / 2;
  return [
    [-l, -p],
    [l, -p],
    [l, p],
    [-l, p],
  ].map(([u, v]) => ({ x: Math.round((a.x + u * c - v * s) * 1000) / 1000, y: Math.round((a.y + u * s + v * c) * 1000) / 1000 }));
}

/** Nouvelle annexe aux dimensions du catalogue */
export function creerAnnexe(type: TypeAnnexe, x: number, y: number, o: Partial<Annexe> = {}): Annexe {
  const m = modeleAnnexe(type);
  return { id: o.id ?? `annexe-${type}-${Math.random().toString(36).slice(2, 7)}`, type, x, y, largeur: m.largeur, profondeur: m.profondeur, rotation: 0, attachee: m.attachee, ...o };
}

/** Quantité au métré : surface (m²), unité (u) ou volume (m³) */
export function quantiteAnnexe(a: Annexe): number {
  const m = modeleAnnexe(a.type);
  if (m.metre === "surface") return a.largeur * a.profondeur;
  if (m.metre === "volume") return a.largeur * a.profondeur * (a.hauteur ?? m.hauteur) * 0.8;
  return 1;
}

/** Transforme les annexes d'un projet par une fonction de points (rotation, miroir, translation) */
export function transformerAnnexes(projet: Projet, f: (p: Point) => Point, deltaRotation: number, miroir = false): Projet {
  if (!projet.annexes?.length) return projet;
  return {
    ...projet,
    annexes: projet.annexes.map((a) => {
      const c = f({ x: a.x, y: a.y });
      const r = miroir ? 180 - (a.rotation ?? 0) : (a.rotation ?? 0) + deltaRotation;
      return { ...a, x: Math.round(c.x * 1000) / 1000, y: Math.round(c.y * 1000) / 1000, rotation: ((r % 360) + 360) % 360 };
    }),
  };
}
