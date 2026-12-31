/**
 * plan-svg.ts — dessine le plan 2D (vue de dessus) au format SVG
 *
 * Le même dessin sert :
 *   - dans l'éditeur (on y ajoute la grille, la sélection, les poignées...) ;
 *   - pour l'export SVG / PNG (on y ajoute un cartouche, une échelle, le nord) ;
 *   - pour l'aperçu de la page « Personnaliser mon espace ».
 *
 * Unités : 1 unité SVG = 1 mètre. Attention : en SVG l'axe vertical descend,
 * alors que notre axe Y (nord) monte. On dessine donc chaque point en (x, -y).
 *
 * Symboles d'architecte : murs en couches (structure pochée, isolant hachuré),
 * portes avec débattement selon leur fonctionnement, fenêtres selon leur type,
 * meubles vus de dessus, objets en hauteur (luminaires...) en pointillés.
 */

import { niveauRDC } from "../niveaux";
import { piecesDeChaqueCote } from "../verification/outils";
import { dessinerAnnexes2D, dessinerParesSoleil2D } from "../climat/vue2d";
import type { Mur, Point, Projet } from "../modele/schema";
import {
  centrePolygone,
  coteExterieur,
  directionMur,
  formatM,
  morceauxDeMur,
  ouverturesDuMur,
  pointSurMur,
  surfacePolygone,
} from "../modele/geometrie";
import { repereDe } from "./mesures";
import { coterPlan, type Familles } from "../cotation";
import { cotesEnSvg } from "../cotation/rendu";
import { COTES_ECRAN_DEFAUT } from "../espace/themes";
import { dessinerFantome, dessinerV2 } from "./plan-v2";
import { niveauActif } from "../niveaux";
import {
  coinsSolide,
  couchesDuMur,
  dimensionsMobilier,
  formeMobilier,
  localVersPlan,
  melanger,
  revetementMural,
  trouverSol,
  typeFenetre,
  typePorte,
} from "../catalogue";

/** Couleurs du dessin (elles suivent le thème de l'espace de travail) */
export type PalettePlan = {
  fond: string; // fond du plan
  traits: string; // murs et traits
  texte: string; // noms des pièces
  texteDoux: string; // surfaces
  vitrage: string; // trait des vitrages
  epaisseur: number; // multiplicateur de l'épaisseur des traits (1 = normal)
  policeCotes: string; // police des surfaces et cotes
};

/** Palette « papier » : utilisée pour les exports (fond blanc, traits sombres) */
export const PALETTE_PAPIER: PalettePlan = {
  fond: "#ffffff",
  traits: "#2f3439",
  texte: "#1e2a36",
  texteDoux: "#4b5a69",
  vitrage: "#3b82c4",
  epaisseur: 1,
  policeCotes: "Inter, Segoe UI, Arial, sans-serif",
};

const POLICE = "Inter, Segoe UI, Arial, sans-serif";

/** Protège un texte pour l'insérer dans du SVG/HTML */
export function echapper(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const n = (v: number) => Number(v.toFixed(4)); // nombres courts dans le SVG
/** Point du plan → coordonnées SVG */
const P = (p: Point) => `${n(p.x)},${n(-p.y)}`;
const poly = (pts: Point[]) => pts.map(P).join(" ");

/** Bande le long d'un mur : de d1 à d2 (le long de l'axe), de o1 à o2 (décalage vers la GAUCHE) */
function bande(mur: Mur, d1: number, d2: number, o1: number, o2: number): Point[] {
  const u = directionMur(mur);
  const g = { x: -u.y, y: u.x };
  const a = pointSurMur(mur, d1);
  const b = pointSurMur(mur, d2);
  const dec = (p: Point, o: number) => ({ x: p.x + g.x * o, y: p.y + g.y * o });
  return [dec(a, o1), dec(b, o1), dec(b, o2), dec(a, o2)];
}

/** Point le long d'un mur, décalé de `o` vers la gauche */
function pointDecale(mur: Mur, d: number, o: number): Point {
  const u = directionMur(mur);
  const p = pointSurMur(mur, d);
  return { x: p.x - u.y * o, y: p.y + u.x * o };
}

const ligne = (a: Point, b: Point, couleur: string, largeur: number, extra = "") =>
  `<line x1="${n(a.x)}" y1="${n(-a.y)}" x2="${n(b.x)}" y2="${n(-b.y)}" stroke="${couleur}" stroke-width="${n(largeur)}"${extra}/>`;

/** Motifs (hachures, carrelage, lames) : <defs> à placer en tête du dessin */
function motifs(projet: Projet, pal: PalettePlan): string {
  const defs: string[] = [];
  const t = 0.012 * pal.epaisseur;
  defs.push(
    `<pattern id="pl-isolant" width="0.08" height="0.08" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="0.08" height="0.08" fill="${pal.fond}"/><line x1="0" y1="0" x2="0" y2="0.08" stroke="${pal.traits}" stroke-width="${n(t)}"/></pattern>`,
  );
  const vus = new Set<string>();
  for (const piece of projet.pieces) {
    const sol = trouverSol(piece.materiauSol);
    if (!sol || vus.has(sol.id)) continue;
    vus.add(sol.id);
    const trait = melanger(sol.couleur, pal.traits, 0.45);
    const [fx, fy] = sol.format ?? [0.5, 0.5];
    const id = `pl-sol-${sol.id}`;
    if (sol.motif === "carreaux" || sol.motif === "dalles") {
      defs.push(`<pattern id="${id}" width="${fx}" height="${fy}" patternUnits="userSpaceOnUse"><path d="M ${fx} 0 L 0 0 0 ${fy}" fill="none" stroke="${trait}" stroke-width="${n(t * 0.8)}"/></pattern>`);
    } else if (sol.motif === "lames") {
      // lames décalées d'une demi-longueur une rangée sur deux
      defs.push(
        `<pattern id="${id}" width="${fy}" height="${n(2 * fx)}" patternUnits="userSpaceOnUse"><path d="M 0 0 H ${fy} M 0 ${fx} H ${fy} M 0 0 V ${fx} M ${n(fy / 2)} ${fx} V ${n(2 * fx)}" fill="none" stroke="${trait}" stroke-width="${n(t * 0.7)}"/></pattern>`,
      );
    } else if (sol.motif === "terrazzo") {
      defs.push(
        `<pattern id="${id}" width="0.3" height="0.3" patternUnits="userSpaceOnUse"><circle cx="0.05" cy="0.07" r="0.012" fill="${trait}"/><circle cx="0.2" cy="0.14" r="0.009" fill="${trait}"/><circle cx="0.12" cy="0.25" r="0.015" fill="${trait}"/><circle cx="0.27" cy="0.27" r="0.008" fill="${trait}"/></pattern>`,
      );
    }
  }
  return `<defs>${defs.join("")}</defs>`;
}

/**
 * Dessine le contenu du plan (sans balise <svg>).
 * `tailleTexte` : hauteur des textes en mètres (à adapter au zoom).
 */
export function dessinerPlan(projet: Projet, tailleTexte = 0.28, pal: PalettePlan = PALETTE_PAPIER, options: { complet?: Projet; fantome?: boolean; cotation?: Partial<Record<"surfaces" | "escaliers" | "pentes" | "manuelles", boolean>> } = {}): string {
  // familles écrites par le moteur de cotation (lib/cotation) : le plan ne les dessine pas une seconde fois
  const parCotation = options.cotation ?? {};
  const parties: string[] = [motifs(projet, pal)];
  const complet = options.complet ?? projet;
  const niveauId = niveauActif(projet).id;
  // calque fantôme du niveau inférieur (alignement des murs et poteaux)
  if (options.fantome) parties.push(dessinerFantome(complet, niveauId, pal));
  const ep = pal.epaisseur;
  const trait = 0.015 * ep; // trait fin standard

  // 1. Dalles (fond très légèrement teinté)
  for (const d of projet.dalles) {
    parties.push(
      `<polygon points="${poly(d.contour)}" fill="${melanger(pal.fond, pal.traits, 0.06)}" stroke="${melanger(pal.fond, pal.traits, 0.35)}" stroke-width="${n(trait * 1.3)}" stroke-dasharray="0.15 0.1"/>`,
    );
  }

  // 2. Pièces : couleur du revêtement de sol + motif (carrelage, lames...)
  for (const piece of projet.pieces) {
    const sol = trouverSol(piece.materiauSol);
    const couleur = sol?.couleur ?? "#d9d2c3";
    parties.push(`<polygon points="${poly(piece.contour)}" fill="${melanger(pal.fond, couleur, 0.42)}" stroke="none"/>`);
    if (sol && sol.motif !== "uni") {
      parties.push(`<polygon points="${poly(piece.contour)}" fill="url(#pl-sol-${sol.id})" fill-opacity="0.55" stroke="none"/>`);
    }
  }

  // 3. Meubles « bas » (sous les murs) puis les murs, puis les objets en hauteur
  const meublesHauts = projet.mobilier.filter((m) => dimensionsMobilier(m).altitude >= 1.6);
  const meublesBas = projet.mobilier
    .filter((m) => dimensionsMobilier(m).altitude < 1.6)
    .sort((a, b) => dimensionsMobilier(a).hauteur - dimensionsMobilier(b).hauteur); // tapis d'abord
  for (const m of meublesBas) parties.push(dessinerMeuble(m, pal, false));

  // 4. Murs (parties pleines sur toute la hauteur), en couches
  for (const mur of projet.murs) {
    const e2 = mur.epaisseur / 2;
    const couches = couchesDuMur(mur);
    for (const morceau of morceauxDeMur(projet, mur)) {
      if (morceau.bas > 0.001 || morceau.haut < mur.hauteur - 0.001) continue;
      let o = -e2; // on part de la face droite
      for (const c of couches) {
        const pts = bande(mur, morceau.debut, morceau.fin, o, o + c.epaisseur);
        o += c.epaisseur;
        let fill = pal.traits;
        if (couches.length > 1) {
          if (c.fonction === "isolant") fill = "url(#pl-isolant)";
          else if (c.fonction === "air") fill = pal.fond;
          else if (c.fonction === "parement") fill = melanger(pal.traits, pal.fond, 0.3);
          else if (c.fonction === "enduit" || c.fonction === "finition") fill = melanger(pal.traits, pal.fond, 0.55);
        }
        parties.push(`<polygon points="${poly(pts)}" fill="${fill}"/>`);
      }
      parties.push(`<polygon points="${poly(bande(mur, morceau.debut, morceau.fin, -e2, e2))}" fill="none" stroke="${pal.traits}" stroke-width="${n(trait)}"/>`);
      // Revêtements muraux : un liseré coloré sur la face
      for (const [face, rev] of [["gauche", mur.revetementGauche], ["droite", mur.revetementDroite]] as const) {
        if (!rev) continue;
        const couleur = rev.couleur ?? revetementMural(rev.id)?.couleur ?? "#cccccc";
        const s = face === "gauche" ? 1 : -1;
        const pts = bande(mur, morceau.debut, morceau.fin, s * e2, s * (e2 + 0.035));
        parties.push(`<polygon points="${poly(pts)}" fill="${couleur}" stroke="${pal.traits}" stroke-width="${n(trait * 0.5)}"/>`);
      }
    }

    // 5. Portes et fenêtres de ce mur
    const ext = coteExterieur(projet, mur);
    const sInt = ext === "droite" ? 1 : -1; // côté intérieur (vers la gauche = +1)
    for (const o of ouverturesDuMur(projet, mur.id)) {
      const d1 = o.position - o.largeur / 2;
      const d2 = o.position + o.largeur / 2;
      // l'embrasure : on efface le mur
      parties.push(`<polygon points="${poly(bande(mur, d1, d2, -e2, e2))}" fill="${pal.fond}"/>`);
      if (o.type === "fenetre") parties.push(...symboleFenetre(mur, o, d1, d2, sInt, pal));
      else parties.push(...symbolePorte(mur, o, d1, d2, sInt, pal));
    }
  }

  // 6. Objets en hauteur (luminaires...) en pointillés, au-dessus de tout
  for (const m of meublesHauts) parties.push(dessinerMeuble(m, pal, true));

  // 6 bis. Éléments V2 : trémies, rampes, escaliers, garde-corps, flèches de pente, luminaires
  parties.push(dessinerV2(projet, complet, niveauId, tailleTexte, pal, { textesEscaliers: !parCotation.escaliers, pentes: !parCotation.pentes }));

  // 6 ter. V1.9 : annexes extérieures (au rez-de-chaussée) et protections solaires des fenêtres
  if (complet.annexes?.length && niveauId === niveauRDC(complet).id) parties.push(dessinerAnnexes2D(complet, tailleTexte, { fond: pal.fond, traits: pal.traits, texte: pal.texte, police: POLICE, epaisseur: ep }));
  if (projet.fenetres.some((f) => f.pareSoleil))
    parties.push(
      dessinerParesSoleil2D(projet, niveauId, { fond: pal.fond, traits: pal.traits, texte: pal.texte, police: POLICE, epaisseur: ep }, (murId, pos) => {
        const mur = projet.murs.find((m) => m.id === murId);
        if (!mur) return 0;
        const c = piecesDeChaqueCote(projet, mur, pos);
        return c.gauche && !c.droite ? -1 : c.droite && !c.gauche ? 1 : 0;
      }),
    );

  // 7. Noms et surfaces des pièces (avec un halo pour rester lisibles sur les meubles)
  for (const piece of projet.pieces) {
    const c = centrePolygone(piece.contour);
    const s = surfacePolygone(piece.contour);
    const halo = `stroke="${pal.fond}" stroke-width="${n(tailleTexte * 0.22)}" stroke-linejoin="round" paint-order="stroke"`;
    parties.push(
      `<text x="${n(c.x)}" y="${n(-c.y)}" font-size="${n(tailleTexte)}" text-anchor="middle" font-family="${POLICE}" font-weight="600" fill="${pal.texte}" ${halo}>${echapper(piece.nom)}</text>`,
    );
    if (!parCotation.surfaces) parties.push(
      `<text x="${n(c.x)}" y="${n(-c.y + tailleTexte * 1.2)}" font-size="${n(tailleTexte * 0.85)}" text-anchor="middle" font-family="${echapper(pal.policeCotes)}" fill="${pal.texteDoux}" ${halo}>${formatM(s, 1)} m²</text>`,
    );
  }

  // 8. Cotes et textes libres (outils Cotation et Texte)
  if (!parCotation.manuelles) for (const c of projet.cotes ?? []) parties.push(dessinerCote(c, tailleTexte, pal));
  for (const t of projet.textes ?? []) {
    parties.push(
      `<text x="${n(t.position.x)}" y="${n(-t.position.y)}" font-size="${n(t.taille)}" font-family="${POLICE}" fill="${pal.texte}" data-texte="${echapper(t.id)}">${echapper(t.texte)}</text>`,
    );
  }

  return parties.join("\n");
}

/** Une cote : ligne décalée, petits traits obliques aux extrémités et longueur au milieu */
function dessinerCote(c: { debut: Point; fin: Point; decalage: number }, tailleTexte: number, pal: PalettePlan): string {
  const L = Math.hypot(c.fin.x - c.debut.x, c.fin.y - c.debut.y);
  if (L < 1e-6) return "";
  const ux = (c.fin.x - c.debut.x) / L;
  const uy = (c.fin.y - c.debut.y) / L;
  const nx = -uy * c.decalage;
  const ny = ux * c.decalage;
  const a = { x: c.debut.x + nx, y: c.debut.y + ny };
  const b = { x: c.fin.x + nx, y: c.fin.y + ny };
  const t = 0.01 * pal.epaisseur;
  const dx = (ux - uy) * 0.06; // trait oblique à 45° (direction u + normale)
  const dy = (uy + ux) * 0.06;
  const tic = (p: Point) => `<line x1="${n(p.x - dx)}" y1="${n(-(p.y - dy))}" x2="${n(p.x + dx)}" y2="${n(-(p.y + dy))}" stroke="${pal.traits}" stroke-width="${n(t * 1.6)}"/>`;
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  let angle = (-Math.atan2(uy, ux) * 180) / Math.PI;
  if (angle > 90 || angle < -90) angle += 180;
  return [
    `<line x1="${n(c.debut.x)}" y1="${n(-c.debut.y)}" x2="${n(a.x)}" y2="${n(-a.y)}" stroke="${pal.traits}" stroke-width="${n(t * 0.6)}"/>`,
    `<line x1="${n(c.fin.x)}" y1="${n(-c.fin.y)}" x2="${n(b.x)}" y2="${n(-b.y)}" stroke="${pal.traits}" stroke-width="${n(t * 0.6)}"/>`,
    `<line x1="${n(a.x)}" y1="${n(-a.y)}" x2="${n(b.x)}" y2="${n(-b.y)}" stroke="${pal.traits}" stroke-width="${n(t)}"/>`,
    tic(a),
    tic(b),
    `<text x="${n(m.x + nx * 0.25)}" y="${n(-(m.y + ny * 0.25))}" font-size="${n(tailleTexte * 0.85)}" text-anchor="middle" font-family="${echapper(pal.policeCotes)}" fill="${pal.texte}" transform="rotate(${n(angle)} ${n(m.x + nx * 0.25)} ${n(-(m.y + ny * 0.25))})">${formatM(L)}</text>`,
  ].join("");
}

/** Symbole d'une porte selon son fonctionnement (battant, coulissant, garage...) */
function symbolePorte(mur: Mur, o: { largeur: number; hauteur: number; typeId?: string }, d1: number, d2: number, s: number, pal: PalettePlan): string[] {
  const type = typePorte(o.typeId);
  const f = type?.fonctionnement ?? "battant";
  const e2 = mur.epaisseur / 2;
  const l = o.largeur;
  const couleur = melanger(pal.traits, "#8a5a2b", pal.fond === "#ffffff" ? 0.75 : 0.35);
  const t = 0.015 * pal.epaisseur;
  const res: string[] = [];
  const pointille = `stroke-dasharray="0.06 0.05" fill="none"`;
  // trait de seuil
  res.push(ligne(pointDecale(mur, d1, s * e2), pointDecale(mur, d2, s * e2), pal.traits, t * 0.6));
  if (f === "battant" || f === "double-battant") {
    const vantaux = f === "battant" ? [{ pivot: d1, sens: 1, l }] : [{ pivot: d1, sens: 1, l: l / 2 }, { pivot: d2, sens: -1, l: l / 2 }];
    for (const v of vantaux) {
      const pivot = pointDecale(mur, v.pivot, s * e2);
      const bout = pointDecale(mur, v.pivot, s * (e2 + v.l));
      const arrivee = pointDecale(mur, v.pivot + v.sens * v.l, s * e2);
      res.push(ligne(pivot, bout, couleur, t * 2.6));
      // l'arc : sens de balayage selon le côté et le sens du vantail (Y inversé en SVG)
      const balayage = s * v.sens > 0 ? 1 : 0;
      res.push(`<path d="M ${P(bout)} A ${n(v.l)} ${n(v.l)} 0 0 ${balayage} ${P(arrivee)}" stroke="${couleur}" stroke-width="${n(t)}" ${pointille}/>`);
    }
    if ((type?.vitrage ?? 0) > 0) res.push(ligne(pointDecale(mur, d1, 0), pointDecale(mur, d2, 0), pal.vitrage, t * 0.8));
  } else if (f === "coulissant") {
    // le panneau coulisse devant le mur, côté intérieur ; il est dessiné à moitié ouvert
    res.push(`<polygon points="${poly(bande(mur, d1 - l * 0.45, d2 - l * 0.45, s * (e2 + 0.02), s * (e2 + 0.06)))}" fill="${pal.fond}" stroke="${couleur}" stroke-width="${n(t * 1.6)}"/>`);
  } else if (f === "galandage") {
    // le panneau rentre dans le mur (en pointillés)
    res.push(`<polygon points="${poly(bande(mur, d1 - l * 0.95, d1 + l * 0.05, -0.02, 0.02))}" stroke="${couleur}" stroke-width="${n(t)}" ${pointille}/>`);
  } else if (f === "pliant") {
    const pts: Point[] = [];
    for (let k = 0; k <= 4; k++) pts.push(pointDecale(mur, d1 + (k * l) / 4, s * (e2 + (k % 2 ? Math.min(0.15, l / 5) : 0.02))));
    res.push(`<polyline points="${poly(pts)}" fill="none" stroke="${couleur}" stroke-width="${n(t * 2)}"/>`);
  } else {
    // porte de garage : rails au plafond, côté intérieur
    const prof = f === "sectionnelle" ? Math.min(o.hauteur, 2.5) : o.hauteur * 0.6;
    res.push(`<polygon points="${poly(bande(mur, d1, d2, s * e2, s * (e2 + prof)))}" stroke="${couleur}" stroke-width="${n(t)}" ${pointille}/>`);
    res.push(ligne(pointDecale(mur, d1, 0), pointDecale(mur, d2, 0), couleur, t * 2.5));
  }
  return res;
}

/** Symbole d'une fenêtre selon son type (battant, coulissant, nacos...) et sa protection */
function symboleFenetre(
  mur: Mur,
  o: { largeur: number; typeId?: string; protection?: string },
  d1: number,
  d2: number,
  s: number,
  pal: PalettePlan,
): string[] {
  const type = typeFenetre(o.typeId);
  const f = type?.fonctionnement ?? "battant";
  const vantaux = type?.vantaux ?? 2;
  const protection = o.protection ?? type?.protection ?? "aucune";
  const e2 = mur.epaisseur / 2;
  const l = o.largeur;
  const t = 0.015 * pal.epaisseur;
  const res: string[] = [];
  const dash = `stroke-dasharray="0.05 0.04" fill="none"`;
  // cadre
  res.push(`<polygon points="${poly(bande(mur, d1, d2, -e2, e2))}" fill="${pal.fond}" stroke="${pal.traits}" stroke-width="${n(t * 1.2)}"/>`);
  if (f === "coulissant") {
    const part = l / vantaux;
    for (let k = 0; k < vantaux; k++) {
      const o2 = (k % 2 ? -1 : 1) * e2 * 0.25;
      res.push(ligne(pointDecale(mur, d1 + k * part - (k ? 0.04 : 0), o2), pointDecale(mur, d1 + (k + 1) * part + (k < vantaux - 1 ? 0.04 : 0), o2), pal.vitrage, t * 1.8));
    }
  } else if (f === "nacos") {
    // lames de verre orientables : petits traits obliques
    for (let d = d1 + 0.06; d < d2 - 0.03; d += 0.09) {
      res.push(ligne(pointDecale(mur, d - 0.03, -e2 * 0.6), pointDecale(mur, d + 0.03, e2 * 0.6), pal.vitrage, t * 1.4));
    }
  } else if (f === "toit") {
    res.push(`<polygon points="${poly(bande(mur, d1 + 0.04, d2 - 0.04, -e2 * 0.6, e2 * 0.6))}" stroke="${pal.vitrage}" stroke-width="${n(t * 1.4)}" ${dash}/>`);
  } else {
    // double trait du vitrage (un seul pour un châssis fixe)
    if (f === "fixe") res.push(ligne(pointDecale(mur, d1, 0), pointDecale(mur, d2, 0), pal.vitrage, t * 1.8));
    else {
      res.push(ligne(pointDecale(mur, d1, e2 * 0.25), pointDecale(mur, d2, e2 * 0.25), pal.vitrage, t * 1.6));
      res.push(ligne(pointDecale(mur, d1, -e2 * 0.25), pointDecale(mur, d2, -e2 * 0.25), pal.vitrage, t * 1.6));
    }
    // ouvrants : arcs côté intérieur
    if (f === "battant" || f === "oscillo-battant") {
      const lv = l / vantaux;
      for (let k = 0; k < vantaux; k++) {
        const sens = vantaux === 1 || k < vantaux / 2 ? 1 : -1;
        const pivotD = sens > 0 ? d1 + k * lv : d1 + (k + 1) * lv;
        const pivot = pointDecale(mur, pivotD, s * e2);
        const bout = pointDecale(mur, pivotD, s * (e2 + lv));
        const arrivee = pointDecale(mur, pivotD + sens * lv, s * e2);
        res.push(ligne(pivot, bout, pal.traits, t * 0.8));
        res.push(`<path d="M ${P(bout)} A ${n(lv)} ${n(lv)} 0 0 ${s * sens > 0 ? 1 : 0} ${P(arrivee)}" stroke="${pal.traits}" stroke-width="${n(t * 0.6)}" ${dash}/>`);
      }
    } else if (f === "soufflet") {
      res.push(`<polygon points="${poly(bande(mur, d1, d2, s * e2, s * (e2 + 0.12)))}" stroke="${pal.traits}" stroke-width="${n(t * 0.6)}" ${dash}/>`);
    }
  }
  // protections, côté extérieur
  const sExt = -s;
  if (protection === "volets") {
    for (const [a, b] of [[d1 - l / 2, d1], [d2, d2 + l / 2]]) {
      res.push(`<polygon points="${poly(bande(mur, a, b, sExt * (e2 + 0.01), sExt * (e2 + 0.045)))}" fill="${melanger(pal.traits, pal.fond, 0.4)}" stroke="${pal.traits}" stroke-width="${n(t * 0.6)}"/>`);
    }
  } else if (protection === "volet-roulant") {
    res.push(`<polygon points="${poly(bande(mur, d1, d2, sExt * e2 * 0.55, sExt * e2 * 0.95))}" stroke="${pal.traits}" stroke-width="${n(t * 0.7)}" ${dash}/>`);
  } else if (protection === "grille") {
    res.push(ligne(pointDecale(mur, d1, sExt * (e2 + 0.03)), pointDecale(mur, d2, sExt * (e2 + 0.03)), pal.traits, t, ` stroke-dasharray="0.02 0.05"`));
  }
  return res;
}

/** Symbole d'un meuble vu de dessus (ses solides + ses traits) */
function dessinerMeuble(m: Projet["mobilier"][number], pal: PalettePlan, enHauteur: boolean): string {
  const { solides, traits } = formeMobilier(m);
  const t = 0.012 * pal.epaisseur;
  const res: string[] = [];
  const ordre = [...solides].sort((a, b) => a.z + (a.t === "b" ? a.dz : a.h) - (b.z + (b.t === "b" ? b.dz : b.h)));
  for (const s of ordre) {
    const pointille = enHauteur || s.pointille;
    const remplissage = pointille ? "none" : melanger(pal.fond, s.couleur, s.opacite < 1 ? 0.2 : 0.55);
    const dash = pointille ? ` stroke-dasharray="0.05 0.04"` : "";
    if (s.t === "b") {
      res.push(`<polygon points="${poly(coinsSolide(m, s))}" fill="${remplissage}" stroke="${pal.traits}" stroke-width="${n(t)}"${dash}/>`);
    } else {
      const c = localVersPlan(m, s.cx, s.cy);
      res.push(`<circle cx="${n(c.x)}" cy="${n(-c.y)}" r="${n(s.r)}" fill="${remplissage}" stroke="${pal.traits}" stroke-width="${n(t)}"${dash}/>`);
    }
  }
  for (const tr of traits) {
    if (tr.t === "l") res.push(ligne(localVersPlan(m, tr.p[0], tr.p[1]), localVersPlan(m, tr.p[2], tr.p[3]), pal.traits, t * 0.8));
    else if (tr.t === "o") {
      const c = localVersPlan(m, tr.c[0], tr.c[1]);
      res.push(`<circle cx="${n(c.x)}" cy="${n(-c.y)}" r="${n(tr.r)}" fill="none" stroke="${pal.traits}" stroke-width="${n(t * 0.8)}"/>`);
    } else if (tr.t === "r") {
      const [cx, cy] = tr.c;
      const [dx, dy] = tr.d;
      const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => localVersPlan(m, cx + (a * dx) / 2, cy + (b * dy) / 2));
      res.push(`<polygon points="${poly(pts)}" fill="none" stroke="${pal.traits}" stroke-width="${n(t * 0.8)}"/>`);
    } else {
      const pts: Point[] = [];
      for (let i = 0; i + 1 < tr.p.length; i += 2) pts.push(localVersPlan(m, tr.p[i], tr.p[i + 1]));
      res.push(`<polyline points="${poly(pts)}" fill="none" stroke="${pal.traits}" stroke-width="${n(t * 0.8)}"/>`);
    }
  }
  return `<g>${res.join("")}</g>`;
}

export type OptionsExport = {
  /** cotes, échelle graphique et nord (case « Inclure les cotes, l'échelle et le nord ») */
  mesures?: boolean;
  /** familles de cotes (menu Affichage) ; par défaut, celles de l'écran */
  familles?: Partial<Familles>;
};

/** Plan complet prêt à télécharger (fond blanc, titre ; avec les mesures : toutes les familles de cotes affichées) */
export function planSVGExport(projet: Projet, o: OptionsExport = { mesures: true }): { svg: string; largeur: number; hauteur: number } {
  const avecMesures = o.mesures !== false;
  const pts = [
    ...projet.murs.flatMap((m) => [m.debut, m.fin]),
    ...projet.dalles.flatMap((d) => d.contour),
    ...projet.pieces.flatMap((p) => p.contour),
    ...projet.mobilier.map((m) => ({ x: m.x, y: m.y })),
  ];
  // mêmes cotes qu'à l'écran et dans le dossier (moteur lib/cotation), texte de 0,28 m
  const familles = { ...COTES_ECRAN_DEFAUT, ...(o.familles ?? {}) };
  const cotation = avecMesures ? coterPlan(projet, { mmEnM: 0.28 / 2.2, familles, nomsPieces: { h: 2.2 }, symbolesEscaliers: false }) : null;
  if (cotation?.boite) pts.push({ x: cotation.boite.x1, y: cotation.boite.y1 }, { x: cotation.boite.x2, y: cotation.boite.y2 });
  const minX = pts.length ? Math.min(...pts.map((p) => p.x)) : 0;
  const maxX = pts.length ? Math.max(...pts.map((p) => p.x)) : 10;
  const minY = pts.length ? Math.min(...pts.map((p) => p.y)) : 0;
  const maxY = pts.length ? Math.max(...pts.map((p) => p.y)) : 10;
  const marge = avecMesures ? 1.2 : 1.5;
  const x0 = minX - marge;
  const y0 = -maxY - marge - 1; // place pour le titre en haut
  const L = maxX - minX + 2 * marge;
  const H = maxY - minY + 2 * marge + 2;

  const surface = projet.pieces.reduce((s, p) => s + surfacePolygone(p.contour), 0);
  const titreY = y0 + 0.8;
  const basY = -minY + marge * 0.6;
  const contenu = `
<rect x="${n(x0)}" y="${n(y0)}" width="${n(L)}" height="${n(H)}" fill="#ffffff"/>
<text x="${n(x0 + 0.5)}" y="${n(titreY)}" font-size="0.45" font-family="${POLICE}" font-weight="700" fill="#1e2a36">${echapper(projet.nom)}</text>
<text x="${n(x0 + 0.5)}" y="${n(titreY + 0.45)}" font-size="0.24" font-family="${POLICE}" fill="#4b5a69">Plan du ${echapper(niveauActif(projet).nom ?? "niveau")} · surface des pièces ${formatM(surface, 1)} m² · Ossature</text>
${dessinerPlan(projet, 0.28, PALETTE_PAPIER, cotation ? { cotation: { surfaces: familles.surfaces, escaliers: familles.escaliers, pentes: familles.pentes, manuelles: familles.manuelles } } : {})}
${cotation ? cotesEnSvg(cotation, { trait: "#4b5a69", texte: "#1e2a36", fond: "#ffffff", axes: "#b0413e", police: POLICE }, (0.28 / 2.2) * 0.13) : ""}
${avecMesures ? `<g transform="translate(${n(minX)},${n(basY)})">
  <rect x="0" y="0" width="1" height="0.12" fill="#1e2a36"/><rect x="1" y="0" width="1" height="0.12" fill="#ffffff" stroke="#1e2a36" stroke-width="0.02"/>
  <rect x="2" y="0" width="1" height="0.12" fill="#1e2a36"/><rect x="3" y="0" width="1" height="0.12" fill="#ffffff" stroke="#1e2a36" stroke-width="0.02"/>
  <text x="0" y="0.42" font-size="0.2" font-family="Arial, sans-serif" fill="#1e2a36">0</text>
  <text x="4" y="0.42" font-size="0.2" font-family="Arial, sans-serif" fill="#1e2a36" text-anchor="middle">4 m</text>
</g>
<g transform="translate(${n(maxX + marge * 0.5)},${n(y0 + 1.1)}) rotate(${n(repereDe(projet).nord)})">
  <path d="M 0 -0.45 L 0.18 0.2 L 0 0.08 L -0.18 0.2 Z" fill="#1e2a36"/>
  <text x="0" y="0.5" font-size="0.24" font-family="Arial, sans-serif" font-weight="700" text-anchor="middle" fill="#1e2a36">N</text>
</g>` : ""}`;
  const pxParMetre = 50;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(x0)} ${n(y0)} ${n(L)} ${n(H)}" width="${Math.round(L * pxParMetre)}" height="${Math.round(H * pxParMetre)}">${contenu}
</svg>`;
  return { svg, largeur: L * pxParMetre, hauteur: H * pxParMetre };
}
