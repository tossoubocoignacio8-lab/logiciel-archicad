/**
 * parcelle/implanter.ts — CONCEPTION ET IMPLANTATION SUR LA PARCELLE (V1.8, sans IA)
 * ===================================================================================
 *
 *  1. la parcelle est tournée pour que la voie principale soit en bas du plan ;
 *  2. la zone constructible (parcelle moins les reculs, moins les arbres gardés, constructions, servitude)
 *     donne le plus grand rectangle disponible : le générateur dessine la maison dedans ;
 *  3. entrée face à la voie, pièces de jour du côté de l'orientation préférée (selon le nord) ;
 *  4. la maison est placée selon la variante d'implantation (près de la voie, au centre, en fond de parcelle,
 *     en limite si c'est autorisé) ;
 *  5. aménagements : portail et portillon côté voie, allée jusqu'à l'entrée, stationnement, jardin du côté
 *     le plus dégagé, terrasse devant le séjour, fosse septique et puisard aux bonnes distances,
 *     accessibles depuis la voie pour la vidange.
 *
 * Si la parcelle est trop petite, `ParcelleTropPetite` explique pourquoi et propose des solutions
 * vérifiées (réduire la surface, ajouter un niveau, construire en limite si c'est autorisé).
 */

import { bilanSoleil } from "../climat";
import { adapterAuClimat } from "../climat/adapter";
import { placerAnnexes } from "../climat/placer";
import type { Amenagement, Point, Projet, Terrain } from "../modele/schema";
import { TerrainSchema } from "../modele/schema";
import { genererPlan, ProgrammeImpossible, type ResultatPlan } from "../generateur/generer";
import type { Orientation, ProgrammeNormalise } from "../generateur/programme";
import { verifierPlan } from "../verification/verifier";
import { regles } from "../regles";
import { aireAnneau, difference, dilater, type Poly } from "../geo/polygones";
import { aireEmprise, boitePolys, centrePiecesEau, empriseBatiment, porteEntree, translaterProjet } from "./batiment";
import {
  coteVoiePlan,
  contenuDans,
  distanceAuSegment,
  distancePointPoly,
  distancePolys,
  existantsPlan,
  limitesCompletes,
  parcellePlan,
  plusGrandRectangle,
  rectangleOriente,
  cercle,
  rotationAuto,
  voiePrincipale,
  zoneLibre,
  zoneConstructible,
  type ParcellePlan,
} from "./geometrie";
import { bilanImplantation } from "./controles";

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const f = (v: number, d = 2) => v.toFixed(d).replace(".", ",");
const deg = 180 / Math.PI;

export const VARIANTES_IMPLANTATION = ["devant", "centre", "fond", "limite"] as const;
export type VarianteImplantation = (typeof VARIANTES_IMPLANTATION)[number];
export const NOMS_VARIANTES: Record<VarianteImplantation, string> = {
  devant: "Près de la voie (jardin à l'arrière)",
  centre: "Au centre de la parcelle",
  fond: "En fond de parcelle (cour devant)",
  limite: "En limite séparative",
};

export type Solution = { type: "surface" | "niveau" | "limite"; libelle: string; programme?: ProgrammeNormalise; terrain?: Terrain };
export class ParcelleTropPetite extends Error {
  constructor(
    message: string,
    public solutions: Solution[] = [],
    public programme?: ProgrammeNormalise,
  ) {
    super(message);
  }
}

// ============================================================================
// Positions possibles du bâtiment dans la zone libre
// ============================================================================

type Position = { dx: number; dy: number };

/** Translations (trame de `pas` m) qui gardent toute l'emprise dans la zone */
export function positionsPossibles(polys: Point[][], zone: Poly, pas = 0.25): Position[] {
  const bb = boitePolys(polys);
  if (!bb) return [];
  const zx = zone.contour.map((p) => p.x), zy = zone.contour.map((p) => p.y);
  const x0 = Math.min(...zx) - bb.min.x, x1 = Math.max(...zx) - bb.max.x;
  const y0 = Math.min(...zy) - bb.min.y, y1 = Math.max(...zy) - bb.max.y;
  const res: Position[] = [];
  if (x1 < x0 - 1e-9 || y1 < y0 - 1e-9) return res;
  const nx = Math.floor((x1 - x0) / pas + 1e-9), ny = Math.floor((y1 - y0) / pas + 1e-9);
  for (let i = 0; i <= nx; i++)
    for (let j = 0; j <= ny; j++) {
      const dx = r3(x0 + i * pas), dy = r3(y0 + j * pas);
      const ok = polys.every((p) => {
        const q = p.map((s) => ({ x: s.x + dx, y: s.y + dy }));
        // dans le contour de la zone, et sans recouvrir un obstacle resté en trou (puits, arbre au milieu…)
        return contenuDans(q, zone.contour, 0.005) && zone.trous.every((h) => distancePolys(q, h) > 0);
      });
      if (ok) res.push({ dx, dy });
    }
  return res;
}

/** Meilleure position pour une variante d'implantation (null si impossible) */
export function choisirPosition(pp: ParcellePlan, polys: Point[][], zone: Poly, variante: VarianteImplantation, positions: Position[]): Position | null {
  if (!positions.length) return null;
  const bb = boitePolys(polys)!;
  const c0 = { x: (bb.min.x + bb.max.x) / 2, y: (bb.min.y + bb.max.y) / 2 };
  const v = voiePrincipale(pp);
  const n = v ? v.normale : { x: 0, y: -1 };
  const t = { x: -n.y, y: n.x };
  const zc = zone.contour.reduce((s, p) => ({ x: s.x + p.x / zone.contour.length, y: s.y + p.y / zone.contour.length }), { x: 0, y: 0 });
  const vers = (p: Position) => ({ x: c0.x + p.dx, y: c0.y + p.dy });
  const avant = (p: Position) => { const c = vers(p); return c.x * n.x + c.y * n.y; }; // plus grand = plus près de la voie
  const lateral = (p: Position) => { const c = vers(p); return Math.abs((c.x - zc.x) * t.x + (c.y - zc.y) * t.y); };
  let note: (p: Position) => number;
  if (variante === "devant") note = (p) => -avant(p) * 100 + lateral(p);
  else if (variante === "fond") note = (p) => avant(p) * 100 + lateral(p);
  else if (variante === "centre") note = (p) => { const c = vers(p); return Math.hypot(c.x - zc.x, c.y - zc.y); };
  else {
    const limites = pp.limites.filter((l) => l.type === "mitoyen" && l.recul < 1e-6);
    if (!limites.length) return null;
    const dLim = (p: Position) => Math.min(...limites.map((l) => Math.min(...polys.map((q) => distanceAuSegment(q.map((s) => ({ x: s.x + p.dx, y: s.y + p.dy })), l.a, l.b)))));
    note = (p) => dLim(p) * 1000 - avant(p) * 10 + lateral(p) * 0.01;
    const best = positions.reduce((m, p) => (note(p) < note(m) ? p : m));
    if (dLim(best) < 0.05) return best;
    // la trame (0,25 m) ne tombe pas pile sur la limite : on glisse la maison jusqu'à la toucher, si elle reste dans la zone
    for (const l of limites) {
      const d = Math.min(...polys.map((q) => distanceAuSegment(q.map((s) => ({ x: s.x + best.dx, y: s.y + best.dy })), l.a, l.b)));
      if (d > 0.3) continue;
      const p2 = { dx: r3(best.dx + l.normale.x * d), dy: r3(best.dy + l.normale.y * d) };
      const ok = polys.every((q) => {
        const z = q.map((s) => ({ x: s.x + p2.dx, y: s.y + p2.dy }));
        return contenuDans(z, zone.contour, 0.01) && zone.trous.every((h) => distancePolys(z, h) > 0);
      });
      if (ok) return p2;
    }
    return null;
  }
  return positions.reduce((m, p) => (note(p) < note(m) ? p : m));
}

// ============================================================================
// Aménagements automatiques
// ============================================================================

const versGeoAngle = (pp: ParcellePlan, anglePlan: number) => r2(anglePlan - pp.rotation);
const nouvelId = (type: string, i: number) => `ext-${type}-${i}`;

/** Fosse : volume selon le nombre de pièces principales (3 m³ jusqu'à 5, +1 m³ par pièce au-delà) */
function dimensionsFosse(projet: Projet): { L: number; l: number; volume: number } {
  const pp = projet.pieces.filter((p) => /chambre|sejour|séjour|salon|bureau/i.test(p.nom)).length;
  const volume = pp <= 5 ? 3 : 3 + (pp - 5);
  const h = 1.2;
  const l = Math.ceil(Math.sqrt(volume / (2 * h)) * 20) / 20;
  const L = Math.ceil((volume / (h * l)) * 20) / 20;
  return { L: L + 0.3, l: l + 0.3, volume };
}

export type ResultatAmenagements = { amenagements: Amenagement[]; avertissements: string[] };

/** Place les aménagements automatiques (les objets déplacés à la main sont gardés) */
export function placerAmenagements(projet: Projet): ResultatAmenagements {
  const t = TerrainSchema.parse(projet.terrain ?? {});
  const pp = parcellePlan(projet);
  const R = regles(projet).implantation;
  const garde = t.amenagements.filter((a) => !a.auto);
  const av: string[] = [];
  const res: Amenagement[] = [...garde];
  const polys = empriseBatiment(projet);
  if (!polys.length) return { amenagements: res, avertissements: av };
  const autour = polys.map((p) => dilater(p, 0.5));
  const obstacles = existantsPlan(projet).filter((e) => e.obstacle).map((e) => e.obstacle!);
  const occupes: Point[][] = [...autour, ...obstacles];
  const libre = (q: Point[], marge = 0.2) => contenuDans(q, pp.contour, 0.01) && occupes.every((o) => distancePolys(q, o) >= marge);
  const ajoute = (a: Omit<Amenagement, "id" | "auto" | "rotation"> & { rotation?: number }, plan: Point[]) => {
    res.push({ ...a, id: nouvelId(a.type, res.length + 1), auto: true, rotation: a.rotation ?? 0 } as Amenagement);
    occupes.push(plan);
  };
  const deja = (type: Amenagement["type"]) => garde.some((a) => a.type === type);
  const v = voiePrincipale(pp);
  const porte = porteEntree(projet);
  if (v) {
    const u = { x: (v.b.x - v.a.x) / v.longueur, y: (v.b.y - v.a.y) / v.longueur };
    const n = v.normale; // vers la voie
    const angleVoie = Math.atan2(u.y, u.x) * deg;
    const surVoie = (s: number, recul: number) => ({ x: v.a.x + u.x * s - n.x * recul, y: v.a.y + u.y * s - n.y * recul });
    // abscisse de la porte d'entrée le long de la voie
    const sPorte = porte ? Math.max(0.8, Math.min(v.longueur - 0.8, (porte.p.x - v.a.x) * u.x + (porte.p.y - v.a.y) * u.y)) : v.longueur / 2;
    // --- stationnement (places perpendiculaires à la voie) et portail
    const places = t.places;
    let sParking: number | null = null;
    const Wp = Math.max(places, 1) * 2.5;
    if (!deja("stationnement") && places > 0) {
      let best: { s: number; d: number } | null = null;
      for (let s = Wp / 2 + 0.3; s <= v.longueur - Wp / 2 - 0.3; s += 0.25) {
        if (Math.abs(s - sPorte) < Wp / 2 + 1.2) continue; // laisse passer l'allée
        const c = surVoie(s, 0.3 + 2.5);
        const rect = rectangleOriente(c, Wp, 5, angleVoie);
        if (!libre(rect, 0.05)) continue;
        const d = Math.abs(s - sPorte);
        if (!best || d < best.d) best = { s, d };
      }
      if (best) {
        sParking = best.s;
        const c = pp.versGeo(surVoie(best.s, 2.8));
        ajoute({ type: "stationnement", catalogueId: "stationnement-paves", x: c.x, y: c.y, largeur: Wp, profondeur: 5, rotation: versGeoAngle(pp, angleVoie), places }, rectangleOriente(surVoie(best.s, 2.8), Wp, 5, angleVoie));
      } else av.push(`Pas assez de place devant la maison pour ${places} place(s) de stationnement de 2,50 × 5,00 m : placez-les à la main.`);
    }
    if (!deja("portail")) {
      const lp = Wp >= 4 || places === 0 ? 4 : 3.5;
      let s = sParking;
      if (s === null) {
        // portail sans stationnement : du côté le plus large
        s = sPorte > v.longueur / 2 ? Math.max(lp / 2 + 0.3, sPorte - lp / 2 - 2) : Math.min(v.longueur - lp / 2 - 0.3, sPorte + lp / 2 + 2);
      }
      s = Math.max(lp / 2 + 0.2, Math.min(v.longueur - lp / 2 - 0.2, s));
      const c = pp.versGeo(surVoie(s, 0.08));
      res.push({ id: nouvelId("portail", res.length + 1), type: "portail", catalogueId: lp >= 4 ? "portail-coulissant-4" : "portail-battant-3-5", x: c.x, y: c.y, largeur: lp, profondeur: 0.12, rotation: versGeoAngle(pp, angleVoie), auto: true });
      sParking = s;
    }
    // --- portillon face à la porte d'entrée (décalé si le portail est trop près)
    let sPortillon = sPorte;
    if (sParking !== null && Math.abs(sPortillon - sParking) < 2.6) sPortillon = sParking + (sPortillon >= sParking ? 2.6 : -2.6);
    sPortillon = Math.max(0.7, Math.min(v.longueur - 0.7, sPortillon));
    if (!deja("portillon")) {
      const c = pp.versGeo(surVoie(sPortillon, 0.08));
      res.push({ id: nouvelId("portillon", res.length + 1), type: "portillon", catalogueId: "portillon-1", x: c.x, y: c.y, largeur: 1, profondeur: 0.12, rotation: versGeoAngle(pp, angleVoie), auto: true });
    }
    // --- allée : du portillon à la porte d'entrée
    if (porte && !deja("allee")) {
      const a0 = surVoie(sPortillon, 0.15);
      const fin = { x: porte.p.x + porte.normale.x * 0.05, y: porte.p.y + porte.normale.y * 0.05 };
      const prof = (fin.x - v.a.x) * -n.x + (fin.y - v.a.y) * -n.y; // profondeur de la porte depuis la voie
      const coude = surVoie(sPortillon, Math.max(0.15, prof - 0.6));
      const droite = Math.abs(sPortillon - sPorte) < 0.05;
      const pts = droite ? [a0, fin] : [a0, coude, { x: coude.x + (fin.x - coude.x) * 1, y: coude.y + (fin.y - coude.y) * 1 }];
      const geo = pts.map((p) => pp.versGeo(p));
      const c = pp.versGeo({ x: (a0.x + fin.x) / 2, y: (a0.y + fin.y) / 2 });
      const longueur = pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
      res.push({ id: nouvelId("allee", res.length + 1), type: "allee", catalogueId: "allee-paves", x: c.x, y: c.y, largeur: 1.2, profondeur: r2(longueur), rotation: 0, points: geo, auto: true });
      for (let i = 0; i + 1 < pts.length; i++) occupes.push(rectangleOriente({ x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 }, Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y), 1.2, Math.atan2(pts[i + 1].y - pts[i].y, pts[i + 1].x - pts[i].x) * deg));
    }
  }

  // --- assainissement : fosse septique puis puisard
  const fosseAuto = !deja("fosse");
  const voies = pp.limites.filter((l) => l.type === "voie");
  const puits = existantsPlan(projet).filter((e) => e.type === "puits");
  const eau = centrePiecesEau(projet) ?? polys[0][0];
  const dimF = dimensionsFosse(projet);
  const angleF = v ? Math.atan2(v.b.y - v.a.y, v.b.x - v.a.x) * deg : 0;
  const minLimite = (q: Point[]) => Math.min(...pp.limites.map((l) => distanceAuSegment(q, l.a, l.b)));
  const minBat = (q: Point[]) => Math.min(...polys.map((p) => distancePolys(q, p)));
  const minPuits = (q: Point[]) => (puits.length ? Math.min(...puits.map((e) => distancePointPoly(e.p, q))) : Infinity);
  const minVoie = (q: Point[]) => (voies.length ? Math.min(...voies.map((l) => distanceAuSegment(q, l.a, l.b))) : 0);
  const pas = 0.25;
  const { min, max } = pp.boite;
  let fosse: { c: Point; poly: Point[] } | null = null;
  if (fosseAuto) {
    let best: { c: Point; poly: Point[]; note: number } | null = null;
    for (let x = min.x + pas / 2; x < max.x; x += pas)
      for (let y = min.y + pas / 2; y < max.y; y += pas) {
        const c = { x, y };
        const q = rectangleOriente(c, dimF.L, dimF.l, angleF);
        const dv = minVoie(q);
        if (dv > R.vidangeMax - 0.01) continue;
        if (!contenuDans(q, pp.contour, 0.001)) continue;
        if (minLimite(q) < R.fosseLimite + 0.01 || minBat(q) < R.fosseBatiment + 0.01 || minPuits(q) < R.fossePuits + 0.01) continue;
        if (!occupes.slice(autour.length).every((o) => distancePolys(q, o) >= 0.3)) continue;
        const note = dv + 0.3 * Math.hypot(c.x - eau.x, c.y - eau.y);
        if (!best || note < best.note) best = { c, poly: q, note };
      }
    if (best) {
      fosse = best;
      const g = pp.versGeo(best.c);
      ajoute({ type: "fosse", catalogueId: "fosse-septique", x: g.x, y: g.y, largeur: dimF.L, profondeur: dimF.l, rotation: versGeoAngle(pp, angleF), volume: dimF.volume }, best.poly);
    } else
      av.push(
        `Pas de place pour la fosse septique en respectant les distances (limites ${f(R.fosseLimite)} m, bâtiment ${f(R.fosseBatiment)} m, puits ${f(R.fossePuits)} m, voie ${f(R.vidangeMax)} m au plus) : placez-la à la main ou déplacez la maison.`,
      );
  }
  if (!deja("puisard")) {
    const chambres = projet.pieces.filter((p) => /chambre/i.test(p.nom)).length;
    const occupants = Math.max(2, chambres * 2);
    const D = occupants > 8 ? 2 : occupants > 5 ? 1.5 : 1.2;
    const ref = fosse?.c ?? eau;
    let best: { c: Point; poly: Point[]; note: number } | null = null;
    for (let x = min.x + pas / 2; x < max.x; x += pas)
      for (let y = min.y + pas / 2; y < max.y; y += pas) {
        const c = { x, y };
        const q = cercle(c, D / 2, 16);
        if (!contenuDans(q, pp.contour, 0.001)) continue;
        if (minLimite(q) < R.puisardLimite + 0.01 || minBat(q) < R.puisardBatiment + 0.01 || minPuits(q) < R.puisardPuits + 0.01) continue;
        if (fosse && distancePolys(q, fosse.poly) < 1) continue;
        if (!occupes.slice(autour.length).every((o) => o === fosse?.poly || distancePolys(q, o) >= 0.3)) continue;
        const note = Math.hypot(c.x - ref.x, c.y - ref.y);
        if (!best || note < best.note) best = { c, poly: q, note };
      }
    if (best) {
      const g = pp.versGeo(best.c);
      ajoute({ type: "puisard", catalogueId: "puisard", x: g.x, y: g.y, largeur: D, profondeur: D, volume: 3 }, best.poly);
    } else av.push(`Pas de place pour le puisard en respectant les distances (limites ${f(R.puisardLimite)} m, bâtiment ${f(R.puisardBatiment)} m, puits ${f(R.puisardPuits)} m) : prévoyez un épandage ou un raccordement au réseau.`);
  }

  // --- terrasse extérieure devant le séjour (côté jardin de préférence)
  if (!deja("terrasse") && porte) {
    const sejour = projet.pieces.find((p) => /sejour|séjour|salon/i.test(p.nom));
    if (sejour) {
      const xs = sejour.contour.map((p) => p.x), ys = sejour.contour.map((p) => p.y);
      const bb = boitePolys(polys)!;
      const faces = [
        { n: { x: 0, y: 1 }, bord: bb.max.y, a: Math.min(...xs), b: Math.max(...xs), touche: Math.abs(Math.max(...ys) - bb.max.y) < 0.4 },
        { n: { x: 0, y: -1 }, bord: bb.min.y, a: Math.min(...xs), b: Math.max(...xs), touche: Math.abs(Math.min(...ys) - bb.min.y) < 0.4 },
        { n: { x: 1, y: 0 }, bord: bb.max.x, a: Math.min(...ys), b: Math.max(...ys), touche: Math.abs(Math.max(...xs) - bb.max.x) < 0.4 },
        { n: { x: -1, y: 0 }, bord: bb.min.x, a: Math.min(...ys), b: Math.max(...ys), touche: Math.abs(Math.min(...xs) - bb.min.x) < 0.4 },
      ].filter((x) => x.touche && !(porte.normale.x * x.n.x + porte.normale.y * x.n.y > 0.7));
      for (const fc of faces) {
        const L = Math.min(5, fc.b - fc.a - 0.4);
        if (L < 2.5) continue;
        const m = (fc.a + fc.b) / 2;
        const prof = 3;
        const c = fc.n.x ? { x: fc.bord + fc.n.x * (prof / 2 + 0.02), y: m } : { x: m, y: fc.bord + fc.n.y * (prof / 2 + 0.02) };
        const w = fc.n.x ? prof : L, h = fc.n.x ? L : prof;
        const q = rectangleOriente(c, w, h, 0);
        if (!contenuDans(q, pp.contour, 0.01) || !occupes.slice(autour.length).every((o) => distancePolys(q, o) >= 0.2)) continue;
        const g = pp.versGeo(c);
        res.push({ id: nouvelId("terrasse", res.length + 1), type: "terrasse", catalogueId: "terrasse-carrelee", x: g.x, y: g.y, largeur: w, profondeur: h, rotation: versGeoAngle(pp, 0), auto: true });
        occupes.push(q);
        break;
      }
    }
  }

  // --- jardin : le plus grand rectangle libre restant (côté le plus dégagé)
  if (!deja("jardin")) {
    const restes = difference([pp.contour], occupes.map((o) => dilater(o, 0.3)));
    let best: { x0: number; y0: number; x1: number; y1: number } | null = null;
    for (const r of restes) {
      if (aireAnneau(r.contour) < 9) continue;
      const g = plusGrandRectangle(r, 0.5);
      if (g && (!best || (g.x1 - g.x0) * (g.y1 - g.y0) > (best.x1 - best.x0) * (best.y1 - best.y0))) best = g;
    }
    if (best && best.x1 - best.x0 >= 3 && best.y1 - best.y0 >= 3) {
      const c = pp.versGeo({ x: (best.x0 + best.x1) / 2, y: (best.y0 + best.y1) / 2 });
      res.push({ id: nouvelId("jardin", res.length + 1), type: "jardin", catalogueId: "jardin", x: c.x, y: c.y, largeur: r2(best.x1 - best.x0), profondeur: r2(best.y1 - best.y0), rotation: versGeoAngle(pp, 0), auto: true });
    }
  }
  return { amenagements: res, avertissements: av };
}

// ============================================================================
// Implanter un bâtiment existant (variantes d'implantation, bouton « Implanter »)
// ============================================================================

export type Implantation = { projet: Projet; variante: VarianteImplantation; avertissements: string[]; ok: boolean };

/** Prépare la parcelle : rotation (voie en bas du plan si non choisie), borne 1 à l'origine */
export function preparerParcelle(t0: Terrain, garderRotation = true): Terrain {
  const t = TerrainSchema.parse(t0);
  if (!t.bornes || t.bornes.length < 3) return t;
  const limites = limitesCompletes(t, t.bornes.length);
  const rotation = garderRotation && t.implantation ? t.implantation.rotation : rotationAuto(t.bornes, limites);
  return { ...t, limites, implantation: { x: t.implantation?.x ?? 0, y: t.implantation?.y ?? 0, rotation } };
}

/** Variantes d'implantation possibles pour ce bâtiment (sans nouvel appel à l'IA) */
export function variantesPossibles(projet: Projet): { variante: VarianteImplantation; position: Position }[] {
  const pp = parcellePlan(projet);
  const zone = zoneLibre(projet);
  const polys = empriseBatiment(projet);
  if (!zone || !polys.length) return [];
  const pos = positionsPossibles(polys, zone, 0.25);
  const res: { variante: VarianteImplantation; position: Position }[] = [];
  for (const v of VARIANTES_IMPLANTATION) {
    const p = choisirPosition(pp, polys, zone, v, pos);
    if (!p) continue;
    if (res.some((x) => Math.hypot(x.position.dx - p.dx, x.position.dy - p.dy) < 0.75)) continue;
    res.push({ variante: v, position: p });
  }
  return res;
}

/** Place le bâtiment selon une variante, puis les aménagements */
export function implanter(projet: Projet, variante: VarianteImplantation = "devant"): Implantation {
  const t = preparerParcelle(projet.terrain as Terrain);
  let p: Projet = { ...projet, terrain: t };
  const av: string[] = [];
  const vs = variantesPossibles(p);
  const choix = vs.find((x) => x.variante === variante) ?? vs[0];
  if (!choix) return { projet: p, variante, avertissements: ["La maison ne tient pas dans la zone constructible : réduisez-la ou modifiez les règles d'implantation."], ok: false };
  if (choix.variante !== variante) av.push(`Implantation « ${NOMS_VARIANTES[variante]} » impossible : « ${NOMS_VARIANTES[choix.variante]} » à la place.`);
  p = translaterProjet(p, choix.position.dx, choix.position.dy);
  p = { ...p, terrain: { ...t, variante: choix.variante } };
  const am = placerAmenagements(p);
  p = { ...p, terrain: { ...(p.terrain as Terrain), amenagements: am.amenagements } };
  return { projet: p, variante: choix.variante, avertissements: [...av, ...am.avertissements], ok: true };
}

/** Recalcule seulement les aménagements automatiques (après un déplacement à la main) */
export function replacerAmenagements(projet: Projet): { projet: Projet; avertissements: string[] } {
  const am = placerAmenagements(projet);
  return { projet: { ...projet, terrain: { ...(projet.terrain as Terrain), amenagements: am.amenagements } }, avertissements: am.avertissements };
}

// ============================================================================
// Concevoir un programme sur la parcelle
// ============================================================================

const SENS: Orientation[] = ["nord", "est", "sud", "ouest"]; // sens horaire depuis le haut du plan
const OPPOSE: Record<Orientation, Orientation> = { nord: "sud", sud: "nord", est: "ouest", ouest: "est" };

/** Côté du plan qui regarde vers une direction réelle (azimut en degrés depuis le nord, sens horaire) */
export function coteDuPlan(azimut: number, nordPlan: number): Orientation {
  const a = (((azimut + nordPlan) % 360) + 360) % 360;
  return SENS[Math.round(a / 90) % 4];
}
const AZIMUTS: Record<"nord" | "sud" | "est" | "ouest", number> = { nord: 0, est: 90, sud: 180, ouest: 270 };

/** Façades possibles pour le séjour, dans l'ordre de préférence (jamais à l'opposé de la voie : l'entrée doit lui faire face) */
export function facadesSejour(t: Terrain, pp: ParcellePlan, entree: Orientation, o: { vents?: number; boutique?: boolean } = {}): { cote: Orientation; raison: string }[] {
  const pref = t.orientationSejour;
  // V1.9 (climat chaud et humide) : en « auto », les façades Nord et Sud d'abord (soleil haut, facile à protéger),
  // celle qui reçoit les vents dominants en premier ; l'Est et l'Ouest (soleil bas) en dernier
  const ecart = (a: number) => Math.abs((((a - (o.vents ?? 0)) % 360) + 540) % 360 - 180);
  const auto: ("nord" | "sud" | "est" | "ouest")[] = o.vents === undefined ? ["nord", "sud", "est", "ouest"] : ecart(AZIMUTS.sud) <= ecart(AZIMUTS.nord) ? ["sud", "nord", "est", "ouest"] : ["nord", "sud", "est", "ouest"];
  const ordre: ("nord" | "sud" | "est" | "ouest")[] = pref === "auto" ? auto : [pref, ...(["nord", "sud", "est", "ouest"] as const).filter((x) => x !== pref)];
  const res: { cote: Orientation; raison: string }[] = [];
  // une boutique demandée ouvre sur la rue : la façade de jour (boutique, séjour) est côté voie
  if (o.boutique) {
    const r = (["nord", "sud", "est", "ouest"] as const).find((x) => coteDuPlan(AZIMUTS[x], pp.nordPlan) === entree) ?? "sud";
    res.push({ cote: entree, raison: pref === "auto" ? r : pref });
  }
  for (const o of ordre) {
    const c = coteDuPlan(AZIMUTS[o], pp.nordPlan);
    if (c === OPPOSE[entree] || res.some((x) => x.cote === c)) continue;
    res.push({ cote: c, raison: o });
  }
  // en dernier : séjour côté jardin (bâtiments à étages : l'entrée est sur la façade opposée au séjour)
  const oppose = OPPOSE[entree];
  const raison = (["nord", "sud", "est", "ouest"] as const).find((o) => coteDuPlan(AZIMUTS[o], pp.nordPlan) === oppose) ?? "nord";
  res.push({ cote: oppose, raison });
  return res;
}

export type ResultatParcelle = ResultatPlan & { implantation: VarianteImplantation; variantesImplantation: VarianteImplantation[]; resume: string };

type Essai = { r: ResultatPlan; raison?: string };

/** Le cœur : dessine le programme dans la zone libre et l'implante (lève ParcelleTropPetite) */
function concevoirSansSolutions(programme: ProgrammeNormalise, base: Pick<Projet, "terrain" | "regles">, variante: number, varianteImpl: VarianteImplantation): ResultatParcelle {
  const t = preparerParcelle(base.terrain as Terrain, true);
  const ctx = { terrain: { ...t, implantation: { x: 0, y: 0, rotation: t.implantation?.rotation ?? 0 } }, regles: base.regles };
  const pp = parcellePlan(ctx);
  const R = regles(ctx).implantation;
  const zoneC = zoneConstructible(pp);
  const zone = zoneLibre(ctx);
  if (!zoneC || !zone || aireAnneau(zone.contour) < 9) throw new ParcelleTropPetite(`Aucune zone constructible sur cette parcelle de ${f(pp.surface, 0)} m² avec les reculs demandés (voie ${f(R.reculVoie)} m, limites ${f(R.reculLimites)} m).`, [], programme);
  const rect = plusGrandRectangle(zone, 0.25)!;
  const L = r2(rect.x1 - rect.x0), P = r2(rect.y1 - rect.y0);
  const avertissements: string[] = [];
  let prog: ProgrammeNormalise = { ...programme, penteTerrain: 0 };
  if (prog.niveaux + 1 > R.niveauxMax) {
    avertissements.push(`Le règlement limite à ${R.niveauxMax} niveau(x) : le bâtiment est ramené à R+${R.niveauxMax - 1}.`);
    prog = { ...prog, niveaux: Math.max(0, R.niveauxMax - 1) };
  }
  const empriseMax = (R.cesMax / 100) * pp.surface;
  const entree = coteVoiePlan(pp);
  const facades = facadesSejour(t, pp, entree, { vents: regles(ctx).climat.ventsDominants, boutique: prog.pieces.some((x) => x.type === "boutique") });
  let dernier = "";
  for (const fac of facades) {
    const p2: ProgrammeNormalise = { ...prog, terrain: { largeur: L, profondeur: P }, entree, sejour: fac.cote };
    let r: ResultatPlan;
    try {
      r = genererPlan(p2, variante);
    } catch (e) {
      if (e instanceof ProgrammeImpossible) {
        dernier = e.message.replace(/\.\s*$/, "");
        continue;
      }
      throw e;
    }
    const polys = empriseBatiment(r.projet);
    const emprise = aireEmprise(polys);
    if (emprise > empriseMax + 1e-6) {
      dernier = `l'emprise au sol (${f(emprise)} m²) dépasse le maximum autorisé (${f(R.cesMax, 0)} % de ${f(pp.surface, 0)} m², soit ${f(empriseMax)} m²)`;
      continue;
    }
    let projet: Projet = { ...r.projet, terrain: ctx.terrain, regles: base.regles };
    const porte = porteEntree(projet);
    const v = voiePrincipale(pp);
    if (porte && v && porte.normale.x * v.normale.x + porte.normale.y * v.normale.y < 0.7) {
      dernier = "l'entrée ne peut pas faire face à la voie";
      continue;
    }
    const imp = implanter(projet, varianteImpl);
    if (!imp.ok) {
      dernier = "la maison ne tient pas dans la zone constructible";
      continue;
    }
    // V1.9 : l'orientation réelle a changé : nouvelle adaptation au climat (baies Est-Ouest, ventilation)
    projet = imp.projet;
    // annexes : replacées dans la parcelle (côté service, guérite près du portail…)
    if (prog.annexes?.length) {
      const a = placerAnnexes(projet, prog.annexes, { varangue: prog.varangue });
      projet = a.projet;
      avertissements.push(...a.avertissements);
    }
    projet = adapterAuClimat(projet).projet;
    {
      const so = bilanSoleil(projet);
      const max = regles(projet).climat.partOuverturesEstOuestMax;
      if (so.partEstOuest > max + 1e-6)
        avertissements.push(`Climat : la forme de la parcelle impose des façades principales à l'Est et à l'Ouest (${Math.round(so.partEstOuest)} % des vitrages, ${max} % conseillés) ; les fenêtres y sont réduites et protégées (brise-soleil, varangue).`);
    }
    if (fac.raison !== (t.orientationSejour === "auto" ? "nord" : t.orientationSejour) && t.orientationSejour !== "auto")
      avertissements.push(`Séjour orienté vers le ${fac.raison} (l'entrée doit donner sur la voie).`);
    const rapport = verifierPlan(projet, r.options);
    const variantesImplantation = variantesPossibles({ ...projet }).map((x) => x.variante);
    return {
      ...r,
      projet,
      rapport,
      avertissements: [...r.avertissements, ...avertissements, ...imp.avertissements],
      implantation: imp.variante,
      variantesImplantation,
      resume: resumeParcelle(projet),
    };
  }
  throw new ParcelleTropPetite(
    `La parcelle de ${f(pp.surface, 0)} m² est trop petite pour ce programme (${Math.round(prog.cible?.valeur ?? prog.surfaceTotale)} m² sur ${prog.niveaux + 1} niveau(x)) : ${dernier || "il ne tient pas dans la zone constructible"}. Zone constructible disponible : ${f(L)} × ${f(P)} m.`,
    [],
    prog,
  );
}

/** Conçoit le programme sur la parcelle ; si elle est trop petite, propose des solutions vérifiées */
export function concevoirSurParcelle(programme: ProgrammeNormalise, base: Pick<Projet, "terrain" | "regles">, variante = 0, varianteImpl?: VarianteImplantation, o: { solutions?: boolean } = {}): ResultatParcelle {
  const vi = varianteImpl ?? (base.terrain?.variante as VarianteImplantation | undefined) ?? "devant";
  try {
    return concevoirSansSolutions(programme, base, variante, vi);
  } catch (e) {
    if (!(e instanceof ParcelleTropPetite)) throw e;
    // V1.10 : les variantes n'ont pas besoin des solutions (elles essaient d'elles-mêmes une autre forme)
    if (o.solutions === false) throw e;
    e.solutions = solutionsParcelle(e.programme ?? programme, base, variante, vi);
    throw e;
  }
}

/** Solutions à une parcelle trop petite (chacune est essayée avant d'être proposée) */
export function solutionsParcelle(programme: ProgrammeNormalise, base: Pick<Projet, "terrain" | "regles">, variante: number, vi: VarianteImplantation): Solution[] {
  const res: Solution[] = [];
  const marche = (p: ProgrammeNormalise, b = base) => {
    try {
      concevoirSansSolutions(p, b, variante, vi);
      return true;
    } catch {
      return false;
    }
  };
  const R = regles(base).implantation;
  const surface = programme.cible?.valeur ?? programme.surfaceTotale;
  // 1. réduire la surface (pièces plus petites, puis une chambre de moins si la largeur manque)
  const chambres = programme.pieces.filter((x) => x.type === "chambre").length;
  let trouve = false;
  for (let retirer = 0; retirer <= Math.max(0, chambres - 1) && !trouve; retirer++) {
    let pieces = programme.pieces;
    for (let i = 0; i < retirer; i++) {
      const k = pieces.map((x, j) => [x, j] as const).filter(([x]) => x.type === "chambre").sort((a, b) => a[0].cible - b[0].cible)[0]?.[1];
      if (k !== undefined) pieces = pieces.filter((_, j) => j !== k);
    }
    // une salle d'eau pour deux chambres au plus
    while (retirer && pieces.filter((x) => x.type === "salle-eau").length > Math.max(1, Math.ceil(pieces.filter((x) => x.type === "chambre").length / 2))) {
      const k = pieces.map((x) => x.type).lastIndexOf("salle-eau");
      pieces = pieces.filter((_, j) => j !== k);
    }
    const nC = pieces.filter((x) => x.type === "chambre").length;
    let n = 0;
    pieces = pieces.map((x) => (x.type === "chambre" ? { ...x, nom: nC > 1 ? `Chambre ${++n}` : "Chambre" } : x));
    for (const k of [1, 0.85, 0.75, 0.65, 0.55]) {
      if (retirer === 0 && k === 1) continue;
      const somme = pieces.reduce((s, x) => s + Math.max(x.min, x.cible * k), 0);
      const v = Math.max(20, Math.floor(Math.min(surface * k, somme * 1.12) / 5) * 5);
      const p: ProgrammeNormalise = { ...programme, pieces: pieces.map((x) => ({ ...x, cible: Math.max(x.min, x.cible * k) })), cible: programme.cible ? { ...programme.cible, valeur: v } : undefined };
      p.surfaceTotale = p.pieces.reduce((s, x) => s + x.cible, 0);
      if (marche(p)) {
        res.push({ type: "surface", libelle: `Réduire la surface habitable à environ ${v} m² au lieu de ${Math.round(surface)} m²${retirer ? ` (${nC} chambre${nC > 1 ? "s" : ""} au lieu de ${chambres})` : ""}`, programme: p });
        trouve = true;
        break;
      }
    }
  }
  // 2. ajouter un niveau
  if (programme.niveaux + 2 <= R.niveauxMax) {
    const p: ProgrammeNormalise = { ...programme, niveaux: programme.niveaux + 1, escalier: programme.escalier, cible: programme.cible ? { ...programme.cible, parNiveau: false } : programme.cible };
    if (marche(p)) res.push({ type: "niveau", libelle: `Ajouter un niveau (R+${programme.niveaux + 1}) : même surface sur une emprise plus petite`, programme: p });
  }
  // 3. construire en limite sur les côtés mitoyens (si le règlement l'autorise)
  const t = TerrainSchema.parse(base.terrain ?? {});
  if (R.constructionEnLimite >= 0.5 && t.bornes) {
    const limites = limitesCompletes(t, t.bornes.length);
    const cotes = limites.map((l, i) => (l.type === "mitoyen" && !l.enLimite ? i : -1)).filter((i) => i >= 0);
    if (cotes.length) {
      const t2: Terrain = { ...t, limites: limites.map((l, i) => (cotes.includes(i) ? { ...l, enLimite: true } : l)) };
      if (marche(programme, { ...base, terrain: t2 }))
        res.push({ type: "limite", libelle: `Construire en limite sur ${cotes.length > 1 ? "les côtés mitoyens" : "le côté mitoyen"} (si le règlement de votre commune ou du lotissement le permet)`, terrain: t2 });
    }
  }
  return res;
}

// ============================================================================
// Résumé de la parcelle (pour l'IA et pour l'affichage)
// ============================================================================

const NOMS_EXISTANTS: Record<string, string> = { arbre: "arbre", construction: "construction existante", puits: "puits", poteau: "poteau électrique", eau: "arrivée d'eau", electricite: "arrivée d'électricité", servitude: "servitude de passage" };

/** Résumé en une phrase : dimensions, surface, orientation, voie, zone constructible, éléments existants */
export function resumeParcelle(projet: Pick<Projet, "terrain" | "regles">): string {
  const t = TerrainSchema.parse(projet.terrain ?? {});
  if (!t.bornes || t.bornes.length < 3) return "";
  const pp = parcellePlan(projet);
  const R = regles(projet).implantation;
  const geo = t.bornes;
  const xs = geo.map((b) => b.x), ys = geo.map((b) => b.y);
  const dims = `${f(Math.max(...xs) - Math.min(...xs), 1)} × ${f(Math.max(...ys) - Math.min(...ys), 1)} m`;
  const zone = zoneConstructible(pp);
  const rect = zone ? plusGrandRectangle(zone, 0.5) : null;
  const voies = pp.limites.filter((l) => l.type === "voie");
  const dirVoie = (l: (typeof voies)[number]) => {
    const az = (((Math.atan2(l.normale.x, l.normale.y) * deg + pp.nordPlan * -1) % 360) + 360) % 360; // azimut réel de la normale
    return ["nord", "nord-est", "est", "sud-est", "sud", "sud-ouest", "ouest", "nord-ouest"][Math.round(az / 45) % 8];
  };
  const existants = t.existants.reduce<Record<string, number>>((m, e) => ((m[NOMS_EXISTANTS[e.type]] = (m[NOMS_EXISTANTS[e.type]] ?? 0) + 1), m), {});
  const relief = geo.filter((b) => typeof b.z === "number").length >= 3 ? (() => {
    const zs = geo.filter((b) => typeof b.z === "number").map((b) => b.z!);
    return `, dénivelée ${f(Math.max(...zs) - Math.min(...zs))} m`;
  })() : "";
  return [
    `Parcelle de ${f(pp.surface, 0)} m² (${geo.length} bornes, ${dims})${relief}`,
    `nord à ${f(t.nord, 0)}° de l'axe Y du géomètre`,
    voies.length ? `${voies.length > 1 ? "parcelle d'angle, voies" : "voie"} : ${voies.map((l) => `côté ${l.nom} (${dirVoie(l)}, ${l.rang}, ${f(l.largeurVoie, 0)} m)`).join(" ; ")}` : "aucune voie déclarée",
    zone ? `zone constructible ${f(aireAnneau(zone.contour), 0)} m²${rect ? ` (rectangle utile ${f(rect.x1 - rect.x0, 1)} × ${f(rect.y1 - rect.y0, 1)} m)` : ""}` : "aucune zone constructible",
    `emprise au sol maximale ${f((R.cesMax / 100) * pp.surface, 0)} m² (${f(R.cesMax, 0)} %), ${R.niveauxMax} niveau(x) au plus`,
    Object.keys(existants).length ? `existants : ${Object.entries(existants).map(([k, n]) => `${n} ${k}${n > 1 ? "s" : ""}`).join(", ")}` : "aucun élément existant",
  ].join(" ; ") + ".";
}

// ============================================================================
// Rotation de la maison sur la parcelle (modification à la main)
// ============================================================================

/** Fait pivoter la maison de `delta` degrés par rapport à la parcelle (autour du centre de la maison) */
export function tournerSurParcelle(projet: Projet, delta: number): Projet {
  const t = preparerParcelle(projet.terrain as Terrain);
  if (!t.implantation) return projet;
  const bb = boitePolys(empriseBatiment(projet));
  const c = bb ? { x: (bb.min.x + bb.max.x) / 2, y: (bb.min.y + bb.max.y) / 2 } : { x: 0, y: 0 };
  // la parcelle tourne de −delta autour de la maison : la maison tourne de +delta par rapport à la parcelle
  const a = (-delta * Math.PI) / 180;
  const cs = Math.cos(a), sn = Math.sin(a);
  const d = { x: t.implantation.x - c.x, y: t.implantation.y - c.y };
  const imp = { x: r3(c.x + cs * d.x - sn * d.y), y: r3(c.y + sn * d.x + cs * d.y), rotation: r2((((t.implantation.rotation - delta) % 360) + 540) % 360 - 180) };
  return { ...projet, terrain: { ...t, implantation: imp } };
}
