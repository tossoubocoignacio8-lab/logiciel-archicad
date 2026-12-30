/**
 * themes.ts — L'ESPACE DE TRAVAIL PERSONNALISABLE (thèmes, disposition, lisibilité)
 * ==================================================================================
 *
 * Toute l'apparence passe par des VARIABLES CSS (--fond, --accent...) posées sur la page.
 * Changer de thème = recalculer ces variables : tout change d'un coup.
 *
 * Les couleurs de TEXTE ne sont jamais choisies à la main : elles sont calculées
 * pour garder un contraste suffisant (norme WCAG : au moins 4,5:1) quel que soit le fond.
 *
 * Pour créer un nouveau thème par défaut : ajoutez une entrée dans THEMES (voir LISEZMOI.md).
 */

import { z } from "zod";

// ---------------------------------------------------------------------------
// 1. Le format des préférences (sauvegardées dans le navigateur, exportables en JSON)
// ---------------------------------------------------------------------------

const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "couleur au format #RRGGBB");

export const CouleursSchema = z.object({
  fond: Hex, // fond de l'application et du plan
  panneau: Hex, // panneaux (outils, propriétés, barres)
  accent: Hex, // boutons principaux, sélection
  accent2: Hex, // second accent (badges, détails)
  traits: Hex, // traits du plan (murs...)
  grille: Hex, // grille du plan
});

export const FORMES = { droit: 0, standard: 8, doux: 14, pilule: 8 } as const;
export const PAS_GRILLE = [0.05, 0.1, 0.25, 0.5, 1] as const;

/** Familles de cotes affichées à l'écran (V1.7 : chaque famille s'active séparément dans le menu Affichage) */
export const COTES_ECRAN_DEFAUT = {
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
export const AFFICHAGE_DEFAUT = { regles: true, repere: true, grille: true, guides: true, cotes: COTES_ECRAN_DEFAUT };
export const VUE3D_DEFAUT = { qualite: "auto" as const, coloration: "materiaux" as const, latitude: 6.4969, longitude: 2.6289, fuseau: 1 };

export const PreferencesSchema = z.object({
  version: z.literal(1).default(1),
  themeId: z.string().max(40).default("calque"),
  nom: z.string().max(60).default("Calque"),
  couleurs: CouleursSchema,
  formes: z.enum(["droit", "standard", "doux", "pilule"]).default("standard"),
  rayon: z.number().min(0).max(24).default(8), // angles des panneaux (px)
  bordures: z.enum(["fines", "epaisses"]).default("fines"),
  policeCotes: z.enum(["normale", "chasse-fixe"]).default("normale"),
  barreOutils: z.enum(["gauche", "haut"]).default("gauche"),
  tailleIcones: z.enum(["petite", "moyenne", "grande"]).default("moyenne"),
  proprietes: z.enum(["droite", "gauche"]).default("droite"),
  biblioRepliee: z.boolean().default(false),
  proprietesRepliee: z.boolean().default(false),
  densite: z.enum(["compacte", "normale", "aeree"]).default("normale"),
  tailleTexte: z.number().min(12).max(18).default(14),
  epaisseurTraits: z.number().min(0.5).max(2.5).default(1),
  pasGrille: z.number().min(0.05).max(1).default(0.1),
  /** Menu « Affichage » du plan 2D */
  affichage: z
    .object({
      regles: z.boolean().default(true),
      repere: z.boolean().default(true),
      grille: z.boolean().default(true),
      guides: z.boolean().default(true),
      cotes: z
        .object(Object.fromEntries(Object.entries(COTES_ECRAN_DEFAUT).map(([k, v]) => [k, z.boolean().catch(v).default(v)])) as { [K in keyof typeof COTES_ECRAN_DEFAUT]: z.ZodDefault<z.ZodCatch<z.ZodBoolean>> })
        .default(COTES_ECRAN_DEFAUT),
    })
    .default(AFFICHAGE_DEFAUT),
  /** Exports PNG, SVG et PDF : inclure les cotes, l'échelle et le nord */
  exportMesures: z.boolean().default(true),
  /** Réglages de la vue 3D */
  vue3d: z
    .object({
      qualite: z.enum(["auto", "basse", "moyenne", "haute"]).default("auto"),
      coloration: z.enum(["materiaux", "categories"]).default("materiaux"),
      latitude: z.number().min(-90).max(90).default(6.4969),
      longitude: z.number().min(-180).max(180).default(2.6289),
      fuseau: z.number().min(-12).max(14).default(1),
    })
    .default(VUE3D_DEFAUT),
});
export type Couleurs = z.infer<typeof CouleursSchema>;
export type Preferences = z.infer<typeof PreferencesSchema>;

// ---------------------------------------------------------------------------
// 2. Les 5 thèmes par défaut
// ---------------------------------------------------------------------------

type Theme = Pick<Preferences, "themeId" | "nom" | "couleurs" | "formes" | "rayon" | "bordures" | "policeCotes"> & { description: string };

export const THEMES: Theme[] = [
  {
    themeId: "calque",
    nom: "Calque",
    description: "Clair et sobre, comme une feuille de calque.",
    couleurs: { fond: "#F6F6F3", panneau: "#FFFFFF", accent: "#2563EB", accent2: "#0F766E", traits: "#1F2937", grille: "#E2E3DE" },
    formes: "standard",
    rayon: 8,
    bordures: "fines",
    policeCotes: "normale",
  },
  {
    themeId: "nuit",
    nom: "Atelier de nuit",
    description: "Sombre, reposant pour les yeux le soir.",
    couleurs: { fond: "#14161A", panneau: "#1E2127", accent: "#22D3EE", accent2: "#A78BFA", traits: "#E5E7EB", grille: "#2A2E35" },
    formes: "standard",
    rayon: 8,
    bordures: "fines",
    policeCotes: "normale",
  },
  {
    themeId: "bleu",
    nom: "Bleu de plan",
    description: "L'esprit des tirages d'architecte : traits blancs sur fond bleu.",
    couleurs: { fond: "#0B3D91", panneau: "#0A3478", accent: "#FFD166", accent2: "#7FDBFF", traits: "#FFFFFF", grille: "#2C5AA8" },
    formes: "droit",
    rayon: 0,
    bordures: "fines",
    policeCotes: "chasse-fixe",
  },
  {
    themeId: "terre",
    nom: "Terre cuite",
    description: "Chaleureux : tons de brique et de végétation.",
    couleurs: { fond: "#FBF5EE", panneau: "#FFFFFF", accent: "#C2410C", accent2: "#15803D", traits: "#43302B", grille: "#EADFD2" },
    formes: "doux",
    rayon: 14,
    bordures: "fines",
    policeCotes: "normale",
  },
  {
    themeId: "contraste",
    nom: "Contraste élevé",
    description: "Lisibilité maximale : noir, blanc et jaune, bordures épaisses.",
    couleurs: { fond: "#000000", panneau: "#000000", accent: "#FFD600", accent2: "#00E5FF", traits: "#FFFFFF", grille: "#4A4A4A" },
    formes: "droit",
    rayon: 2,
    bordures: "epaisses",
    policeCotes: "normale",
  },
];

/** Préférences par défaut : thème « Calque », outils à gauche, propriétés à droite */
export function preferencesParDefaut(): Preferences {
  return PreferencesSchema.parse({ ...appliquerTheme(null, THEMES[0]) });
}

/** Applique un thème (couleurs et formes) en gardant la disposition choisie */
export function appliquerTheme(prefs: Preferences | null, theme: Theme): Preferences {
  const base = prefs ?? PreferencesSchema.parse({ couleurs: THEMES[0].couleurs });
  const { description: _description, ...reste } = theme;
  void _description;
  return { ...base, ...reste, couleurs: { ...theme.couleurs } };
}

// ---------------------------------------------------------------------------
// 3. Contraste (règle WCAG) et calcul des couleurs de texte
// ---------------------------------------------------------------------------

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}
function hex([r, g, b]: number[]): string {
  return "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("").toUpperCase();
}
/** Mélange deux couleurs (t = 0 → a ; t = 1 → b) */
export function melange(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return hex(x.map((v, i) => v + (y[i] - v) * t));
}
/** Luminance relative (0 = noir, 1 = blanc) */
export function luminance(c: string): number {
  const [r, g, b] = rgb(c).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Rapport de contraste entre deux couleurs (de 1 à 21) */
export function contraste(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
const SOMBRE = "#111827";
const CLAIR = "#FFFFFF";
/** Le texte le plus lisible (sombre ou clair) sur un fond */
export function texteSur(fond: string): string {
  return contraste(SOMBRE, fond) >= contraste(CLAIR, fond) ? SOMBRE : CLAIR;
}
/**
 * Rapproche une couleur du noir ou du blanc (selon le fond) jusqu'à atteindre
 * le contraste minimal demandé. Garde la teinte autant que possible.
 */
export function ajuster(couleur: string, fond: string, minimum = 4.5): string {
  if (contraste(couleur, fond) >= minimum) return couleur.toUpperCase();
  const cible = texteSur(fond);
  for (let t = 0.05; t <= 1.0001; t += 0.05) {
    const c = melange(couleur, cible, t);
    if (contraste(c, fond) >= minimum) return c;
  }
  return cible;
}

// ---------------------------------------------------------------------------
// 4. Préférences → variables CSS
// ---------------------------------------------------------------------------

export type Variables = { vars: Record<string, string>; attrs: Record<string, string> };

export function calculerVariables(p: Preferences): Variables {
  const c = p.couleurs;
  const texte = texteSur(c.panneau);
  const texteFond = texteSur(c.fond);
  const epaisses = p.bordures === "epaisses";
  const alerteFond = melange("#F59E0B", c.panneau, 0.82);
  const succesFond = melange("#16A34A", c.panneau, 0.84);
  const vars: Record<string, string> = {
    "--fond": c.fond,
    "--panneau": c.panneau,
    "--texte": texte,
    "--texte-doux": ajuster(melange(texte, c.panneau, 0.35), c.panneau, 4.5),
    "--texte-fond": texteFond,
    "--texte-fond-doux": ajuster(melange(texteFond, c.fond, 0.35), c.fond, 4.5),
    "--bordure": epaisses ? ajuster(melange(texte, c.panneau, 0.25), c.panneau, 3) : melange(texte, c.panneau, 0.82),
    "--bordure-forte": ajuster(melange(texte, c.panneau, 0.55), c.panneau, 3),
    "--survol": melange(texte, c.panneau, 0.93),
    "--accent": c.accent,
    "--sur-accent": texteSur(c.accent),
    "--accent-texte": ajuster(c.accent, c.panneau, 4.5),
    "--accent-clair": melange(c.accent, c.panneau, 0.86),
    "--sur-accent-clair": ajuster(c.accent, melange(c.accent, c.panneau, 0.86), 4.5),
    "--accent2": c.accent2,
    "--accent2-texte": ajuster(c.accent2, c.panneau, 4.5),
    "--danger": ajuster("#C63D3D", c.panneau, 4.5),
    "--succes": ajuster("#1F8A4C", c.panneau, 4.5),
    "--alerte-fond": alerteFond,
    "--alerte-texte": ajuster("#92400E", alerteFond, 4.5),
    "--succes-fond": succesFond,
    "--succes-texte": ajuster("#166534", succesFond, 4.5),
    "--plan-fond": c.fond,
    "--plan-traits": c.traits,
    "--grille": c.grille,
    "--grille-forte": melange(c.grille, c.traits, 0.22),
    "--rayon": `${p.rayon}px`,
    "--rayon-bouton": p.formes === "pilule" ? "999px" : `${p.rayon}px`,
    "--rayon-petit": `${Math.min(p.rayon, 6)}px`,
    "--bordure-largeur": epaisses ? "2px" : "1px",
    "--police-cotes": p.policeCotes === "chasse-fixe" ? `"JetBrains Mono", "Cascadia Mono", Consolas, "Courier New", monospace` : "inherit",
    "--taille-texte": `${p.tailleTexte}px`,
    "--taille-icone": p.tailleIcones === "petite" ? "16px" : p.tailleIcones === "grande" ? "24px" : "20px",
    "--espace": p.densite === "compacte" ? "0.72" : p.densite === "aeree" ? "1.3" : "1",
    "--ombre": luminance(c.panneau) < 0.2 ? "0 8px 24px rgba(0,0,0,.55)" : "0 8px 24px rgba(20,40,60,.15)",
  };
  const attrs: Record<string, string> = {
    "data-theme": luminance(c.panneau) < 0.25 ? "sombre" : "clair",
    "data-outils": p.barreOutils,
    "data-proprietes": p.proprietes,
    "data-densite": p.densite,
  };
  return { vars, attrs };
}

/** Palette du plan 2D (elle suit le thème) */
export function palettePlan(p: Preferences) {
  const c = p.couleurs;
  const texte = texteSur(c.fond);
  return {
    fond: c.fond,
    traits: c.traits,
    texte,
    texteDoux: ajuster(melange(texte, c.fond, 0.35), c.fond, 4.5),
    vitrage: ajuster("#3B82C4", c.fond, 3),
    epaisseur: p.epaisseurTraits,
    policeCotes: p.policeCotes === "chasse-fixe" ? "JetBrains Mono, Cascadia Mono, Consolas, Courier New, monospace" : "Inter, Segoe UI, Arial, sans-serif",
    grille: c.grille,
    grilleForte: melange(c.grille, c.traits, 0.22),
    accent: ajuster(c.accent, c.fond, 3),
  };
}

/** Contrôles de lisibilité affichés dans « Personnaliser mon espace » (et vérifiés par les tests) */
export function controlesLisibilite(p: Preferences): { nom: string; ratio: number; minimum: number }[] {
  const v = calculerVariables(p).vars;
  const pal = palettePlan(p);
  return [
    { nom: "Texte sur les panneaux", ratio: contraste(v["--texte"], v["--panneau"]), minimum: 4.5 },
    { nom: "Texte secondaire sur les panneaux", ratio: contraste(v["--texte-doux"], v["--panneau"]), minimum: 4.5 },
    { nom: "Texte sur le fond", ratio: contraste(v["--texte-fond"], v["--fond"]), minimum: 4.5 },
    { nom: "Texte des boutons principaux", ratio: contraste(v["--sur-accent"], v["--accent"]), minimum: 4.5 },
    { nom: "Liens et éléments actifs", ratio: contraste(v["--accent-texte"], v["--panneau"]), minimum: 4.5 },
    { nom: "Noms des pièces sur le plan", ratio: contraste(pal.texte, pal.fond), minimum: 4.5 },
    { nom: "Traits du plan sur le fond", ratio: contraste(p.couleurs.traits, p.couleurs.fond), minimum: 3 },
    { nom: "Messages d'alerte", ratio: contraste(v["--alerte-texte"], v["--alerte-fond"]), minimum: 4.5 },
  ];
}

// ---------------------------------------------------------------------------
// 5. Sauvegarde dans le navigateur, import / export
// ---------------------------------------------------------------------------

export const CLE_ESPACE = "ossature:espace:v1";
export const CLE_MON_THEME = "ossature:mon-theme:v1";
export const CLE_CSS = "ossature:espace-css:v1"; // lu par un petit script avant l'affichage (évite un « flash »)

/** Lit un thème importé (fichier JSON) ; renvoie une erreur claire s'il est invalide */
export function lireTheme(texte: string): { ok: true; prefs: Preferences } | { ok: false; erreur: string } {
  let brut: unknown;
  try {
    brut = JSON.parse(texte);
  } catch {
    return { ok: false, erreur: "Ce fichier n'est pas un JSON lisible." };
  }
  const obj = (brut ?? {}) as Record<string, unknown>;
  // Accepte un fichier exporté ({ ossature: "theme", preferences }) ou directement les préférences
  const r = PreferencesSchema.safeParse(obj.preferences ?? obj);
  if (!r.success) {
    const i = r.error.issues[0];
    return { ok: false, erreur: `Thème invalide : ${i?.path.join(".") || "(racine)"} — ${i?.message}` };
  }
  return { ok: true, prefs: r.data };
}

/** Contenu du fichier d'export d'un thème */
export function exporterTheme(p: Preferences): string {
  return JSON.stringify({ ossature: "theme", version: 1, preferences: p }, null, 2);
}

export function chargerPreferences(): Preferences {
  try {
    const brut = localStorage.getItem(CLE_ESPACE);
    if (brut) {
      const r = PreferencesSchema.safeParse(JSON.parse(brut));
      if (r.success) return r.data;
    }
  } catch {
    /* navigateur sans stockage : on garde le défaut */
  }
  return preferencesParDefaut();
}

export function chargerMonTheme(): Preferences | null {
  try {
    const brut = localStorage.getItem(CLE_MON_THEME);
    if (!brut) return null;
    const r = PreferencesSchema.safeParse(JSON.parse(brut));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** Applique les préférences à la page (variables CSS + attributs) et les sauvegarde */
export function appliquerEspace(p: Preferences, sauver = true) {
  const { vars, attrs } = calculerVariables(p);
  const racine = document.documentElement;
  for (const [k, v] of Object.entries(vars)) racine.style.setProperty(k, v);
  for (const [k, v] of Object.entries(attrs)) racine.setAttribute(k, v);
  if (!sauver) return;
  try {
    localStorage.setItem(CLE_ESPACE, JSON.stringify(p));
    localStorage.setItem(CLE_CSS, JSON.stringify({ vars, attrs }));
  } catch {
    /* navigation privée : tant pis, les réglages valent pour cette visite */
  }
}

/** Petit script lancé avant l'affichage de la page : applique le thème sauvegardé sans « flash » */
export const SCRIPT_ANTI_FLASH = `try{var s=localStorage.getItem("${CLE_CSS}");if(s){var d=JSON.parse(s),r=document.documentElement;for(var k in d.vars)r.style.setProperty(k,d.vars[k]);for(var a in d.attrs)r.setAttribute(a,d.attrs[a]);}}catch(e){}`;

/**
 * Corrige des couleurs personnalisées peu lisibles : éclaircit ou fonce le fond et
 * les panneaux jusqu'à ce que le texte passe, et renforce les traits du plan.
 */
export function corrigerLisibilite(p: Preferences): Preferences {
  const c = { ...p.couleurs };
  const pousser = (couleur: string) => {
    let x = couleur;
    for (let i = 0; i < 20 && contraste(texteSur(x), x) < 4.6; i++) x = melange(x, luminance(x) > 0.18 ? "#FFFFFF" : "#000000", 0.12);
    return x;
  };
  c.panneau = pousser(c.panneau);
  c.fond = pousser(c.fond);
  c.traits = ajuster(c.traits, c.fond, 3);
  const res = { ...p, couleurs: c };
  // l'accent : son texte doit rester lisible
  res.couleurs.accent = pousser(c.accent);
  return res;
}
