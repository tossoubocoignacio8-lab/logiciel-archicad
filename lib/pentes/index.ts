/**
 * Pentes : rampes (PMR, garage), terrain en pente (altitudes aux angles de la parcelle), plateforme,
 * talus ou murs de soutènement, volumes de terrassement, pentes d'écoulement des sols extérieurs.
 *
 * Simplifications assumées :
 * - le terrain naturel est une surface bilinéaire entre les 4 altitudes des angles de la parcelle ;
 * - le bâtiment est posé sur une plateforme horizontale (sol fini du RDC moins le seuil extérieur),
 *   qui déborde de 1 m autour de l'emprise ; au-delà, un talus (pente des règles) rejoint le terrain,
 *   ou un mur de soutènement si on le choisit ;
 * - les volumes sont estimés sur une grille de 0,5 m (déblai et remblai, sans foisonnement).
 */
import type { Dalle, Point, Projet, Rampe, Terrain } from "../modele/schema";
import { TerrainSchema } from "../modele/schema";
import { regles } from "../regles";
import { niveauRDC } from "../niveaux";
import { empreinteNiveau } from "../niveaux";
import { dilater, pointDansPoly, type Poly } from "../geo/polygones";
import { centrePolygone } from "../modele/geometrie";
import { altitudeParcelle, coteVoiePlan, parcellePlan, penteParcelle, voiePrincipale } from "../parcelle/geometrie";

/** V1.8 : la parcelle a-t-elle des altitudes aux bornes (terrain en pente) ? */
export const reliefParcelle = (projet: Projet) => (projet.terrain?.bornes ?? []).filter((b) => typeof b.z === "number").length >= 3;

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export type Boite = { min: Point; max: Point };

/** Boîte englobante du rez-de-chaussée (ou de tout le projet) */
export function boiteBatiment(projet: Projet): Boite | null {
  const rdc = niveauRDC(projet);
  const pts = [
    ...projet.murs.filter((m) => m.niveauId === rdc.id).flatMap((m) => [m.debut, m.fin]),
    ...projet.pieces.filter((p) => p.niveauId === rdc.id).flatMap((p) => p.contour),
  ];
  const tous = pts.length ? pts : [...projet.murs.flatMap((m) => [m.debut, m.fin]), ...projet.pieces.flatMap((p) => p.contour)];
  if (!tous.length) return null;
  return {
    min: { x: Math.min(...tous.map((p) => p.x)), y: Math.min(...tous.map((p) => p.y)) },
    max: { x: Math.max(...tous.map((p) => p.x)), y: Math.max(...tous.map((p) => p.y)) },
  };
}

/** Terrain complété : valeurs saisies, sinon une parcelle qui entoure le bâtiment (recul côté rue) */
export function terrainComplet(projet: Projet, boite: Boite | null = boiteBatiment(projet)): Terrain & { origine: Point } {
  // V1.8 : parcelle réelle (bornes) — boîte englobante dans le plan, côté de la voie principale
  if (projet.terrain?.bornes && projet.terrain.bornes.length >= 3) {
    const pp = parcellePlan(projet);
    const base = TerrainSchema.parse(projet.terrain);
    const b1 = pp.bornes[0];
    return {
      ...base,
      origine: { x: r2(pp.boite.min.x), y: r2(pp.boite.min.y) },
      largeur: Math.max(3, r2(pp.boite.max.x - pp.boite.min.x)),
      profondeur: Math.max(3, r2(pp.boite.max.y - pp.boite.min.y)),
      voie: coteVoiePlan(pp),
      nomVoie: base.nomVoie || voiePrincipale(pp)?.nomVoie || "",
      reference: base.reference ?? { nom: b1.nom, x: b1.p.x, y: b1.p.y },
    };
  }
  const b = boite ?? { min: { x: 0, y: 0 }, max: { x: 10, y: 8 } };
  const w = b.max.x - b.min.x, h = b.max.y - b.min.y;
  const base = TerrainSchema.parse(projet.terrain ?? {});
  if (!projet.terrain) {
    base.largeur = Math.max(15, Math.ceil(w + 8));
    base.profondeur = Math.max(20, Math.ceil(h + 12));
  }
  let origine = base.origine;
  if (!origine) {
    const L = base.largeur, P = base.profondeur;
    const libreX = L - w, libreY = P - h;
    const recul = (libre: number) => Math.max(Math.min(5, libre * 0.6), libre / 2 > 0 ? Math.min(libre / 2, 1.5) : 0);
    let ox = b.min.x - libreX / 2, oy = b.min.y - libreY / 2;
    if (base.voie === "sud") oy = b.min.y - recul(libreY);
    if (base.voie === "nord") oy = b.max.y + recul(libreY) - P;
    if (base.voie === "ouest") ox = b.min.x - recul(libreX);
    if (base.voie === "est") ox = b.max.x + recul(libreX) - L;
    origine = { x: r2(ox), y: r2(oy) };
  }
  return { ...base, origine };
}

/** Altitude du terrain naturel en un point (bilinéaire entre les angles de la parcelle) */
export function altitudeTerrain(projet: Projet, t: Terrain & { origine: Point }, p: Point): number {
  const R = regles(projet);
  const base = t.altitudeTN ?? R.niveaux.altitudeTerrainNaturel;
  // V1.8 : altitudes saisies aux bornes de la parcelle
  if (projet.terrain?.bornes && projet.terrain.bornes.length >= 3) {
    const z = altitudeParcelle(parcellePlan(projet), p);
    if (z !== null) return z;
  }
  const a = t.altitudes;
  if (!a) return base;
  const u = Math.max(0, Math.min(1, (p.x - t.origine.x) / t.largeur));
  const v = Math.max(0, Math.min(1, (p.y - t.origine.y) / t.profondeur));
  return a.so * (1 - u) * (1 - v) + a.se * u * (1 - v) + a.ne * u * v + a.no * (1 - u) * v;
}

/** Pente maximale du terrain naturel (%) */
export function penteTerrain(t: Terrain): number {
  const a = t.altitudes;
  if (!a) return 0;
  const px = Math.max(Math.abs(a.se - a.so), Math.abs(a.ne - a.no)) / t.largeur;
  const py = Math.max(Math.abs(a.no - a.so), Math.abs(a.ne - a.se)) / t.profondeur;
  return r2(Math.hypot(px, py) * 100);
}

/** Altitudes des angles pour un terrain de pente donnée (%) qui descend vers un côté */
export function altitudesPourPente(t: Pick<Terrain, "largeur" | "profondeur">, pente: number, versBas: "nord" | "sud" | "est" | "ouest", zHaut = 0): NonNullable<Terrain["altitudes"]> {
  const k = pente / 100;
  const dy = k * t.profondeur, dx = k * t.largeur;
  if (versBas === "sud") return { so: r2(zHaut - dy), se: r2(zHaut - dy), ne: zHaut, no: zHaut };
  if (versBas === "nord") return { so: zHaut, se: zHaut, ne: r2(zHaut - dy), no: r2(zHaut - dy) };
  if (versBas === "ouest") return { so: r2(zHaut - dx), se: zHaut, ne: zHaut, no: r2(zHaut - dx) };
  return { so: zHaut, se: r2(zHaut - dx), ne: r2(zHaut - dx), no: zHaut };
}

export type Terrassement = {
  zPlateforme: number;
  plateforme: Poly[]; // emprise de la plateforme horizontale
  deblai: number; // m³
  remblai: number; // m³
  surfaceTalus: number; // m² (projetée)
  soutenements: { a: Point; b: Point; hauteur: number }[];
  penteTerrain: number; // %
  altitude: (p: Point) => number; // terrain fini (plateforme, talus, terrain naturel)
  terrainNaturel: (p: Point) => number;
};

/** Distance d'un point au bord d'un polygone (0 dedans) */
function distanceAuPoly(p: Point, polys: Poly[]): number {
  let d = Infinity;
  for (const q of polys) {
    if (pointDansPoly(p, q)) return 0;
    const c = q.contour;
    for (let i = 0; i < c.length; i++) {
      const a = c[i], b = c[(i + 1) % c.length];
      const dx = b.x - a.x, dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
      d = Math.min(d, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
    }
  }
  return d;
}

const cacheTerr = new WeakMap<Projet, Terrassement>();
/** Plateforme, talus, soutènements et volumes de terrassement (mémorisé par projet) */
export function terrassement(projet: Projet): Terrassement {
  const c = cacheTerr.get(projet);
  if (c) return c;
  const R = regles(projet).pentes;
  const t = terrainComplet(projet);
  const tn = (p: Point) => altitudeTerrain(projet, t, p);
  const zP = r3(-R.seuilExterieur);
  const emprise = empreinteNiveau(projet, niveauRDC(projet).id);
  const plateforme: Poly[] = emprise.map((p) => ({ contour: dilater(p.contour, 1), trous: [] }));
  const k = R.talusPente / 100;
  const soutien = !!t.soutenement;
  const altitude = (p: Point) => {
    const z0 = tn(p);
    const d = distanceAuPoly(p, plateforme);
    if (d === 0) return zP;
    if (soutien) return z0;
    // talus : part de la plateforme avec la pente des règles jusqu'au terrain naturel
    if (z0 > zP) return Math.min(z0, zP + d * k);
    return Math.max(z0, zP - d * k);
  };
  let deblai = 0, remblai = 0, talus = 0;
  const contourParcelle = projet.terrain?.bornes?.length ? parcellePlan(projet).contour : null;
  if (plateforme.length) {
    const pas = 0.5;
    const o = t.origine;
    for (let x = o.x + pas / 2; x < o.x + t.largeur; x += pas)
      for (let y = o.y + pas / 2; y < o.y + t.profondeur; y += pas) {
        const p = { x, y };
        if (contourParcelle && !pointDansPoly(p, { contour: contourParcelle, trous: [] })) continue;
        const dz = altitude(p) - tn(p);
        if (dz < 0) deblai -= dz * pas * pas;
        else remblai += dz * pas * pas;
        if (Math.abs(dz) > 1e-3 && distanceAuPoly(p, plateforme) > 0) talus += pas * pas;
      }
  }
  // murs de soutènement : le long du bord de la plateforme, là où la dénivelée dépasse le minimum
  const soutenements: Terrassement["soutenements"] = [];
  if (soutien)
    for (const p of plateforme) {
      const cc = p.contour;
      for (let i = 0; i < cc.length; i++) {
        const a = cc[i], b = cc[(i + 1) % cc.length];
        const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const h = Math.max(Math.abs(tn(a) - zP), Math.abs(tn(b) - zP), Math.abs(tn(m) - zP));
        if (h >= R.hauteurSoutenementMin) soutenements.push({ a, b, hauteur: r2(h) });
      }
    }
  const res: Terrassement = {
    zPlateforme: zP,
    plateforme,
    deblai: r2(deblai),
    remblai: r2(remblai),
    surfaceTalus: r2(talus),
    soutenements,
    penteTerrain: projet.terrain?.bornes?.length ? penteParcelle(parcellePlan(projet)) : penteTerrain(t),
    altitude,
    terrainNaturel: tn,
  };
  cacheTerr.set(projet, res);
  return res;
}

export type CalculRampe = {
  longueur: number; // longueur horizontale totale (m)
  denivele: number; // m
  pente: number; // % des volées (paliers déduits)
  penteMax: number; // % autorisé
  paliers: { a: Point; b: Point }[]; // paliers de repos (axe)
  volees: { a: Point; b: Point; za: number; zb: number }[];
  avertissements: string[];
};

/** Calcul d'une rampe : pente, paliers de repos (PMR), avertissements */
export function calculerRampe(projet: Projet, r: Rampe): CalculRampe {
  const R = regles(projet).pentes;
  const L = Math.hypot(r.fin.x - r.debut.x, r.fin.y - r.debut.y);
  const dz = Math.abs(r.zFin - r.zDebut);
  const av: string[] = [];
  const u = L > 1e-9 ? { x: (r.fin.x - r.debut.x) / L, y: (r.fin.y - r.debut.y) / L } : { x: 1, y: 0 };
  const at = (d: number) => ({ x: r3(r.debut.x + u.x * d), y: r3(r.debut.y + u.y * d) });
  // PMR : un palier de repos toutes les 10 m de volée
  const lp = R.rampePMRLongueurPalier;
  let nPaliers = 0;
  if (r.type === "pmr") {
    const maxVolee = R.rampePMRLongueurMaxSansPalier;
    while (nPaliers < 20 && (L - nPaliers * lp) / (nPaliers + 1) > maxVolee + 1e-6) nPaliers++;
  }
  const lv = Math.max(0.1, L - nPaliers * lp);
  const pente = (dz / lv) * 100;
  const volee = lv / (nPaliers + 1);
  const volees: CalculRampe["volees"] = [];
  const paliers: CalculRampe["paliers"] = [];
  const sens = r.zFin >= r.zDebut ? 1 : -1;
  let d = 0, z = r.zDebut;
  for (let i = 0; i <= nPaliers; i++) {
    const z2 = z + (sens * dz) / (nPaliers + 1);
    volees.push({ a: at(d), b: at(d + volee), za: r3(z), zb: r3(z2) });
    d += volee;
    z = z2;
    if (i < nPaliers) {
      paliers.push({ a: at(d), b: at(d + lp) });
      d += lp;
    }
  }
  let penteMax = R.rampeGarageMax;
  if (r.type === "pmr") {
    penteMax = L <= R.rampePMRLongueurCourte ? R.rampePMRMaxCourte : R.rampePMRMax;
    if (r.largeur < R.rampePMRLargeurMin - 1e-6) av.push(`Largeur ${r.largeur.toFixed(2).replace(".", ",")} m inférieure à ${R.rampePMRLargeurMin.toFixed(2).replace(".", ",")} m pour une rampe PMR.`);
  }
  if (pente > penteMax + 1e-6) av.push(`Pente de ${pente.toFixed(1).replace(".", ",")} % supérieure au maximum de ${penteMax} % (${r.type === "pmr" ? "rampe PMR" : r.type === "garage" ? "rampe de garage" : "rampe"}) : allongez la rampe.`);
  if (r.type === "pmr" && dz > 0.4 && !r.gardeCorps) av.push("Rampe PMR de plus de 40 cm de dénivelée : prévoyez une main courante ou un garde-corps.");
  return { longueur: r3(L), denivele: r3(dz), pente: r2(pente), penteMax, paliers, volees, avertissements: av };
}

/** Longueur nécessaire pour une rampe PMR qui rattrape une dénivelée (paliers compris) */
export function longueurRampePMR(projet: Projet, denivele: number): number {
  const R = regles(projet).pentes;
  const lv = Math.abs(denivele) / (R.rampePMRMax / 100);
  const n = Math.max(0, Math.ceil(lv / R.rampePMRLongueurMaxSansPalier) - 1);
  return r2(lv + n * R.rampePMRLongueurPalier);
}

/** Flèches de pente des sols extérieurs (balcons, terrasses) : vers le bord le plus éloigné des murs */
export function flechesDalles(projet: Projet, niveauId: string): { p: Point; dir: Point; pente: number; dalle: Dalle }[] {
  const R = regles(projet).pentes;
  const res: { p: Point; dir: Point; pente: number; dalle: Dalle }[] = [];
  const murs = projet.murs.filter((m) => m.niveauId === niveauId);
  for (const d of projet.dalles) {
    if (d.niveauId !== niveauId || !d.usage || d.usage === "plancher" || d.usage === "dallage") continue;
    const c = centrePolygone(d.contour);
    // direction : du mur le plus proche vers l'extérieur
    let best: Point | null = null, dmin = Infinity;
    for (const m of murs) {
      const dx = m.fin.x - m.debut.x, dy = m.fin.y - m.debut.y;
      const l2 = dx * dx + dy * dy;
      if (l2 < 1e-9) continue;
      const t = Math.max(0, Math.min(1, ((c.x - m.debut.x) * dx + (c.y - m.debut.y) * dy) / l2));
      const q = { x: m.debut.x + t * dx, y: m.debut.y + t * dy };
      const dd = Math.hypot(c.x - q.x, c.y - q.y);
      if (dd < dmin && dd > 1e-6) (dmin = dd), (best = { x: (c.x - q.x) / dd, y: (c.y - q.y) / dd });
    }
    res.push({ p: c, dir: best ?? { x: 0, y: -1 }, pente: d.pente ?? R.ecoulementTerrasse, dalle: d });
  }
  return res;
}

/** Point d'entrée et dénivelée à rattraper entre le terrain naturel et le sol fini du RDC */
export function deniveleeEntree(projet: Projet, p: Point): number {
  const t = terrainComplet(projet);
  return r3(0 - altitudeTerrain(projet, t, p));
}
