/**
 * Tests V1.8 : projet sur une vraie parcelle (saisie, zone constructible, implantation automatique,
 * variantes, assainissement, parcelle trop petite, import DXF, contrôles).
 *   npx tsx tests/parcelle.ts
 */
import { normaliserProgramme, programmeDepuisTexte, type ProgrammeNormalise } from "../lib/generateur/programme";
import { concevoirSurParcelle, ParcelleTropPetite, implanter, variantesPossibles, coteDuPlan, type ResultatParcelle } from "../lib/parcelle/implanter";
import { bornesDepuisCotes, bornesRectangle, cotesDepuisBornes, parcellePlan, rotationAuto, surfaceBornes, zoneConstructible, polygoneCroise } from "../lib/parcelle/geometrie";
import { bilanImplantation } from "../lib/parcelle/controles";
import { contoursDXF, dxfExemple } from "../lib/parcelle/dxf";
import { translaterProjet } from "../lib/parcelle/batiment";
import { verifierPlan } from "../lib/verification/verifier";
import { aireAnneau } from "../lib/geo/polygones";
import { TerrainSchema, type Projet, type Terrain } from "../lib/modele/schema";
import { altitudeTerrain, terrainComplet } from "../lib/pentes";
import { genererDossier } from "../lib/dossier";
import { MENTION_INDICATIVE } from "../lib/dossier/planche";
import { verifierPlanche } from "../lib/dossier/verification";

let echecs = 0;
function ok(condition: unknown, message: string) {
  if (condition) console.log("  ✓ " + message);
  else {
    echecs++;
    console.log("  ✗ " + message);
  }
}
const f = (v: number) => v.toFixed(2).replace(".", ",");
const prog = (texte: string): ProgrammeNormalise => normaliserProgramme(programmeDepuisTexte(texte));
const lim = (...types: ("voie" | "mitoyen" | "libre" | "voie2")[]) => types.map((t) => (t === "voie2" ? { type: "voie" as const, rang: "secondaire" as const, largeurVoie: 6 } : { type: t, largeurVoie: 10 }));

// ============================================================================
console.log("\n— Saisie de la parcelle : formes, surface");
// ============================================================================
ok(surfaceBornes(bornesRectangle(20, 25)) === 500, "rectangle 20 × 25 m : 500 m²");
{
  const r = bornesDepuisCotes([{ longueur: 20, angle: 90 }, { longueur: 25, angle: 90 }, { longueur: 20, angle: 90 }, { longueur: 25, angle: 90 }]);
  ok(r.ecartFermeture < 0.001 && surfaceBornes(r.bornes) === 500, `polygone saisi par côtés et angles : fermé (écart ${r.ecartFermeture} m), 500 m²`);
  const c = cotesDepuisBornes(r.bornes);
  ok(c.every((x) => Math.abs(x.angle - 90) < 0.01) && c[0].longueur === 20, "côtés et angles retrouvés depuis les bornes");
  const mauvais = bornesDepuisCotes([{ longueur: 20, angle: 90 }, { longueur: 25, angle: 90 }, { longueur: 18, angle: 90 }, { longueur: 25, angle: 90 }]);
  ok(mauvais.ecartFermeture > 1.9, `erreur de saisie détectée : écart de fermeture ${f(mauvais.ecartFermeture)} m`);
  ok(polygoneCroise([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }]) && !polygoneCroise(bornesRectangle(5, 5)), "polygone croisé détecté");
}
ok(Math.abs(rotationAuto(bornesRectangle(20, 25), [{ type: "mitoyen" }, { type: "voie" }, { type: "mitoyen" }, { type: "mitoyen" }].map((x) => TerrainSchema.shape.limites.unwrap().unwrap().element.parse(x))) + 90) < 0.01, "voie à l'est : la parcelle tourne de −90° pour mettre la voie en bas du plan");
ok(coteDuPlan(0, 0) === "nord" && coteDuPlan(180, 0) === "sud" && coteDuPlan(0, 90) === "est", "directions réelles → côtés du plan selon le nord");

// ============================================================================
console.log("\n— Import d'un levé DXF");
// ============================================================================
{
  const pts = [{ x: 412350, y: 712200 }, { x: 412372, y: 712201.5 }, { x: 412369, y: 712228 }, { x: 412348.5, y: 712224 }];
  const c = contoursDXF(dxfExemple(pts, "LIMITES_PARCELLE"));
  ok(c.length === 2 && c[0].reconnu && c[0].calque === "LIMITES_PARCELLE" && c[0].points.length === 4, `contour reconnu sur le calque « ${c[0]?.calque} » (${c.length} contours lus)`);
  ok(Math.abs(c[0].surface - surfaceBornes(pts)) < 0.01, `surface du contour importé : ${f(c[0].surface)} m²`);
  const lignes = ["0", "SECTION", "2", "ENTITIES", ...[[0, 0, 10, 0], [10, 0, 10, 8], [10, 8, 0, 8], [0, 8, 0, 0]].flatMap(([a, b, c2, d]) => ["0", "LINE", "8", "CADASTRE", "10", String(a), "20", String(b), "11", String(c2), "21", String(d)]), "0", "ENDSEC", "0", "EOF"].join("\n");
  const c2 = contoursDXF(lignes);
  ok(c2.length === 1 && c2[0].surface === 80 && c2[0].reconnu, "contour formé de lignes mises bout à bout (calque CADASTRE)");
}

// ============================================================================
console.log("\n— Zone constructible");
// ============================================================================
{
  const t: Terrain = TerrainSchema.parse({ bornes: bornesRectangle(20, 25), limites: lim("voie", "mitoyen", "mitoyen", "mitoyen") });
  const z = zoneConstructible(parcellePlan({ terrain: t }))!;
  ok(Math.abs(aireAnneau(z.contour) - 14 * 17) < 0.5, `20 × 25 m, reculs 5 m (voie) et 3 m : zone de ${f(aireAnneau(z.contour))} m² (14 × 17 m)`);
  const enLimite = TerrainSchema.parse({ ...t, limites: [{ type: "voie" }, { type: "mitoyen", enLimite: true }, { type: "mitoyen" }, { type: "mitoyen" }] });
  const z2 = zoneConstructible(parcellePlan({ terrain: enLimite }))!;
  ok(Math.abs(aireAnneau(z2.contour) - 17 * 17) < 0.5, "construction en limite autorisée d'un côté : zone de 17 × 17 m");
  const z3 = zoneConstructible(parcellePlan({ terrain: enLimite, regles: { "implantation.constructionEnLimite": 0 } }))!;
  ok(Math.abs(aireAnneau(z3.contour) - 14 * 17) < 0.5, "règle « construction en limite » à 0 : le recul revient");
  const z4 = zoneConstructible(parcellePlan({ terrain: t, regles: { "implantation.reculVoie": 3, "implantation.reculLimites": 2 } }))!;
  ok(Math.abs(aireAnneau(z4.contour) - 16 * 20) < 0.5, "règles de la commune saisies (recul voie 3 m, limites 2 m) : zone de 16 × 20 m");
}

// ============================================================================
// Les 6 parcelles types
// ============================================================================
type Cas = { nom: string; terrain: Partial<Terrain>; programme: string; attendu?: "trop-petite" };
const CAS: Cas[] = [
  { nom: "20 × 25 m (500 m²), voie au sud, un puits au fond", terrain: { bornes: bornesRectangle(20, 25), limites: lim("voie", "mitoyen", "mitoyen", "mitoyen"), existants: [{ id: "puits-1", type: "puits", x: 17, y: 23, rayon: 0.8, garder: true } as never] }, programme: "maison de plain-pied de 90 m², 3 chambres" },
  { nom: "15 × 20 m (300 m²)", terrain: { bornes: bornesRectangle(15, 20), limites: lim("voie", "mitoyen", "mitoyen", "mitoyen") }, programme: "maison de 70 m², 2 chambres" },
  { nom: "parcelle d'angle 22 × 24 m, deux voies (sud principale, est secondaire), un arbre à garder", terrain: { bornes: bornesRectangle(22, 24), limites: lim("voie", "voie2", "mitoyen", "mitoyen"), nord: 10, existants: [{ id: "arbre-1", type: "arbre", x: 4, y: 20, rayon: 2.5, garder: true } as never] }, programme: "maison de 100 m², 3 chambres" },
  {
    nom: "trapèze irrégulier saisi par les coordonnées des bornes (repère du géomètre)",
    terrain: { saisie: "bornes", bornes: [{ nom: "B1", x: 412350, y: 712200 }, { nom: "B2", x: 412372, y: 712201.5 }, { nom: "B3", x: 412369, y: 712228 }, { nom: "B4", x: 412348.5, y: 712224 }], limites: lim("voie", "mitoyen", "mitoyen", "mitoyen"), nord: 12 },
    programme: "maison de 95 m², 3 chambres",
  },
  {
    nom: "parcelle en pente de 6 % (20 × 30 m, altitudes aux bornes)",
    terrain: { bornes: bornesRectangle(20, 30).map((b, i) => ({ ...b, z: i < 2 ? 0 : 1.8 })), limites: lim("voie", "mitoyen", "mitoyen", "mitoyen") },
    programme: "maison de 100 m², 3 chambres",
  },
  { nom: "parcelle trop petite (18 × 20 m, 360 m²) pour 150 m² de plain-pied", terrain: { bornes: bornesRectangle(18, 20), limites: lim("voie", "mitoyen", "mitoyen", "mitoyen") }, programme: "maison de plain-pied de 150 m², 4 chambres", attendu: "trop-petite" },
];

function controler(nom: string, r: ResultatParcelle) {
  const b = bilanImplantation(r.projet)!;
  ok(!!b, `${nom} : bilan d'implantation calculé`);
  ok(b.dansZone, `${nom} : maison entièrement dans la zone constructible (reculs ${b.distances.map((d) => `${d.limite.nom} ${f(d.distance)}/${f(d.recul)}`).join(", ")})`);
  ok(b.entreeVersVoie === true, `${nom} : entrée côté voie`);
  const fosse = b.assainissement.find((a) => a.type === "fosse"), puisard = b.assainissement.find((a) => a.type === "puisard");
  ok(fosse?.ok && puisard?.ok, `${nom} : fosse (limites ${f(fosse?.distanceLimites ?? 0)} m, bâtiment ${f(fosse?.distanceBatiment ?? 0)} m, voie ${f(fosse?.distanceVoie ?? 0)} m) et puisard (bâtiment ${f(puisard?.distanceBatiment ?? 0)} m${puisard?.distancePuits != null ? `, puits ${f(puisard.distancePuits)} m` : ""}) aux bonnes distances`);
  const c = r.rapport.surfaces?.cible;
  ok(c?.dansTolerance, `${nom} : surface habitable ${f(r.rapport.surfaces?.habitable ?? 0)} m² pour ${c?.attendu} m² (écart ${f(c?.ecart ?? 99)} %, dans la tolérance)`);
  const err = r.rapport.problemes.filter((p) => p.gravite === "erreur");
  ok(err.length === 0, `${nom} : aucune erreur au rapport${err.length ? ` (${err.map((p) => p.message).join(" | ")})` : ""}`);
  ok(b.ces <= b.cesMax, `${nom} : emprise ${f(b.emprise)} m², CES ${f(b.ces)} % ≤ ${b.cesMax} %`);
  const am = r.projet.terrain!.amenagements;
  ok(["portail", "portillon", "allee", "fosse", "puisard"].every((t) => am.some((a) => a.type === t)), `${nom} : portail, portillon, allée, fosse et puisard placés (${am.map((a) => a.type).join(", ")})`);
}

for (const cas of CAS) {
  console.log(`\n— Parcelle : ${cas.nom}`);
  const t0 = Date.now();
  const base = { terrain: TerrainSchema.parse(cas.terrain) };
  const p = prog(cas.programme);
  if (cas.attendu === "trop-petite") {
    let erreur: ParcelleTropPetite | null = null;
    try {
      concevoirSurParcelle(p, base);
    } catch (e) {
      if (e instanceof ParcelleTropPetite) erreur = e;
      else throw e;
    }
    ok(erreur && /trop petite/.test(erreur.message), `message clair : « ${erreur?.message} »`);
    ok(erreur && erreur.solutions.length >= 2, `solutions proposées : ${erreur?.solutions.map((s) => s.libelle).join(" | ")}`);
    for (const s of erreur?.solutions ?? []) {
      const r = concevoirSurParcelle(s.programme ?? p, s.terrain ? { ...base, terrain: s.terrain } : base);
      const b = bilanImplantation(r.projet)!;
      ok(b.dansZone && r.rapport.nbErreurs === 0, `solution « ${s.libelle} » : maison implantée sans erreur (${r.rapport.surfaces?.habitable} m², ${b.niveaux} niveau(x))`);
    }
    continue;
  }
  const r = concevoirSurParcelle(p, base);
  controler("variante 1", r);
  // variantes d'implantation sans IA
  const vs = variantesPossibles(r.projet);
  ok(vs.length >= 2, `${vs.length} variantes d'implantation proposées sans IA : ${vs.map((v) => v.variante).join(", ")}`);
  for (const v of vs.slice(1, 3)) {
    const imp = implanter(r.projet, v.variante);
    const rap = verifierPlan(imp.projet, r.options);
    const b = bilanImplantation(imp.projet)!;
    ok(imp.ok && b.dansZone && rap.nbErreurs === 0, `variante « ${v.variante} » : dans la zone, sans erreur${rap.nbErreurs ? ` (${rap.problemes.filter((x) => x.gravite === "erreur").map((x) => x.message).join(" | ")})` : ""}`);
  }
  // « Autre variante » du plan (même programme)
  const r2 = concevoirSurParcelle(p, base, 1);
  controler("variante de plan 2", r2);
  console.log(`  (${Date.now() - t0} ms)`);
  if (cas.nom.startsWith("parcelle en pente")) {
    const t = terrainComplet(r.projet);
    const z0 = altitudeTerrain(r.projet, t, parcellePlan(r.projet).bornes[0].p), z3 = altitudeTerrain(r.projet, t, parcellePlan(r.projet).bornes[2].p);
    ok(Math.abs(z0 - 0) < 1e-6 && Math.abs(z3 - 1.8) < 1e-6, "relief : altitudes du terrain naturel exactes aux bornes");
    ok(Math.abs(bilanImplantation(r.projet)!.parcelle.bornes.length - 4) < 1e-9, "parcelle en pente : 4 bornes");
  }
  if (cas.nom.startsWith("trapèze")) {
    const pp = parcellePlan(r.projet);
    const b1 = pp.bornes[0];
    ok(Math.abs(pp.versGeo(b1.p).x - 412350) < 0.01 && Math.abs(pp.versGeo(b1.p).y - 712200) < 0.01, "coordonnées du géomètre retrouvées depuis le plan (piquetage)");
  }
}

// ============================================================================
console.log("\n— Modification à la main : avertissements immédiats");
// ============================================================================
{
  const base = { terrain: TerrainSchema.parse(CAS[0].terrain) };
  const r = concevoirSurParcelle(prog(CAS[0].programme), base);
  const vers = translaterProjet(r.projet, 0, -3); // vers la voie
  const b = bilanImplantation(vers)!;
  ok(!b.dansZone && b.problemes.some((p) => /Recul insuffisant par rapport à la voie/.test(p.message)), `maison avancée de 3 m vers la voie : « ${b.problemes.find((p) => /Recul/.test(p.message))?.message} »`);
  ok(verifierPlan(vers).problemes.some((p) => p.code === "implantation" && p.gravite === "erreur"), "le rapport de vérification inclut le contrôle d'implantation");
  const ces: Projet = { ...r.projet, regles: { "implantation.cesMax": 10 } };
  ok(bilanImplantation(ces)!.problemes.some((p) => /Emprise au sol/.test(p.message)), "emprise au sol au-delà du CES : erreur");
  const fosse = r.projet.terrain!.amenagements.find((a) => a.type === "fosse")!;
  const puits = { ...r.projet, terrain: { ...r.projet.terrain!, existants: [...r.projet.terrain!.existants, { id: "puits-2", type: "puits" as const, nom: "", x: fosse.x + 3, y: fosse.y, rayon: 0.8, largeur: 4, profondeur: 4, rotation: 0, garder: true, hauteur: 3 }] } };
  ok(bilanImplantation(puits)!.problemes.some((p) => p.code === "assainissement" && /puits/.test(p.message)), "un puits à 3 m de la fosse : erreur d'assainissement");
  const r1 = { ...r.projet, regles: { "implantation.niveauxMax": 1, "implantation.hauteurMax": 3 } };
  ok(bilanImplantation(r1)!.problemes.some((p) => /Hauteur du bâtiment/.test(p.message)), "hauteur maximale dépassée : erreur");
}

// ============================================================================
console.log("\n— Puits au milieu de la parcelle : la maison l'évite");
// ============================================================================
{
  const t = TerrainSchema.parse({ bornes: bornesRectangle(20, 25), limites: lim("voie", "mitoyen", "mitoyen", "mitoyen"), existants: [{ id: "puits-c", type: "puits", x: 10, y: 12.5 }] });
  const r = concevoirSurParcelle(prog("maison de plain-pied de 80 m², 2 chambres"), { terrain: t });
  const b = bilanImplantation(r.projet)!;
  ok(!b.problemes.some((p) => /puits/.test(p.message) && p.code === "implantation"), `maison implantée sans recouvrir le puits (${b.problemes.map((p) => p.message).join(" | ") || "aucune alerte"})`);
}

// ============================================================================
console.log("\n— Variante « en limite séparative » (côté est constructible en limite)");
// ============================================================================
{
  const t = TerrainSchema.parse({ bornes: bornesRectangle(20, 30), limites: [{ type: "voie", largeurVoie: 8 }, { type: "mitoyen", enLimite: true }, { type: "mitoyen" }, { type: "mitoyen" }] });
  const r = concevoirSurParcelle(prog("maison de plain-pied de 90 m², 3 chambres"), { terrain: t });
  const im = implanter(r.projet, "limite");
  const b = bilanImplantation(im.projet)!;
  const est = b.distances.find((d) => d.limite.nom === "B2–B3")!;
  ok(im.ok && im.variante === "limite" && est.distance < 0.05 && !b.problemes.some((p) => p.gravite === "erreur"), `maison accolée à la limite est (${est.distance.toFixed(3)} m), sans erreur`);
}

// ============================================================================
console.log("\n— Dossier construit à partir de la vraie parcelle");
// ============================================================================
{
  const base = { terrain: TerrainSchema.parse(CAS[3].terrain) }; // trapèze saisi par les bornes
  const r = concevoirSurParcelle(prog(CAS[3].programme), { ...base, regles: { "implantation.reculLimites": 2.5 } });
  const d = genererDossier({ ...r.projet, statut: "valide" }, { date: "30/12/2026" });
  const pl = d.planches;
  const txt = (id: string) => (pl.find((x) => x.id === id)?.prims ?? []).filter((x) => x.t === "txt").map((x) => (x as { s: string }).s);
  const masse = pl.find((x) => x.id === "masse")!;
  const lignesMasse = masse.tableaux.find((x) => /Surfaces/.test(x.nom))?.lignes.map((l) => l[0]) ?? [];
  ok(["Surface de la parcelle", "Emprise au sol du bâtiment", "Coefficient d'emprise au sol", "Surface des espaces libres"].every((k) => lignesMasse.includes(k)), "plan de masse : tableau surface de la parcelle, emprise, CES, espaces libres");
  ok(txt("masse").some((s) => /^B1$/.test(s)) && txt("masse").some((s) => /^B4$/.test(s)), "plan de masse : bornes numérotées B1… B4");
  ok(txt("masse").some((s) => /Portail/.test(s)) && txt("masse").some((s) => /Portillon/.test(s)), "plan de masse : portail et portillon côté voie");
  const impl = pl.find((x) => x.id === "implantation")!;
  const coord = impl.tableaux.find((x) => /Coordonnées/.test(x.nom))!.lignes;
  const A = coord.find((l) => l[0].startsWith("A "))!;
  ok(A && Number(A[1].replace(/\s/g, "").replace(",", ".")) > 412000 && Number(A[2].replace(/\s/g, "").replace(",", ".")) > 712000 && /B\d : \d/.test(A[3]), `plan d'implantation : angle A dans le repère du géomètre (${A?.[1]} ; ${A?.[2]}), rattaché aux bornes (${A?.[3]})`);
  ok(txt("implantation").includes(MENTION_INDICATIVE), "plan d'implantation : « DOCUMENT INDICATIF » tant que la parcelle n'est pas vérifiée");
  const d2 = genererDossier({ ...r.projet, statut: "valide", terrain: { ...r.projet.terrain!, implantationVerifiee: true } }, { date: "30/12/2026" });
  ok(!(d2.planches.find((x) => x.id === "implantation")!.prims.some((x) => x.t === "txt" && (x as { s: string }).s === MENTION_INDICATIVE)), "parcelle vérifiée par un géomètre : la mention disparaît du plan d'implantation");
  ok(txt("situation").some((s) => /TERRAIN DU PROJET/.test(s)), "plan de situation construit à partir de la parcelle");
  const normes = pl.filter((x) => x.id.startsWith("normes")).flatMap((x) => x.tableaux.flatMap((t) => t.lignes.map((l) => l.join(" | "))));
  ok(normes.some((l) => /Recul par rapport aux limites séparatives \| 2,50 m \| Saisie par l'utilisateur/.test(l)), "planche Normes : règle saisie par l'utilisateur, avec sa provenance");
  ok(normes.some((l) => /Recul par rapport à la voie principale \| 5,00 m \| Valeur par défaut/.test(l)), "planche Normes : valeur par défaut, avec la mention « à vérifier auprès de la mairie »");
  const lots = d.contexte.devis.sousTotaux.map((x) => x.lot);
  ok(lots.includes("exterieurs") && d.contexte.devis.lignes.some((l) => l.code === "EX-CLOT-PARP") && d.contexte.devis.lignes.some((l) => l.code === "EX-PORTAIL"), "devis : lot « Aménagements extérieurs » (clôture, portail, allée…)");
  ok(d.contexte.ass.fosse && Math.hypot(d.contexte.ass.fosse.centre.x - bilanImplantation(r.projet)!.assainissement[0].p.x, d.contexte.ass.fosse.centre.y - bilanImplantation(r.projet)!.assainissement[0].p.y) < 0.01, "réseaux : la fosse du dossier est celle placée sur la parcelle");
  const chev = pl.filter((x) => ["masse", "implantation", "situation"].includes(x.id)).flatMap((x) => verifierPlanche(x));
  ok(chev.length === 0, `planches situation, masse et implantation sans chevauchement ni débordement${chev.length ? ` (${chev.slice(0, 3).join(" | ")})` : ""}`);
}

console.log(echecs ? `\n${echecs} test(s) en échec` : "\nTous les tests de parcelle passent");
process.exit(echecs ? 1 : 0);
