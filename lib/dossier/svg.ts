/**
 * svg.ts — APERÇU D'UNE PLANCHE EN SVG
 * ====================================
 * 1 unité SVG = 1 mm de papier. Les étiquettes déplaçables portent un attribut data-id
 * (l'onglet Dossier s'en sert pour les faire glisser).
 */

import type { Prim, Style } from "./dessin";
import type { Planche } from "./planche";

const n = (v: number) => Number(v.toFixed(3));
const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function tirets(st: Style | undefined, ep: number): string {
  const k = Math.max(1, ep / 0.25);
  if (st === "tirets") return ` stroke-dasharray="${n(2.4 * k)} ${n(1.3 * k)}"`;
  if (st === "pointilles") return ` stroke-dasharray="${n(0.35 * k)} ${n(0.9 * k)}"`;
  if (st === "mixte") return ` stroke-dasharray="${n(5 * k)} ${n(1.2 * k)} ${n(0.6 * k)} ${n(1.2 * k)}"`;
  return "";
}

export function primVersSvg(p: Prim, surbrillance?: Set<string>): string {
  if (p.t === "l") {
    if (p.ep <= 0) return "";
    return `<line x1="${n(p.x1)}" y1="${n(p.y1)}" x2="${n(p.x2)}" y2="${n(p.y2)}" stroke="${p.col ?? "#111"}" stroke-width="${n(p.ep)}"${tirets(p.st, p.ep)}/>`;
  }
  if (p.t === "pl") {
    const pts = [];
    for (let i = 0; i + 1 < p.pts.length; i += 2) pts.push(`${n(p.pts[i])},${n(p.pts[i + 1])}`);
    const trait = p.ep > 0 ? ` stroke="${p.col ?? "#111"}" stroke-width="${n(p.ep)}"${tirets(p.st, p.ep)}` : ` stroke="none"`;
    return `<${p.ferme === false ? "polyline" : "polygon"} points="${pts.join(" ")}" fill="${p.fond ?? "none"}"${trait} stroke-linejoin="round"/>`;
  }
  if (p.t === "cercle") {
    const trait = p.ep > 0 ? ` stroke="${p.col ?? "#111"}" stroke-width="${n(p.ep)}"${tirets(p.st, p.ep)}` : "";
    return `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${n(p.r)}" fill="${p.fond ?? "none"}"${trait}/>`;
  }
  if (p.t === "txt") {
    const ancre = p.ali === "c" ? "middle" : p.ali === "d" ? "end" : "start";
    const rot = p.rot ? ` transform="rotate(${n(-p.rot)} ${n(p.x)} ${n(p.y)})"` : "";
    const halo = p.halo ? ` stroke="#ffffff" stroke-width="${n(p.h * 0.28)}" stroke-linejoin="round" paint-order="stroke"` : "";
    const id = p.id ? ` data-id="${echapper(p.id)}" class="etiquette${surbrillance?.has(p.id) ? " probleme" : ""}"` : "";
    return `<text x="${n(p.x)}" y="${n(p.y)}" font-size="${n(p.h)}" text-anchor="${ancre}" font-family="Helvetica, Arial, sans-serif"${p.gras ? ' font-weight="700"' : ""} fill="${p.col ?? "#111"}"${halo}${rot}${id}>${echapper(p.s)}</text>`;
  }
  return `<image x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}" href="${p.data}" preserveAspectRatio="xMidYMid slice"/>`;
}

/** SVG complet d'une planche (fond blanc) */
export function plancheVersSvg(pl: Planche, o: { surbrillance?: Set<string>; largeurPx?: number } = {}): string {
  const corps = pl.prims.map((p) => primVersSvg(p, o.surbrillance)).join("");
  const taille = o.largeurPx ? ` width="${o.largeurPx}" height="${Math.round((o.largeurPx * pl.hauteur) / pl.largeur)}"` : ` width="${pl.largeur}mm" height="${pl.hauteur}mm"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pl.largeur} ${pl.hauteur}"${taille} stroke-linecap="butt"><rect width="${pl.largeur}" height="${pl.hauteur}" fill="#ffffff"/>${corps}</svg>`;
}
