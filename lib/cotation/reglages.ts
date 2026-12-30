/**
 * reglages.ts — FAMILLES DE COTES, UNITÉS ET STYLE (sans dépendance)
 * ==================================================================
 *
 * Conventions usuelles du dessin d'architecture, inspirées de la norme ISO 129 :
 *   - ligne de cote fine, lignes d'attache (avec un petit jour près de l'objet, dépassant la ligne de cote) ;
 *   - extrémités en traits obliques à 45° (usage du bâtiment) ou en flèches pleines, au choix ;
 *   - texte au-dessus de la ligne, lisible par le bas (cotes horizontales) ou par la droite (cotes verticales) ;
 *   - cotes extérieures en chaînes : ouvertures et trumeaux (la plus proche), décrochements, cote totale.
 */

export const FAMILLES_COTES = [
  { id: "exterieures", nom: "Cotes extérieures (3 chaînes)" },
  { id: "interieures", nom: "Cotes intérieures (pièces, murs, cloisons)" },
  { id: "ouvertures", nom: "Cotes des ouvertures (L × H, allège)" },
  { id: "niveaux", nom: "Cotes de niveau (±0,00, seuils)" },
  { id: "hsp", nom: "Hauteurs sous plafond" },
  { id: "axes", nom: "Axes de structure (A, B… / 1, 2…)" },
  { id: "escaliers", nom: "Escaliers (marches, sens de montée)" },
  { id: "pentes", nom: "Pentes (%)" },
  { id: "surfaces", nom: "Surfaces (pièces, surface habitable)" },
  { id: "manuelles", nom: "Cotes posées à la main (outil Q)" },
] as const;
export type FamilleCote = (typeof FAMILLES_COTES)[number]["id"];
export type Familles = Record<FamilleCote, boolean>;

export type ReglagesCotes = {
  unite: "m" | "cm";
  decimales: number; // dans l'unité choisie (m : 2 → « 3,40 » ; cm : 0 → « 340 »)
  style: "obliques" | "fleches";
  texte: number; // hauteur du texte imprimé (mm) ; 0 = automatique selon l'échelle
};

export const REGLAGES_COTES_DEFAUT: ReglagesCotes = { unite: "m", decimales: 2, style: "obliques", texte: 0 };

/** Toutes les familles (plans du dossier) */
export const TOUTES_FAMILLES: Familles = Object.fromEntries(FAMILLES_COTES.map((f) => [f.id, true])) as Familles;

/** Aucune famille (à compléter) */
export const AUCUNE_FAMILLE: Familles = Object.fromEntries(FAMILLES_COTES.map((f) => [f.id, false])) as Familles;

/** Familles affichées par défaut à l'écran (les autres s'activent dans le menu Affichage) */
export const FAMILLES_ECRAN_DEFAUT: Familles = {
  exterieures: true,
  interieures: false,
  ouvertures: false,
  niveaux: false,
  hsp: false,
  axes: false,
  escaliers: true,
  pentes: true,
  surfaces: true,
  manuelles: true,
};

/** Réglages du projet, complétés par les valeurs par défaut */
export function reglagesCotes(p?: { cotation?: Partial<ReglagesCotes> } | null): ReglagesCotes {
  const r = { ...REGLAGES_COTES_DEFAUT, ...(p?.cotation ?? {}) };
  r.decimales = Math.max(0, Math.min(3, Math.round(r.decimales)));
  return r;
}

/** Nombre au format français, `d` décimales */
export function nombre(v: number, d: number): string {
  const t = (Math.abs(v) < 1e-9 ? 0 : v).toFixed(d).replace(".", ",");
  return t.startsWith("-") ? "−" + t.slice(1) : t;
}

/** Longueur (m) dans l'unité choisie, sans le symbole : « 3,40 » ou « 340 » */
export function formatLongueur(v: number, R: Pick<ReglagesCotes, "unite" | "decimales">): string {
  return R.unite === "cm" ? nombre(v * 100, R.decimales) : nombre(v, R.decimales);
}

/** Cote de niveau : « ±0,00 », « +2,96 », « −0,15 » (toujours en mètres, 2 décimales) */
export function formatNiveau(z: number): string {
  const v = Math.round(z * 100) / 100;
  if (Math.abs(v) < 0.005) return "±0,00";
  return (v > 0 ? "+" : "−") + Math.abs(v).toFixed(2).replace(".", ",");
}

/** Hauteur du texte imprimé (mm) selon l'échelle : 2,5 mm au 1/50, 2 mm au 1/100, 1,8 mm au-delà */
export function tailleTexteMm(R: ReglagesCotes, echelle?: number): number {
  if (R.texte > 0) return R.texte;
  if (!echelle) return 2;
  return echelle <= 50 ? 2.5 : echelle <= 100 ? 2 : 1.8;
}
