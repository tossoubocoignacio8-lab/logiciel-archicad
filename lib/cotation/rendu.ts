/**
 * rendu.ts — DESSIN DES COTES : écran (SVG) et dossier (feuille → PDF, SVG, DXF calque « COTATIONS »)
 * ==================================================================================================
 * Les deux rendus partent du même résultat de `coterPlan` : l'écran et le dossier montrent donc les mêmes cotes.
 */

import type { Point } from "../modele/schema";
import { EP, type Feuille } from "../dossier/dessin";
import type { ResultatCotation, Trait } from "./index";

const n = (v: number) => (Math.round(v * 1000) / 1000).toString();
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export type CouleursCotes = { trait: string; texte: string; fond: string; axes?: string; police: string };

/**
 * Cotes à l'écran : coordonnées SVG du plan (x, −y), 1 unité = 1 m.
 * `epMm` : épaisseur d'un trait de cote, en mètres à l'écran (selon le zoom).
 */
export function cotesEnSvg(r: ResultatCotation, C: CouleursCotes, ep: number): string {
  const P = (p: Point) => `${n(p.x)},${n(-p.y)}`;
  const largeur = (t: "cote" | "fin" | "moyen") => (t === "cote" ? ep : t === "fin" ? ep * 1.6 : ep * 2.4);
  const parts: string[] = [`<g class="cotation" pointer-events="none">`];
  let famille = "";
  for (const p of r.prims) {
    if (p.f !== famille) {
      if (famille) parts.push(`</g>`);
      famille = p.f;
      parts.push(`<g class="cotes-${p.f}" data-famille="${p.f}">`);
    }
    const col = p.f === "axes" ? (C.axes ?? C.trait) : C.trait;
    if (p.t === "l") {
      const da = p.st === "mixte" ? ` stroke-dasharray="${n(ep * 40)} ${n(ep * 8)} ${n(ep * 6)} ${n(ep * 8)}"` : p.st === "tirets" ? ` stroke-dasharray="${n(ep * 20)} ${n(ep * 10)}"` : "";
      parts.push(`<line x1="${n(p.a.x)}" y1="${n(-p.a.y)}" x2="${n(p.b.x)}" y2="${n(-p.b.y)}" stroke="${col}" stroke-width="${n(largeur(p.ep))}"${da}/>`);
    } else if (p.t === "pl") {
      const tag = p.ferme ? "polygon" : "polyline";
      parts.push(`<${tag} points="${p.pts.map(P).join(" ")}" fill="${p.plein ? col : "none"}" stroke="${col}" stroke-width="${n(largeur(p.ep))}" stroke-linejoin="round"/>`);
    } else if (p.t === "c") {
      parts.push(`<circle cx="${n(p.c.x)}" cy="${n(-p.c.y)}" r="${n(p.r)}" fill="${p.plein ? col : C.fond}" stroke="${col}" stroke-width="${n(largeur(p.ep))}"/>`);
    } else {
      const ancre = p.ali === "g" ? "start" : p.ali === "d" ? "end" : "middle";
      const rot = p.rot ? ` transform="rotate(${n(-p.rot)} ${n(p.p.x)} ${n(-p.p.y)})"` : "";
      parts.push(
        `<text x="${n(p.p.x)}" y="${n(-p.p.y)}" font-size="${n(p.h)}" text-anchor="${ancre}" font-family="${C.police}"${p.gras ? ` font-weight="600"` : ""} fill="${C.texte}" stroke="${C.fond}" stroke-width="${n(p.h * 0.18)}" paint-order="stroke" data-cote="${esc(p.id)}"${rot}>${esc(p.s)}</text>`,
      );
    }
  }
  if (famille) parts.push(`</g>`);
  parts.push(`</g>`);
  return parts.join("");
}

/** Cotes sur une feuille du dossier (calque « cotes », exporté en DXF sous le nom COTATIONS) */
export function cotesSurFeuille(f: Feuille, r: ResultatCotation): void {
  const ep = (t: Trait) => (t === "cote" ? EP.cote : t === "fin" ? EP.tresFin : EP.fin);
  for (const p of r.prims) {
    const calque = "cotes"; // toutes les familles sur le calque COTATIONS (DXF)
    if (p.t === "l") f.ligne(p.a, p.b, calque, ep(p.ep), p.st);
    else if (p.t === "pl") f.poly(p.pts, calque, ep(p.ep), { ferme: p.ferme, fond: p.plein ? "#1f2328" : undefined });
    else if (p.t === "c") f.cercle(p.c, p.r, calque, ep(p.ep), { fond: p.plein ? "#1f2328" : "#ffffff" });
    else {
      const q = f.P(p.p);
      // hauteur du texte en mm de papier
      f.texteP(q.x, q.y, p.s, p.h * f.k, { c: "cotes", ali: p.ali, rot: p.rot, gras: p.gras, halo: true, cote: p.cote, longueurCote: p.longueur, id: p.f === "exterieures" || p.f === "interieures" || p.f === "axes" ? undefined : p.id });
    }
  }
}
