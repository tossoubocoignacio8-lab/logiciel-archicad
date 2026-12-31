/**
 * tests/variantes.ts — V1.10 : VARIANTES ET COMPARAISON
 * Programmes types : T3 de 70 m², maison 4 chambres de 150 m² sur une parcelle de 20 × 25 m, R+1 de 120 m².
 * Pour chacun : au moins 3 variantes réellement différentes (famille, forme, emprise), sans erreur, dans la
 * tolérance de surface ; coût de la comparaison = devis du dossier de chaque variante ; points forts et faibles ;
 * régénération ; planche PDF ; variantes gardées dans le projet (schéma) ; lecture « N chambres de 150 m² ».
 */

import { readFileSync } from "node:fs";
import { normaliserProgramme, programmeDepuisTexte, surfaceDemandee, type ProgrammeNormalise } from "../lib/generateur/programme";
import { genererPlan } from "../lib/generateur/generer";
import { bornesRectangle } from "../lib/parcelle/geometrie";
import { ProjetSchema, TerrainSchema, verifierProjet } from "../lib/modele/schema";
import { appreciations, famillesPour, genererVariantesDistinctes, indicateurs, mentionPrix, regenererVariante, signature, tableauComparaison, type Variante } from "../lib/variantes";
import { comparaisonVersPDF, plancheComparaison } from "../lib/variantes/planche";
import { preparer } from "../lib/dossier";
import { verifierPlan } from "../lib/verification/verifier";
import { empriseBatiment } from "../lib/parcelle/batiment";
import { bilanImplantation } from "../lib/parcelle/controles";

let echecs = 0;
let reussis = 0;
function ok(condition: unknown, message: string) {
  if (condition) {
    reussis++;
    console.log(`  ✓ ${message}`);
  } else {
    echecs++;
    console.log(`  ✗ ${message}`);
  }
}

const terrain = TerrainSchema.parse({ bornes: bornesRectangle(20, 25), limites: [{ type: "voie", largeurVoie: 10 }, { type: "mitoyen" }, { type: "mitoyen" }, { type: "mitoyen" }] });

console.log("\n— Lecture de la demande");
ok(surfaceDemandee("maison 4 chambres de 150 m²")?.valeur === 150, "« maison 4 chambres de 150 m² » : 150 m² au total (et non une chambre de 150 m²)");
ok(surfaceDemandee("chambre de 12 m²") === null, "« chambre de 12 m² » reste la surface d'une pièce");
ok(normaliserProgramme(programmeDepuisTexte("maison 3 chambres avec patio")).forme === "U", "« avec patio » : plan en U (cour intérieure)");

const CAS: { nom: string; texte: string; parcelle: boolean; familles: string[] }[] = [
  { nom: "T3 de 70 m²", texte: "T3 de 70 m²", parcelle: false, familles: ["compacte", "L", "etage"] },
  { nom: "maison 4 chambres de 150 m² sur parcelle 20 × 25 m", texte: "maison 4 chambres de 150 m²", parcelle: true, familles: ["compacte", "L", "etage"] },
  { nom: "R+1 de 120 m²", texte: "R+1 de 120 m² avec 3 chambres", parcelle: false, familles: ["compacte", "L", "patio", "plain-pied"] },
];

for (const c of CAS) {
  console.log(`\n— ${c.nom}`);
  const p = normaliserProgramme(programmeDepuisTexte(c.texte));
  const t0 = Date.now();
  const { variantes, ecartees } = genererVariantesDistinctes(p, { base: c.parcelle ? { terrain } : null, nomProjet: c.nom });
  const duree = Date.now() - t0;
  ok(variantes.length >= 3 && variantes.length <= 4, `${variantes.length} variantes proposées (3 ou 4), en ${(duree / 1000).toFixed(1)} s, sans appel à l'IA`);
  for (const f of c.familles) ok(variantes.some((v) => v.famille === f), `famille « ${f} » présente`);
  ok(new Set(variantes.map((v) => v.famille)).size === variantes.length, "une famille différente par variante");
  const sigs = variantes.map((v) => signature(v.projet));
  ok(new Set(sigs).size === variantes.length, `formes réellement différentes : ${sigs.join(" ; ")}`);
  // emprises : au moins deux formes de contour (rectangle, L, U) ou des nombres de niveaux différents
  const formes = new Set(variantes.map((v) => `${empriseBatiment(v.projet)[0]?.length ?? 0}-${v.projet.niveaux.length}`));
  ok(formes.size >= 3, `au moins 3 combinaisons forme × niveaux (${[...formes].join(", ")})`);
  for (const v of variantes) {
    const r = verifierPlan(v.projet);
    ok(r.nbErreurs === 0, `${v.nom} : aucune erreur à la vérification complète`);
    const cib = r.surfaces?.cible;
    ok(!cib || cib.dansTolerance, `${v.nom} : surface ${r.surfaces?.habitable} m² dans la tolérance (${cib ? `${cib.ecart.toFixed(1)} %` : "—"})`);
    ok(verifierProjet(v.projet).ok, `${v.nom} : modèle valide`);
    if (c.parcelle) {
      const bi = bilanImplantation(v.projet);
      ok(bi?.dansZone, `${v.nom} : dans la zone constructible de la parcelle`);
    }
    if (v.famille === "patio") ok((v.projet.annexes ?? []).some((a) => a.type === "patio"), `${v.nom} : patio dessiné entre les ailes`);
  }
  // comparaison cohérente avec le devis du dossier de chaque variante
  const liste = variantes.map((v) => ({ nom: v.nom, famille: v.famille, ind: indicateurs(v.projet) }));
  for (const [i, v] of variantes.entries()) {
    const d = preparer(v.projet).devis;
    ok(liste[i].ind.cout === d.totalGeneral, `${v.nom} : coût de la comparaison = devis du dossier (${d.totalGeneral.toLocaleString("fr-FR")} FCFA)`);
    ok(Math.abs(liste[i].ind.surfaceHabitable - (verifierPlan(v.projet).surfaces?.habitable ?? 0)) < 0.1, `${v.nom} : surface habitable cohérente avec le rapport`);
  }
  const tab = tableauComparaison(liste);
  const libelles = tab.map((l) => l[0]);
  for (const l of ["Surface habitable", "Emprise au sol", "Part des circulations", "Nombre de pièces", "Coût estimé", "Confort climatique", "Ventilation traversante"]) ok(libelles.includes(l), `tableau : ligne « ${l} »`);
  if (c.parcelle) {
    ok(libelles.includes("Stationnement") && libelles.includes("Jardin restant"), "tableau : stationnement et jardin restant (parcelle)");
    ok(liste.every((x) => x.ind.jardin !== null && x.ind.jardin > 0 && x.ind.stationnement !== null), "jardin restant et places calculés pour chaque variante");
    const etage = liste.find((x) => x.famille === "etage"), compacte = liste.find((x) => x.famille === "compacte");
    ok(etage && compacte && etage.ind.jardin! > compacte.ind.jardin!, "la maison à étage laisse plus de jardin que la maison compacte de plain-pied");
  }
  ok(/Prix : .+\d{2}\/\d{2}\/\d{4}/.test(mentionPrix(liste.map((x) => x.ind))), "mention de la source et de la date des prix");
  const app = appreciations(liste);
  ok(app.every((a) => a.forts.length >= 1 && a.forts.length <= 2 && a.faibles.length <= 2), "1 ou 2 points forts (et au plus 2 points faibles) par variante");
  const moinsChere = liste.reduce((m, x) => (x.ind.cout < m.ind.cout ? x : m));
  ok(app[liste.indexOf(moinsChere)].forts.some((t) => /moins chère/.test(t)), `la moins chère (${moinsChere.famille}) est signalée`);
  ok(ecartees.every((e) => e.raison.length > 5), `variantes écartées avec leur raison (${ecartees.map((e) => `${e.famille} : ${e.raison.slice(0, 60)}`).join(" | ") || "aucune"})`);
  // régénération : une autre disposition, différente des variantes gardées
  const n = regenererVariante(p, variantes, variantes[0], { base: c.parcelle ? { terrain } : null, nomProjet: c.nom });
  ok(n && !sigs.includes(signature(n.projet)) && verifierPlan(n.projet).nbErreurs === 0, `régénérer « ${variantes[0].nom} » : ${n ? n.nom : "rien"} (nouvelle, sans erreur)`);
  // planche PDF
  const pl = plancheComparaison(variantes, { nom: c.nom });
  ok(pl.prims.filter((x) => x.t === "txt" && /Comparaison|COMPARAISON/.test(x.s)).length >= 1 && pl.tableaux[0].lignes.length === tab.length, "planche « Comparaison des variantes » : titre et tableau");
  const pdf = comparaisonVersPDF(variantes, { nom: c.nom });
  ok(Buffer.from(pdf.slice(0, 5)).toString() === "%PDF-" && pdf.length > 5000, `PDF de la planche (${Math.round(pdf.length / 1024)} Ko)`);
  // variantes gardées dans le projet, choix d'une variante
  const courant = genererPlan(p, 0).projet;
  const avec = { ...courant, variantes: { programme: p, liste: variantes as unknown[], ecartees, choisie: variantes[1].id } };
  const relu = ProjetSchema.safeParse(JSON.parse(JSON.stringify(avec)));
  ok(relu.success && relu.data.variantes?.liste.length === variantes.length && relu.data.variantes.choisie === variantes[1].id, "variantes et choix enregistrés avec le projet (relus après JSON)");
  const choisie = relu.success ? ProjetSchema.safeParse((relu.data.variantes!.liste[1] as unknown as Variante).projet) : null;
  ok(choisie?.success && verifierPlan(choisie.data).nbErreurs === 0, "la variante choisie se rouvre comme projet en cours, sans erreur");
}

console.log("\n— Programme réel rendu par une IA (R+1 de 120 m², 3 salles d'eau, terrain supposé de 15 × 20 m)");
{
  const brut = JSON.parse(readFileSync(new URL("./donnees/programme-ia-r1-120m2.json", import.meta.url), "utf8")) as ProgrammeNormalise;
  const t0 = Date.now();
  const { variantes, ecartees } = genererVariantesDistinctes(brut, { nomProjet: "Programme IA" });
  ok(variantes.length >= 3, `${variantes.length} variantes sans erreur (${variantes.map((v) => v.famille).join(", ")}) en ${((Date.now() - t0) / 1000).toFixed(1)} s ; écartées : ${ecartees.map((e) => `${e.famille} (${e.raison})`).join(", ") || "aucune"}`);
  ok(variantes.every((v) => verifierPlan(v.projet).nbErreurs === 0 && verifierPlan(v.projet).surfaces?.cible?.dansTolerance), "toutes dans la tolérance de la surface demandée (120 m²)");
  const pp = variantes.find((v) => v.famille === "plain-pied");
  ok(pp && pp.avertissements.some((a) => /Terrain supposé de 15 × 20 m/.test(a)), "plain-pied : le terrain supposé trop petit est levé, et c'est signalé");
}

console.log("\n— Familles selon la demande");
ok(famillesPour(normaliserProgramme(programmeDepuisTexte("T3 de 70 m²"))).includes("etage"), "plain-pied demandé : une variante à étage est essayée");
ok(famillesPour(normaliserProgramme(programmeDepuisTexte("R+1 de 120 m² avec 3 chambres"))).includes("plain-pied"), "R+1 demandé : une variante de plain-pied est essayée");
ok(!famillesPour(normaliserProgramme(programmeDepuisTexte("R+1 avec boutique au rez-de-chaussée sur la rue et logement à l'étage"))).includes("plain-pied"), "boutique + logement à l'étage : pas de variante de plain-pied (la demande serait trahie)");

console.log(echecs ? `\n${echecs} échec(s), ${reussis} réussi(s)` : `\nTous les tests V1.10 (variantes) passent (${reussis}).`);
process.exit(echecs ? 1 : 0);
