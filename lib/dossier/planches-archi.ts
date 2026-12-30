/**
 * planches-archi.ts — PLANCHES D'ARCHITECTURE
 * ===========================================
 * Plan de situation, plan de masse, plan d'implantation, plans de niveaux (1/50 et 1/100, meublés ou non),
 * plan de toiture, façades et coupes. Tout est dessiné à partir du modèle, sans IA.
 */

import type { Point } from "../modele/schema";
import { hachuresPolygone, EP, Feuille, fmt, largeurTexte } from "./dessin";
import { projetDuNiveau } from "./analyse";
import { dessinerMurs, dessinerPlanNiveau, dessinerOuvertures } from "./plan";
import { reglagesCotes } from "../cotation";
import { coupesAutomatiques, dessinerFaces, facesCoupe, facesFacade, materiauxFacade, niveaux, REPERES, type LigneCoupe } from "./elevation";
import { libelleToiture } from "./toiture";
import { NORMALE_VOIE } from "./reseaux";
import { blocTexte, legende, mettreEnPage, placer, titreDessin, type Brouillon, type Contexte } from "./contexte";
import type { Orientation } from "../vues/elevations";
import { surParcelle } from "../parcelle/controles";
import { dessinerParcelleReelle, plancheImplantationParcelle, plancheMasseParcelle, plancheSituationParcelle } from "./planches-parcelle";
import { repereDe } from "../vues/mesures";

const NOMS_ORIENT: Record<Orientation, string> = { nord: "Nord", sud: "Sud", est: "Est", ouest: "Ouest" };

/** Traits de coupe sur un plan : ligne mixte, flèches vers le regard, lettres */
export function dessinerTraitsCoupe(f: Feuille, coupes: LigneCoupe[]) {
  for (const c of coupes) {
    const A = f.P(c.a), B = f.P(c.b);
    const L = Math.hypot(B.x - A.x, B.y - A.y) || 1;
    const ux = (B.x - A.x) / L, uy = (B.y - A.y) / L;
    // regard à gauche de A→B (repère du modèle) = sur le papier (y vers le bas) : (uy, −ux)
    const gx = uy, gy = -ux;
    f.ligneP(A.x, A.y, B.x, B.y, "axes", EP.fin, "mixte", "#b3261e");
    for (const P of [A, B]) {
      f.ligneP(P.x - ux * 0, P.y, P.x + (P === A ? ux : -ux) * 6, P.y + (P === A ? uy : -uy) * 6, "axes", EP.tresFort, undefined, "#b3261e");
      const bout = { x: P.x + gx * 5, y: P.y + gy * 5 };
      f.ligneP(P.x, P.y, bout.x, bout.y, "axes", EP.moyen, undefined, "#b3261e");
      f.polyP([bout, { x: bout.x - gx * 2.2 + ux * 1.2, y: bout.y - gy * 2.2 + uy * 1.2 }, { x: bout.x - gx * 2.2 - ux * 1.2, y: bout.y - gy * 2.2 - uy * 1.2 }], "axes", EP.tresFin, { fond: "#b3261e", col: "#b3261e" });
      f.texteP(P.x - (P === A ? ux : -ux) * 3.5, P.y - (P === A ? uy : -uy) * 3.5 + 1.4, c.nom, 3.6, { ali: "c", gras: true, col: "#b3261e", c: "axes", id: `coupe-${c.nom}-${P === A ? "a" : "b"}-${f.vue.echelle}` });
    }
  }
}

// ============================================================================
// Plan de situation
// ============================================================================

export function plancheSituation(ctx: Contexte): Brouillon {
  if (surParcelle(ctx.a.projet)) return plancheSituationParcelle(ctx); // V1.8 : vraie parcelle
  const { a } = ctx;
  const T = a.terrain;
  const autour = 60;
  const m = mettreEnPage(ctx, { id: "situation", titre: "Plan de situation", categorie: "architecture", indicatif: false, w: T.largeur + 2 * autour, h: T.profondeur + 2 * autour, echelles: [1000, 2000, 5000], reserve: 5, reserveDroite: 110 });
  const { f, zone } = m;
  const o = T.origine;
  const min = { x: o.x - autour, y: o.y - autour }, max = { x: o.x + T.largeur + autour, y: o.y + T.profondeur + autour };
  placer(f, min, max, zone.x, zone.y, zone.w - 110, zone.h);
  // îlots voisins (schéma) et voie
  const nv = NORMALE_VOIE[T.voie];
  const largeurVoie = 10;
  const parcelle = [o, { x: o.x + T.largeur, y: o.y }, { x: o.x + T.largeur, y: o.y + T.profondeur }, { x: o.x, y: o.y + T.profondeur }];
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      if (!i && !j) continue;
      // les parcelles voisines ne débordent pas sur la voie
      const dx = i * (T.largeur + 2), dy = j * (T.profondeur + 2);
      const cote = nv.x * i + nv.y * j;
      if (cote > 0) continue;
      const pts = parcelle.map((p) => ({ x: p.x + dx, y: p.y + dy }));
      if (pts.some((p) => p.x < min.x || p.x > max.x || p.y < min.y || p.y > max.y)) continue;
      f.poly(pts, "terrain", EP.tresFin, { st: "tirets", col: "#8a9097" });
    }
  }
  // voie
  const voie: Point[] =
    T.voie === "sud"
      ? [{ x: min.x, y: o.y - 1 }, { x: max.x, y: o.y - 1 }, { x: max.x, y: o.y - 1 - largeurVoie }, { x: min.x, y: o.y - 1 - largeurVoie }]
      : T.voie === "nord"
        ? [{ x: min.x, y: o.y + T.profondeur + 1 }, { x: max.x, y: o.y + T.profondeur + 1 }, { x: max.x, y: o.y + T.profondeur + 1 + largeurVoie }, { x: min.x, y: o.y + T.profondeur + 1 + largeurVoie }]
        : T.voie === "ouest"
          ? [{ x: o.x - 1, y: min.y }, { x: o.x - 1, y: max.y }, { x: o.x - 1 - largeurVoie, y: max.y }, { x: o.x - 1 - largeurVoie, y: min.y }]
          : [{ x: o.x + T.largeur + 1, y: min.y }, { x: o.x + T.largeur + 1, y: max.y }, { x: o.x + T.largeur + 1 + largeurVoie, y: max.y }, { x: o.x + T.largeur + 1 + largeurVoie, y: min.y }];
  f.poly(voie, "terrain", EP.moyen, { fond: "#eceae4" });
  const cv = { x: voie.reduce((s, p) => s + p.x, 0) / 4, y: voie.reduce((s, p) => s + p.y, 0) / 4 };
  f.texte(cv, (T.nomVoie || "Voie d'accès").toUpperCase(), 2.6, { ali: "c", rot: T.voie === "est" || T.voie === "ouest" ? 90 : 0, gras: true, col: "#5f6b76" });
  // terrain du projet
  f.poly(parcelle, "terrain", EP.tresFort, { fond: "#fbe3df", col: "#b3261e" });
  f.hachures(parcelle, "beton", "#d9897f");
  dessinerMurs(f, projetDuNiveau(a.projet, a.niveau0.id), {});
  const c = { x: o.x + T.largeur / 2, y: o.y + T.profondeur / 2 };
  const pc = f.P(c);
  f.ligneP(pc.x, pc.y, pc.x + 18, pc.y - 14, "textes", EP.fin);
  f.texteP(pc.x + 19, pc.y - 15, "TERRAIN DU PROJET", 2.8, { gras: true, col: "#b3261e" });
  // nord, échelle
  f.nordP(zone.x + 12, zone.y + 14, repereDe(a.projet).nord);
  f.echelleGraphiqueP(zone.x + 6, zone.y + zone.h - 10);
  // panneau d'informations
  const x = zone.x + zone.w - 104;
  let y = zone.y + 4;
  titreDessin(f, x, y + 3, "Plan de situation", m.brouillon.echelle, "g");
  y += 14;
  const infos = [
    ["Adresse", T.adresse || ctx.infos.adresse || "à compléter"],
    ["Ville", T.ville || "à compléter"],
    ["Voie", T.nomVoie || `voie côté ${T.voie}`],
    ["Repères", T.reperes || "à compléter (carrefour, bâtiment public, point connu…)"],
    ["Coordonnées GPS", T.latitude !== undefined && T.longitude !== undefined ? `${T.latitude.toFixed(6)} ; ${T.longitude.toFixed(6)}` : "non saisies"],
    ["Terrain", `${fmt(T.largeur)} × ${fmt(T.profondeur)} m, soit ${fmt(T.largeur * T.profondeur, 0)} m²`],
  ];
  for (const [k, v] of infos) {
    f.texteP(x, y, k.toUpperCase(), 1.8, { col: "#5f6b76", gras: true });
    y += 1.5 + blocTexte(f, x, y, 100, v, 2.3);
  }
  if (T.latitude !== undefined && T.longitude !== undefined) {
    f.texteP(x, y + 2, `Carte : openstreetmap.org/?mlat=${T.latitude.toFixed(5)}&mlon=${T.longitude.toFixed(5)}`, 1.9, { col: "#1a5fa8" });
    y += 6;
  }
  blocTexte(f, x, y + 4, 100, "Schéma de localisation établi d'après les informations saisies (sans fond de carte). À compléter par un extrait du plan cadastral ou d'une carte avant le dépôt du dossier.", 2.0, { col: "#5f6b76" });
  m.brouillon.remarques.push("Schéma sans fond de carte (aucun service en ligne n'est appelé).");
  return m.brouillon;
}

// ============================================================================
// Plan de masse
// ============================================================================

/** Rectangle de la parcelle */
const rectParcelle = (ctx: Contexte) => {
  const T = ctx.a.terrain;
  const o = T.origine;
  return { x0: o.x, y0: o.y, x1: o.x + T.largeur, y1: o.y + T.profondeur };
};

/** Position du portail (le long de la limite côté rue) */
function portail(ctx: Contexte): { a: Point; b: Point } {
  const T = ctx.a.terrain;
  const P = rectParcelle(ctx);
  const entree = ctx.a.menuiseries.find((m) => m.genre === "porte" && m.exterieure);
  const mur = entree ? ctx.a.projet.murs.find((w) => w.id === entree.murId) : undefined;
  const cible = mur ? { x: (mur.debut.x + mur.fin.x) / 2, y: (mur.debut.y + mur.fin.y) / 2 } : { x: (P.x0 + P.x1) / 2, y: (P.y0 + P.y1) / 2 };
  const l = T.largeurAcces;
  const horiz = T.voie === "sud" || T.voie === "nord";
  const long = horiz ? P.x1 - P.x0 : P.y1 - P.y0;
  let s = T.acces ?? (horiz ? cible.x - P.x0 : cible.y - P.y0) - l / 2;
  s = Math.max(0.3, Math.min(long - l - 0.3, s));
  if (horiz) {
    const y = T.voie === "sud" ? P.y0 : P.y1;
    return { a: { x: P.x0 + s, y }, b: { x: P.x0 + s + l, y } };
  }
  const x = T.voie === "ouest" ? P.x0 : P.x1;
  return { a: { x, y: P.y0 + s }, b: { x, y: P.y0 + s + l } };
}

/** Parcelle, clôture, portail, voie et reculs (plans de masse et d'assainissement) */
export function dessinerParcelle(f: Feuille, ctx: Contexte, o: { cotes?: boolean; reculs?: boolean; voie?: boolean } = {}) {
  if (surParcelle(ctx.a.projet)) {
    dessinerParcelleReelle(f, ctx, o); // V1.8 : vraie parcelle
    return;
  }
  const T = ctx.a.terrain;
  const P = rectParcelle(ctx);
  const coins = [{ x: P.x0, y: P.y0 }, { x: P.x1, y: P.y0 }, { x: P.x1, y: P.y1 }, { x: P.x0, y: P.y1 }];
  if (o.voie !== false) {
    const nv = NORMALE_VOIE[T.voie];
    const l = 6;
    const [p1, p2] = T.voie === "sud" ? [coins[0], coins[1]] : T.voie === "nord" ? [coins[2], coins[3]] : T.voie === "ouest" ? [coins[3], coins[0]] : [coins[1], coins[2]];
    const voie = [p1, p2, { x: p2.x + nv.x * l, y: p2.y + nv.y * l }, { x: p1.x + nv.x * l, y: p1.y + nv.y * l }].map((p) => ({ x: p.x + nv.x * 0.6, y: p.y + nv.y * 0.6 }));
    f.poly(voie, "terrain", EP.fin, { fond: "#eceae4" });
    const c = { x: voie.reduce((s, p) => s + p.x, 0) / 4, y: voie.reduce((s, p) => s + p.y, 0) / 4 };
    f.texte({ x: c.x - (nv.y ? 0 : 0), y: c.y }, (T.nomVoie || "Voie").toUpperCase(), 2.4, { ali: "c", rot: nv.x ? 90 : 0, gras: true, col: "#5f6b76" });
  }
  // limite de propriété
  f.poly(coins, "terrain", EP.fort, { st: "mixte" });
  // clôture (avec un vide au portail)
  if (T.cloture) {
    const pt = portail(ctx);
    const inset = 0.15;
    const ci = [{ x: P.x0 + inset, y: P.y0 + inset }, { x: P.x1 - inset, y: P.y0 + inset }, { x: P.x1 - inset, y: P.y1 - inset }, { x: P.x0 + inset, y: P.y1 - inset }];
    for (let i = 0; i < 4; i++) {
      const A = ci[i], B = ci[(i + 1) % 4];
      // le côté rue est interrompu au portail
      const surRue = Math.abs((A.y + B.y) / 2 - (pt.a.y + pt.b.y) / 2) < 0.5 && T.voie !== "est" && T.voie !== "ouest" ? true : Math.abs((A.x + B.x) / 2 - (pt.a.x + pt.b.x) / 2) < 0.5 && (T.voie === "est" || T.voie === "ouest");
      if (!surRue) {
        f.ligne(A, B, "terrain", EP.moyen);
        continue;
      }
      const horiz = Math.abs(A.y - B.y) < 1e-6;
      const s1 = horiz ? Math.min(pt.a.x, pt.b.x) : Math.min(pt.a.y, pt.b.y), s2 = horiz ? Math.max(pt.a.x, pt.b.x) : Math.max(pt.a.y, pt.b.y);
      const lo = horiz ? Math.min(A.x, B.x) : Math.min(A.y, B.y), hi = horiz ? Math.max(A.x, B.x) : Math.max(A.y, B.y);
      const pt1 = (v: number) => (horiz ? { x: v, y: A.y } : { x: A.x, y: v });
      f.ligne(pt1(lo), pt1(s1), "terrain", EP.moyen);
      f.ligne(pt1(s2), pt1(hi), "terrain", EP.moyen);
      // portail : deux vantaux
      const m = (s1 + s2) / 2;
      const nvx = NORMALE_VOIE[T.voie];
      const dedans = { x: -nvx.x, y: -nvx.y };
      for (const [piv, bout] of [[s1, m], [s2, m]] as const) {
        const p0 = pt1(piv);
        const l = Math.abs(bout - piv);
        f.ligne(p0, { x: p0.x + dedans.x * l, y: p0.y + dedans.y * l }, "terrain", EP.fin);
      }
      const pm = f.P(pt1(m));
      f.texteP(pm.x, pm.y + (T.voie === "sud" ? 5 : T.voie === "nord" ? -3 : 0), `Accès — portail ${fmt(T.largeurAcces)} m`, 2.0, { ali: "c", gras: true, id: "masse-portail", halo: true });
    }
  }
  if (o.cotes) {
    f.cote(coins[0], coins[1], -9, { id: "masse-cote-s" });
    f.cote(coins[3], coins[0], -9, { id: "masse-cote-o" });
  }
  if (o.reculs) {
    const { min, max } = ctx.a.boite;
    const cx = (min.x + max.x) / 2, cy = (min.y + max.y) / 2;
    f.cote({ x: cx + 0.8, y: P.y0 }, { x: cx + 0.8, y: min.y }, 0, { id: "recul-s", attache: false });
    f.cote({ x: cx - 0.8, y: max.y }, { x: cx - 0.8, y: P.y1 }, 0, { id: "recul-n", attache: false });
    f.cote({ x: P.x0, y: cy + 0.8 }, { x: min.x, y: cy + 0.8 }, 0, { id: "recul-o", attache: false });
    f.cote({ x: max.x, y: cy - 0.8 }, { x: P.x1, y: cy - 0.8 }, 0, { id: "recul-e", attache: false });
  }
}

export function plancheMasse(ctx: Contexte): Brouillon {
  if (surParcelle(ctx.a.projet)) return plancheMasseParcelle(ctx); // V1.8 : vraie parcelle
  const { a, toit } = ctx;
  const T = a.terrain;
  const P = rectParcelle(ctx);
  const m = mettreEnPage(ctx, { id: "masse", titre: "Plan de masse", categorie: "architecture", indicatif: !T.implantationVerifiee, w: P.x1 - P.x0 + 14, h: P.y1 - P.y0 + 14, echelles: [200, 500], reserve: 12, reserveDroite: 95, reserveBas: 10 });
  const { f, zone } = m;
  placer(f, { x: P.x0 - 7, y: P.y0 - 7 }, { x: P.x1 + 7, y: P.y1 + 7 }, zone.x, zone.y, zone.w - 95, zone.h - 10);
  // espaces verts et cour (fond très clair)
  f.poly([{ x: P.x0, y: P.y0 }, { x: P.x1, y: P.y0 }, { x: P.x1, y: P.y1 }, { x: P.x0, y: P.y1 }], "terrain", 0, { fond: "#f3f7ef" });
  dessinerParcelle(f, ctx, { cotes: true, reculs: true });
  // bâtiment : pièces grisées, murs pochés, débords de toiture en tirets
  const pn = projetDuNiveau(a.projet, a.niveau0.id);
  for (const p of pn.pieces) f.poly(p.contour, "murs", 0, { fond: "#dfe2e6" });
  dessinerMurs(f, pn, {});
  const b = toit.bord;
  f.poly([{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }, { x: b.x1, y: b.y1 }, { x: b.x0, y: b.y1 }], "toiture", EP.fin, { st: "tirets" });
  for (const ar of toit.aretes.filter((x) => x.genre === "faitage" || x.genre === "aretier")) f.ligne(ar.a, ar.b, "toiture", EP.tresFin, "tirets");
  // cotes d'ensemble du bâtiment
  const { min, max } = a.boite;
  f.cote({ x: min.x, y: max.y }, { x: max.x, y: max.y }, 6, { id: "masse-bat-x" });
  f.cote({ x: max.x, y: max.y }, { x: max.x, y: min.y }, 6, { id: "masse-bat-y" });
  // entrée du bâtiment
  const entree = a.menuiseries.find((x) => x.genre === "porte" && x.exterieure);
  if (entree) {
    const mur = a.projet.murs.find((w) => w.id === entree.murId)!;
    const ov = a.projet.portes.find((p) => p.id === entree.id)!;
    const L = Math.hypot(mur.fin.x - mur.debut.x, mur.fin.y - mur.debut.y);
    const c = { x: mur.debut.x + ((mur.fin.x - mur.debut.x) * ov.position) / L, y: mur.debut.y + ((mur.fin.y - mur.debut.y) * ov.position) / L };
    const cp = f.P(c);
    const nv = NORMALE_VOIE[T.voie];
    f.ligneP(cp.x + nv.x * 9, cp.y - nv.y * 9, cp.x + nv.x * 2, cp.y - nv.y * 2, "textes", EP.moyen);
    f.polyP([{ x: cp.x + nv.x * 1.2, y: cp.y - nv.y * 1.2 }, { x: cp.x + nv.x * 3.6 + nv.y * 1.2, y: cp.y - nv.y * 3.6 + nv.x * 1.2 }, { x: cp.x + nv.x * 3.6 - nv.y * 1.2, y: cp.y - nv.y * 3.6 - nv.x * 1.2 }], "textes", EP.tresFin, { fond: "#111111" });
    f.texteP(cp.x + nv.x * 11 + (nv.x ? 0 : 2), cp.y - nv.y * 11 + 1, "Entrée", 2.2, { gras: true, id: "masse-entree", halo: true });
  }
  // niveaux
  const cb = f.P({ x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 });
  f.niveauP(cb.x - 6, cb.y + 8, 0, "sol fini RDC", "d");
  const cour = f.P({ x: P.x0 + 1.5, y: P.y0 + 2 });
  f.niveauP(cour.x, cour.y, a.alti.tn, "terrain naturel", "d");
  f.nordP(zone.x + 12, zone.y + 14, repereDe(a.projet).nord);
  titreDessin(f, zone.x + (zone.w - 95) / 2, zone.y + zone.h - 3, "Plan de masse", m.brouillon.echelle);
  f.echelleGraphiqueP(zone.x + 6, zone.y + zone.h - 8);
  // tableau des surfaces
  const S = ctx.metre.surfaces;
  const terrain = T.largeur * T.profondeur;
  const lignes = [
    ["Désignation", "Valeur"],
    ["Surface du terrain", `${fmt(terrain, 0)} m²`],
    ["Emprise au sol du bâtiment", `${fmt(S.emprise)} m²`],
    ["Coefficient d'emprise au sol", `${fmt((S.emprise / terrain) * 100, 1)} %`],
    ["Surface habitable", `${fmt(S.sh)} m²`],
    ["Surface de plancher", `${fmt(S.sdp)} m²`],
    ["Surface libre (cour, jardin)", `${fmt(terrain - S.emprise, 0)} m²`],
    ["Toiture", toit.type === "terrasse" ? "terrasse" : `${toit.type.replace("-", " ")}, ${Math.round(toit.pente * 100)} %`],
  ];
  const xt = zone.x + zone.w - 92;
  const ht = f.tableauP(xt, zone.y + 4, [56, 34], lignes, { titre: "Surfaces" });
  m.brouillon.tableaux.push({ nom: "Surfaces du plan de masse", lignes });
  legende(f, xt, zone.y + 14 + ht, "Légende", [
    { libelle: "Limite de propriété", symbole: (x, y) => f.ligneP(x - 4, y, x + 4, y, "terrain", EP.fort, "mixte") },
    { libelle: "Clôture", symbole: (x, y) => f.ligneP(x - 4, y, x + 4, y, "terrain", EP.moyen) },
    { libelle: "Débord de toiture", symbole: (x, y) => f.ligneP(x - 4, y, x + 4, y, "toiture", EP.fin, "tirets") },
    { libelle: "Bâtiment projeté", symbole: (x, y) => f.rectP(x - 4, y - 1.6, 8, 3.2, "murs", EP.fort, { fond: "#dfe2e6" }) },
  ], 90);
  blocTexte(f, xt, zone.y + zone.h - 40, 90, `Reculs mesurés depuis les faces extérieures des murs. ${T.implantationVerifiee ? "Implantation vérifiée." : "Implantation à faire vérifier par un géomètre."} Dimensions du terrain : ${a.terrainSaisi ? "saisies" : "par défaut, à remplacer par celles du titre foncier"}.`, 2.0, { col: "#5f6b76" });
  if (!a.terrainSaisi) m.brouillon.remarques.push("Terrain non saisi : parcelle par défaut autour du bâtiment (à remplacer par les dimensions réelles).");
  return m.brouillon;
}

// ============================================================================
// Plan d'implantation
// ============================================================================

export function plancheImplantation(ctx: Contexte): Brouillon {
  if (surParcelle(ctx.a.projet)) return plancheImplantationParcelle(ctx); // V1.8 : vraie parcelle
  const { a } = ctx;
  const T = a.terrain;
  const ref = T.reference;
  const { min, max } = a.boite;
  const lo = { x: Math.min(min.x, ref.x) - 3, y: Math.min(min.y, ref.y) - 3 }, hi = { x: Math.max(max.x, ref.x) + 3, y: Math.max(max.y, ref.y) + 3 };
  const m = mettreEnPage(ctx, { id: "implantation", titre: "Plan d'implantation", categorie: "architecture", indicatif: !T.implantationVerifiee, w: hi.x - lo.x, h: hi.y - lo.y, echelles: [100, 200, 500], reserve: 10, reserveDroite: 115, reserveBas: 10 });
  const { f, zone } = m;
  placer(f, lo, hi, zone.x, zone.y, zone.w - 115, zone.h - 10);
  const pn = projetDuNiveau(a.projet, a.niveau0.id);
  dessinerMurs(f, pn, { fond: true });
  // limites de la parcelle visibles dans le cadre
  // (limites découpées à la zone dessinée pour ne pas sortir du cadre)
  const P0 = rectParcelle(ctx);
  const P = { x0: Math.max(P0.x0, lo.x), y0: Math.max(P0.y0, lo.y), x1: Math.min(P0.x1, hi.x), y1: Math.min(P0.y1, hi.y) };
  if (P0.x0 >= lo.x) f.ligne({ x: P.x0, y: P.y0 }, { x: P.x0, y: P.y1 }, "terrain", EP.fin, "mixte");
  if (P0.x1 <= hi.x) f.ligne({ x: P.x1, y: P.y0 }, { x: P.x1, y: P.y1 }, "terrain", EP.fin, "mixte");
  if (P0.y0 >= lo.y) f.ligne({ x: P.x0, y: P.y0 }, { x: P.x1, y: P.y0 }, "terrain", EP.fin, "mixte");
  if (P0.y1 <= hi.y) f.ligne({ x: P.x0, y: P.y1 }, { x: P.x1, y: P.y1 }, "terrain", EP.fin, "mixte");
  // angles (faces extérieures) et axes des murs extérieurs
  const coins = [
    { nom: "A", p: { x: min.x, y: min.y } },
    { nom: "B", p: { x: max.x, y: min.y } },
    { nom: "C", p: { x: max.x, y: max.y } },
    { nom: "D", p: { x: min.x, y: max.y } },
  ];
  const axes: { nom: string; p: Point }[] = [];
  for (const w of pn.murs.filter((x) => a.exterieurs.has(x.id))) {
    for (const p of [w.debut, w.fin]) if (!axes.some((q) => Math.hypot(q.p.x - p.x, q.p.y - p.y) < 0.02)) axes.push({ nom: "", p });
  }
  axes.sort((p, q) => Math.round((p.p.y - q.p.y) * 100) || p.p.x - q.p.x);
  axes.forEach((q, i) => (q.nom = `a${i + 1}`));
  // borne de référence
  const R = f.P(ref);
  f.cercleP(R.x, R.y, 2.2, "axes", EP.moyen, { col: "#b3261e" });
  f.ligneP(R.x - 3.5, R.y, R.x + 3.5, R.y, "axes", EP.fin, undefined, "#b3261e");
  f.ligneP(R.x, R.y - 3.5, R.x, R.y + 3.5, "axes", EP.fin, undefined, "#b3261e");
  f.texteP(R.x + 3, R.y + 5, `${ref.nom} (0,00 ; 0,00)`, 2.4, { gras: true, col: "#b3261e", id: "impl-ref" });
  for (const c of coins) {
    const p = f.P(c.p);
    f.cercleP(p.x, p.y, 1.1, "axes", EP.moyen, { fond: "#111111" });
    const dx = c.p.x <= (min.x + max.x) / 2 ? -3 : 3, dy = c.p.y <= (min.y + max.y) / 2 ? 4.5 : -2.5;
    f.texteP(p.x + dx, p.y + dy, c.nom, 3, { ali: dx < 0 ? "d" : "g", gras: true, id: `impl-${c.nom}` });
    f.ligne(ref, c.p, "axes", EP.tresFin, "tirets", "#b3261e");
  }
  for (const q of axes) {
    const p = f.P(q.p);
    f.cercleP(p.x, p.y, 0.6, "axes", EP.fin);
    f.texteP(p.x + 1.2, p.y - 1.2, q.nom, 1.7, { col: "#2f3a45", id: `impl-${q.nom}`, halo: true });
  }
  // cotes de rattachement depuis la borne
  f.cote({ x: ref.x, y: min.y - 1.2 }, { x: min.x, y: min.y - 1.2 }, 0, { attache: false, id: "impl-dx" });
  f.cote({ x: min.x - 1.2, y: ref.y }, { x: min.x - 1.2, y: min.y }, 0, { attache: false, id: "impl-dy" });
  f.cote({ x: min.x, y: max.y }, { x: max.x, y: max.y }, 8, { id: "impl-L" });
  f.cote({ x: max.x, y: max.y }, { x: max.x, y: min.y }, 8, { id: "impl-l" });
  f.nordP(zone.x + 12, zone.y + 14, repereDe(a.projet).nord);
  titreDessin(f, zone.x + (zone.w - 115) / 2, zone.y + zone.h - 3, "Plan d'implantation", m.brouillon.echelle);
  // tableau des coordonnées
  const rel = (p: Point) => ({ x: p.x - ref.x, y: p.y - ref.y });
  const lignes = [["Point", "X (m)", "Y (m)", `Distance à ${ref.nom}`]];
  for (const c of [...coins, ...axes]) {
    const r = rel(c.p);
    lignes.push([c.nom + (c.nom.length === 1 ? " (angle ext.)" : " (axe mur)"), fmt(r.x), fmt(r.y), fmt(Math.hypot(r.x, r.y))]);
  }
  const xt = zone.x + zone.w - 112;
  const lignesAff = lignes.slice(0, 32);
  const ht = f.tableauP(xt, zone.y + 4, [40, 20, 20, 30], lignesAff, { titre: `Coordonnées par rapport à la borne ${ref.nom}`, h: 2.0 });
  m.brouillon.tableaux.push({ nom: "Coordonnées d'implantation", lignes });
  const diag = Math.hypot(max.x - min.x, max.y - min.y);
  blocTexte(
    f,
    xt,
    zone.y + 10 + ht,
    108,
    `Axe X vers l'est, axe Y vers le nord, origine sur la borne ${ref.nom}. Piquetage : implanter les angles A, B, C, D (faces extérieures des murs) puis contrôler les diagonales : AC = BD = ${fmt(diag)} m. Reporter les axes des murs sur des chaises d'implantation placées à 1,50 m au moins des fouilles.${T.implantationVerifiee ? "" : " Implantation à faire vérifier par un géomètre avant les fouilles."}`,
    2.1,
  );
  if (lignes.length > 32) m.brouillon.remarques.push(`Tableau limité à 31 points sur la planche (liste complète dans l'export CSV).`);
  return m.brouillon;
}

// ============================================================================
// Plans de niveaux
// ============================================================================

export function plancheNiveau(ctx: Contexte, niveauId: string, echelle: 50 | 100, meuble: boolean): Brouillon {
  const { a } = ctx;
  const niveau = a.niveaux.find((n) => n.id === niveauId)!;
  const projet = projetDuNiveau(meuble ? a.meuble : a.projet, niveauId);
  const { min, max } = a.boite;
  const id = `niveau-${niveauId}-${echelle}${meuble ? "-meuble" : ""}`;
  const titre = `Plan ${niveau.nom.toLowerCase().startsWith("rez") ? "du " : "— "}${niveau.nom.toLowerCase()} ${meuble ? "meublé" : "non meublé"} — 1/${echelle}`;
  const m = mettreEnPage(ctx, { id, titre: titre.replace(/ — 1\/\d+$/, ""), categorie: "architecture", indicatif: false, w: max.x - min.x, h: max.y - min.y, echelles: [echelle], reserve: 36, reserveBas: 12, reserveDroite: 0 });
  const { f, zone } = m;
  placer(f, min, max, zone.x, zone.y, zone.w, zone.h - 12);
  dessinerPlanNiveau(f, projet, a, {
    meuble,
    cotes: "detail",
    cotesInterieures: echelle === 50,
    pieces: "complet",
    alleges: false, // allèges écrites par les cotes d'ouvertures (« FE1 120 × 125, all. 95 »)
    prefixe: `${id}-`,
  });
  dessinerTraitsCoupe(f, ctx.coupes);
  f.nordP(zone.x + 12, zone.y + 14, repereDe(a.projet).nord);
  titreDessin(f, zone.x + zone.w / 2, zone.y + zone.h - 3, titre.replace(/ — 1\/\d+$/, ""), m.brouillon.echelle);
  f.echelleGraphiqueP(zone.x + 6, zone.y + zone.h - 8);
  f.texteP(zone.x + zone.w - 2, zone.y + 4, `Cotes en ${reglagesCotes(a.projet).unite === "cm" ? "centimètres" : "mètres"}, menuiseries en cm (L × H, all. = allège) · ±0,00 = sol fini du rez-de-chaussée · HSP = hauteur sous plafond`, 1.9, { ali: "d", col: "#5f6b76" });
  if (meuble && a.meublesAjoutes) m.brouillon.remarques.push("Mobilier proposé automatiquement (le plan validé n'en comportait pas ou pas dans toutes les pièces).");
  return m.brouillon;
}

// ============================================================================
// Plan de toiture
// ============================================================================

export function plancheToiture(ctx: Contexte): Brouillon {
  const { a, toit } = ctx;
  const b = toit.bord;
  const m = mettreEnPage(ctx, { id: "toiture", titre: "Plan de toiture", categorie: "architecture", indicatif: false, w: b.x1 - b.x0, h: b.y1 - b.y0, echelles: [100, 50, 200], reserve: 24, reserveDroite: 85, reserveBas: 12 });
  const { f, zone } = m;
  placer(f, { x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 }, zone.x, zone.y, zone.w - 85, zone.h - 12);
  // murs sous la toiture (cachés)
  const mm = toit.murs;
  f.poly([{ x: mm.x0, y: mm.y0 }, { x: mm.x1, y: mm.y0 }, { x: mm.x1, y: mm.y1 }, { x: mm.x0, y: mm.y1 }], "murs", EP.fin, { st: "tirets", col: "#6b737b" });
  // pans : remplissage et lignes de la tôle dans le sens de la pente
  for (const pan of toit.pans) {
    const pts = pan.pts.map((q) => ({ x: q.x, y: q.y }));
    f.poly(pts, "toiture", 0, { fond: toit.type === "terrasse" ? "#eef0f2" : "#f2f4f6" });
    if (toit.type !== "terrasse" && pan.descente) {
      const ang = (Math.atan2(-pan.descente.y, pan.descente.x) * 180) / Math.PI; // angle papier (y vers le bas)
      for (const [x1, y1, x2, y2] of hachuresPolygone(pts.map((p) => f.P(p)), ang, Math.max(1.2, 0.25 * f.k))) f.ligneP(x1, y1, x2, y2, "toiture", EP.tresFin, undefined, "#9aa3ab");
    }
  }
  for (const ar of toit.aretes) {
    const ep = ar.genre === "faitage" ? EP.fort : ar.genre === "acrotere" ? EP.moyen : EP.moyen;
    f.ligne(ar.a, ar.b, "toiture", ep);
  }
  if (toit.type === "terrasse") {
    const e = 0.1;
    f.poly([{ x: b.x0 + e, y: b.y0 + e }, { x: b.x1 - e, y: b.y0 + e }, { x: b.x1 - e, y: b.y1 - e }, { x: b.x0 + e, y: b.y1 - e }], "toiture", EP.moyen);
  }
  // flèches de pente (vers l'égout) et pourcentage
  for (const pan of toit.pans) {
    const c = { x: pan.pts.reduce((s, q) => s + q.x, 0) / pan.pts.length, y: pan.pts.reduce((s, q) => s + q.y, 0) / pan.pts.length };
    const d = pan.descente ?? (toit.type === "terrasse" ? { sud: { x: 0, y: -1 }, nord: { x: 0, y: 1 }, ouest: { x: -1, y: 0 }, est: { x: 1, y: 0 } }[toit.egouts[0]] : null);
    if (!d) continue;
    const L = Math.min(1.6, Math.min(b.x1 - b.x0, b.y1 - b.y0) / 5);
    const p1 = f.P({ x: c.x - d.x * L, y: c.y - d.y * L }), p2 = f.P({ x: c.x + d.x * L, y: c.y + d.y * L });
    f.ligneP(p1.x, p1.y, p2.x, p2.y, "toiture", EP.moyen);
    const ux = (p2.x - p1.x) / (Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1), uy = (p2.y - p1.y) / (Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1);
    f.polyP([p2, { x: p2.x - ux * 2.6 - uy * 1.1, y: p2.y - uy * 2.6 + ux * 1.1 }, { x: p2.x - ux * 2.6 + uy * 1.1, y: p2.y - uy * 2.6 - ux * 1.1 }], "toiture", EP.tresFin, { fond: "#111111" });
    const pc = f.P(c);
    f.texteP(pc.x + uy * 3.2, pc.y - ux * 3.2 + 0.8, `${Math.round(toit.pente * 100)} %`, 2.4, { ali: "c", gras: true, halo: true, id: `toit-pente-${pan.nom}` });
  }
  // gouttières et descentes d'eaux pluviales
  for (const g of toit.gouttieres) {
    const mid = { x: (g.a.x + g.b.x) / 2, y: (g.a.y + g.b.y) / 2 };
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    const n = Math.abs(g.a.y - g.b.y) < 1e-6 ? { x: 0, y: Math.sign(mid.y - cy) } : { x: Math.sign(mid.x - cx), y: 0 };
    f.ligne({ x: g.a.x + n.x * 0.1, y: g.a.y + n.y * 0.1 }, { x: g.b.x + n.x * 0.1, y: g.b.y + n.y * 0.1 }, "toiture", EP.fin, undefined, "#1a5fa8");
  }
  toit.descentes.forEach((d, i) => {
    const p = f.P(d.p);
    f.cercleP(p.x, p.y, Math.max(0.9, 0.06 * f.k), "toiture", EP.fin, { fond: "#1a5fa8", col: "#1a5fa8" });
    f.texteP(p.x + 2, p.y - 1.5, `EP Ø${d.diametre}`, 1.8, { col: "#1a5fa8", id: `toit-ep-${i}`, halo: true });
  });
  // niveaux et cotes
  const faites = toit.aretes.filter((x) => x.genre === "faitage");
  if (faites.length) {
    const fa = faites[0];
    const p = f.P({ x: (fa.a.x + fa.b.x) / 2, y: (fa.a.y + fa.b.y) / 2 });
    f.texteP(p.x + 2, p.y - 1.4, `Faîtage +${fmt(toit.zHaut)}`, 2.0, { gras: true, halo: true, id: "toit-faitage" });
  } else if (toit.type === "terrasse") {
    const p = f.P({ x: b.x0 + 0.3, y: b.y1 - 0.4 });
    f.texteP(p.x + 2, p.y + 3, `Acrotère +${fmt(toit.zHaut)}`, 2.0, { gras: true, halo: true, id: "toit-acrotere" });
  }
  f.cote({ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }, -10, { id: "toit-L" });
  f.cote({ x: b.x0, y: b.y1 }, { x: b.x0, y: b.y0 }, -10, { id: "toit-l" });
  if (toit.debord > 0) f.cote({ x: b.x1, y: (b.y0 + b.y1) / 2 }, { x: mm.x1, y: (b.y0 + b.y1) / 2 }, 0, { attache: false, id: "toit-debord" });
  // versants : largeur projetée de l'égout au faîtage, dans le sens de la pente, et longueur du rampant
  if (toit.type !== "terrasse") {
    toit.pans.forEach((pan, i) => {
      if (!pan.descente) return;
      const L = Math.hypot(pan.descente.x, pan.descente.y) || 1;
      const u = { x: pan.descente.x / L, y: pan.descente.y / L };
      const proj = pan.pts.map((q) => q.x * u.x + q.y * u.y);
      const s0 = Math.min(...proj), s1 = Math.max(...proj);
      if (s1 - s0 < 0.8) return;
      const c = pan.pts.reduce((acc, q) => ({ x: acc.x + q.x / pan.pts.length, y: acc.y + q.y / pan.pts.length }), { x: 0, y: 0 });
      const t = c.x * -u.y + c.y * u.x; // position transversale du centre du pan
      const v = { x: -u.y, y: u.x };
      const decal = 0.9; // à côté de la flèche de pente
      const A = { x: u.x * s0 + v.x * (t + decal), y: u.y * s0 + v.y * (t + decal) }, B = { x: u.x * s1 + v.x * (t + decal), y: u.y * s1 + v.y * (t + decal) };
      f.cote(A, B, 0, { attache: false, id: `toit-versant-${i}`, h: 1.9 });
      const rampant = (s1 - s0) * Math.sqrt(1 + toit.pente * toit.pente);
      const q = f.P({ x: (A.x + B.x) / 2 + v.x * 0.6, y: (A.y + B.y) / 2 + v.y * 0.6 });
      f.texteP(q.x, q.y, `rampant ${fmt(rampant)} m`, 1.7, { ali: "c", halo: true, col: "#2f3a45", id: `toit-rampant-${i}` });
    });
  }
  f.nordP(zone.x + 12, zone.y + 14, repereDe(a.projet).nord);
  titreDessin(f, zone.x + (zone.w - 85) / 2, zone.y + zone.h - 3, "Plan de toiture", m.brouillon.echelle);
  const xt = zone.x + zone.w - 82;
  let y = zone.y + 4;
  f.texteP(xt, y + 3, "Caractéristiques", 2.6, { gras: true });
  y += 6;
  y += blocTexte(f, xt, y, 80, libelleToiture(toit) + ".", 2.1);
  y += blocTexte(f, xt, y, 80, `Surface projetée : ${fmt(toit.surfaceProjetee, 1)} m² — surface développée : ${fmt(toit.surfaceRampant, 1)} m².`, 2.1);
  y += blocTexte(f, xt, y, 80, `${toit.descentes.length} descente(s) d'eaux pluviales (≈ 1 pour 60 m² de toiture), ${toit.gouttieres.length ? "gouttières le long des égouts" : "évacuation par gargouilles ou traversées d'acrotère"}.`, 2.1);
  if (!a.toitureSaisie) y += blocTexte(f, xt, y, 80, "Toiture générée avec les réglages par défaut (modifiables dans l'onglet Dossier).", 2.0, { col: "#5f6b76" });
  legende(f, xt, y + 6, "Légende", [
    { libelle: "Faîtage", symbole: (x, yy) => f.ligneP(x - 4, yy, x + 4, yy, "toiture", EP.fort) },
    { libelle: "Égout, rive, arêtier", symbole: (x, yy) => f.ligneP(x - 4, yy, x + 4, yy, "toiture", EP.moyen) },
    { libelle: "Gouttière", symbole: (x, yy) => f.ligneP(x - 4, yy, x + 4, yy, "toiture", EP.fin, undefined, "#1a5fa8") },
    { libelle: "Descente d'eaux pluviales", symbole: (x, yy) => f.cercleP(x, yy, 1, "toiture", EP.fin, { fond: "#1a5fa8", col: "#1a5fa8" }) },
    { libelle: "Murs (sous la toiture)", symbole: (x, yy) => f.ligneP(x - 4, yy, x + 4, yy, "murs", EP.fin, "tirets") },
    { libelle: "Sens de la pente", symbole: (x, yy) => f.ligneP(x - 4, yy, x + 4, yy, "toiture", EP.moyen) },
  ]);
  return m.brouillon;
}

// ============================================================================
// Façades
// ============================================================================

/** V2 : altitudes des planchers d'étage (repères +2,96, +5,92…) sous l'arase du toit */
function reperesEtages(a: Contexte["a"], zArase: number): { z: number; libelle: string }[] {
  return [...a.projet.niveaux]
    .filter((n) => Math.abs(n.altitude) > 0.05 && n.altitude < zArase - 0.3)
    .sort((x, y) => x.altitude - y.altitude)
    .map((n) => ({ z: n.altitude, libelle: n.nom }));
}

/** Cotes verticales en chaîne : sol fini, chaque étage, arase */
function chaineEtages(a: Contexte["a"], zArase: number): number[] {
  return [0, ...reperesEtages(a, zArase).filter((r) => r.z > 0).map((r) => r.z), zArase];
}

export function plancheFacade(ctx: Contexte, o: Orientation): Brouillon {
  const { a, toit } = ctx;
  const d = facesFacade(a, toit, o);
  const m = mettreEnPage(ctx, { id: `facade-${o}`, titre: `Façade ${NOMS_ORIENT[o]}`, categorie: "architecture", indicatif: false, w: d.hmax - d.hmin + 1, h: d.zmax - d.zmin + 0.6, echelles: [50, 100], reserve: 22, reserveDroite: 70, reserveBas: 12 });
  const { f, zone } = m;
  placer(f, { x: d.hmin - 0.5, y: d.zmin - 0.3 }, { x: d.hmax + 0.5, y: d.zmax + 0.3 }, zone.x + 8, zone.y, zone.w - 78, zone.h - 12);
  dessinerFaces(f, d.faces);
  // terrain naturel
  f.hachures([{ x: d.hmin - 1, y: a.alti.tn }, { x: d.hmax + 1, y: a.alti.tn }, { x: d.hmax + 1, y: a.alti.tn - 0.25 }, { x: d.hmin - 1, y: a.alti.tn - 0.25 }], "terre");
  f.ligne({ x: d.hmin - 1, y: a.alti.tn }, { x: d.hmax + 1, y: a.alti.tn }, "terrain", EP.tresFort);
  // niveaux à gauche
  const r = REPERES[o];
  const xs = [a.boite.min, a.boite.max, { x: a.boite.min.x, y: a.boite.max.y }, { x: a.boite.max.x, y: a.boite.min.y }].map(r.h);
  const h1 = Math.min(...xs), h2 = Math.max(...xs);
  const vals = [
    { z: a.alti.tn, libelle: "TN" },
    { z: 0, libelle: "sol fini" },
    ...reperesEtages(a, toit.zArase),
    { z: toit.zArase, libelle: toit.type === "terrasse" ? "arase / sous dalle" : "arase des murs" },
    { z: toit.zHaut, libelle: toit.type === "terrasse" ? "acrotère" : "faîtage" },
  ];
  if (toit.type !== "terrasse" && Math.abs(toit.zEgout - toit.zArase) > 0.05) vals.push({ z: toit.zEgout, libelle: "égout" });
  niveaux(f, f.X(d.hmin - 0.5) - 2, vals, "g");
  // cotes verticales à droite, longueur en bas
  const xc = d.hmax + 0.4;
  f.cote({ x: xc, y: a.alti.tn }, { x: xc, y: 0 }, -6, { id: `fac-${o}-v0`, h: 1.9 });
  const chF = chaineEtages(a, toit.zArase);
  for (let k = 0; k + 1 < chF.length; k++) f.cote({ x: xc, y: chF[k] }, { x: xc, y: chF[k + 1] }, -6, { id: k ? `fac-${o}-v1-${k}` : `fac-${o}-v1`, h: 1.9 });
  if (toit.zHaut - toit.zArase > 0.05) {
    // toiture : arase → égout → faîtage (toit en pente), arase → acrotère (terrasse)
    const zs = toit.type !== "terrasse" && toit.zEgout - toit.zArase > 0.05 && toit.zHaut - toit.zEgout > 0.05 ? [toit.zArase, toit.zEgout, toit.zHaut] : [toit.zArase, toit.zHaut];
    for (let k = 0; k + 1 < zs.length; k++) f.cote({ x: xc, y: zs[k] }, { x: xc, y: zs[k + 1] }, -6, { id: k ? `fac-${o}-v2-${k}` : `fac-${o}-v2`, h: 1.9 });
  }
  f.cote({ x: xc, y: a.alti.tn }, { x: xc, y: toit.zHaut }, -13, { id: `fac-${o}-vt`, h: 1.9 });
  // allèges et linteaux : chaîne verticale sol fini → allège → linteau → plafond, à côté d'une fenêtre par niveau
  const fenetres = d.faces.filter((fc) => fc.fond === "#e3eef8");
  const profMin = Math.min(...fenetres.map((fc) => fc.prof));
  const sols = [...a.niveaux].sort((p, q) => p.altitude - q.altitude);
  const vues = new Set<string>();
  for (const fc of fenetres.filter((x) => x.prof <= profMin + 0.6).sort((p, q) => Math.min(...p.pts.map((t) => t[0])) - Math.min(...q.pts.map((t) => t[0])))) {
    const hs = fc.pts.map((t) => t[0]), zf = fc.pts.map((t) => t[1]);
    const zb = Math.min(...zf), zt = Math.max(...zf);
    const niv = [...sols].reverse().find((n) => n.altitude <= zb + 0.01);
    if (!niv || vues.has(niv.id) || zb - niv.altitude < 0.3) continue;
    vues.add(niv.id);
    const x = Math.min(...hs) - 0.25;
    const plafond = niv.altitude + niv.hauteur;
    const ch = [niv.altitude, zb, zt, ...(plafond - zt > 0.05 ? [plafond] : [])];
    for (let k = 0; k + 1 < ch.length; k++) f.cote({ x, y: ch[k] }, { x, y: ch[k + 1] }, 0, { attache: false, id: `fac-${o}-all-${niv.id}-${k}`, h: 1.7 });
  }
  f.cote({ x: h1, y: a.alti.tn - 0.3 }, { x: h2, y: a.alti.tn - 0.3 }, -4, { id: `fac-${o}-h` });
  // matériaux (étiquettes avec renvois)
  const mats = materiauxFacade(a, toit);
  const xt = zone.x + zone.w - 66;
  f.texteP(xt, zone.y + 6, "Matériaux", 2.6, { gras: true });
  const cibles: { x: number; y: number }[] = [
    { x: h1 + 0.35, y: 1.3 },
    (() => {
      const fen = d.faces.find((fc) => fc.fond === "#e3eef8");
      return fen ? { x: (fen.pts[0][0] + fen.pts[1][0]) / 2, y: (fen.pts[0][1] + fen.pts[2][1]) / 2 } : { x: (h1 + h2) / 2, y: 1.5 };
    })(),
    { x: (h1 + h2) / 2 + 0.2, y: toit.type === "terrasse" ? toit.zHaut - 0.15 : toit.zHaut - Math.min(0.4, (toit.zHaut - toit.zArase) / 3) },
    { x: h1 + 0.6, y: -0.1 },
  ];
  mats.forEach((t, i) => {
    const y = zone.y + 14 + i * 12;
    const h = blocTexte(f, xt + 6, y - 2.6, 58, t, 2.1);
    f.cercleP(xt + 2, y - 0.8, 2, "textes", EP.fin);
    f.texteP(xt + 2, y, String(i + 1), 2, { ali: "c", gras: true });
    void h;
    const c = cibles[i] ?? cibles[0];
    const P = f.P(c);
    f.cercleP(P.x, P.y, 2, "textes", EP.fin, { fond: "#ffffff" });
    f.texteP(P.x, P.y + 0.8, String(i + 1), 2, { ali: "c", gras: true, id: `fac-${o}-mat-${i}` });
  });
  titreDessin(f, zone.x + (zone.w - 70) / 2, zone.y + zone.h - 3, `Façade ${NOMS_ORIENT[o]}`, m.brouillon.echelle);
  f.texteP(zone.x + 2, zone.y + zone.h - 8, `Vue depuis le ${o === "nord" ? "nord" : o === "sud" ? "sud" : o === "est" ? "côté est" : "côté ouest"} · niveaux en mètres par rapport au sol fini (±0,00)`, 1.9, { col: "#5f6b76" });
  return m.brouillon;
}

// ============================================================================
// Coupes
// ============================================================================

export function plancheCoupe(ctx: Contexte, c: LigneCoupe): Brouillon {
  const { a, toit, st } = ctx;
  const d = facesCoupe(a, toit, st, c);
  const m = mettreEnPage(ctx, { id: `coupe-${c.nom}`, titre: `Coupe ${c.nom}-${c.nom}${c.auto ? "" : " (tracée)"}`, categorie: "architecture", indicatif: false, w: d.hmax - d.hmin + 1, h: d.zmax - d.zmin + 0.6, echelles: [50, 100], reserve: 20, reserveDroite: 72, reserveBas: 12 });
  const { f, zone } = m;
  placer(f, { x: d.hmin - 0.5, y: d.zmin - 0.3 }, { x: d.hmax + 0.5, y: d.zmax + 0.3 }, zone.x + 8, zone.y, zone.w - 80, zone.h - 12);
  // terrain naturel de part et d'autre du bâtiment
  const premier = d.coupes[0], dernier = d.coupes[d.coupes.length - 1];
  const tn = a.alti.tn;
  if (premier && dernier) {
    for (const [x1, x2] of [[d.hmin - 0.5, premier.h1], [dernier.h2, d.hmax + 0.5]] as const) {
      if (x2 - x1 < 0.05) continue;
      f.hachures([{ x: x1, y: tn }, { x: x2, y: tn }, { x: x2, y: tn - st.profondeur - 0.1 }, { x: x1, y: tn - st.profondeur - 0.1 }], "terre");
      f.ligne({ x: x1, y: tn }, { x: x2, y: tn }, "terrain", EP.tresFort);
    }
  }
  dessinerFaces(f, d.faces);
  for (const [h1, h2, zp] of d.plafonds) if (h2 - h1 > 0.1) f.ligne({ x: h1, y: zp }, { x: h2, y: zp }, "murs", EP.moyen);
  // niveaux
  const vals = [
    { z: tn - st.profondeur, libelle: "fond de fouille" },
    { z: tn, libelle: "TN" },
    { z: 0, libelle: "sol fini" },
    ...reperesEtages(a, toit.zArase),
    { z: toit.zArase, libelle: "arase" },
    { z: toit.zHaut, libelle: toit.type === "terrasse" ? "acrotère" : "faîtage" },
  ];
  const zPlafond = d.plafonds[0]?.[2] ?? a.alti.hsp; // plafond du dernier niveau, sous le toit
  if (toit.type !== "terrasse" && Math.abs(zPlafond - toit.zArase) > 0.05) vals.push({ z: zPlafond, libelle: "plafond" });
  niveaux(f, f.X(d.hmin - 0.5) - 2, vals.filter((v) => v.z <= d.zmax + 0.05), "g"); // une coupe peut ne pas traverser la partie la plus haute
  // hauteurs sous plafond dans chaque espace entre murs coupés
  for (let i = 0; i + 1 < d.coupes.length; i++) {
    const h1 = d.coupes[i].h2, h2 = d.coupes[i + 1].h1;
    if (h2 - h1 < 1.0) continue;
    const x = h1 + Math.min(0.5, (h2 - h1) / 4);
    const haut = toit.type === "terrasse" && a.projet.niveaux.length <= 1 ? toit.zArase : a.alti.hsp;
    f.cote({ x, y: 0 }, { x, y: haut }, 0, { attache: false, texte: `HSP ${fmt(haut)}`, id: `coupe-${c.nom}-hsp-${i}`, h: 1.9 });
  }
  // cotes verticales
  const xc = d.hmax + 0.3;
  f.cote({ x: xc, y: tn - st.profondeur }, { x: xc, y: tn }, -6, { id: `coupe-${c.nom}-v0`, h: 1.9 });
  f.cote({ x: xc, y: tn }, { x: xc, y: 0 }, -6, { id: `coupe-${c.nom}-v1`, h: 1.9 });
  const chC = chaineEtages(a, toit.zArase);
  for (let k = 0; k + 1 < chC.length; k++) f.cote({ x: xc, y: chC[k] }, { x: xc, y: chC[k + 1] }, -6, { id: k ? `coupe-${c.nom}-v2-${k}` : `coupe-${c.nom}-v2`, h: 1.9 });
  if (toit.zHaut - toit.zArase > 0.05 && toit.zHaut <= d.zmax + 0.05) {
    const zs = toit.type !== "terrasse" && toit.zEgout - toit.zArase > 0.05 && toit.zHaut - toit.zEgout > 0.05 ? [toit.zArase, toit.zEgout, toit.zHaut] : [toit.zArase, toit.zHaut];
    for (let k = 0; k + 1 < zs.length; k++) f.cote({ x: xc, y: zs[k] }, { x: xc, y: zs[k + 1] }, -6, { id: k ? `coupe-${c.nom}-v3-${k}` : `coupe-${c.nom}-v3`, h: 1.9 });
  }
  f.cote({ x: xc, y: tn }, { x: xc, y: Math.min(toit.zHaut, d.zmax) }, -13, { id: `coupe-${c.nom}-vt`, h: 1.9 });
  // annotations
  const xt = zone.x + zone.w - 68;
  let y = zone.y + 6;
  f.texteP(xt, y, "Composition", 2.6, { gras: true });
  y += 5;
  const sem = st.semelles.find((s) => s.porteur) ?? st.semelles[0];
  const textes = [
    toit.type === "terrasse" ? `Dalle de toiture en béton armé ${Math.round((st.dalleToiture ?? 0.16) * 100)} cm, forme de pente et étanchéité, acrotère ${fmt(toit.acrotere)} m` : `${libelleToiture(toit)} ; faux plafond à ${fmt(a.alti.hsp)} m`,
    `Chaînage haut en béton armé ${st.poutres.find((p) => p.genre === "chainage")?.section ?? "20×20"} cm sur les murs porteurs`,
    "Murs en maçonnerie hachurée (couche porteuse), enduits intérieur et extérieur",
    `Dallage en béton ${Math.round(st.dallage * 100)} cm sur hérisson de 15 cm et film polyane`,
    "Longrine (chaînage bas) 20 cm et soubassement en agglos pleins",
    sem ? `Semelle filante ${sem.repere} : ${fmt(sem.largeur)} × ${fmt(sem.hauteur)} m sur béton de propreté 5 cm, fond de fouille à ${fmt(st.profondeur)} m sous le TN` : "Semelles filantes",
  ];
  for (const t of textes) y += 1.2 + blocTexte(f, xt, y, 64, "• " + t, 2.0);
  // plan de repérage
  const { min, max } = a.boite;
  const wr = 60, hr = 40;
  const yr = zone.y + zone.h - hr - 16;
  const fr = new Feuille();
  const kr = Math.min(wr / (max.x - min.x + 4), hr / (max.y - min.y + 4));
  fr.vue = { echelle: 1000 / kr, ox: 0, oy: 0 };
  placer(fr, { x: min.x - 2, y: min.y - 2 }, { x: max.x + 2, y: max.y + 2 }, xt, yr, wr, hr);
  fr.poly([min, { x: max.x, y: min.y }, max, { x: min.x, y: max.y }], "murs", EP.moyen, { fond: "#e6e8ea" });
  dessinerTraitsCoupe(fr, [c]);
  for (const p of fr.prims) f.prims.push(p);
  f.texteP(xt, yr - 2, "Repérage de la coupe", 2.0, { gras: true });
  titreDessin(f, zone.x + (zone.w - 72) / 2, zone.y + zone.h - 3, `Coupe ${c.nom}-${c.nom}`, m.brouillon.echelle);
  f.texteP(zone.x + 2, zone.y + zone.h - 8, "Éléments coupés hachurés · éléments vus en trait fin · niveaux en mètres (±0,00 = sol fini)", 1.9, { col: "#5f6b76" });
  void largeurTexte;
  void dessinerOuvertures;
  return m.brouillon;
}

export { coupesAutomatiques };
