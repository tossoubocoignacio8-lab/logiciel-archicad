/**
 * parcelle/exterieurs.ts — AMÉNAGEMENTS EXTÉRIEURS (V1.8)
 * =======================================================
 * Clôture sur les limites (hauteur et matériau au choix), portail véhicule et portillon piéton côté voie,
 * allée, aire de stationnement, cour, terrasse, jardin, fosse septique et puisard.
 * Les objets sont rangés dans le repère du géomètre (ils suivent la parcelle quand on la tourne) ;
 * ces fonctions les donnent dans le repère du plan, pour la 2D, la 3D, le métré et le dossier.
 */

import exterieursJSON from "../../catalogue/exterieurs.json";
import type { Amenagement, Point, Projet } from "../modele/schema";
import { TerrainSchema } from "../modele/schema";
import { parcellePlan, rectangleOriente, cercle, bande, type LimitePlan, type ParcellePlan } from "./geometrie";

export type TypeCloture = { id: string; nom: string; epaisseur: number; couleur: string; prix: string; unite: string };
export type ObjetExterieur = { id: string; type: Amenagement["type"]; nom: string; largeur: number; profondeur: number; hauteur?: number; couleur: string; prix: string };
export const CLOTURES: TypeCloture[] = exterieursJSON.clotures;
export const OBJETS_EXTERIEURS: ObjetExterieur[] = exterieursJSON.objets as ObjetExterieur[];
export const objetExterieur = (id?: string) => OBJETS_EXTERIEURS.find((o) => o.id === id);
export const objetParDefaut = (type: Amenagement["type"]) => OBJETS_EXTERIEURS.find((o) => o.type === type)!;
export const typeCloture = (id: string) => CLOTURES.find((c) => c.id === id) ?? CLOTURES[0];

export const NOMS_AMENAGEMENTS: Record<Amenagement["type"], string> = {
  portail: "Portail véhicule",
  portillon: "Portillon piéton",
  allee: "Allée",
  stationnement: "Stationnement",
  cour: "Cour",
  terrasse: "Terrasse extérieure",
  fosse: "Fosse septique",
  puisard: "Puisard",
  jardin: "Jardin",
};

/** Un aménagement dans le repère du plan */
export type AmenagementPlan = Amenagement & { p: Point; poly: Point[]; angle: number; nom: string; couleur: string; trace?: Point[] };

export function amenagementPlan(pp: ParcellePlan, a: Amenagement): AmenagementPlan {
  const p = pp.versPlan(a);
  const angle = pp.anglePlan(a.rotation);
  const o = objetExterieur(a.catalogueId) ?? objetParDefaut(a.type);
  let poly: Point[];
  let trace: Point[] | undefined;
  if (a.type === "puisard") poly = cercle(p, a.largeur / 2, 16);
  else if (a.type === "allee" && a.points && a.points.length >= 2) {
    trace = a.points.map((q) => pp.versPlan(q));
    poly = trace.length === 2 ? bande(trace[0], trace[1], a.largeur / 2, 1) : rectangleOriente(p, a.largeur, a.profondeur, angle);
  } else poly = rectangleOriente(p, a.largeur, a.profondeur, angle);
  return { ...a, p, poly, angle, nom: o?.nom ?? NOMS_AMENAGEMENTS[a.type], couleur: o?.couleur ?? "#cccccc", trace };
}

export function amenagementsPlan(projet: Pick<Projet, "terrain" | "regles">): AmenagementPlan[] {
  const pp = parcellePlan(projet);
  return (projet.terrain?.amenagements ?? []).map((a) => amenagementPlan(pp, a));
}

/** Tracé d'un segment de l'allée : polygone (bande) pour chaque tronçon */
export function troncons(a: AmenagementPlan): Point[][] {
  if (!a.trace || a.trace.length < 2) return [a.poly];
  const res: Point[][] = [];
  for (let i = 0; i + 1 < a.trace.length; i++) res.push(bande(a.trace[i], a.trace[i + 1], a.largeur / 2, 1));
  return res;
}

/** Ouvertures de la clôture (portail, portillon) le long des limites : abscisses sur chaque côté */
export type MorceauCloture = { a: Point; b: Point; limite: LimitePlan };
export function clotureSegments(projet: Pick<Projet, "terrain" | "regles">): { morceaux: MorceauCloture[]; ouvertures: { a: Point; b: Point; type: "portail" | "portillon"; limite: LimitePlan }[]; longueur: number } {
  const t = TerrainSchema.parse(projet.terrain ?? {});
  const pp = parcellePlan(projet);
  if (!t.cloture) return { morceaux: [], ouvertures: [], longueur: 0 };
  const objets = amenagementsPlan(projet).filter((a) => a.type === "portail" || a.type === "portillon");
  const morceaux: MorceauCloture[] = [];
  const ouvertures: { a: Point; b: Point; type: "portail" | "portillon"; limite: LimitePlan }[] = [];
  for (const l of pp.limites) {
    const u = { x: (l.b.x - l.a.x) / l.longueur, y: (l.b.y - l.a.y) / l.longueur };
    const trous: [number, number, "portail" | "portillon"][] = [];
    for (const o of objets) {
      // objet posé sur ce côté : centre à moins de 0,8 m de la limite
      const s = (o.p.x - l.a.x) * u.x + (o.p.y - l.a.y) * u.y;
      const d = Math.abs((o.p.x - l.a.x) * l.normale.x + (o.p.y - l.a.y) * l.normale.y);
      if (d > 0.8 || s < -0.5 || s > l.longueur + 0.5) continue;
      trous.push([Math.max(0, s - o.largeur / 2), Math.min(l.longueur, s + o.largeur / 2), o.type as "portail" | "portillon"]);
    }
    trous.sort((x, y) => x[0] - y[0]);
    let s0 = 0;
    const at = (s: number) => ({ x: l.a.x + u.x * s, y: l.a.y + u.y * s });
    for (const [d, f, type] of trous) {
      if (d - s0 > 0.05) morceaux.push({ a: at(s0), b: at(d), limite: l });
      ouvertures.push({ a: at(d), b: at(f), type, limite: l });
      s0 = Math.max(s0, f);
    }
    if (l.longueur - s0 > 0.05) morceaux.push({ a: at(s0), b: at(l.longueur), limite: l });
  }
  const longueur = morceaux.reduce((s, m) => s + Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y), 0);
  return { morceaux, ouvertures, longueur: Math.round(longueur * 100) / 100 };
}

/** Quantités pour le métré : clôture (ml), portails (u), surfaces (m²) */
export function quantitesExterieurs(projet: Pick<Projet, "terrain" | "regles">): { code: string; quantite: number; detail: string; designation?: string; unite?: string }[] {
  const t = TerrainSchema.parse(projet.terrain ?? {});
  const res: { code: string; quantite: number; detail: string; designation?: string; unite?: string }[] = [];
  const c = clotureSegments(projet);
  if (c.longueur > 0) {
    const tc = typeCloture(t.clotureMateriau);
    res.push({ code: tc.prix, quantite: c.longueur, detail: `${tc.nom}, hauteur ${t.clotureHauteur.toFixed(2).replace(".", ",")} m, sur les limites (ouvertures déduites)` });
  }
  const aire = (pts: Point[]) => Math.abs(pts.reduce((s, a, i) => s + a.x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * a.y, 0) / 2);
  const groupes = new Map<string, { q: number; n: number; nom: string; unite: string }>();
  for (const a of amenagementsPlan(projet)) {
    if (a.type === "fosse" || a.type === "puisard") continue; // comptés avec l'assainissement
    const o = objetExterieur(a.catalogueId) ?? objetParDefaut(a.type);
    const u = a.type === "portail" || a.type === "portillon" ? "u" : "m²";
    const q = u === "u" ? 1 : a.type === "allee" ? troncons(a).reduce((s, p) => s + aire(p), 0) : aire(a.poly);
    const g = groupes.get(o.prix + a.type) ?? { q: 0, n: 0, nom: o.nom, unite: u };
    g.q += q;
    g.n++;
    groupes.set(o.prix + a.type, g);
  }
  for (const [cle, g] of groupes) {
    const code = cle.replace(/(portail|portillon|allee|stationnement|cour|terrasse|jardin)$/, "");
    res.push({ code, quantite: g.q, detail: g.unite === "u" ? g.nom : `${g.n} zone(s)`, designation: g.unite === "u" ? undefined : undefined });
  }
  return res;
}
