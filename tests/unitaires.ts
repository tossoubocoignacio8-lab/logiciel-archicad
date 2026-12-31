// unitaires.ts — tests rapides du modèle, du catalogue, des thèmes, des vues et de l'export IFC
// Lancement : npm test

import { verifierProjet } from "../lib/modele/schema";
import { genererPlan, NB_VARIANTES, ProgrammeImpossible } from "../lib/generateur/generer";
import { fusionnerCuisineOuverte, normaliserProgramme, programmeDepuisTexte } from "../lib/generateur/programme";
import { surfacePolygone, morceauxDeMur, longueurMur } from "../lib/modele/geometrie";
import { coordonneesAffichees, cotesAutomatiques, cotesPieces, dessinerMesures, emprise, graduations, longueurEchelle, pasDesGraduations } from "../lib/vues/mesures";
import { positionSoleil, directionSoleil } from "../lib/vues/soleil";
import { projetVide } from "../lib/modele/operations";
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
import { corrigerPlan, verifierPlan } from "../lib/verification";
import { maisonCorrecte } from "./plans-test";
import { decrireChangement, historiqueInitial, LIMITE_HISTORIQUE, reducteurHistorique } from "../lib/historique";
import { appliquerProposition } from "../lib/genie-civil";
import { creerPDF } from "../lib/export/pdf";
import { ajouterCote, ajouterTexte, coller, copier, couperCote, couperMur, supprimerPlusieurs } from "../lib/modele/operations";
import { enregistrerMeublesPerso, STYLES, verifierIdsCatalogue } from "../lib/catalogue";
import type { Projet } from "../lib/modele/schema";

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
ok(nb("mobilier") === MOBILIER.length && BIBLIOTHEQUES.length === 12, "12 bibliothèques dans le panneau (dont escaliers, garde-corps, éclairage, extérieurs V1.9)");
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

// ---------------------------------------------------------------------------
// V1.3
// ---------------------------------------------------------------------------
console.log("\n— V1.3 : vérificateur de plans (plans volontairement faux)");
{
  const fautifs: [string, (p: Projet) => void, string][] = [
    ["lit dans un mur", (p) => (p.mobilier[0].x = 7.6), "meubles-pieces"],
    ["fenêtre dans une cloison", (p) => p.fenetres.push({ ...p.fenetres[0], id: "f-cloison", murId: "cloison", position: 4, largeur: 1 }), "fenetres-exterieures"],
    ["porte sur une fenêtre", (p) => Object.assign(p.portes[0], { murId: "mur-nord", position: 5.4 }), "ouvertures-chevauchement"],
    ["porte collée à un angle", (p) => (p.portes[0].position = 0.3), "ouvertures-mur"],
    ["chambre sans fenêtre", (p) => (p.fenetres = p.fenetres.slice(0, 1)), "pieces-fenetres"],
    ["chambre sans porte", (p) => (p.portes = p.portes.slice(0, 1)), "pieces-portes"],
    ["armoire sur le lit", (p) => p.mobilier.push({ id: "armoire", niveauId: p.niveaux[0].id, catalogueId: "armoire-2-portes", x: 6.5, y: 2.5, rotation: 0 }), "meubles-chevauchement"],
    ["table devant la porte", (p) => p.mobilier.push({ id: "tb", niveauId: p.niveaux[0].id, catalogueId: "table-basse", x: 2.0, y: 0.6, rotation: 0 }), "portes-libres"],
    ["mur en double", (p) => p.murs.push({ ...p.murs[0], id: "mur-double", debut: { x: 1, y: 0 }, fin: { x: 4, y: 0 } }), "murs"],
  ];
  ok(verifierPlan(maisonCorrecte()).nbErreurs === 0, "un plan correct n'a aucune erreur");
  ok(verifierPlan(projetExemple()).nbErreurs === 0, "le projet d'exemple n'a aucune erreur");
  const t0 = Date.now();
  for (const [nom, casser, code] of fautifs) {
    const p = maisonCorrecte();
    casser(p);
    const r = verifierPlan(p);
    ok(r.problemes.some((x) => x.gravite === "erreur" && x.code === code), `${nom} : erreur « ${code} » détectée`);
    const c = corrigerPlan(p);
    ok(verifierPlan(c.projet).nbErreurs === 0 && c.corrections.length > 0, `${nom} : corrigé automatiquement (${c.corrections.length} correction(s))`);
    ok(verifierProjet(c.projet).ok, `${nom} : le plan corrigé reste valide`);
  }
  ok(Date.now() - t0 < 15000, `vérification + correction rapides (${Date.now() - t0} ms pour ${fautifs.length} plans)`);
  const petit = maisonCorrecte();
  petit.murs.find((m) => m.id === "cloison")!.debut.x = 6.8; // chambre de moins de 9 m²
  ok(verifierPlan(petit, { surfaces: "avertissement" }).problemes.every((x) => x.code !== "surfaces" || x.gravite === "avertissement"), "surfaces minimales en simple avertissement si demandé");
}

console.log("\n— V1.3 : outils d'édition et historique");
{
  const p = maisonCorrecte();
  const coupe = couperMur(p, "mur-nord", 3);
  ok(!!coupe && coupe.projet.murs.length === p.murs.length + 1, "l'outil Couper coupe un mur en deux");
  ok(!!coupe && coupe.projet.fenetres.every((f) => coupe.projet.murs.some((m) => m.id === f.murId)), "les fenêtres suivent leur morceau de mur");
  ok(couperMur(p, "mur-nord", 0.01) === null, "pas de coupe au ras d'un bout");
  const avecCote = ajouterCote(p, { x: 0, y: 0 }, { x: 8, y: 0 });
  ok(avecCote.cotes.length === 1 && verifierProjet(avecCote).ok, "cotation ajoutée");
  const avecTexte = ajouterTexte(avecCote, { x: 2, y: 2 }, "Séjour lumineux");
  ok(avecTexte.textes[0].texte === "Séjour lumineux", "texte ajouté");
  ok(couperCote(avecCote, avecCote.cotes[0].id, { x: 3, y: 0 }).cotes.length === 2, "l'outil Couper coupe aussi une cote");
  const pp = copier(p, "murs", "mur-nord")!;
  const colle = coller(p, pp);
  ok(colle.projet.murs.length === p.murs.length + 1 && colle.projet.fenetres.length === p.fenetres.length + 2, "copier-coller d'un mur avec ses fenêtres");
  ok(verifierProjet(colle.projet).ok, "le projet reste valide après collage");
  const gomme = supprimerPlusieurs(p, p.mobilier.map((m) => ({ famille: "mobilier" as const, id: m.id })));
  ok(gomme.mobilier.length === 0, "la Gomme efface plusieurs éléments");

  let h = historiqueInitial(p);
  for (let i = 0; i < 170; i++) h = reducteurHistorique(h, { type: "appliquer", projet: ajouterMobilier(h.etapes[h.index].projet, "chaise", { x: 1, y: 1 }), historique: true });
  ok(h.etapes.length === LIMITE_HISTORIQUE && LIMITE_HISTORIQUE >= 100, `historique limité à ${LIMITE_HISTORIQUE} étapes (≥ 100)`);
  const n = h.etapes[h.index].projet.mobilier.length;
  h = reducteurHistorique(h, { type: "annuler" });
  ok(h.etapes[h.index].projet.mobilier.length === n - 1, "Annuler");
  h = reducteurHistorique(h, { type: "retablir" });
  ok(h.etapes[h.index].projet.mobilier.length === n, "Rétablir");
  h = reducteurHistorique(h, { type: "aller", index: 10 });
  ok(h.index === 10, "saut direct à une étape de l'historique");
  ok(decrireChangement(p, ajouterMobilier(p, "chaise", { x: 1, y: 1 })).startsWith("Meuble ajouté"), "étape nommée « Meuble ajouté »");
  ok(decrireChangement(p, coupe!.projet) === "Mur coupé en deux", "étape nommée « Mur coupé en deux »");
}

console.log("\n— V1.3 : génie civil et PDF");
{
  const p = maisonCorrecte();
  const f = appliquerProposition(p, { libelle: "Semelle", action: "fondation", params: { type: "semelle-filante", largeur: 0.6, profondeur: 0.8 }, etat: "proposee" });
  ok(f.structure.fondation?.largeur === 0.6 && verifierProjet(f).ok, "proposition « fondation » appliquée");
  const ch = appliquerProposition(p, { libelle: "Chaînages", action: "chainages", params: {}, etat: "proposee" });
  ok(!!ch.structure.chainages?.horizontaux, "proposition « chaînages » appliquée");
  const pdf = new TextDecoder("latin1").decode(creerPDF("Réponse génie civil", [{ texte: "Semelle filante : 60 cm × 30 cm, béton C25/30. ".repeat(80) }], "Pied"));
  ok(pdf.startsWith("%PDF-1.4") && pdf.trimEnd().endsWith("%%EOF") && pdf.includes("/Type /Page"), "export PDF bien formé");
}

console.log("\n— V1.3 : mobilier du monde et meubles sur mesure");
{
  ok(MOBILIER.length >= 120, `${MOBILIER.length} meubles et ${DECORATION.length} objets de décoration au catalogue`);
  for (const st of STYLES) ok(MOBILIER.filter((o) => o.styles?.includes(st)).length >= 3, `style « ${st} » représenté`);
  for (const c of ["Bureau", "Chambre d'enfant", "Dressing", "Buanderie", "Extérieur", "Commerce", "Religieux et culturel", "Sport"]) ok(MOBILIER.some((o) => o.categorie === c), `catégorie « ${c} »`);
  ok(rechercher(MOBILIER, "tatami").length > 0 && rechercher(MOBILIER, "lit enfant").length > 0, "recherche par mots-clés en français");
  const perso = { id: "perso-banc-test", nom: "Banc test", categorie: "Mes meubles", largeur: 1.8, profondeur: 0.5, hauteur: 0.85, couleur: "#8a6a4a", solides: [{ t: "b" as const, c: [0, 0, 0] as [number, number, number], d: [1.8, 0.5, 0.45] as [number, number, number], col: "principal" }] };
  enregistrerMeublesPerso([perso]);
  const d = deposer(maisonCorrecte(), "perso-banc-test", { x: 2, y: 3 });
  ok(!("erreur" in d) && d.projet.meublesPerso.length === 1, "un meuble sur mesure posé est recopié dans le projet");
  ok(!("erreur" in d) && verifierProjet(d.projet).ok && verifierIdsCatalogue(d.projet).length === 0, "projet avec meuble sur mesure valide");
  ok(!("erreur" in d) && genererIFC(d.projet).includes("Banc test"), "le meuble sur mesure part dans l'IFC");
}

console.log("\n— Générateur de plans (programme → plan, sans IA)");
{
  const cas: [string, string, number][] = [
    ["studio de 30 m²", "studio de 30 m² meublé", 2],
    ["T3 de 70 m²", "T3 de 70 m² meublé", 5],
    ["maison de 4 chambres de 150 m²", "maison de 4 chambres de 150 m² meublée avec 2 salles d'eau", 9],
  ];
  for (const [nom, texte, nbPiecesMin] of cas) {
    const prog = normaliserProgramme(programmeDepuisTexte(texte));
    const empreintes = new Set<string>();
    for (let v = 0; v < NB_VARIANTES; v++) {
      const r = genererPlan(prog, v);
      const erreurs = r.rapport.problemes.filter((p) => p.gravite === "erreur").map((p) => p.message);
      ok(erreurs.length === 0 && verifierProjet(r.projet).ok && r.projet.pieces.length >= nbPiecesMin, `${nom}, variante ${v + 1} : ${r.projet.pieces.length} pièces, ${r.projet.mobilier.length} meubles, aucune erreur ${erreurs.join(" | ")}`);
      empreintes.add(JSON.stringify(r.projet.murs.map((m) => [m.debut, m.fin])));
    }
    ok(empreintes.size === NB_VARIANTES, `${nom} : ${NB_VARIANTES} variantes différentes`);
  }
  const orient = genererPlan(normaliserProgramme({ pieces: [{ type: "sejour" }, { type: "chambre" }, { type: "salle-eau" }], sejour: "est", meuble: true }));
  ok(orient.rapport.nbErreurs === 0, "séjour orienté à l'est : plan tourné, aucune erreur");
  ok(genererIFC(orient.projet).includes("IFCWALL"), "plan généré exporté en IFC");
  let impossible = false;
  try {
    genererPlan(normaliserProgramme({ ...programmeDepuisTexte("maison de 4 chambres de 150 m²"), terrain: { largeur: 8, profondeur: 8 } }));
  } catch (e) {
    impossible = e instanceof ProgrammeImpossible;
  }
  ok(impossible, "programme trop grand pour le terrain : « programme impossible »");
  const p = programmeDepuisTexte("T4 de 95 m² avec cuisine ouverte, bureau et 2 salles de bains, séjour au nord");
  ok(p.pieces.filter((x) => x.type === "chambre").length === 3 && p.pieces.some((x) => x.type === "bureau") && p.pieces.some((x) => x.type === "sejour-cuisine") && p.sejour === "nord", "programme déduit du texte sans IA (T4, bureau, cuisine ouverte, nord)");
  const n = normaliserProgramme({ pieces: [{ type: "salon", nom: "Grand salon" }, { type: "Chambre parentale", meubles: ["lit-160", "meuble-invente"] }] });
  ok(n.pieces[0].type === "sejour" && n.pieces[1].type === "chambre" && n.pieces[1].meubles.join() === "lit-160", "programme normalisé : synonymes reconnus, meuble inventé retiré");
  // essai réel du 18/12/2026 : l'IA avait séparé séjour et cuisine malgré « salon ouvert sur la cuisine »
  const demande120 = "maison de plain-pied de 120 m², 3 chambres, salon ouvert sur la cuisine, 2 salles d'eau";
  const prog120 = { pieces: [{ type: "sejour", surface: 35 }, { type: "cuisine", surface: 20 }, { type: "chambre", surface: 13 }, { type: "chambre", surface: 13 }, { type: "chambre", surface: 13 }, { type: "salle-eau", surface: 6 }, { type: "salle-eau", surface: 6 }, { type: "wc", surface: 5 }], voisinages: [["cuisine", "sejour"]] as [string, string][], meuble: true };
  const f120 = fusionnerCuisineOuverte(prog120, demande120);
  const sc = f120.programme.pieces.find((x) => x.type === "sejour-cuisine");
  ok(f120.fusion && sc?.surface === 55 && !f120.programme.pieces.some((x) => x.type === "cuisine" || x.type === "sejour"), "« salon ouvert sur la cuisine » : séjour et cuisine réunis (55 m²)");
  const plan120 = genererPlan(normaliserProgramme(f120.programme), 0);
  ok(plan120.rapport.nbErreurs === 0 && plan120.projet.pieces.length === 8, `maison de 120 m² à cuisine ouverte : ${plan120.projet.pieces.length} pièces, ${plan120.projet.mobilier.length} meubles, aucune erreur`);
  ok(!fusionnerCuisineOuverte(prog120, "maison de 120 m², 3 chambres").fusion && programmeDepuisTexte(demande120).pieces.some((x) => x.type === "sejour-cuisine"), "cuisine fermée gardée si rien n'est demandé ; texte seul : cuisine ouverte reconnue");
}


console.log("\n— V1.5 : règles, cotations et soleil");
{
  // graduations adaptées au zoom (pixels par mètre)
  const cas: [number, number, number][] = [
    // zoom, pas des chiffres attendu, pas des petits traits attendu
    [8, 10, 1],
    [20, 5, 0.5],
    [60, 1, 0.5],
    [150, 0.5, 0.05],
    [400, 0.5, 0.05],
    [1000, 0.1, 0.01],
  ];
  for (const [zoom, etiq, mineur] of cas) {
    const p = pasDesGraduations(zoom);
    ok(p.etiquettes === etiq && p.mineur === mineur && p.etiquettes * zoom >= 56 && p.mineur * zoom >= 7, `zoom ${zoom} px/m : un chiffre tous les ${etiq} m, un trait tous les ${mineur * 100} cm`);
  }
  const g = graduations(-0.3, 2.05, 150);
  const chiffres = g.filter((x) => x.etiquette).map((x) => x.etiquette);
  ok(chiffres.join(" ") === "0,0 0,5 1,0 1,5 2,0" && g.length === 48 && g[0].valeur === -0.3, `graduations de -0,3 à 2,05 m au zoom 150 : ${chiffres.join(" ")} (${g.length} traits)`);
  const g2 = graduations(0, 30, 20);
  ok(g2.filter((x) => x.etiquette).map((x) => x.etiquette).join(" ") === "0 5 10 15 20 25 30", "graduations au zoom 20 : un chiffre tous les 5 m");
  ok(longueurEchelle(60) === 2 && longueurEchelle(12) === 10, "échelle graphique : longueur ronde selon le zoom");
  const c = coordonneesAffichees({ x: 3.257, y: -1.5 }, { origine: { x: 1, y: -2 } });
  ok(c.x === 2.257 && c.y === 0.5, "coordonnées du curseur par rapport à une origine déplacée");

  // plan connu : rectangle de 10 × 8 m à l'axe, murs de 20 cm, cloison de 10 cm à x = 4,
  // porte de 90 cm centrée à 2 m sur le mur sud, fenêtre de 1,20 m centrée à 7 m sur le mur nord
  const p = projetVide();
  const mur = (id: string, a: [number, number], b: [number, number], e = 0.2) => ({ id, niveauId: "niv-0", debut: { x: a[0], y: a[1] }, fin: { x: b[0], y: b[1] }, epaisseur: e, hauteur: 2.7, materiau: "parpaing" });
  p.murs = [mur("s", [0, 0], [10, 0]), mur("e", [10, 0], [10, 8]), mur("n", [10, 8], [0, 8]), mur("o", [0, 8], [0, 0]), mur("c", [4, 0], [4, 8], 0.1)];
  p.portes = [{ id: "p1", murId: "s", position: 2, largeur: 0.9, hauteur: 2.1, allege: 0, materiau: "bois" }];
  p.fenetres = [{ id: "f1", murId: "n", position: 3, largeur: 1.2, hauteur: 1.2, allege: 1, materiau: "bois" }]; // mur nord dessiné de x=10 vers x=0 : centre à x = 7
  p.pieces = [
    { id: "a", niveauId: "niv-0", nom: "Séjour", contour: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 8 }, { x: 0, y: 8 }], materiauSol: "sol-carrelage-45x45" },
    { id: "b", niveauId: "niv-0", nom: "Chambre", contour: [{ x: 4, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 4, y: 8 }], materiauSol: "sol-carrelage-45x45" },
  ];
  ok(verifierProjet(p).ok, "plan de mesure valide");
  const b = emprise(p)!;
  ok(b.min.x === -0.1 && b.max.x === 10.1 && b.min.y === -0.1 && b.max.y === 8.1, "emprise : faces extérieures des murs");
  const cotes = cotesAutomatiques(p);
  const ens = cotes.filter((x) => x.genre === "ensemble").map((x) => x.valeur);
  ok(ens.join(" ") === "10.2 8.2", `cotes d'ensemble : 10,20 m × 8,20 m (${ens.join(" × ")})`);
  const val = (genre: string, axe: "x" | "y", v: number) => cotes.filter((x) => x.genre === genre && Math.abs(x.q1[axe] - v) < 1e-6).map((x) => x.valeur.toFixed(2)).join(" ");
  ok(val("murs", "y", -1.2) === "10.20", `chaîne des murs au sud : ${val("murs", "y", -1.2)}`);
  ok(val("ouvertures", "y", -0.7) === "1.65 0.90 7.65", `chaîne des ouvertures au sud (porte de 90 cm à 1,65 m du bord) : ${val("ouvertures", "y", -0.7)}`);
  ok(val("ouvertures", "y", 8.7) === "6.50 1.20 2.50", `chaîne des ouvertures au nord (fenêtre de 1,20 m) : ${val("ouvertures", "y", 8.7)}`);
  ok(val("murs", "x", -1.2) === "8.20" && val("murs", "x", 11.2) === "8.20", "chaînes des murs à l'ouest et à l'est : 8,20 m");
  const somme = cotes.filter((x) => x.genre === "ouvertures" && Math.abs(x.q1.y + 0.7) < 1e-6).reduce((s, x) => s + x.valeur, 0);
  ok(Math.abs(somme - 10.2) < 0.005, "la chaîne des ouvertures fait bien la longueur totale (au centimètre)");
  const pieces = cotesPieces(p);
  ok(pieces[0].longueur === 3.85 && pieces[0].largeur === 7.8 && Math.abs(pieces[0].surface - 30.03) < 0.005, `séjour : 3,85 × 7,80 m intérieur, 30,03 m² utiles (${pieces[0].longueur} × ${pieces[0].largeur}, ${pieces[0].surface})`);
  ok(pieces[1].longueur === 5.85 && pieces[1].largeur === 7.8, `chambre : 5,85 × 7,80 m intérieur (${pieces[1].longueur} × ${pieces[1].largeur})`);
  const svg = dessinerMesures(p, { ensemble: true, detail: true, pieces: true }, 0.25, { cote: "#333", coteEnsemble: "#000", fond: "#fff", texte: "#000", police: "Arial" });
  ok(svg.includes(">10,20<") && svg.includes(">0,90<") && svg.includes("3,85 × 7,80 m · 30,0 m² utiles"), "cotes dessinées en SVG (valeurs au centimètre)");

  // soleil à Porto-Novo (6,5° N)
  const midiJuin = positionSoleil({ date: new Date(Date.UTC(2026, 5, 21, 11, 50)), latitude: 6.4969, longitude: 2.6289 });
  ok(midiJuin.hauteur > 72 && midiJuin.hauteur < 75 && (midiJuin.azimut < 20 || midiJuin.azimut > 340), `21 juin vers midi solaire : soleil haut (${midiJuin.hauteur.toFixed(1)}°) et au NORD (azimut ${midiJuin.azimut.toFixed(0)}°)`);
  const midiDec = positionSoleil({ date: new Date(Date.UTC(2026, 11, 21, 11, 45)), latitude: 6.4969, longitude: 2.6289 });
  ok(midiDec.hauteur > 58 && midiDec.hauteur < 62 && midiDec.azimut > 160 && midiDec.azimut < 200, `21 décembre vers midi : soleil au SUD (${midiDec.hauteur.toFixed(1)}°, azimut ${midiDec.azimut.toFixed(0)}°)`);
  const matin = positionSoleil({ date: new Date(Date.UTC(2026, 2, 20, 6, 30)), latitude: 6.4969, longitude: 2.6289 });
  ok(matin.azimut > 80 && matin.azimut < 100 && matin.hauteur > 0 && matin.hauteur < 20, `équinoxe, 7 h 30 : soleil bas à l'est (${matin.hauteur.toFixed(1)}°, azimut ${matin.azimut.toFixed(0)}°)`);
  const nuit = positionSoleil({ date: new Date(Date.UTC(2026, 2, 20, 22, 0)), latitude: 6.4969, longitude: 2.6289 });
  ok(nuit.hauteur < 0, "22 h : soleil sous l'horizon");
  const d = directionSoleil({ hauteur: 0, azimut: 90 }, 0);
  const d90 = directionSoleil({ hauteur: 0, azimut: 90 }, 90);
  ok(Math.abs(d.x - 1) < 1e-9 && Math.abs(d.y) < 1e-9 && Math.abs(d90.y + 1) < 1e-9, "direction du soleil sur le plan : le nord orientable tourne le soleil");
}

console.log(echecs ? `\n${echecs} test(s) en échec` : "\nTous les tests unitaires passent");
process.exit(echecs ? 1 : 0);
