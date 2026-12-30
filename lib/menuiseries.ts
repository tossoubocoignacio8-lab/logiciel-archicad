/**
 * menuiseries.ts — REPÈRES DES MENUISERIES (PO1, FE1…)
 * =====================================================
 *
 * Les portes et fenêtres sont regroupées par genre, type du catalogue, dimensions et matériau.
 * Chaque groupe reçoit un repère (PO1, PO2… pour les portes, FE1, FE2… pour les fenêtres) :
 * le même repère est écrit sur le plan (cotes des ouvertures) et dans le tableau des menuiseries.
 * Ordre : portes extérieures, portes intérieures, fenêtres, les plus grandes d'abord.
 */

import type { Projet } from "./modele/schema";
import { ouverturesDuMur, pieceDuCote } from "./modele/geometrie";
import { trouverMateriau, typeFenetre, typePorte } from "./catalogue";

export type Menuiserie = {
  id: string;
  repere: string; // PO1, FE2…
  genre: "porte" | "fenetre";
  nom: string; // type du catalogue
  largeur: number;
  hauteur: number;
  allege: number;
  materiau: string;
  murId: string;
  exterieure: boolean;
  pieces: string[]; // pièces desservies
};

export type GroupeMenuiserie = Omit<Menuiserie, "id" | "murId" | "pieces"> & { quantite: number; pieces: string[]; ids: string[] };

const nomMateriau = (id: string) => trouverMateriau(id)?.nom ?? id;

/** Murs extérieurs : une face sans pièce (ou aucun local dessiné) */
export function mursExterieurs(projet: Projet): Set<string> {
  const ext = new Set<string>();
  for (const m of projet.murs) if (!projet.pieces.length || !pieceDuCote(projet, m, "gauche") || !pieceDuCote(projet, m, "droite")) ext.add(m.id);
  return ext;
}

/** Toutes les menuiseries du projet (tous niveaux) avec leur repère, et les groupes du tableau */
export function grouperMenuiseries(projet: Projet, exterieurs: Set<string> = mursExterieurs(projet)): { menuiseries: Menuiserie[]; groupes: GroupeMenuiserie[] } {
  const menuiseries: Menuiserie[] = [];
  for (const mur of projet.murs) {
    for (const o of ouverturesDuMur(projet, mur.id)) {
      const t = o.type === "porte" ? typePorte(o.typeId) : typeFenetre(o.typeId);
      const g = pieceDuCote(projet, mur, "gauche");
      const d = pieceDuCote(projet, mur, "droite");
      menuiseries.push({
        id: o.id,
        repere: "",
        genre: o.type,
        nom: t?.nom ?? (o.type === "porte" ? "Porte" : "Fenêtre"),
        largeur: o.largeur,
        hauteur: o.hauteur,
        allege: o.allege,
        materiau: nomMateriau(o.materiau),
        murId: mur.id,
        exterieure: exterieurs.has(mur.id),
        pieces: [g?.nom, d?.nom].filter((x): x is string => Boolean(x)),
      });
    }
  }
  const groupes: GroupeMenuiserie[] = [];
  const cle = (m: Menuiserie) => `${m.genre}|${m.nom}|${m.largeur.toFixed(2)}|${m.hauteur.toFixed(2)}|${m.allege.toFixed(2)}|${m.materiau}`;
  const tri = [...menuiseries].sort(
    (a, b) => Number(b.genre === "porte") - Number(a.genre === "porte") || Number(b.exterieure) - Number(a.exterieure) || b.largeur * b.hauteur - a.largeur * a.hauteur,
  );
  const parCle = new Map<string, GroupeMenuiserie>();
  let np = 0, nf = 0;
  for (const m of tri) {
    let g = parCle.get(cle(m));
    if (!g) {
      const repere = m.genre === "porte" ? `PO${++np}` : `FE${++nf}`;
      g = { repere, genre: m.genre, nom: m.nom, largeur: m.largeur, hauteur: m.hauteur, allege: m.allege, materiau: m.materiau, exterieure: m.exterieure, quantite: 0, pieces: [], ids: [] };
      parCle.set(cle(m), g);
      groupes.push(g);
    }
    g.quantite++;
    g.ids.push(m.id);
    for (const p of m.pieces) if (!g.pieces.includes(p)) g.pieces.push(p);
    m.repere = g.repere;
  }
  return { menuiseries, groupes };
}

/** Repère de chaque ouverture (identifiant → PO1, FE2…) */
export function reperesMenuiseries(projet: Projet): Map<string, string> {
  return new Map(grouperMenuiseries(projet).menuiseries.map((m) => [m.id, m.repere]));
}
