/**
 * plan-svg.ts — dessine le plan 2D (vue de dessus) au format SVG
 *
 * Le même dessin sert :
 *   - dans l'éditeur (on y ajoute la grille, la sélection, les poignées...) ;
 *   - pour l'export SVG / PNG (on y ajoute un cartouche, une échelle, le nord).
 *
 * Unités : 1 unité SVG = 1 mètre. Attention : en SVG l'axe vertical descend,
 * alors que notre axe Y (nord) monte. On dessine donc chaque point en (x, -y).
 */

import type { Projet } from "../modele/schema";
import {
  centrePolygone,
  directionMur,
  formatM,
  morceauxDeMur,
  ouverturesDuMur,
  pointSurMur,
  surfacePolygone,
} from "../modele/geometrie";
import { COULEURS_PIECES } from "./couleurs";

/** Protège un texte pour l'insérer dans du SVG/HTML */
export function echapper(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const n = (v: number) => Number(v.toFixed(4)); // nombres courts dans le SVG

/** Point du plan → coordonnées SVG */
const P = (x: number, y: number) => `${n(x)},${n(-y)}`;

/**
 * Dessine le contenu du plan (sans balise <svg>).
 * `tailleTexte` : hauteur des textes en mètres (à adapter au zoom).
 */
export function dessinerPlan(projet: Projet, tailleTexte = 0.28): string {
  const parties: string[] = [];

  // 1. Dalles (fond gris très clair)
  for (const d of projet.dalles) {
    parties.push(
      `<polygon points="${d.contour.map((p) => P(p.x, p.y)).join(" ")}" fill="#f3f3f1" stroke="#c8c8c4" stroke-width="0.02" stroke-dasharray="0.15 0.1"/>`,
    );
  }

  // 2. Pièces (fond coloré)
  projet.pieces.forEach((piece, i) => {
    parties.push(
      `<polygon points="${piece.contour.map((p) => P(p.x, p.y)).join(" ")}" fill="${COULEURS_PIECES[i % COULEURS_PIECES.length]}" stroke="none"/>`,
    );
  });

  // 3. Murs : on dessine uniquement les parties pleines sur toute la hauteur
  for (const mur of projet.murs) {
    const u = directionMur(mur);
    const nx = -u.y * (mur.epaisseur / 2);
    const ny = u.x * (mur.epaisseur / 2);
    for (const m of morceauxDeMur(projet, mur)) {
      if (m.bas > 0.001 || m.haut < mur.hauteur - 0.001) continue;
      const a = pointSurMur(mur, m.debut);
      const b = pointSurMur(mur, m.fin);
      parties.push(
        `<polygon points="${P(a.x + nx, a.y + ny)} ${P(b.x + nx, b.y + ny)} ${P(b.x - nx, b.y - ny)} ${P(a.x - nx, a.y - ny)}" fill="#2f3439"/>`,
      );
    }

    // 4. Portes et fenêtres de ce mur
    for (const o of ouverturesDuMur(projet, mur.id)) {
      const a = pointSurMur(mur, o.position - o.largeur / 2);
      const b = pointSurMur(mur, o.position + o.largeur / 2);
      if (o.type === "fenetre") {
        // cadre + double trait du vitrage
        parties.push(
          `<polygon points="${P(a.x + nx, a.y + ny)} ${P(b.x + nx, b.y + ny)} ${P(b.x - nx, b.y - ny)} ${P(a.x - nx, a.y - ny)}" fill="#ffffff" stroke="#2f3439" stroke-width="0.02"/>`,
          `<line x1="${n(a.x + nx * 0.25)}" y1="${n(-(a.y + ny * 0.25))}" x2="${n(b.x + nx * 0.25)}" y2="${n(-(b.y + ny * 0.25))}" stroke="#3b82c4" stroke-width="0.025"/>`,
          `<line x1="${n(a.x - nx * 0.25)}" y1="${n(-(a.y - ny * 0.25))}" x2="${n(b.x - nx * 0.25)}" y2="${n(-(b.y - ny * 0.25))}" stroke="#3b82c4" stroke-width="0.025"/>`,
        );
      } else {
        // vantail ouvert à 90° + arc de débattement, du côté gauche du mur
        const l = o.largeur;
        const ux = u.x;
        const uy = u.y;
        const gx = -uy; // normale gauche (unité)
        const gy = ux;
        const pivot = { x: a.x + gx * (mur.epaisseur / 2), y: a.y + gy * (mur.epaisseur / 2) };
        const bout = { x: pivot.x + gx * l, y: pivot.y + gy * l };
        const arrivee = { x: pivot.x + ux * l, y: pivot.y + uy * l };
        parties.push(
          `<polygon points="${P(a.x + nx, a.y + ny)} ${P(b.x + nx, b.y + ny)} ${P(b.x - nx, b.y - ny)} ${P(a.x - nx, a.y - ny)}" fill="#ffffff"/>`,
          `<line x1="${n(pivot.x)}" y1="${n(-pivot.y)}" x2="${n(bout.x)}" y2="${n(-bout.y)}" stroke="#8a5a2b" stroke-width="0.04"/>`,
          // L'arc va du bout du vantail au point d'arrivée (sens horaire à l'écran car Y est inversé)
          `<path d="M ${P(bout.x, bout.y)} A ${n(l)} ${n(l)} 0 0 1 ${P(arrivee.x, arrivee.y)}" fill="none" stroke="#8a5a2b" stroke-width="0.015" stroke-dasharray="0.06 0.05"/>`,
        );
      }
    }
  }

  // 5. Noms et surfaces des pièces
  for (const piece of projet.pieces) {
    const c = centrePolygone(piece.contour);
    const s = surfacePolygone(piece.contour);
    parties.push(
      `<text x="${n(c.x)}" y="${n(-c.y)}" font-size="${n(tailleTexte)}" text-anchor="middle" font-family="Inter, Segoe UI, Arial, sans-serif" font-weight="600" fill="#1e2a36">${echapper(piece.nom)}</text>`,
      `<text x="${n(c.x)}" y="${n(-c.y + tailleTexte * 1.2)}" font-size="${n(tailleTexte * 0.85)}" text-anchor="middle" font-family="Inter, Segoe UI, Arial, sans-serif" fill="#4b5a69">${formatM(s, 1)} m²</text>`,
    );
  }

  return parties.join("\n");
}

/** Plan complet prêt à télécharger (fond blanc, titre, échelle graphique, nord) */
export function planSVGExport(projet: Projet): { svg: string; largeur: number; hauteur: number } {
  const pts = [
    ...projet.murs.flatMap((m) => [m.debut, m.fin]),
    ...projet.dalles.flatMap((d) => d.contour),
    ...projet.pieces.flatMap((p) => p.contour),
  ];
  const minX = pts.length ? Math.min(...pts.map((p) => p.x)) : 0;
  const maxX = pts.length ? Math.max(...pts.map((p) => p.x)) : 10;
  const minY = pts.length ? Math.min(...pts.map((p) => p.y)) : 0;
  const maxY = pts.length ? Math.max(...pts.map((p) => p.y)) : 10;
  const marge = 1.5;
  const x0 = minX - marge;
  const y0 = -maxY - marge - 1; // place pour le titre en haut
  const L = maxX - minX + 2 * marge;
  const H = maxY - minY + 2 * marge + 2;

  const surface = projet.pieces.reduce((s, p) => s + surfacePolygone(p.contour), 0);
  const titreY = y0 + 0.8;
  const basY = -minY + marge * 0.6;
  const contenu = `
<rect x="${n(x0)}" y="${n(y0)}" width="${n(L)}" height="${n(H)}" fill="#ffffff"/>
<text x="${n(x0 + 0.5)}" y="${n(titreY)}" font-size="0.45" font-family="Inter, Segoe UI, Arial, sans-serif" font-weight="700" fill="#1e2a36">${echapper(projet.nom)}</text>
<text x="${n(x0 + 0.5)}" y="${n(titreY + 0.45)}" font-size="0.24" font-family="Inter, Segoe UI, Arial, sans-serif" fill="#4b5a69">Plan du ${echapper(projet.niveaux[0]?.nom ?? "niveau")} · surface des pièces ${formatM(surface, 1)} m² · Ossature</text>
${dessinerPlan(projet)}
<g transform="translate(${n(minX)},${n(basY)})">
  <rect x="0" y="0" width="1" height="0.12" fill="#1e2a36"/><rect x="1" y="0" width="1" height="0.12" fill="#ffffff" stroke="#1e2a36" stroke-width="0.02"/>
  <rect x="2" y="0" width="1" height="0.12" fill="#1e2a36"/><rect x="3" y="0" width="1" height="0.12" fill="#ffffff" stroke="#1e2a36" stroke-width="0.02"/>
  <text x="0" y="0.42" font-size="0.2" font-family="Arial, sans-serif" fill="#1e2a36">0</text>
  <text x="4" y="0.42" font-size="0.2" font-family="Arial, sans-serif" fill="#1e2a36" text-anchor="middle">4 m</text>
</g>
<g transform="translate(${n(maxX + marge * 0.5)},${n(y0 + 1.1)})">
  <path d="M 0 -0.45 L 0.18 0.2 L 0 0.08 L -0.18 0.2 Z" fill="#1e2a36"/>
  <text x="0" y="0.5" font-size="0.24" font-family="Arial, sans-serif" font-weight="700" text-anchor="middle" fill="#1e2a36">N</text>
</g>`;
  const pxParMetre = 50;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(x0)} ${n(y0)} ${n(L)} ${n(H)}" width="${Math.round(L * pxParMetre)}" height="${Math.round(H * pxParMetre)}">${contenu}
</svg>`;
  return { svg, largeur: L * pxParMetre, hauteur: H * pxParMetre };
}
