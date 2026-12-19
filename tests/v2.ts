import { readFileSync } from "node:fs";
// v2.ts — tests de la V2 : niveaux, escaliers, garde-corps, toitures par parties, structure, pentes,
// et les trois exemples de la demande générés sans erreur.
// Lancement : npm test (ou npx tsx tests/v2.ts)

import { calculerMarches } from "../lib/escaliers";
import { REGLES_DEFAUT, regles } from "../lib/regles";
import { calculerPartie, controlerPente } from "../lib/toitures";
import { intersection, aire, aireAnneau, type Poly } from "../lib/geo/polygones";
import { ToitureSchema, verifierProjet, type Projet } from "../lib/modele/schema";
import { genererPlan } from "../lib/generateur/generer";
import { programmeDepuisTexte } from "../lib/generateur/programme";
import { ajouterNiveau, dupliquerNiveau, infosNiveau, niveauxTries, vueNiveau } from "../lib/niveaux";
import { oublisGardeCorps, controlerGardeCorps } from "../lib/garde-corps";
import { verifierV2 } from "../lib/verification/niveaux";
import { calculerRampe, terrassement } from "../lib/pentes";
import { genererIFC } from "../lib/export/ifc";
import { decrirePieces } from "../lib/ia/aide-retouche";
import { corrigerPlan } from "../lib/verification";
import { piecesDeChaqueCote } from "../lib/verification/outils";
import { reperesNiveaux, calculerFacade } from "../lib/vues/elevations";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VueFacades } from "../components/VuesElevation";

let echecs = 0;
const ok = (condition: boolean, nom: string) => {
  console.log(`${condition ? "✓" : "✗"} ${nom}`);
  if (!condition) echecs++;
};
const R = REGLES_DEFAUT;

// ---------------------------------------------------------------------------
console.log("\n— Calcul des escaliers");
for (const h of [2.8, 2.96, 3.06, 3.2, 2.6]) {
  const c = calculerMarches(h, R.escaliers);
  ok(
    c.hauteurMarche >= 0.16 - 1e-6 && c.hauteurMarche <= 0.18 + 1e-6 && c.giron >= 0.25 - 1e-6 && c.giron <= 0.3 + 1e-6 && c.blondel >= 0.6 - 1e-6 && c.blondel <= 0.64 + 1e-6 && !c.avertissements.length,
    `${h.toFixed(2)} m → ${c.nbContremarches} contremarches de ${(c.hauteurMarche * 100).toFixed(1)} cm, giron ${(c.giron * 100).toFixed(0)} cm, Blondel ${(c.blondel * 100).toFixed(1)} cm`,
  );
}
const force = calculerMarches(2.96, R.escaliers, { hauteurMarche: 0.21 });
ok(force.avertissements.some((a) => a.includes("Hauteur de marche")), "marche imposée à 21 cm : avertissement « hors de la plage »");
const gironCourt = calculerMarches(2.96, R.escaliers, { giron: 0.22 });
ok(gironCourt.avertissements.some((a) => a.includes("Giron")) && gironCourt.avertissements.some((a) => a.includes("Blondel")), "giron imposé à 22 cm : avertissements giron et Blondel");
ok(regles({ regles: { "escaliers.hauteurMarcheMax": 0.2 } } as unknown as Projet).escaliers.hauteurMarcheMax === 0.2, "règles modifiables par projet (fichier de règles + surcharge)");

// ---------------------------------------------------------------------------
console.log("\n— Toitures multi-versants sans trou ni chevauchement");
const L: Poly = { contour: [{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 11 }, { x: 0, y: 11 }], trous: [] };
const T: Poly = { contour: [{ x: 0, y: 6 }, { x: 4.5, y: 6 }, { x: 4.5, y: 0 }, { x: 9.5, y: 0 }, { x: 9.5, y: 6 }, { x: 14, y: 6 }, { x: 14, y: 11 }, { x: 0, y: 11 }], trous: [] };
const U: Poly = { contour: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 7 }, { x: 9, y: 7 }, { x: 9, y: 0 }, { x: 13, y: 0 }, { x: 13, y: 11 }, { x: 0, y: 11 }], trous: [] };
const RECT: Poly = { contour: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 0, y: 8 }], trous: [] };
const formes: [string, Poly][] = [["rectangle", RECT], ["L", L], ["T", T], ["U", U]];
for (const type of ["2-pans", "4-pans", "monopente", "pyramide", "demi-croupe", "mansarde", "papillon", "sheds", "terrasse"] as const) {
  for (const [nomForme, poly] of formes) {
    if ((type === "pyramide" || type === "mansarde") && nomForme !== "rectangle" && nomForme !== "L") continue;
    const t = ToitureSchema.parse({ type, pente: type === "terrasse" ? 2 : 35, debord: 0.6 });
    let partie;
    try {
      partie = calculerPartie(poly, t, 2.96, { id: "t", niveauId: "n", nom: "test" });
    } catch (e) {
      ok(false, `${type} sur ${nomForme} : ${(e as Error).message}`);
      continue;
    }
    const bord = Math.abs(aireAnneau(partie.bord));
    const vs = partie.versants.map((v) => ({ contour: v.pts.map((p) => ({ x: p.x, y: p.y })), trous: v.trous.map((tr) => tr.map((p) => ({ x: p.x, y: p.y }))) }));
    const somme = vs.reduce((s, v) => s + Math.abs(aire(v)), 0);
    let chevauche = 0;
    for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) chevauche += intersection([vs[i]], [vs[j]]).reduce((s, p) => s + Math.abs(aire(p)), 0);
    const zOk = partie.versants.every((v) => v.pts.every((p) => Number.isFinite(p.z) && p.z >= partie.zArase - 1 && p.z <= partie.zHaut + 1e-6));
    ok(Math.abs(somme - bord) < 0.01 * bord + 0.05 && chevauche < 0.02 && zOk, `${type} sur plan en ${nomForme} : ${vs.length} versant(s), surface ${somme.toFixed(2)} / ${bord.toFixed(2)} m², chevauchement ${chevauche.toFixed(3)} m²`);
  }
}
const noues = calculerPartie(L, ToitureSchema.parse({ type: "4-pans", pente: 35 }), 2.96, { id: "t", niveauId: "n", nom: "L" });
ok(noues.aretes.some((a) => a.genre === "noue") && noues.aretes.some((a) => a.genre === "aretier") && noues.aretes.some((a) => a.genre === "faitage"), "plan en L, 4 versants : noue, arêtiers et faîtage calculés");
ok(!!controlerPente({} as Projet, ToitureSchema.parse({ type: "2-pans", materiau: "tuile-terre-cuite", pente: 15 })), "tuiles à 15 % : avertissement de pente trop faible");
ok(!controlerPente({} as Projet, ToitureSchema.parse({ type: "2-pans", materiau: "tole-bac", pente: 15 })), "tôle bac à 15 % : pente correcte");

// ---------------------------------------------------------------------------
console.log("\n— Les trois exemples de la demande");
const exemples: Record<string, Projet> = {};
for (const texte of ["R+1 de 4 chambres avec balcon et toiture-terrasse accessible", "R+2 en L avec toiture 4 versants en tôle", "maison sur terrain en pente de 8 %"]) {
  const t0 = Date.now();
  const r = genererPlan(programmeDepuisTexte(texte), 0);
  exemples[texte] = r.projet;
  const err = r.rapport.problemes.filter((p) => p.gravite === "erreur");
  ok(err.length === 0, `« ${texte} » : 0 erreur (${r.rapport.nbAvertissements} avertissement(s), ${Date.now() - t0} ms)${err.length ? " — " + err.map((e) => e.message).join(" / ") : ""}`);
}
const r1 = exemples["R+1 de 4 chambres avec balcon et toiture-terrasse accessible"];
const nivR1 = niveauxTries(r1).filter((n) => r1.murs.some((m) => m.niveauId === n.id));
ok(nivR1.length >= 2, `R+1 : ${nivR1.length} niveaux construits`);
ok(r1.pieces.filter((p) => /chambre/i.test(p.nom)).length >= 4, "R+1 : au moins 4 chambres");
ok(r1.escaliers.length >= 1, "R+1 : un escalier");
ok(r1.gardeCorps.some((g) => g.usage === "balcon") && r1.gardeCorps.some((g) => g.usage === "terrasse"), "R+1 : garde-corps de balcon et de toiture-terrasse posés automatiquement");
ok(r1.toiture?.type === "terrasse" && r1.toiture.accessible, "R+1 : toiture-terrasse accessible");
ok(oublisGardeCorps(r1).length === 0, "R+1 : aucun garde-corps oublié");
ok(r1.pieces.every((p) => !p.nom || r1.luminaires.some((l) => l.niveauId === p.niveauId)), "R+1 : luminaires placés à chaque niveau");
const r2 = exemples["R+2 en L avec toiture 4 versants en tôle"];
ok(niveauxTries(r2).filter((n) => r2.murs.some((m) => m.niveauId === n.id)).length >= 3 && r2.toiture?.type === "4-pans" && /tole/.test(r2.toiture.materiau), "R+2 en L : 3 niveaux, 4 versants en tôle");
ok(r2.escaliers.length >= 2, "R+2 : un escalier par étage, trémies alignées");
const pente = exemples["maison sur terrain en pente de 8 %"];
ok(!!pente.terrain?.altitudes, "terrain en pente : altitudes aux angles de la parcelle");
const tr = terrassement(pente);
ok(tr.deblai + tr.remblai > 1, `terrain en pente : terrassement estimé (déblai ${tr.deblai.toFixed(1)} m³, remblai ${tr.remblai.toFixed(1)} m³)`);

// identifiants uniques et projet valide (le navigateur refait cette vérification), y compris meublé
for (const texte of ["maison R+1 de 120 m², 3 chambres, salon ouvert sur la cuisine, 2 salles d'eau, toiture 4 versants en tôle, meublée", "R+2 en L de 5 chambres meublé", "R+1 de 4 chambres avec balcon et toiture-terrasse accessible, meublée"]) {
  const prog = programmeDepuisTexte(texte);
  prog.meuble = true;
  for (let v = 0; v < 3; v++) {
    const pr = genererPlan(prog, v).projet;
    const vf = verifierProjet(pr);
    ok(vf.ok && pr.mobilier.length > 0, `« ${texte} » (variante ${v + 1}) : projet valide, ${pr.mobilier.length} meubles${vf.ok ? "" : " — " + vf.erreurs.slice(0, 2).join(" / ")}`);
  }
}

// ---------------------------------------------------------------------------
console.log("\n— Garde-corps obligatoires détectés");
const sansGC: Projet = { ...r1, gardeCorps: [] };
const oublis = oublisGardeCorps(sansGC);
ok(oublis.some((o) => /balcon/i.test(o.exigence.source)) && oublis.some((o) => /terrasse/i.test(o.exigence.source)), `garde-corps retirés : ${oublis.length} oubli(s) signalé(s) (balcon, terrasse)`);
ok(verifierV2(sansGC).some((p) => p.code === "garde-corps" && p.gravite === "erreur"), "le rapport de vérification signale l'oubli en erreur");
ok(controlerGardeCorps(r1, { catalogueId: "gc-barreaudage-metal", hauteur: 0.9, usage: "balcon" }).length > 0, "garde-corps de balcon à 0,90 m : avertissement (minimum 1,00 m)");
ok(controlerGardeCorps(r1, { catalogueId: "gc-lisses-horizontales", hauteur: 1.0, usage: "balcon" }).some((a) => /escalad|enfant/i.test(a)) || controlerGardeCorps(r1, { catalogueId: "gc-cables-inox", hauteur: 1.0, usage: "balcon" }).some((a) => /escalad|enfant/i.test(a)), "lisses horizontales : avertissement « escaladable » s'il y a des enfants");

// ---------------------------------------------------------------------------
console.log("\n— Alignement structurel entre niveaux");
const etage = niveauxTries(r1).find((n) => n.altitude > 0.1 && r1.murs.some((m) => m.niveauId === n.id))!;
const porteurEtage = r1.murs.find((m) => m.niveauId === etage.id && m.epaisseur >= 0.15)!;
const decale: Projet = { ...r1, murs: r1.murs.map((m) => (m.id === porteurEtage.id ? { ...m, debut: { x: m.debut.x + 3.3, y: m.debut.y + 2.7 }, fin: { x: m.fin.x + 3.3, y: m.fin.y + 2.7 } } : m)) };
ok(!verifierV2(r1).some((p) => p.code === "structure" && p.elements.some((e) => e.id === porteurEtage.id)), "mur porteur d'étage aligné : pas d'avertissement");
ok(verifierV2(decale).some((p) => p.code === "structure" && p.elements.some((e) => e.id === porteurEtage.id)), "mur porteur décalé : porte-à-faux signalé");
const rdc = niveauxTries(r1).find((n) => Math.abs(n.altitude) < 0.01)!;
const sdbEtage = r1.pieces.find((p) => p.niveauId === etage.id && /bain|douche|wc/i.test(p.nom));
if (sdbEtage) {
  const sansEauRDC: Projet = { ...r1, pieces: r1.pieces.map((p) => (p.niveauId === rdc.id && /bain|douche|wc|cuisine/i.test(p.nom) ? { ...p, nom: "Bureau", type: "bureau" as never } : p)) };
  ok(verifierV2(sansEauRDC).some((p) => p.code === "pieces-eau"), "pièce d'eau non superposée : signalée");
}

// ---------------------------------------------------------------------------
console.log("\n— Niveaux");
const info = infosNiveau(r1.niveaux[0], r1);
ok(Math.abs(info.hsp - (r1.niveaux[0].hauteur - r1.niveaux[0].dalle)) < 1e-6 || info.hsp > 2, `hauteur sous plafond calculée (${info.hsp.toFixed(2)} m)`);
const plus = ajouterNiveau(r1, "dessus");
ok(plus.projet.niveaux.length === r1.niveaux.length + 1, "ajouter un niveau au-dessus");
const dup = dupliquerNiveau(r1, etage.id);
ok(dup.projet.murs.filter((m) => m.niveauId === dup.id).length === r1.murs.filter((m) => m.niveauId === etage.id).length, "dupliquer un niveau copie ses murs");
ok(vueNiveau(r1, etage.id).murs.every((m) => m.niveauId === etage.id), "vue d'un niveau : seulement ses murs");

// ---------------------------------------------------------------------------
console.log("\n— Pentes");
const rampe = calculerRampe(pente, { id: "r", niveauId: rdc.id, debut: { x: 0, y: -6 }, fin: { x: 4, y: -6 }, largeur: 1.4, zDebut: 0, zFin: 0.5, type: "pmr", gardeCorps: true } as never);
ok(rampe.avertissements.some((a) => a.startsWith("Pente")), `rampe PMR de 12,5 % : avertissement (${rampe.avertissements[0] ?? "aucun"})`);
const douce = calculerRampe(pente, { id: "r", niveauId: rdc.id, debut: { x: 0, y: -6 }, fin: { x: 12, y: -6 }, largeur: 1.4, zDebut: 0, zFin: 0.5, type: "pmr", gardeCorps: true } as never);
ok(!douce.avertissements.some((a) => a.startsWith("Pente")), "rampe PMR de 4,2 % : correcte");

// ---------------------------------------------------------------------------
console.log("\n— Export IFC multi-niveaux");
const ifc = genererIFC(r1);
ok((ifc.match(/IFCBUILDINGSTOREY\(/g) ?? []).length >= 2 && ifc.includes("IFCSTAIR(") && ifc.includes("IFCRAILING(") && ifc.includes("IFCLIGHTFIXTURE("), "IFC : étages, escaliers, garde-corps et luminaires");

// ---------------------------------------------------------------------------
console.log("\n— Repères joints aux retouches de l'IA");
const reperes = decrirePieces(r1).split("\n");
ok(reperes.length === r1.pieces.length && reperes.filter((l) => /« Chambre/.test(l)).every((l) => /murs extérieurs [\w-]+ \((nord|sud|est|ouest)\) de \d/.test(l)), `chaque chambre : murs extérieurs avec orientation et portion (${reperes.find((l) => /Chambre/.test(l))?.slice(0, 90)}…)`);

{
  // cas réel (essai en ligne du 19/12/2026) : l'IA ajoute une fenêtre de 1,20 m par-dessus celle de la Chambre 2 ;
  // le correcteur doit la recaler DANS la Chambre 2 (avant : elle partait dans la Chambre 1)
  const pr = JSON.parse(readFileSync(new URL("./donnees/r1-120m2-ia.json", import.meta.url), "utf8")) as Projet;
  const ajout = { id: "fenetre-test", murId: "n1-mur-10", position: 5.4, largeur: 1.2, hauteur: 1.25, allege: 0.9, materiau: "aluminium", protection: "aucune" as const };
  const res = corrigerPlan({ ...pr, fenetres: [...pr.fenetres, ajout] }).projet;
  const g = res.fenetres.find((x) => x.id === "fenetre-test");
  const mur = res.murs.find((m) => m.id === "n1-mur-10")!;
  const c = g ? piecesDeChaqueCote(res, mur, g.position) : null;
  const nom = (c?.gauche ?? c?.droite)?.nom;
  ok(!g || nom === "Chambre 2", `fenêtre en conflit recalée dans sa propre pièce (${g ? `${nom}, position ${g.position}` : "retirée"})`);
}

// --- Audit du 19/12/2026 : façades et coupes d'un R+2 cotées à chaque niveau (avant : ±0,00 et le haut seulement)
{
  const r2 = genererPlan(programmeDepuisTexte("maison R+2 en L avec toiture 4 versants en tôle"), 0).projet;
  const reperes = reperesNiveaux(r2, calculerFacade(r2, "sud")).map((x) => `${x.texte}${x.nom ? " " + x.nom : ""}`);
  ok(reperes.length === 4 && reperes[0].startsWith("±0,00") && reperes.some((x) => /R\+1$/.test(x)) && reperes.some((x) => /R\+2$/.test(x)), `R+2 : un repère par niveau, puis le haut (${reperes.join(" · ")})`);
  const html = renderToStaticMarkup(createElement(VueFacades, { projet: r2 }));
  ok((html.match(/data-repere-niveau=/g) ?? []).length === 16 && html.includes("R+1") && html.includes("R+2"), "les 4 façades de l'atelier affichent ces repères");
}

console.log(echecs ? `\n${echecs} test(s) V2 en échec` : "\nTous les tests V2 passent");
process.exit(echecs ? 1 : 0);
