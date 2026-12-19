/**
 * elevations.ts — calcule les FAÇADES et la COUPE à partir du modèle
 *
 * Principe (simple, comme un dessin à la main) :
 *   - on choisit une direction de regard ;
 *   - chaque morceau de mur devient un rectangle (gauche → droite, bas → haut) ;
 *   - on dessine d'abord ce qui est loin, puis ce qui est proche (« algorithme du peintre ») :
 *     les éléments proches cachent ceux qui sont derrière.
 *
 * Le résultat est une liste de rectangles que les composants React dessinent en SVG.
 */

import type { Mur, Point, Projet } from "../modele/schema";
import {
  coteExterieur,
  directionMur,
  intersectionSegments,
  longueurMur,
  morceauxDeMur,
  ouverturesDuMur,
  pointDansPolygone,
  pointSurMur,
} from "../modele/geometrie";
import { couleurMateriau } from "./couleurs";
import { geometrieEscalier } from "../escaliers";
import { tousGardeCorps } from "../garde-corps";
import { typeGardeCorps } from "../catalogue/v2";

/** Altitude du sol de chaque niveau (V2 : bâtiments à étages) */
function altitudes(projet: Projet): (niveauId: string) => number {
  const m = new Map(projet.niveaux.map((n) => [n.id, n.altitude]));
  return (id) => m.get(id) ?? 0;
}
import { coinsSolide, couleurFace, dimensionsMobilier, formeMobilier, melanger, typeFenetre, typePorte } from "../catalogue";

/** Un rectangle à dessiner : de x1 à x2 (horizontal), de z1 à z2 (hauteur) */
export type Rectangle = {
  x1: number;
  x2: number;
  z1: number;
  z2: number;
  profondeur: number; // distance à l'observateur (plus grand = plus loin)
  remplissage: string;
  contour: string;
  type: "mur" | "porte" | "fenetre" | "dalle" | "coupe" | "mobilier" | "volet" | "gardecorps";
  /** élément coupé qui est une dalle ou une marche (béton, et non maçonnerie) */
  dalle?: boolean;
  hachures?: boolean;
  opacite?: number;
  /** traits de détail (vantaux, lames, rainures...) : [x1, z1, x2, z2] */
  details?: [number, number, number, number][];
};

export type Elevation = { rectangles: Rectangle[]; xmin: number; xmax: number; zmin: number; zmax: number };

/** Repère de regard : comment passer d'un point du plan à (horizontal, profondeur) */
type Repere = { h: (p: Point) => number; p: (p: Point) => number };

export type Orientation = "nord" | "sud" | "est" | "ouest";

/**
 * Façade NORD = ce qu'on voit en se plaçant au nord du bâtiment et en regardant vers le sud.
 * (L'est est alors à gauche.)
 */
const REPERES: Record<Orientation, Repere> = {
  sud: { h: (q) => q.x, p: (q) => q.y },
  nord: { h: (q) => -q.x, p: (q) => -q.y },
  est: { h: (q) => q.y, p: (q) => -q.x },
  ouest: { h: (q) => -q.y, p: (q) => q.x },
};

/** Les 4 coins (vus de dessus) d'un morceau de mur, entre d1 et d2 le long du mur */
function coinsMorceau(projet: Projet, murId: string, d1: number, d2: number): Point[] {
  const mur = projet.murs.find((m) => m.id === murId)!;
  const u = directionMur(mur);
  const nx = -u.y * (mur.epaisseur / 2);
  const ny = u.x * (mur.epaisseur / 2);
  const a = pointSurMur(mur, d1);
  const b = pointSurMur(mur, d2);
  return [
    { x: a.x + nx, y: a.y + ny },
    { x: b.x + nx, y: b.y + ny },
    { x: b.x - nx, y: b.y - ny },
    { x: a.x - nx, y: a.y - ny },
  ];
}

/** Face d'un mur tournée vers l'observateur */
function faceVue(mur: Mur, r: Repere): "gauche" | "droite" {
  const o = { x: 0, y: 0 };
  const gx = r.p({ x: 1, y: 0 }) - r.p(o);
  const gy = r.p({ x: 0, y: 1 }) - r.p(o);
  const u = directionMur(mur);
  return gx * -u.y + gy * u.x < 0 ? "gauche" : "droite";
}

/** Traits de détail d'une porte ou d'une fenêtre (vus de face), entre x1 et x2 */
function detailsOuverture(
  o: { type: "porte" | "fenetre"; typeId?: string; allege: number; hauteur: number },
  x1: number,
  x2: number,
): [number, number, number, number][] {
  const d: [number, number, number, number][] = [];
  const z1 = o.allege;
  const z2 = o.allege + o.hauteur;
  const l = x2 - x1;
  if (o.type === "porte") {
    const t = typePorte(o.typeId);
    const f = t?.fonctionnement ?? "battant";
    if (f === "double-battant") d.push([x1 + l / 2, z1, x1 + l / 2, z2]);
    if (f === "sectionnelle") for (let k = 1; k < 5; k++) d.push([x1, z1 + (k * o.hauteur) / 5, x2, z1 + (k * o.hauteur) / 5]);
    if (f === "basculante") d.push([x1 + 0.08, z1 + 0.08, x2 - 0.08, z1 + 0.08], [x1 + 0.08, z2 - 0.08, x2 - 0.08, z2 - 0.08]);
    if (f === "pliant") for (let k = 1; k < 4; k++) d.push([x1 + (k * l) / 4, z1, x1 + (k * l) / 4, z2]);
    if ((t?.vitrage ?? 0) > 0) {
      const bas = z2 - o.hauteur * (t?.vitrage ?? 0);
      const ix = f === "double-battant" ? [[x1 + 0.08, x1 + l / 2 - 0.06], [x1 + l / 2 + 0.06, x2 - 0.08]] : [[x1 + 0.1, x2 - 0.1]];
      for (const [a, b] of ix) d.push([a, bas, b, bas], [a, z2 - 0.1, b, z2 - 0.1], [a, bas, a, z2 - 0.1], [b, bas, b, z2 - 0.1]);
    }
    // poignée
    if (f === "battant") d.push([x2 - 0.12, z1 + 1.0, x2 - 0.06, z1 + 1.0]);
  } else {
    const t = typeFenetre(o.typeId);
    const f = t?.fonctionnement ?? "battant";
    const n = t?.vantaux ?? 2;
    for (let k = 1; k < n; k++) d.push([x1 + (k * l) / n, z1, x1 + (k * l) / n, z2]);
    if (f === "nacos") for (let z = z1 + 0.1; z < z2 - 0.04; z += 0.1) d.push([x1 + 0.05, z, x2 - 0.05, z]);
    if (f === "oscillo-battant" || f === "soufflet") d.push([x1 + 0.06, z1 + 0.06, x1 + l / (2 * n), z2 - 0.06], [x1 + l / (2 * n), z2 - 0.06, x1 + l / n - 0.06, z1 + 0.06]);
  }
  return d;
}

/** Rectangles « vus » de tous les murs, portes, fenêtres, dalles et meubles selon un repère */
function rectanglesVus(projet: Projet, r: Repere, filtre?: (coins: Point[]) => boolean): Rectangle[] {
  const res: Rectangle[] = [];
  const alt = altitudes(projet);

  for (const d of projet.dalles) {
    if (filtre && !filtre(d.contour)) continue;
    const hs = d.contour.map(r.h);
    const z = alt(d.niveauId);
    res.push({
      x1: Math.min(...hs),
      x2: Math.max(...hs),
      z1: z - d.epaisseur,
      z2: z,
      profondeur: Math.min(...d.contour.map(r.p)),
      remplissage: "#d5d7d9",
      contour: "#5c6670",
      type: "dalle",
    });
  }

  for (const mur of projet.murs) {
    const face = faceVue(mur, r);
    const exterieur = coteExterieur(projet, mur) === face;
    const zN = alt(mur.niveauId);
    for (const m of morceauxDeMur(projet, mur)) {
      const coins = coinsMorceau(projet, mur.id, m.debut, m.fin);
      if (filtre && !filtre(coins)) continue;
      const hs = coins.map(r.h);
      const ps = coins.map(r.p);
      if (Math.max(...hs) - Math.min(...hs) < 0.005) continue; // mur vu par la tranche, invisible
      res.push({
        x1: Math.min(...hs),
        x2: Math.max(...hs),
        z1: zN + m.bas,
        z2: zN + m.haut,
        profondeur: Math.min(...ps),
        remplissage: couleurFace(mur, face),
        contour: "#3c444c",
        type: "mur",
      });
    }
    // Portes et fenêtres : un panneau au milieu de l'épaisseur du mur
    for (const o of ouverturesDuMur(projet, mur.id)) {
      const a = pointSurMur(mur, o.position - o.largeur / 2);
      const b = pointSurMur(mur, o.position + o.largeur / 2);
      if (filtre && !filtre([a, b])) continue;
      const h1 = r.h(a);
      const h2 = r.h(b);
      if (Math.abs(h2 - h1) < 0.005) continue;
      const x1 = Math.min(h1, h2);
      const x2 = Math.max(h1, h2);
      const prof = Math.min(r.p(a), r.p(b));
      const cadre = (o.type === "porte" ? typePorte(o.typeId)?.couleur : typeFenetre(o.typeId)?.couleur) ?? couleurMateriau(o.materiau);
      res.push({
        x1,
        x2,
        z1: zN + o.allege,
        z2: zN + o.allege + o.hauteur,
        profondeur: prof + 0.001,
        remplissage: o.type === "fenetre" ? "#bcdcf2" : cadre,
        contour: o.type === "fenetre" ? melanger(cadre, "#000000", 0.35) : "#3c444c",
        type: o.type,
        details: detailsOuverture(o, x1, x2),
      });
      // Protections (vues seulement de l'extérieur)
      const protection = o.type === "fenetre" ? (o.protection ?? typeFenetre(o.typeId)?.protection ?? "aucune") : "aucune";
      if (!exterieur || protection === "aucune") continue;
      const z1 = zN + o.allege;
      const z2 = zN + o.allege + o.hauteur;
      const volet = (xa: number, xb: number, za: number, zb: number, details: [number, number, number, number][] = []) =>
        res.push({ x1: xa, x2: xb, z1: za, z2: zb, profondeur: prof - mur.epaisseur / 2 - 0.02, remplissage: "#7d8f6b", contour: "#3c444c", type: "volet", details });
      if (protection === "volets") {
        const lames = (xa: number, xb: number) => Array.from({ length: 6 }, (_, k): [number, number, number, number] => [xa, z1 + ((k + 1) * (z2 - z1)) / 7, xb, z1 + ((k + 1) * (z2 - z1)) / 7]);
        volet(x1 - o.largeur / 2, x1, z1, z2, lames(x1 - o.largeur / 2, x1));
        volet(x2, x2 + o.largeur / 2, z1, z2, lames(x2, x2 + o.largeur / 2));
      } else if (protection === "volet-roulant") {
        volet(x1, x2, z2, Math.min(zN + mur.hauteur, z2 + 0.2));
      } else if (protection === "grille") {
        const barres: [number, number, number, number][] = [];
        for (let x = x1 + 0.1; x < x2 - 0.05; x += 0.12) barres.push([x, z1, x, z2]);
        res.push({ x1, x2, z1, z2, profondeur: prof - mur.epaisseur / 2 - 0.02, remplissage: "none", contour: "#2f3439", type: "volet", details: barres });
      }
    }
  }

  // Meubles et décoration : chaque solide devient un rectangle
  for (const m of projet.mobilier) {
    const { solides } = formeMobilier(m);
    const altM = dimensionsMobilier(m).altitude + alt(m.niveauId);
    for (const s of solides) {
      const coins = coinsSolide(m, s);
      if (filtre && !filtre(coins)) continue;
      const hs = coins.map(r.h);
      const haut = s.t === "b" ? s.dz : s.h;
      res.push({
        x1: Math.min(...hs),
        x2: Math.max(...hs),
        z1: altM + s.z,
        z2: altM + s.z + haut,
        profondeur: Math.min(...coins.map(r.p)),
        remplissage: s.couleur,
        contour: melanger(s.couleur, "#000000", 0.45),
        type: "mobilier",
        opacite: s.opacite,
      });
    }
  }
  // Garde-corps (balcons, terrasses, trémies, escaliers) : un panneau par segment, à jour
  let gcs: ReturnType<typeof tousGardeCorps> = [];
  try {
    gcs = tousGardeCorps(projet);
  } catch {
    gcs = [];
  }
  for (const g of gcs) {
    const t = typeGardeCorps(g.catalogueId);
    for (let i = 0; i + 1 < g.points.length; i++) {
      const a = g.points[i], b = g.points[i + 1];
      if (filtre && !filtre([a, b])) continue;
      const h1 = r.h(a), h2 = r.h(b);
      if (Math.abs(h2 - h1) < 0.02) continue;
      const x1 = Math.min(h1, h2), x2 = Math.max(h1, h2);
      const z1 = Math.min(a.z, b.z), z2 = Math.max(a.z, b.z) + g.hauteur;
      const details: [number, number, number, number][] = [];
      if (t.remplissage === "barreaux") for (let x = x1 + 0.11; x < x2 - 0.02; x += 0.12) details.push([x, z1 + 0.05, x, z2 - 0.04]);
      else if (t.remplissage === "cables" || t.remplissage === "lisses") for (let z = z1 + 0.15; z < z2 - 0.05; z += t.remplissage === "cables" ? 0.1 : 0.22) details.push([x1, z, x2, z]);
      const plein = t.remplissage === "plein" || t.remplissage === "claustra";
      res.push({ x1, x2, z1, z2, profondeur: Math.min(r.p(a), r.p(b)) - 0.05, remplissage: plein ? "#e8e4dc" : t.remplissage === "verre" ? "#d7ecf8" : "none", contour: "#2f3439", type: "gardecorps", details, opacite: t.remplissage === "verre" ? 0.6 : undefined });
    }
  }
  return res;
}

function encadrer(rectangles: Rectangle[]): Elevation {
  // Tri : du plus loin au plus proche (le plus proche est dessiné en dernier)
  rectangles.sort((a, b) => b.profondeur - a.profondeur);
  if (!rectangles.length) return { rectangles, xmin: 0, xmax: 10, zmin: -0.3, zmax: 3 };
  return {
    rectangles,
    xmin: Math.min(...rectangles.map((r) => r.x1)),
    xmax: Math.max(...rectangles.map((r) => r.x2)),
    zmin: Math.min(0, ...rectangles.map((r) => r.z1)),
    zmax: Math.max(...rectangles.map((r) => r.z2)),
  };
}

/** Façade vue depuis une orientation */
/**
 * Repères de niveau d'une façade ou d'une coupe : sol fini de chaque niveau (±0,00, +2,96 R+1…), puis le haut
 * du bâtiment. (Avant l'audit du 19/12/2026, seuls ±0,00 et le haut étaient cotés, même sur un R+2.)
 */
export function reperesNiveaux(projet: Pick<Projet, "niveaux">, elevation: Pick<Elevation, "zmin" | "zmax">): { z: number; texte: string; nom?: string }[] {
  const t = (z: number) => (Math.abs(z) < 0.005 ? "±0,00" : `${z > 0 ? "+" : "−"}${Math.abs(z).toFixed(2).replace(".", ",")}`);
  const liste: { z: number; texte: string; nom?: string }[] = [{ z: 0, texte: "±0,00", nom: projet.niveaux.length > 1 ? projet.niveaux.find((n) => Math.abs(n.altitude) < 0.005)?.nom : undefined }];
  for (const n of [...projet.niveaux].sort((a, b) => a.altitude - b.altitude)) {
    if (Math.abs(n.altitude) < 0.005 || n.altitude < elevation.zmin - 0.05 || n.altitude > elevation.zmax - 0.3) continue;
    liste.push({ z: n.altitude, texte: t(n.altitude), nom: n.nom });
  }
  if (!liste.some((r) => Math.abs(r.z - elevation.zmax) < 0.3)) liste.push({ z: elevation.zmax, texte: t(elevation.zmax) });
  return liste;
}

export function calculerFacade(projet: Projet, orientation: Orientation): Elevation {
  return encadrer(rectanglesVus(projet, REPERES[orientation]));
}

/**
 * COUPE selon une ligne A → B tracée sur le plan.
 * On regarde vers la GAUCHE de la ligne (flèches dessinées sur le plan).
 *   - les murs coupés par la ligne sont dessinés en noir (hachurés) ;
 *   - ce qui est derrière la ligne est dessiné en vue (plus clair) ;
 *   - ce qui est devant la ligne est ignoré.
 */
export function calculerCoupe(projet: Projet, A: Point, B: Point): Elevation {
  const L = Math.hypot(B.x - A.x, B.y - A.y) || 1;
  const u = { x: (B.x - A.x) / L, y: (B.y - A.y) / L };
  const g = { x: -u.y, y: u.x }; // direction du regard (à gauche de la ligne)
  const r: Repere = {
    h: (q) => (q.x - A.x) * u.x + (q.y - A.y) * u.y,
    p: (q) => (q.x - A.x) * g.x + (q.y - A.y) * g.y,
  };

  // 1. Ce qu'on voit au-delà du plan de coupe (éclairci)
  const vus = rectanglesVus(projet, r, (coins) => coins.some((c) => r.p(c) > 0.01)).map((rect) => ({
    ...rect,
    // limite le dessin à la longueur de la ligne de coupe
    x1: Math.max(rect.x1, 0),
    x2: Math.min(rect.x2, L),
    profondeur: Math.max(rect.profondeur, 0.02),
    remplissage:
      rect.type === "mobilier" || rect.type === "volet"
        ? rect.remplissage === "none"
          ? "none"
          : melanger(rect.remplissage, "#ffffff", 0.45)
        : rect.type === "fenetre"
          ? "#e3eef7"
          : rect.type === "dalle"
            ? "#e6e7e8"
            : melanger(rect.remplissage, "#ffffff", 0.75),
    contour: "#8b949c",
  }));

  // 2. Les éléments coupés (au premier plan)
  const coupes: Rectangle[] = [];
  const alt = altitudes(projet);
  for (const mur of projet.murs) {
    const zN = alt(mur.niveauId);
    const e2 = mur.epaisseur / 2;
    const uMur = directionMur(mur);
    // axe du mur prolongé d'une demi-épaisseur à chaque bout
    const m1 = { x: mur.debut.x - uMur.x * e2, y: mur.debut.y - uMur.y * e2 };
    const m2 = { x: mur.fin.x + uMur.x * e2, y: mur.fin.y + uMur.y * e2 };
    const inter = intersectionSegments(A, B, m1, m2);
    if (!inter) continue;
    const h = inter.ta * L;
    const sinus = Math.abs(u.x * uMur.y - u.y * uMur.x); // angle entre la coupe et le mur
    const largeur = Math.min(mur.epaisseur / Math.max(sinus, 0.2), mur.epaisseur * 5);
    const s = inter.tb * (longueurMur(mur) + mur.epaisseur) - e2; // position le long du mur
    // Le mur est-il percé à cet endroit ?
    const o = ouverturesDuMur(projet, mur.id).find(
      (ov) => s >= ov.position - ov.largeur / 2 && s <= ov.position + ov.largeur / 2,
    );
    const tranches = o
      ? [
          { z1: 0, z2: o.allege },
          { z1: o.allege + o.hauteur, z2: mur.hauteur },
        ]
      : [{ z1: 0, z2: mur.hauteur }];
    for (const t of tranches) {
      if (t.z2 - t.z1 < 0.005) continue;
      coupes.push({
        x1: h - largeur / 2,
        x2: h + largeur / 2,
        z1: zN + t.z1,
        z2: zN + t.z2,
        profondeur: -1,
        remplissage: "#2f3439",
        contour: "#111518",
        type: "coupe",
        hachures: true,
      });
    }
    if (o) {
      // l'ouverture coupée : un trait de menuiserie
      coupes.push({
        x1: h - 0.03,
        x2: h + 0.03,
        z1: zN + o.allege,
        z2: zN + o.allege + o.hauteur,
        profondeur: -0.9,
        remplissage: o.type === "fenetre" ? "#7fb6de" : "#a0703f",
        contour: "#3c444c",
        type: o.type,
      });
    }
  }

  // Dalles coupées : on cherche où la ligne entre et sort de chaque dalle
  for (const d of projet.dalles) {
    const ts: number[] = [];
    for (let i = 0; i < d.contour.length; i++) {
      const inter = intersectionSegments(A, B, d.contour[i], d.contour[(i + 1) % d.contour.length]);
      if (inter) ts.push(inter.ta * L);
    }
    // si la ligne commence ou finit à l'intérieur de la dalle
    if (pointDansPolygone(A, d.contour)) ts.push(0);
    if (pointDansPolygone(B, d.contour)) ts.push(L);
    ts.sort((a, b) => a - b);
    const zD = alt(d.niveauId);
    for (let i = 0; i + 1 < ts.length; i += 2) {
      coupes.push({
        x1: ts[i],
        x2: ts[i + 1],
        z1: zD - d.epaisseur,
        z2: zD,
        profondeur: -1,
        remplissage: "#2f3439",
        contour: "#111518",
        type: "coupe",
        hachures: true,
        dalle: true,
      });
    }
  }

  // Escaliers coupés : chaque marche traversée par la ligne de coupe
  for (const e of projet.escaliers) {
    let geo;
    try {
      geo = geometrieEscalier(projet, e);
    } catch {
      continue;
    }
    const zE = alt(e.niveauId);
    for (const m of geo.marches) {
      const ts: number[] = [];
      for (let i = 0; i < m.pts.length; i++) {
        const inter = intersectionSegments(A, B, m.pts[i], m.pts[(i + 1) % m.pts.length]);
        if (inter) ts.push(inter.ta * L);
      }
      if (ts.length < 2) continue;
      ts.sort((a, b) => a - b);
      coupes.push({ x1: ts[0], x2: ts[ts.length - 1], z1: zE + Math.max(0, m.z - 0.2), z2: zE + m.z, profondeur: -1, remplissage: "#2f3439", contour: "#111518", type: "coupe", hachures: true, dalle: true });
    }
  }

  const elev = encadrer([...vus.filter((v) => v.x2 > v.x1), ...coupes]);
  return { ...elev, xmin: 0, xmax: L };
}
