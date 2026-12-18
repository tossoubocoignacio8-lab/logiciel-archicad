/**
 * programme.ts — LE « PROGRAMME » D'UN PLAN (ce que l'IA renvoie en mode « L'IA conçoit »)
 * =======================================================================================
 *
 * L'IA ne dessine plus : elle décrit les besoins (pièces, surfaces, voisinages, orientation,
 * terrain, style, meubles). Ce fichier :
 *   - définit la forme de ce programme (vérifiée par Zod) ;
 *   - le normalise (types de pièces reconnus, surfaces cibles, meubles connus du catalogue) ;
 *   - sait déduire un programme simple d'un texte en français, SANS IA (secours quand toutes
 *     les IA gratuites sont épuisées).
 * Le dessin lui-même est fait par generer.ts (code, sans IA).
 */

import { z } from "zod";
import { objetCatalogue, typeMur } from "../catalogue";

export const TYPES_PIECE = ["sejour", "sejour-cuisine", "cuisine", "chambre", "salle-eau", "wc", "bureau", "buanderie", "cellier", "entree", "dressing"] as const;
export type TypePiece = (typeof TYPES_PIECE)[number];
export const ORIENTATIONS = ["sud", "nord", "est", "ouest"] as const;
export type Orientation = (typeof ORIENTATIONS)[number];

const sansAccent = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Reconnaît un type de pièce, même écrit librement (« salon », « suite parentale », « toilettes »…) */
export function typeDePiece(t: string): TypePiece | null {
  const n = sansAccent(t).trim();
  if ((TYPES_PIECE as readonly string[]).includes(n)) return n as TypePiece;
  const table: [RegExp, TypePiece][] = [
    [/sejour.?cuisine|cuisine (ouverte|americaine)|living|studio|piece (de vie|principale|a vivre)/, "sejour-cuisine"],
    [/sejour|salon|salle a manger/, "sejour"],
    [/cuisine|kitchenette/, "cuisine"],
    [/chambre|suite|parentale/, "chambre"],
    [/salle d.?eau|salle de bains?|\bsdb\b|douche|sanitaire/, "salle-eau"],
    [/\bwc\b|toilette/, "wc"],
    [/bureau/, "bureau"],
    [/buanderie|lingerie/, "buanderie"],
    [/cellier|debarras|rangement|placard|reserve|magasin/, "cellier"],
    [/entree|hall|vestibule/, "entree"],
    [/dressing/, "dressing"],
  ];
  return table.find(([r]) => r.test(n))?.[1] ?? null;
}

const Nombre = z.coerce.number().positive().max(500);
const Orient = z.preprocess((v) => (typeof v === "string" ? sansAccent(v).trim() : v), z.enum(ORIENTATIONS)).optional().catch(undefined);

export const PieceProgrammeSchema = z.object({
  type: z.string().min(2).max(40),
  nom: z.string().max(40).optional().catch(undefined),
  surfaceMin: Nombre.optional().catch(undefined),
  surfaceMax: Nombre.optional().catch(undefined),
  surface: Nombre.optional().catch(undefined),
  meubles: z.array(z.string().max(60)).max(25).optional().catch(undefined),
});

export const ProgrammeSchema = z.object({
  nom: z.string().max(80).optional().catch(undefined),
  message: z.string().max(500).optional().catch(undefined),
  pieces: z.array(PieceProgrammeSchema).min(1, "le programme ne contient aucune pièce").max(20),
  voisinages: z.array(z.tuple([z.string().max(40), z.string().max(40)])).max(30).optional().catch(undefined),
  entree: Orient, // façade de la porte d'entrée
  sejour: Orient, // façade du séjour (la plus ensoleillée : sud en France, souvent nord ou est sous les tropiques)
  terrain: z.object({ largeur: Nombre, profondeur: Nombre }).optional().catch(undefined),
  style: z.string().max(40).optional().catch(undefined),
  meuble: z.boolean().optional().catch(undefined),
  murExterieur: z.string().max(60).optional().catch(undefined),
});
export type Programme = z.infer<typeof ProgrammeSchema>;

/** Une pièce prête à dessiner */
export type PieceNormalisee = { type: TypePiece; nom: string; cible: number; min: number; meubles: string[] };
export type ProgrammeNormalise = {
  nom: string;
  pieces: PieceNormalisee[];
  voisinages: [string, string][];
  entree?: Orientation;
  sejour: Orientation;
  terrain?: { largeur: number; profondeur: number };
  meuble: boolean;
  murExterieur?: string;
  surfaceTotale: number;
};

/** Surfaces habituelles (m²) : [cible, minimum] */
const SURFACES: Record<TypePiece, [number, number]> = {
  sejour: [26, 18.5],
  "sejour-cuisine": [32, 18.5],
  cuisine: [10, 6],
  chambre: [11.5, 9.6],
  "salle-eau": [5, 3.6],
  wc: [1.8, 1.2],
  bureau: [9, 6],
  buanderie: [5, 3],
  cellier: [3, 1.5],
  entree: [4.5, 3],
  dressing: [4, 2.5],
};

const NOMS: Record<TypePiece, string> = {
  sejour: "Séjour",
  "sejour-cuisine": "Séjour-cuisine",
  cuisine: "Cuisine",
  chambre: "Chambre",
  "salle-eau": "Salle d'eau",
  wc: "WC",
  bureau: "Bureau",
  buanderie: "Buanderie",
  cellier: "Cellier",
  entree: "Entrée",
  dressing: "Dressing",
};

/** Le nom doit rester reconnaissable par le vérificateur (une chambre s'appelle « Chambre … ») */
const MOTIF_NOM: Record<TypePiece, RegExp> = {
  sejour: /sejour|salon|living|salle a manger/,
  "sejour-cuisine": /sejour|salon|living/,
  cuisine: /cuisine|kitchenette/,
  chambre: /chambre|suite parentale/,
  "salle-eau": /salle d.eau|salle de bain|sdb|douche/,
  wc: /^wc|toilette|\bwc\b/,
  bureau: /^bureau/,
  buanderie: /buanderie/,
  cellier: /cellier|rangement|placard|debarras/,
  entree: /entree|hall|vestibule/,
  dressing: /dressing/,
};

/** Meubles proposés quand le plan doit être meublé et que le programme n'en précise pas */
export function meublesParDefaut(type: TypePiece, rang = 0): string[] {
  switch (type) {
    case "sejour":
      return ["canape-3-places", "meuble-tv", "table-basse", "table-4-places"];
    case "sejour-cuisine":
      return ["refrigerateur", "evier", "plan-travail-120", "plaques-cuisson", "canape-2-places", "meuble-tv", "table-4-places"];
    case "cuisine":
      return ["refrigerateur", "evier", "plan-travail-120", "plaques-cuisson"];
    case "chambre":
      return [rang === 0 ? "lit-160" : "lit-140", "chevet", "chevet", "armoire-2-portes"];
    case "salle-eau":
      return ["douche-90x120", "meuble-vasque"];
    case "wc":
      return ["wc"];
    case "bureau":
      return ["bureau", "chaise"];
    default:
      return [];
  }
}

/** Contrôle, complète et met en forme le programme */
export function normaliserProgramme(p: Programme): ProgrammeNormalise {
  const pieces: PieceNormalisee[] = [];
  const compte = new Map<TypePiece, number>();
  for (const x of p.pieces) {
    const type = typeDePiece(x.type) ?? (x.nom ? typeDePiece(x.nom) : null);
    if (!type) continue;
    const [cibleDefaut, minDefaut] = SURFACES[type];
    let cible = x.surface ?? (x.surfaceMin && x.surfaceMax ? (x.surfaceMin + x.surfaceMax) / 2 : x.surfaceMin ?? x.surfaceMax ?? cibleDefaut);
    cible = Math.min(Math.max(cible, minDefaut * 0.8), cibleDefaut * 3.5);
    const rang = compte.get(type) ?? 0;
    compte.set(type, rang + 1);
    const nomLibre = x.nom?.trim();
    const nom = nomLibre && MOTIF_NOM[type].test(sansAccent(nomLibre)) ? nomLibre : NOMS[type];
    const meubles = (x.meubles ?? []).filter((id) => !!objetCatalogue(id));
    pieces.push({ type, nom, cible, min: minDefaut, meubles });
  }
  // il faut une pièce de vie
  if (!pieces.some((x) => x.type === "sejour" || x.type === "sejour-cuisine")) {
    pieces.unshift({ type: "sejour", nom: "Séjour", cible: SURFACES.sejour[0], min: SURFACES.sejour[1], meubles: [] });
  }
  // noms uniques : « Chambre 1 », « Chambre 2 »…
  const parNom = new Map<string, PieceNormalisee[]>();
  for (const x of pieces) parNom.set(x.nom, [...(parNom.get(x.nom) ?? []), x]);
  for (const [nom, l] of parNom) if (l.length > 1) l.forEach((x, i) => (x.nom = `${nom} ${i + 1}`));
  const meuble = p.meuble ?? pieces.some((x) => x.meubles.length > 0);
  if (meuble) {
    let rangChambre = 0;
    for (const x of pieces) {
      if (x.meubles.length) continue;
      x.meubles = meublesParDefaut(x.type, x.type === "chambre" ? rangChambre++ : 0).filter((id) => !!objetCatalogue(id));
      // petite salle d'eau : douche de 80
      if (x.type === "salle-eau" && x.cible < 5) x.meubles = x.meubles.map((id) => (id === "douche-90x120" ? "douche-80" : id));
    }
    // pas de WC séparé : la cuvette va dans la première salle d'eau
    const sde = pieces.find((x) => x.type === "salle-eau");
    if (sde && !pieces.some((x) => x.type === "wc") && !sde.meubles.some((id) => /^wc/.test(id))) sde.meubles.push("wc");
  }
  return {
    nom: (p.nom?.trim() || "Projet conçu par l'IA").slice(0, 80),
    pieces,
    voisinages: p.voisinages ?? [],
    entree: p.entree,
    sejour: p.sejour ?? "sud",
    terrain: p.terrain,
    meuble,
    murExterieur: p.murExterieur && typeMur(p.murExterieur)?.ifc.exterieur ? p.murExterieur : undefined,
    surfaceTotale: pieces.reduce((s, x) => s + x.cible, 0),
  };
}

// ---------------------------------------------------------------------------
// Programme déduit d'un texte, sans IA (secours)
// ---------------------------------------------------------------------------

const CHIFFRES: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6 };
const nombreDe = (t: string | undefined) => (t ? (CHIFFRES[t] ?? Number(t)) : NaN);

/** La demande veut-elle une cuisine ouverte (« salon ouvert sur la cuisine », « cuisine américaine »…) ? */
export function cuisineOuverteDemandee(texte: string): boolean {
  const t = sansAccent(texte);
  return /cuisine (ouverte|americaine)|sejour.?cuisine|(salon|sejour|living|piece de vie)s? ouverte?s? sur (la |une )?cuisine|cuisine ouverte sur|open.?space/.test(t);
}

/**
 * Si la demande veut une cuisine ouverte mais que le programme sépare séjour et cuisine,
 * on les réunit en une seule pièce « sejour-cuisine » (pas de cloison entre les deux).
 */
export function fusionnerCuisineOuverte(p: Programme, demande: string): { programme: Programme; fusion: boolean } {
  if (!cuisineOuverteDemandee(demande)) return { programme: p, fusion: false };
  const is = p.pieces.findIndex((x) => x.type === "sejour");
  const ic = p.pieces.findIndex((x) => x.type === "cuisine");
  if (is < 0 || ic < 0 || p.pieces.some((x) => x.type === "sejour-cuisine")) return { programme: p, fusion: false };
  const s = p.pieces[is];
  const c = p.pieces[ic];
  const surf = (x: typeof s) => x.surface ?? (x.surfaceMin && x.surfaceMax ? (x.surfaceMin + x.surfaceMax) / 2 : (x.surfaceMin ?? x.surfaceMax));
  const ss = surf(s);
  const sc = surf(c);
  const reunie = { ...s, type: "sejour-cuisine" as const, surface: ss && sc ? ss + sc : undefined, surfaceMin: undefined, surfaceMax: undefined, meubles: s.meubles || c.meubles ? [...(s.meubles ?? []), ...(c.meubles ?? [])] : undefined };
  const pieces = p.pieces.filter((_, i) => i !== ic).map((x, i) => (i === (ic < is ? is - 1 : is) ? reunie : x));
  const voisinages = p.voisinages?.map((v) => v.map((t) => (t === "sejour" || t === "cuisine" ? "sejour-cuisine" : t))).filter((v) => v[0] !== v[1]);
  return { programme: { ...p, pieces, ...(p.voisinages ? { voisinages } : {}) } as Programme, fusion: true };
}

export function programmeDepuisTexte(texte: string): Programme {
  const t = sansAccent(texte);
  const surface = Number(t.match(/(\d{2,3})\s*(?:m2|m²|m\b|metres? carres)/)?.[1] ?? NaN);
  const tN = Number(t.match(/\b[tf]\s?(\d)\b/)?.[1] ?? NaN);
  let chambres = nombreDe(t.match(/(\d|un|une|deux|trois|quatre|cinq|six)\s+chambres?/)?.[1]);
  const studio = /studio/.test(t) || tN === 1;
  if (!Number.isFinite(chambres)) chambres = studio ? 0 : Number.isFinite(tN) ? Math.max(1, tN - 1) : surface ? Math.max(1, Math.min(5, Math.round((surface - 35) / 22))) : 2;
  const sde = nombreDe(t.match(/(\d|un|une|deux|trois)\s+salles? d.?eau|(\d|deux|trois)\s+salles? de bains?/)?.slice(1).find(Boolean)) || (chambres >= 4 ? 2 : 1);
  const ouverte = studio || cuisineOuverteDemandee(texte);
  const pieces: Programme["pieces"] = [];
  pieces.push(ouverte ? { type: "sejour-cuisine" } : { type: "sejour" });
  if (!ouverte) pieces.push({ type: "cuisine" });
  for (let i = 0; i < chambres; i++) pieces.push({ type: "chambre", surface: i === 0 && chambres > 1 ? 13 : 11 });
  for (let i = 0; i < sde; i++) pieces.push({ type: "salle-eau" });
  if (chambres >= 2 || /\bwc\b|toilette/.test(t)) pieces.push({ type: "wc" });
  if (/bureau/.test(t)) pieces.push({ type: "bureau" });
  if (/buanderie/.test(t)) pieces.push({ type: "buanderie" });
  if (/entree|hall/.test(t) || (surface || 0) >= 100) pieces.push({ type: "entree" });
  // surface demandée : le séjour absorbe la différence (circulations ≈ 10 %)
  if (Number.isFinite(surface)) {
    const autres = pieces.slice(1).reduce((s, x) => s + (x.surface ?? SURFACES[typeDePiece(x.type)!][0]), 0);
    const vie = surface * (studio ? 0.97 : 0.9) - autres;
    pieces[0].surface = Math.max(studio ? 14 : 18.5, Math.round(vie));
  }
  const orient = (mot: string) => (ORIENTATIONS as readonly string[]).find((o) => new RegExp(`${mot}[^.]{0,25}\\b(au |a l.|plein )?${o}\\b`).test(t)) as Orientation | undefined;
  return {
    nom: studio ? "Studio" : `Maison ${chambres} chambre${chambres > 1 ? "s" : ""}`,
    message: "Programme déduit de votre texte (sans IA).",
    pieces,
    sejour: orient("sejour") ?? orient("salon"),
    entree: orient("entree"),
    meuble: /meubl/.test(t),
  };
}
