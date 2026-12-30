/**
 * plan-v2.ts — éléments V2 du plan 2D : escaliers, trémies, garde-corps, luminaires, rampes,
 * flèches de pente, et calque fantôme du niveau inférieur.
 *
 * Même convention que plan-svg.ts : 1 unité SVG = 1 m, point (x, y) dessiné en (x, -y).
 */
import type { Famille, Point, Projet } from "../modele/schema";
import { typeLuminaire, typeGardeCorps } from "../catalogue/v2";
import { melanger } from "../catalogue";
import { geoEscalier, tousGardeCorps } from "../garde-corps";
import { tremiesDuNiveau } from "../escaliers";
import { calculerRampe, flechesDalles } from "../pentes";
import { niveauEnDessous } from "../niveaux";
import { rectangleSegment, pointDansPoly, distanceSegment } from "../geo/polygones";
import { couleurLumiere } from "../catalogue/v2";
import { dimensionsMobilier, formeMobilier } from "../catalogue";
import type { PalettePlan } from "./plan-svg";

const n = (v: number) => Number(v.toFixed(4));
const P = (p: Point) => `${n(p.x)},${n(-p.y)}`;
const poly = (pts: Point[]) => pts.map(P).join(" ");
const POLICE = "Inter, Segoe UI, Arial, sans-serif";
const fmt = (v: number, d = 2) => v.toFixed(d).replace(".", ",");

export type FamilleV2 = "escaliers" | "gardeCorps" | "luminaires" | "rampes";
export const FAMILLES_V2: FamilleV2[] = ["escaliers", "gardeCorps", "luminaires", "rampes"];
export const estFamilleV2 = (f: Famille): f is FamilleV2 => (FAMILLES_V2 as string[]).includes(f);

/** Cercle approché par un polygone */
const cercle = (c: Point, r: number, k = 16): Point[] => Array.from({ length: k }, (_, i) => ({ x: c.x + r * Math.cos((2 * Math.PI * i) / k), y: c.y + r * Math.sin((2 * Math.PI * i) / k) }));

/** Empreinte en plan d'un luminaire (cercle, ou rectangle pour les réglettes et rubans) */
export function empreinteLuminaire(l: Projet["luminaires"][number]): Point[] {
  const t = typeLuminaire(l.catalogueId);
  if (t.longueur) {
    const a = (l.rotation * Math.PI) / 180;
    const u = { x: Math.cos(a) * (t.longueur / 2), y: Math.sin(a) * (t.longueur / 2) };
    return rectangleSegment({ x: l.x - u.x, y: l.y - u.y }, { x: l.x + u.x, y: l.y + u.y }, Math.max(0.08, t.diametre), false);
  }
  return cercle({ x: l.x, y: l.y }, Math.max(0.12, t.diametre / 2));
}

/** Contours d'un élément V2 (sélection, survol) */
export function empreintesV2(projet: Projet, famille: FamilleV2, id: string): Point[][] {
  if (famille === "escaliers") {
    const e = projet.escaliers.find((x) => x.id === id);
    return e ? geoEscalier(projet, e).contour.map((p) => p.contour) : [];
  }
  if (famille === "gardeCorps") {
    const g = projet.gardeCorps.find((x) => x.id === id);
    if (!g) return [];
    const ep = Math.max(0.08, typeGardeCorps(g.catalogueId).epaisseur ?? 0.05);
    return g.points.slice(0, -1).map((a, i) => rectangleSegment(a, g.points[i + 1], ep, false));
  }
  if (famille === "luminaires") {
    const l = projet.luminaires.find((x) => x.id === id);
    return l ? [empreinteLuminaire(l)] : [];
  }
  const r = projet.rampes.find((x) => x.id === id);
  return r ? [rectangleSegment(r.debut, r.fin, r.largeur, false)] : [];
}

/** Élément V2 sous le point (luminaires d'abord, puis garde-corps, escaliers, rampes) */
export function toucherV2(projet: Projet, q: Point, tol: number): { famille: FamilleV2; id: string } | null {
  for (const l of projet.luminaires ?? []) if (pointDansPoly(q, { contour: empreinteLuminaire(l), trous: [] }) || Math.hypot(q.x - l.x, q.y - l.y) <= tol) return { famille: "luminaires", id: l.id };
  for (const g of projet.gardeCorps ?? []) for (let i = 0; i + 1 < g.points.length; i++) if (distanceSegment(q, g.points[i], g.points[i + 1]) <= tol + 0.05) return { famille: "gardeCorps", id: g.id };
  for (const e of projet.escaliers ?? []) if (geoEscalier(projet, e).contour.some((p) => pointDansPoly(q, p))) return { famille: "escaliers", id: e.id };
  for (const r of projet.rampes ?? []) if (pointDansPoly(q, { contour: rectangleSegment(r.debut, r.fin, r.largeur, false), trous: [] })) return { famille: "rampes", id: r.id };
  return null;
}

/** Flèche (trait + pointe) de a vers b */
function fleche(a: Point, b: Point, couleur: string, ep: number, pointe = 0.18): string {
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
  const g = { x: -u.y, y: u.x };
  const p1 = { x: b.x - u.x * pointe + g.x * pointe * 0.45, y: b.y - u.y * pointe + g.y * pointe * 0.45 };
  const p2 = { x: b.x - u.x * pointe - g.x * pointe * 0.45, y: b.y - u.y * pointe - g.y * pointe * 0.45 };
  return `<line x1="${n(a.x)}" y1="${n(-a.y)}" x2="${n(b.x)}" y2="${n(-b.y)}" stroke="${couleur}" stroke-width="${n(ep)}"/><polygon points="${poly([b, p1, p2])}" fill="${couleur}"/>`;
}

/** Flèche de pente avec sa valeur en % (plans, plan de toiture) */
export function flechePente(p: Point, dir: Point, pente: number, couleur: string, taille: number, longueur = 1.2): string {
  const a = { x: p.x - (dir.x * longueur) / 2, y: p.y - (dir.y * longueur) / 2 };
  const b = { x: p.x + (dir.x * longueur) / 2, y: p.y + (dir.y * longueur) / 2 };
  const ang = (Math.atan2(-dir.y, dir.x) * 180) / Math.PI;
  const lisible = ang > 90 || ang < -90 ? ang + 180 : ang;
  return `<g class="pente">${fleche(a, b, couleur, taille * 0.08, taille * 0.6)}<text x="${n(p.x)}" y="${n(-p.y - taille * 0.25)}" font-size="${n(taille * 0.8)}" text-anchor="middle" font-family="${POLICE}" fill="${couleur}" transform="rotate(${n(lisible)} ${n(p.x)} ${n(-p.y)})">${fmt(pente, pente < 10 ? 1 : 0)} %</text></g>`;
}

/** Calque fantôme : murs, pièces et poteaux du niveau inférieur, très estompés */
export function dessinerFantome(complet: Projet, niveauId: string, pal: PalettePlan): string {
  const bas = niveauEnDessous(complet, niveauId);
  if (!bas) return "";
  const c = melanger(pal.fond, pal.traits, 0.28);
  const parts: string[] = [`<g class="fantome" opacity="0.7" pointer-events="none">`];
  for (const pc of complet.pieces) if (pc.niveauId === bas.id) parts.push(`<polygon points="${poly(pc.contour)}" fill="none" stroke="${c}" stroke-width="0.012" stroke-dasharray="0.08 0.08"/>`);
  for (const m of complet.murs) if (m.niveauId === bas.id) parts.push(`<polygon points="${poly(rectangleSegment(m.debut, m.fin, m.epaisseur))}" fill="${melanger(pal.fond, pal.traits, 0.1)}" stroke="${c}" stroke-width="0.012"/>`);
  for (const m of complet.mobilier) {
    if (m.niveauId !== bas.id || !/poteau/.test(m.catalogueId)) continue;
    const d = dimensionsMobilier(m);
    void formeMobilier;
    parts.push(`<rect x="${n(m.x - d.largeur / 2)}" y="${n(-m.y - d.profondeur / 2)}" width="${n(d.largeur)}" height="${n(d.profondeur)}" fill="${c}"/>`);
  }
  parts.push(`</g>`);
  return parts.join("");
}

/**
 * Éléments V2 d'un niveau. `vue` = projet réduit au niveau (vueNiveau), `complet` = projet entier
 * (pour les trémies des escaliers du dessous et les garde-corps calculés).
 */
export function dessinerV2(vue: Projet, complet: Projet, niveauId: string, tailleTexte: number, pal: PalettePlan, o: { textesEscaliers?: boolean; pentes?: boolean } = {}): string {
  const parts: string[] = [];
  const trait = 0.015 * pal.epaisseur;
  const doux = melanger(pal.fond, pal.traits, 0.55);

  // trémies (ouvertures dans le plancher pour l'escalier du dessous) : croix et contour tireté
  for (const { geo } of tremiesDuNiveau(complet, niveauId)) {
    for (const t of geo.tremie) {
      const c = t.contour;
      parts.push(`<polygon points="${poly(c)}" fill="${pal.fond}" stroke="${pal.traits}" stroke-width="${n(trait * 1.4)}"/>`);
      // marches du dessous, vues par la trémie
      for (const m of geo.marches) parts.push(`<polygon points="${poly(m.pts)}" fill="none" stroke="${doux}" stroke-width="${n(trait * 0.6)}" stroke-dasharray="0.05 0.05"/>`);
      const xs = c.map((p) => p.x), ys = c.map((p) => p.y);
      const b = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
      parts.push(`<line x1="${n(b.x0)}" y1="${n(-b.y0)}" x2="${n(b.x1)}" y2="${n(-b.y1)}" stroke="${doux}" stroke-width="${n(trait)}"/><line x1="${n(b.x0)}" y1="${n(-b.y1)}" x2="${n(b.x1)}" y2="${n(-b.y0)}" stroke="${doux}" stroke-width="${n(trait)}"/>`);
      parts.push(`<text x="${n((b.x0 + b.x1) / 2)}" y="${n(-(b.y0 + b.y1) / 2 - tailleTexte * 0.3)}" font-size="${n(tailleTexte * 0.75)}" text-anchor="middle" font-family="${POLICE}" fill="${pal.texteDoux}" stroke="${pal.fond}" stroke-width="${n(tailleTexte * 0.15)}" paint-order="stroke">Trémie</text>`);
    }
    // flèche de l'arrivée
    const [a1, a2] = geo.arrivee;
    const f = geo.ligneFoulee;
    if (f.length >= 2) parts.push(fleche(f[f.length - 2], { x: (a1.x + a2.x) / 2, y: (a1.y + a2.y) / 2 }, pal.texteDoux, trait * 1.2, tailleTexte * 0.5));
  }

  // rampes : contour, paliers, flèche de montée et pente
  for (const r of vue.rampes ?? []) {
    const c = calculerRampe(complet, r);
    const avecPente = o.pentes !== false; // sinon la pente est écrite par le moteur de cotation
    parts.push(`<polygon points="${poly(rectangleSegment(r.debut, r.fin, r.largeur, false))}" fill="${melanger(pal.fond, "#c9b99a", 0.35)}" stroke="${pal.traits}" stroke-width="${n(trait)}"/>`);
    for (const p of c.paliers) parts.push(`<polygon points="${poly(rectangleSegment(p.a, p.b, r.largeur, false))}" fill="${melanger(pal.fond, pal.traits, 0.12)}" stroke="${pal.traits}" stroke-width="${n(trait * 0.7)}"/>`);
    const L = Math.hypot(r.fin.x - r.debut.x, r.fin.y - r.debut.y) || 1;
    const dir = r.zFin >= r.zDebut ? { x: (r.fin.x - r.debut.x) / L, y: (r.fin.y - r.debut.y) / L } : { x: (r.debut.x - r.fin.x) / L, y: (r.debut.y - r.fin.y) / L };
    // la flèche de pente indique le sens de la descente (comme l'écoulement)
    const m = { x: (r.debut.x + r.fin.x) / 2, y: (r.debut.y + r.fin.y) / 2 };
    if (avecPente) parts.push(flechePente(m, { x: -dir.x, y: -dir.y }, c.pente, c.avertissements.some((x) => x.startsWith("Pente")) ? "#c0392b" : pal.texte, tailleTexte, Math.min(L * 0.6, 2)));
  }

  // escaliers : marches, ligne de coupe, ligne de foulée avec départ (rond) et flèche
  for (const e of vue.escaliers ?? []) {
    const g = geoEscalier(complet, e);
    const coupe = 1.1; // plan coupé à environ 1,10 m
    const fond = melanger(pal.fond, "#d6cfc2", 0.5);
    for (const m of g.marches) {
      const dessus = m.z > coupe + 0.01;
      parts.push(`<polygon points="${poly(m.pts)}" fill="${dessus ? "none" : fond}" stroke="${dessus ? doux : pal.traits}" stroke-width="${n(trait * (dessus ? 0.7 : 1))}" ${dessus ? 'stroke-dasharray="0.06 0.05"' : ""}/>`);
    }
    if (g.noyau) parts.push(`<circle cx="${n(g.noyau.c.x)}" cy="${n(-g.noyau.c.y)}" r="${n(g.noyau.r)}" fill="${pal.traits}"/>`);
    // trait de coupe (zigzag) sur la première marche au-dessus de 1,10 m
    const mc = g.marches.find((m) => m.z > coupe);
    if (mc && mc.pts.length >= 4) {
      const [a, b, c2, d] = mc.pts;
      const p = { x: (a.x + d.x) / 2, y: (a.y + d.y) / 2 }, q = { x: (b.x + c2.x) / 2, y: (b.y + c2.y) / 2 };
      parts.push(`<line x1="${n(p.x)}" y1="${n(-p.y)}" x2="${n(q.x)}" y2="${n(-q.y)}" stroke="${pal.traits}" stroke-width="${n(trait * 1.5)}"/>`);
    }
    const f = g.ligneFoulee;
    if (f.length >= 2) {
      parts.push(`<polyline points="${poly(f.slice(0, -1))}" fill="none" stroke="${pal.texte}" stroke-width="${n(trait)}"/>`);
      parts.push(fleche(f[f.length - 2], f[f.length - 1], pal.texte, trait, tailleTexte * 0.5));
      parts.push(`<circle cx="${n(f[0].x)}" cy="${n(-f[0].y)}" r="${n(tailleTexte * 0.18)}" fill="${pal.fond}" stroke="${pal.texte}" stroke-width="${n(trait)}"/>`);
    }
    const c = g.marches[Math.floor(g.marches.length / 2)]?.pts;
    if (c && o.textesEscaliers !== false) {
      const m = c.reduce((s, q) => ({ x: s.x + q.x / c.length, y: s.y + q.y / c.length }), { x: 0, y: 0 });
      const ok = !g.avertissements.length;
      parts.push(`<text x="${n(m.x)}" y="${n(-m.y + tailleTexte * 1.4)}" font-size="${n(tailleTexte * 0.62)}" text-anchor="middle" font-family="${POLICE}" fill="${ok ? pal.texteDoux : "#c0392b"}" stroke="${pal.fond}" stroke-width="${n(tailleTexte * 0.12)}" paint-order="stroke">${g.nbContremarches} × ${fmt(g.hauteurMarche * 100, 1)} cm · g ${Math.round(g.giron * 100)}</text>`);
    }
  }

  // garde-corps (posés et calculés) : double trait épais, poteaux tous les 1,2 m
  for (const gc of tousGardeCorps(complet)) {
    if (gc.niveauId !== niveauId) continue;
    const t = typeGardeCorps(gc.catalogueId);
    const coul = t.couleur;
    const ep = Math.max(0.035, Math.min(0.15, t.epaisseur ?? 0.05));
    const pts = gc.points;
    const sel = !gc.auto ? `data-gc="${gc.id}"` : "";
    parts.push(`<polyline ${sel} points="${poly(pts)}" fill="none" stroke="${coul}" stroke-width="${n(ep)}" stroke-linecap="square" opacity="${gc.auto ? 0.8 : 1}"/>`);
    if (t.remplissage !== "plein") parts.push(`<polyline points="${poly(pts)}" fill="none" stroke="${pal.fond}" stroke-width="${n(ep * 0.35)}"/>`);
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      const k = Math.max(1, Math.round(L / 1.2));
      for (let j = 0; j <= k; j++) {
        const p = { x: a.x + ((b.x - a.x) * j) / k, y: a.y + ((b.y - a.y) * j) / k };
        parts.push(`<rect x="${n(p.x - ep * 0.7)}" y="${n(-p.y - ep * 0.7)}" width="${n(ep * 1.4)}" height="${n(ep * 1.4)}" fill="${coul}"/>`);
      }
    }
  }

  // flèches de pente des sols extérieurs (balcons, terrasses)
  if (o.pentes !== false) for (const f of flechesDalles(vue, niveauId)) parts.push(flechePente(f.p, f.dir, f.pente, pal.texteDoux, tailleTexte * 0.8, 0.9));

  // luminaires : symbole normalisé (cercle barré d'une croix), couleur de la lumière
  for (const l of vue.luminaires ?? []) {
    const t = typeLuminaire(l.catalogueId);
    const lum = couleurLumiere(l.temperature ?? t.temperature);
    if (t.longueur) {
      parts.push(`<polygon points="${poly(empreinteLuminaire(l))}" fill="${lum}" stroke="${pal.traits}" stroke-width="${n(trait)}"/>`);
      continue;
    }
    const r = Math.max(0.12, t.diametre / 2);
    const k = r * 0.7;
    parts.push(
      `<g data-lum="${l.id}"><circle cx="${n(l.x)}" cy="${n(-l.y)}" r="${n(r)}" fill="${t.exterieur ? melanger(lum, pal.traits, 0.35) : lum}" stroke="${pal.traits}" stroke-width="${n(trait)}"/>` +
        `<line x1="${n(l.x - k)}" y1="${n(-l.y - k)}" x2="${n(l.x + k)}" y2="${n(-l.y + k)}" stroke="${pal.traits}" stroke-width="${n(trait)}"/><line x1="${n(l.x - k)}" y1="${n(-l.y + k)}" x2="${n(l.x + k)}" y2="${n(-l.y - k)}" stroke="${pal.traits}" stroke-width="${n(trait)}"/></g>`,
    );
  }
  return parts.join("\n");
}
