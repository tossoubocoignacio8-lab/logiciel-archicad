/**
 * tests/import.ts — V1.11 : PARTIR D'UN PLAN EXISTANT
 * ===================================================
 * La « vérité » est une maison de 3 chambres dessinée par Ossature. On en tire :
 *   - un DXF aux calques bien nommés (mm, unité dans l'en-tête, fenêtres en blocs) ;
 *   - un DXF aux calques mal nommés (« 0 », « Calque2 »…, en cm, sans unité ni blocs) ;
 *   - un plan scanné (murs pleins), une photo prise de travers (perspective, ombre, bruit), un croquis à la main
 *     (traits doubles tremblés, cote écrite à la main) — images dessinées par le navigateur (Playwright) ;
 *   - une réponse simulée de l'IA (lecture d'image) en coordonnées normalisées.
 * Pour chacun : échelle juste à 2 % près sur la cote de façade, murs et ouvertures retrouvés, projet utilisable
 * sans erreur bloquante (vérification complète, cotations, 3D, dossier), temps d'analyse mesuré.
 */

import { writeFileSync, mkdirSync } from "node:fs";
import { normaliserProgramme, programmeDepuisTexte } from "../lib/generateur/programme";
import { genererPlan } from "../lib/generateur/generer";
import { ProjetSchema, verifierProjet, type Projet } from "../lib/modele/schema";
import { lireDXF } from "../lib/import/dxf";
import { controleCote, cotesDuFichier, decalageVersOrigine, decalerProposition, detecterUnite, devinerRoles, propositionDXF, svgFond, valeurTexteCote } from "../lib/import/analyse-dxf";
import { analyserImage, appliquerH, echelleDeuxPoints, homographie, redresser } from "../lib/import/image";
import { creerProjetImport, nomDePiece, typeMurPour, type ResultatImport } from "../lib/import/projet";
import { propositionDepuisLecture } from "../lib/import/lecture-ia";
import { echelonnerProposition, type Proposition } from "../lib/import/murs";
import { detecterPieces } from "../lib/import/pieces";
import { lireReponseLecture } from "../lib/ia/lecture-plan";
import { genererDossier } from "../lib/dossier";
import { coterPlan } from "../lib/cotation";
import { dxfDepuisProjet, photographier, rasteriser, svgEssai } from "./outils-import";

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

const verite = genererPlan(normaliserProgramme(programmeDepuisTexte("maison 3 chambres meublée")), 0).projet;
const longueur = (m: { debut: { x: number; y: number }; fin: { x: number; y: number } }) => Math.hypot(m.fin.x - m.debut.x, m.fin.y - m.debut.y);
const facade = [...verite.murs].sort((a, b) => longueur(b) - longueur(a))[0];
const LF = longueur(facade);
const SORTIE = process.env.IMPORT_SORTIE; // dossier où écrire les fichiers d'essai (captures)
if (SORTIE) mkdirSync(SORTIE, { recursive: true });

/** Bilan d'un import : échelle, murs, ouvertures, pièces, projet utilisable */
function bilan(nom: string, r: ResultatImport, o: { tolMurs: number; minFenetres?: number; ms: number }) {
  const p = r.projet;
  const proche = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) <= o.tolMurs;
  const trouves = verite.murs.filter((w) => p.murs.some((m) => (proche(m.debut, w.debut) && proche(m.fin, w.fin)) || (proche(m.debut, w.fin) && proche(m.fin, w.debut))));
  const Lmax = Math.max(...p.murs.map(longueur));
  const ecart = (Lmax / LF - 1) * 100;
  ok(Math.abs(ecart) <= 2, `${nom} : échelle juste sur la cote de façade (${LF.toFixed(2)} m → ${Lmax.toFixed(3)} m, écart ${ecart.toFixed(2)} %)`);
  ok(trouves.length === verite.murs.length && p.murs.length <= verite.murs.length + 1, `${nom} : murs retrouvés ${trouves.length}/${verite.murs.length} (à ${o.tolMurs * 100} cm près), ${p.murs.length} au total`);
  ok(p.portes.length === verite.portes.length, `${nom} : portes ${p.portes.length}/${verite.portes.length}`);
  ok(p.fenetres.length >= (o.minFenetres ?? verite.fenetres.length) && p.fenetres.length <= verite.fenetres.length + 1, `${nom} : fenêtres ${p.fenetres.length}/${verite.fenetres.length}`);
  ok(p.pieces.length === verite.pieces.length, `${nom} : pièces fermées retrouvées ${p.pieces.length}/${verite.pieces.length}`);
  ok(r.rapport.nbErreurs === 0, `${nom} : projet sans erreur bloquante (${r.rapport.nbErreurs} erreur(s)${r.rapport.nbErreurs ? " : " + r.rapport.problemes.filter((x) => x.gravite === "erreur").map((x) => x.message).join(" / ") : ""})`);
  ok(verifierProjet(JSON.parse(JSON.stringify(p))).ok, `${nom} : projet conforme au schéma (sauvegarde relue)`);
  ok(o.ms < 4000, `${nom} : analyse en ${o.ms} ms`);
  return p;
}

/** Le projet importé se comporte comme un projet normal : cotations, 3D, dossier avec la fiche de suivi */
function projetNormal(nom: string, p: Projet) {
  const c = coterPlan(p, { mmEnM: 0.1, echelle: 100, complet: p });
  ok(c.infos.length > 10 && c.prims.length > 0, `${nom} : cotations calculées (${c.infos.length} cotes) — la 3D est vérifiée dans le parcours e2e`);
  const d = genererDossier(p, { date: "31/12/2026" });
  const fiche = d.planches.find((x) => x.id === "suivi");
  const txt = fiche ? fiche.prims.filter((x) => x.t === "txt").map((x) => (x as { s?: string }).s ?? "").join(" ") : "";
  ok(/Projet créé à partir du plan « .+ » .* importé le/.test(txt), `${nom} : fiche de suivi « Projet créé à partir du plan … importé le … »`);
  ok((p.journal ?? []).some((e) => /^Projet créé à partir du plan/.test(e.action)), `${nom} : import inscrit au journal du projet`);
  ok(d.planches.length >= 10, `${nom} : dossier complet produit (${d.planches.length} planches)`);
}

async function main() {
  console.log("\n— Briques");
  ok(nomDePiece("SÉJOUR\\P28,40 m²") === null || nomDePiece("SÉJOUR 28,40 m²") === "Séjour", `nom de pièce nettoyé : « SÉJOUR 28,40 m² » → « ${nomDePiece("SÉJOUR 28,40 m²")} »`);
  ok(nomDePiece("WC") === "WC" && nomDePiece("NORD") === null && nomDePiece("12,50") === null, "sigles gardés (WC), textes parasites écartés (NORD, nombres)");
  ok(typeMurPour(0.23, true) === "mur-parpaing-20-enduit" && typeMurPour(0.13, false) === "cloison-parpaing-10", `type de mur par l'épaisseur : 23 cm → ${typeMurPour(0.23, true)}, 13 cm → ${typeMurPour(0.13, false)}`);
  ok(controleCote(10.85, 10.85).ok && !controleCote(1.085, 10.85).ok && Math.abs(controleCote(1.085, 10.85).facteur - 10) < 1e-9, "contrôle d'une cote connue : écart et facteur de correction");
  ok(valeurTexteCote("10,85 m") === 10.85 && valeurTexteCote("420") === 420, "valeur d'un texte de cote");
  const carre = detecterPieces([
    { id: "a", a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, epaisseur: 0.2 },
    { id: "b", a: { x: 4, y: 0 }, b: { x: 4, y: 3 }, epaisseur: 0.2 },
    { id: "c", a: { x: 4, y: 3 }, b: { x: 0, y: 3 }, epaisseur: 0.2 },
    { id: "d", a: { x: 0, y: 3 }, b: { x: 0, y: 0 }, epaisseur: 0.2 },
  ]);
  ok(carre.length === 1 && Math.abs(carre[0].surface - 12) < 0.3 && carre[0].contour.length === 4, `pièce retrouvée à partir des axes (4 × 3 m → ${carre[0]?.surface.toFixed(2)} m², ${carre[0]?.contour.length} sommets)`);
  const H = homographie([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], [{ x: 10, y: 20 }, { x: 110, y: 30 }, { x: 100, y: 140 }, { x: 5, y: 120 }]);
  const q = appliquerH(H, { x: 1, y: 1 });
  ok(Math.abs(q.x - 100) < 1e-6 && Math.abs(q.y - 140) < 1e-6, "homographie : les 4 coins tombent juste");
  ok(Math.abs(echelleDeuxPoints({ x: 0, y: 0 }, { x: 300, y: 400 }, 5) - 100) < 1e-9, "calage 2 points : 500 px pour 5 m → 100 px/m");

  console.log("\n— Fichier de schéma : calque de fond et origine");
  const fondOk = ProjetSchema.safeParse({ ...verite, fond: { source: "image", fichier: "plan.jpg", date: "2026-12-31T10:00", image: "data:image/jpeg;base64,AAAA", x: 0, y: 0, largeur: 12, hauteur: 9, opacite: 0.4, visible: true }, origine: { fichier: "plan.jpg", source: "image", date: "2026-12-31T10:00" } });
  ok(fondOk.success && fondOk.data.fond?.opacite === 0.4 && fondOk.data.origine?.fichier === "plan.jpg", "calque de fond et origine gardés dans le projet");
  const fondFaux = ProjetSchema.safeParse({ ...verite, fond: { image: 42 } });
  ok(fondFaux.success && fondFaux.data.fond === undefined, "calque de fond illisible : ignoré sans casser le projet");

  // ------------------------------------------------------------------ DXF
  for (const style of ["nomme", "mal-nomme"] as const) {
    const nom = style === "nomme" ? "DXF calques nommés" : "DXF calques mal nommés";
    console.log(`\n— ${nom}`);
    const texte = dxfDepuisProjet(verite, style);
    if (SORTIE) writeFileSync(`${SORTIE}/maison-3-chambres-${style}.dxf`, texte);
    const t0 = Date.now();
    const d = lireDXF(texte);
    const u = detecterUnite(d);
    ok(u.unite.cle === (style === "nomme" ? "mm" : "cm"), `unité ${style === "nomme" ? "lue dans l'en-tête" : "déduite de la taille du dessin"} : ${u.unite.nom} (${u.raison})`);
    const roles = devinerRoles(d, u.unite.m);
    const role = (re: RegExp) => roles.find((r) => re.test(r.calque))?.role;
    if (style === "nomme") {
      ok(role(/MURS/) === "murs" && role(/PORTES/) === "portes" && role(/FENETRES/) === "fenetres" && role(/COTATION/) === "cotes" && role(/MOBILIER/) === "mobilier" && role(/NOMS/) === "textes" && role(/HACHURES/) === "ignorer", "calques reconnus par leur nom (murs, portes, fenêtres, cotes, mobilier, noms, hachures ignorées)");
    } else {
      ok(role(/^0$/) === "murs" && role(/^Calque2$/) === "portes" && role(/^Calque3$/) === "fenetres" && role(/^Calque5$/) === "textes" && role(/^Calque6$/) === "cotes" && role(/^Calque4$/) === "mobilier", `calques mal nommés reconnus par leur contenu (${roles.map((r) => `${r.calque} → ${r.role}`).join(", ")})`);
    }
    const cotes = cotesDuFichier(d, u.unite.m);
    const cc = controleCote(cotes[0]?.valeur ?? 0, LF);
    ok(cotes.length > 0 && cc.ok, `vérification avec la cote connue de ${LF.toFixed(2)} m : écart ${cc.ecart.toFixed(2)} %`);
    const p0 = propositionDXF(d, { m: u.unite.m, roles: Object.fromEntries(roles.map((r) => [r.calque, r.role])) });
    const dd = decalageVersOrigine(p0);
    const prop = decalerProposition(p0, dd);
    const fond = svgFond(d, u.unite.m, Object.fromEntries(roles.map((r) => [r.calque, r.role])), { decalage: dd });
    const ms = Date.now() - t0;
    ok(prop.etiquettes.length === verite.pieces.length, `noms de pièces lus : ${prop.etiquettes.map((e) => e.nom).join(", ")}`);
    ok(!!fond && fond.svg.includes("<path") && fond.largeur > LF, `dessin d'origine gardé en calque de fond (SVG ${(fond!.svg.length / 1024).toFixed(0)} Ko)`);
    const r = creerProjetImport(prop, { fichier: `maison-3-chambres-${style}.dxf`, source: "dxf", fond: fond ? { image: "data:image/svg+xml;base64," + Buffer.from(fond.svg).toString("base64"), x: fond.x, y: fond.y, largeur: fond.largeur, hauteur: fond.hauteur, opacite: 0.45, visible: true } : undefined });
    const p = bilan(nom, r, { tolMurs: 0.03, ms });
    ok(p.pieces.every((x) => !/^Pièce \d/.test(x.nom)), `pièces nommées d'après le plan (${p.pieces.map((x) => x.nom).join(", ")})`);
    ok(p.murs.filter((m) => m.typeId?.startsWith("mur-")).length === 4, "4 murs de façade avec un type de mur extérieur, cloisons à part");
    ok(p.fond?.source === "dxf" && p.origine?.fichier.endsWith(".dxf"), "projet : calque de fond DXF et référence du fichier d'origine");
    if (style === "nomme") {
      ok(p.mobilier.length >= 3, `meubles reconnus par le nom de leur bloc : ${p.mobilier.map((x) => x.catalogueId).join(", ")}`);
      projetNormal(nom, p);
    }
    if (SORTIE) writeFileSync(`${SORTIE}/projet-${style}.json`, JSON.stringify(p));
  }
  // une erreur d'unité (cm lus comme mm) se corrige avec la cote connue
  {
    const d = lireDXF(dxfDepuisProjet(verite, "mal-nomme"));
    const faux = 0.001;
    const c = controleCote(cotesDuFichier(d, faux)[0].valeur, LF);
    ok(!c.ok && Math.abs(c.facteur - 10) < 0.01, `mauvaise unité (mm au lieu de cm) détectée par la cote connue : facteur ×${c.facteur.toFixed(3)}`);
    const p = echelonnerProposition(propositionDXF(d, { m: faux, roles: Object.fromEntries(devinerRoles(d, 0.01).map((r) => [r.calque, r.role])) }), 1);
    ok(Array.isArray(p.murs), "proposition calculée même avec une unité fausse (corrigée ensuite)");
  }

  // ------------------------------------------------------------------ images
  const K = 80; // pixels par mètre des images d'essai
  const ext = facade.epaisseur / 2;
  const xs = verite.murs.flatMap((m) => [m.debut.x, m.fin.x]), ys = verite.murs.flatMap((m) => [m.debut.y, m.fin.y]);
  const [X0, X1, Y0, Y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  for (const cas of ["scan", "photo", "croquis"] as const) {
    const nom = cas === "scan" ? "Plan scanné" : cas === "photo" ? "Photo prise de travers" : "Croquis à la main avec cotes";
    console.log(`\n— ${nom}`);
    const s = svgEssai(verite, cas === "croquis" ? "croquis" : "scan", { pxParM: K });
    const r0 = await rasteriser(s.svg, s.largeurPx, s.hauteurPx);
    let g: { l: number; h: number; px: Uint8Array } = r0;
    let k: number;
    const t0 = Date.now();
    if (cas === "photo") {
      // coins extérieurs de la maison dans le plan d'origine, et où ils tombent sur la « photo »
      const c0 = [s.versPx({ x: X0 - ext, y: Y1 + ext }), s.versPx({ x: X1 + ext, y: Y1 + ext }), s.versPx({ x: X1 + ext, y: Y0 - ext }), s.versPx({ x: X0 - ext, y: Y0 - ext })];
      const cp = [{ x: 260, y: 140 }, { x: 1080, y: 210 }, { x: 1010, y: 820 }, { x: 170, y: 700 }];
      const Hp = homographie(cp, c0);
      g = photographier(r0, cp, 1250, 950, (q) => appliquerH(Hp, q));
      if (SORTIE) writeFileSync(`${SORTIE}/photo.json`, JSON.stringify({ l: g.l, h: g.h, coins: cp, largeur: X1 - X0 + 2 * ext, hauteur: Y1 - Y0 + 2 * ext, px: Buffer.from(g.px).toString("base64") }));
      // l'utilisateur place les 4 coins à 2 px près et saisit les dimensions extérieures
      const clics = cp.map((q, i) => ({ x: q.x + [2, -1, 1, -2][i], y: q.y + [1, 2, -2, -1][i] }));
      const red = redresser(g, clics, X1 - X0 + 2 * ext, Y1 - Y0 + 2 * ext, K, 1.2);
      ok(red.image.l > 800 && red.image.h > 600, `perspective redressée (${red.image.l} × ${red.image.h} px)`);
      g = red.image;
      k = red.pxParM;
    } else {
      // calage : deux clics (à 2 px près) sur les extrémités de la cote de façade, distance saisie
      const a = s.versPx(facade.debut), b = s.versPx(facade.fin);
      k = echelleDeuxPoints({ x: a.x + 2, y: a.y }, { x: b.x - 1, y: b.y }, LF);
      ok(Math.abs(k / K - 1) < 0.02, `échelle calée sur 2 points : 1 m = ${k.toFixed(1)} px (vrai : ${K})`);
    }
    if (SORTIE) writeFileSync(`${SORTIE}/${cas}.png`, r0.png);
    const etapes: string[] = [];
    const res = await analyserImage(g, { pxParM: k, progres: (e) => void etapes.push(e) });
    ok(etapes.length >= 5 && etapes.at(-1) === "Terminé", `indicateur de progression : ${etapes.join(" → ")}`);
    const prop = decalerProposition(res.proposition, decalageVersOrigine(res.proposition));
    const r = creerProjetImport(prop, { fichier: `${cas}.png`, source: "image", fond: { image: "data:image/jpeg;base64,AAAA", x: 0, y: 0, largeur: g.l / k, hauteur: g.h / k, opacite: 0.5, visible: true } });
    const p = bilan(nom, r, { tolMurs: 0.08, minFenetres: verite.fenetres.length - 1, ms: Date.now() - t0 });
    if (cas === "scan") projetNormal(nom, p);
    // après correction par l'utilisateur : il nomme les pièces (pas de lecture du texte sans l'IA)
    ok(r.avertissements.some((a) => /sans nom/.test(a)), `${nom} : pièces à nommer signalées`);
  }

  // ------------------------------------------------------------------ IA (lecture d'image simulée)
  console.log("\n— Lecture par l'IA (réponse simulée, coordonnées normalisées)");
  {
    const s = svgEssai(verite, "scan", { pxParM: K });
    const W = s.largeurPx, Hh = s.hauteurPx;
    const N = (q: { x: number; y: number }) => {
      const p = s.versPx(q);
      return { x: Math.round((p.x / W) * 1000), y: Math.round((p.y / Hh) * 1000) };
    };
    const mur = (m: Projet["murs"][number]) => {
      const a = N(m.debut), b = N(m.fin);
      return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, ep: Math.round(((m.epaisseur * K) / W) * 1000 * 10) / 10, ext: m.epaisseur > 0.2 };
    };
    const centre = (o: Projet["portes"][number]) => {
      const m = verite.murs.find((x) => x.id === o.murId)!;
      const L = longueur(m);
      return N({ x: m.debut.x + ((m.fin.x - m.debut.x) * o.position) / L, y: m.debut.y + ((m.fin.y - m.debut.y) * o.position) / L });
    };
    const reponse = {
      murs: verite.murs.map(mur),
      portes: verite.portes.map((o) => ({ ...centre(o), largeur: Math.round(((o.largeur * K) / W) * 1000) })),
      fenetres: verite.fenetres.map((o) => ({ ...centre(o), largeur: Math.round(((o.largeur * K) / W) * 1000) })),
      pieces: verite.pieces.map((pc) => ({ nom: pc.nom, ...N({ x: pc.contour.reduce((t, q) => t + q.x, 0) / pc.contour.length, y: pc.contour.reduce((t, q) => t + q.y, 0) / pc.contour.length }) })),
      cote: { ...(() => { const a = N(facade.debut), b = N(facade.fin); return { x1: a.x, y1: a.y, x2: b.x, y2: b.y }; })(), valeur: LF },
    };
    writeFileSync(new URL("./donnees/lecture-ia-plan.json", import.meta.url), JSON.stringify(reponse));
    const lu = lireReponseLecture("```json\n" + JSON.stringify({ ...reponse, murs: [...reponse.murs, { x1: "a" }] }) + "\n```");
    ok(lu.murs.length === verite.murs.length && lu.pieces.length === verite.pieces.length, "réponse de l'IA vérifiée (élément illisible écarté, bloc ```json``` accepté)");
    let refus = false;
    try {
      lireReponseLecture(JSON.stringify({ murs: [], portes: [] }));
    } catch {
      refus = true;
    }
    ok(refus, "réponse sans murs refusée (fournisseur suivant)");
    const k = echelleDeuxPoints(s.versPx(facade.debut), s.versPx(facade.fin), LF);
    const t0 = Date.now();
    const { proposition, coteIA } = propositionDepuisLecture(lu, { l: W, h: Hh, pxParM: k });
    ok(!!coteIA && Math.abs(coteIA.mesure / coteIA.valeur - 1) < 0.02, `cote lue par l'IA cohérente avec l'échelle calée (${coteIA?.mesure.toFixed(2)} / ${coteIA?.valeur} m)`);
    const prop = decalerProposition(proposition, decalageVersOrigine(proposition));
    const r = creerProjetImport(prop, { fichier: "scan.png", source: "image" });
    const p = bilan("Lecture par l'IA", r, { tolMurs: 0.08, ms: Date.now() - t0 });
    ok(p.pieces.every((x) => !/^Pièce \d/.test(x.nom)), `noms de pièces proposés par l'IA : ${p.pieces.map((x) => x.nom).join(", ")}`);
    // l'utilisateur écarte un élément : il n'est pas créé
    // (une fenêtre : une porte d'entrée écartée serait remise par les corrections automatiques)
    const iF = prop.ouvertures.findIndex((o) => o.type === "fenetre");
    const sansUn: Proposition = { ...prop, ouvertures: prop.ouvertures.map((o, i) => (i === iF ? { ...o, accepte: false } : o)), murs: prop.murs.map((w, i) => (i === prop.murs.length - 1 ? w : w)) };
    const r2 = creerProjetImport(sansUn, { fichier: "scan.png", source: "image" });
    ok(r2.projet.fenetres.length === p.fenetres.length - 1 && r2.projet.portes.length === p.portes.length, "fenêtre écartée à la vérification : non créée");
  }

  console.log(echecs ? `\n${echecs} échec(s), ${reussis} réussi(s)` : `\nTous les tests V1.11 (import) passent (${reussis}).`);
  process.exit(echecs ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
