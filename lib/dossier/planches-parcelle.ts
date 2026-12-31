/**
 * planches-parcelle.ts — PLANS DE SITUATION, DE MASSE ET D'IMPLANTATION SUR LA VRAIE PARCELLE (V1.8)
 * ===================================================================================================
 * Construits à partir des bornes saisies dans « Ma parcelle » : contour et bornes numérotées, voies,
 * limites cotées, zone constructible, clôture, portail et portillon, aménagements, éléments existants,
 * reculs mesurés. Le plan d'implantation donne les coordonnées des angles du bâtiment dans le repère
 * du géomètre et leurs distances aux deux bornes les plus proches, pour le piquetage.
 * Il garde la mention « DOCUMENT INDICATIF » tant que la parcelle n'est pas vérifiée par un géomètre.
 */

import { contourAnnexe, modeleAnnexe, nomAnnexe } from "../climat/annexes";
import type { Point } from "../modele/schema";
import { TerrainSchema } from "../modele/schema";
import { EP, Feuille, fmt } from "./dessin";
import { projetDuNiveau } from "./analyse";
import { dessinerMurs } from "./plan";
import { blocTexte, legende, mettreEnPage, placer, titreDessin, type Brouillon, type Contexte } from "./contexte";
import { bilanImplantation } from "../parcelle/controles";
import { amenagementsPlan, clotureSegments, troncons, typeCloture } from "../parcelle/exterieurs";
import { existantsPlan, parcellePlan, zoneConstructible, type ParcellePlan } from "../parcelle/geometrie";
import { empriseBatiment } from "../parcelle/batiment";
import { repereDe } from "../vues/mesures";

const cx = (pts: Point[]) => ({ x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length });

/** Bande de voie devant une limite (largeur réelle), prolongée de `ext` m de part et d'autre */
function bandeVoie(l: ParcellePlan["limites"][number], ext: number): Point[] {
  const u = { x: (l.b.x - l.a.x) / l.longueur, y: (l.b.y - l.a.y) / l.longueur };
  const a = { x: l.a.x - u.x * ext, y: l.a.y - u.y * ext }, b = { x: l.b.x + u.x * ext, y: l.b.y + u.y * ext };
  const w = l.largeurVoie;
  return [a, b, { x: b.x + l.normale.x * w, y: b.y + l.normale.y * w }, { x: a.x + l.normale.x * w, y: a.y + l.normale.y * w }];
}

/** Boîte de la parcelle et des bandes de voie (bord de dessin serré) */
function boiteDessin(pp: ParcellePlan, marge: number) {
  const pts = [...pp.contour, ...pp.limites.filter((l) => l.type === "voie").flatMap((l) => bandeVoie(l, 2))];
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return { min: { x: Math.min(...xs) - marge, y: Math.min(...ys) - marge }, max: { x: Math.max(...xs) + marge, y: Math.max(...ys) + marge } };
}

/** Parcelle réelle sur une planche : voies, contour, zone constructible, existants, aménagements, clôture, bornes */
export function dessinerParcelleReelle(f: Feuille, ctx: Contexte, o: { cotes?: boolean; reculs?: boolean; voie?: boolean; zone?: boolean; amenagements?: boolean } = {}) {
  const projet = ctx.a.projet;
  const t = TerrainSchema.parse(projet.terrain ?? {});
  const pp = parcellePlan(projet);
  if (o.voie !== false)
    for (const l of pp.limites.filter((x) => x.type === "voie")) {
      const q = bandeVoie(l, 2);
      f.poly(q, "terrain", EP.fin, { fond: "#eceae4" });
      const m = { x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 };
      const c = { x: m.x + l.normale.x * l.largeurVoie * 0.7, y: m.y + l.normale.y * l.largeurVoie * 0.7 };
      const ang = (Math.atan2(l.b.y - l.a.y, l.b.x - l.a.x) * 180) / Math.PI;
      const rot = ang > 90 ? ang - 180 : ang < -90 ? ang + 180 : ang;
      f.texte(c, `${(l.nomVoie || (l.rang === "principale" ? "Voie principale" : "Voie secondaire")).toUpperCase()} — ${fmt(l.largeurVoie)} m`, 2.2, { ali: "c", rot, gras: true, col: "#5f6b76" });
    }
  f.poly(pp.contour, "terrain", 0, { fond: "#f3f7ef" });
  if (o.amenagements !== false) {
    for (const a of amenagementsPlan(projet)) {
      if (a.type === "portail" || a.type === "portillon") continue;
      for (const q of a.type === "allee" ? troncons(a) : [a.poly]) f.poly(q, "terrain", EP.tresFin, { fond: a.couleur });
      const lib = a.type === "stationnement" ? `Stationnement ${a.places ?? 1} pl.` : a.type === "fosse" ? `Fosse ${a.volume ?? 3} m³` : a.type === "puisard" ? "Puisard" : a.type === "jardin" ? "Jardin" : a.type === "terrasse" ? "Terrasse" : a.type === "cour" ? "Cour" : "";
      if (lib) f.texte(a.p, lib, 1.8, { ali: "c", halo: true, col: "#3d3a36" });
    }
    // V1.9 : annexes (varangue, cuisine extérieure, citerne, guérite…)
    for (const an of projet.annexes ?? []) {
      const m = modeleAnnexe(an.type);
      f.poly(contourAnnexe(an), "terrain", EP.fin, { fond: m.couleur, st: an.type === "varangue" ? "tirets" : undefined });
      f.texte({ x: an.x, y: an.y }, nomAnnexe(an).replace(/\s*\(.*\)/, ""), 1.6, { ali: "c", halo: true, col: "#3d3a36" });
    }
    for (const e of existantsPlan(projet)) {
      if (e.type === "arbre") f.poly(e.poly, "terrain", EP.tresFin, { fond: e.garder ? "#b8d4a0" : undefined, st: e.garder ? undefined : "tirets", col: "#4f7d3a" });
      else if (e.type === "construction") f.poly(e.poly, "terrain", EP.fin, { fond: e.garder ? "#d9d3c9" : undefined, st: e.garder ? undefined : "tirets" });
      else if (e.type === "servitude") f.poly(e.poly, "terrain", EP.tresFin, { st: "tirets", col: "#b8901a" });
      else f.poly(e.poly, "terrain", EP.fin, { fond: e.type === "puits" ? "#9cc5e8" : "#5f6b76" });
      const nom = e.nom || { arbre: "Arbre", construction: "Construction existante", puits: "Puits", poteau: "Poteau", eau: "Eau", electricite: "Électricité", servitude: "Servitude" }[e.type];
      f.texte({ x: e.p.x, y: e.p.y - (e.type === "arbre" ? e.rayon : e.type === "construction" ? e.profondeur / 2 : 0.8) - 0.6 }, nom + (e.type === "arbre" || e.type === "construction" ? (e.garder ? " (conservé)" : " (à démolir / abattre)") : ""), 1.7, { ali: "c", halo: true });
    }
  }
  if (o.zone) {
    const z = zoneConstructible(pp);
    if (z) f.poly(z.contour, "terrain", EP.fin, { st: "tirets", col: "#2563eb" });
  }
  // limites de propriété (trait mixte) et clôture
  f.poly(pp.contour, "terrain", EP.fort, { st: "mixte" });
  const cl = clotureSegments(projet);
  for (const m of cl.morceaux) f.ligne(m.a, m.b, "terrain", EP.moyen);
  for (const ov of cl.ouvertures) {
    f.ligne(ov.a, ov.b, "terrain", EP.tresFin, "tirets");
    const L = Math.hypot(ov.b.x - ov.a.x, ov.b.y - ov.a.y);
    const n = ov.limite.normale;
    const p = { x: (ov.a.x + ov.b.x) / 2 - n.x * 1.4, y: (ov.a.y + ov.b.y) / 2 - n.y * 1.4 };
    f.texte(p, ov.type === "portail" ? `Portail ${fmt(L)} m` : "Portillon", 1.8, { ali: "c", gras: true, halo: true });
  }
  // bornes numérotées
  const c0 = cx(pp.contour);
  for (const b of pp.bornes) {
    const P = f.P(b.p);
    f.cercleP(P.x, P.y, 1.1, "axes", EP.moyen, { col: "#b3261e", fond: "#ffffff" });
    const d = Math.hypot(b.p.x - c0.x, b.p.y - c0.y) || 1;
    const q = f.P({ x: b.p.x + ((b.p.x - c0.x) / d) * 1.6, y: b.p.y + ((b.p.y - c0.y) / d) * 1.6 });
    f.texteP(q.x, q.y + 0.8, b.nom, 2.4, { ali: "c", gras: true, col: "#b3261e", halo: true });
  }
  if (o.cotes) pp.limites.forEach((l) => f.cote(l.a, l.b, -6, { id: `limite-${l.i}` }));
  if (o.reculs) {
    // distance du bâtiment à chaque limite : sommet le plus proche et son projeté
    const polys = empriseBatiment(projet);
    for (const l of pp.limites) {
      const u = { x: (l.b.x - l.a.x) / l.longueur, y: (l.b.y - l.a.y) / l.longueur };
      let best: { p: Point; q: Point; d: number } | null = null;
      for (const poly of polys)
        for (const p of poly) {
          const s = Math.max(0, Math.min(l.longueur, (p.x - l.a.x) * u.x + (p.y - l.a.y) * u.y));
          const q = { x: l.a.x + u.x * s, y: l.a.y + u.y * s };
          const d = Math.hypot(p.x - q.x, p.y - q.y);
          if (!best || d < best.d - 1e-6) best = { p, q, d };
        }
      if (best && best.d > 0.3) f.cote(best.q, best.p, 0, { id: `recul-${l.i}`, attache: false });
    }
  }
  return { pp, t, cloture: typeCloture(t.clotureMateriau), longueurCloture: cl.longueur };
}

// ============================================================================
// Plan de situation
// ============================================================================

export function plancheSituationParcelle(ctx: Contexte): Brouillon {
  const { a } = ctx;
  const T = a.terrain;
  const pp = parcellePlan(a.projet);
  const autour = 55;
  const { min: b0, max: b1 } = pp.boite;
  const m = mettreEnPage(ctx, { id: "situation", titre: "Plan de situation", categorie: "architecture", indicatif: false, w: b1.x - b0.x + 2 * autour, h: b1.y - b0.y + 2 * autour, echelles: [1000, 2000, 5000], reserve: 5, reserveDroite: 110 });
  const { f, zone } = m;
  const min = { x: b0.x - autour, y: b0.y - autour }, max = { x: b1.x + autour, y: b1.y + autour };
  placer(f, min, max, zone.x, zone.y, zone.w - 110, zone.h);
  const dedans = (p: Point) => p.x >= min.x && p.x <= max.x && p.y >= min.y && p.y <= max.y;
  // parcelles voisines (schéma) : la parcelle reproduite de l'autre côté des limites mitoyennes
  for (const l of pp.limites.filter((x) => x.type !== "voie")) {
    const prof = Math.max(...pp.contour.map((p) => -((p.x - l.a.x) * l.normale.x + (p.y - l.a.y) * l.normale.y)));
    const d = { x: l.normale.x * (prof + 0.5), y: l.normale.y * (prof + 0.5) };
    const q = pp.contour.map((p) => ({ x: p.x + d.x, y: p.y + d.y }));
    if (q.every(dedans)) f.poly(q, "terrain", EP.tresFin, { st: "tirets", col: "#8a9097" });
  }
  // voies : bandes prolongées jusqu'au bord du dessin
  for (const l of pp.limites.filter((x) => x.type === "voie")) {
    const q = bandeVoie(l, autour);
    f.poly(q, "terrain", EP.moyen, { fond: "#eceae4" });
    const ang = (Math.atan2(l.b.y - l.a.y, l.b.x - l.a.x) * 180) / Math.PI;
    f.texte(cx(q), (l.nomVoie || (l.rang === "principale" ? "Voie d'accès" : "Voie secondaire")).toUpperCase(), 2.6, { ali: "c", rot: ang > 90 ? ang - 180 : ang < -90 ? ang + 180 : ang, gras: true, col: "#5f6b76" });
  }
  f.poly(pp.contour, "terrain", EP.tresFort, { fond: "#fbe3df", col: "#b3261e" });
  f.hachures(pp.contour, "beton", "#d9897f");
  dessinerMurs(f, projetDuNiveau(a.projet, a.niveau0.id), {});
  const pc = f.P(cx(pp.contour));
  f.ligneP(pc.x, pc.y, pc.x + 18, pc.y - 14, "textes", EP.fin);
  f.texteP(pc.x + 19, pc.y - 15, "TERRAIN DU PROJET", 2.8, { gras: true, col: "#b3261e" });
  f.nordP(zone.x + 12, zone.y + 14, repereDe(a.projet).nord);
  f.echelleGraphiqueP(zone.x + 6, zone.y + zone.h - 10);
  const x = zone.x + zone.w - 104;
  let y = zone.y + 4;
  titreDessin(f, x, y + 3, "Plan de situation", m.brouillon.echelle, "g");
  y += 14;
  const voies = pp.limites.filter((l) => l.type === "voie");
  const infos = [
    ["Adresse", T.adresse || ctx.infos.adresse || "à compléter"],
    ["Ville", T.ville || "à compléter"],
    ["Voie(s)", voies.length ? voies.map((l) => `${l.nomVoie || (l.rang === "principale" ? "voie principale" : "voie secondaire")} (${fmt(l.largeurVoie)} m, côté ${l.nom})`).join(" ; ") + (voies.length > 1 ? " — parcelle d'angle" : "") : "aucune voie déclarée"],
    ["Repères", T.reperes || "à compléter (carrefour, bâtiment public, point connu…)"],
    ["Coordonnées GPS", T.latitude !== undefined && T.longitude !== undefined ? `${T.latitude.toFixed(6)} ; ${T.longitude.toFixed(6)}` : "non saisies"],
    ["Parcelle", `${pp.bornes.length} bornes (${pp.bornes.map((b) => b.nom).join(", ")}), surface ${fmt(pp.surface, 0)} m²`],
  ];
  for (const [k, v] of infos) {
    f.texteP(x, y, k.toUpperCase(), 1.8, { col: "#5f6b76", gras: true });
    y += 1.5 + blocTexte(f, x, y, 100, v, 2.3);
  }
  blocTexte(f, x, y + 4, 100, "Schéma de localisation établi d'après la parcelle saisie (sans fond de carte). À compléter par un extrait du plan cadastral ou d'une carte avant le dépôt du dossier.", 2.0, { col: "#5f6b76" });
  m.brouillon.remarques.push("Schéma sans fond de carte (aucun service en ligne n'est appelé).");
  return m.brouillon;
}

// ============================================================================
// Plan de masse
// ============================================================================

export function plancheMasseParcelle(ctx: Contexte): Brouillon {
  const { a, toit } = ctx;
  const T = a.terrain;
  const pp = parcellePlan(a.projet);
  const bd = boiteDessin(pp, 2.5);
  const m = mettreEnPage(ctx, { id: "masse", titre: "Plan de masse", categorie: "architecture", indicatif: !T.implantationVerifiee, w: bd.max.x - bd.min.x, h: bd.max.y - bd.min.y, echelles: [200, 500], reserve: 12, reserveDroite: 95, reserveBas: 10 });
  const { f, zone } = m;
  placer(f, bd.min, bd.max, zone.x, zone.y, zone.w - 95, zone.h - 10);
  const d = dessinerParcelleReelle(f, ctx, { cotes: true, reculs: true, zone: true });
  const pn = projetDuNiveau(a.projet, a.niveau0.id);
  for (const p of pn.pieces) f.poly(p.contour, "murs", 0, { fond: "#dfe2e6" });
  dessinerMurs(f, pn, {});
  const b = toit.bord;
  f.poly([{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }, { x: b.x1, y: b.y1 }, { x: b.x0, y: b.y1 }], "toiture", EP.fin, { st: "tirets" });
  for (const ar of toit.aretes.filter((x) => x.genre === "faitage" || x.genre === "aretier")) f.ligne(ar.a, ar.b, "toiture", EP.tresFin, "tirets");
  const { min, max } = a.boite;
  f.cote({ x: min.x, y: max.y }, { x: max.x, y: max.y }, 6, { id: "masse-bat-x" });
  f.cote({ x: max.x, y: max.y }, { x: max.x, y: min.y }, 6, { id: "masse-bat-y" });
  const cb = f.P({ x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 });
  f.niveauP(cb.x - 6, cb.y + 8, 0, "sol fini RDC", "d");
  f.nordP(zone.x + 12, zone.y + 14, repereDe(a.projet).nord);
  titreDessin(f, zone.x + (zone.w - 95) / 2, zone.y + zone.h - 3, "Plan de masse", m.brouillon.echelle);
  f.echelleGraphiqueP(zone.x + 6, zone.y + zone.h - 8);
  // tableau : surface de la parcelle, emprise au sol, coefficient d'emprise, espaces libres
  const S = ctx.metre.surfaces;
  const bi = bilanImplantation(a.projet);
  const lignes = [
    ["Désignation", "Valeur"],
    ["Surface de la parcelle", `${fmt(pp.surface, 0)} m²`],
    ["Zone constructible (reculs déduits)", `${fmt(bi?.zoneSurface ?? 0, 0)} m²`],
    ["Emprise au sol du bâtiment", `${fmt(bi?.emprise ?? S.emprise)} m²`],
    ["Coefficient d'emprise au sol", `${fmt(bi?.ces ?? (S.emprise / pp.surface) * 100, 1)} % (max. ${fmt(bi?.cesMax ?? 0, 0)} %)`],
    ["Surface des espaces libres", `${fmt(bi?.espacesLibres ?? pp.surface - S.emprise, 0)} m²`],
    ["Surface habitable", `${fmt(S.sh)} m²`],
    ["Surface de plancher", `${fmt(S.sdp)} m²`],
    ["Clôture", `${fmt(d.longueurCloture, 1)} ml, h ${fmt(d.t.clotureHauteur)} m`],
  ];
  const xt = zone.x + zone.w - 92;
  const ht = f.tableauP(xt, zone.y + 4, [46, 44], lignes, { titre: "Surfaces" });
  m.brouillon.tableaux.push({ nom: "Surfaces du plan de masse", lignes });
  const hl = legende(f, xt, zone.y + 14 + ht, "Légende", [
    { libelle: "Limite de propriété, bornes B1…", symbole: (x, y) => f.ligneP(x - 4, y, x + 4, y, "terrain", EP.fort, "mixte") },
    { libelle: "Clôture, portail et portillon", symbole: (x, y) => f.ligneP(x - 4, y, x + 4, y, "terrain", EP.moyen) },
    { libelle: "Zone constructible (reculs déduits)", symbole: (x, y) => f.ligneP(x - 4, y, x + 4, y, "terrain", EP.fin, "tirets", "#2563eb") },
    { libelle: "Débord de toiture", symbole: (x, y) => f.ligneP(x - 4, y, x + 4, y, "toiture", EP.fin, "tirets") },
    { libelle: "Bâtiment projeté", symbole: (x, y) => f.rectP(x - 4, y - 1.6, 8, 3.2, "murs", EP.fort, { fond: "#dfe2e6" }) },
  ], 90);
  const reculs = bi ? bi.distances.map((x) => `${x.limite.nom} ${fmt(x.distance)} m (min. ${fmt(x.recul)} m)`).join(" ; ") : "";
  blocTexte(f, xt, zone.y + 18 + ht + hl, 90, `Reculs mesurés depuis les faces extérieures des murs : ${reculs}. ${T.implantationVerifiee ? "Parcelle vérifiée par un géomètre." : "Parcelle à faire vérifier par un géomètre."}`, 2.0, { col: "#5f6b76" });
  return m.brouillon;
}

// ============================================================================
// Plan d'implantation (piquetage depuis les bornes)
// ============================================================================

export function plancheImplantationParcelle(ctx: Contexte): Brouillon {
  const { a } = ctx;
  const T = a.terrain;
  const pp = parcellePlan(a.projet);
  const { min, max } = a.boite;
  const { min: b0, max: b1 } = pp.boite;
  const lo = { x: Math.min(min.x, b0.x) - 3, y: Math.min(min.y, b0.y) - 3 }, hi = { x: Math.max(max.x, b1.x) + 3, y: Math.max(max.y, b1.y) + 3 };
  const m = mettreEnPage(ctx, { id: "implantation", titre: "Plan d'implantation", categorie: "architecture", indicatif: !T.implantationVerifiee, w: hi.x - lo.x, h: hi.y - lo.y, echelles: [100, 200, 500], reserve: 10, reserveDroite: 125, reserveBas: 10 });
  const { f, zone } = m;
  placer(f, lo, hi, zone.x, zone.y, zone.w - 125, zone.h - 10);
  dessinerParcelleReelle(f, ctx, { voie: false, amenagements: false, cotes: true });
  const pn = projetDuNiveau(a.projet, a.niveau0.id);
  dessinerMurs(f, pn, { fond: true });
  // angles du bâtiment (faces extérieures) : sommets de l'emprise (A, B, C…)
  const emprise = empriseBatiment(a.projet);
  const sommets = emprise.length ? emprise[0] : [{ x: min.x, y: min.y }, { x: max.x, y: min.y }, { x: max.x, y: max.y }, { x: min.x, y: max.y }];
  const coins = sommets.slice(0, 26).map((p, i) => ({ nom: String.fromCharCode(65 + i), p }));
  // rattachement : chaque angle relié à ses deux bornes les plus proches
  const lignes = [["Point", "X géomètre", "Y géomètre", "Bornes de rattachement"]];
  for (const c of coins) {
    const P = f.P(c.p);
    f.cercleP(P.x, P.y, 1.1, "axes", EP.moyen, { fond: "#111111" });
    const centre = cx(sommets);
    const dx = c.p.x <= centre.x ? -3 : 3, dy = c.p.y <= centre.y ? 4.5 : -2.5;
    f.texteP(P.x + dx, P.y + dy, c.nom, 3, { ali: dx < 0 ? "d" : "g", gras: true, id: `impl-${c.nom}` });
    const proches = [...pp.bornes].sort((u, v) => Math.hypot(u.p.x - c.p.x, u.p.y - c.p.y) - Math.hypot(v.p.x - c.p.x, v.p.y - c.p.y)).slice(0, 2);
    for (const b of proches) f.ligne(b.p, c.p, "axes", EP.tresFin, "tirets", "#b3261e");
    const g = pp.versGeo(c.p);
    lignes.push([`${c.nom} (angle ext.)`, fmt(g.x, 3), fmt(g.y, 3), proches.map((b) => `${b.nom} : ${fmt(Math.hypot(b.p.x - c.p.x, b.p.y - c.p.y))} m`).join(" ; ")]);
  }
  for (const b of pp.bornes) lignes.push([`${b.nom} (borne)`, fmt(b.geo.x, 3), fmt(b.geo.y, 3), typeof b.z === "number" ? `altitude ${fmt(b.z)} m` : ""]);
  f.nordP(zone.x + 12, zone.y + 14, repereDe(a.projet).nord);
  titreDessin(f, zone.x + (zone.w - 125) / 2, zone.y + zone.h - 3, "Plan d'implantation", m.brouillon.echelle);
  const xt = zone.x + zone.w - 122;
  const lignesAff = lignes.slice(0, 34);
  const ht = f.tableauP(xt, zone.y + 4, [30, 26, 26, 40], lignesAff, { titre: "Coordonnées dans le repère du géomètre (piquetage)", h: 1.9 });
  m.brouillon.tableaux.push({ nom: "Coordonnées d'implantation", lignes });
  const diag = coins.length >= 4 ? Math.hypot(coins[2].p.x - coins[0].p.x, coins[2].p.y - coins[0].p.y) : 0;
  blocTexte(
    f,
    xt,
    zone.y + 10 + ht,
    118,
    `Coordonnées X, Y dans le repère du plan du géomètre (celui des bornes). Piquetage : depuis les bornes, reporter chaque angle par ses deux distances de rattachement (intersection de deux arcs), puis contrôler les côtés et la diagonale${diag ? ` AC = ${fmt(diag)} m` : ""}. Reporter les axes des murs sur des chaises d'implantation placées à 1,50 m au moins des fouilles.${T.implantationVerifiee ? "" : " Parcelle et implantation à faire vérifier par un géomètre avant les fouilles."}`,
    2.1,
  );
  if (lignes.length > 34) m.brouillon.remarques.push("Tableau limité à 33 points sur la planche (liste complète dans l'export CSV).");
  return m.brouillon;
}
