/**
 * couleurs.ts — couleur associée à chaque matériau (plan, façades, 3D)
 */

const COULEURS_MATERIAUX: Record<string, string> = {
  "béton": "#a7adb3",
  brique: "#b8644a",
  parpaing: "#9c9a94",
  pierre: "#c9b99a",
  bois: "#a0703f",
  "plâtre": "#e9e5dc",
  verre: "#9cc9e8",
  aluminium: "#c4cacf",
  carrelage: "#d9d2c3",
  parquet: "#d4a96a",
};

/** Couleur d'un matériau (gris si inconnu) */
export function couleurMateriau(materiau: string): string {
  return COULEURS_MATERIAUX[materiau] ?? "#b0b0b0";
}

/** Couleurs de fond des pièces sur le plan (une par pièce, en boucle) */
export const COULEURS_PIECES = ["#e8f1fb", "#eef7ea", "#fdf3e4", "#f4ecfa", "#e9f6f6", "#fbeaea", "#f6f6e4"];
