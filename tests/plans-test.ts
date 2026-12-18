// plans-test.ts — petits plans de référence pour les tests du vérificateur
import type { Mur, Projet } from "../lib/modele/schema";
import { extrasVides } from "../lib/modele/operations";

const n = "niv-0";
const mur = (id: string, x1: number, y1: number, x2: number, y2: number, e = 0.23): Mur => ({
  id, niveauId: n, debut: { x: x1, y: y1 }, fin: { x: x2, y: y2 }, epaisseur: e, hauteur: 2.7,
  materiau: e > 0.1 ? "parpaing" : "platre", typeId: e > 0.1 ? "mur-parpaing-20-enduit" : "cloison-platre-72",
});

/** Maison correcte de 8 × 5 m : séjour (25 m²) + chambre (15 m²), une cloison, meublée */
export function maisonCorrecte(): Projet {
  return {
    ...extrasVides(),
    version: 1, nom: "Maison test", statut: "brouillon",
    niveaux: [{ id: n, nom: "Rez-de-chaussée", altitude: 0, hauteur: 2.7 }],
    murs: [mur("mur-sud", 0, 0, 8, 0), mur("mur-est", 8, 0, 8, 5), mur("mur-nord", 8, 5, 0, 5), mur("mur-ouest", 0, 5, 0, 0), mur("cloison", 5, 0, 5, 5, 0.072)],
    portes: [
      { id: "porte-entree", murId: "mur-sud", position: 2.0, largeur: 0.9, hauteur: 2.15, allege: 0, materiau: "bois-iroko", typeId: "porte-entree-pleine-90" },
      { id: "porte-chambre", murId: "cloison", position: 2.5, largeur: 0.83, hauteur: 2.04, allege: 0, materiau: "bois-iroko", typeId: "porte-battante-83" },
    ],
    fenetres: [
      { id: "fenetre-sejour", murId: "mur-nord", position: 5.5, largeur: 1.2, hauteur: 1.25, allege: 0.9, materiau: "aluminium", typeId: "fenetre-battante-2v-120" },
      { id: "fenetre-chambre", murId: "mur-nord", position: 1.5, largeur: 1.2, hauteur: 1.25, allege: 0.9, materiau: "aluminium", typeId: "fenetre-battante-2v-120" },
    ],
    dalles: [],
    pieces: [
      { id: "sejour", niveauId: n, nom: "Séjour", contour: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }], materiauSol: "sol-carrelage-45x45" },
      { id: "chambre", niveauId: n, nom: "Chambre", contour: [{ x: 5, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 5 }, { x: 5, y: 5 }], materiauSol: "sol-carrelage-45x45" },
    ],
    mobilier: [
      { id: "lit", niveauId: n, catalogueId: "lit-140", x: 6.83, y: 2.5, rotation: 270 },
      { id: "canape", niveauId: n, catalogueId: "canape-3-places", x: 0.62, y: 2.5, rotation: 90 },
    ],
  };
}
