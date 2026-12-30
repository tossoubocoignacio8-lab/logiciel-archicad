/**
 * reseaux.ts — ÉLECTRICITÉ, PLOMBERIE ET ASSAINISSEMENT (INDICATIFS)
 * ==================================================================
 *
 * Les équipements sont placés par des règles simples, pièce par pièce, d'après le type de pièce :
 *   - électricité : points lumineux au centre, interrupteurs à côté des portes (côté pièce),
 *     prises réparties le long des murs (hors ouvertures), prises spécialisées (cuisson, four,
 *     réfrigérateur, chauffe-eau, climatisation), tableau près de l'entrée ;
 *   - plomberie : arrivée d'eau au compteur (limite côté rue), nourrice, alimentation en pieuvre
 *     (PER), eau chaude depuis un chauffe-eau, évacuations EU (eaux usées) et EV (eaux vannes) ;
 *   - assainissement : fosse septique toutes eaux dimensionnée selon le nombre de pièces
 *     principales, puisard ou épandage, ou raccordement au réseau ; regards aux sorties et changements de direction.
 */

import type { Mur, Piece, Point, Projet } from "../modele/schema";
import { centrePolygone, directionMur, longueurMur, ouverturesDuMur, pointDansPolygone, pointSurMur, surfacePolygone } from "../modele/geometrie";
import { appareils, typeLocal, type Analyse, type Appareil } from "./analyse";
import { typeLuminaire } from "../catalogue/v2";
import { amenagementsPlan } from "../parcelle/exterieurs";
import { surParcelle } from "../parcelle/controles";
import { regles, MENTION_DEFAUT_IMPLANTATION } from "../regles";

const fr = (v: number) => String(Math.round(v * 100) / 100).replace(".", ",");

// ============================================================================
// Outils : bords intérieurs d'une pièce, places libres le long des murs
// ============================================================================

type Bord = { a: Point; b: Point; u: Point; n: Point; L: number; e: number; interdits: [number, number][]; mur?: Mur };

/** Murs portés par un bord de pièce (colinéaires, qui se recouvrent) */
function mursDuBord(projet: Projet, a: Point, b: Point): Mur[] {
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L < 1e-6) return [];
  const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
  return projet.murs.filter((m) => {
    const v = directionMur(m);
    if (Math.abs(u.x * v.y - u.y * v.x) > 0.02) return false;
    const ecart = Math.abs((m.debut.x - a.x) * -u.y + (m.debut.y - a.y) * u.x);
    if (ecart > 0.05) return false;
    const t1 = (m.debut.x - a.x) * u.x + (m.debut.y - a.y) * u.y;
    const t2 = (m.fin.x - a.x) * u.x + (m.fin.y - a.y) * u.y;
    return Math.min(Math.max(t1, t2), L) - Math.max(Math.min(t1, t2), 0) > 0.1;
  });
}

/** Les bords intérieurs d'une pièce (normale vers l'intérieur, épaisseur du mur, zones à éviter) */
export function bordsPiece(projet: Projet, piece: Piece): Bord[] {
  const c = piece.contour;
  let s = 0;
  for (let i = 0; i < c.length; i++) s += c[i].x * c[(i + 1) % c.length].y - c[(i + 1) % c.length].x * c[i].y;
  const sens = s >= 0 ? 1 : -1; // +1 : sens trigonométrique → intérieur à gauche
  const res: Bord[] = [];
  for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 0.3) continue;
    const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    const n = { x: -u.y * sens, y: u.x * sens };
    const murs = mursDuBord(projet, a, b);
    const interdits: [number, number][] = [];
    for (const m of murs) {
      for (const o of ouverturesDuMur(projet, m.id)) {
        const p1 = pointSurMur(m, o.position - o.largeur / 2), p2 = pointSurMur(m, o.position + o.largeur / 2);
        const t1 = (p1.x - a.x) * u.x + (p1.y - a.y) * u.y, t2 = (p2.x - a.x) * u.x + (p2.y - a.y) * u.y;
        // une porte : on garde aussi la place du battant
        const marge = o.type === "porte" ? 0.15 : 0.1;
        interdits.push([Math.min(t1, t2) - marge, Math.max(t1, t2) + marge + (o.type === "porte" ? 0.1 : 0)]);
      }
    }
    // bord sans mur (pièce ouverte sur une autre) : pas d'équipement dessus
    if (!murs.length) interdits.push([-1, L + 1]);
    res.push({ a, b, u, n, L, e: murs.length ? Math.max(...murs.map((m) => m.epaisseur)) : 0, interdits, mur: murs[0] });
  }
  return res;
}

/** `n` places réparties le long des murs d'une pièce (à `ecart` m de la face du mur) */
export function placesLeLongDesMurs(bords: Bord[], n: number, ecart = 0.12, marge = 0.35): { p: Point; n: Point }[] {
  const intervalles: { bord: Bord; t1: number; t2: number }[] = [];
  for (const b of bords) {
    let libres: [number, number][] = [[marge, b.L - marge]];
    for (const [i1, i2] of b.interdits) {
      const suivant: [number, number][] = [];
      for (const [l1, l2] of libres) {
        if (i2 <= l1 || i1 >= l2) suivant.push([l1, l2]);
        else {
          if (i1 > l1) suivant.push([l1, i1]);
          if (i2 < l2) suivant.push([i2, l2]);
        }
      }
      libres = suivant;
    }
    for (const [t1, t2] of libres) if (t2 - t1 > 0.15) intervalles.push({ bord: b, t1, t2 });
  }
  const total = intervalles.reduce((s, i) => s + i.t2 - i.t1, 0);
  if (!total || n <= 0) return [];
  const res: { p: Point; n: Point }[] = [];
  for (let k = 0; k < n; k++) {
    let s = ((k + 0.5) * total) / n;
    for (const i of intervalles) {
      const l = i.t2 - i.t1;
      if (s <= l + 1e-9) {
        const t = i.t1 + s;
        const off = i.bord.e / 2 + ecart;
        res.push({ p: { x: i.bord.a.x + i.bord.u.x * t + i.bord.n.x * off, y: i.bord.a.y + i.bord.u.y * t + i.bord.n.y * off }, n: i.bord.n });
        break;
      }
      s -= l;
    }
  }
  return res;
}

// ============================================================================
// Électricité
// ============================================================================

export type GenreElec = "pl" | "applique" | "reglette" | "inter" | "va-et-vient" | "prise" | "prise-spe" | "clim" | "tableau" | "tv" | "sonnette";
export type PointElec = { genre: GenreElec; p: Point; n: Point; libelle?: string; pieceId?: string; niveauId?: string };
export type Electricite = { points: PointElec[]; liaisons: { a: Point; b: Point; niveauId?: string }[]; resume: Record<GenreElec, number>; circuits: string[] };

export const NOMS_ELEC: Record<GenreElec, string> = {
  pl: "Point lumineux en plafond",
  applique: "Applique murale",
  reglette: "Réglette lumineuse",
  inter: "Interrupteur simple allumage",
  "va-et-vient": "Interrupteur va-et-vient",
  prise: "Prise de courant 2P+T 16 A",
  "prise-spe": "Prise spécialisée (circuit dédié)",
  clim: "Alimentation climatiseur (circuit dédié 20 A)",
  tableau: "Tableau électrique (disjoncteur général + différentiels 30 mA)",
  tv: "Prise TV / RJ45",
  sonnette: "Bouton de sonnette",
};

/** Point juste à côté d'une porte, côté pièce (interrupteur) */
function aCoteDeLaPorte(projet: Projet, piece: Piece, mur: Mur, o: { position: number; largeur: number }, decalage: number): { p: Point; n: Point } | null {
  const u = directionMur(mur);
  const g = { x: -u.y, y: u.x };
  for (const t of [o.position + o.largeur / 2 + decalage, o.position - o.largeur / 2 - decalage]) {
    if (t < 0.1 || t > longueurMur(mur) - 0.1) continue;
    const base = pointSurMur(mur, t);
    for (const s of [1, -1]) {
      const off = mur.epaisseur / 2 + 0.1;
      const p = { x: base.x + g.x * off * s, y: base.y + g.y * off * s };
      if (pointDansPolygone(p, piece.contour)) return { p, n: { x: g.x * s, y: g.y * s } };
    }
  }
  return null;
}

export function calculerElectricite(a: Analyse): Electricite {
  const projet = a.meuble;
  const points: PointElec[] = [];
  const liaisons: Electricite["liaisons"] = [];
  const app = appareils(projet);
  const portesDe = (piece: Piece) => {
    const res: { mur: Mur; o: (typeof projet.portes)[number] }[] = [];
    for (const o of projet.portes) {
      const mur = projet.murs.find((m) => m.id === o.murId);
      if (!mur) continue;
      const c = pointSurMur(mur, o.position);
      const u = directionMur(mur);
      const off = mur.epaisseur / 2 + 0.1;
      if (pointDansPolygone({ x: c.x - u.y * off, y: c.y + u.x * off }, piece.contour) || pointDansPolygone({ x: c.x + u.y * off, y: c.y - u.x * off }, piece.contour)) res.push({ mur, o });
    }
    return res;
  };

  // V2 : luminaires posés dans le projet (placement automatique ou manuel) : ils remplacent les points calculés
  const lums = projet.luminaires ?? [];
  const genreLum = (id: string): GenreElec => {
    const t = typeLuminaire(id);
    return t.pose === "mur" ? "applique" : t.pose === "meuble" || t.pose === "marche" || /reglette|ruban/.test(t.id) ? "reglette" : "pl";
  };
  const lumsUtilises = new Set<string>();

  for (const piece of projet.pieces) {
    const type = typeLocal(piece.nom);
    const S = surfacePolygone(piece.contour);
    const c = centrePolygone(piece.contour);
    const bords = bordsPiece(projet, piece);
    const xs = piece.contour.map((q) => q.x), ys = piece.contour.map((q) => q.y);
    const lx = Math.max(...xs) - Math.min(...xs), ly = Math.max(...ys) - Math.min(...ys);
    // points lumineux
    const lum: Point[] = [];
    if (type === "degagement" && Math.max(lx, ly) > 4) {
      const n = Math.ceil(Math.max(lx, ly) / 4);
      for (let i = 0; i < n; i++) {
        const f = (i + 0.5) / n - 0.5;
        lum.push(lx > ly ? { x: c.x + f * lx, y: c.y } : { x: c.x, y: c.y + f * ly });
      }
    } else if (S > 20) {
      lum.push(lx > ly ? { x: c.x - lx / 4, y: c.y } : { x: c.x, y: c.y - ly / 4 }, lx > ly ? { x: c.x + lx / 4, y: c.y } : { x: c.x, y: c.y + ly / 4 });
    } else lum.push(c);
    const ici = lums.filter((l) => l.niveauId === piece.niveauId && pointDansPolygone({ x: l.x, y: l.y }, piece.contour));
    if (ici.length) {
      lum.length = 0;
      for (const l of ici) {
        lumsUtilises.add(l.id);
        lum.push({ x: l.x, y: l.y });
        points.push({ genre: genreLum(l.catalogueId), p: { x: l.x, y: l.y }, n: { x: 0, y: 1 }, pieceId: piece.id, niveauId: piece.niveauId, libelle: typeLuminaire(l.catalogueId).nom });
      }
    } else for (const p of lum) points.push({ genre: "pl", p, n: { x: 0, y: 1 }, pieceId: piece.id, niveauId: piece.niveauId });
    // interrupteurs (va-et-vient s'il y a plusieurs portes)
    const portes = portesDe(piece);
    const genreInter: GenreElec = portes.length >= 2 && type !== "wc" ? "va-et-vient" : "inter";
    for (const { mur, o } of portes.slice(0, 2)) {
      const q = aCoteDeLaPorte(projet, piece, mur, o, 0.2);
      if (!q) continue;
      points.push({ genre: genreInter, p: q.p, n: q.n, pieceId: piece.id, niveauId: piece.niveauId });
      liaisons.push({ a: q.p, b: lum[0], niveauId: piece.niveauId });
    }
    for (let i = 1; i < lum.length; i++) liaisons.push({ a: lum[i - 1], b: lum[i], niveauId: piece.niveauId });
    // prises et prises spécialisées selon le type de pièce
    let nPrises = 0;
    const spe: { libelle: string; pres?: Appareil["genre"] }[] = [];
    let clim = false, tv = false;
    switch (type) {
      case "sejour":
      case "sejour-cuisine":
        nPrises = Math.max(5, Math.ceil(S / 4));
        clim = tv = true;
        if (type === "sejour-cuisine") spe.push({ libelle: "Cuisson 32 A", pres: "cuisson" }, { libelle: "Four 20 A" }, { libelle: "Frigo 16 A", pres: "refrigerateur" });
        break;
      case "chambre":
        nPrises = 3;
        clim = true;
        break;
      case "bureau":
        nPrises = 4;
        clim = tv = true;
        break;
      case "cuisine":
        nPrises = S > 8 ? 4 : 3;
        spe.push({ libelle: "Cuisson 32 A", pres: "cuisson" }, { libelle: "Four 20 A" }, { libelle: "Frigo 16 A", pres: "refrigerateur" });
        break;
      case "salle-eau":
        nPrises = 1;
        spe.push({ libelle: "Chauffe-eau 20 A", pres: "douche" });
        if (!ici.length) points.push({ genre: "applique", p: placesLeLongDesMurs(bords, 1, 0.08)[0]?.p ?? c, n: { x: 0, y: 1 }, pieceId: piece.id, niveauId: piece.niveauId });
        break;
      case "buanderie":
        nPrises = 2;
        spe.push({ libelle: "Lave-linge 20 A" });
        break;
      case "entree":
      case "degagement":
        nPrises = 1;
        break;
      case "wc":
        nPrises = 0;
        break;
      default:
        nPrises = S > 4 ? 1 : 0;
    }
    const total = nPrises + spe.length + (clim ? 1 : 0) + (tv ? 1 : 0);
    const places = placesLeLongDesMurs(bords, total);
    let k = 0;
    const prendre = (pres?: Appareil["genre"]) => {
      if (pres) {
        const ap = app.find((x) => x.genre === pres && pointDansPolygone(x.p, piece.contour));
        if (ap && places.length) {
          // la place libre la plus proche de l'appareil
          let best = -1, dmin = Infinity;
          places.forEach((pl, i) => {
            if ((pl as { pris?: boolean }).pris) return;
            const dd = Math.hypot(pl.p.x - ap.p.x, pl.p.y - ap.p.y);
            if (dd < dmin) {
              dmin = dd;
              best = i;
            }
          });
          if (best >= 0) {
            (places[best] as { pris?: boolean }).pris = true;
            return places[best];
          }
        }
      }
      while (k < places.length && (places[k] as { pris?: boolean }).pris) k++;
      const pl = places[k];
      if (pl) (pl as { pris?: boolean }).pris = true;
      return pl;
    };
    for (const s of spe) {
      const pl = prendre(s.pres);
      if (pl) points.push({ genre: "prise-spe", p: pl.p, n: pl.n, libelle: s.libelle, pieceId: piece.id, niveauId: piece.niveauId });
    }
    if (clim) {
      const pl = prendre();
      if (pl) points.push({ genre: "clim", p: pl.p, n: pl.n, libelle: "Clim", pieceId: piece.id, niveauId: piece.niveauId });
    }
    if (tv) {
      const pl = prendre();
      if (pl) points.push({ genre: "tv", p: pl.p, n: pl.n, pieceId: piece.id, niveauId: piece.niveauId });
    }
    for (let i = 0; i < nPrises; i++) {
      const pl = prendre();
      if (pl) points.push({ genre: "prise", p: pl.p, n: pl.n, pieceId: piece.id, niveauId: piece.niveauId });
    }
  }

  // tableau électrique près de la porte d'entrée, appliques extérieures et sonnette
  const entree = a.menuiseries.find((m) => m.genre === "porte" && m.exterieure);
  for (const m of a.menuiseries.filter((x) => x.genre === "porte" && x.exterieure)) {
    const mur = projet.murs.find((w) => w.id === m.murId)!;
    const o = projet.portes.find((p) => p.id === m.id)!;
    const u = directionMur(mur);
    const g = { x: -u.y, y: u.x };
    const base = pointSurMur(mur, o.position + o.largeur / 2 + 0.3);
    const dedans = projet.pieces.find((pc) => pointDansPolygone({ x: base.x + g.x * (mur.epaisseur / 2 + 0.1), y: base.y + g.y * (mur.epaisseur / 2 + 0.1) }, pc.contour));
    const s = dedans ? -1 : 1; // vers l'extérieur
    const off = mur.epaisseur / 2 + 0.1;
    points.push({ genre: "applique", p: { x: base.x + g.x * off * s, y: base.y + g.y * off * s }, n: { x: g.x * s, y: g.y * s }, libelle: "ext." });
    if (m === entree) {
      const bt = pointSurMur(mur, o.position - o.largeur / 2 - 0.25);
      points.push({ genre: "sonnette", p: { x: bt.x + g.x * off * s, y: bt.y + g.y * off * s }, n: { x: g.x * s, y: g.y * s } });
      const tb = pointSurMur(mur, Math.min(longueurMur(mur) - 0.3, o.position + o.largeur / 2 + 0.75));
      points.push({ genre: "tableau", p: { x: tb.x - g.x * off * s, y: tb.y - g.y * off * s }, n: { x: -g.x * s, y: -g.y * s }, libelle: "TE" });
    }
  }
  // luminaires extérieurs (façades, jardin, terrasses) et luminaires hors pièce
  for (const l of lums) {
    if (lumsUtilises.has(l.id)) continue;
    const t = typeLuminaire(l.catalogueId);
    points.push({ genre: t.pose === "sol" || t.pose === "poteau" ? "pl" : "applique", p: { x: l.x, y: l.y }, n: { x: 0, y: 1 }, libelle: t.exterieur ? "ext." : t.nom, niveauId: l.niveauId });
  }
  if (!points.some((p) => p.genre === "tableau") && projet.pieces.length) {
    const p0 = projet.pieces[0];
    const pl = placesLeLongDesMurs(bordsPiece(projet, p0), 1)[0];
    if (pl) points.push({ genre: "tableau", p: pl.p, n: pl.n, libelle: "TE" });
  }

  const resume = { pl: 0, applique: 0, reglette: 0, inter: 0, "va-et-vient": 0, prise: 0, "prise-spe": 0, clim: 0, tableau: 0, tv: 0, sonnette: 0 } as Record<GenreElec, number>;
  for (const p of points) resume[p.genre]++;
  const nEcl = Math.max(1, Math.ceil((resume.pl + resume.applique) / 8));
  const nPc = Math.max(1, Math.ceil(resume.prise / 8));
  const circuits = [
    `${nEcl} circuit(s) éclairage — 1,5 mm², disjoncteur 10 A (8 points au plus par circuit)`,
    `${nPc} circuit(s) prises — 2,5 mm², disjoncteur 20 A (8 prises au plus par circuit)`,
    ...points.filter((p) => p.genre === "prise-spe" || p.genre === "clim").map((p) => `Circuit dédié « ${p.libelle} » — ${/32/.test(p.libelle ?? "") ? "6 mm², disjoncteur 32 A" : "2,5 mm², disjoncteur 20 A"}`),
    "Interrupteurs différentiels 30 mA (type AC et type A), mise à la terre < 100 Ω (piquet de terre)",
  ];
  return { points, liaisons, resume, circuits };
}

// ============================================================================
// Plomberie
// ============================================================================

export type Canalisation = { genre: "EF" | "EC" | "EU" | "EV"; pts: Point[]; diametre: string };
export type Plomberie = {
  compteur: Point;
  nourrice: Point;
  chauffeEau: Point | null;
  appareils: Appareil[];
  canalisations: Canalisation[];
  sorties: { p: Point; genre: "EU" | "EV"; regard: Point }[];
  regards: Point[];
};

/** Côté de la rue : normale sortante */
export const NORMALE_VOIE = { sud: { x: 0, y: -1 }, nord: { x: 0, y: 1 }, ouest: { x: -1, y: 0 }, est: { x: 1, y: 0 } } as const;

/** Trajet en L (d'abord selon l'axe le plus long) */
const enL = (a: Point, b: Point, xDabord = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)): Point[] =>
  Math.abs(a.x - b.x) < 0.05 || Math.abs(a.y - b.y) < 0.05 ? [a, b] : xDabord ? [a, { x: b.x, y: a.y }, b] : [a, { x: a.x, y: b.y }, b];

/** Point d'une face extérieure du bâtiment le plus proche de p (et la direction vers l'extérieur) */
function sortieLaPlusProche(a: Analyse, p: Point): { p: Point; n: Point } {
  const { min, max } = a.boite;
  const choix = [
    { d: p.y - min.y, p: { x: p.x, y: min.y }, n: { x: 0, y: -1 } },
    { d: max.y - p.y, p: { x: p.x, y: max.y }, n: { x: 0, y: 1 } },
    { d: p.x - min.x, p: { x: min.x, y: p.y }, n: { x: -1, y: 0 } },
    { d: max.x - p.x, p: { x: max.x, y: p.y }, n: { x: 1, y: 0 } },
  ].sort((x, y) => x.d - y.d);
  return choix[0];
}

export function calculerPlomberie(a: Analyse): Plomberie {
  const projet = a.meuble;
  const app = appareils(projet).filter((x) => x.genre !== "cuisson" && x.genre !== "refrigerateur");
  const { min, max } = a.boite;
  const T = a.terrain;
  const nv = NORMALE_VOIE[T.voie];
  // centre des pièces d'eau
  const humides = app.length ? app : [{ p: { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 } } as Appareil];
  const cx = humides.reduce((s, x) => s + x.p.x, 0) / humides.length;
  const cy = humides.reduce((s, x) => s + x.p.y, 0) / humides.length;
  // compteur sur la limite côté rue, face au centre des pièces d'eau
  const o = T.origine;
  const clamp = (v: number, a1: number, a2: number) => Math.max(a1, Math.min(a2, v));
  const compteur =
    T.voie === "sud"
      ? { x: clamp(cx, o.x + 0.5, o.x + T.largeur - 0.5), y: o.y + 0.3 }
      : T.voie === "nord"
        ? { x: clamp(cx, o.x + 0.5, o.x + T.largeur - 0.5), y: o.y + T.profondeur - 0.3 }
        : T.voie === "ouest"
          ? { x: o.x + 0.3, y: clamp(cy, o.y + 0.5, o.y + T.profondeur - 0.5) }
          : { x: o.x + T.largeur - 0.3, y: clamp(cy, o.y + 0.5, o.y + T.profondeur - 0.5) };
  // nourrice : contre la façade côté rue, à l'intérieur, face au compteur
  const faceVoie = T.voie === "sud" ? { x: clamp(compteur.x, min.x + 0.6, max.x - 0.6), y: min.y } : T.voie === "nord" ? { x: clamp(compteur.x, min.x + 0.6, max.x - 0.6), y: max.y } : T.voie === "ouest" ? { x: min.x, y: clamp(compteur.y, min.y + 0.6, max.y - 0.6) } : { x: max.x, y: clamp(compteur.y, min.y + 0.6, max.y - 0.6) };
  const nourrice = { x: faceVoie.x - nv.x * 0.45, y: faceVoie.y - nv.y * 0.45 };
  const canalisations: Canalisation[] = [];
  canalisations.push({ genre: "EF", pts: enL(compteur, faceVoie).concat([nourrice]), diametre: "PEHD Ø25" });
  // chauffe-eau : près de la douche (ou du lavabo)
  const douche = app.find((x) => x.genre === "douche" || x.genre === "baignoire") ?? app.find((x) => x.genre === "lavabo");
  const chauffeEau = douche ? { x: douche.p.x + 0.35, y: douche.p.y + 0.35 } : null;
  for (const ap of app) {
    canalisations.push({ genre: "EF", pts: enL(nourrice, ap.p), diametre: ap.genre === "wc" ? "PER Ø12" : "PER Ø16" });
  }
  if (chauffeEau) {
    canalisations.push({ genre: "EF", pts: enL(nourrice, chauffeEau), diametre: "PER Ø16" });
    for (const ap of app.filter((x) => x.genre === "douche" || x.genre === "baignoire" || x.genre === "lavabo" || x.genre === "evier")) {
      canalisations.push({ genre: "EC", pts: enL(chauffeEau, { x: ap.p.x + 0.08, y: ap.p.y + 0.08 }, false), diametre: "PER Ø16" });
    }
  }
  // évacuations : chaque appareil vers la façade la plus proche, regard à 0,8 m du mur
  const sorties: Plomberie["sorties"] = [];
  for (const ap of app) {
    const s = sortieLaPlusProche(a, ap.p);
    const genre = ap.genre === "wc" ? "EV" : "EU";
    const diam = ap.genre === "wc" ? "PVC Ø100" : ap.genre === "lavabo" ? "PVC Ø40" : "PVC Ø50";
    const regard = { x: s.p.x + s.n.x * 0.8, y: s.p.y + s.n.y * 0.8 };
    canalisations.push({ genre, pts: [ap.p, s.p, regard], diametre: diam });
    sorties.push({ p: s.p, genre, regard });
  }
  // regards : un par sortie (regroupés s'ils sont proches)
  const regards: Point[] = [];
  for (const s of sorties) {
    const r = regards.find((q) => Math.hypot(q.x - s.regard.x, q.y - s.regard.y) < 1.2);
    if (r) s.regard = r;
    else regards.push(s.regard);
  }
  return { compteur, nourrice, chauffeEau, appareils: app, canalisations, sorties, regards };
}

// ============================================================================
// Assainissement
// ============================================================================

export type Assainissement = {
  mode: "fosse-puisard" | "fosse-epandage" | "reseau";
  pieces: number;
  occupants: number;
  fosse: { centre: Point; L: number; l: number; h: number; volume: number; u: Point } | null;
  puisard: { centre: Point; diametre: number; profondeur: number } | null;
  epandage: { lignes: { a: Point; b: Point }[]; longueur: number } | null;
  branchement: Point | null;
  regards: Point[];
  collecteurs: { pts: Point[]; diametre: string }[];
  notes: string[];
};

export function calculerAssainissement(a: Analyse, pl: Plomberie): Assainissement {
  const mode = a.reglages.assainissement;
  const T = a.terrain;
  const nv = NORMALE_VOIE[T.voie];
  const { min, max } = a.boite;
  const pp = Math.max(1, a.nbPiecesPrincipales);
  const volume = pp <= 5 ? 3 : 3 + (pp - 5);
  const h = 1.2;
  const l = Math.ceil(Math.sqrt(volume / (2 * h)) * 20) / 20;
  const L = Math.ceil((volume / (h * l)) * 20) / 20;
  const regards = [...pl.regards];
  const collecteurs: Assainissement["collecteurs"] = [];
  const notes: string[] = [];
  // regard collecteur : regard le plus proche de la rue (ou un regard devant la façade côté rue)
  const devant = (p: Point) => p.x * nv.x + p.y * nv.y;
  const faceVoie = T.voie === "sud" ? min.y : T.voie === "nord" ? max.y : T.voie === "ouest" ? min.x : max.x;
  const cxEau = regards.length ? regards.reduce((s, r) => s + r.x, 0) / regards.length : (min.x + max.x) / 2;
  const cyEau = regards.length ? regards.reduce((s, r) => s + r.y, 0) / regards.length : (min.y + max.y) / 2;
  const axeX = T.voie === "sud" || T.voie === "nord";
  const coin = axeX ? { x: Math.max(min.x - 0.8, Math.min(max.x + 0.8, cxEau)), y: faceVoie + nv.y * 1.0 } : { x: faceVoie + nv.x * 1.0, y: Math.max(min.y - 0.8, Math.min(max.y + 0.8, cyEau)) };
  // chaque regard rejoint le regard collecteur en longeant la façade
  const rc = coin;
  if (!regards.some((r) => Math.hypot(r.x - rc.x, r.y - rc.y) < 0.5)) regards.push(rc);
  for (const r of regards) {
    if (Math.hypot(r.x - rc.x, r.y - rc.y) < 0.5) continue;
    // contournement du bâtiment : on passe par l'extérieur (angle du bâtiment si nécessaire)
    const pts: Point[] = [r];
    const dansX = r.x > min.x - 0.3 && r.x < max.x + 0.3, dansY = r.y > min.y - 0.3 && r.y < max.y + 0.3;
    if (axeX) {
      if (dansX && dansY) pts.push(rc);
      else if (devant(r) < devant(rc) - 0.3 && dansX) {
        // regard à l'arrière : on contourne par le côté le plus proche
        const xc = r.x - min.x < max.x - r.x ? min.x - 0.8 : max.x + 0.8;
        pts.push({ x: xc, y: r.y }, { x: xc, y: rc.y });
        if (!regards.some((q) => Math.abs(q.x - xc) < 0.3 && Math.abs(q.y - rc.y) < 0.3)) regards.push({ x: xc, y: rc.y });
      } else pts.push({ x: r.x, y: rc.y });
    } else {
      if (dansX && dansY) pts.push(rc);
      else if (devant(r) < devant(rc) - 0.3 && dansY) {
        const yc = r.y - min.y < max.y - r.y ? min.y - 0.8 : max.y + 0.8;
        pts.push({ x: r.x, y: yc }, { x: rc.x, y: yc });
        if (!regards.some((q) => Math.abs(q.y - yc) < 0.3 && Math.abs(q.x - rc.x) < 0.3)) regards.push({ x: rc.x, y: yc });
      } else pts.push({ x: rc.x, y: r.y });
    }
    pts.push(rc);
    collecteurs.push({ pts, diametre: "PVC Ø100 — pente 2 %" });
  }

  let fosse: Assainissement["fosse"] = null, puisard: Assainissement["puisard"] = null, epandage: Assainissement["epandage"] = null, branchement: Point | null = null;
  const o = T.origine;
  const dansParcelle = (p: Point, r: number) => p.x - r >= o.x + 0.5 && p.x + r <= o.x + T.largeur - 0.5 && p.y - r >= o.y + 0.5 && p.y + r <= o.y + T.profondeur - 0.5;
  if (mode === "reseau") {
    branchement = axeX ? { x: rc.x, y: T.voie === "sud" ? o.y + 0.4 : o.y + T.profondeur - 0.4 } : { x: T.voie === "ouest" ? o.x + 0.4 : o.x + T.largeur - 0.4, y: rc.y };
    collecteurs.push({ pts: [rc, branchement], diametre: "PVC Ø125 — pente 2 %" });
    notes.push("Raccordement au réseau public : boîte de branchement en limite de propriété, autorisation du gestionnaire du réseau.");
  } else {
    // fosse entre la façade côté rue et la rue (accès du camion de vidange), sinon sur le côté
    // V1.8 : sur une vraie parcelle, la fosse et le puisard placés (automatiquement ou à la main) sont repris
    const places = surParcelle(a.projet) ? amenagementsPlan(a.projet) : [];
    const fosseP = places.find((x) => x.type === "fosse");
    const puisardP = places.find((x) => x.type === "puisard");
    let u = axeX ? { x: 1, y: 0 } : { x: 0, y: 1 };
    let centre = { x: rc.x + nv.x * (1.5 + l / 2), y: rc.y + nv.y * (1.5 + l / 2) };
    if (fosseP) {
      centre = fosseP.p;
      const ang = (fosseP.angle * Math.PI) / 180;
      u = { x: Math.cos(ang), y: Math.sin(ang) };
    } else if (!dansParcelle(centre, L / 2 + 0.3)) {
      // pas assez de place devant : à côté du bâtiment
      const cote = axeX ? (rc.x - min.x < max.x - rc.x ? -1 : 1) : rc.y - min.y < max.y - rc.y ? -1 : 1;
      centre = axeX ? { x: (cote < 0 ? min.x : max.x) + cote * (1.5 + L / 2), y: rc.y - nv.y * 2 } : { x: rc.x - nv.x * 2, y: (cote < 0 ? min.y : max.y) + cote * (1.5 + L / 2) };
    }
    fosse = { centre, L, l, h, volume, u };
    const entreeFosse = { x: centre.x - u.x * (L / 2), y: centre.y - u.y * (L / 2) };
    collecteurs.push({ pts: enL(rc, entreeFosse, !axeX), diametre: "PVC Ø100 — pente 2 %" });
    const sortie = { x: centre.x + u.x * (L / 2), y: centre.y + u.y * (L / 2) };
    if (mode === "fosse-puisard") {
      const diametre = a.occupants > 8 ? 2.0 : a.occupants > 5 ? 1.5 : 1.2;
      let pc = { x: sortie.x + u.x * (2.5 + diametre / 2), y: sortie.y + u.y * (2.5 + diametre / 2) };
      if (!dansParcelle(pc, diametre / 2)) pc = { x: centre.x - u.x * (L / 2 + 2.5 + diametre / 2), y: centre.y - u.y * (L / 2 + 2.5 + diametre / 2) };
      const D = puisardP ? puisardP.largeur : diametre;
      if (puisardP) pc = puisardP.p;
      puisard = { centre: pc, diametre: D, profondeur: 3 };
      collecteurs.push({ pts: enL(sortie, pc, !axeX), diametre: "PVC Ø100" });
      const R = regles(a.projet).implantation;
      notes.push(
        `Puisard : au moins ${fr(R.puisardBatiment)} m du bâtiment, ${fr(R.puisardLimite)} m des limites et ${fr(R.puisardPuits)} m de tout puits ou forage (${MENTION_DEFAUT_IMPLANTATION.toLowerCase()}), fond au-dessus de la nappe.`,
      );
    } else {
      const longueur = Math.max(30, pp * 15);
      const n = Math.max(2, Math.ceil(longueur / 15));
      const lignes: { a: Point; b: Point }[] = [];
      const lg = longueur / n;
      for (let i = 0; i < n; i++) {
        const d = (i - (n - 1) / 2) * 1.5;
        const s0 = { x: sortie.x + u.x * 1 + nv.x * d, y: sortie.y + u.y * 1 + nv.y * d };
        lignes.push({ a: s0, b: { x: s0.x + u.x * lg, y: s0.y + u.y * lg } });
      }
      epandage = { lignes, longueur };
      collecteurs.push({ pts: [sortie, { x: sortie.x + u.x, y: sortie.y + u.y }], diametre: "PVC Ø100" });
      notes.push(`Épandage : ${n} tranchées filtrantes de ${String(lg.toFixed(1)).replace(".", ",")} m (graviers 20/40, drains Ø100), à adapter à la perméabilité mesurée du sol.`);
    }
    notes.push(`Fosse septique toutes eaux : ${volume} m³ pour ${pp} pièce(s) principale(s) (3 m³ jusqu'à 5 pièces, +1 m³ par pièce supplémentaire), ${a.occupants} occupant(s) prévus.`);
    notes.push("Ventilation de la fosse (Ø100 en toiture), regards de visite étanches, vidange tous les 2 à 4 ans.");
  }
  return { mode, pieces: pp, occupants: a.occupants, fosse, puisard, epandage, branchement, regards, collecteurs, notes };
}
