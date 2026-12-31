/**
 * tests/fabriquer-essais-import.ts — fichiers d'essai de l'import (V1.11), pour le parcours e2e
 * Écrit dans tests/donnees/import/ : 2 DXF (calques nommés / mal nommés), un plan scanné, une photo prise de
 * travers, un croquis à la main (PNG/JPG) et un PDF de 2 pages, plus coordonnees.json (points à cliquer).
 *   npx tsx tests/fabriquer-essais-import.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { normaliserProgramme, programmeDepuisTexte } from "../lib/generateur/programme";
import { genererPlan } from "../lib/generateur/generer";
import { appliquerH, homographie } from "../lib/import/image";
import { dxfDepuisProjet, grisEnPNG, pdfEssai, photographier, rasteriser, svgEssai } from "./outils-import";

const D = "tests/donnees/import";
mkdirSync(D, { recursive: true });
const v = genererPlan(normaliserProgramme(programmeDepuisTexte("maison 3 chambres meublée")), 0).projet;
const L = (m: (typeof v.murs)[number]) => Math.hypot(m.fin.x - m.debut.x, m.fin.y - m.debut.y);
const facade = [...v.murs].sort((a, b) => L(b) - L(a))[0];

(async () => {
  writeFileSync(`${D}/maison-3-chambres-calques-nommes.dxf`, dxfDepuisProjet(v, "nomme"));
  writeFileSync(`${D}/maison-3-chambres-calques-mal-nommes.dxf`, dxfDepuisProjet(v, "mal-nomme"));
  const coord: Record<string, unknown> = { facade: L(facade) };
  for (const st of ["scan", "croquis"] as const) {
    const s = svgEssai(v, st, { pxParM: 80 });
    const r = await rasteriser(s.svg, s.largeurPx, s.hauteurPx);
    writeFileSync(`${D}/plan-${st}.png`, r.png);
    coord[st] = { l: s.largeurPx, h: s.hauteurPx, a: s.versPx(facade.debut), b: s.versPx(facade.fin) };
    if (st === "scan") writeFileSync(`${D}/plan-scan-2-pages.pdf`, await pdfEssai(r.png, s.largeurPx, s.hauteurPx));
  }
  // photo prise de travers
  const s = svgEssai(v, "scan", { pxParM: 80 });
  const r = await rasteriser(s.svg, s.largeurPx, s.hauteurPx);
  const xs = v.murs.flatMap((m) => [m.debut.x, m.fin.x]), ys = v.murs.flatMap((m) => [m.debut.y, m.fin.y]);
  const e = facade.epaisseur / 2;
  const [X0, X1, Y0, Y1] = [Math.min(...xs) - e, Math.max(...xs) + e, Math.min(...ys) - e, Math.max(...ys) + e];
  const c0 = [s.versPx({ x: X0, y: Y1 }), s.versPx({ x: X1, y: Y1 }), s.versPx({ x: X1, y: Y0 }), s.versPx({ x: X0, y: Y0 })];
  const cp = [{ x: 260, y: 140 }, { x: 1080, y: 210 }, { x: 1010, y: 820 }, { x: 170, y: 700 }];
  const H = homographie(cp, c0);
  const g = photographier(r, cp, 1250, 950, (q) => appliquerH(H, q));
  writeFileSync(`${D}/photo-de-travers.jpg`, await grisEnPNG(g));
  coord.photo = { l: 1250, h: 950, coins: cp, largeur: Math.round((X1 - X0) * 100) / 100, hauteur: Math.round((Y1 - Y0) * 100) / 100 };
  writeFileSync(`${D}/coordonnees.json`, JSON.stringify(coord, null, 1));
  console.log("Fichiers d'essai écrits dans", D);
})();
