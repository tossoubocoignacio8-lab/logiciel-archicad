/**
 * toiture.ts — GÉNÉRATION SIMPLE DE LA TOITURE
 * ============================================
 *
 * La toiture est calculée à partir du RECTANGLE D'EMPRISE du bâtiment (faces extérieures des murs) :
 *   - toit-terrasse : dalle sur les murs, acrotère, pente de 2 % vers les descentes d'eaux pluviales ;
 *   - 1 pan : le toit descend vers le côté opposé à la rue ;
 *   - 2 pans : faîtage au milieu, dans le sens du grand côté (ou dans le sens choisi) ;
 *   - 4 pans : faîtage plus court et 4 arêtiers (pente identique sur les 4 côtés).
 *
 * Une seule formule donne la hauteur du dessus du toit en tout point (x, y) :
 *   z = arase des murs + pente × d,  d = distance (vers l'intérieur) au bord d'égout le plus proche.
 * Elle sert aux façades (pignons), aux coupes et à la 3D.
 *
 * V2 : le calcul est fait par lib/toitures (emprise réelle de chaque niveau, plans en L, T, U, zones
 * de toiture différentes) ; ce fichier rassemble les parties en une seule description pour le dossier.
 */

import type { Point } from "../modele/schema";
import type { Analyse } from "./analyse";
import { calculerPartie, calculerToitures, type FormeToit, type PartieToit } from "../toitures";
import { couverture as couvertureCat } from "../catalogue/v2";

export type Point3 = { x: number; y: number; z: number };
export type Pan = { nom: string; pts: Point3[]; descente: Point | null; surfaceProjetee: number };
export type AreteToit = { a: Point3; b: Point3; genre: "faitage" | "aretier" | "egout" | "rive" | "acrotere" | "noue" };

export type GeoToiture = {
  type: FormeToit;
  materiau: "tole" | "dalle" | "tuile" | "autre"; // famille de couverture
  couverture: string; // id du catalogue (tole-bac, tuile-terre-cuite...)
  pente: number; // fraction (0,20 = 20 %)
  debord: number;
  murs: { x0: number; y0: number; x1: number; y1: number }; // faces extérieures des murs
  bord: { x0: number; y0: number; x1: number; y1: number }; // contour extérieur du toit (débords compris)
  zArase: number; // haut des murs
  zEgout: number; // bord bas du toit (au nu du débord)
  zHaut: number; // point le plus haut (faîtage ou haut de l'acrotère)
  epaisseur: number; // épaisseur dessinée du toit (charpente + couverture, ou dalle)
  acrotere: number; // hauteur de l'acrotère au-dessus de la dalle (terrasse)
  pans: Pan[];
  aretes: AreteToit[];
  gouttieres: { a: Point; b: Point }[];
  descentes: { p: Point; diametre: number }[];
  surfaceProjetee: number;
  surfaceRampant: number;
  /** côtés d'égout (bas de pente) : sud, nord, ouest, est */
  egouts: ("sud" | "nord" | "ouest" | "est")[];
  /** hauteur du dessus du toit au point (x, y) — hors débords : null */
  hauteur: (x: number, y: number) => number;
  parties: PartieToit[];
};

const DIRS = { sud: { x: 0, y: -1 }, nord: { x: 0, y: 1 }, ouest: { x: -1, y: 0 }, est: { x: 1, y: 0 } } as const;
const famille = (c: string): GeoToiture["materiau"] => (c === "dalle" || c === "vegetalisee" ? "dalle" : c.startsWith("tuile") ? "tuile" : c.startsWith("tole") || c === "bac-alu" ? "tole" : "autre");

/** Rassemble les parties de toiture calculées par lib/toitures (une seule description pour le dossier) */
export function assemblerToiture(parties: PartieToit[]): GeoToiture {
  // la partie la plus haute parmi les grandes (un petit édicule d'escalier ne compte pas) donne les réglages principaux
  const smax = Math.max(...parties.map((p) => p.surfaceProjetee));
  const principale = [...parties].filter((p) => p.surfaceProjetee >= 0.3 * smax).sort((a, b) => b.zArase - a.zArase || b.surfaceProjetee - a.surfaceProjetee)[0];
  const pts = parties.flatMap((p) => p.murs.contour);
  const bpts = parties.flatMap((p) => p.bord);
  const bb = (l: Point[]) => ({ x0: Math.min(...l.map((q) => q.x)), y0: Math.min(...l.map((q) => q.y)), x1: Math.max(...l.map((q) => q.x)), y1: Math.max(...l.map((q) => q.y)) });
  const pans: Pan[] = parties.flatMap((p) => p.versants.map((v) => ({ nom: parties.length > 1 ? `${v.nom} (${p.nom.replace(/^Toiture au-dessus du /, "")})` : v.nom, pts: v.pts, descente: v.descente, surfaceProjetee: v.surfaceProjetee })));
  const aretes = parties.flatMap((p) => p.aretes);
  // côtés d'égout : directions des pentes de la partie principale
  const egouts = new Set<GeoToiture["egouts"][number]>();
  for (const a of principale.aretes.filter((x) => x.genre === "egout" || (principale.forme === "terrasse" && x.genre === "acrotere"))) {
    const dx = a.b.x - a.a.x, dy = a.b.y - a.a.y;
    const m = { x: (a.a.x + a.b.x) / 2, y: (a.a.y + a.b.y) / 2 };
    const c = { x: (bb(principale.bord).x0 + bb(principale.bord).x1) / 2, y: (bb(principale.bord).y0 + bb(principale.bord).y1) / 2 };
    if (Math.abs(dy) < 1e-6) egouts.add(m.y < c.y ? "sud" : "nord");
    else if (Math.abs(dx) < 1e-6) egouts.add(m.x < c.x ? "ouest" : "est");
  }
  if (principale.forme === "terrasse") {
    egouts.clear();
    const f = principale.fleches[0]?.dir;
    if (f) egouts.add(Math.abs(f.y) > Math.abs(f.x) ? (f.y < 0 ? "sud" : "nord") : f.x < 0 ? "ouest" : "est");
  }
  void DIRS;
  return {
    type: principale.forme,
    materiau: famille(principale.couverture),
    couverture: principale.couverture,
    pente: principale.pente,
    debord: principale.forme === "terrasse" ? 0 : principale.reglages.debord,
    murs: bb(pts),
    bord: bb(bpts),
    zArase: principale.zArase,
    zEgout: Math.min(...parties.map((p) => p.zEgout)),
    zHaut: Math.max(...parties.map((p) => p.zHaut)),
    epaisseur: principale.epaisseur,
    acrotere: principale.acrotere,
    pans,
    aretes,
    gouttieres: parties.flatMap((p) => p.gouttieres),
    descentes: parties.flatMap((p) => p.descentes),
    surfaceProjetee: parties.reduce((s, p) => s + p.surfaceProjetee, 0),
    surfaceRampant: parties.reduce((s, p) => s + p.surfaceRampant, 0),
    egouts: [...egouts],
    hauteur: (x: number, y: number) => {
      let z: number | null = null;
      for (const p of parties) {
        const h = p.hauteur(x, y);
        if (h !== null) z = Math.max(z ?? -Infinity, h);
      }
      return z ?? principale.zArase;
    },
    parties,
  };
}

export function calculerToiture(a: Analyse): GeoToiture {
  let parties = calculerToitures(a.projet, a.terrain.voie);
  if (!parties.length) {
    const { min, max } = a.boite;
    parties = [
      calculerPartie({ contour: [{ x: min.x, y: min.y }, { x: max.x, y: min.y }, { x: max.x, y: max.y }, { x: min.x, y: max.y }], trous: [] }, a.toiture, a.alti.hautMurs, { id: "g", niveauId: a.niveau0.id, nom: "Toiture", voie: a.terrain.voie }),
    ];
  }
  return assemblerToiture(parties);
}

/** Libellé de la toiture (« 2 pans, tôle bac acier, pente 20 % ») */
export function libelleToiture(g: GeoToiture): string {
  if (g.type === "terrasse") return `Toiture-terrasse en dalle béton armé, étanchée, pente ${Math.round(g.pente * 100)} %, acrotère ${String(g.acrotere.toFixed(2)).replace(".", ",")} m`;
  const n = { "1-pan": "monopente", "2-pans": "2 versants", "4-pans": "4 versants", "demi-croupe": "à demi-croupes", pyramidale: "pyramidale", mansarde: "à la Mansart", papillon: "papillon", sheds: "en sheds", terrasse: "terrasse" }[g.type];
  const charpente = g.parties[0]?.reglages.charpente === "metal" ? "charpente métallique" : "charpente bois";
  const m = g.materiau === "dalle" ? "dalle béton armé" : `${couvertureCat(g.couverture).nom.toLowerCase()} sur ${charpente}`;
  const autres = g.parties.length > 1 ? ` (${g.parties.length} parties)` : "";
  return `Toiture ${n}, ${m}, pente ${Math.round(g.pente * 100)} %, débord ${g.debord.toFixed(2).replace(".", ",")} m${autres}`;
}
