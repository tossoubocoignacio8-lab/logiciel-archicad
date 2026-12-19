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
import { regles } from "../regles";
import type { Projet } from "../modele/schema";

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
  niveau: z.coerce.number().int().min(-1).max(6).optional().catch(undefined), // 0 = RDC, 1 = R+1…
});

/** V2 : formes de toiture et couvertures reconnues dans le programme */
const FORMES_TOIT = ["terrasse", "1-pan", "2-pans", "4-pans", "demi-croupe", "pyramidale", "mansarde", "papillon", "sheds"] as const;
const COUV = ["tole-bac", "tole-ondulee", "bac-alu", "tuile-terre-cuite", "tuile-beton", "bardeaux", "dalle", "vegetalisee"] as const;
/** Reconnaît une forme de toiture écrite librement (« 4 versants », « toit plat »…) */
export function formeToitDe(t: string | undefined): (typeof FORMES_TOIT)[number] | undefined {
  if (!t) return undefined;
  const n = sansAccent(t);
  if ((FORMES_TOIT as readonly string[]).includes(n)) return n as (typeof FORMES_TOIT)[number];
  if (/demi.?croupe/.test(n)) return "demi-croupe";
  if (/(4|quatre) (versants|pans)|croupe|4-pans/.test(n)) return "4-pans";
  if (/(2|deux) (versants|pans)|2-pans|double pente/.test(n)) return "2-pans";
  if (/mono.?pente|(1|un) (versant|pan)|appentis/.test(n)) return "1-pan";
  if (/pyramid/.test(n)) return "pyramidale";
  if (/mansard/.test(n)) return "mansarde";
  if (/papillon/.test(n)) return "papillon";
  if (/shed/.test(n)) return "sheds";
  if (/plat|terrasse/.test(n)) return "terrasse";
  return undefined;
}
/** Reconnaît une couverture (« tôle », « tuiles »…) */
export function couvertureDe(t: string | undefined): (typeof COUV)[number] | undefined {
  if (!t) return undefined;
  const n = sansAccent(t);
  if ((COUV as readonly string[]).includes(n)) return n as (typeof COUV)[number];
  if (/ondul/.test(n)) return "tole-ondulee";
  if (/alu/.test(n)) return "bac-alu";
  if (/tole|bac acier|zinc/.test(n)) return "tole-bac";
  if (/tuiles? (en )?beton/.test(n)) return "tuile-beton";
  if (/tuile/.test(n)) return "tuile-terre-cuite";
  if (/bardeau|shingle/.test(n)) return "bardeaux";
  if (/vegetal/.test(n)) return "vegetalisee";
  if (/dalle|beton/.test(n)) return "dalle";
  return undefined;
}
const ToitProgramme = z
  .object({
    type: z.string().max(40).optional().catch(undefined),
    couverture: z.string().max(40).optional().catch(undefined),
    pente: z.coerce.number().min(0.5).max(300).optional().catch(undefined),
    accessible: z.boolean().optional().catch(undefined),
    protection: z.enum(["garde-corps", "acrotere"]).optional().catch(undefined),
  })
  .optional()
  .catch(undefined);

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
  // V2 : bâtiment à étages, escalier, toiture, balcons, terrasse, éclairage, terrain en pente
  niveaux: z.coerce.number().int().min(0).max(5).optional().catch(undefined), // étages au-dessus du RDC (1 = R+1)
  escalier: z.object({ type: z.string().max(60).optional().catch(undefined) }).optional().catch(undefined),
  toiture: ToitProgramme,
  balcons: z.coerce.number().int().min(0).max(6).optional().catch(undefined),
  terrasse: z.boolean().optional().catch(undefined), // toiture-terrasse accessible
  forme: z.enum(["rectangle", "L"]).optional().catch(undefined),
  eclairage: z.boolean().optional().catch(undefined),
  penteTerrain: z.coerce.number().min(0).max(40).optional().catch(undefined), // %
  // surface habitable demandée : au total (tous niveaux) sauf si « par niveau » est précisé
  surfaceHabitable: z.coerce.number().min(10).max(3000).optional().catch(undefined),
  surfaceParNiveau: z.boolean().optional().catch(undefined),
});
export type Programme = z.infer<typeof ProgrammeSchema>;

/** Une pièce prête à dessiner */
export type PieceNormalisee = { type: TypePiece; nom: string; cible: number; min: number; meubles: string[]; niveau?: number };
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
  // V2
  niveaux: number;
  escalier: string; // type du catalogue
  toiture?: { type: (typeof FORMES_TOIT)[number]; couverture: (typeof COUV)[number]; pente?: number; accessible: boolean; protection: "garde-corps" | "acrotere" };
  balcons: number;
  terrasse: boolean;
  forme: "rectangle" | "L";
  eclairage: boolean;
  penteTerrain: number;
  /** Surface habitable demandée (le générateur la vise, tolérance dans les règles) */
  cible?: { valeur: number; parNiveau: boolean };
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
    // pièces trop grandes ramenées à la surface de référence maximale (règles « surfaces.* »)
    cible = Math.min(cible, surfaceMaxRef(type));
    const rang = compte.get(type) ?? 0;
    compte.set(type, rang + 1);
    const nomLibre = x.nom?.trim();
    const nom = nomLibre && MOTIF_NOM[type].test(sansAccent(nomLibre)) ? nomLibre : NOMS[type];
    const meubles = (x.meubles ?? []).filter((id) => !!objetCatalogue(id));
    pieces.push({ type, nom, cible, min: minDefaut, meubles, niveau: x.niveau });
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
    ...extrasV2(p),
    cible: p.surfaceHabitable ? { valeur: p.surfaceHabitable, parNiveau: !!p.surfaceParNiveau } : undefined,
  };
}

/**
 * Surfaces de référence (m²) : [minimum, maximum] par type de pièce. Les valeurs principales viennent des
 * règles modifiables (« surfaces.chambreMax »…), les autres sont fixées ici.
 */
export function surfacesReference(type: TypePiece, projet?: Pick<Projet, "regles"> | null): [number, number] {
  const R = regles(projet).surfaces;
  switch (type) {
    case "chambre":
      return [R.chambreMin, R.chambreMax];
    case "sejour":
      return [R.sejourMin, R.sejourMax];
    case "sejour-cuisine":
      return [R.sejourMin + R.cuisineMin * 0.5, R.sejourMax + R.cuisineMax];
    case "cuisine":
      return [R.cuisineMin, R.cuisineMax];
    case "salle-eau":
      return [R.salleEauMin, R.salleEauMax];
    case "wc":
      return [R.wcMin, R.wcMax];
    case "bureau":
      return [7, 14];
    case "buanderie":
      return [3, 7];
    case "cellier":
      return [1.5, 5];
    case "entree":
      return [3, 8];
    case "dressing":
      return [2.5, 7];
  }
}
export const surfaceMaxRef = (type: TypePiece, projet?: Pick<Projet, "regles"> | null) => surfacesReference(type, projet)[1];

/**
 * Surface demandée dans un texte : « 120 m² » → total ; « 120 m² par niveau / par étage » → par niveau.
 * Les surfaces de pièces (« chambre de 12 m² ») sont ignorées : on prend la première surface qui n'est pas
 * précédée d'un nom de pièce.
 */
export function surfaceDemandee(texte: string): { valeur: number; parNiveau: boolean } | null {
  const t = sansAccent(texte);
  const re = /(\d{2,4}(?:[.,]\d+)?)\s*(?:m2|m²|m\b|metres? carres)(\s*(?:habitables?|au total|de surface)?\s*(par (?:niveau|etage|plateau)|chacun|a chaque (?:niveau|etage))?)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const avant = t.slice(Math.max(0, m.index - 30), m.index);
    if (/(chambre|sejour|salon|cuisine|salle|bureau|wc|terrasse|balcon|garage|terrain|parcelle|jardin)[^,.;\d]{0,15}$/.test(avant)) continue;
    const v = Number(m[1].replace(",", "."));
    if (v < 10 || v > 3000) continue;
    return { valeur: v, parNiveau: !!m[3] || /par (niveau|etage)/.test(t.slice(m.index, m.index + 60)) };
  }
  return null;
}

/** Champs V2 du programme, avec leurs valeurs par défaut */
function extrasV2(p: Programme): Pick<ProgrammeNormalise, "niveaux" | "escalier" | "toiture" | "balcons" | "terrasse" | "forme" | "eclairage" | "penteTerrain"> {
  const niveauxPieces = Math.max(0, ...p.pieces.map((x) => x.niveau ?? 0));
  const niveaux = Math.min(5, Math.max(p.niveaux ?? 0, niveauxPieces));
  const terrasse = !!(p.terrasse || (p.toiture?.accessible && formeToitDe(p.toiture?.type) === "terrasse"));
  let toiture: ProgrammeNormalise["toiture"];
  const type = terrasse ? "terrasse" : formeToitDe(p.toiture?.type);
  if (type || p.toiture) {
    const t = type ?? "2-pans";
    const couv = couvertureDe(p.toiture?.couverture) ?? (t === "terrasse" ? "dalle" : "tole-bac");
    toiture = { type: t, couverture: t === "terrasse" && couv !== "vegetalisee" ? "dalle" : t !== "terrasse" && (couv === "dalle" || couv === "vegetalisee") ? "tole-bac" : couv, pente: p.toiture?.pente, accessible: terrasse, protection: p.toiture?.protection ?? "garde-corps" };
  }
  const esc = p.escalier?.type;
  const escalier = esc && /^escalier-/.test(esc) ? esc : esc && /colima|helico/.test(sansAccent(esc)) ? "escalier-helicoidal" : esc && /droit/.test(sansAccent(esc)) ? "escalier-droit" : esc && /\bl\b|quart/.test(sansAccent(esc)) ? "escalier-l-palier" : "escalier-demi-tournant";
  return { niveaux, escalier, toiture, balcons: p.balcons ?? 0, terrasse, forme: p.forme ?? "rectangle", eclairage: p.eclairage ?? true, penteTerrain: p.penteTerrain ?? 0 };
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

/**
 * Nombre de chambres écrit EXPLICITEMENT dans la demande : « 4 chambres », « T3 » / « F3 » (séjour + 2 chambres),
 * « studio » (0). null si la demande n'en dit rien (le nombre est alors laissé à l'IA).
 */
export function chambresDemandees(texte: string): number | null {
  const t = sansAccent(texte);
  const n = nombreDe(t.match(/(\d|un|une|deux|trois|quatre|cinq|six)\s+chambres?/)?.[1]);
  if (Number.isFinite(n)) return n;
  const tN = Number(t.match(/\b[tf]\s?(\d)\b/)?.[1] ?? NaN);
  if (tN === 1 || /\bstudio\b/.test(t)) return 0;
  if (Number.isFinite(tN) && tN >= 2) return tN - 1;
  return null;
}

/** Met le programme au nombre de chambres voulu : retire les plus petites, ou ajoute des chambres de 11 m² */
export function ajusterChambres(p: Programme, voulu: number): { programme: Programme; avant: number } {
  const chambres = p.pieces.filter((x) => typeDePiece(x.type) === "chambre");
  const avant = chambres.length;
  if (avant === voulu) return { programme: p, avant };
  let pieces = [...p.pieces];
  if (avant > voulu) {
    const retirer = new Set([...chambres].sort((a, b) => (a.surface ?? 11) - (b.surface ?? 11)).slice(0, avant - voulu));
    pieces = pieces.filter((x) => !retirer.has(x));
  } else {
    const niveau = chambres.length ? chambres[chambres.length - 1].niveau : p.niveaux ? p.niveaux : undefined;
    for (let i = avant; i < voulu; i++) pieces.push({ type: "chambre", surface: 11, ...(niveau !== undefined ? { niveau } : {}) });
  }
  return { programme: { ...p, pieces }, avant };
}

export function programmeDepuisTexte(texte: string): Programme {
  const t = sansAccent(texte);
  const demandee = surfaceDemandee(texte);
  const nbNiv = 1 + (Number(t.match(/\br\s*\+\s*(\d)/)?.[1]) || 0);
  // surface totale (pour estimer le nombre de chambres) et surface du séjour en plain-pied
  const surface = demandee ? (demandee.parNiveau ? demandee.valeur * nbNiv : demandee.valeur) : NaN;
  const tN = Number(t.match(/\b[tf]\s?(\d)\b/)?.[1] ?? NaN);
  let chambres = nombreDe(t.match(/(\d|un|une|deux|trois|quatre|cinq|six)\s+chambres?/)?.[1]);
  const studio = /studio/.test(t) || tN === 1;
  const rPlus0 = Number(t.match(/\br\s*\+\s*(\d)/)?.[1] ?? NaN);
  if (!Number.isFinite(chambres) && rPlus0 >= 2 && !Number.isFinite(surface)) chambres = Math.min(6, 2 * rPlus0);
  if (!Number.isFinite(chambres)) chambres = studio ? 0 : Number.isFinite(tN) ? Math.max(1, tN - 1) : surface ? Math.max(1, Math.min(6, Math.round((surface - 35) / 22))) : 2;
  const sde = nombreDe(t.match(/(\d|un|une|deux|trois)\s+salles? d.?eau|(\d|deux|trois)\s+salles? de bains?/)?.slice(1).find(Boolean)) || (chambres >= 5 ? 3 : chambres >= 4 ? 2 : 1);
  const ouverte = studio || cuisineOuverteDemandee(texte);
  const pieces: Programme["pieces"] = [];
  pieces.push(ouverte ? { type: "sejour-cuisine" } : { type: "sejour" });
  if (!ouverte) pieces.push({ type: "cuisine" });
  for (let i = 0; i < chambres; i++) pieces.push({ type: "chambre", surface: i === 0 && chambres > 1 ? 13 : 11 });
  for (let i = 0; i < sde; i++) pieces.push({ type: "salle-eau" });
  if (chambres >= 2 || /\bwc\b|toilette/.test(t)) pieces.push({ type: "wc" });
  // grande surface : bureau et buanderie, plutôt que des pièces démesurées
  if (/bureau/.test(t) || (surface || 0) >= 180) pieces.push({ type: "bureau" });
  if (/buanderie/.test(t) || (surface || 0) >= 200) pieces.push({ type: "buanderie" });
  if (/entree|hall/.test(t) || (surface || 0) >= 100) pieces.push({ type: "entree" });
  // surface demandée (plain-pied) : le séjour absorbe la différence (circulations ≈ 10 %), sans dépasser
  // sa surface de référence. À étages, le générateur répartit lui-même la surface sur les niveaux.
  const aEtages = /\br\s*\+\s*[1-9]|etages?\b|duplex/.test(t);
  if (Number.isFinite(surface) && !aEtages) {
    const autres = pieces.slice(1).reduce((s, x) => s + (x.surface ?? SURFACES[typeDePiece(x.type)!][0]), 0);
    const vie = surface * (studio ? 0.97 : 0.9) - autres;
    pieces[0].surface = Math.max(studio ? 14 : 18.5, Math.round(vie));
  }
  const orient = (mot: string) => (ORIENTATIONS as readonly string[]).find((o) => new RegExp(`${mot}[^.]{0,25}\\b(au |a l.|plein )?${o}\\b`).test(t)) as Orientation | undefined;
  // V2 : étages, toiture, balcons, forme, pente du terrain
  const rPlus = Number(t.match(/\br\s*\+\s*(\d)/)?.[1] ?? NaN);
  const etages = Number.isFinite(rPlus) ? rPlus : /(\d|un|deux|trois)\s+etages?/.test(t) ? nombreDe(t.match(/(\d|un|deux|trois)\s+etages?/)![1]) : /\ba etage|duplex|un etage/.test(t) ? 1 : 0;
  const forme = formeToitDe(t.match(/(toiture|toit)[^.,]{0,40}/)?.[0]) ?? (/toit plat|toiture.?terrasse/.test(t) ? "terrasse" : undefined);
  const couverture = couvertureDe(t.match(/(tole|tuiles?|bac alu|bardeaux|vegetal\w*|ondulee)/)?.[0]);
  const terrasse = /terrasse accessible|toiture.?terrasse accessible|toit.?terrasse accessible/.test(t);
  const balcons = /balcons?/.test(t) ? Math.max(1, nombreDe(t.match(/(\d|un|deux|trois)\s+balcons?/)?.[1]) || 1) : 0;
  const pente = Number(t.match(/pente (?:de |d.environ )?(\d{1,2}(?:[.,]\d)?)\s*%/)?.[1]?.replace(",", ".") ?? NaN);
  // à l'étage, un WC en plus et une salle d'eau par étage de chambres
  if (etages > 0 && !pieces.some((x) => x.type === "wc")) pieces.push({ type: "wc" });
  return {
    nom: studio ? "Studio" : `Maison ${etages ? `R+${etages} ` : ""}${chambres} chambre${chambres > 1 ? "s" : ""}`,
    message: "Programme déduit de votre texte (sans IA).",
    pieces,
    sejour: orient("sejour") ?? orient("salon"),
    entree: orient("entree"),
    meuble: /meubl/.test(t),
    niveaux: etages || undefined,
    toiture: forme || couverture || terrasse ? { type: terrasse ? "terrasse" : forme, couverture, accessible: terrasse || undefined } : undefined,
    terrasse: terrasse || undefined,
    balcons: balcons || undefined,
    forme: /\ben l\b|plan en l|forme de l|en forme d.l/.test(t) ? "L" : undefined,
    penteTerrain: Number.isFinite(pente) ? pente : /terrain en pente|en pente/.test(t) ? 8 : undefined,
    surfaceHabitable: demandee?.valeur,
    surfaceParNiveau: demandee ? demandee.parNiveau : undefined,
  };
}
