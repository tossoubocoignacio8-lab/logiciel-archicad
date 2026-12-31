/**
 * Tests V1.9 : conception adaptée au Bénin et au climat tropical.
 *   - règles climatiques (villes, vents, débords, surélévation), score « Confort climatique » ;
 *   - ventilation traversante, protection solaire (peu d'ouvertures Est-Ouest), pluie ;
 *   - pièces et espaces courants (véranda, cuisine extérieure, magasin, boutique, salon de réception, guérite…) ;
 *   - plus aucune pièce polyvalente non demandée ; surface dans la tolérance ;
 *   - parcelle 20 × 25 m : annexes côté service, guérite près du portail ; métré.
 *   npx tsx tests/climat.ts
 */
import { normaliserProgramme, programmeDepuisTexte, elementsDemandes, type ProgrammeNormalise } from "../lib/generateur/programme";
import { genererPlan } from "../lib/generateur/generer";
import { concevoirSurParcelle } from "../lib/parcelle/implanter";
import { bornesRectangle, parcellePlan } from "../lib/parcelle/geometrie";
import { TerrainSchema, type Projet } from "../lib/modele/schema";
import { confortClimatique, ouverturesExterieures, VILLES, VILLE_DEFAUT, directionTexte } from "../lib/climat";
import { ensoleillement } from "../lib/climat/ensoleillement";
import { contourAnnexe } from "../lib/climat/annexes";
import { regles, REGLES_DEFAUT } from "../lib/regles";
import { genererDossier } from "../lib/dossier";
import { surfacePolygone } from "../lib/modele/geometrie";
import { deposer } from "../lib/modele/operations";
import { BIBLIOTHEQUES } from "../lib/catalogue";
import type { ResultatPlan } from "../lib/generateur/generer";

let echecs = 0;
function ok(condition: unknown, message: string) {
  if (condition) console.log("  ✓ " + message);
  else {
    echecs++;
    console.log("  ✗ " + message);
  }
}
const f = (v: number, d = 1) => v.toFixed(d).replace(".", ",");
const prog = (texte: string): ProgrammeNormalise => normaliserProgramme(programmeDepuisTexte(texte));
const sansAccent = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// ============================================================================
console.log("\n— Règles climatiques (valeurs par défaut, à vérifier)");
// ============================================================================
{
  const C = REGLES_DEFAUT.climat;
  ok(VILLE_DEFAUT.id === "porto-novo" && VILLES.length >= 8, `ville par défaut : ${VILLE_DEFAUT.nom} (${VILLES.length} villes dans la liste)`);
  ok(C.ventsDominants === 225 && directionTexte(C.ventsDominants) === "Sud-Ouest", "vents dominants du Sud-Ouest par défaut");
  ok(C.debordToiture === 0.8 && C.surelevationSol === 0.2, "débord de toiture 80 cm, sol fini à +20 cm");
  ok(regles({ regles: { "climat.ventsDominants": 180 } }).climat.ventsDominants === 180, "vents dominants réglables par projet");
  const e = ensoleillement(VILLE_DEFAUT, "2026-03-21");
  const est = e.facades.find((x) => x.facade === "est")!, ouest = e.facades.find((x) => x.facade === "ouest")!;
  ok(e.hauteurMidi > 80 && est.heuresBasses > 1.5 && ouest.heuresBasses > 1.5, `équinoxe à Porto-Novo : soleil à ${f(e.hauteurMidi, 0)}° à midi, soleil bas ${f(est.heuresBasses)} h à l'Est et ${f(ouest.heuresBasses)} h à l'Ouest`);
  const juin = ensoleillement(VILLE_DEFAUT, "2026-06-21"), dec = ensoleillement(VILLE_DEFAUT, "2026-12-21");
  ok(juin.facades.find((x) => x.facade === "nord")!.heures > 6 && dec.facades.find((x) => x.facade === "sud")!.heures > 6, "juin : soleil au Nord ; décembre : soleil au Sud");
}

// ============================================================================
console.log("\n— Lecture du texte (le texte explicite reste prioritaire)");
// ============================================================================
{
  const a = elementsDemandes("maison avec véranda et cuisine dehors, boutique sur la rue");
  ok(a.annexes.includes("varangue") && a.annexes.includes("cuisine-exterieure") && a.pieces.some((p) => p.type === "boutique"), `« avec véranda et cuisine dehors, boutique sur la rue » : ${[...a.annexes, ...a.pieces.map((p) => p.type)].join(", ")}`);
  const b = elementsDemandes("maison sans véranda, avec citerne, forage et panneaux solaires");
  ok(!b.annexes.includes("varangue") && ["citerne", "forage", "panneaux-solaires"].every((t) => b.annexes.includes(t as never)), "« sans véranda » respecté ; citerne, forage, panneaux solaires reconnus");
  const c = programmeDepuisTexte("maison 3 chambres avec salon de réception, magasin, guérite et logement du gardien");
  ok(c.pieces.some((p) => p.type === "salon-reception") && c.pieces.some((p) => p.type === "magasin") && (c.annexes ?? []).includes("guerite") && (c.annexes ?? []).includes("logement-gardien"), "salon de réception, magasin, guérite, logement de gardien");
  ok(!programmeDepuisTexte("maison 3 chambres").pieces.some((p) => p.type === "bureau"), "aucun bureau ajouté sans le demander");
}

// ============================================================================
// Contrôles communs aux cas de la demande
// ============================================================================
function controler(nom: string, r: ResultatPlan, attendus: { pieces?: RegExp[]; annexes?: string[] }) {
  const p = r.projet;
  const noms = p.pieces.map((x) => x.nom);
  for (const re of attendus.pieces ?? []) ok(noms.some((n) => re.test(sansAccent(n))), `${nom} : pièce « ${re.source} » présente`);
  for (const t of attendus.annexes ?? []) ok((p.annexes ?? []).some((a) => a.type === t), `${nom} : ${t} présente`);
  const poly = p.pieces.filter((x) => /polyvalent/i.test(x.nom) && surfacePolygone(x.contour) > 6);
  ok(poly.length === 0, `${nom} : aucune pièce polyvalente non demandée${poly.length ? ` (${poly.map((x) => x.nom).join(", ")})` : ""}`);
  const c = r.rapport.surfaces?.cible;
  ok(!c || c.dansTolerance, `${nom} : surface habitable ${f(r.rapport.surfaces?.habitable ?? 0)} m²${c ? ` pour ${c.attendu} m² (écart ${f(c.ecart)} %)` : ""}`);
  const err = r.rapport.problemes.filter((x) => x.gravite === "erreur");
  ok(err.length === 0, `${nom} : aucune erreur au rapport${err.length ? ` (${err.map((x) => x.message).join(" | ")})` : ""}`);
  const K = confortClimatique(p);
  const ch = K.ventilation.filter((v) => /chambre|sejour|salon/.test(sansAccent(v.piece.nom)));
  const sans = ch.filter((v) => !v.traversante);
  ok(sans.length === 0, `${nom} : ventilation traversante dans les chambres et le séjour (${ch.map((v) => `${v.piece.nom} ${v.traversante ? "oui" : "non"}`).join(", ")})`);
  // sur une parcelle étroite, l'orientation peut être imposée : l'avertissement doit alors l'expliquer
  const impose = r.avertissements.some((x) => /Est et à l'Ouest/.test(x));
  ok((K.soleil.partEstOuest <= regles(p).climat.partOuverturesEstOuestMax + 1e-6 || impose) && K.soleil.baiesTropLarges.length === 0 && K.soleil.nonProtegees.length === 0, `${nom} : peu d'ouvertures à l'Est et à l'Ouest (${f(K.soleil.partEstOuest, 0)} % des vitrages, toutes protégées${impose ? " ; orientation imposée par la parcelle, signalée" : ""})`);
  ok(K.pluie.debord >= 0.8 - 1e-6 && K.pluie.surelevation >= 0.2 - 1e-6 && K.pluie.descentesSuffisantes, `${nom} : débord ${f(K.pluie.debord * 100, 0)} cm, sol à +${f(K.pluie.surelevation * 100, 0)} cm, ${K.pluie.descentes} descente(s) Ø ${K.pluie.diametreConseille} mm`);
  if (K.pluie.tole) ok(K.pluie.fauxPlafond && K.pluie.isolation && K.pluie.ventilationCombles, `${nom} : sous la tôle, faux plafond, isolation et ventilation des combles`);
  ok(K.score >= 70 && r.rapport.climat?.score === K.score, `${nom} : confort climatique ${K.score}/100 (${K.appreciation}), affiché au rapport`);
  return K;
}

// ============================================================================
console.log("\n— Cas 1 : « Maison plain-pied 4 chambres avec véranda, cuisine extérieure et magasin, sur parcelle 20 × 25 m »");
// ============================================================================
const T1 = "Maison plain-pied 4 chambres avec véranda, cuisine extérieure et magasin, sur parcelle 20 × 25 m";
{
  const pr = prog(T1);
  const r = genererPlan(pr, 0);
  controler("sans parcelle", r, { pieces: [/chambre 4/, /magasin/, /sejour/], annexes: ["varangue", "cuisine-exterieure"] });
  const terrain = TerrainSchema.parse({ bornes: bornesRectangle(20, 25), limites: [{ type: "voie", largeurVoie: 10 }, { type: "mitoyen" }, { type: "mitoyen" }, { type: "mitoyen" }] });
  const rp = concevoirSurParcelle(pr, { terrain });
  controler("parcelle 20 × 25 m", rp, { pieces: [/chambre 4/, /magasin/], annexes: ["varangue", "cuisine-exterieure"] });
  const pp = parcellePlan(rp.projet);
  const dans = (rp.projet.annexes ?? []).every((a) => contourAnnexe(a).every((q) => pp.contour.length > 2 && dansPoly(q, pp.contour)));
  ok(dans, "annexes entièrement dans la parcelle");
  const sej = rp.projet.pieces.find((x) => /sejour/.test(sansAccent(x.nom)))!;
  const v = rp.projet.annexes!.find((a) => a.type === "varangue")!;
  const cs = centre(sej.contour);
  ok(Math.hypot(v.x - cs.x, v.y - cs.y) < 8, `varangue devant le séjour (à ${f(Math.hypot(v.x - cs.x, v.y - cs.y))} m de son centre)`);
  const voie = pp.limites.find((l) => l.type === "voie")!;
  const cx = rp.projet.annexes!.find((a) => a.type === "cuisine-exterieure")!;
  const dVoie = (q: { x: number; y: number }) => Math.abs((q.x - voie.a.x) * voie.normale.x + (q.y - voie.a.y) * voie.normale.y);
  const cMaison = centre(rp.projet.pieces.flatMap((x) => x.contour));
  ok(dVoie(cx) >= dVoie(cMaison) - 3, `cuisine extérieure côté service, pas sur la rue (${f(dVoie(cx))} m de la voie, maison à ${f(dVoie(cMaison))} m)`);
  const d = genererDossier(rp.projet);
  const codes = d.contexte.metre.lignes.map((l) => l.code);
  ok(["EX-VARANGUE", "EX-CUIS-EXT", "GO-TROTTOIR"].every((c) => codes.includes(c)), `métré : varangue, cuisine extérieure, trottoir (${codes.filter((c) => /^EX-(VAR|CUIS)|GO-TROT|TO-ISOL|TO-VENT|ME-BRISE|ME-AUV|GO-CLAUS/.test(c)).join(", ")})`);
}

// ============================================================================
console.log("\n— Cas 2 : « R+1 avec boutique au rez-de-chaussée sur la rue et logement à l'étage »");
// ============================================================================
{
  const pr = prog("R+1 avec boutique au rez-de-chaussée sur la rue et logement à l'étage");
  const r = genererPlan(pr, 0);
  controler("sans parcelle", r, { pieces: [/boutique/, /sejour/, /cuisine/, /chambre/] });
  const rdc = r.projet.niveaux.find((n) => n.altitude >= -0.01 && n.altitude < 0.5)!;
  const bout = r.projet.pieces.find((x) => /boutique/i.test(x.nom))!;
  ok(bout.niveauId === rdc.id, "boutique au rez-de-chaussée");
  ok(r.projet.pieces.filter((x) => /sejour|chambre|cuisine/.test(sansAccent(x.nom))).every((x) => x.niveauId !== rdc.id), "logement (séjour, cuisine, chambres) à l'étage");
  const portes = ouverturesExterieures(r.projet).filter((e) => e.piece?.id === bout.id && e.famille === "portes");
  ok(portes.length >= 1, `boutique avec sa propre porte sur l'extérieur (${portes.map((e) => e.facade).join(", ")})`);
  const terrain = TerrainSchema.parse({ bornes: bornesRectangle(18, 25), limites: [{ type: "voie", largeurVoie: 12, nomVoie: "Rue principale" }, { type: "mitoyen" }, { type: "mitoyen" }, { type: "mitoyen" }] });
  const rp = concevoirSurParcelle(pr, { terrain });
  controler("parcelle 18 × 25 m", rp, { pieces: [/boutique/] });
  const pp = parcellePlan(rp.projet);
  const voie = pp.limites.find((l) => l.type === "voie")!;
  const pb = ouverturesExterieures(rp.projet).filter((e) => e.piece && /boutique/i.test(e.piece.nom) && e.famille === "portes");
  ok(pb.some((e) => { const u = { x: Math.sin(((e.azimut + pp.nordPlan) * Math.PI) / 180), y: Math.cos(((e.azimut + pp.nordPlan) * Math.PI) / 180) }; return u.x * voie.normale.x + u.y * voie.normale.y > 0.7; }), "sur la parcelle, la porte de la boutique donne sur la rue");
}

// ============================================================================
console.log("\n— Cas 3 : « maison 3 chambres avec salon de réception et guérite »");
// ============================================================================
{
  const pr = prog("maison 3 chambres avec salon de réception et guérite");
  const r = genererPlan(pr, 0);
  controler("sans parcelle", r, { pieces: [/salon de reception/, /sejour/, /chambre 3/], annexes: ["guerite"] });
  const terrain = TerrainSchema.parse({ bornes: bornesRectangle(20, 25), limites: [{ type: "voie", largeurVoie: 10 }, { type: "mitoyen" }, { type: "mitoyen" }, { type: "mitoyen" }] });
  const rp = concevoirSurParcelle(pr, { terrain });
  controler("parcelle 20 × 25 m", rp, { annexes: ["guerite"] });
  const pp = parcellePlan(rp.projet);
  const g = rp.projet.annexes!.find((a) => a.type === "guerite")!;
  const portail = rp.projet.terrain!.amenagements.find((a) => a.type === "portail");
  const voie = pp.limites.find((l) => l.type === "voie")!;
  const dVoie = Math.abs((g.x - voie.a.x) * voie.normale.x + (g.y - voie.a.y) * voie.normale.y);
  ok(dVoie < 4, `guérite en limite de voie (${f(dVoie)} m)${portail ? ", près du portail" : ""}`);
}

// ============================================================================
console.log("\n— R+1 de 120 m² avec 3 chambres : plus de pièce polyvalente non demandée");
// ============================================================================
{
  const textes = ["maison R+1 de 120 m², 3 chambres", "maison R+1 de 120 m², 3 chambres, salon ouvert sur la cuisine, 2 salles d'eau, toiture 4 versants en tôle"];
  for (const t of textes)
    for (const v of [0, 1, 2]) {
      const r = genererPlan(prog(t), v);
      const poly = r.projet.pieces.filter((x) => /polyvalent|bureau/i.test(x.nom));
      const c = r.rapport.surfaces!.cible!;
      ok(poly.length === 0 && c.dansTolerance && r.rapport.nbErreurs === 0, `« ${t} », variante ${v + 1} : ${f(r.rapport.surfaces!.habitable)} m² (${c.ecart > 0 ? "+" : ""}${f(c.ecart)} %), aucune pièce polyvalente ni bureau, 0 erreur — ${r.projet.pieces.map((x) => x.nom).join(", ")}`);
    }
  const r = genererPlan(prog("maison 3 chambres de 90 m² avec un bureau"), 0);
  ok(r.projet.pieces.some((x) => /bureau/i.test(x.nom)), "un bureau demandé est bien dessiné");
}

// ============================================================================
console.log("\n— Bibliothèque : espaces extérieurs déposés sur le plan");
// ============================================================================
{
  const b = BIBLIOTHEQUES.find((x) => x.genre === "annexes")!;
  ok(b && b.elements.length >= 12, `onglet « Extérieurs » : ${b?.elements.map((e) => e.nom).join(", ")}`);
  const base = genererPlan(prog("maison 2 chambres de 60 m²"), 0).projet;
  const r = deposer(base, "annexe-citerne", { x: -6, y: -6 });
  ok(!("erreur" in r) && (r.projet as Projet).annexes!.some((a) => a.type === "citerne" && a.x === -6), "citerne posée par glisser-déposer");
}

// ----------------------------------------------------------------------------
function centre(pts: { x: number; y: number }[]) {
  return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
}
function dansPoly(p: { x: number; y: number }, poly: { x: number; y: number }[]) {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) dedans = !dedans;
  }
  return dedans;
}

console.log(echecs ? `\n${echecs} échec(s)` : "\nTous les tests V1.9 (climat) passent.");
process.exit(echecs ? 1 : 0);
