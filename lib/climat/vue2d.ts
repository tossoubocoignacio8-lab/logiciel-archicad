/**
 * vue2d — DESSIN EN PLAN DES ANNEXES ET DES PROTECTIONS SOLAIRES (V1.9)
 * ======================================================================
 * Annexes : contour (pointillé si couvert : débord de la couverture), poteaux de la varangue, motif selon le
 * type (citerne ronde, panneaux solaires en lignes), nom au centre. Protections solaires des fenêtres :
 * brise-soleil (lames perpendiculaires au mur), claustra (trait épais), auvent (trait pointillé à l'avancée).
 * Le repère du SVG a l'axe y vers le bas : on écrit −y.
 */

import type { Projet } from "../modele/schema";
import { directionMur, pointSurMur } from "../modele/geometrie";
import { regles } from "../regles";
import { contourAnnexe, modeleAnnexe, nomAnnexe } from "./annexes";

const n = (v: number) => (Math.round(v * 1000) / 1000).toString();
const pts = (l: { x: number; y: number }[]) => l.map((p) => `${n(p.x)},${n(-p.y)}`).join(" ");
const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type PaletteAnnexes = { fond: string; traits: string; texte: string; police: string; epaisseur?: number };

/** Annexes du rez-de-chaussée */
export function dessinerAnnexes2D(projet: Projet, tailleTexte: number, pal: PaletteAnnexes): string {
  const res: string[] = [];
  const t = 0.015 * (pal.epaisseur ?? 1);
  for (const a of projet.annexes ?? []) {
    const m = modeleAnnexe(a.type);
    const c = contourAnnexe(a);
    res.push(`<g data-annexe="${echapper(a.id)}">`);
    res.push(`<polygon points="${pts(c)}" fill="${m.couleur}" fill-opacity="0.35" stroke="${pal.traits}" stroke-width="${n(t * 1.4)}"${m.couvert && a.type === "varangue" ? ` stroke-dasharray="0.18 0.1"` : ""}/>`);
    if (a.type === "varangue") {
      // poteaux aux angles et tous les 3 m environ le long du bord libre
      const [p0, p1, p2, p3] = c;
      const bordLibre = a.cote === "sud" || a.cote === "ouest" ? [p0, p1] : [p3, p2];
      const L = Math.hypot(bordLibre[1].x - bordLibre[0].x, bordLibre[1].y - bordLibre[0].y);
      const k = Math.max(1, Math.round(L / 3));
      for (let i = 0; i <= k; i++) {
        const q = { x: bordLibre[0].x + ((bordLibre[1].x - bordLibre[0].x) * i) / k, y: bordLibre[0].y + ((bordLibre[1].y - bordLibre[0].y) * i) / k };
        res.push(`<rect x="${n(q.x - 0.1)}" y="${n(-q.y - 0.1)}" width="0.2" height="0.2" fill="${pal.traits}"/>`);
      }
    } else if (a.type === "citerne" || a.type === "chateau-eau") {
      const r = Math.min(a.largeur, a.profondeur) / 2 - 0.1;
      res.push(`<circle cx="${n(a.x)}" cy="${n(-a.y)}" r="${n(r)}" fill="none" stroke="${pal.traits}" stroke-width="${n(t * 1.2)}"/>`);
    } else if (a.type === "panneaux-solaires") {
      for (let i = 1; i < 4; i++) {
        const u = i / 4;
        const q0 = { x: c[0].x + (c[3].x - c[0].x) * u, y: c[0].y + (c[3].y - c[0].y) * u };
        const q1 = { x: c[1].x + (c[2].x - c[1].x) * u, y: c[1].y + (c[2].y - c[1].y) * u };
        res.push(`<line x1="${n(q0.x)}" y1="${n(-q0.y)}" x2="${n(q1.x)}" y2="${n(-q1.y)}" stroke="${pal.traits}" stroke-width="${n(t)}"/>`);
      }
    } else if (a.type === "patio") {
      // V1.10 : patio — bande plantée et arbuste
      const r = Math.min(1, Math.min(a.largeur, a.profondeur) / 4);
      res.push(`<circle cx="${n(a.x)}" cy="${n(-a.y)}" r="${n(r)}" fill="#7fa45a" fill-opacity="0.45" stroke="${pal.traits}" stroke-width="${n(t)}" stroke-dasharray="0.12 0.08"/>`);
    } else if (a.type === "aire-lavage") {
      res.push(`<line x1="${n(c[0].x)}" y1="${n(-c[0].y)}" x2="${n(c[2].x)}" y2="${n(-c[2].y)}" stroke="${pal.traits}" stroke-width="${n(t)}" stroke-dasharray="0.1 0.08"/>`);
    }
    const taille = Math.min(tailleTexte * 0.85, Math.max(0.12, Math.min(a.largeur, a.profondeur) / 4));
    res.push(
      `<text x="${n(a.x)}" y="${n(-a.y + taille * 0.35)}" font-size="${n(taille)}" text-anchor="middle" font-family="${pal.police}" fill="${pal.texte}" stroke="${pal.fond}" stroke-width="${n(taille * 0.2)}" paint-order="stroke">${echapper(nomAnnexe(a).replace(/\s*\(.*\)/, ""))}</text>`,
    );
    res.push(`</g>`);
  }
  return res.join("");
}

/** Brise-soleil, claustras et auvents devant les fenêtres (côté extérieur) */
export function dessinerParesSoleil2D(projet: Projet, niveauId: string, pal: PaletteAnnexes, exterieur: (murId: string, position: number) => 1 | -1 | 0): string {
  const res: string[] = [];
  const t = 0.015 * (pal.epaisseur ?? 1);
  const murs = new Map(projet.murs.map((m) => [m.id, m]));
  const av = regles(projet).climat.profondeurAuvent;
  for (const f of projet.fenetres) {
    if (!f.pareSoleil) continue;
    const mur = murs.get(f.murId);
    if (!mur || mur.niveauId !== niveauId) continue;
    const s = exterieur(mur.id, f.position);
    if (!s) continue;
    const u = directionMur(mur);
    const nrm = { x: -u.y * s, y: u.x * s };
    const e2 = mur.epaisseur / 2;
    const p = (d: number, o: number) => {
      const c = pointSurMur(mur, f.position + d);
      return { x: c.x + nrm.x * o, y: c.y + nrm.y * o };
    };
    const l2 = f.largeur / 2 + 0.05;
    if (f.pareSoleil === "brise-soleil") {
      for (let d = -l2; d <= l2 + 1e-6; d += Math.max(0.15, f.largeur / 6)) {
        const a = p(d, e2 + 0.03), b = p(d, e2 + 0.35);
        res.push(`<line x1="${n(a.x)}" y1="${n(-a.y)}" x2="${n(b.x)}" y2="${n(-b.y)}" stroke="${pal.traits}" stroke-width="${n(t * 1.6)}"/>`);
      }
    } else if (f.pareSoleil === "claustra") {
      const a = p(-l2, e2 + 0.12), b = p(l2, e2 + 0.12);
      res.push(`<line x1="${n(a.x)}" y1="${n(-a.y)}" x2="${n(b.x)}" y2="${n(-b.y)}" stroke="${pal.traits}" stroke-width="${n(t * 5)}" stroke-dasharray="0.06 0.04"/>`);
    } else {
      const a = p(-l2 - 0.1, e2 + av), b = p(l2 + 0.1, e2 + av), a0 = p(-l2 - 0.1, e2), b0 = p(l2 + 0.1, e2);
      res.push(`<polyline points="${pts([a0, a, b, b0])}" fill="none" stroke="${pal.traits}" stroke-width="${n(t)}" stroke-dasharray="0.12 0.08"/>`);
    }
  }
  return res.join("");
}
