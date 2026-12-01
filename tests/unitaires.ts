// unitaires.ts — tests rapides du modèle, des vues et de l'export IFC
// Lancement : npm test

import { verifierProjet } from "../lib/modele/schema";
import { surfacePolygone, morceauxDeMur, longueurMur } from "../lib/modele/geometrie";
import { ajouterMur, ajouterOuverture, changerLongueurMur, genererDalle, projetExemple, supprimer } from "../lib/modele/operations";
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

console.log(echecs ? `\n${echecs} test(s) en échec` : "\nTous les tests unitaires passent");
process.exit(echecs ? 1 : 0);
