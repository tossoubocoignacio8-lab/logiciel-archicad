/**
 * parcelle/vue2d.ts — LA PARCELLE DANS LE PLAN 2D (V1.8)
 * =======================================================
 * Calque dessiné sous le bâtiment : voie(s), contour de la parcelle, zone constructible en pointillés,
 * éléments existants, aménagements extérieurs, clôture avec portail et portillon, bornes numérotées,
 * longueurs des limites. Calque « distances » dessiné au-dessus : distances du bâtiment à chaque limite
 * (rouge si le recul n'est pas respecté), affichées en direct pendant le déplacement de la maison.
 * Le SVG a l'axe Y vers le bas : y SVG = −y du plan.
 */

import type { Point, Projet } from "../modele/schema";
import { TerrainSchema } from "../modele/schema";
import { bilanImplantation } from "./controles";
import { empriseBatiment } from "./batiment";
import { amenagementsPlan, clotureSegments, troncons, typeCloture } from "./exterieurs";
import { existantsPlan, parcellePlan, zoneConstructible } from "./geometrie";

const f = (v: number) => v.toFixed(2).replace(".", ",");
const n3 = (v: number) => Math.round(v * 1000) / 1000;
const pts = (p: Point[]) => p.map((q) => `${n3(q.x)},${n3(-q.y)}`).join(" ");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type CouleursParcelle = { texte: string; fond: string; traits: string; accent: string };

/** Texte lisible (jamais à l'envers) le long d'une direction */
function texte(p: Point, s: string, taille: number, couleur: string, angleDeg = 0, ancre = "middle", gras = false, fond?: string) {
  let a = -angleDeg;
  if (a > 90) a -= 180;
  if (a < -90) a += 180;
  const halo = fond ? ` stroke="${fond}" stroke-width="${n3(taille * 0.28)}" paint-order="stroke" stroke-linejoin="round"` : "";
  return `<text x="${n3(p.x)}" y="${n3(-p.y)}" font-size="${n3(taille)}" fill="${couleur}" text-anchor="${ancre}" dominant-baseline="middle"${gras ? ' font-weight="700"' : ""}${halo} transform="rotate(${n3(a)} ${n3(p.x)} ${n3(-p.y)})">${esc(s)}</text>`;
}

/** Calque de la parcelle (sous le bâtiment) */
export function dessinerParcelle2D(projet: Projet, tt: number, C: CouleursParcelle): string {
  const t = TerrainSchema.parse(projet.terrain ?? {});
  if (!t.bornes || t.bornes.length < 3) return "";
  const pp = parcellePlan(projet);
  const s: string[] = [`<g data-calque="parcelle" pointer-events="none">`];
  // voies (bande grise devant la limite)
  for (const l of pp.limites.filter((x) => x.type === "voie")) {
    const w = l.largeurVoie;
    const ext = 3;
    const u = { x: (l.b.x - l.a.x) / l.longueur, y: (l.b.y - l.a.y) / l.longueur };
    const a = { x: l.a.x - u.x * ext, y: l.a.y - u.y * ext }, b = { x: l.b.x + u.x * ext, y: l.b.y + u.y * ext };
    const q = [a, b, { x: b.x + l.normale.x * w, y: b.y + l.normale.y * w }, { x: a.x + l.normale.x * w, y: a.y + l.normale.y * w }];
    s.push(`<polygon data-voie="${l.i}" points="${pts(q)}" fill="#cfd2d6" fill-opacity="0.75" stroke="#9aa0a6" stroke-width="${n3(tt * 0.06)}"/>`);
    const m = { x: (l.a.x + l.b.x) / 2 + l.normale.x * w * 0.5, y: (l.a.y + l.b.y) / 2 + l.normale.y * w * 0.5 };
    const nom = l.nomVoie?.trim() || (l.rang === "principale" ? "Voie principale" : "Voie secondaire");
    s.push(texte(m, `${nom} — ${f(w)} m`, tt * 1.1, "#4a5058", (Math.atan2(u.y, u.x) * 180) / Math.PI));
    // axe de la voie
    const ma = { x: a.x + l.normale.x * w * 0.5, y: a.y + l.normale.y * w * 0.5 }, mb = { x: b.x + l.normale.x * w * 0.5, y: b.y + l.normale.y * w * 0.5 };
    s.push(`<line x1="${n3(ma.x)}" y1="${n3(-ma.y)}" x2="${n3(mb.x)}" y2="${n3(-mb.y)}" stroke="#ffffff" stroke-width="${n3(tt * 0.12)}" stroke-dasharray="${n3(tt * 2)} ${n3(tt * 1.5)}"/>`);
  }
  // terrain de la parcelle
  s.push(`<polygon data-testid="parcelle-contour" points="${pts(pp.contour)}" fill="#e9f1df" fill-opacity="0.55" stroke="none"/>`);
  // existants
  for (const e of existantsPlan(projet)) {
    const titre = `<title>${esc(e.nom || e.type)}</title>`;
    if (e.type === "arbre") s.push(`<g data-existant="${e.id}"><polygon points="${pts(e.poly)}" fill="#7fb069" fill-opacity="${e.garder ? 0.55 : 0.25}" stroke="#4f7d3a" stroke-width="${n3(tt * 0.06)}" ${e.garder ? "" : `stroke-dasharray="${n3(tt * 0.4)} ${n3(tt * 0.3)}"`}/>${titre}<circle cx="${n3(e.p.x)}" cy="${n3(-e.p.y)}" r="${n3(tt * 0.25)}" fill="#4f7d3a"/></g>`);
    else if (e.type === "construction") s.push(`<g data-existant="${e.id}"><polygon points="${pts(e.poly)}" fill="#bdb6ab" fill-opacity="${e.garder ? 0.7 : 0.3}" stroke="#6f675c" stroke-width="${n3(tt * 0.08)}" ${e.garder ? "" : `stroke-dasharray="${n3(tt * 0.5)} ${n3(tt * 0.3)}"`}/>${titre}</g>`);
    else if (e.type === "servitude") s.push(`<g data-existant="${e.id}"><polygon points="${pts(e.poly)}" fill="#f2c94c" fill-opacity="0.3" stroke="#b8901a" stroke-width="${n3(tt * 0.06)}" stroke-dasharray="${n3(tt * 0.6)} ${n3(tt * 0.3)}"/>${titre}</g>`);
    else if (e.type === "puits") s.push(`<g data-existant="${e.id}"><polygon points="${pts(e.poly)}" fill="#7db3e0" stroke="#2f6f9f" stroke-width="${n3(tt * 0.1)}"/>${titre}</g>`);
    else {
      const coul = e.type === "poteau" ? "#5b4a3a" : e.type === "eau" ? "#2f6f9f" : "#d4a017";
      s.push(`<g data-existant="${e.id}"><rect x="${n3(e.p.x - tt * 0.4)}" y="${n3(-e.p.y - tt * 0.4)}" width="${n3(tt * 0.8)}" height="${n3(tt * 0.8)}" fill="${coul}"/>${titre}</g>`);
    }
    const lib = e.nom || { arbre: "Arbre", construction: "Construction existante", puits: "Puits", poteau: "Poteau électrique", eau: "Arrivée d'eau", electricite: "Arrivée d'électricité", servitude: "Servitude de passage" }[e.type];
    s.push(texte({ x: e.p.x, y: e.p.y - (e.type === "arbre" ? e.rayon : e.type === "construction" ? e.profondeur / 2 : 0.6) - tt * 0.8 }, lib + (e.type === "arbre" || e.type === "construction" ? (e.garder ? " (gardé)" : " (à supprimer)") : ""), tt * 0.85, "#4a4a4a"));
  }
  // aménagements
  for (const a of amenagementsPlan(projet)) {
    if (a.type === "portail" || a.type === "portillon") continue; // dessinés avec la clôture
    const polys = a.type === "allee" ? troncons(a) : [a.poly];
    for (const q of polys) s.push(`<polygon data-amenagement="${a.id}" points="${pts(q)}" fill="${a.couleur}" fill-opacity="${a.type === "jardin" ? 0.45 : 0.85}" stroke="#7a7066" stroke-width="${n3(tt * 0.04)}"/>`);
    if (a.type === "stationnement" && a.places && a.places > 1) {
      // séparation des places
      const ang = (a.angle * Math.PI) / 180;
      const u = { x: Math.cos(ang), y: Math.sin(ang) }, v = { x: -Math.sin(ang), y: Math.cos(ang) };
      for (let i = 1; i < a.places; i++) {
        const d = -a.largeur / 2 + (i * a.largeur) / a.places;
        const p0 = { x: a.p.x + u.x * d - v.x * a.profondeur / 2, y: a.p.y + u.y * d - v.y * a.profondeur / 2 };
        const p1 = { x: a.p.x + u.x * d + v.x * a.profondeur / 2, y: a.p.y + u.y * d + v.y * a.profondeur / 2 };
        s.push(`<line x1="${n3(p0.x)}" y1="${n3(-p0.y)}" x2="${n3(p1.x)}" y2="${n3(-p1.y)}" stroke="#ffffff" stroke-width="${n3(tt * 0.1)}"/>`);
      }
    }
    const lib = a.type === "stationnement" ? `Stationnement (${a.places ?? 1} pl.)` : a.type === "fosse" ? `Fosse septique ${a.volume ?? 3} m³` : a.type === "puisard" ? "Puisard" : a.type === "allee" ? "" : a.nom.split(" ")[0] === "Jardin" ? "Jardin" : a.type === "terrasse" ? "Terrasse" : a.nom;
    if (lib) s.push(texte(a.p, lib, tt * (a.type === "fosse" || a.type === "puisard" ? 0.75 : 0.9), "#3d3a36", 0, "middle", false, "#ffffff"));
  }
  // zone constructible (pointillés)
  const z = zoneConstructible(pp);
  if (z) s.push(`<polygon data-testid="zone-constructible" points="${pts(z.contour)}" fill="none" stroke="${C.accent}" stroke-width="${n3(tt * 0.1)}" stroke-dasharray="${n3(tt * 0.8)} ${n3(tt * 0.5)}"/>`);
  // limites (trait mixte) et clôture
  s.push(`<polygon points="${pts(pp.contour)}" fill="none" stroke="${C.traits}" stroke-width="${n3(tt * 0.12)}" stroke-dasharray="${n3(tt * 2.4)} ${n3(tt * 0.5)} ${n3(tt * 0.3)} ${n3(tt * 0.5)}"/>`);
  const cl = clotureSegments(projet);
  const tc = typeCloture(t.clotureMateriau);
  for (const m of cl.morceaux)
    s.push(`<line data-cloture="1" x1="${n3(m.a.x)}" y1="${n3(-m.a.y)}" x2="${n3(m.b.x)}" y2="${n3(-m.b.y)}" stroke="${tc.id === "grillage" ? "#6d7a72" : "#8b7d6b"}" stroke-width="${n3(Math.max(tc.epaisseur, tt * 0.12))}" ${tc.id === "grillage" ? `stroke-dasharray="${n3(tt * 0.3)} ${n3(tt * 0.2)}"` : ""}/>`);
  for (const o of cl.ouvertures) {
    const L = Math.hypot(o.b.x - o.a.x, o.b.y - o.a.y);
    s.push(`<line data-ouverture-cloture="${o.type}" x1="${n3(o.a.x)}" y1="${n3(-o.a.y)}" x2="${n3(o.b.x)}" y2="${n3(-o.b.y)}" stroke="#4a5560" stroke-width="${n3(tt * 0.18)}"/>`);
    // débattement ou sens de coulissement
    const n = o.limite.normale;
    const c = { x: (o.a.x + o.b.x) / 2 - n.x * tt * 1.2, y: (o.a.y + o.b.y) / 2 - n.y * tt * 1.2 };
    s.push(texte(c, o.type === "portail" ? `Portail ${f(L)} m` : "Portillon", tt * 0.8, "#2e3740", (Math.atan2(o.b.y - o.a.y, o.b.x - o.a.x) * 180) / Math.PI, "middle", true, "#ffffff"));
  }
  // longueurs des limites (à l'extérieur)
  for (const l of pp.limites) {
    const m = { x: (l.a.x + l.b.x) / 2 + l.normale.x * tt * 1.3, y: (l.a.y + l.b.y) / 2 + l.normale.y * tt * 1.3 };
    const ang = (Math.atan2(l.b.y - l.a.y, l.b.x - l.a.x) * 180) / Math.PI;
    s.push(texte(m, `${l.nom} : ${f(l.longueur)} m${l.type === "mitoyen" ? (l.enLimite ? " (en limite)" : " (mitoyen)") : ""}`, tt * 0.9, C.texte, ang, "middle", false, C.fond));
  }
  // bornes numérotées
  for (const b of pp.bornes) {
    s.push(`<circle data-borne="${esc(b.nom)}" cx="${n3(b.p.x)}" cy="${n3(-b.p.y)}" r="${n3(tt * 0.35)}" fill="#ffffff" stroke="#c0392b" stroke-width="${n3(tt * 0.12)}"/>`);
    // étiquette à l'extérieur de la parcelle
    const cx = pp.contour.reduce((s2, q) => s2 + q.x, 0) / pp.contour.length, cy = pp.contour.reduce((s2, q) => s2 + q.y, 0) / pp.contour.length;
    const d = Math.hypot(b.p.x - cx, b.p.y - cy) || 1;
    s.push(texte({ x: b.p.x + ((b.p.x - cx) / d) * tt * 1.3, y: b.p.y + ((b.p.y - cy) / d) * tt * 1.3 }, b.nom + (typeof b.z === "number" ? ` (${f(b.z)})` : ""), tt, "#c0392b", 0, "middle", true, C.fond));
  }
  s.push("</g>");
  return s.join("");
}

/** Calque des distances du bâtiment aux limites (au-dessus du bâtiment) */
export function dessinerDistances2D(projet: Projet, tt: number, C: CouleursParcelle): string {
  const b = bilanImplantation(projet);
  if (!b) return "";
  const polys = empriseBatiment(projet);
  if (!polys.length) return "";
  const s: string[] = [`<g data-calque="distances" pointer-events="none">`];
  for (const d of b.distances) {
    const l = d.limite;
    const u = { x: (l.b.x - l.a.x) / l.longueur, y: (l.b.y - l.a.y) / l.longueur };
    // sommet du bâtiment le plus proche de la limite, et son projeté
    let best: { p: Point; q: Point; d: number } | null = null;
    for (const poly of polys)
      for (const p of poly) {
        const t0 = Math.max(0, Math.min(l.longueur, (p.x - l.a.x) * u.x + (p.y - l.a.y) * u.y));
        const q = { x: l.a.x + u.x * t0, y: l.a.y + u.y * t0 };
        const dd = Math.hypot(p.x - q.x, p.y - q.y);
        if (!best || dd < best.d - 1e-6) best = { p, q, d: dd };
      }
    if (!best || best.d < 0.02) continue;
    const coul = d.ok ? "#2e7d4f" : "#d23c3c";
    s.push(`<line data-distance="${l.i}" x1="${n3(best.p.x)}" y1="${n3(-best.p.y)}" x2="${n3(best.q.x)}" y2="${n3(-best.q.y)}" stroke="${coul}" stroke-width="${n3(tt * 0.07)}" marker-start="url(#fl-dist)" marker-end="url(#fl-dist)"/>`);
    const m = { x: (best.p.x + best.q.x) / 2, y: (best.p.y + best.q.y) / 2 };
    const ang = (Math.atan2(best.q.y - best.p.y, best.q.x - best.p.x) * 180) / Math.PI;
    s.push(texte(m, `${f(d.distance)} m${d.ok ? "" : ` < ${f(d.recul)}`}`, tt * 0.95, coul, ang, "middle", true, C.fond));
  }
  s.push("</g>");
  return s.join("");
}
