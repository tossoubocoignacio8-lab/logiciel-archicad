/**
 * scene3d-v2.ts — GÉOMÉTRIES 3D DES ÉLÉMENTS V2 (sans React)
 *
 * Escaliers, garde-corps, luminaires, rampes, toitures par parties et terrain en pente.
 * Toutes les géométries sont rendues dans le repère du MONDE three.js (altitude absolue) :
 *   plan (x, y, z) → three (x, z, -y).
 * Elles sont ensuite fusionnées par lots dans scene3d.ts, comme les murs (peu d'appels de dessin).
 */

import * as THREE from "three";
import type { Point, Projet, Selection } from "@/lib/modele/schema";
import { couleurLumiere, couleurMateriauEscalier, couleurRevetementMarche, couverture as couvertureCat, typeEscalier, typeGardeCorps } from "@/lib/catalogue/v2";
import { geometrieEscalier, tremiesDuNiveau } from "@/lib/escaliers";
import { tousGardeCorps, type GardeCorpsCalc } from "@/lib/garde-corps";
import { calculerToitures, type PartieToit } from "@/lib/toitures";
import { proprietesLuminaire } from "@/lib/eclairage";
import { altitudeNiveau } from "@/lib/niveaux";
import { altitudeTerrain, boiteBatiment, calculerRampe, terrainComplet, terrassement } from "@/lib/pentes";
import { regles } from "@/lib/regles";

export type CategorieV2 = "escalier" | "gardecorps" | "luminaire" | "toit" | "vitrage" | "dalle";
export type MorceauV2 = { geo: THREE.BufferGeometry; cle: string; sel: Selection; cat: CategorieV2; nom: string; aspect: { rugosite: number; metal: number; opacite?: number } };
export type LumiereScene = { cle: string; niveauId: string; pos: THREE.Vector3; couleur: string; intensite: number; portee: number; exterieur: boolean; flux: number };

const c3 = new THREE.Color();
/** Couleur unique pour tous les sommets (géométrie non indexée, normales calculées) */
function peindre(geo: THREE.BufferGeometry, couleur: string): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  c3.set(couleur);
  for (let i = 0; i < n; i++) col.set([c3.r, c3.g, c3.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

const V = (p: { x: number; y: number }, z: number) => new THREE.Vector3(p.x, z, -p.y);

/** Prisme vertical : polygone du plan extrudé de z0 à z1 (trous facultatifs) */
export function prisme(poly: Point[], z0: number, z1: number, trous: Point[][] = []): THREE.BufferGeometry {
  const forme = new THREE.Shape(poly.map((p) => new THREE.Vector2(p.x, p.y)));
  for (const t of trous) forme.holes.push(new THREE.Path(t.map((p) => new THREE.Vector2(p.x, p.y))));
  const g = new THREE.ExtrudeGeometry(forme, { depth: Math.max(z1 - z0, 0.002), bevelEnabled: false, curveSegments: 6 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, z0, 0);
  return g;
}

/** Barre de section l × h entre deux points du monde */
function barre(a: THREE.Vector3, b: THREE.Vector3, l: number, h = l): THREE.BufferGeometry {
  const d = new THREE.Vector3().subVectors(b, a);
  const long = Math.max(d.length(), 0.002);
  const g = new THREE.BoxGeometry(long, h, l);
  const horiz = Math.hypot(d.x, d.z);
  // orientation : d'abord le cap (autour de Y), puis l'inclinaison
  g.rotateZ(Math.atan2(d.y, horiz));
  g.rotateY(Math.atan2(-d.z, d.x));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

/** Voile (panneau) entre deux pieds a et b, du pied +h0 au pied +h1, d'épaisseur ep : suit la pente */
function voile(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, h0: number, h1: number, ep: number): THREE.BufferGeometry {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = Math.hypot(dx, dy) || 1;
  const nx = (-dy / L) * (ep / 2), ny = (dx / L) * (ep / 2);
  const s = [
    [a.x + nx, a.y + ny, a.z], [b.x + nx, b.y + ny, b.z], [a.x - nx, a.y - ny, a.z], [b.x - nx, b.y - ny, b.z],
  ];
  // 8 sommets : bas (h0) et haut (h1)
  const P = (i: number, haut: boolean) => { const q = s[i]; return [q[0], q[2] + (haut ? h1 : h0), -q[1]]; };
  const quads = [
    [P(0, false), P(1, false), P(1, true), P(0, true)],
    [P(3, false), P(2, false), P(2, true), P(3, true)],
    [P(0, true), P(1, true), P(3, true), P(2, true)],
    [P(2, false), P(3, false), P(1, false), P(0, false)],
    [P(2, false), P(0, false), P(0, true), P(2, true)],
    [P(1, false), P(3, false), P(3, true), P(1, true)],
  ];
  const pos: number[] = [];
  for (const [p, q, r, t] of quads) pos.push(...p, ...q, ...r, ...p, ...r, ...t);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Surface plane (triangulée) d'un polygone 3D posé sur un plan z = f(x, y), trous compris */
function surface(pts: { x: number; y: number; z: number }[], trous: { x: number; y: number; z: number }[][] = [], decal = 0): THREE.BufferGeometry {
  const contour = pts.map((p) => new THREE.Vector2(p.x, p.y));
  const ts = trous.map((t) => t.map((p) => new THREE.Vector2(p.x, p.y)));
  const tous = [...pts, ...trous.flat()];
  const tris = THREE.ShapeUtils.triangulateShape(contour, ts);
  const pos: number[] = [];
  for (const t of tris) for (const i of t) pos.push(tous[i].x, tous[i].z + decal, -tous[i].y);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// ============================================================================
// Escaliers
// ============================================================================

function escaliers(projet: Projet, niveauId: string, res: MorceauV2[]) {
  const alt = altitudeNiveau(projet, niveauId);
  for (const e of projet.escaliers.filter((x) => x.niveauId === niveauId)) {
    let g;
    try {
      g = geometrieEscalier(projet, e);
    } catch {
      continue;
    }
    const t = typeEscalier(e.catalogueId);
    const sel: Selection = { famille: "escaliers", id: e.id };
    const cle = `escaliers:${e.id}`;
    const nom = `Escalier · ${t.nom}`;
    const mat = e.materiau ?? t.materiau;
    const structure = couleurMateriauEscalier(mat);
    const marche = couleurRevetementMarche(e.revetement ?? (mat === "beton" ? "carrelage" : "aucun")) ?? structure;
    const asp = { rugosite: mat === "metal" ? 0.4 : 0.75, metal: mat === "metal" ? 0.6 : 0 };
    const rendu = t.rendu;
    for (const m of g.marches) {
      const z1 = alt + m.z;
      // épaisseur visible de la marche selon le rendu
      const ep = rendu === "massif" ? m.z : rendu === "paillasse" ? Math.min(m.z, 0.2) : rendu === "caillebotis" ? 0.03 : mat === "metal" ? 0.04 : 0.05;
      const z0 = Math.max(alt, z1 - Math.max(ep, 0.03));
      const nez = 0.02; // revêtement
      if (rendu === "massif" || rendu === "paillasse") {
        res.push({ geo: peindre(prisme(m.pts, z0, z1 - nez), structure), cle, sel, cat: "escalier", nom, aspect: asp });
        res.push({ geo: peindre(prisme(m.pts, z1 - nez, z1), marche), cle, sel, cat: "escalier", nom, aspect: { rugosite: 0.5, metal: 0 } });
      } else res.push({ geo: peindre(prisme(m.pts, z0, z1), marche), cle, sel, cat: "escalier", nom, aspect: asp });
    }
    // limons : poutres le long des bords (sauf marches suspendues et hélice)
    if (rendu === "limons" || rendu === "caillebotis") {
      for (const b of g.bords)
        for (let i = 0; i + 1 < b.pts.length; i++) {
          const p = b.pts[i], q = b.pts[i + 1];
          res.push({ geo: peindre(voile(p, q, -0.25, 0.05, 0.05), structure), cle, sel, cat: "escalier", nom, aspect: asp });
        }
    }
    if (rendu === "limon-central") {
      const f = g.ligneFoulee;
      const zs = (i: number) => alt + (g.hauteur * i) / Math.max(1, f.length - 1);
      for (let i = 0; i + 1 < f.length; i++) res.push({ geo: peindre(barre(V(f[i], zs(i) - 0.15), V(f[i + 1], zs(i + 1) - 0.15), 0.2, 0.25), structure), cle, sel, cat: "escalier", nom, aspect: asp });
    }
    if (g.noyau) {
      const c = new THREE.CylinderGeometry(Math.max(0.05, g.noyau.r), Math.max(0.05, g.noyau.r), g.hauteur + 1, 16);
      c.translate(g.noyau.c.x, alt + (g.hauteur + 1) / 2, -g.noyau.c.y);
      res.push({ geo: peindre(c, structure), cle, sel, cat: "escalier", nom, aspect: asp });
    }
    // main courante (côté(s) choisi(s)), à 0,90 m au-dessus du nez de marche
    const hMC = regles(projet).escaliers.hauteurMainCourante;
    for (const b of g.bords) {
      if (e.mainCourante === "aucune" || (e.mainCourante !== "deux" && b.cote !== e.mainCourante)) continue;
      for (let i = 0; i + 1 < b.pts.length; i++) {
        const p = b.pts[i], q = b.pts[i + 1];
        res.push({ geo: peindre(barre(V(p, alt + p.z + hMC), V(q, alt + q.z + hMC), 0.045), "#6b4f35"), cle, sel, cat: "escalier", nom, aspect: { rugosite: 0.5, metal: 0.1 } });
      }
    }
  }
}

// ============================================================================
// Garde-corps (stockés et calculés)
// ============================================================================

function gardeCorps(projet: Projet, niveauId: string, res: MorceauV2[]) {
  let liste: GardeCorpsCalc[] = [];
  try {
    liste = tousGardeCorps(projet).filter((g) => g.niveauId === niveauId);
  } catch {
    return;
  }
  for (const gc of liste) {
    const t = typeGardeCorps(gc.catalogueId);
    const sel: Selection = gc.auto && gc.escalierId ? { famille: "escaliers", id: gc.escalierId } : { famille: "gardeCorps", id: gc.id };
    const cle = `${sel.famille}:${sel.id}`;
    const nom = `Garde-corps · ${t.nom}`;
    const h = gc.hauteur;
    const metal = /acier|inox|alu|metal/.test(t.materiau);
    const asp = { rugosite: metal ? 0.4 : 0.8, metal: metal ? 0.6 : 0 };
    const add = (geo: THREE.BufferGeometry, couleur = t.couleur, a: MorceauV2["aspect"] = asp, cat: CategorieV2 = "gardecorps") => res.push({ geo: peindre(geo, couleur), cle, sel, cat, nom, aspect: a });
    for (let i = 0; i + 1 < gc.points.length; i++) {
      const a = gc.points[i], b = gc.points[i + 1];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 0.02) continue;
      const at = (s: number) => ({ x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s, z: a.z + (b.z - a.z) * s });
      const r = t.remplissage;
      if (r === "plein" || r === "claustra") {
        add(voile(a, b, 0, h, Math.max(t.epaisseur, 0.05)), t.couleur, { rugosite: 0.85, metal: 0 });
        if (r === "claustra") for (let s = 0.15; s < L; s += 0.3) add(voile(at(s / L), at(Math.min(1, (s + 0.12) / L)), 0.25, h - 0.15, Math.max(t.epaisseur, 0.05) + 0.01), "#5d5a55", { rugosite: 0.9, metal: 0 });
        continue;
      }
      let bas = 0.05;
      if (r === "mixte") {
        const hm = t.hauteurMuret ?? 0.5;
        add(voile(a, b, 0, hm, 0.15), "#e8e4dc", { rugosite: 0.85, metal: 0 });
        bas = hm;
      }
      // poteaux
      const nPot = Math.max(1, Math.ceil(L / 1.5));
      if (r !== "verre" && r !== "aucun") for (let k = 0; k <= nPot; k++) { const p = at(k / nPot); add(barre(V(p, p.z + bas), V(p, p.z + h), 0.04)); }
      // remplissage
      if (r === "barreaux") {
        const pas = (t.espacement ?? 0.1) + 0.02;
        for (let s = pas / 2; s < L; s += pas) { const p = at(s / L); add(barre(V(p, p.z + bas), V(p, p.z + h - 0.04), 0.018)); }
        add(barre(V(a, a.z + bas + 0.05), V(b, b.z + bas + 0.05), 0.03));
      } else if (r === "verre") {
        add(voile(a, b, 0.08, h - (t.mainCourante ? 0.06 : 0), 0.02), "#9fd3f0", { rugosite: 0.05, metal: 0.1, opacite: 0.35 }, "vitrage");
      } else if (r === "cables" || r === "lisses") {
        const n = r === "cables" ? Math.round((h - bas) / 0.1) : 4;
        for (let k = 1; k < n; k++) { const z = bas + ((h - bas) * k) / n; add(barre(V(a, a.z + z), V(b, b.z + z), r === "cables" ? 0.008 : 0.03)); }
      }
      if (t.mainCourante || r === "aucun") add(barre(V(a, a.z + h), V(b, b.z + h), r === "aucun" ? 0.045 : 0.05), r === "aucun" || !metal ? "#6b4f35" : t.couleur);
    }
  }
}

// ============================================================================
// Luminaires (corps visibles) et lumières de la scène
// ============================================================================

function luminaires(projet: Projet, niveauId: string, res: MorceauV2[], lumieres: LumiereScene[]) {
  const alt = altitudeNiveau(projet, niveauId);
  for (const l of projet.luminaires.filter((x) => x.niveauId === niveauId)) {
    const p = proprietesLuminaire(projet, l);
    const t = p.type;
    const sel: Selection = { famille: "luminaires", id: l.id };
    const cle = `luminaires:${l.id}`;
    const z = alt + p.hauteur;
    const d = Math.max(0.06, t.diametre);
    const couleur = t.couleur;
    let g: THREE.BufferGeometry;
    switch (t.pose) {
      case "suspendu":
        g = new THREE.CylinderGeometry(d * 0.25, d / 2, d * 0.45, 14);
        g.translate(l.x, z, -l.y);
        // fil
        res.push({ geo: peindre(barre(new THREE.Vector3(l.x, z, -l.y), new THREE.Vector3(l.x, z + 0.6, -l.y), 0.01), "#333333"), cle, sel, cat: "luminaire", nom: t.nom, aspect: { rugosite: 0.5, metal: 0.2 } });
        break;
      case "sol":
      case "poteau": {
        const haut = Math.max(0.1, p.hauteur);
        g = new THREE.CylinderGeometry(d / 2, d / 2, haut, 10);
        g.translate(l.x, alt + haut / 2, -l.y);
        break;
      }
      case "mur":
        g = new THREE.BoxGeometry(Math.max(0.12, d), 0.12, 0.08);
        g.rotateY((l.rotation * Math.PI) / 180);
        g.translate(l.x, z, -l.y);
        break;
      case "meuble":
      case "marche":
        g = new THREE.BoxGeometry(Math.max(0.1, t.longueur ?? d), 0.02, 0.04);
        g.rotateY((l.rotation * Math.PI) / 180);
        g.translate(l.x, z, -l.y);
        break;
      default: // plafond, encastré
        g = new THREE.CylinderGeometry(d / 2, d / 2, t.pose === "encastre" ? 0.01 : 0.06, 16);
        g.translate(l.x, z, -l.y);
    }
    res.push({ geo: peindre(g, couleur), cle, sel, cat: "luminaire", nom: `Luminaire · ${t.nom}`, aspect: { rugosite: 0.4, metal: 0.1 } });
    const ext = p.exterieur;
    // la lumière part un peu sous le luminaire
    const zl = t.pose === "sol" ? alt + 0.4 : t.pose === "poteau" ? z + 0.1 : z - 0.12;
    lumieres.push({ cle, niveauId, pos: new THREE.Vector3(l.x, zl, -l.y), couleur: couleurLumiere(p.temperature), intensite: p.flux, portee: Math.max(2.5, p.portee * 1.6), exterieur: ext, flux: p.flux });
  }
}

// ============================================================================
// Rampes
// ============================================================================

function rampes(projet: Projet, niveauId: string, res: MorceauV2[]) {
  const alt = altitudeNiveau(projet, niveauId);
  for (const r of projet.rampes.filter((x) => x.niveauId === niveauId)) {
    const sel: Selection = { famille: "rampes", id: r.id };
    const cle = `rampes:${r.id}`;
    const dx = r.fin.x - r.debut.x, dy = r.fin.y - r.debut.y;
    const L = Math.hypot(dx, dy);
    if (L < 0.1) continue;
    const nx = (-dy / L) * (r.largeur / 2), ny = (dx / L) * (r.largeur / 2);
    const a = { x: r.debut.x, y: r.debut.y, z: alt + r.zDebut }, b = { x: r.fin.x, y: r.fin.y, z: alt + r.zFin };
    // dalle inclinée de 15 cm (dessus en pente)
    const dalle = voile({ x: (a.x + b.x) / 2 - dx / 2, y: (a.y + b.y) / 2 - dy / 2, z: a.z }, { x: (a.x + b.x) / 2 + dx / 2, y: (a.y + b.y) / 2 + dy / 2, z: b.z }, -0.15, 0, r.largeur);
    res.push({ geo: peindre(dalle, "#c9c3b8"), cle, sel, cat: "dalle", nom: `Rampe ${r.type === "pmr" ? "PMR" : r.type}`, aspect: { rugosite: 0.9, metal: 0 } });
    try {
      const c = calculerRampe(projet, r);
      void c;
    } catch {
      /* calcul indicatif seulement */
    }
    if (r.gardeCorps) {
      for (const s of [1, -1]) {
        const pa = { x: a.x + s * nx, y: a.y + s * ny, z: a.z }, pb = { x: b.x + s * nx, y: b.y + s * ny, z: b.z };
        res.push({ geo: peindre(barre(V(pa, pa.z + 0.9), V(pb, pb.z + 0.9), 0.045), "#6b6f73"), cle, sel, cat: "gardecorps", nom: "Main courante de rampe", aspect: { rugosite: 0.4, metal: 0.6 } });
        const n = Math.max(1, Math.ceil(L / 1.5));
        for (let k = 0; k <= n; k++) {
          const p = { x: pa.x + ((pb.x - pa.x) * k) / n, y: pa.y + ((pb.y - pa.y) * k) / n, z: pa.z + ((pb.z - pa.z) * k) / n };
          res.push({ geo: peindre(barre(V(p, p.z), V(p, p.z + 0.9), 0.04), "#6b6f73"), cle, sel, cat: "gardecorps", nom: "Main courante de rampe", aspect: { rugosite: 0.4, metal: 0.6 } });
        }
      }
    }
  }
}

/** Tout ce qui appartient à un niveau (escaliers, garde-corps, luminaires, rampes) */
export function morceauxNiveauV2(projet: Projet, niveauId: string): { morceaux: MorceauV2[]; lumieres: LumiereScene[] } {
  const morceaux: MorceauV2[] = [];
  const lumieres: LumiereScene[] = [];
  escaliers(projet, niveauId, morceaux);
  gardeCorps(projet, niveauId, morceaux);
  luminaires(projet, niveauId, morceaux, lumieres);
  rampes(projet, niveauId, morceaux);
  return { morceaux, lumieres };
}

/** Trémies (ouvertures) à percer dans la dalle d'un niveau */
export function tremies3D(projet: Projet, niveauId: string): Point[][] {
  try {
    return tremiesDuNiveau(projet, niveauId).flatMap((t) => t.geo.tremie.map((p) => p.contour));
  } catch {
    return [];
  }
}

// ============================================================================
// Toitures (une par partie du bâtiment)
// ============================================================================

export type ToitNiveau = { niveauId: string; geos: THREE.BufferGeometry[]; zHaut: number };

export function toitures3D(projet: Projet, couleurDe: (couleur: string) => string): ToitNiveau[] {
  let parties: PartieToit[] = [];
  try {
    parties = calculerToitures(projet, projet.terrain?.voie);
  } catch {
    return [];
  }
  const parNiveau = new Map<string, ToitNiveau>();
  const maconnerie = couleurDe("#e8e4dc");
  for (const p of parties) {
    let tn = parNiveau.get(p.niveauId);
    if (!tn) parNiveau.set(p.niveauId, (tn = { niveauId: p.niveauId, geos: [], zHaut: 0 }));
    tn.zHaut = Math.max(tn.zHaut, p.zHaut);
    const couv = couleurDe(couvertureCat(p.couverture).couleur);
    if (p.forme === "terrasse") {
      // dalle de toiture (épaisseur) + acrotère
      const trous = p.versants[0]?.trous.map((t) => t.map((q) => ({ x: q.x, y: q.y }))) ?? [];
      tn.geos.push(peindre(prisme(p.bord, p.zArase, p.zArase + p.epaisseur, trous), couv));
      const hA = p.acrotere;
      for (const [a, b] of p.bordsAcrotere) tn.geos.push(peindre(voile({ ...a, z: p.zArase }, { ...b, z: p.zArase }, 0, p.epaisseur + hA, 0.2), maconnerie));
    } else {
      for (const v of p.versants) {
        if (v.pts.length < 3) continue;
        tn.geos.push(peindre(surface(v.pts, v.trous, 0.02), couv));
        // sous-face (dessous du débord, visible d'en bas)
        tn.geos.push(peindre(surface([...v.pts].reverse(), v.trous.map((t) => [...t].reverse()), -0.02), couleurDe("#d6d0c4")));
      }
      // pignons : maçonnerie sous les rives
      for (const pg of p.pignons) {
        const pos: number[] = [];
        for (let i = 0; i + 1 < pg.profil.length; i++) {
          const s0 = pg.profil[i], s1 = pg.profil[i + 1];
          const A = { x: pg.a.x + (pg.b.x - pg.a.x) * s0.t, y: pg.a.y + (pg.b.y - pg.a.y) * s0.t };
          const B = { x: pg.a.x + (pg.b.x - pg.a.x) * s1.t, y: pg.a.y + (pg.b.y - pg.a.y) * s1.t };
          if (s0.z <= p.zArase + 1e-3 && s1.z <= p.zArase + 1e-3) continue;
          const q = [[A.x, p.zArase, -A.y], [B.x, p.zArase, -B.y], [B.x, Math.max(p.zArase, s1.z), -B.y], [A.x, Math.max(p.zArase, s0.z), -A.y]];
          pos.push(...q[0], ...q[1], ...q[2], ...q[0], ...q[2], ...q[3]);
        }
        if (!pos.length) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        g.computeVertexNormals();
        tn.geos.push(peindre(g, maconnerie));
      }
      // vitrages verticaux des sheds
      for (const vt of p.verticales) tn.geos.push(peindre(voile({ ...vt.a, z: vt.z0 }, { ...vt.b, z: vt.z0 }, 0, vt.z1 - vt.z0, 0.03), couleurDe("#9fd3f0")));
    }
    // gouttières et descentes
    for (const gt of p.gouttieres) tn.geos.push(peindre(barre(V(gt.a, p.zEgout - 0.05), V(gt.b, p.zEgout - 0.05), 0.1, 0.08), couleurDe("#9aa3ab")));
    for (const ds of p.descentes) {
      const r = ds.diametre / 2000; // diamètre en mm
      const c = new THREE.CylinderGeometry(r, r, Math.max(0.5, p.zEgout), 8);
      c.translate(ds.p.x, p.zEgout / 2, -ds.p.y);
      tn.geos.push(peindre(c, couleurDe("#9aa3ab")));
    }
  }
  return [...parNiveau.values()];
}

// ============================================================================
// Terrain naturel (en pente) et talus
// ============================================================================

/** Terrain incliné (grille) si des altitudes sont saisies ; null sinon */
/** Altitude du terrain fini (plateforme autour du bâtiment, talus, puis terrain naturel) — aussi pour la parcelle V1.8 */
export function altitudeFinie(projet: Projet): (x: number, y: number) => number {
  const t0 = projet.terrain ?? {};
  const boite = boiteBatiment(projet);
  const t = terrainComplet(projet, boite);
  const R = regles(projet);
  const zPlate = -R.pentes.seuilExterieur;
  const bat = boite ? { x0: boite.min.x - 1, x1: boite.max.x + 1, y0: boite.min.y - 1, y1: boite.max.y + 1 } : null;
  const talus = Math.max(0.2, R.pentes.talusPente);
  return (x: number, y: number) => {
    const zn = altitudeTerrain(projet, t, { x, y });
    if (!bat) return zn;
    const dx = Math.max(bat.x0 - x, 0, x - bat.x1), dy = Math.max(bat.y0 - y, 0, y - bat.y1);
    const d = Math.hypot(dx, dy);
    if (d === 0) return zPlate;
    if ((t0 as { soutenement?: boolean }).soutenement) return zn;
    const zt = zPlate + Math.sign(zn - zPlate) * d * talus;
    return Math.abs(zn - zPlate) <= d * talus ? zn : zt;
  };
}

export function terrain3D(projet: Projet): { geo: THREE.BufferGeometry; murs: THREE.BufferGeometry[] } | null {
  const t0 = projet.terrain;
  if (!t0?.altitudes && t0?.altitudeTN === undefined) return null;
  const boite = boiteBatiment(projet);
  const t = terrainComplet(projet, boite);
  const n = 24;
  const pos: number[] = [];
  const col: number[] = [];
  let terr: ReturnType<typeof terrassement> | null = null;
  try {
    terr = terrassement(projet);
  } catch {
    terr = null;
  }
  // altitude du terrain fini : plateforme autour du bâtiment, talus, puis terrain naturel
  const R = regles(projet);
  const zPlate = -R.pentes.seuilExterieur;
  const bat = boite ? { x0: boite.min.x - 1, x1: boite.max.x + 1, y0: boite.min.y - 1, y1: boite.max.y + 1 } : null;
  const talus = Math.max(0.2, R.pentes.talusPente);
  const zFini = (x: number, y: number) => {
    const zn = altitudeTerrain(projet, t, { x, y });
    if (!bat) return zn;
    const dx = Math.max(bat.x0 - x, 0, x - bat.x1), dy = Math.max(bat.y0 - y, 0, y - bat.y1);
    const d = Math.hypot(dx, dy);
    if (d === 0) return zPlate;
    if (t0.soutenement) return zn;
    const zt = zPlate + Math.sign(zn - zPlate) * d * talus;
    return Math.abs(zn - zPlate) <= d * talus ? zn : zt;
  };
  const x0 = t.origine.x, y0 = t.origine.y;
  const pt = (i: number, j: number) => ({ x: x0 + (t.largeur * i) / n, y: y0 + (t.profondeur * j) / n });
  const herbe = new THREE.Color("#b9c4a4"), terre = new THREE.Color("#c8b08a");
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const q = [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)].map((p) => ({ ...p, z: zFini(p.x, p.y), zn: altitudeTerrain(projet, t, p) }));
      for (const k of [0, 1, 2, 0, 2, 3]) {
        pos.push(q[k].x, q[k].z - 0.01, -q[k].y);
        const c = Math.abs(q[k].z - q[k].zn) > 0.05 ? terre : herbe;
        col.push(c.r, c.g, c.b);
      }
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  // murs de soutènement simples autour de la plateforme
  const murs: THREE.BufferGeometry[] = [];
  if (t0.soutenement && bat && terr) {
    const coins = [{ x: bat.x0, y: bat.y0 }, { x: bat.x1, y: bat.y0 }, { x: bat.x1, y: bat.y1 }, { x: bat.x0, y: bat.y1 }];
    for (let k = 0; k < 4; k++) {
      const a = coins[k], b = coins[(k + 1) % 4];
      const za = altitudeTerrain(projet, t, a), zb = altitudeTerrain(projet, t, b);
      const zh = Math.max(za, zb, zPlate);
      if (zh - zPlate < R.pentes.hauteurSoutenementMin) continue;
      murs.push(peindre(voile({ ...a, z: zPlate - 0.3 }, { ...b, z: zPlate - 0.3 }, 0, zh - zPlate + 0.3, 0.2), "#bdb6aa"));
    }
  }
  return { geo, murs };
}

/** Nombre de lumières réelles selon la qualité (les autres sont simulées par un halo) */
export function lumieresReelles(projet: Projet, qualite: "basse" | "moyenne" | "haute"): number {
  const E = regles(projet).eclairage;
  return qualite === "basse" ? E.lumieresReellesBasse : qualite === "moyenne" ? E.lumieresReellesMoyenne : E.lumieresReellesHaute;
}
