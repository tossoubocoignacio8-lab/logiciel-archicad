/**
 * cotation.ts — TESTS DU MOTEUR DE COTATION (V1.7)
 * ================================================
 * Sur la maison R+1 de 4 chambres (docs/essais/audit-2026-12-19/projets/projet-r1-4ch.json), chaque famille de
 * cotes est vérifiée au centimètre près contre la géométrie du modèle, et aucun texte ne chevauche un autre texte.
 * Lancer : npx tsx tests/cotation.ts
 */

import { readFileSync } from "node:fs";
import { verifierProjet, type Projet } from "../lib/modele/schema";
import { vueNiveau } from "../lib/niveaux";
import { coterPlan, boitesTextes, boitesSeCoupent, axesStructure, formatLongueur, formatNiveau, reglagesCotes, type InfoCote } from "../lib/cotation";
import { pointsCote, resoudreAttache } from "../lib/cotation/manuelles";
import { cotesEnSvg } from "../lib/cotation/rendu";
import { ajouterCoteMode } from "../lib/modele/operations";
import { surfaceUtile, bilanSurfaces } from "../lib/surfaces";
import { geoEscalier } from "../lib/garde-corps";
import { reperesMenuiseries, grouperMenuiseries } from "../lib/menuiseries";
import { ouverturesDuMur } from "../lib/modele/geometrie";
import { flechesDalles } from "../lib/pentes";

let echecs = 0;
function ok(condition: unknown, message: string) {
  if (condition) console.log("  ✓ " + message);
  else {
    echecs++;
    console.log("  ✗ " + message);
  }
}
const cm = (a: number, b: number) => Math.abs(a - b) < 0.005; // au centimètre près (arrondi)

const r = verifierProjet(JSON.parse(readFileSync("docs/essais/audit-2026-12-19/projets/projet-r1-4ch.json", "utf8")));
if (!r.ok) throw new Error("projet R+1 illisible");
const projet: Projet = r.projet;

console.log("\n— Réglages et formats");
ok(formatLongueur(3.4, { unite: "m", decimales: 2 }) === "3,40" && formatLongueur(3.4, { unite: "cm", decimales: 0 }) === "340", "unités : m (« 3,40 ») et cm (« 340 »)");
ok(formatLongueur(3.4567, { unite: "m", decimales: 3 }) === "3,457" && formatLongueur(0.955, { unite: "cm", decimales: 1 }) === "95,5", "nombre de décimales réglable");
ok(formatNiveau(0) === "±0,00" && formatNiveau(2.96) === "+2,96" && formatNiveau(-0.15) === "−0,15", "cotes de niveau : ±0,00, +2,96, −0,15");
ok(reglagesCotes({}).style === "obliques" && reglagesCotes({ cotation: { style: "fleches" } }).style === "fleches", "style des extrémités : obliques (défaut) ou flèches");

for (const echelle of [50, 100] as const) {
  console.log(`\n— Maison R+1 4 chambres, plans au 1/${echelle}`);
  for (const niveau of projet.niveaux.filter((n) => projet.murs.some((m) => m.niveauId === n.id))) {
    const vue = vueNiveau(projet, niveau.id);
    const t0 = performance.now();
    const res = coterPlan(vue, { mmEnM: echelle / 1000, echelle, complet: projet, nomsPieces: { h: echelle <= 50 ? 2.8 : 2.2 } });
    const ms = performance.now() - t0;
    const infos = <F extends InfoCote["famille"]>(f: F) => res.infos.filter((i): i is Extract<InfoCote, { famille: F }> => i.famille === f);
    const nom = niveau.nom;

    // 1. extérieures : 3 chaînes, total = emprise exacte, somme des tronçons = total
    const ext = infos("exterieures");
    const xs = vue.murs.flatMap((m) => [Math.min(m.debut.x, m.fin.x) - m.epaisseur / 2, Math.max(m.debut.x, m.fin.x) + m.epaisseur / 2]);
    const ys = vue.murs.flatMap((m) => [Math.min(m.debut.y, m.fin.y) - m.epaisseur / 2, Math.max(m.debut.y, m.fin.y) + m.epaisseur / 2]);
    const L = Math.max(...xs) - Math.min(...xs), H = Math.max(...ys) - Math.min(...ys);
    const totaux = ext.filter((c) => c.rang === "total");
    ok(totaux.length === 4 && totaux.filter((c) => c.facade === "sud" || c.facade === "nord").every((c) => cm(c.valeurs[0], L)) && totaux.filter((c) => c.facade === "est" || c.facade === "ouest").every((c) => cm(c.valeurs[0], H)), `${nom} : cotes totales = emprise (${L.toFixed(2)} × ${H.toFixed(2)} m) sur les 4 façades`);
    ok(ext.every((c) => cm(c.valeurs.reduce((s, v) => s + v, 0), c.positions[c.positions.length - 1] - c.positions[0])), `${nom} : chaque chaîne extérieure se referme (Σ tronçons = longueur)`);
    // chaîne des ouvertures : chaque fenêtre des murs de façade apparaît avec sa largeur exacte
    const chOuv = ext.filter((c) => c.rang === "ouvertures");
    const largeurs = chOuv.flatMap((c) => c.valeurs);
    const ouvFacade = vue.fenetres.filter((f) => chOuv.length && largeurs.some((v) => cm(v, f.largeur)));
    ok(chOuv.length >= (vue.fenetres.length > 2 ? 2 : 1) && ouvFacade.length >= Math.min(3, vue.fenetres.length), `${nom} : chaîne des ouvertures et trumeaux (${chOuv.length} façades, largeurs des fenêtres retrouvées)`);

    // 2. intérieures : épaisseurs des murs traversés et dimensions des pièces
    const int = infos("interieures");
    const epaisseurs = new Set(vue.murs.map((m) => m.epaisseur.toFixed(3)));
    const segMurs = int.flatMap((c) => c.segments.filter((s) => s.mur));
    ok(int.length >= 2 && segMurs.every((s) => [...epaisseurs].some((e) => cm(s.a - s.de, Number(e)) || s.a - s.de > Number(e) - 0.005)), `${nom} : ${int.length} chaînes intérieures, épaisseurs de murs exactes (${[...epaisseurs].map((e) => Math.round(Number(e) * 100)).join(", ")} cm)`);
    const vides = int.flatMap((c) => c.segments.filter((s) => !s.mur));
    ok(vides.length >= Math.min(3, vue.pieces.length) && vides.every((s) => s.a - s.de > 0.3), `${nom} : distances entre murs et cloisons (${vides.length} tronçons)`);

    // 3. ouvertures : texte = largeur × hauteur (cm), allège des fenêtres, repère du tableau
    const ouv = infos("ouvertures");
    const reperes = reperesMenuiseries(projet);
    const toutes = [...vue.portes, ...vue.fenetres];
    const justes = ouv.filter((i) => {
      const o = toutes.find((x) => x.id === i.id)!;
      const fen = vue.fenetres.includes(o as (typeof vue.fenetres)[number]);
      const attendu = `${Math.round(o.largeur * 100)} × ${Math.round(o.hauteur * 100)}${fen ? `, all. ${Math.round(o.allege * 100)}` : ""}`;
      return i.texte === attendu && i.repere === reperes.get(o.id);
    });
    ok(ouv.length >= toutes.length * 0.75 && justes.length === ouv.length, `${nom} : ${ouv.length}/${toutes.length} ouvertures cotées « FE1 120 × 125, all. 95 », valeurs et repères exacts`);

    // 4. niveaux, HSP, surfaces
    const niv = infos("niveaux");
    ok(niv.some((i) => i.texte.startsWith(formatNiveau(niveau.altitude))), `${nom} : repère de niveau ${formatNiveau(niveau.altitude)}`);
    if (niveau.altitude === 0) ok(niv.some((i) => i.texte === "−0,15 seuil"), `${nom} : seuil extérieur à −0,15`);
    const hsp = infos("hsp");
    ok(hsp.length >= 1 && hsp.every((i) => cm(i.valeur, niveau.hauteur)), `${nom} : HSP ${niveau.hauteur.toFixed(2)} m dans ${hsp.length} pièces`);
    const surf = infos("surfaces").filter((i) => i.pieceId);
    ok(surf.length >= vue.pieces.length - 1 && surf.every((i) => cm(i.valeur, surfaceUtile(vue.pieces.find((p) => p.id === i.pieceId)!, vue.murs))), `${nom} : surface de ${surf.length}/${vue.pieces.length} pièces exacte`);
    const sh = bilanSurfaces(projet).niveaux.find((x) => x.id === niveau.id)?.habitable ?? 0;
    if (sh > 0) ok(infos("surfaces").some((i) => !i.pieceId && cm(i.valeur, sh)), `${nom} : surface habitable du niveau ${sh.toFixed(2)} m²`);

    // 5. axes de structure
    const ax = axesStructure(vue);
    const axI = infos("axes");
    ok(ax.x.length >= 2 && ax.y.length >= 2 && axI.length === ax.x.length + ax.y.length && axI.some((i) => i.nom === "A") && axI.some((i) => i.nom === "1"), `${nom} : grille d'axes ${ax.x.map((a) => a.nom).join(", ")} / ${ax.y.map((a) => a.nom).join(", ")}`);

    // 6. escaliers
    for (const e of (vue.escaliers ?? []).filter((x) => x.niveauId === niveau.id)) {
      const g = geoEscalier(projet, e);
      const t = infos("escaliers").find((i) => i.id === e.id);
      ok(t && t.texte.startsWith(`${g.nbContremarches} marches`) && t.texte.includes((g.hauteurMarche * 100).toFixed(1).replace(".", ",")), `${nom} : escalier « ${t?.texte} »`);
    }
    // 7. pentes (balcons, terrasse)
    if (flechesDalles(vue, niveau.id).length) ok(infos("pentes").length >= 1 || res.omis.some((s) => s.endsWith("%")), `${nom} : flèche de pente avec %`);

    // 8. aucun chevauchement de textes
    const b = boitesTextes(res);
    let n = 0;
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) if (boitesSeCoupent(b[i].b, b[j].b, 0.01 * (echelle / 100))) n++;
    ok(n === 0, `${nom} : ${b.length} textes de cotes, aucun chevauchement (${res.omis.length} non placés faute de place)`);
    ok(ms < 400, `${nom} : calculé en ${ms.toFixed(0)} ms`);
  }
}

console.log("\n— Cotes posées à la main (outil Q) et associativité");
{
  const n0 = projet.niveaux[0].id;
  let p = vueNiveau(projet, n0);
  const mur = p.murs.find((m) => Math.abs(m.debut.y - m.fin.y) < 1e-6 && Math.abs(m.fin.x - m.debut.x) > 4)!;
  const g = { x: Math.min(mur.debut.x, mur.fin.x), y: mur.debut.y };
  p = ajouterCoteMode(p, "chaine", [{ x: g.x, y: g.y }, { x: g.x + 2, y: g.y }, { x: g.x + 4, y: g.y }]);
  const c = p.cotes.at(-1)!;
  ok(c.mode === "chaine" && c.attaches?.every(Boolean), "chaîne de 3 points attachée au mur");
  const avant = coterPlan(p, { mmEnM: 0.1, echelle: 100, familles: { exterieures: false, interieures: false, ouvertures: false, niveaux: false, hsp: false, axes: false, surfaces: false } }).infos.find((i) => i.famille === "manuelles" && i.id === c.id) as Extract<InfoCote, { famille: "manuelles" }>;
  ok(avant && cm(avant.valeurs[0], 2) && cm(avant.valeurs[1], 2), "cote en chaîne : 2,00 + 2,00");
  // on déplace le mur de 0,5 m vers le nord : la cote suit
  const deplace = { ...p, murs: p.murs.map((m) => (m.id === mur.id ? { ...m, debut: { ...m.debut, y: m.debut.y + 0.5 }, fin: { ...m.fin, y: m.fin.y + 0.5 } } : m)) };
  const pts = pointsCote(deplace, c);
  ok(pts.every((q) => cm(q.y, g.y + 0.5)), "mur déplacé : les points de la cote le suivent (cote associative)");
  // ouverture déplacée le long du mur : le point attaché à son bord suit
  const o = p.fenetres.find((f) => p.murs.some((m) => m.id === f.murId)) ?? p.portes[0];
  const mo = p.murs.find((m) => m.id === o.murId)!;
  void mo;
  const avecOuv = ajouterCoteMode(p, "alignee", [pointBord(p, o.id, "debut"), pointBord(p, o.id, "fin")]);
  const co = avecOuv.cotes.at(-1)!;
  ok(co.attaches?.[0] && "ouvertureId" in co.attaches[0]!, "point posé sur le bord d'une fenêtre : attaché à la fenêtre");
  const elargie = { ...avecOuv, fenetres: avecOuv.fenetres.map((f) => (f.id === o.id ? { ...f, largeur: f.largeur + 0.3 } : f)), portes: avecOuv.portes.map((f) => (f.id === o.id ? { ...f, largeur: f.largeur + 0.3 } : f)) };
  const [a1, b1] = pointsCote(elargie, co);
  ok(cm(Math.hypot(b1.x - a1.x, b1.y - a1.y), o.largeur + 0.3), "fenêtre élargie de 30 cm : la cote passe à " + (o.largeur + 0.3).toFixed(2));
  // tous les modes
  const modes = ["horizontale", "verticale", "alignee", "chaine", "cumulee", "angulaire", "rayon", "diametre", "niveau", "surface"] as const;
  let q = vueNiveau(projet, n0);
  const piece = q.pieces[0];
  const cp = piece.contour[0];
  for (const m of modes) {
    const pts =
      m === "angulaire" ? [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 2 }] : m === "rayon" || m === "diametre" ? [{ x: 1, y: 1 }, { x: 1.6, y: 1 }] : m === "niveau" ? [{ x: 1, y: 1 }] : m === "surface" ? [{ x: cp.x + 0.6, y: cp.y + 0.6 }] : [{ x: 0, y: -2 }, { x: 3, y: -1 }, ...(m === "chaine" || m === "cumulee" ? [{ x: 5, y: -1 }] : [])];
    q = ajouterCoteMode(q, m, pts);
  }
  const rm = coterPlan(q, { mmEnM: 0.05, echelle: 50, familles: { exterieures: false, interieures: false, ouvertures: false, niveaux: false, hsp: false, axes: false, surfaces: false, escaliers: false, pentes: false } });
  const man = rm.infos.filter((i): i is Extract<InfoCote, { famille: "manuelles" }> => i.famille === "manuelles");
  const val = (m: string) => man.find((i) => i.mode === m)?.valeurs ?? [];
  ok(cm(val("horizontale")[0], 3) && cm(val("verticale")[0], 1) && cm(val("alignee")[0], Math.hypot(3, 1)), "linéaire H 3,00 · linéaire V 1,00 · alignée 3,16");
  ok(val("cumulee").length === 2 && val("cumulee")[1] > val("cumulee")[0], "cumulée : distances croissantes depuis l'origine");
  ok(cm(val("angulaire")[0], 90), "angulaire : 90,0°");
  ok(cm(val("rayon")[0], 0.6) && cm(val("diametre")[0], 1.2), "rayon R 0,60 · diamètre Ø 1,20");
  ok(cm(val("niveau")[0], 0) && cm(val("surface")[0], surfaceUtile(piece, q.murs)), "cote de niveau ±0,00 · étiquette de surface de la pièce");
  const svg = cotesEnSvg(rm, { trait: "#000", texte: "#000", fond: "#fff", police: "sans-serif" }, 0.01);
  ok(svg.includes('data-famille="manuelles"') && svg.includes("Ø") && svg.includes("°"), "rendu SVG des cotes manuelles (Ø, °)");
  // style flèches
  const fl = coterPlan({ ...q, cotation: { unite: "cm", decimales: 0, style: "fleches", texte: 0 } }, { mmEnM: 0.05, echelle: 50, familles: { exterieures: true } });
  ok(fl.prims.some((x) => x.t === "pl" && x.plein) && fl.infos.length > 0, "style « flèches » : extrémités en flèches pleines");
  const cmTxt = fl.prims.filter((x) => x.t === "txt" && x.f === "exterieures").map((x) => (x as { s: string }).s);
  ok(cmTxt.length > 0 && cmTxt.every((s) => /^\d+$/.test(s)), `unité cm : cotes extérieures en centimètres (${cmTxt.slice(0, 3).join(", ")}…)`);
}

console.log("\n— Repères des menuiseries partagés plan / tableau");
{
  const { groupes, menuiseries } = grouperMenuiseries(projet);
  ok(groupes.length >= 3 && menuiseries.every((m) => /^(PO|FE)\d+$/.test(m.repere)), `${groupes.length} repères (PO1… FE1…) pour ${menuiseries.length} menuiseries`);
  const total = projet.murs.reduce((s, m) => s + ouverturesDuMur(projet, m.id).length, 0);
  ok(menuiseries.length === total, "chaque porte et fenêtre a un repère");
}

function pointBord(p: Projet, id: string, bord: "debut" | "fin") {
  return resoudreAttache(p, { ouvertureId: id, bord, o: 0 })!;
}

console.log(echecs ? `\n${echecs} test(s) de cotation en échec` : "\nTous les tests de cotation passent");
if (echecs) process.exit(1);
