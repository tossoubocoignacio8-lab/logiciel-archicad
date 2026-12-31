/**
 * metre.ts — MÉTRÉ QUANTITATIF, SURFACES ET DEVIS ESTIMATIF
 * =========================================================
 *
 * Toutes les quantités sont calculées à partir du modèle (longueurs à l'axe des murs, comme un métré
 * manuel) et des ouvrages indicatifs calculés par structure.ts, toiture.ts et reseaux.ts.
 * Les ratios d'acier et de blocs sont des valeurs courantes, à confirmer par l'entreprise.
 *
 * Le devis multiplie chaque ligne du métré par le prix unitaire de catalogue/prix.json
 * (ou le prix modifié dans le projet : projet.dossier.prix[code]).
 */

import { modeleAnnexe, nomAnnexe, quantiteAnnexe } from "../climat/annexes";
import { reglagesToiture } from "../toitures";
import { regles } from "../regles";
import prixJSON from "../../catalogue/prix.json";
import { bordereau, etatPrix, SOURCE_EXEMPLE, type EtatPrix, type SourcePrix } from "../prix";
import { longueurMur, ouverturesDuMur, surfacePolygone } from "../modele/geometrie";
import { geometrieEscalier, tremiesDuNiveau } from "../escaliers";
import { tousGardeCorps } from "../garde-corps";
import { terrassement } from "../pentes";
import { typeEscalier, typeGardeCorps, typeLuminaire } from "../catalogue/v2";
import { trouverSol, typeFenetre } from "../catalogue";
import { escaliersParPiece, nonHabitable, surfaceUtile } from "../surfaces";
import { epaisseurStructure, materiauStructure, type Analyse } from "./analyse";
import type { Structure } from "./structure";
import type { GeoToiture } from "./toiture";
import type { Assainissement, Electricite, Plomberie } from "./reseaux";
import { quantitesExterieurs } from "../parcelle/exterieurs";
import { surParcelle } from "../parcelle/controles";

export type Lot = "gros-oeuvre" | "toiture" | "menuiserie" | "electricite" | "plomberie" | "finitions" | "exterieurs";
export const NOMS_LOTS: Record<Lot, string> = {
  "gros-oeuvre": "Gros œuvre",
  toiture: "Toiture",
  menuiserie: "Menuiserie",
  electricite: "Électricité",
  plomberie: "Plomberie et assainissement",
  finitions: "Finitions",
  exterieurs: "Aménagements extérieurs",
};
export const ORDRE_LOTS: Lot[] = ["gros-oeuvre", "toiture", "menuiserie", "electricite", "plomberie", "finitions", "exterieurs"];

export type Prix = { code: string; lot: Lot; designation: string; unite: string; prix: number };
export const PRIX_DEFAUT: Prix[] = (prixJSON.elements as Prix[]).map((p) => ({ ...p }));
export const prixParCode = (code: string) => PRIX_DEFAUT.find((p) => p.code === code);

export type Chapitre = "Terrassements" | "Fondations" | "Maçonnerie" | "Béton armé" | "Acier" | "Toiture" | "Menuiseries" | "Électricité" | "Plomberie" | "Assainissement" | "Enduits" | "Revêtements" | "Peinture" | "Aménagements extérieurs";

export type LigneMetre = { chapitre: Chapitre; code: string; designation: string; unite: string; quantite: number; detail: string };

export type Surfaces = {
  parNiveau: { niveau: string; pieces: { nom: string; type: string; sh: number; sdp: number }[]; sh: number; sdp: number; murs: number }[];
  sh: number; // surface habitable totale
  sdp: number; // surface de plancher totale
  emprise: number; // emprise au sol (faces extérieures)
};

export type Metre = {
  lignes: LigneMetre[];
  // valeurs clés (contrôles et tests)
  murs: { brut: number; ouvertures: number; beton: number; net: number; cloisons: number; blocs: number; nomBloc: string };
  beton: { proprete: number; semelles: number; isolees: number; longrines: number; poteaux: number; chainages: number; linteaux: number; dallage: number; dalle: number; total: number };
  acier: number;
  surfaces: Surfaces;
};

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const f = (v: number, d = 2) => v.toFixed(d).replace(".", ",");

/** Nombre de blocs au m² selon le matériau porteur */
function blocsParM2(materiau: string): { n: number; nom: string; code: string } {
  if (/btc/.test(materiau)) return { n: 33, nom: "BTC (29,5 × 14 × 9 cm)", code: "GO-MAC-BTC" };
  if (/brique/.test(materiau)) return { n: 40, nom: "briques cuites", code: "GO-MAC-BRIQUE" };
  if (/laterite|pierre/.test(materiau)) return { n: 12, nom: "blocs de latérite", code: "GO-MAC-AUTRE" };
  if (/beton/.test(materiau)) return { n: 0, nom: "béton banché", code: "GO-MAC-AUTRE" };
  return { n: 10, nom: "agglos creux (50 × 20 cm)", code: "GO-MAC-PARPAING" };
}

/** Tableau des surfaces : surface habitable (utile) et surface de plancher par pièce et par niveau */
export function calculerSurfaces(a: Analyse): Surfaces {
  const parNiveau: Surfaces["parNiveau"] = [];
  let emprise = 0;
  for (const n of a.niveaux) {
    const pcs = a.pieces.filter((p) => p.piece.niveauId === n.id);
    const murs = a.projet.murs.filter((m) => m.niveauId === n.id);
    const ext = murs.filter((m) => a.exterieurs.has(m.id));
    const axe = pcs.reduce((s, p) => s + p.surfaceAxe, 0);
    // surface de plancher : nu intérieur des façades (on retire la demi-épaisseur des murs extérieurs)
    const sdp = Math.max(0, axe - ext.reduce((s, m) => s + (longueurMur(m) * m.epaisseur) / 2, 0));
    // surface habitable : même calcul que le rapport de conception (lib/surfaces) — sans les balcons, terrasses,
    // édicules ni le niveau toiture-terrasse, et sans l'emprise des escaliers (trémie comptée une seule fois)
    const esc = escaliersParPiece(a.projet, n.id, pcs.map((p) => p.piece));
    const shPiece = (p: (typeof pcs)[number]) =>
      p.habitable && p.hauteur >= 1.8 && n.type !== "terrasse" && !nonHabitable(p.piece.nom) ? Math.max(0, surfaceUtile(p.piece, murs) - (esc.get(p.piece.id) ?? 0)) : 0;
    const sh = pcs.reduce((s, p) => s + shPiece(p), 0);
    const sommeUtile = pcs.reduce((s, p) => s + p.surfaceUtile, 0);
    parNiveau.push({
      niveau: n.nom,
      pieces: pcs.map((p) => ({ nom: p.piece.nom, type: p.type, sh: r2(shPiece(p)), sdp: r2(p.surfaceUtile) })),
      sh: r2(sh),
      sdp: r2(sdp),
      murs: r2(Math.max(0, sdp - sommeUtile)),
    });
    if (n.id === a.niveau0.id) {
      const e = ext.length ? ext.reduce((s, m) => s + m.epaisseur, 0) / ext.length : 0.2;
      emprise = axe + ext.reduce((s, m) => s + (longueurMur(m) * m.epaisseur) / 2, 0) + 4 * (e / 2) ** 2;
    }
  }
  return { parNiveau, sh: r2(parNiveau.reduce((s, n) => s + n.sh, 0)), sdp: r2(parNiveau.reduce((s, n) => s + n.sdp, 0)), emprise: r2(emprise) };
}

export function calculerMetre(a: Analyse, st: Structure, toit: GeoToiture, elec: Electricite, plomb: Plomberie, ass: Assainissement): Metre {
  const projet = a.projet;
  const lignes: LigneMetre[] = [];
  const L = (chapitre: Chapitre, code: string, quantite: number, detail: string, designation?: string, unite?: string) => {
    const p = prixParCode(code);
    if (quantite <= 0) return;
    lignes.push({ chapitre, code, designation: designation ?? p?.designation ?? code, unite: unite ?? p?.unite ?? "u", quantite: unite === "u" || p?.unite === "u" ? Math.round(quantite) : r2(quantite), detail });
  };
  const murs0 = projet.murs.filter((m) => m.niveauId === a.niveau0.id);
  const surfaces = calculerSurfaces(a);
  const H = a.alti.hautMurs;
  const semelleDe = new Map(st.semelles.map((s) => [s.murId, s]));

  // ---------------- Terrassements et fondations
  const { min, max } = a.boite;
  const decap = (max.x - min.x + 2) * (max.y - min.y + 2);
  L("Terrassements", "GO-INST", 1, "forfait");
  L("Terrassements", "GO-DECAP", decap, `emprise + 1 m autour : ${f(max.x - min.x + 2)} × ${f(max.y - min.y + 2)} m`);
  let fouilles = 0, proprete = 0, semelles = 0, isolees = 0, soubassement = 0;
  for (const s of st.semelles) {
    const l = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
    fouilles += l * (s.largeur + 0.2) * st.profondeur;
    proprete += l * s.largeur * 0.05;
    semelles += l * s.largeur * s.hauteur;
    soubassement += l * Math.max(0.2, st.profondeur - s.hauteur);
  }
  for (const p of st.poteaux) {
    fouilles += (p.semelle + 0.2) ** 2 * st.profondeur;
    proprete += p.semelle ** 2 * 0.05;
    isolees += p.semelle ** 2 * 0.3;
  }
  const remblai = Math.max(0, fouilles - proprete - semelles - isolees - soubassement * 0.2);
  L("Terrassements", "GO-FOUIL", fouilles, `semelles filantes et isolées, profondeur ${f(st.profondeur)} m`);
  L("Terrassements", "GO-REMBL", remblai, "déblais réutilisés autour des fondations");
  L("Fondations", "GO-PROPR", proprete, "5 cm sous toutes les semelles");
  L("Fondations", "GO-BA-FOND", semelles + isolees, `filantes ${f(semelles, 3)} m³ + isolées ${f(isolees, 3)} m³`);
  L("Fondations", "GO-SOUB", soubassement, "agglos pleins entre semelle et dallage");

  // ---------------- Maçonnerie
  let brut = 0, ouv = 0, betonMur = 0, cloisons = 0;
  const parBloc = new Map<string, { m2: number; n: number; nom: string; code: string }>();
  for (const m of projet.murs) {
    const l = longueurMur(m);
    const surf = l * m.hauteur;
    const o = ouverturesDuMur(projet, m.id).reduce((s, x) => s + x.largeur * x.hauteur, 0);
    const porteur = a.porteurs.has(m.id);
    // béton dans le mur : chaînage haut (20 cm), poteaux, linteaux
    const poteaux = st.poteaux.filter((p) => {
      const t = ((p.p.x - m.debut.x) * (m.fin.x - m.debut.x) + (p.p.y - m.debut.y) * (m.fin.y - m.debut.y)) / (l * l);
      const ecart = Math.abs((p.p.x - m.debut.x) * (m.fin.y - m.debut.y) - (p.p.y - m.debut.y) * (m.fin.x - m.debut.x)) / l;
      return t > -0.01 && t < 1.01 && ecart < 0.05;
    });
    // un poteau commun à deux murs est compté pour moitié dans chacun
    const bPoteaux = poteaux.reduce((s, p) => {
      const auBout = Math.hypot(p.p.x - m.debut.x, p.p.y - m.debut.y) < 0.05 || Math.hypot(p.p.x - m.fin.x, p.p.y - m.fin.y) < 0.05;
      return s + (p.a * (m.hauteur - (porteur ? 0.2 : 0))) / (auBout ? 2 : 1);
    }, 0);
    const bLint = st.linteaux.filter((x) => x.murId === m.id).reduce((s, x) => s + x.longueur * 0.2, 0);
    const bChain = porteur ? l * 0.2 : 0;
    const beton = bPoteaux + bLint + bChain;
    brut += surf;
    ouv += o;
    betonMur += beton;
    const net = Math.max(0, surf - o - beton);
    if (!porteur && epaisseurStructure(m) <= 0.12) {
      cloisons += net;
      continue;
    }
    const b = blocsParM2(materiauStructure(m));
    const g = parBloc.get(b.code) ?? { m2: 0, n: b.n, nom: b.nom, code: b.code };
    g.m2 += net;
    parBloc.set(b.code, g);
  }
  let blocs = 0;
  let nomBloc = "";
  for (const g of parBloc.values()) {
    const n = Math.ceil(g.m2 * g.n * 1.05);
    blocs += n;
    nomBloc = nomBloc || g.nom;
    L("Maçonnerie", g.code, g.m2, g.n ? `soit ${n} ${g.nom} (${g.n}/m² + 5 % de casse)` : g.nom);
  }
  if (cloisons > 0) L("Maçonnerie", "GO-CLOISON", cloisons, `soit ${Math.ceil(cloisons * 10 * 1.05)} agglos de 10 cm`);

  // ---------------- Béton armé
  let longrines = 0, chainages = 0, linteaux = 0, poteaux = 0;
  for (const m of projet.murs) {
    const e = epaisseurStructure(m);
    if (m.niveauId === a.niveau0.id) longrines += longueurMur(m) * e * 0.2;
    if (a.porteurs.has(m.id) || (m.niveauId !== a.niveau0.id && e >= 0.15)) chainages += longueurMur(m) * e * 0.2;
  }
  void murs0;
  for (const p of st.poteaux) poteaux += p.a * p.b * (H - 0.2);
  for (const l of st.linteaux) linteaux += l.longueur * 0.2 * (projet.murs.find((m) => m.id === l.murId) ? epaisseurStructure(projet.murs.find((m) => m.id === l.murId)!) : 0.2);
  const sDallage = surfaces.parNiveau[0]?.sdp ?? 0;
  const dallage = sDallage * st.dallage;
  const perimetre = 2 * (toit.murs.x1 - toit.murs.x0 + toit.murs.y1 - toit.murs.y0);
  const dalle = st.dalleToiture ? toit.surfaceProjetee * st.dalleToiture + perimetre * 0.1 * toit.acrotere : 0;
  L("Béton armé", "GO-BA-ELEV", longrines + chainages + poteaux + linteaux, `longrines ${f(longrines, 3)} · chaînages ${f(chainages, 3)} · poteaux ${f(poteaux, 3)} · linteaux ${f(linteaux, 3)} m³`);
  L("Béton armé", "GO-HERIS", sDallage, "sous le dallage");
  L("Béton armé", "GO-DALLAGE", dallage, `${f(sDallage, 1)} m² × ${f(st.dallage)} m`);
  if (dalle > 0) L("Béton armé", "GO-DALLE", dalle, `dalle ${f(toit.surfaceProjetee, 1)} m² × ${f(st.dalleToiture ?? 0)} m + acrotère`);
  // V2 : planchers d'étage et balcons (trémies d'escalier déduites)
  let plancher = 0, sPlancher = 0;
  for (const d of projet.dalles) {
    if (d.niveauId === a.niveau0.id || d.usage === "dallage" || (d.usage as string) === "terrasse" || (d.usage as string) === "cour") continue;
    const sd = surfacePolygone(d.contour);
    sPlancher += sd;
    plancher += sd * d.epaisseur;
  }
  for (const n of projet.niveaux) for (const t of tremiesDuNiveau(projet, n.id)) for (const p of t.geo.tremie) plancher -= surfacePolygone(p.contour) * 0.16;
  if (plancher > 0) L("Béton armé", "GO-PLANCHER", plancher, `${f(sPlancher, 1)} m² de planchers et balcons, trémies déduites`);
  const acier = (semelles + isolees) * 40 + (longrines + chainages + poteaux) * 100 + linteaux * 90 + (dalle + Math.max(0, plancher)) * 80 + dallage * 30;
  L("Acier", "GO-ACIER", acier, "ratios : semelles 40 · poteaux et chaînages 100 · linteaux 90 · dalle 80 · dallage 30 kg/m³");

  // ---------------- Toiture
  if (toit.type === "terrasse") {
    L("Toiture", "TO-FORME", toit.surfaceProjetee, "pente 2 % vers les descentes");
    L("Toiture", "TO-ETANCH", toit.surfaceProjetee + perimetre * toit.acrotere * 0.5, "surface + relevés d'acrotère");
  } else {
    L("Toiture", "TO-CHARP", toit.surfaceRampant, `surface en rampant (pente ${Math.round(toit.pente * 100)} %)`);
    L("Toiture", "TO-TOLE", toit.surfaceRampant * 1.1, "rampant + 10 % de recouvrements");
    const faitieres = toit.aretes.filter((x) => x.genre === "faitage" || x.genre === "aretier").reduce((s, x) => s + Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y, x.b.z - x.a.z), 0);
    L("Toiture", "TO-FAITIERE", faitieres, "faîtage et arêtiers");
    L("Toiture", "TO-GOUTT", toit.gouttieres.reduce((s, g) => s + Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y), 0), "le long des égouts");
    L("Toiture", "TO-PLAFOND", surfaces.parNiveau[0]?.pieces.reduce((s, p) => s + p.sdp, 0) ?? 0, "sous la toiture, dans toutes les pièces");
    // V1.9 : confort sous la tôle (isolation et ventilation des combles)
    const rt = reglagesToiture(projet);
    if (rt.isolation) L("Toiture", "TO-ISOL", toit.surfaceProjetee, "sur le faux plafond, sous la tôle");
    if (rt.ventilationCombles) L("Toiture", "TO-VENTIL", Math.max(2, Math.ceil(toit.surfaceProjetee / 25)), "1 grille ou chatière pour 25 m² environ, en vis-à-vis");
  }
  L("Toiture", "TO-DESC", toit.descentes.length * (toit.zEgout + 0.2), `${toit.descentes.length} descente(s)`);

  // ---------------- V2 : terrassements en masse (terrain en pente), rampes, escaliers, garde-corps
  if (projet.terrain?.altitudes) {
    const t = terrassement(projet);
    L("Terrassements", "GO-DEBLAI", t.deblai, `plateforme à ${f(t.zPlateforme)} m, terrain à ${f(t.penteTerrain, 1)} %`);
    L("Terrassements", "GO-REMBLAI-MASSE", t.remblai, "remblais compactés sous la plateforme");
    L("Terrassements", "GO-SOUTEN", t.soutenements.reduce((s, x) => s + Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y) * (x.hauteur + 0.3), 0), `${t.soutenements.length} mur(s) de soutènement`);
  }
  for (const r of projet.rampes) L("Maçonnerie", "GO-RAMPE", Math.hypot(r.fin.x - r.debut.x, r.fin.y - r.debut.y) * r.largeur, `rampe ${r.type === "pmr" ? "PMR" : r.type} ${f(r.largeur)} m de large`);
  let mainsCourantes = 0;
  for (const e of projet.escaliers) {
    const g = geometrieEscalier(projet, e);
    const mat = e.materiau ?? typeEscalier(e.catalogueId).materiau;
    const nom = `${typeEscalier(e.catalogueId).nom} — ${g.nbContremarches} contremarches de ${f(g.hauteurMarche * 100, 1)} cm, giron ${f(g.giron * 100, 0)} cm`;
    L(mat === "bois" ? "Menuiseries" : mat === "metal" ? "Acier" : "Béton armé", mat === "bois" ? "ME-ESC-BOIS" : mat === "metal" ? "ME-ESC-METAL" : "GO-ESC-BETON", g.nbContremarches, nom, undefined, "u");
    for (const b of g.bords) if (e.mainCourante === "deux" || b.cote === e.mainCourante) for (let i = 0; i + 1 < b.pts.length; i++) mainsCourantes += Math.hypot(b.pts[i + 1].x - b.pts[i].x, b.pts[i + 1].y - b.pts[i].y, b.pts[i + 1].z - b.pts[i].z);
  }
  const gcParCode = new Map<string, number>();
  for (const g of tousGardeCorps(projet)) {
    const t = typeGardeCorps(g.catalogueId);
    let l = 0;
    for (let i = 0; i + 1 < g.points.length; i++) l += Math.hypot(g.points[i + 1].x - g.points[i].x, g.points[i + 1].y - g.points[i].y);
    if (t.remplissage === "aucun") {
      mainsCourantes += l;
      continue;
    }
    const code = t.remplissage === "plein" || t.remplissage === "claustra" || t.remplissage === "mixte" ? "GO-GC-MACON" : t.remplissage === "verre" ? "ME-GC-VERRE" : /bois/.test(t.materiau) ? "ME-GC-BOIS" : "ME-GC-METAL";
    gcParCode.set(code, (gcParCode.get(code) ?? 0) + l);
  }
  for (const [code, l] of gcParCode) L(code === "GO-GC-MACON" ? "Maçonnerie" : "Menuiseries", code, l, "balcons, terrasses, trémies et escaliers (hauteur 1,00 m)");
  L("Menuiseries", "ME-MAIN-COURANTE", mainsCourantes, "escaliers (≈ 0,90 m) et mains courantes murales");

  // ---------------- Menuiseries
  for (const g of a.groupes) {
    const m2 = g.largeur * g.hauteur * g.quantite;
    if (g.genre === "porte" && g.largeur * g.hauteur < 4.5 && !/fenetre|baie/i.test(g.nom)) L("Menuiseries", g.exterieure ? "ME-PORTE-EXT" : "ME-PORTE-INT", g.quantite, `${g.repere} — ${g.nom} ${f(g.largeur)} × ${f(g.hauteur)} m`, `${g.repere} — ${g.nom}`, "u");
    else L("Menuiseries", "ME-FENETRE", m2, `${g.repere} — ${g.quantite} × ${f(g.largeur)} × ${f(g.hauteur)} m`, `${g.repere} — ${g.nom}`, "m²");
  }
  const grilles = projet.fenetres.filter((o) => (o.protection ?? typeFenetre(o.typeId)?.protection ?? "aucune") !== "aucune").reduce((s, o) => s + o.largeur * o.hauteur, 0);
  L("Menuiseries", "ME-GRILLE", grilles, "fenêtres protégées (volets, grilles)");

  // ---------------- Électricité
  const re = elec.resume;
  L("Électricité", "EL-PL", re.pl + re.applique + re.reglette, "points lumineux et appliques");
  L("Électricité", "EL-INTER", re.inter + re["va-et-vient"] + re.sonnette, "interrupteurs et bouton de sonnette");
  L("Électricité", "EL-PRISE", re.prise, "prises 16 A");
  L("Électricité", "EL-SPE", re["prise-spe"], "cuisson, four, réfrigérateur, chauffe-eau…");
  L("Électricité", "EL-CLIM", re.clim, "séjour et chambres");
  L("Électricité", "EL-TV", re.tv, "séjour, bureau");
  L("Électricité", "EL-TABLEAU", Math.max(1, re.tableau), "près de l'entrée");
  L("Électricité", "EL-TERRE", 1, "forfait");
  if (projet.luminaires.length) L("Électricité", "EL-LUMINAIRE", projet.luminaires.length, `${projet.luminaires.filter((l) => typeLuminaire(l.catalogueId).exterieur).length} extérieur(s) compris`);

  // ---------------- Plomberie et assainissement
  const nb = (g: string) => plomb.appareils.filter((x) => x.genre === g).length;
  L("Plomberie", "PL-WC", nb("wc"), "");
  L("Plomberie", "PL-LAVABO", nb("lavabo"), "");
  L("Plomberie", "PL-DOUCHE", nb("douche"), "");
  L("Plomberie", "PL-BAIGN", nb("baignoire"), "");
  L("Plomberie", "PL-EVIER", nb("evier"), "");
  L("Plomberie", "PL-CE", plomb.chauffeEau ? 1 : 0, "");
  const longueur = (pts: { x: number; y: number }[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
  const per = plomb.canalisations.filter((c) => c.genre === "EF" || c.genre === "EC").reduce((s, c) => s + longueur(c.pts), 0);
  const pvc = plomb.canalisations.filter((c) => c.genre === "EU" || c.genre === "EV").reduce((s, c) => s + longueur(c.pts), 0) + ass.collecteurs.reduce((s, c) => s + longueur(c.pts), 0);
  L("Plomberie", "PL-BRANCH", 1, "compteur en limite de propriété");
  L("Plomberie", "PL-PER", per * 1.1, "eau froide et eau chaude (+10 %)");
  L("Assainissement", "PL-PVC", pvc * 1.1, "évacuations et collecteurs (+10 %)");
  L("Assainissement", "PL-REGARD", ass.regards.length, "");
  if (ass.fosse) L("Assainissement", "PL-FOSSE", ass.fosse.volume, `${f(ass.fosse.L)} × ${f(ass.fosse.l)} × ${f(ass.fosse.h)} m utiles`);
  if (ass.puisard) L("Assainissement", "PL-PUISARD", 1, `Ø ${f(ass.puisard.diametre)} m, profondeur ${f(ass.puisard.profondeur)} m`);
  if (ass.epandage) L("Assainissement", "PL-EPANDAGE", ass.epandage.longueur, "tranchées filtrantes");
  if (ass.branchement) L("Assainissement", "PL-RESEAU", 1, "boîte de branchement");

  // ---------------- Enduits, revêtements et peinture
  let enduitInt = 0, enduitExt = 0, faience = 0, plinthes = 0;
  for (const m of murs0) {
    const l = longueurMur(m);
    const o = ouverturesDuMur(projet, m.id).reduce((s, x) => s + x.largeur * x.hauteur, 0);
    const hsp = a.alti.hsp;
    if (a.exterieurs.has(m.id)) {
      enduitInt += l * hsp - o;
      enduitExt += l * (m.hauteur + 0.2) - o;
    } else enduitInt += 2 * (l * hsp - o);
  }
  // pignons et acrotère (extérieur)
  if (toit.type === "2-pans") {
    const portee = toit.egouts.includes("sud") ? toit.murs.y1 - toit.murs.y0 : toit.murs.x1 - toit.murs.x0;
    enduitExt += 2 * (portee * (portee / 2) * toit.pente) / 2;
  } else if (toit.type === "1-pan") {
    const portee = toit.egouts.includes("sud") || toit.egouts.includes("nord") ? toit.murs.y1 - toit.murs.y0 : toit.murs.x1 - toit.murs.x0;
    const long = toit.egouts.includes("sud") || toit.egouts.includes("nord") ? toit.murs.x1 - toit.murs.x0 : toit.murs.y1 - toit.murs.y0;
    enduitExt += 2 * ((portee * portee * toit.pente) / 2) + long * portee * toit.pente;
  } else if (toit.type === "terrasse") enduitExt += perimetre * (toit.acrotere + (st.dalleToiture ?? 0)) * 2;
  const solParType = new Map<string, { code: string; nom: string; m2: number }>();
  for (const p of a.pieces) {
    const sol = trouverSol(p.piece.materiauSol);
    const code = sol?.motif === "lames" ? "FI-SOL-PARQUET" : sol?.motif === "carreaux" || sol?.motif === "dalles" ? "FI-SOL-CARRELAGE" : "FI-SOL-AUTRE";
    const g = solParType.get(sol?.id ?? p.piece.materiauSol) ?? { code, nom: sol?.nom ?? p.piece.materiauSol, m2: 0 };
    g.m2 += p.surfaceUtile;
    solParType.set(sol?.id ?? p.piece.materiauSol, g);
    const per = 2 * (p.longueur + p.largeur);
    const portes = a.menuiseries.filter((x) => x.genre === "porte" && x.pieces.includes(p.piece.nom)).reduce((s, x) => s + x.largeur, 0);
    if (p.type === "salle-eau" || p.type === "wc") faience += Math.max(0, per - portes) * 2.0;
    else {
      plinthes += Math.max(0, per - portes);
      if (p.type === "cuisine" || p.type === "sejour-cuisine") faience += 3 * 0.6;
    }
  }
  const plafonds = surfaces.parNiveau[0]?.pieces.reduce((s, p) => s + p.sdp, 0) ?? 0;
  L("Enduits", "FI-ENDUIT-INT", enduitInt + (toit.type === "terrasse" ? plafonds : 0), "faces intérieures des murs, hauteur sous plafond" + (toit.type === "terrasse" ? " + sous-face de dalle" : ""));
  L("Enduits", "FI-ENDUIT-EXT", enduitExt, "façades, soubassement, pignons ou acrotère");
  for (const g of solParType.values()) L("Revêtements", g.code, g.m2 * 1.05, "surfaces utiles + 5 % de coupes", `Sol : ${g.nom}`, "m²");
  L("Revêtements", "FI-FAIENCE", faience, "salles d'eau et WC sur 2 m, crédence de cuisine");
  L("Revêtements", "FI-PLINTHE", plinthes, "pièces sèches");
  L("Peinture", "FI-PEINT-INT", Math.max(0, enduitInt - faience) + plafonds, "murs (hors faïence) et plafonds");
  L("Peinture", "FI-PEINT-EXT", enduitExt, "façades");

  // ---------------- V1.9 : climat (protections solaires, claustras, trottoir) et annexes
  let brise = 0, auvent = 0, claustra = 0;
  for (const fe of projet.fenetres) {
    const t = typeFenetre(fe.typeId);
    if (t?.fonctionnement === "claustra") claustra += fe.largeur * fe.hauteur;
    if (fe.pareSoleil === "brise-soleil") brise += (fe.largeur + 0.1) * (fe.hauteur + 0.25);
    else if (fe.pareSoleil === "auvent") auvent += fe.largeur + 0.3;
    else if (fe.pareSoleil === "claustra") claustra += (fe.largeur + 0.1) * (fe.hauteur + 0.1);
  }
  L("Menuiseries", "ME-BRISE", brise, "devant les fenêtres Est et Ouest");
  L("Menuiseries", "ME-AUVENT", auvent, "au-dessus des fenêtres, largeur + 30 cm");
  L("Maçonnerie", "GO-CLAUSTRA", claustra, "ouvertures de ventilation et protections en claustras");
  if (projet.climat?.trottoir !== false && murs0.length) {
    const lt = regles(projet).climat.largeurTrottoir;
    L("Maçonnerie", "GO-TROTTOIR", (perimetre + 4 * lt) * lt, `périmètre × ${f(lt)} m, pente ${regles(projet).climat.penteTrottoir} % vers l'extérieur`);
  }
  for (const an of projet.annexes ?? []) {
    const mo = modeleAnnexe(an.type);
    L("Aménagements extérieurs", mo.prix, quantiteAnnexe(an), mo.metre === "surface" ? `${f(an.largeur)} × ${f(an.profondeur)} m` : mo.metre === "volume" ? "volume utile" : "forfait", nomAnnexe(an));
  }

  // ---------------- Aménagements extérieurs (V1.8 : projet sur une parcelle)
  if (surParcelle(projet)) for (const x of quantitesExterieurs(projet)) L("Aménagements extérieurs", x.code, x.quantite, x.detail, x.designation, x.unite);

  return {
    lignes,
    murs: { brut: r2(brut), ouvertures: r2(ouv), beton: r2(betonMur), net: r2(brut - ouv - betonMur), cloisons: r2(cloisons), blocs, nomBloc },
    beton: {
      proprete: r3(proprete),
      semelles: r3(semelles),
      isolees: r3(isolees),
      longrines: r3(longrines),
      poteaux: r3(poteaux),
      chainages: r3(chainages),
      linteaux: r3(linteaux),
      dallage: r3(dallage),
      dalle: r3(dalle),
      total: r3(semelles + isolees + longrines + poteaux + chainages + linteaux + dallage + dalle),
    },
    acier: Math.round(acier),
    surfaces,
  };
}

// ============================================================================
// Devis estimatif
// ============================================================================

export type LigneDevis = LigneMetre & { lot: Lot; prixUnitaire: number; montant: number; modifie: boolean; source: string; ville: string; datePrix: string; exemple: boolean };
export type Devis = {
  lignes: LigneDevis[];
  sousTotaux: { lot: Lot; nom: string; montant: number }[];
  total: number;
  imprevus: number;
  totalGeneral: number;
  /** V1.7 : date du devis, validité, indice, période et sources des prix, alertes */
  date: string; // AAAA-MM-JJ
  validiteMois: number;
  finValidite: string; // AAAA-MM-JJ
  indice: string;
  prix: EtatPrix;
};

export function calculerDevis(
  metre: Metre,
  prixModifies: Record<string, number> = {},
  o: { sources?: Record<string, SourcePrix>; dateIso?: string; alerteMois?: number; validiteMois?: number; indice?: string } = {},
): Devis {
  const bord = new Map(bordereau({ prix: prixModifies, sourcesPrix: o.sources }).map((p) => [p.code, p]));
  const lignes: LigneDevis[] = metre.lignes.map((l) => {
    const p = prixParCode(l.code);
    const b = bord.get(l.code);
    const modifie = prixModifies[l.code] !== undefined;
    const pu = modifie ? prixModifies[l.code] : (p?.prix ?? 0);
    return {
      ...l,
      lot: (p?.lot ?? "gros-oeuvre") as Lot,
      prixUnitaire: pu,
      montant: Math.round(pu * l.quantite),
      modifie,
      source: b?.source ?? SOURCE_EXEMPLE,
      ville: b?.ville ?? "",
      datePrix: b?.date ?? "",
      exemple: b?.exemple ?? true,
    };
  });
  const date = o.dateIso ?? new Date().toISOString().slice(0, 10);
  const validiteMois = o.validiteMois ?? 3;
  const fin = new Date(date + "T00:00:00Z");
  fin.setUTCMonth(fin.getUTCMonth() + validiteMois);
  const utilises = [...new Set(lignes.map((l) => l.code))].map((c) => bord.get(c)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  const prix = etatPrix(utilises, date, o.alerteMois ?? 6);
  // le lot « Aménagements extérieurs » n'apparaît que s'il a des lignes (projet sur une parcelle)
  const sousTotaux = ORDRE_LOTS.filter((lot) => lot !== "exterieurs" || lignes.some((l) => l.lot === lot)).map((lot) => ({ lot, nom: NOMS_LOTS[lot], montant: lignes.filter((l) => l.lot === lot).reduce((s, l) => s + l.montant, 0) }));
  const total = sousTotaux.reduce((s, l) => s + l.montant, 0);
  const imprevus = Math.round(total * 0.1);
  return { lignes, sousTotaux, total, imprevus, totalGeneral: total + imprevus, date, validiteMois, finValidite: fin.toISOString().slice(0, 10), indice: o.indice ?? "A", prix };
}
