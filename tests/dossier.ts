/**
 * dossier.ts — TESTS DU DOSSIER COMPLET DE PLANS
 * ==============================================
 * Pour les 3 programmes types (studio, T3, maison de 4 chambres) :
 *   - chaque pièce du dossier produit au moins une planche, avec cartouche, numéro et index ;
 *   - la vérification automatique ne trouve aucun problème (chevauchements, cotes illisibles, hors cadre) ;
 *   - les cotes sont justes : longueur dessinée = valeur écrite à l'échelle de la planche,
 *     cotes d'ensemble = emprise du bâtiment ;
 *   - le métré est cohérent avec le modèle (murs, béton, acier, surfaces) et le devis avec le métré ;
 *   - les exports (PDF, DXF, XLSX, CSV, IFC enrichi) sont bien formés ;
 *   - une modification du modèle (toit-terrasse, prix) met le dossier à jour.
 */

import { genererPlan } from "../lib/generateur/generer";
import { normaliserProgramme, programmeDepuisTexte } from "../lib/generateur/programme";
import { genererDossier, PIECES_DOSSIER } from "../lib/dossier";
import { dossierVersPDF } from "../lib/dossier/export-pdf";
import { plancheVersDXF } from "../lib/dossier/export-dxf";
import { nombreFrancais, tableauVersCSV, tableauxDuDossier, tableauxVersXLSX } from "../lib/dossier/export-tableaux";
import { MENTION_INDICATIVE, MENTION_OSSATURE } from "../lib/dossier/planche";
import { genererIFC } from "../lib/export/ifc";
import { emprise } from "../lib/vues/mesures";
import { longueurMur } from "../lib/modele/geometrie";
import type { Projet } from "../lib/modele/schema";

let echecs = 0;
function ok(condition: unknown, message: string) {
  if (condition) console.log(`  ✓ ${message}`);
  else {
    echecs++;
    console.log(`  ✗ ${message}`);
  }
}
const proche = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

/** planche(s) attendue(s) pour chaque pièce du dossier (préfixe de l'identifiant de planche) */
const PREFIXES: Record<string, string> = {
  situation: "situation",
  normes: "normes",
  suivi: "suivi",
  masse: "masse",
  implantation: "implantation",
  "niveaux-50": "niveau-niv-0-50",
  "niveaux-50-meubles": "niveau-niv-0-50-meuble",
  "niveaux-100": "niveau-niv-0-100",
  "niveaux-100-meubles": "niveau-niv-0-100-meuble",
  toiture: "toiture",
  facades: "facade-",
  coupes: "coupe-",
  fondations: "fondations",
  structure: "structure",
  electricite: "electricite",
  plomberie: "plomberie",
  assainissement: "assainissement",
  revetements: "revetements",
  menuiseries: "menuiseries",
  details: "details",
  perspectives: "perspectives",
  surfaces: "surfaces",
  metre: "metre",
  devis: "devis",
  notice: "notice",
};

for (const texte of ["studio de 30 m²", "T3 de 70 m²", "maison de 4 chambres de 150 m²"]) {
  console.log(`\n— Dossier complet : ${texte}`);
  const projet: Projet = { ...genererPlan(normaliserProgramme(programmeDepuisTexte(texte)), 0).projet, statut: "valide" };
  const d = genererDossier(projet, { date: "19/12/2026" });
  const pl = d.planches;
  ok(d.dureeMs < 8000, `généré en ${d.dureeMs} ms (sans IA)`);

  // 1. chaque planche existe
  ok(pl[0].numero === "00" && pl[0].id === "index", "index du dossier en première page");
  const manquantes = PIECES_DOSSIER.filter((p) => !pl.some((x) => x.id.startsWith(PREFIXES[p.id])));
  ok(manquantes.length === 0, `les ${PIECES_DOSSIER.length} pièces du dossier ont leur planche${manquantes.length ? ` (manquent : ${manquantes.map((m) => m.id).join(", ")})` : ""} — ${pl.length} planches`);
  ok(pl.filter((x) => x.id.startsWith("facade-")).length === 4, "4 façades (Nord, Sud, Est, Ouest)");
  ok(pl.filter((x) => x.id.startsWith("coupe-")).length >= 2, "au moins 2 coupes (longitudinale et transversale)");
  const numeros = pl.map((x) => x.numero);
  ok(new Set(numeros).size === numeros.length, "numéros de planches uniques");
  const index = pl[0].tableaux[0]?.lignes.map((l) => l[0]) ?? [];
  ok(numeros.slice(1).every((n) => index.includes(n)), "l'index liste toutes les planches");
  ok(pl.every((x) => x.prims.some((p) => p.t === "txt" && p.c === "cartouche" && p.s === x.numero)), "cartouche avec le numéro sur chaque planche");
  ok(pl.every((x) => x.prims.some((p) => p.t === "txt" && p.c === "cartouche" && /VISA ARCHITECTE/i.test(p.s))), "zone « Visa architecte / Visa ingénieur » sur chaque planche");
  const techniques = pl.filter((x) => x.categorie === "technique");
  ok(techniques.length >= 5 && techniques.every((x) => x.prims.some((p) => p.t === "txt" && p.s === MENTION_INDICATIVE)), "mention « DOCUMENT INDICATIF » sur toutes les planches techniques");
  ok(pl.length >= 10 && pl.every((x) => x.prims.some((p) => p.t === "txt" && p.s === MENTION_OSSATURE)), `petite mention « Projet généré par Ossature… » sur les ${pl.length} planches`);
  ok(["perspective", "facade", "coupe", "niveau"].every((k) => pl.some((x) => x.id.includes(k))), "les plans, façades, coupes et perspectives sont bien parmi les planches vérifiées");
  ok(pl.find((x) => x.id === "masse")!.prims.some((p) => p.t === "txt" && p.s === MENTION_INDICATIVE), "mention indicative sur le plan de masse (implantation non vérifiée)");
  ok(pl.every((x) => x.echelle === null || [20, 50, 100, 200, 500, 1000].includes(x.echelle)), "échelles normalisées");

  // 2. vérification automatique
  ok(d.problemes.length === 0, `vérification automatique : ${d.problemes.length} problème(s)${d.problemes.length ? " — " + d.problemes.slice(0, 3).map((p) => `${p.numero} ${p.message}`).join(" | ") : ""}`);

  // 3. cotes justes
  const b = emprise(projet)!;
  const L = b.max.x - b.min.x, H = b.max.y - b.min.y;
  const plan50 = pl.find((x) => x.id === "niveau-niv-0-50")!;
  const cotes = plan50.prims.filter((p): p is Extract<typeof p, { t: "txt" }> => p.t === "txt" && Boolean(p.cote));
  const valeurs = cotes.map((c) => nombreFrancais(c.s));
  ok(valeurs.some((v) => v !== null && proche(v, L, 0.005)) && valeurs.some((v) => v !== null && proche(v, H, 0.005)), `cotes d'ensemble = emprise du bâtiment (${L.toFixed(2)} × ${H.toFixed(2)} m)`);
  const mesurables = cotes.filter((c) => c.longueurCote && (nombreFrancais(c.s) ?? 0) >= 0.5 && c.longueurCote > 8);
  const fausses = mesurables.filter((c) => !proche((c.longueurCote! * plan50.echelle!) / 1000, nombreFrancais(c.s)!, 0.011));
  ok(mesurables.length >= 10 && fausses.length === 0, `${mesurables.length} cotes au 1/50 : la longueur dessinée correspond à la valeur écrite${fausses.length ? ` (fausses : ${fausses.slice(0, 3).map((c) => c.s).join(", ")})` : ""}`);
  const plan100 = pl.find((x) => x.id === "niveau-niv-0-100")!;
  ok(plan100.echelle === 100 && plan100.prims.some((p) => p.t === "txt" && p.cote && nombreFrancais(p.s) !== null && proche(nombreFrancais(p.s)!, L, 0.005)), "plan au 1/100 coté");
  ok(plan50.prims.some((p) => p.t === "txt" && /^\d+ × \d+, all\. \d+$/.test(p.s)) && plan50.prims.some((p) => p.t === "txt" && / m²$/.test(p.s)) && plan50.prims.some((p) => p.t === "txt" && /^HSP /.test(p.s)), "hauteurs d'allège, surfaces des pièces et HSP indiquées au 1/50");
  ok(pl.find((x) => x.id === "niveau-niv-0-50-meuble")!.prims.filter((p) => p.c === "mobilier").length > 10, "version meublée du plan");
  const impl = pl.find((x) => x.id === "implantation")!.tableaux[0];
  const coinA = impl.lignes.find((l) => l[0].startsWith("A"));
  const ref = d.contexte.a.terrain.reference;
  ok(coinA && proche(nombreFrancais(coinA[1])!, b.min.x - ref.x, 0.006) && proche(nombreFrancais(coinA[2])!, b.min.y - ref.y, 0.006), "coordonnées d'implantation de l'angle A par rapport à la borne");

  // 4. métré cohérent avec le modèle
  const m = d.contexte.metre;
  const brutAttendu = projet.murs.reduce((s, w) => s + longueurMur(w) * w.hauteur, 0);
  ok(proche(m.murs.brut, brutAttendu, 0.05), `surface brute des murs = Σ longueur × hauteur (${m.murs.brut.toFixed(2)} m²)`);
  ok(proche(m.murs.brut, m.murs.net + m.murs.ouvertures + m.murs.beton, 0.05) && m.murs.cloisons < m.murs.net, "murs : brut = net (maçonnerie + cloisons) + ouvertures + béton (poteaux, chaînages, linteaux)");
  const ouv = [...projet.portes, ...projet.fenetres].reduce((s, o) => s + o.largeur * o.hauteur, 0);
  ok(proche(m.murs.ouvertures, ouv, 0.05), `déduction des ouvertures = Σ largeur × hauteur (${ouv.toFixed(2)} m²)`);
  const porteurs = m.murs.net - m.murs.cloisons;
  ok(m.murs.blocs >= Math.floor(porteurs * 10) && m.murs.blocs <= Math.ceil(porteurs * 10 * 1.05) + 2, `${m.murs.blocs} agglos pour ${porteurs.toFixed(1)} m² nets de murs (10/m² + 5 % de casse)`);
  const bt = m.beton;
  ok(proche(bt.total, bt.semelles + bt.isolees + bt.longrines + bt.poteaux + bt.chainages + bt.linteaux + bt.dallage + bt.dalle, 0.01) && bt.total > 0, `béton armé : total = somme des ouvrages (${bt.total.toFixed(2)} m³, + ${bt.proprete.toFixed(2)} m³ de béton de propreté)`);
  const acierAttendu = (bt.semelles + bt.isolees) * 40 + (bt.longrines + bt.chainages + bt.poteaux) * 100 + bt.linteaux * 90 + bt.dalle * 80 + bt.dallage * 30;
  ok(proche(m.acier, acierAttendu, 1), `acier estimé par ratios (${Math.round(m.acier)} kg)`);
  const shPieces = d.contexte.a.pieces.filter((p) => p.habitable).reduce((s, p) => s + p.surfaceUtile, 0);
  ok(proche(m.surfaces.sh, shPieces, 0.05), `surface habitable = Σ surfaces utiles des pièces (${m.surfaces.sh.toFixed(2)} m²)`);
  ok(m.surfaces.sdp >= m.surfaces.sh && m.surfaces.emprise > m.surfaces.sdp && proche(m.surfaces.emprise, L * H, 0.05), "surface de plancher ≥ habitable, emprise = longueur × largeur hors tout");
  const nbMenuiseries = m.lignes.filter((l) => l.chapitre === "Menuiseries").reduce((s, l) => s + (l.unite === "u" ? l.quantite : 0), 0);
  ok(nbMenuiseries >= projet.portes.length, "toutes les portes comptées au métré des menuiseries");
  const dv = d.contexte.devis;
  ok(dv.lignes.every((l) => proche(l.montant, Math.round(l.quantite * l.prixUnitaire), 2)), "devis : montant = quantité × prix unitaire");
  ok(proche(dv.total, dv.sousTotaux.reduce((s, x) => s + x.montant, 0), 2) && proche(dv.totalGeneral, dv.total * 1.1, 2), "devis : total = Σ sous-totaux par lot, + 10 % d'imprévus");
  ok(dv.sousTotaux.length === 6, "6 lots (gros œuvre, toiture, menuiserie, électricité, plomberie, finitions)");
  const prixM2 = dv.totalGeneral / m.surfaces.sdp;
  ok(prixM2 > 120000 && prixM2 < 450000, `coût estimé plausible : ${Math.round(prixM2).toLocaleString("fr-FR")} FCFA/m² de plancher`);

  // 5. exports
  const pdf = dossierVersPDF(pl);
  const entete = String.fromCharCode(...pdf.slice(0, 8));
  const pages = (new TextDecoder("latin1").decode(pdf).match(/\/Type \/Page\b/g) ?? []).length;
  ok(entete.startsWith("%PDF-1.4") && pages === pl.length, `PDF multipage : ${pages} pages, ${Math.round(pdf.length / 1024)} ko`);
  const dxf = plancheVersDXF(plan50);
  ok(["MURS", "OUVERTURES", "COTATIONS", "TEXTES", "HACHURES"].every((c) => dxf.includes(`\n${c}\n`)) && dxf.includes("EOF"), "DXF du plan : calques MURS, OUVERTURES, COTATIONS, TEXTES, HACHURES");
  const reseaux = plancheVersDXF(pl.find((x) => x.id === "plomberie")!);
  ok(reseaux.includes("\nRESEAUX\n"), "DXF de la plomberie : calque RESEAUX");
  const tabs = tableauxDuDossier(pl);
  ok(["Surfaces", "Menuiseries", "Métré", "Devis"].every((n) => tabs.some((t) => t.nom === n)), "tableaux surfaces, menuiseries, métré et devis");
  const xlsx = tableauxVersXLSX(tabs);
  ok(xlsx[0] === 0x50 && xlsx[1] === 0x4b, "XLSX (archive zip) produit");
  ok(tableauVersCSV(tabs.find((t) => t.nom === "Devis")!).startsWith("\ufeffDésignation;"), "CSV du devis (séparateur « ; », accents en UTF-8)");
  const c = d.contexte;
  const ifc = genererIFC(projet, { toit: c.toit, st: c.st, plomb: c.plomb, ass: c.ass, hautMurs: c.a.alti.hautMurs, tn: c.a.alti.tn });
  ok(["IFCROOF(", "IFCCOLUMN(", "IFCBEAM(", "IFCFOOTING(", "IFCPIPESEGMENT(", "IFCBUILDINGSTOREY("].every((x) => ifc.includes(x)), "IFC enrichi : toiture, poteaux, poutres, semelles, canalisations, niveaux");
}

// 6. une modification du modèle met le dossier à jour
console.log("\n— Mise à jour du dossier après modification du modèle");
{
  const base: Projet = genererPlan(normaliserProgramme(programmeDepuisTexte("T3 de 70 m²")), 0).projet;
  const d1 = genererDossier(base);
  const d2 = genererDossier({ ...base, toiture: { type: "terrasse", materiau: "dalle", pente: 2, debord: 0, acrotere: 0.6, faitage: "auto" } });
  ok(d1.contexte.toit.type === "2-pans" && d2.contexte.toit.type === "terrasse", "toit-terrasse choisi par l'utilisateur");
  ok(d2.planches.find((x) => x.id === "toiture")!.prims.some((p) => p.t === "txt" && /acrot[eè]re/i.test(p.s)), "plan de toiture avec acrotères");
  ok(d2.contexte.metre.beton.dalle > 0 && d1.contexte.metre.beton.dalle === 0, "le métré compte la dalle de toiture");
  const d3 = genererDossier({ ...base, dossier: { ...d1.contexte.a.reglages, prix: { "GO-INST": 500000 } } });
  ok(proche(d3.contexte.devis.total - d1.contexte.devis.total, 250000, 1), "prix modifié dans le projet → devis mis à jour");
  const exclu = genererDossier({ ...base, dossier: { ...d1.contexte.a.reglages, exclues: ["electricite", "devis"] } });
  ok(!exclu.planches.some((x) => x.id === "electricite" || x.id.startsWith("devis")) && exclu.planches.length < d1.planches.length, "pièces décochées : planches retirées du dossier");
  const p2 = structuredClone(base);
  p2.fenetres[0].largeur = Math.max(0.6, p2.fenetres[0].largeur - 0.2);
  const d4 = genererDossier(p2);
  ok(d4.contexte.metre.murs.ouvertures < d1.contexte.metre.murs.ouvertures, "fenêtre réduite → métré et menuiseries recalculés");
  const coupeUtil = genererDossier(base, { coupesUtilisateur: [{ nom: "C", a: { x: -1, y: 1 }, b: { x: 10, y: 8 }, auto: false }] });
  ok(coupeUtil.planches.some((x) => x.id === "coupe-C"), "coupe tracée par l'utilisateur ajoutée au dossier");
  const moved = genererDossier({ ...base, dossier: { ...d1.contexte.a.reglages, decalages: { "niveau-niv-0-50-piece-piece-1": { dx: 5, dy: 0 } } } });
  const avant = d1.planches.find((x) => x.id === "niveau-niv-0-50")!.prims.find((p) => p.t === "txt" && p.id === "niveau-niv-0-50-piece-piece-1");
  const apres = moved.planches.find((x) => x.id === "niveau-niv-0-50")!.prims.find((p) => p.t === "txt" && p.id === "niveau-niv-0-50-piece-piece-1");
  ok(avant && apres && avant.t === "txt" && apres.t === "txt" && proche(apres.x - avant.x, 5, 0.01), "étiquette déplacée par l'utilisateur : position gardée à la régénération");
}

console.log(echecs ? `\n${echecs} test(s) du dossier en échec` : "\nTous les tests du dossier passent");
process.exit(echecs ? 1 : 0);
