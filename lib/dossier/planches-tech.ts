/**
 * planches-tech.ts — PLANCHES TECHNIQUES (INDICATIVES) ET DE FINITION
 * ===================================================================
 * Fondations, structure, électricité, plomberie, assainissement, revêtements, menuiseries
 * et détails constructifs types. Les planches techniques portent la mention « document indicatif ».
 */

import type { Point } from "../modele/schema";
import { directionMur, longueurMur, pointDansPolygone } from "../modele/geometrie";
import { trouverSol, revetementMural, typeFenetre, typePorte, melanger } from "../catalogue";
import { EP, Feuille, fmt, largeurTexte, type Motif } from "./dessin";
import { materiauStructure, nomMateriau, projetDuNiveau } from "./analyse";
import { bande, dessinerCotes, dessinerEtiquettesPieces, dessinerMobilier, dessinerMurs, dessinerOuvertures, dessinerPlanNiveau } from "./plan";
import { NOMS_ELEC, type GenreElec } from "./reseaux";
import { dessinerParcelle } from "./planches-archi";
import { repereDe } from "../vues/mesures";
import { blocTexte, legende, mettreEnPage, pageSimple, placer, titreDessin, type Brouillon, type Contexte } from "./contexte";

const VIOLET = "#7b3fa0", BLEU = "#1565c0", ROUGE = "#c62828", VERT = "#2e7d32", BRUN = "#6d4c41";

/** Mise en page d'un plan technique (bâtiment + marge), avec un panneau à droite */
function misePlan(ctx: Contexte, id: string, titre: string, categorie: "technique" | "finition", indicatif: boolean, panneau: number, marge = 1.5, extra?: Point[]) {
  let { min, max } = ctx.a.boite;
  min = { x: min.x - marge, y: min.y - marge };
  max = { x: max.x + marge, y: max.y + marge };
  for (const p of extra ?? []) {
    min = { x: Math.min(min.x, p.x - 1), y: Math.min(min.y, p.y - 1) };
    max = { x: Math.max(max.x, p.x + 1), y: Math.max(max.y, p.y + 1) };
  }
  const m = mettreEnPage(ctx, { id, titre, categorie, indicatif, w: max.x - min.x, h: max.y - min.y, echelles: [100, 50, 200], reserve: 14, reserveDroite: panneau, reserveBas: 12 });
  placer(m.f, min, max, m.zone.x, m.zone.y, m.zone.w - panneau, m.zone.h - 12);
  m.f.nordP(m.zone.x + 12, m.zone.y + 14, repereDe(ctx.a.projet).nord);
  titreDessin(m.f, m.zone.x + (m.zone.w - panneau) / 2, m.zone.y + m.zone.h - 3, titre, m.brouillon.echelle);
  m.f.echelleGraphiqueP(m.zone.x + 6, m.zone.y + m.zone.h - 8);
  return { ...m, xp: m.zone.x + m.zone.w - panneau + 4, wp: panneau - 6 };
}

// ============================================================================
// Fondations
// ============================================================================

export function plancheFondations(ctx: Contexte): Brouillon {
  const { a, st } = ctx;
  const m = misePlan(ctx, "fondations", "Plan de fondations", "technique", true, 118);
  const { f } = m;
  const pn = projetDuNiveau(a.projet, a.niveau0.id);
  const murs = new Map(pn.murs.map((w) => [w.id, w]));
  const polys = st.semelles.map((s) => {
    const w = murs.get(s.murId)!;
    return { s, pts: bande(w, -s.largeur / 2, longueurMur(w) + s.largeur / 2, -s.largeur / 2, s.largeur / 2) };
  });
  const isolees = st.poteaux.map((p) => ({ p, pts: [{ x: p.p.x - p.semelle / 2, y: p.p.y - p.semelle / 2 }, { x: p.p.x + p.semelle / 2, y: p.p.y - p.semelle / 2 }, { x: p.p.x + p.semelle / 2, y: p.p.y + p.semelle / 2 }, { x: p.p.x - p.semelle / 2, y: p.p.y + p.semelle / 2 }] }));
  for (const x of [...polys, ...isolees]) f.poly(x.pts, "structure", EP.fort, { col: "#3f464d" });
  for (const x of [...polys, ...isolees]) f.poly(x.pts, "structure", 0, { fond: "#f4ede2" });
  for (const x of [...polys, ...isolees]) f.hachures(x.pts, "beton", "#c9b79c");
  dessinerMurs(f, pn, {});
  for (const p of st.poteaux) {
    const q = f.P(p.p), s = Math.max(1.2, p.a * f.k);
    f.rectP(q.x - s / 2, q.y - s / 2, s, s, "structure", EP.fin, { fond: "#111111" });
  }
  // repères des semelles (une étiquette par mur, au milieu, côté extérieur)
  const vus = new Set<string>();
  for (const { s } of polys) {
    const w = murs.get(s.murId)!;
    const L = longueurMur(w);
    if (L < 1.2) continue;
    const u = directionMur(w);
    const mid = { x: (w.debut.x + w.fin.x) / 2 - u.y * (s.largeur / 2 + 0.35), y: (w.debut.y + w.fin.y) / 2 + u.x * (s.largeur / 2 + 0.35) };
    const rot = Math.abs(u.x) >= Math.abs(u.y) ? 0 : 90;
    f.texte(mid, s.repere, 2.2, { ali: "c", rot, gras: true, halo: true, id: `fond-${s.murId}`, col: "#5d4a2e" });
    vus.add(s.repere);
  }
  for (const { p } of isolees) {
    const q = f.P(p.p);
    f.texteP(q.x + 1.6, q.y - 1.6, p.repere, 1.7, { halo: true, id: `fond-${p.repere}` });
  }
  dessinerCotes(f, pn, { cotes: "ensemble", axes: true, complet: a.projet, prefixe: "fond-" });
  // tableau des semelles
  const lignes = [["Repère", "Type", "B (m)", "H (m)", "Long. (m)", "Béton (m³)"]];
  const groupes = new Map<string, { B: number; H: number; L: number; porteur: boolean }>();
  for (const s of st.semelles) {
    const g = groupes.get(s.repere) ?? { B: s.largeur, H: s.hauteur, L: 0, porteur: s.porteur };
    g.L += Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
    groupes.set(s.repere, g);
  }
  for (const [rep, g] of groupes) lignes.push([rep, g.porteur ? "Filante (mur porteur)" : "Filante (cloison)", fmt(g.B), fmt(g.H), fmt(g.L), fmt(g.B * g.H * g.L, 3)]);
  const parA = new Map<number, number>();
  for (const p of st.poteaux) parA.set(p.semelle, (parA.get(p.semelle) ?? 0) + 1);
  for (const [A, n] of parA) lignes.push([`SI ×${n}`, "Isolée sous poteau", `${fmt(A)} × ${fmt(A)}`, "0,30", "—", fmt(A * A * 0.3 * n, 3)]);
  const ht = f.tableauP(m.xp, m.zone.y + 4, [16, 34, 18, 12, 18, 16], lignes, { titre: "Semelles (prédimensionnement)", h: 2.0 });
  m.brouillon.tableaux.push({ nom: "Semelles", lignes });
  let y = m.zone.y + 10 + ht;
  for (const t of [
    `Béton ${st.beton} dosé à 350 kg/m³ ; aciers : ${st.armatures.semelles}.`,
    `Contrainte du sol retenue : ${fmt(st.sigma / 100)} bar (${st.sourceSigma}).`,
    ...st.hypotheses.slice(1),
    "Les semelles isolées sont coulées avec les semelles filantes. Prévoir les attentes des poteaux (4 HA10) dans les semelles.",
  ])
    y += 1 + blocTexte(f, m.xp, y, m.wp, "• " + t, 1.95);
  // coupe type sur semelle
  const s0 = st.semelles.find((s) => s.porteur) ?? st.semelles[0];
  if (s0 && y < m.zone.y + m.zone.h - 60) {
    const e = 0.2;
    const fd = new Feuille();
    fd.vue = { echelle: 25, ox: 0, oy: 0 };
    const tn = a.alti.tn, fond = tn - st.profondeur;
    placer(fd, { x: -0.6, y: fond - 0.1 }, { x: 0.6, y: 0.3 }, m.xp, y + 6, 50, Math.min(48, m.zone.y + m.zone.h - y - 16));
    const R = (x1: number, x2: number, y1: number, y2: number) => [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }];
    const blocs: [Point[], Motif][] = [
      [R(-s0.largeur / 2 - 0.05, s0.largeur / 2 + 0.05, fond - 0.05, fond), "beton-maigre"],
      [R(-s0.largeur / 2, s0.largeur / 2, fond, fond + s0.hauteur), "beton"],
      [R(-e / 2, e / 2, fond + s0.hauteur, -0.2), "maconnerie"],
      [R(-e / 2, e / 2, -0.2, 0), "beton"],
      [R(-e / 2, e / 2, 0, 0.3), "maconnerie"],
    ];
    for (const [pts, mo] of blocs) {
      fd.poly(pts, "structure", EP.moyen);
      fd.hachures(pts, mo);
    }
    fd.ligne({ x: -0.6, y: tn }, { x: -e / 2, y: tn }, "terrain", EP.fort);
    fd.ligne({ x: e / 2, y: tn }, { x: 0.6, y: tn }, "terrain", EP.fort);
    fd.cote({ x: -s0.largeur / 2, y: fond }, { x: s0.largeur / 2, y: fond }, -5, { h: 1.8 });
    fd.cote({ x: s0.largeur / 2, y: fond }, { x: s0.largeur / 2, y: fond + s0.hauteur }, -4, { h: 1.6 });
    fd.cote({ x: 0.55, y: fond }, { x: 0.55, y: tn }, -2, { h: 1.6 });
    for (const p of fd.prims) f.prims.push(p);
    f.texteP(m.xp, y + 4, `Coupe type ${s0.repere} (1/25)`, 2.1, { gras: true });
  }
  m.brouillon.remarques.push("Prédimensionnement indicatif (charges forfaitaires) : à vérifier par un ingénieur structure.");
  return m.brouillon;
}

// ============================================================================
// Structure
// ============================================================================

export function plancheStructure(ctx: Contexte): Brouillon {
  const { a, st, toit } = ctx;
  const m = misePlan(ctx, "structure", "Plan de structure", "technique", true, 120);
  const { f } = m;
  const pn = projetDuNiveau(a.projet, a.niveau0.id);
  if (st.dalleToiture) {
    const b = toit.murs;
    const pts = [{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }, { x: b.x1, y: b.y1 }, { x: b.x0, y: b.y1 }];
    f.hachures(pts, "beton", "#e0d4ef");
    const c = f.P({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
    f.texteP(c.x, c.y - 6, `D1 — dalle BA ${Math.round(st.dalleToiture * 100)} cm (au-dessus)`, 2.2, { ali: "c", gras: true, halo: true, col: VIOLET, id: "struct-dalle" });
  }
  dessinerMurs(f, pn, { fond: true });
  dessinerOuvertures(f, pn, null, { fond: true });
  // chaînages hauts sur l'axe des murs porteurs
  for (const p of st.poutres.filter((x) => x.genre === "chainage")) {
    f.ligne(p.a, p.b, "structure", EP.fort, "mixte", VIOLET);
    const w = pn.murs.find((x) => x.id === p.murId);
    if (!w || longueurMur(w) < 1.5) continue;
    const u = directionMur(w);
    const mid = { x: (p.a.x + p.b.x) / 2 + u.y * (w.epaisseur / 2 + 0.3), y: (p.a.y + p.b.y) / 2 - u.x * (w.epaisseur / 2 + 0.3) };
    f.texte(mid, `${p.repere} ${p.section}`, 1.9, { ali: "c", rot: Math.abs(u.x) >= Math.abs(u.y) ? 0 : 90, col: VIOLET, halo: true, id: `struct-${p.repere}` });
  }
  // linteaux
  for (const l of st.linteaux) {
    const w = pn.murs.find((x) => x.id === l.murId);
    if (!w) continue;
    const u = directionMur(w);
    const d = -(w.epaisseur / 2 + 0.12);
    const A = { x: l.a.x - u.y * d, y: l.a.y + u.x * d }, B = { x: l.b.x - u.y * d, y: l.b.y + u.x * d };
    f.ligne(A, B, "structure", EP.tresFort, undefined, ROUGE);
    const mid = f.P({ x: (A.x + B.x) / 2 - u.y * -0.25, y: (A.y + B.y) / 2 + u.x * -0.25 });
    f.texteP(mid.x, mid.y + 0.8, l.repere, 1.8, { ali: "c", col: ROUGE, gras: true, halo: true, id: `struct-${l.ouvertureId}` });
  }
  for (const p of st.poteaux) {
    const q = f.P(p.p);
    const s = Math.max(1.4, p.a * f.k);
    f.rectP(q.x - s / 2, q.y - s / 2, s, s, "structure", EP.fin, { fond: "#111111" });
    f.texteP(q.x + s / 2 + 0.6, q.y - s / 2 - 0.5, p.repere, 1.8, { gras: true, halo: true, id: `struct-${p.repere}` });
  }
  dessinerCotes(f, pn, { cotes: "ensemble", axes: true, complet: a.projet, prefixe: "struct-" });
  // nomenclature
  const H = a.alti.hautMurs;
  const lignes = [["Repère", "Élément", "Section (cm)", "Armatures", "Quantité"]];
  const secP = [...new Set(st.poteaux.map((p) => `${Math.round(p.a * 100)}×${Math.round(p.b * 100)}`))].join(", ");
  if (st.poteaux.length) lignes.push([`P1 à P${st.poteaux.length}`, "Poteaux (chaînages verticaux)", secP, st.armatures.poteaux, `${st.poteaux.length} × ${fmt(H)} m`]);
  const ch = st.poutres.filter((p) => p.genre === "chainage");
  const lch = ch.reduce((s, p) => s + Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y), 0);
  if (ch.length) lignes.push([`PO1 à PO${ch.length}`, "Chaînages hauts / poutres", [...new Set(ch.map((p) => p.section))].join(", "), st.armatures.chainages, `${fmt(lch, 1)} ml`]);
  const lg = st.poutres.filter((p) => p.genre === "longrine").reduce((s, p) => s + Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y), 0);
  lignes.push(["LG", "Longrines (chaînage bas)", "e × 20", st.armatures.chainages, `${fmt(lg, 1)} ml`]);
  const parRep = new Map<string, { L: number; sec: string; n: number }>();
  for (const l of st.linteaux) {
    const g = parRep.get(l.repere) ?? { L: l.longueur, sec: l.section, n: 0 };
    g.n++;
    parRep.set(l.repere, g);
  }
  for (const [rep, g] of parRep) lignes.push([rep, `Linteau L = ${fmt(g.L)} m`, g.sec, st.armatures.linteaux, `${g.n}`]);
  if (st.dalleToiture) lignes.push(["D1", "Dalle de toiture", `ép. ${Math.round(st.dalleToiture * 100)}`, "nappe inf. HA10 / 15 cm, sup. HA8 / 20 cm", `${fmt(toit.surfaceProjetee, 1)} m²`]);
  lignes.push(["DA", "Dallage sur hérisson", `ép. ${Math.round(st.dallage * 100)}`, st.armatures.dallage, `${fmt(ctx.metre.surfaces.parNiveau[0]?.sdp ?? 0, 1)} m²`]);
  const ht = f.tableauP(m.xp, m.zone.y + 4, [17, 33, 17, 33, 16], lignes.slice(0, 40), { titre: "Nomenclature (indicative)", h: 1.9, alignement: ["g", "g", "c", "g", "d"] });
  m.brouillon.tableaux.push({ nom: "Nomenclature de structure", lignes });
  let y = m.zone.y + 10 + ht;
  for (const t of [`Béton ${st.beton}, enrobage 3 cm (2,5 cm à l'intérieur).`, "Poteaux aux angles, jonctions et au plus tous les 4 m, hors ouvertures.", "Linteaux : appui de 20 cm de chaque côté de l'ouverture.", "Ancrer les chaînages verticaux dans les semelles et les chaînages hauts."])
    y += 1 + blocTexte(f, m.xp, y, m.wp, "• " + t, 1.95);
  legende(f, m.xp, y + 4, "Légende", [
    { libelle: "Poteau (chaînage vertical)", symbole: (x, yy) => f.rectP(x - 1, yy - 1, 2, 2, "structure", EP.fin, { fond: "#111111" }) },
    { libelle: "Chaînage haut / poutre", symbole: (x, yy) => f.ligneP(x - 4, yy, x + 4, yy, "structure", EP.fort, "mixte", VIOLET) },
    { libelle: "Linteau", symbole: (x, yy) => f.ligneP(x - 4, yy, x + 4, yy, "structure", EP.tresFort, undefined, ROUGE) },
  ], m.wp);
  return m.brouillon;
}

// ============================================================================
// Électricité
// ============================================================================

/** Symbole électrique (coordonnées papier, n = direction vers la pièce) */
export function symboleElec(f: Feuille, g: GenreElec, x: number, y: number, n: Point = { x: 0, y: 1 }, libelle?: string) {
  // n est donné dans le repère du modèle (y vers le nord) : sur le papier, y vers le bas
  const nx = n.x, ny = -n.y;
  const c = "reseaux" as const;
  const col = "#0d47a1";
  switch (g) {
    case "pl":
    case "applique": {
      const r = 1.5;
      f.cercleP(x, y, r, c, EP.fin, { fond: "#ffffff", col });
      const d = r * 0.7;
      f.ligneP(x - d, y - d, x + d, y + d, c, EP.fin, undefined, col);
      f.ligneP(x - d, y + d, x + d, y - d, c, EP.fin, undefined, col);
      if (g === "applique") f.ligneP(x - nx * r, y - ny * r, x - nx * (r + 1.5), y - ny * (r + 1.5), c, EP.moyen, undefined, col);
      break;
    }
    case "reglette":
      f.rectP(x - 2.5, y - 0.7, 5, 1.4, c, EP.fin, { fond: "#ffffff", col });
      break;
    case "inter":
    case "va-et-vient": {
      f.cercleP(x, y, 0.8, c, EP.fin, { fond: col, col });
      // tige oblique (vers la pièce, tournée de 45°)
      const tx = nx * 0.7 - ny * 0.7, ty = ny * 0.7 + nx * 0.7;
      f.ligneP(x, y, x + tx * 2.6, y + ty * 2.6, c, EP.fin, undefined, col);
      f.ligneP(x + tx * 2.6, y + ty * 2.6, x + tx * 2.6 + ty * 0.9, y + ty * 2.6 - tx * 0.9, c, EP.fin, undefined, col);
      if (g === "va-et-vient") f.ligneP(x, y, x - tx * 2.6, y - ty * 2.6, c, EP.fin, undefined, col);
      break;
    }
    case "prise":
    case "prise-spe": {
      // demi-cercle ouvert vers le mur
      const pts: Point[] = [];
      const a0 = Math.atan2(ny, nx);
      for (let i = 0; i <= 10; i++) {
        const a = a0 - Math.PI / 2 + (Math.PI * i) / 10;
        pts.push({ x: x + Math.cos(a) * 1.5, y: y + Math.sin(a) * 1.5 });
      }
      f.polyP(pts, c, EP.fin, { ferme: g === "prise-spe", fond: g === "prise-spe" ? col : undefined, col });
      f.ligneP(x - ny * 1.5, y + nx * 1.5, x + ny * 1.5, y - nx * 1.5, c, EP.fin, undefined, col);
      f.ligneP(x - nx * 1.6, y - ny * 1.6, x, y, c, EP.fin, undefined, col);
      if (libelle) f.texteP(x + nx * 2.4, y + ny * 2.4 + 0.6, libelle, 1.5, { ali: "c", col, halo: true });
      break;
    }
    case "clim":
      f.rectP(x - 2, y - 1.2, 4, 2.4, c, EP.fin, { fond: "#ffffff", col });
      f.texteP(x, y + 0.7, "CL", 1.6, { ali: "c", gras: true, col });
      break;
    case "tableau":
      f.rectP(x - 2.5, y - 1.5, 5, 3, c, EP.moyen, { fond: "#0d47a1", col });
      f.texteP(x, y + 0.7, "TE", 1.7, { ali: "c", gras: true, col: "#ffffff" });
      break;
    case "tv":
      f.polyP([{ x, y: y - 1.6 }, { x: x + 1.6, y: y + 1.2 }, { x: x - 1.6, y: y + 1.2 }], c, EP.fin, { fond: "#ffffff", col });
      f.texteP(x, y + 0.9, "TV", 1.1, { ali: "c", gras: true, col });
      break;
    case "sonnette":
      f.cercleP(x, y, 1, c, EP.fin, { fond: "#ffffff", col });
      f.cercleP(x, y, 0.35, c, EP.fin, { fond: col, col });
      break;
  }
}

export function plancheElectricite(ctx: Contexte, niveauId = ctx.a.niveau0.id): Brouillon {
  const { a } = ctx;
  // V2 : un plan électrique par niveau (les points sans niveau sont au rez-de-chaussée)
  const rdc = niveauId === a.niveau0.id;
  const duNiveau = (id?: string) => (id ? id === niveauId : rdc);
  const nomNiv = a.niveaux.length > 1 ? ` — ${a.niveaux.find((n) => n.id === niveauId)?.nom ?? ""}` : "";
  const tous = ctx.elec;
  const points = tous.points.filter((p) => duNiveau(p.niveauId));
  const resume = { ...tous.resume };
  for (const g of Object.keys(resume) as GenreElec[]) resume[g] = points.filter((p) => p.genre === g).length;
  const elec = { ...tous, points, liaisons: tous.liaisons.filter((l) => duNiveau(l.niveauId)), resume };
  const m = misePlan(ctx, rdc ? "electricite" : `electricite-${niveauId}`, `Plan électrique${nomNiv}`, "technique", true, 112);
  const { f } = m;
  const pn = projetDuNiveau(a.meuble, niveauId);
  dessinerMurs(f, pn, { fond: true });
  dessinerOuvertures(f, pn, null, { fond: true });
  dessinerEtiquettesPieces(f, pn, a, { pieces: "nom", prefixe: "elec-" });
  for (const l of elec.liaisons) {
    const A = f.P(l.a), B = f.P(l.b);
    // liaison en arc léger (convention des schémas d'implantation)
    const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
    const dx = B.x - A.x, dy = B.y - A.y;
    const c = { x: mx - dy * 0.15, y: my + dx * 0.15 };
    const pts: Point[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      pts.push({ x: (1 - t) * (1 - t) * A.x + 2 * (1 - t) * t * c.x + t * t * B.x, y: (1 - t) * (1 - t) * A.y + 2 * (1 - t) * t * c.y + t * t * B.y });
    }
    f.polyP(pts, "reseaux", EP.tresFin, { ferme: false, st: "tirets", col: "#0d47a1" });
  }
  for (const p of elec.points) {
    const q = f.P(p.p);
    symboleElec(f, p.genre, q.x, q.y, p.n, p.genre === "prise-spe" ? p.libelle?.replace(/^.* (\d+ A)$/, "$1") : undefined);
  }
  // légende avec quantités
  const genres = (Object.keys(NOMS_ELEC) as GenreElec[]).filter((g) => elec.resume[g] > 0);
  const lignes = [["Désignation", "Qté"], ...genres.map((g) => [NOMS_ELEC[g], String(elec.resume[g])])];
  m.brouillon.tableaux.push({ nom: "Équipements électriques", lignes });
  let y = m.zone.y + 4;
  y += legende(
    f,
    m.xp,
    y + 3,
    "Légende et quantités",
    genres.map((g) => ({ libelle: `${NOMS_ELEC[g]} — ${elec.resume[g]}`, symbole: (x: number, yy: number) => symboleElec(f, g, x, yy, { x: 0, y: 1 }) })),
    m.wp,
  );
  f.texteP(m.xp, y + 6, "Circuits (NF C 15-100, à adapter)", 2.4, { gras: true });
  y += 9;
  for (const c of elec.circuits) y += 0.8 + blocTexte(f, m.xp, y, m.wp, "• " + c, 1.9);
  blocTexte(f, m.xp, y + 3, m.wp, "Hauteurs indicatives : interrupteurs 1,10 m, prises 0,30 m (1,10 m au-dessus du plan de travail), prises de salle d'eau hors volumes de sécurité.", 1.9, { col: "#5f6b76" });
  return m.brouillon;
}

// ============================================================================
// Plomberie
// ============================================================================

const COULEURS_EAU = { EF: BLEU, EC: ROUGE, EU: VERT, EV: BRUN } as const;

export function planchePlomberie(ctx: Contexte): Brouillon {
  const { a, plomb } = ctx;
  const m = misePlan(ctx, "plomberie", "Plan de plomberie", "technique", true, 108, 1.5, [plomb.compteur]);
  const { f } = m;
  const pn = projetDuNiveau(a.meuble, a.niveau0.id);
  dessinerMurs(f, pn, { fond: true });
  dessinerOuvertures(f, pn, null, { fond: true });
  dessinerEtiquettesPieces(f, pn, a, { pieces: "nom", prefixe: "plomb-" });
  const sanitaires = { ...pn, mobilier: pn.mobilier.filter((x) => plomb.appareils.some((p) => p.id === x.id)) };
  dessinerMobilier(f, sanitaires);
  const etiquettes = new Set<string>();
  plomb.canalisations.forEach((c, i) => {
    const decal = c.genre === "EC" ? 0.06 : c.genre === "EU" ? -0.05 : c.genre === "EV" ? -0.1 : 0;
    const pts = c.pts.map((p) => ({ x: p.x + decal, y: p.y + decal }));
    f.poly(pts, "reseaux", c.genre === "EV" ? EP.fort : EP.moyen, { ferme: false, st: c.genre === "EU" || c.genre === "EV" ? "tirets" : undefined, col: COULEURS_EAU[c.genre] });
    // étiquette du diamètre sur le plus long segment (une fois par genre + diamètre + destination)
    let best = 0, Lmax = 0;
    for (let k = 1; k < pts.length; k++) {
      const L = Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
      if (L > Lmax) {
        Lmax = L;
        best = k;
      }
    }
    const cle = `${c.genre}|${c.diametre}|${Math.round(pts[pts.length - 1].x)}|${Math.round(pts[pts.length - 1].y)}`;
    if (Lmax < 0.8 || etiquettes.has(cle)) return;
    etiquettes.add(cle);
    const A = f.P(pts[best - 1]), B = f.P(pts[best]);
    const horiz = Math.abs(A.y - B.y) < Math.abs(A.x - B.x);
    f.texteP((A.x + B.x) / 2, (A.y + B.y) / 2 - (horiz ? 0.8 : 0), `${c.genre} ${c.diametre}`, 1.5, { ali: "c", rot: horiz ? 0 : 90, col: COULEURS_EAU[c.genre], halo: true, id: `plomb-c${i}` });
  });
  // compteur, nourrice, chauffe-eau, regards
  const C = f.P(plomb.compteur);
  f.rectP(C.x - 1.8, C.y - 1.8, 3.6, 3.6, "reseaux", EP.moyen, { fond: "#ffffff", col: BLEU });
  f.texteP(C.x, C.y + 0.8, "C", 2, { ali: "c", gras: true, col: BLEU });
  f.texteP(C.x + 3, C.y + 0.8, "Compteur d'eau (limite de propriété)", 1.8, { col: BLEU, halo: true, id: "plomb-compteur" });
  const N = f.P(plomb.nourrice);
  f.rectP(N.x - 2, N.y - 1, 4, 2, "reseaux", EP.moyen, { fond: BLEU, col: BLEU });
  f.texteP(N.x + 2.6, N.y - 1.4, "Nourrice + vanne d'arrêt", 1.7, { col: BLEU, halo: true, id: "plomb-nourrice" });
  if (plomb.chauffeEau) {
    const E = f.P(plomb.chauffeEau);
    f.cercleP(E.x, E.y, 1.8, "reseaux", EP.moyen, { fond: "#ffffff", col: ROUGE });
    f.texteP(E.x, E.y + 0.7, "CE", 1.6, { ali: "c", gras: true, col: ROUGE });
  }
  for (const r of plomb.regards) {
    const q = f.P(r), s = Math.max(2, 0.4 * f.k);
    f.rectP(q.x - s / 2, q.y - s / 2, s, s, "reseaux", EP.moyen, { fond: "#ffffff", col: BRUN });
    f.ligneP(q.x - s / 2, q.y - s / 2, q.x + s / 2, q.y + s / 2, "reseaux", EP.tresFin, undefined, BRUN);
  }
  // tableau des appareils
  const noms: Record<string, [string, string, string]> = {
    wc: ["WC", "EF PER Ø12", "EV PVC Ø100"],
    lavabo: ["Lavabo / vasque", "EF + EC PER Ø16", "EU PVC Ø40"],
    douche: ["Douche", "EF + EC PER Ø16", "EU PVC Ø50"],
    baignoire: ["Baignoire", "EF + EC PER Ø16", "EU PVC Ø50"],
    evier: ["Évier", "EF + EC PER Ø16", "EU PVC Ø50"],
    "lave-linge": ["Lave-linge", "EF PER Ø16", "EU PVC Ø40"],
  };
  const parGenre = new Map<string, number>();
  for (const ap of plomb.appareils) parGenre.set(ap.genre, (parGenre.get(ap.genre) ?? 0) + 1);
  const lignes = [["Appareil", "Qté", "Alimentation", "Évacuation"], ...[...parGenre].map(([g, n]) => [noms[g]?.[0] ?? g, String(n), noms[g]?.[1] ?? "", noms[g]?.[2] ?? ""])];
  const ht = f.tableauP(m.xp, m.zone.y + 4, [28, 10, 30, 32], lignes, { titre: "Appareils sanitaires", h: 1.9 });
  m.brouillon.tableaux.push({ nom: "Appareils sanitaires", lignes });
  let y = m.zone.y + 10 + ht;
  y += legende(f, m.xp, y + 3, "Légende", [
    { libelle: "EF — eau froide (PEHD Ø25 jusqu'à la nourrice, puis PER)", symbole: (x, yy) => f.ligneP(x - 4, yy, x + 4, yy, "reseaux", EP.moyen, undefined, BLEU) },
    { libelle: "EC — eau chaude (PER Ø16 depuis le chauffe-eau)", symbole: (x, yy) => f.ligneP(x - 4, yy, x + 4, yy, "reseaux", EP.moyen, undefined, ROUGE) },
    { libelle: "EU — eaux usées (lavabo, douche, évier)", symbole: (x, yy) => f.ligneP(x - 4, yy, x + 4, yy, "reseaux", EP.moyen, "tirets", VERT) },
    { libelle: "EV — eaux vannes (WC)", symbole: (x, yy) => f.ligneP(x - 4, yy, x + 4, yy, "reseaux", EP.fort, "tirets", BRUN) },
    { libelle: "Regard de visite 40 × 40", symbole: (x, yy) => f.rectP(x - 1.2, yy - 1.2, 2.4, 2.4, "reseaux", EP.moyen, { col: BRUN }) },
    { libelle: "CE — chauffe-eau électrique 100 L", symbole: (x, yy) => f.cercleP(x, yy, 1.3, "reseaux", EP.moyen, { col: ROUGE }) },
  ], m.wp);
  blocTexte(f, m.xp, y + 6, m.wp, "Distribution en pieuvre depuis la nourrice (une alimentation par appareil, sans raccord en dalle). Évacuations en PVC avec pente de 1 à 2 %, siphon à chaque appareil, ventilation primaire Ø100 en toiture.", 1.9, { col: "#5f6b76" });
  return m.brouillon;
}

// ============================================================================
// Assainissement
// ============================================================================

export function plancheAssainissement(ctx: Contexte): Brouillon {
  const { a, ass, plomb } = ctx;
  const T = a.terrain;
  const o = T.origine;
  const m = mettreEnPage(ctx, { id: "assainissement", titre: "Plan d'assainissement", categorie: "technique", indicatif: true, w: T.largeur + 10, h: T.profondeur + 10, echelles: [100, 200, 500], reserve: 8, reserveDroite: 108, reserveBas: 12 });
  const { f, zone } = m;
  placer(f, { x: o.x - 5, y: o.y - 5 }, { x: o.x + T.largeur + 5, y: o.y + T.profondeur + 5 }, zone.x, zone.y, zone.w - 108, zone.h - 12);
  dessinerParcelle(f, ctx, {});
  const pn = projetDuNiveau(a.meuble, a.niveau0.id);
  dessinerMurs(f, pn, { fond: true });
  dessinerEtiquettesPieces(f, pn, a, { pieces: "nom", prefixe: "ass-" });
  // sorties des eaux usées et vannes
  for (const c of plomb.canalisations.filter((x) => x.genre === "EU" || x.genre === "EV")) f.poly(c.pts, "reseaux", EP.fin, { ferme: false, st: "tirets", col: c.genre === "EV" ? BRUN : VERT });
  for (const c of ass.collecteurs) {
    f.poly(c.pts, "reseaux", EP.fort, { ferme: false, col: BRUN });
    if (c.pts.length >= 2) {
      const A = f.P(c.pts[0]), B = f.P(c.pts[1]);
      if (Math.hypot(B.x - A.x, B.y - A.y) > 12) {
        const horiz = Math.abs(A.y - B.y) < Math.abs(A.x - B.x);
        f.texteP((A.x + B.x) / 2, (A.y + B.y) / 2 - 1, c.diametre, 1.6, { ali: "c", rot: horiz ? 0 : 90, col: BRUN, halo: true, id: `ass-col-${Math.round(A.x)}-${Math.round(A.y)}` });
      }
    }
  }
  for (const r of ass.regards) {
    const q = f.P(r), s = Math.max(2, 0.5 * f.k);
    f.rectP(q.x - s / 2, q.y - s / 2, s, s, "reseaux", EP.moyen, { fond: "#ffffff", col: BRUN });
    f.ligneP(q.x - s / 2, q.y - s / 2, q.x + s / 2, q.y + s / 2, "reseaux", EP.tresFin, undefined, BRUN);
  }
  const lignes = [["Ouvrage", "Dimensions", "Observations"]];
  if (ass.fosse) {
    const F = ass.fosse;
    const u = F.u, v = { x: -u.y, y: u.x };
    const c = (s: number, t: number) => ({ x: F.centre.x + u.x * s + v.x * t, y: F.centre.y + u.y * s + v.y * t });
    const pts = [c(-F.L / 2, -F.l / 2), c(F.L / 2, -F.l / 2), c(F.L / 2, F.l / 2), c(-F.L / 2, F.l / 2)];
    f.poly(pts, "reseaux", EP.fort, { fond: "#efe7df", col: BRUN });
    f.ligne(c(F.L / 6, -F.l / 2), c(F.L / 6, F.l / 2), "reseaux", EP.moyen, undefined, BRUN);
    const q = f.P(F.centre);
    f.texteP(q.x, q.y - 0.5, "FOSSE SEPTIQUE", 2, { ali: "c", gras: true, col: BRUN, halo: true, id: "ass-fosse" });
    f.texteP(q.x, q.y + 2.4, `${F.volume} m³`, 1.9, { ali: "c", col: BRUN, halo: true, id: "ass-fosse" });
    lignes.push(["Fosse septique toutes eaux", `${fmt(F.L)} × ${fmt(F.l)} × ${fmt(F.h)} m utiles (${F.volume} m³)`, "2 compartiments (2/3 – 1/3), ventilée"]);
  }
  if (ass.puisard) {
    const P = ass.puisard;
    const q = f.P(P.centre), r = (P.diametre / 2) * f.k;
    f.cercleP(q.x, q.y, r, "reseaux", EP.fort, { fond: "#f3efe9", col: BRUN });
    f.cercleP(q.x, q.y, r * 0.7, "reseaux", EP.tresFin, { col: BRUN, st: "tirets" });
    f.texteP(q.x, q.y + r + 3, `Puisard Ø${fmt(P.diametre)} m`, 1.9, { ali: "c", col: BRUN, gras: true, halo: true, id: "ass-puisard" });
    lignes.push(["Puisard", `Ø ${fmt(P.diametre)} m, profondeur ${fmt(P.profondeur)} m`, "Parois ajourées, fond en graviers"]);
  }
  if (ass.epandage) {
    for (const l of ass.epandage.lignes) {
      f.ligne(l.a, l.b, "reseaux", EP.fort, "tirets", BRUN);
    }
    lignes.push(["Tranchées d'épandage", `${fmt(ass.epandage.longueur, 0)} ml au total`, "Largeur 0,50 m, profondeur 0,70 m"]);
  }
  if (ass.branchement) {
    const q = f.P(ass.branchement);
    f.rectP(q.x - 1.8, q.y - 1.8, 3.6, 3.6, "reseaux", EP.fort, { fond: BRUN, col: BRUN });
    f.texteP(q.x + 3, q.y, "Boîte de branchement au réseau", 1.9, { col: BRUN, halo: true, id: "ass-branchement" });
    lignes.push(["Branchement", "Boîte 40 × 40, PVC Ø125", "Accord du gestionnaire du réseau"]);
  }
  lignes.push(["Regards", `${ass.regards.length} regards 40 × 40`, "Aux sorties et changements de direction"]);
  lignes.push(["Collecteurs", "PVC Ø100, pente 2 %", "Enterrés à 0,40 m minimum"]);
  f.nordP(zone.x + 12, zone.y + 14, repereDe(a.projet).nord);
  titreDessin(f, zone.x + (zone.w - 108) / 2, zone.y + zone.h - 3, "Plan d'assainissement", m.brouillon.echelle);
  f.echelleGraphiqueP(zone.x + 6, zone.y + zone.h - 8);
  const xp = zone.x + zone.w - 104;
  const ht = f.tableauP(xp, zone.y + 4, [30, 38, 34], lignes, { titre: "Ouvrages (dimensionnement indicatif)", h: 1.9, alignement: ["g", "g", "g"] });
  m.brouillon.tableaux.push({ nom: "Assainissement", lignes });
  let y = zone.y + 10 + ht;
  y += blocTexte(f, xp, y, 100, `Mode retenu : ${ass.mode === "reseau" ? "raccordement au réseau public" : ass.mode === "fosse-puisard" ? "fosse septique et puisard" : "fosse septique et épandage"} · ${ass.pieces} pièce(s) principale(s) · ${ass.occupants} occupant(s).`, 2.0, { gras: true });
  for (const n of ass.notes) y += 1 + blocTexte(f, xp, y, 100, "• " + n, 1.95);
  return m.brouillon;
}

// ============================================================================
// Revêtements
// ============================================================================

export function plancheRevetements(ctx: Contexte): Brouillon {
  const { a, toit } = ctx;
  const m = misePlan(ctx, "revetements", "Plan des revêtements", "finition", false, 150);
  const { f } = m;
  const pn = projetDuNiveau(a.projet, a.niveau0.id);
  const codes = new Map<string, { code: string; nom: string; couleur: string }>();
  const remp = new Map<string, string>();
  for (const p of pn.pieces) {
    const sol = trouverSol(p.materiauSol);
    const cle = sol?.id ?? p.materiauSol;
    if (!codes.has(cle)) codes.set(cle, { code: `S${codes.size + 1}`, nom: sol?.nom ?? p.materiauSol, couleur: melanger("#ffffff", sol?.couleur ?? "#d9d2c3", 0.45) });
    remp.set(p.id, codes.get(cle)!.couleur);
  }
  dessinerPlanNiveau(f, pn, a, { cotes: "aucune", pieces: "nom", remplissages: remp, prefixe: "rev-" });
  for (const p of pn.pieces) {
    const sol = trouverSol(p.materiauSol);
    const c = codes.get(sol?.id ?? p.materiauSol)!;
    const xs = p.contour.map((q) => q.x), ys = p.contour.map((q) => q.y);
    const pc = f.P({ x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 });
    f.rectP(pc.x - 3.5, pc.y + 2, 7, 3.6, "textes", EP.fin, { fond: "#ffffff" });
    f.texteP(pc.x, pc.y + 4.8, c.code, 2.1, { ali: "c", gras: true, id: `rev-code-${p.id}` });
  }
  // tableau des finitions par pièce
  const murDe = (pid: string) => {
    const piece = pn.pieces.find((p) => p.id === pid)!;
    const noms = new Set<string>();
    for (const w of pn.murs) {
      for (const [face, rev] of [["gauche", w.revetementGauche], ["droite", w.revetementDroite]] as const) {
        if (!rev) continue;
        const u = directionMur(w);
        const s = face === "gauche" ? 1 : -1;
        const q = { x: (w.debut.x + w.fin.x) / 2 - u.y * s * (w.epaisseur / 2 + 0.1), y: (w.debut.y + w.fin.y) / 2 + u.x * s * (w.epaisseur / 2 + 0.1) };
        if (pointDansPolygone(q, piece.contour)) noms.add(revetementMural(rev.id)?.nom ?? rev.id);
      }
    }
    return [...noms];
  };
  const lignes = [["Pièce", "Sol", "Murs", "Plinthes", "Plafond"]];
  for (const info of a.pieces.filter((p) => p.piece.niveauId === a.niveau0.id)) {
    const c = codes.get(trouverSol(info.piece.materiauSol)?.id ?? info.piece.materiauSol)!;
    const humide = info.type === "salle-eau" || info.type === "wc";
    const revs = murDe(info.piece.id);
    const murs = humide ? "Faïence h = 2,00 m + peinture" : info.type === "cuisine" || info.type === "sejour-cuisine" ? "Crédence faïence + peinture" : revs.length ? revs.join(", ") : "Enduit + peinture";
    lignes.push([info.piece.nom, `${c.code} — ${c.nom}`, murs, humide ? "—" : "Carrelées h 7 cm", toit.type === "terrasse" ? "Enduit + peinture" : "Faux plafond peint"]);
  }
  const ht = f.tableauP(m.xp, m.zone.y + 4, [24, 40, 36, 20, 24], lignes, { titre: "Finitions par pièce", h: 1.8, alignement: ["g", "g", "g", "g", "g"] });
  m.brouillon.tableaux.push({ nom: "Revêtements", lignes });
  legende(
    f,
    m.xp,
    m.zone.y + 14 + ht,
    "Revêtements de sol",
    [...codes.values()].map((c) => ({ libelle: `${c.code} — ${c.nom}`, symbole: (x: number, y: number) => f.rectP(x - 3, y - 1.6, 6, 3.2, "hachures", EP.fin, { fond: c.couleur }) })),
    m.wp,
  );
  return m.brouillon;
}

// ============================================================================
// Menuiseries
// ============================================================================

/** Petite élévation d'une menuiserie (1/50) */
function elevationMenuiserie(f: Feuille, x: number, y: number, k: number, g: { genre: "porte" | "fenetre"; largeur: number; hauteur: number; nom: string; ids: string[] }, projet: Contexte["a"]["projet"]) {
  const w = g.largeur * k, h = g.hauteur * k;
  f.rectP(x, y - h, w, h, "ouvertures", EP.moyen, { fond: g.genre === "fenetre" ? "#e3eef8" : "#f6efe6" });
  const ov = [...projet.portes, ...projet.fenetres].find((o) => o.id === g.ids[0]);
  const t = g.genre === "porte" ? typePorte(ov?.typeId) : typeFenetre(ov?.typeId);
  const n = g.genre === "fenetre" ? ((t as ReturnType<typeof typeFenetre>)?.vantaux ?? 2) : (t as ReturnType<typeof typePorte>)?.fonctionnement === "double-battant" ? 2 : 1;
  for (let i = 1; i < n; i++) f.ligneP(x + (w * i) / n, y - h, x + (w * i) / n, y, "ouvertures", EP.fin);
  // triangles d'ouverture (convention : pointe côté paumelles)
  for (let i = 0; i < n; i++) {
    const x0 = x + (w * i) / n, x1 = x + (w * (i + 1)) / n;
    const pivotGauche = i % 2 === 0;
    f.polyP([{ x: pivotGauche ? x1 : x0, y: y - h + 0.6 }, { x: pivotGauche ? x0 + 0.5 : x1 - 0.5, y: y - h / 2 }, { x: pivotGauche ? x1 : x0, y: y - 0.6 }], "ouvertures", EP.tresFin, { ferme: false, st: "tirets" });
  }
  f.texteP(x + w / 2, y + 3.2, `${fmt(g.largeur)} × ${fmt(g.hauteur)}`, 1.6, { ali: "c" });
}

export function plancheMenuiseries(ctx: Contexte): Brouillon[] {
  const { a } = ctx;
  const m = misePlan(ctx, "menuiseries", "Plan des menuiseries", "finition", false, 0);
  const { f } = m;
  const pn = projetDuNiveau(a.projet, a.niveau0.id);
  dessinerMurs(f, pn, {});
  dessinerOuvertures(f, pn, a, { reperes: true, prefixe: "men-" });
  dessinerEtiquettesPieces(f, pn, a, { pieces: "nom", prefixe: "men-" });
  // tableau des menuiseries (planche suivante, avec les élévations types)
  const t = pageSimple(ctx, { id: "menuiseries-tableau", titre: "Tableau des menuiseries", categorie: "finition", indicatif: false });
  const lignes = [["Repère", "Type", "L × H (m)", "Allège (m)", "Matériau", "Qté", "Pièce(s)"]];
  for (const g of a.groupes) lignes.push([g.repere, g.nom, `${fmt(g.largeur)} × ${fmt(g.hauteur)}`, g.genre === "fenetre" ? fmt(g.allege) : "—", g.materiau, String(g.quantite), g.pieces.join(", ") || "—"]);
  const total = a.groupes.reduce((s, g) => s + g.quantite, 0);
  lignes.push(["Total", "", "", "", "", String(total), ""]);
  const z = t.zone;
  const larg = [16, 62, 24, 18, 36, 10, Math.max(40, z.w - 166 - 4)];
  const ht = t.f.tableauP(z.x, z.y + 2, larg, lignes, { titre: "Tableau des menuiseries", h: 2.1, alignement: ["g", "g", "c", "c", "g", "c", "g"], totalGras: true });
  t.brouillon.tableaux.push({ nom: "Menuiseries", lignes });
  // élévations types au 1/50
  let x = z.x, y = z.y + ht + 16;
  const k = 20; // 1/50
  t.f.texteP(z.x, y - 4, "Élévations types (vues de l'extérieur) — 1/50", 2.6, { gras: true });
  const hmax = Math.max(...a.groupes.map((g) => g.hauteur)) * k;
  y += hmax + 4;
  for (const g of a.groupes) {
    const w = g.largeur * k;
    if (x + w > z.x + z.w) {
      x = z.x;
      y += hmax + 14;
    }
    if (y > z.y + z.h - 4) break;
    elevationMenuiserie(t.f, x, y, k, g, a.projet);
    t.f.texteP(x + w / 2, y - g.hauteur * k - 2, g.repere, 2.4, { ali: "c", gras: true });
    x += w + 12;
  }
  return [m.brouillon, t.brouillon];
}

// ============================================================================
// Détails constructifs types (1/20)
// ============================================================================

type Bloc = { pts: Point[]; motif?: Motif; ep?: number; fond?: string };
const R = (x1: number, x2: number, y1: number, y2: number): Point[] => [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }];

function dessinerBlocs(f: Feuille, blocs: Bloc[]) {
  for (const b of blocs) {
    if (b.fond) f.poly(b.pts, "hachures", 0, { fond: b.fond });
    if (b.motif) f.hachures(b.pts, b.motif);
    f.poly(b.pts, "murs", b.ep ?? EP.moyen);
  }
}

/** Renvois numérotés : petit trait du point au numéro, liste à droite */
function renvois(f: Feuille, items: { p: Point; t: string }[], x: number, y: number, w: number) {
  let yy = y;
  items.forEach((it, i) => {
    const q = f.P(it.p);
    f.cercleP(q.x, q.y, 0.5, "textes", EP.tresFin, { fond: "#111111" });
    const lx = x - 4;
    f.ligneP(q.x, q.y, lx, yy - 0.8, "textes", EP.tresFin);
    f.texteP(x, yy, `${i + 1}. `, 1.9, { gras: true });
    yy += blocTexte(f, x + 4, yy - 1.9, w - 4, it.t, 1.8) + 0.6;
  });
}

export function plancheDetails(ctx: Contexte): Brouillon {
  const { a, st, toit } = ctx;
  const p = pageSimple(ctx, { id: "details", titre: "Détails constructifs types", categorie: "finition", indicatif: true });
  const { f, zone } = p;
  p.brouillon.echelle = 20;
  const mur = a.projet.murs.find((w) => a.exterieurs.has(w.id));
  const e = mur ? Math.max(0.1, Math.min(0.3, a.projet.murs.find((w) => w.id === mur.id)!.epaisseur - 0.03)) : 0.2;
  const en = 0.015;
  const tn = a.alti.tn, ep = st.dallage;
  const sem = st.semelles.find((s) => s.porteur) ?? { largeur: 0.5, hauteur: 0.25, repere: "SF1" };
  const fond = tn - st.profondeur;
  const cw = zone.w / 2, ch = zone.h / 2;
  const cellule = (i: number) => ({ x: zone.x + (i % 2) * cw, y: zone.y + Math.floor(i / 2) * ch });
  const k = 50; // 1/20 : 50 mm par mètre
  const vue = (fd: Feuille, min: Point, max: Point, c: { x: number; y: number }) => {
    fd.vue = { echelle: 20, ox: 0, oy: 0 };
    placer(fd, min, max, c.x + 2, c.y + 8, Math.min(cw * 0.5, (max.x - min.x) * k + 4), ch - 12);
  };

  // --- 1. Pied de mur extérieur (coupe sur mur extérieur et fondation)
  {
    const c = cellule(0);
    const fd = new Feuille();
    vue(fd, { x: -0.75, y: fond - 0.08 }, { x: 0.75, y: 0.55 }, c);
    const blocs: Bloc[] = [
      { pts: R(-sem.largeur / 2 - 0.05, sem.largeur / 2 + 0.05, fond - 0.05, fond), motif: "beton-maigre", ep: EP.fin },
      { pts: R(-sem.largeur / 2, sem.largeur / 2, fond, fond + sem.hauteur), motif: "beton", ep: EP.fort },
      { pts: R(-e / 2, e / 2, fond + sem.hauteur, -0.2), motif: "maconnerie", ep: EP.fort },
      { pts: R(-e / 2, e / 2, -0.2, 0), motif: "beton", ep: EP.fort },
      { pts: R(-e / 2, e / 2, 0, 0.55), motif: "maconnerie", ep: EP.fort },
      { pts: R(-e / 2 - en, -e / 2, tn, 0.55), ep: EP.fin, fond: "#e9e6df" },
      { pts: R(e / 2, e / 2 + en, 0.02, 0.55), ep: EP.fin, fond: "#e9e6df" },
      { pts: R(e / 2, 0.75, -ep, 0), motif: "beton", ep: EP.fort },
      { pts: R(e / 2, 0.75, -ep - 0.15, -ep), motif: "gravier", ep: EP.fin },
      { pts: R(e / 2 + en, 0.75, 0, 0.02), ep: EP.fin, fond: "#cfd8dc" },
    ];
    fd.hachures(R(-0.75, -e / 2 - en, fond - 0.05, tn), "terre");
    fd.hachures(R(e / 2, 0.75, fond - 0.05, -ep - 0.15), "terre");
    dessinerBlocs(fd, blocs);
    fd.ligne({ x: -0.75, y: tn }, { x: -e / 2 - en, y: tn }, "terrain", EP.fort);
    // aciers de la semelle
    for (let i = 0; i < 4; i++) fd.cercle({ x: -sem.largeur / 2 + 0.05 + (i * (sem.largeur - 0.1)) / 3, y: fond + 0.05 }, 0.006, "structure", EP.fin, { fond: "#111111" });
    for (const s of [-1, 1]) for (const z of [-0.17, -0.03]) fd.cercle({ x: (s * e) / 2 - s * 0.035, y: z }, 0.005, "structure", EP.fin, { fond: "#111111" });
    fd.ligne({ x: -0.75, y: 0.55 }, { x: 0.75, y: 0.55 }, "axes", EP.tresFin, "mixte");
    fd.cote({ x: -sem.largeur / 2, y: fond }, { x: sem.largeur / 2, y: fond }, -6, { h: 1.7 });
    fd.cote({ x: -0.7, y: fond }, { x: -0.7, y: tn }, 3, { h: 1.6 });
    for (const pr of fd.prims) f.prims.push(pr);
    f.texteP(c.x + 2, c.y + 5, "1 — PIED DE MUR EXTÉRIEUR ET FONDATION — 1/20", 2.5, { gras: true });
    renvois(fd, [
      { p: { x: -e / 2 - en / 2, y: 0.3 }, t: "Enduit extérieur au mortier de ciment, 1,5 cm, peint" },
      { p: { x: 0, y: 0.3 }, t: `Mur en ${mur ? nomMateriau(materiauStructure(mur)).toLowerCase() : "maçonnerie"} de ${Math.round(e * 100)} cm` },
      { p: { x: e / 2 + 0.1, y: 0.01 }, t: "Carrelage collé sur chape (sol fini ±0,00)" },
      { p: { x: e / 2 + 0.2, y: -ep / 2 }, t: `Dallage en béton ${Math.round(ep * 100)} cm, treillis soudé, sur film polyane` },
      { p: { x: e / 2 + 0.3, y: -ep - 0.07 }, t: "Hérisson de pierres cassées 15 cm, compacté" },
      { p: { x: 0, y: -0.1 }, t: "Longrine (chaînage bas) en béton armé 20 cm, 4 HA10" },
      { p: { x: 0, y: (fond + sem.hauteur - 0.2) / 2 }, t: "Soubassement en agglos pleins, joints au mortier" },
      { p: { x: sem.largeur / 4, y: fond + sem.hauteur / 2 }, t: `Semelle filante ${sem.repere} ${fmt(sem.largeur)} × ${fmt(sem.hauteur)} m en béton armé` },
      { p: { x: -sem.largeur / 2, y: fond - 0.025 }, t: "Béton de propreté 5 cm" },
      { p: { x: -0.6, y: tn - 0.15 }, t: "Remblai compacté, terrain naturel à −0,20 m" },
    ], c.x + cw * 0.56, c.y + 12, cw * 0.42);
  }

  // --- 2. Appui de fenêtre
  {
    const c = cellule(1);
    const al = 1.0;
    const fd = new Feuille();
    vue(fd, { x: -0.5, y: al - 0.45 }, { x: 0.45, y: al + 0.45 }, c);
    const blocs: Bloc[] = [
      { pts: R(-e / 2, e / 2, al - 0.45, al - 0.05), motif: "maconnerie", ep: EP.fort },
      // appui béton : pente vers l'extérieur, rejingot côté intérieur, débord avec larmier
      { pts: [{ x: -e / 2 - 0.05, y: al - 0.05 }, { x: e / 2 - 0.06, y: al - 0.05 }, { x: e / 2 - 0.06, y: al + 0.03 }, { x: -0.02, y: al + 0.03 }, { x: -0.02, y: al + 0.01 }, { x: -e / 2 - 0.05, y: al - 0.015 }], motif: "beton", ep: EP.fort },
      { pts: R(-e / 2 - en, -e / 2, al - 0.45, al - 0.06), ep: EP.fin, fond: "#e9e6df" },
      { pts: R(e / 2, e / 2 + en, al - 0.45, al - 0.02), ep: EP.fin, fond: "#e9e6df" },
      { pts: R(e / 2 - 0.06, e / 2 + 0.03, al - 0.02, al + 0.0), ep: EP.fin, fond: "#d7ccc8" },
      // menuiserie (dormant + ouvrant)
      { pts: R(-0.02, 0.045, al + 0.03, al + 0.45), ep: EP.moyen, fond: "#cfd8dc" },
    ];
    dessinerBlocs(fd, blocs);
    fd.ligne({ x: 0.012, y: al + 0.08 }, { x: 0.012, y: al + 0.45 }, "ouvertures", EP.fin, undefined, "#1565c0");
    fd.ligne({ x: -e / 2 - 0.035, y: al - 0.05 }, { x: -e / 2 - 0.035, y: al - 0.035 }, "murs", EP.fin);
    fd.ligne({ x: -0.5, y: al + 0.45 }, { x: 0.45, y: al + 0.45 }, "axes", EP.tresFin, "mixte");
    fd.ligne({ x: -0.5, y: al - 0.45 }, { x: 0.45, y: al - 0.45 }, "axes", EP.tresFin, "mixte");
    for (const pr of fd.prims) f.prims.push(pr);
    f.texteP(c.x + 2, c.y + 5, "2 — APPUI DE FENÊTRE — 1/20", 2.5, { gras: true });
    renvois(fd, [
      { p: { x: 0.012, y: al + 0.3 }, t: "Menuiserie aluminium (dormant et ouvrant), vitrage" },
      { p: { x: -0.01, y: al + 0.02 }, t: "Rejingot : butée de la menuiserie, joint mastic" },
      { p: { x: -e / 4, y: al - 0.02 }, t: "Appui en béton armé, pente 10 % vers l'extérieur" },
      { p: { x: -e / 2 - 0.035, y: al - 0.045 }, t: "Larmier (goutte d'eau) sous le débord de 5 cm" },
      { p: { x: e / 2, y: al - 0.01 }, t: "Tablette intérieure carrelée" },
      { p: { x: 0, y: al - 0.25 }, t: "Allège maçonnée, chaînée sous l'appui" },
    ], c.x + cw * 0.56, c.y + 12, cw * 0.42);
  }

  // --- 3. Acrotère (toit-terrasse) ou égout de toiture (toit en pente)
  {
    const c = cellule(2);
    const fd = new Feuille();
    const H = a.alti.hautMurs;
    if (toit.type === "terrasse") {
      const ac = toit.acrotere, d = st.dalleToiture ?? 0.16;
      vue(fd, { x: -0.45, y: H - 0.45 }, { x: 0.6, y: H + d + ac + 0.1 }, c);
      const blocs: Bloc[] = [
        { pts: R(-e / 2, e / 2, H - 0.45, H - 0.2), motif: "maconnerie", ep: EP.fort },
        { pts: R(-e / 2, e / 2, H - 0.2, H), motif: "beton", ep: EP.fort },
        { pts: R(-e / 2, 0.6, H, H + d), motif: "beton", ep: EP.fort },
        { pts: R(-e / 2, -e / 2 + 0.1, H + d, H + d + ac), motif: "beton", ep: EP.fort },
        { pts: [{ x: -e / 2 + 0.1, y: H + d }, { x: 0.6, y: H + d }, { x: 0.6, y: H + d + 0.04 }, { x: -e / 2 + 0.1, y: H + d + 0.06 }], motif: "beton-maigre", ep: EP.fin },
        { pts: [{ x: -e / 2 - 0.03, y: H + d + ac }, { x: -e / 2 + 0.13, y: H + d + ac }, { x: -e / 2 + 0.13, y: H + d + ac + 0.02 }, { x: -e / 2 - 0.03, y: H + d + ac + 0.03 }], ep: EP.moyen, fond: "#90a4ae" },
      ];
      dessinerBlocs(fd, blocs);
      fd.poly([{ x: 0.6, y: H + d + 0.045 }, { x: -e / 2 + 0.105, y: H + d + 0.065 }, { x: -e / 2 + 0.105, y: H + d + 0.25 }], "murs", EP.moyen, { ferme: false, col: "#37474f" });
      for (const pr of fd.prims) f.prims.push(pr);
      f.texteP(c.x + 2, c.y + 5, "3 — ACROTÈRE DE TOITURE-TERRASSE — 1/20", 2.5, { gras: true });
      renvois(fd, [
        { p: { x: -e / 2 + 0.05, y: H + d + ac + 0.02 }, t: "Couvertine métallique avec pente vers l'intérieur" },
        { p: { x: -e / 2 + 0.05, y: H + d + ac / 2 }, t: `Acrotère en béton armé ${fmt(ac)} m, enduit` },
        { p: { x: -e / 2 + 0.105, y: H + d + 0.2 }, t: "Relevé d'étanchéité (15 cm au-dessus de la protection)" },
        { p: { x: 0.3, y: H + d + 0.05 }, t: "Étanchéité multicouche sur forme de pente 2 %" },
        { p: { x: 0.3, y: H + d / 2 }, t: `Dalle en béton armé ${Math.round(d * 100)} cm` },
        { p: { x: 0, y: H - 0.1 }, t: "Chaînage haut en béton armé" },
      ], c.x + cw * 0.56, c.y + 12, cw * 0.42);
    } else {
      const p = toit.pente, deb = Math.max(0.3, toit.debord);
      vue(fd, { x: -deb - 0.25, y: H - 0.45 }, { x: 0.6, y: H + 0.4 }, c);
      const z = (x: number) => H + 0.12 + p * (x + e / 2);
      const blocs: Bloc[] = [
        { pts: R(-e / 2, e / 2, H - 0.45, H - 0.2), motif: "maconnerie", ep: EP.fort },
        { pts: R(-e / 2, e / 2, H - 0.2, H), motif: "beton", ep: EP.fort },
        { pts: R(-0.04, 0.04, H, H + 0.12), motif: "bois", ep: EP.moyen },
        // chevron (bois) parallèle à la pente
        { pts: [{ x: -deb, y: z(-deb) - 0.08 }, { x: 0.6, y: z(0.6) - 0.08 }, { x: 0.6, y: z(0.6) }, { x: -deb, y: z(-deb) }], motif: "bois", ep: EP.moyen },
        { pts: R(-deb - 0.025, -deb, z(-deb) - 0.18, z(-deb)), ep: EP.moyen, fond: "#d7ccc8" },
        { pts: R(e / 2 + en, 0.6, a.alti.hsp - 0.015, a.alti.hsp), ep: EP.fin, fond: "#eceff1" },
      ];
      dessinerBlocs(fd, blocs);
      fd.ligne({ x: -deb, y: z(-deb) + 0.01 }, { x: 0.6, y: z(0.6) + 0.01 }, "toiture", EP.fort, undefined, "#37474f");
      // gouttière
      const gx = -deb - 0.1;
      fd.poly([{ x: gx - 0.06, y: z(-deb) - 0.02 }, { x: gx - 0.06, y: z(-deb) - 0.1 }, { x: gx + 0.06, y: z(-deb) - 0.1 }, { x: gx + 0.06, y: z(-deb) - 0.02 }], "toiture", EP.moyen, { ferme: false, col: "#1565c0" });
      fd.ligne({ x: -deb - 0.25, y: H - 0.45 }, { x: 0.6, y: H - 0.45 }, "axes", EP.tresFin, "mixte");
      for (const pr of fd.prims) f.prims.push(pr);
      f.texteP(c.x + 2, c.y + 5, "3 — ÉGOUT ET RIVE DE TOITURE — 1/20", 2.5, { gras: true });
      renvois(fd, [
        { p: { x: 0.2, y: z(0.2) + 0.01 }, t: `Couverture tôle bac acier, pente ${Math.round(p * 100)} %, fixée par tire-fonds avec rondelles` },
        { p: { x: 0.3, y: z(0.3) - 0.04 }, t: "Chevrons et pannes en bois traité" },
        { p: { x: 0, y: H + 0.06 }, t: "Panne sablière ancrée dans le chaînage (feuillard ou tige filetée)" },
        { p: { x: -deb - 0.012, y: z(-deb) - 0.1 }, t: "Planche de rive" },
        { p: { x: gx, y: z(-deb) - 0.08 }, t: "Gouttière et descente d'eaux pluviales" },
        { p: { x: 0.4, y: a.alti.hsp }, t: `Faux plafond à ${fmt(a.alti.hsp)} m` },
        { p: { x: 0, y: H - 0.1 }, t: "Chaînage haut en béton armé" },
      ], c.x + cw * 0.56, c.y + 12, cw * 0.42);
    }
  }

  // --- 4. Seuil de porte d'entrée
  {
    const c = cellule(3);
    const fd = new Feuille();
    vue(fd, { x: -0.75, y: -0.45 }, { x: 0.55, y: 0.45 }, c);
    const blocs: Bloc[] = [
      { pts: R(-e / 2, e / 2, -0.45, -0.2), motif: "maconnerie", ep: EP.fort },
      { pts: R(-e / 2, e / 2, -0.2, -0.02), motif: "beton", ep: EP.fort },
      // seuil béton avec légère pente vers l'extérieur
      { pts: [{ x: -e / 2 - 0.03, y: -0.02 }, { x: e / 2, y: -0.02 }, { x: e / 2, y: 0 }, { x: 0.01, y: 0 }, { x: 0.01, y: 0.01 }, { x: -e / 2 - 0.03, y: -0.005 }], motif: "beton", ep: EP.fort },
      { pts: R(e / 2, 0.55, -ep, 0), motif: "beton", ep: EP.fort },
      { pts: R(e / 2, 0.55, -ep - 0.15, -ep), motif: "gravier", ep: EP.fin },
      // marche extérieure et perron
      { pts: R(-0.35 - e / 2, -e / 2, -0.12, -0.02), motif: "beton", ep: EP.fort },
      { pts: R(-0.35 - e / 2, -e / 2, -0.2, -0.12), motif: "gravier", ep: EP.fin },
      { pts: R(-0.03, 0.04, 0.01, 0.45), ep: EP.moyen, fond: "#bcaaa4" },
    ];
    fd.hachures(R(-0.75, -0.35 - e / 2, -0.45, tn), "terre");
    dessinerBlocs(fd, blocs);
    fd.ligne({ x: -0.75, y: tn }, { x: -0.35 - e / 2, y: tn }, "terrain", EP.fort);
    fd.ligne({ x: -0.75, y: 0.45 }, { x: 0.55, y: 0.45 }, "axes", EP.tresFin, "mixte");
    fd.cote({ x: -0.7, y: tn }, { x: -0.7, y: 0 }, 3, { h: 1.6 });
    for (const pr of fd.prims) f.prims.push(pr);
    f.texteP(c.x + 2, c.y + 5, "4 — SEUIL DE LA PORTE D'ENTRÉE — 1/20", 2.5, { gras: true });
    renvois(fd, [
      { p: { x: 0.005, y: 0.2 }, t: "Porte d'entrée (dormant et ouvrant), joint balai" },
      { p: { x: -0.05, y: -0.008 }, t: "Seuil en béton lissé, pente 2 % vers l'extérieur, rejingot 1 cm" },
      { p: { x: -e / 2 - 0.15, y: -0.07 }, t: "Marche extérieure (perron) en béton, 18 à 20 cm" },
      { p: { x: 0.3, y: -ep / 2 }, t: "Dallage intérieur, sol fini ±0,00" },
      { p: { x: 0, y: -0.1 }, t: "Longrine en béton armé sous le seuil" },
      { p: { x: -0.6, y: tn - 0.1 }, t: "Terrain naturel −0,20 m, pente vers l'extérieur" },
    ], c.x + cw * 0.56, c.y + 12, cw * 0.42);
  }
  // séparations des cellules
  f.ligneP(zone.x + cw, zone.y, zone.x + cw, zone.y + zone.h, "cadre", EP.tresFin);
  f.ligneP(zone.x, zone.y + ch, zone.x + zone.w, zone.y + ch, "cadre", EP.tresFin);
  void largeurTexte;
  return p.brouillon;
}
