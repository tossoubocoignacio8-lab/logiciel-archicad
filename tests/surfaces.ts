/**
 * Tests du respect des surfaces : interprétation de la surface demandée, surface habitable,
 * tolérance (−5 % / +10 %), part des circulations, pièces dans leurs surfaces de référence.
 * Lancer : npx tsx tests/surfaces.ts
 */
import { genererPlan, NB_VARIANTES } from "../lib/generateur/generer";
import { normaliserProgramme, programmeDepuisTexte, surfaceDemandee } from "../lib/generateur/programme";
import { bilanSurfaces, surfaceUtile, texteInterpretation } from "../lib/surfaces";
import { verifierProjet, type Projet } from "../lib/modele/schema";
import { projetVide } from "../lib/modele/operations";
import { REGLES_DEFAUT } from "../lib/regles";

let echecs = 0;
const ok = (condition: boolean, nom: string) => {
  console.log(`${condition ? "✓" : "✗"} ${nom}`);
  if (!condition) echecs++;
};
const f1 = (v: number) => v.toFixed(1).replace(".", ",");
const R = REGLES_DEFAUT.surfaces;

console.log("\n— Interprétation de la surface demandée");
{
  const a = surfaceDemandee("maison R+1 de 120 m², 3 chambres");
  ok(a?.valeur === 120 && a.parNiveau === false, "« R+1 de 120 m² » → 120 m² au total");
  const b = surfaceDemandee("maison R+1 de 120 m² par niveau");
  ok(b?.valeur === 120 && b.parNiveau === true, "« 120 m² par niveau » → par niveau");
  const c = surfaceDemandee("R+2 avec 90 m2 par étage");
  ok(c?.valeur === 90 && c.parNiveau === true, "« 90 m2 par étage » → par niveau");
  const d = surfaceDemandee("T3 avec une chambre de 14 m² et 70 m² au total");
  ok(d?.valeur === 70 && !d.parNiveau, "la surface d'une pièce (chambre de 14 m²) est ignorée");
  ok(surfaceDemandee("maison 3 chambres") === null, "pas de surface : rien d'imposé");
  ok(texteInterpretation(120, false, 2) === "120 m² habitables au total, soit environ 60 m² par niveau", "texte : « 120 m² habitables au total, soit environ 60 m² par niveau »");
  ok(texteInterpretation(120, true, 2).startsWith("120 m² habitables par niveau, soit environ 240 m² au total"), "texte de l'interprétation « par niveau »");
}

console.log("\n— Surface utile (entre les faces des murs)");
{
  // pièce de 4 × 3 m à l'axe, murs de 20 cm tout autour : (4 − 0,2) × (3 − 0,2) = 10,64 m²
  const p = { ...projetVide() } as Projet;
  const murs = [
    [0, 0, 4, 0],
    [4, 0, 4, 3],
    [4, 3, 0, 3],
    [0, 3, 0, 0],
  ].map(([a, b, c, d], i) => ({ id: `m${i}`, niveauId: p.niveaux[0].id, debut: { x: a, y: b }, fin: { x: c, y: d }, epaisseur: 0.2, hauteur: 2.7, materiau: "beton" as const }));
  const piece = { id: "p", niveauId: p.niveaux[0].id, nom: "Chambre", contour: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }] };
  const u = surfaceUtile(piece, murs as Projet["murs"]);
  ok(Math.abs(u - 10.64) < 0.01, `rectangle 4 × 3 m, murs de 20 cm : ${u.toFixed(2)} m² (attendu 10,64)`);
}

console.log("\n— Les 5 cas de la demande (tolérance −5 % / +10 %, aucune erreur)");
const cas: [string, string][] = [
  ["Studio de 30 m²", "studio de 30 m²"],
  ["T3 de 70 m²", "T3 de 70 m²"],
  ["R+1 de 120 m² au total", "maison R+1 de 120 m², 3 chambres, salon ouvert sur la cuisine, 2 salles d'eau, toiture 4 versants en tôle"],
  ["R+1 de 120 m² par niveau", "maison R+1 de 120 m² par niveau"],
  ["R+2 de 200 m²", "maison R+2 de 200 m², 5 chambres"],
];
const tableau: string[] = [];
for (const [nom, texte] of cas) {
  const prog = normaliserProgramme(programmeDepuisTexte(texte));
  for (let v = 0; v < NB_VARIANTES; v++) {
    const r = genererPlan(prog, v);
    const b = r.rapport.surfaces ?? bilanSurfaces(r.projet);
    const c = b.cible;
    const erreurs = r.rapport.problemes.filter((x) => x.gravite === "erreur").map((x) => x.message);
    ok(!!c && c.dansTolerance && erreurs.length === 0 && verifierProjet(r.projet).ok, `${nom}, variante ${v + 1} : ${f1(b.habitable)} m² (${b.niveaux.map((n) => f1(n.habitable)).join(" + ")}), écart ${c ? f1(c.ecart) : "?"} %, circulations ${f1(b.partCirculations)} % ${erreurs.join(" | ")}`);
    ok(b.partCirculations <= R.circulationsMax, `${nom}, variante ${v + 1} : circulations ≤ ${R.circulationsMax} %`);
    if (v === 0) tableau.push(`| ${nom} | ${c ? f1(c.attendu) : "—"} | ${b.niveaux.map((n) => f1(n.habitable)).join(" + ")} | ${f1(b.habitable)} | ${c ? (c.ecart > 0 ? "+" : "") + f1(c.ecart) : "—"} % | ${f1(b.partCirculations)} % | ${r.rapport.nbErreurs} |`);
  }
}
// pas de WC ni de salle d'eau démesurés, chambres dans leur fourchette (à 30 % près : la géométrie arrondit)
{
  const r = genererPlan(normaliserProgramme(programmeDepuisTexte(cas[2][1])), 0);
  const trop = r.projet.pieces.filter((p) => {
    const s = surfaceUtile(p, r.projet.murs.filter((m) => m.niveauId === p.niveauId));
    return (/^wc/i.test(p.nom) && s > R.wcMax * 1.6) || (/salle d.eau/i.test(p.nom) && s > R.salleEauMax * 1.3) || (/chambre/i.test(p.nom) && (s > R.chambreMax * 1.3 || s < R.chambreMin - 0.05));
  });
  ok(trop.length === 0, `R+1 de 120 m² : WC, salles d'eau et chambres dans leurs surfaces de référence ${trop.map((p) => p.nom).join(", ")}`);
  ok(r.projet.cibleSurface?.valeur === 120 && r.projet.cibleSurface.parNiveau === false, "la surface demandée est gardée dans le projet (cibleSurface)");
  ok(!!r.rapport.surfaces?.cible?.interpretation.includes("au total"), `rapport : « ${r.rapport.surfaces?.cible?.interpretation} »`);
  // l'autre interprétation (bouton du rapport) : 240 m² au total
  const prog = normaliserProgramme(programmeDepuisTexte(cas[2][1]));
  const r2 = genererPlan({ ...prog, cible: { valeur: 120, parNiveau: true } }, 0);
  const b2 = r2.rapport.surfaces!;
  ok(!!b2.cible && b2.cible.attendu === 240 && b2.cible.dansTolerance && r2.rapport.nbErreurs === 0, `bascule « par niveau » : ${f1(b2.habitable)} m² pour 240 m² (écart ${f1(b2.cible?.ecart ?? 0)} %)`);
}
// hors tolérance : signalé dans le rapport
{
  const r = genererPlan(normaliserProgramme(programmeDepuisTexte("T3 de 70 m²")), 0);
  const faux = { ...r.projet, cibleSurface: { valeur: 120, parNiveau: false } };
  const b = bilanSurfaces(faux);
  ok(!!b.cible && !b.cible.dansTolerance && b.cible.ecart < -5, `écart hors tolérance détecté (${f1(b.cible?.ecart ?? 0)} %)`);
}

console.log("\n| Cas | Demandé (m²) | Par niveau (m²) | Total (m²) | Écart | Circulations | Erreurs |");
console.log("|---|---|---|---|---|---|---|");
for (const l of tableau) console.log(l);

console.log(echecs ? `\n${echecs} test(s) de surfaces en échec` : "\nTous les tests de surfaces passent");
process.exit(echecs ? 1 : 0);
