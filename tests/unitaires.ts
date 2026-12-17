// unitaires.ts — tests rapides du modèle, du catalogue, des thèmes, des vues et de l'export IFC
// Lancement : npm test

import { verifierProjet } from "../lib/modele/schema";
import { surfacePolygone, morceauxDeMur, longueurMur } from "../lib/modele/geometrie";
import {
  ajouterMobilier,
  ajouterMur,
  ajouterOuverture,
  appliquerRevetementMur,
  appliquerTypeMur,
  appliquerTypeOuverture,
  changerLongueurMur,
  deposer,
  dupliquer,
  genererDalle,
  inverserMur,
  migrerProjet,
  projetExemple,
  supprimer,
  tourner,
} from "../lib/modele/operations";
import {
  BIBLIOTHEQUES,
  couchesDuMur,
  DECORATION,
  empreinteMobilier,
  epaisseurType,
  FORMES,
  formeMobilier,
  MATERIAUX,
  MOBILIER,
  rechercher,
  resumeCataloguePourIA,
  REVETEMENTS_MURAUX,
  SOLS,
  TYPES_FENETRES,
  TYPES_MURS,
  TYPES_PORTES,
} from "../lib/catalogue";
import {
  calculerVariables,
  controlesLisibilite,
  corrigerLisibilite,
  exporterTheme,
  lireTheme,
  preferencesParDefaut,
  THEMES,
  appliquerTheme,
} from "../lib/espace/themes";
import { calculerCoupe, calculerFacade } from "../lib/vues/elevations";
import { dessinerPlan, planSVGExport } from "../lib/vues/plan-svg";
import { genererIFC } from "../lib/export/ifc";

let echecs = 0;
const ok = (condition: boolean, nom: string) => {
  console.log(`${condition ? "✓" : "✗"} ${nom}`);
  if (!condition) echecs++;
};

const p = projetExemple();

// Modèle
ok(verifierProjet(p).ok, "le projet d'exemple est valide");
ok(surfacePolygone(p.pieces[0].contour) === 20, "surface du séjour = 20 m²");
const casse = structuredClone(p);
casse.portes[0].position = 4.9;
ok(!verifierProjet(casse).ok, "une porte qui dépasse du mur est refusée");
casse.portes[0].position = 1;
casse.portes[0].murId = "inconnu";
ok(!verifierProjet(casse).ok, "une porte sur un mur inconnu est refusée");
ok(!verifierProjet({ niveaux: [] }).ok, "un projet sans niveau est refusé");

// Opérations
const p2 = ajouterMur(p, { x: 0, y: 0 }, { x: 0, y: -3 });
ok(p2.murs.length === 5 && p.murs.length === 4, "ajouterMur renvoie un nouveau projet (l'ancien n'est pas modifié)");
const p3 = ajouterOuverture(p2, "fenetres", p2.murs[4], 1.5);
ok(p3.fenetres.length === 2 && verifierProjet(p3).ok, "ajout d'une fenêtre valide");
const p4 = changerLongueurMur(p3, p3.murs[4].id, 1);
ok(Math.abs(longueurMur(p4.murs[4]) - 1) < 1e-9 && verifierProjet(p4).ok, "raccourcir un mur recadre ses ouvertures");
ok(supprimer(p, "murs", "mur-sud").portes.length === 0, "supprimer un mur supprime ses portes");
ok(genererDalle(p).dalles.length === 1, "génération de la dalle");
ok(morceauxDeMur(p, p.murs[0]).length === 3, "le mur sud : 2 côtés + linteau au-dessus de la porte");
ok(morceauxDeMur(p, p.murs[2]).length === 4, "le mur nord : 2 côtés + allège + linteau autour de la fenêtre");

// Vues
const sud = calculerFacade(p, "sud");
ok(sud.rectangles.some((r) => r.type === "porte"), "la façade sud montre la porte");
ok(!calculerFacade(p, "est").rectangles.some((r) => r.type === "porte"), "la façade est ne montre pas la porte (vue par la tranche)");
const coupe = calculerCoupe(p, { x: 2.5, y: -1 }, { x: 2.5, y: 5 });
ok(coupe.rectangles.filter((r) => r.type === "coupe").length >= 3, "la coupe traverse 2 murs et la dalle");
ok(dessinerPlan(p).includes("Séjour") && planSVGExport(p).svg.startsWith("<?xml"), "le plan SVG est généré");

// IFC
const ifc = genererIFC({ ...p, nom: "Été à l'école" });
ok(ifc.startsWith("ISO-10303-21;") && ifc.includes("FILE_SCHEMA(('IFC4'))"), "en-tête IFC4");
ok((ifc.match(/IFCWALL\(/g) ?? []).length === 4, "4 murs IFC");
ok(ifc.includes("IFCDOOR(") && ifc.includes("IFCWINDOW(") && ifc.includes("IFCSLAB(") && ifc.includes("IFCSPACE("), "porte, fenêtre, dalle et pièce exportées");
ok(ifc.includes("\\X2\\00C9\\X0\\t\\X2\\00E9\\X0\\ \\X2\\00E0\\X0\\ l''\\X2\\00E9\\X0\\cole"), "accents et apostrophes codés correctement");

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------
console.log("\n— Catalogue");
const nb = (g: string) => BIBLIOTHEQUES.find((b) => b.genre === g)!.elements.length;
ok(TYPES_MURS.length >= 15 && TYPES_PORTES.length >= 12 && TYPES_FENETRES.length >= 12, "types de murs, portes et fenêtres chargés");
ok(SOLS.length >= 15 && REVETEMENTS_MURAUX.length >= 10 && MATERIAUX.length >= 15, "sols, revêtements muraux et matériaux chargés");
ok(MOBILIER.length >= 35 && DECORATION.length >= 15, "mobilier et décoration chargés");
ok(nb("mobilier") === MOBILIER.length && BIBLIOTHEQUES.length === 8, "8 bibliothèques dans le panneau");
const tousIds = BIBLIOTHEQUES.flatMap((b) => b.elements.map((e) => e.id));
ok(new Set(tousIds).size === tousIds.length, "identifiants du catalogue uniques");
ok([...MOBILIER, ...DECORATION].every((o) => FORMES[o.forme] && o.largeur > 0 && o.profondeur > 0 && o.hauteur > 0), "chaque meuble a une forme et des dimensions");
ok(TYPES_MURS.every((t) => t.couches.some((c) => c.fonction === "structure")), "chaque type de mur a une couche porteuse/structure");
for (const id of ["mur-parpaing-15-enduit", "mur-parpaing-20-enduit", "mur-btc-enduit", "mur-brique-apparente", "mur-beton-banche", "cloison-platre-72", "cloison-bois", "mur-double-isole", "mur-pierre"]) {
  ok(TYPES_MURS.some((t) => t.id === id), `type de mur « ${id} »`);
}
ok(TYPES_PORTES.some((t) => t.fonctionnement === "galandage") && TYPES_PORTES.some((t) => t.fonctionnement === "sectionnelle"), "portes à galandage et de garage sectionnelle");
ok(TYPES_FENETRES.some((t) => t.fonctionnement === "nacos") && TYPES_FENETRES.some((t) => t.protection === "volets"), "fenêtres à persiennes (nacos) et avec volets");
ok(rechercher(MOBILIER, "lit 160").some((o) => o.id === "lit-160"), "recherche « lit 160 »");
ok(rechercher(SOLS, "gres cerame").length > 0, "recherche sans accents (« gres cerame »)");
ok(resumeCataloguePourIA().includes("canape-3-places") && resumeCataloguePourIA().length < 12000, "résumé du catalogue pour l'IA (compact)");
const lit = { id: "m", niveauId: "niv-0", catalogueId: "lit-160", x: 0, y: 0, rotation: 0 };
ok(formeMobilier(lit).solides.length >= 2, "le lit est fait de plusieurs volumes simples");
const e90 = empreinteMobilier({ ...lit, rotation: 90 });
ok(Math.abs(Math.max(...e90.map((q) => q.x)) - Math.max(...empreinteMobilier(lit).map((q) => q.y))) < 1e-9, "une rotation de 90° échange largeur et profondeur");

// ---------------------------------------------------------------------------
// Changement de type, revêtements, mobilier, glisser-déposer
// ---------------------------------------------------------------------------
console.log("\n— Types et mobilier");
const btc = appliquerTypeMur(p, "mur-sud", "mur-btc-enduit");
const murBtc = btc.murs.find((m) => m.id === "mur-sud")!;
const typeBtc = TYPES_MURS.find((t) => t.id === "mur-btc-enduit")!;
ok(murBtc.typeId === "mur-btc-enduit" && murBtc.epaisseur === epaisseurType(typeBtc) && murBtc.materiau === "btc", "changer le type d'un mur : épaisseur et matériau suivent");
ok(verifierProjet(btc).ok && btc.portes.length === p.portes.length, "le mur changé reste valide et garde sa porte");
ok(Math.abs(couchesDuMur(murBtc).reduce((s, c) => s + c.epaisseur, 0) - murBtc.epaisseur) < 1e-6, "les couches font l'épaisseur du mur");
const cloison = appliquerTypeMur(p, "mur-sud", "cloison-platre-72").murs.find((m) => m.id === "mur-sud")!;
ok(cloison.epaisseur < 0.1, "une cloison est plus fine qu'un mur");
const baie = appliquerTypeOuverture(p, "fenetres", p.fenetres[0].id, "baie-vitree-240");
ok(baie.fenetres[0].typeId === "baie-vitree-240" && baie.fenetres[0].largeur === 2.4 && baie.fenetres[0].allege === 0 && verifierProjet(baie).ok, "changer le type d'une fenêtre (baie vitrée)");
const garage = appliquerTypeOuverture(p, "portes", p.portes[0].id, "porte-garage-sectionnelle");
ok(verifierProjet(garage).ok && garage.portes[0].largeur <= 4.9, "une porte de garage reste dans son mur (recadrée)");
const peint = appliquerRevetementMur(p, "mur-sud", "gauche", "mural-peinture-couleur", "#AA3300");
ok(peint.murs[0].revetementGauche?.couleur === "#AA3300" && verifierProjet(peint).ok, "peinture de couleur sur une face");
const inv = inverserMur(peint, "mur-sud");
ok(inv.murs[0].revetementDroite?.id === "mural-peinture-couleur" && Math.abs(inv.portes[0].position - (5 - p.portes[0].position)) < 1e-9, "inverser un mur échange les faces et garde la porte en place");
const avecLit = ajouterMobilier(p, "lit-140", { x: 2, y: 2 });
const idLit = avecLit.mobilier.at(-1)!.id;
ok(tourner(avecLit, idLit, 15).mobilier.at(-1)!.rotation === 15 && tourner(avecLit, idLit, -15).mobilier.at(-1)!.rotation === 345, "rotation par pas de 15° (et retour à 345°)");
const dup = dupliquer(avecLit, "mobilier", idLit);
ok(dup.projet.mobilier.length === avecLit.mobilier.length + 1 && dup.id !== idLit, "dupliquer un meuble");
ok(!verifierProjet({ ...p, mobilier: [{ ...lit, catalogueId: "meuble-imaginaire" }] }).ok, "un meuble inconnu du catalogue est refusé");
const d1 = deposer(p, "sol-carrelage-60x60", { x: 2.5, y: 2 });
ok(!("erreur" in d1) && d1.projet.pieces[0].materiauSol === "sol-carrelage-60x60", "déposer un sol dans une pièce");
const d2 = deposer(p, "porte-coulissante-83", { x: 0, y: 2 });
ok(!("erreur" in d2) && d2.projet.portes.length === 2 && verifierProjet(d2.projet).ok, "déposer une porte sur un mur");
const d3 = deposer(p, "porte-coulissante-83", { x: 2.5, y: 2 });
ok("erreur" in d3, "une porte déposée loin d'un mur est refusée");
const d4 = deposer(p, "chaise", { x: 1, y: 1 });
ok(!("erreur" in d4) && d4.projet.mobilier.length === p.mobilier.length + 1, "déposer un meuble");
const d5 = deposer(p, "mur-pierre", { x: 2.5, y: 0.05 });
ok(!("erreur" in d5) && d5.projet.murs[0].typeId === "mur-pierre", "déposer un type de mur sur un mur");
const ancien = structuredClone(p);
ancien.murs[0].materiau = "brique";
ancien.pieces[0].materiauSol = "carrelage";
const migre = migrerProjet(ancien);
ok(migre.murs[0].materiau === "brique-cuite" && SOLS.some((s) => s.id === migre.pieces[0].materiauSol), "un projet V1 (anciens noms) est migré");

// ---------------------------------------------------------------------------
// IFC : types, matériaux, couches
// ---------------------------------------------------------------------------
console.log("\n— IFC avec le catalogue");
const ifc2 = genererIFC(peint);
ok(ifc2.includes("IFCWALLTYPE(") && ifc2.includes("IFCDOORTYPE(") && ifc2.includes("IFCWINDOWTYPE("), "types de murs, portes et fenêtres exportés");
ok(ifc2.includes("IFCRELDEFINESBYTYPE("), "chaque élément est relié à son type");
ok(ifc2.includes("IFCMATERIALLAYERSET(") && ifc2.includes("IFCMATERIALLAYERSETUSAGE(") && (ifc2.match(/IFCMATERIALLAYER\(/g) ?? []).length >= 3, "couches de mur (IfcMaterialLayerSet)");
ok(ifc2.includes("IFCMATERIALPROPERTIES(") && ifc2.includes("Pset_MaterialCommon"), "propriétés des matériaux (masse volumique)");
ok(ifc2.includes("IFCCOVERING(") && ifc2.includes(".FLOORING.") && ifc2.includes(".CLADDING."), "revêtements de sol et de mur (IfcCovering)");
ok(ifc2.includes("IFCFURNITURE("), "mobilier exporté (IfcFurniture)");
const sdb = ajouterMobilier(ajouterMobilier(p, "wc", { x: 1, y: 1 }), "lavabo", { x: 3, y: 1 });
ok(genererIFC(sdb).includes("IFCSANITARYTERMINAL("), "sanitaires exportés (IfcSanitaryTerminal)");

// ---------------------------------------------------------------------------
// Thèmes
// ---------------------------------------------------------------------------
console.log("\n— Thèmes");
ok(THEMES.length === 5 && THEMES.map((t) => t.nom).join("|") === "Calque|Atelier de nuit|Bleu de plan|Terre cuite|Contraste élevé", "les 5 thèmes");
for (const t of THEMES) {
  const pr = appliquerTheme(preferencesParDefaut(), t);
  const mauvais = controlesLisibilite(pr).filter((c) => c.ratio < c.minimum);
  ok(mauvais.length === 0, `thème « ${t.nom} » lisible${mauvais.length ? " — " + mauvais.map((m) => m.nom).join(", ") : ""}`);
}
const nuit = appliquerTheme(preferencesParDefaut(), THEMES[1]);
ok(calculerVariables(nuit).vars["--fond"] === "#14161A" && calculerVariables(nuit).attrs["data-theme"] === "sombre", "variables CSS du thème « Atelier de nuit »");
ok(calculerVariables(appliquerTheme(preferencesParDefaut(), THEMES[2])).vars["--police-cotes"].includes("monospace"), "« Bleu de plan » : cotes en chasse fixe");
ok(calculerVariables(appliquerTheme(preferencesParDefaut(), THEMES[4])).vars["--bordure-largeur"] === "2px", "« Contraste élevé » : bordures épaisses");
const gris = { ...preferencesParDefaut(), couleurs: { ...preferencesParDefaut().couleurs, fond: "#777777", panneau: "#808080", accent: "#7A7A7A" } };
ok(controlesLisibilite(gris).some((c) => c.ratio < c.minimum), "des couleurs grises sont signalées comme peu lisibles");
ok(controlesLisibilite(corrigerLisibilite(gris)).every((c) => c.ratio >= c.minimum), "« Corriger la lisibilité » règle le problème");
const relu = lireTheme(exporterTheme({ ...nuit, pasGrille: 0.25, barreOutils: "haut" }));
ok(relu.ok && relu.prefs.pasGrille === 0.25 && relu.prefs.barreOutils === "haut" && relu.prefs.couleurs.accent === "#22D3EE", "export puis import d'un thème");
ok(!lireTheme("pas du json").ok && !lireTheme('{"couleurs":{"fond":"rouge"}}').ok, "un fichier de thème invalide est refusé");

console.log(echecs ? `\n${echecs} test(s) en échec` : "\nTous les tests unitaires passent");
process.exit(echecs ? 1 : 0);
