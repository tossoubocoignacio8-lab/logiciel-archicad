/**
 * import/murs.ts — DES MORCEAUX DE MURS AU PLAN (V1.11, commun au DXF et aux images)
 * ==================================================================================
 * Entrée : des « morceaux » d'axe de mur (avec leur épaisseur), trouvés dans un DXF (paires de lignes
 * parallèles) ou dans une image (traits épais), et des « indices » d'ouvertures (arcs de portes, blocs, traits
 * de fenêtres).
 *   1. les morceaux alignés et de même épaisseur sont regroupés ; une rupture de 0,40 à 3,50 m entre deux
 *      morceaux est une ouverture (porte si un arc ou un bloc de porte la touche, fenêtre si un bloc ou des
 *      traits de fenêtre s'y trouvent, à préciser sinon) ;
 *   2. les extrémités sont raccordées aux murs voisins (angles et murs en T, sur l'axe) ;
 *   3. les ouvertures sont rapportées à leur mur (distance du début du mur au centre).
 * Tout est en mètres, repère du plan (y vers le haut).
 */

export type Pt = { x: number; y: number };
export type Morceau = { a: Pt; b: Pt; e: number; source: string };
export type Indice = {
  type: "porte" | "fenetre";
  p: Pt; // centre (bloc, traits) ou charnière (arc de porte)
  largeur?: number; // rayon de l'arc, longueur des traits
  boite?: { min: Pt; max: Pt }; // bloc : largeur prise le long du mur
  arc?: boolean;
  source: string;
};
export type TypeOuverture = "porte" | "fenetre";
export type MurPropose = { id: string; a: Pt; b: Pt; epaisseur: number; accepte: boolean; source: string; exterieur?: boolean };
export type OuverturePropose = { id: string; type: TypeOuverture; murId: string; position: number; largeur: number; accepte: boolean; aVerifier?: string; source: string };
export type OuvertureBrute = Omit<OuverturePropose, "type"> & { type: TypeOuverture | null };
export type EtiquettePropose = { id: string; nom: string; p: Pt; accepte: boolean; source: string };
export type Proposition = {
  murs: MurPropose[];
  ouvertures: OuverturePropose[];
  etiquettes: EtiquettePropose[];
  meubles: { id: string; catalogueId: string; x: number; y: number; rotation: number; accepte: boolean; source: string }[];
  avertissements: string[];
  /** compte rendu court (« 18 murs, 9 portes, 7 fenêtres… ») */
  resume?: string;
};

export type OptionsAssemblage = {
  /** rupture minimale tenue pour une ouverture (m) */
  ruptureMin?: number;
  /** rupture maximale franchie par un même mur (m) */
  ruptureMax?: number;
  /** test propre à la source pour une rupture sans indice (image : arc ou traits sous la rupture) */
  /** (cote : côté du mur vers lequel la porte s'ouvre, +1 = côté de la normale n) */
  testerRupture?: (axe: { u: Pt; n: Pt; d: number; e: number }, t0: number, t1: number) => TypeOuverture | { type: TypeOuverture; cote: number } | null;
};

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;

type Groupe = { theta: number; u: Pt; n: Pt; d: number; e: number; poids: number; ints: { t0: number; t1: number; source: string }[] };
type Rupture = { t0: number; t1: number; type: TypeOuverture | null; source: string; largeur?: number; cote?: number };
type MurBrut = { u: Pt; n: Pt; d: number; e: number; t0: number; t1: number; ruptures: Rupture[]; source: string };

export function angleDe(a: Pt, b: Pt): number {
  let t = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  t = ((t % 180) + 180) % 180;
  return t >= 179.999 ? 0 : t;
}
const ecartAngle = (a: number, b: number) => {
  const d = Math.abs(a - b) % 180;
  return Math.min(d, 180 - d);
};

/** Regroupe les morceaux alignés (même direction à 1,5° près, même axe à 6 cm près, même épaisseur à 6 cm près) */
function grouper(morceaux: Morceau[]): Groupe[] {
  const groupes: Groupe[] = [];
  const tries = [...morceaux].sort((a, b) => Math.hypot(b.b.x - b.a.x, b.b.y - b.a.y) - Math.hypot(a.b.x - a.a.x, a.b.y - a.a.y));
  for (const m of tries) {
    const L = Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y);
    if (L < 1e-6) continue;
    const th = angleDe(m.a, m.b);
    const tolD = Math.min(0.06, Math.max(0.02, m.e / 3.5)); // deux cloisons décalées de 5 cm restent distinctes
    let g = groupes.find((x) => ecartAngle(x.theta, th) <= 1.5 && Math.abs(dot(x.n, m.a) - x.d) <= tolD && Math.abs(dot(x.n, m.b) - x.d) <= tolD && Math.abs(x.e - m.e) <= Math.max(0.05, 0.3 * x.e));
    if (!g) {
      const rad = (th * Math.PI) / 180;
      const u = { x: Math.cos(rad), y: Math.sin(rad) };
      const n = { x: -u.y, y: u.x };
      g = { theta: th, u, n, d: (dot(n, m.a) + dot(n, m.b)) / 2, e: m.e, poids: 0, ints: [] };
      groupes.push(g);
    }
    const t0 = dot(g.u, m.a), t1 = dot(g.u, m.b);
    g.ints.push({ t0: Math.min(t0, t1), t1: Math.max(t0, t1), source: m.source });
    // axe et épaisseur moyens, pondérés par la longueur
    const dm = (dot(g.n, m.a) + dot(g.n, m.b)) / 2;
    g.d = (g.d * g.poids + dm * L) / (g.poids + L);
    g.e = (g.e * g.poids + m.e * L) / (g.poids + L);
    g.poids += L;
  }
  return groupes;
}

/** Les morceaux d'un groupe mis bout à bout ; les ruptures deviennent des ouvertures (ou séparent deux murs) */
function chainer(g: Groupe, o: Required<Pick<OptionsAssemblage, "ruptureMin" | "ruptureMax">>): MurBrut[] {
  const ints = [...g.ints].sort((a, b) => a.t0 - b.t0);
  const res: MurBrut[] = [];
  let cur: MurBrut | null = null;
  for (const it of ints) {
    if (!cur) {
      cur = { u: g.u, n: g.n, d: g.d, e: g.e, t0: it.t0, t1: it.t1, ruptures: [], source: it.source };
      continue;
    }
    const ecart = it.t0 - cur.t1;
    if (ecart <= o.ruptureMin) cur.t1 = Math.max(cur.t1, it.t1);
    else if (ecart <= o.ruptureMax) {
      cur.ruptures.push({ t0: cur.t1, t1: it.t0, type: null, source: "rupture du mur" });
      cur.t1 = Math.max(cur.t1, it.t1);
    } else {
      res.push(cur);
      cur = { u: g.u, n: g.n, d: g.d, e: g.e, t0: it.t0, t1: it.t1, ruptures: [], source: it.source };
    }
  }
  if (cur) res.push(cur);
  return res;
}

const pointDe = (m: MurBrut, t: number): Pt => ({ x: m.n.x * m.d + m.u.x * t, y: m.n.y * m.d + m.u.y * t });

/** Intersection des axes infinis de deux murs (null s'ils sont presque parallèles) */
function croisement(a: MurBrut, b: MurBrut): Pt | null {
  const det = a.u.x * b.u.y - a.u.y * b.u.x;
  if (Math.abs(det) < Math.sin((20 * Math.PI) / 180)) return null;
  const pa = pointDe(a, 0), pb = pointDe(b, 0);
  const s = ((pb.x - pa.x) * b.u.y - (pb.y - pa.y) * b.u.x) / det;
  return { x: pa.x + a.u.x * s, y: pa.y + a.u.y * s };
}

/** Raccorde les extrémités sur l'axe des murs voisins (angles, murs en T) */
function raccorder(murs: MurBrut[]) {
  for (let passe = 0; passe < 2; passe++) {
    for (const w of murs) {
      for (const bout of ["t0", "t1"] as const) {
        const E = pointDe(w, w[bout]);
        let mieux: { v: MurBrut; X: Pt; dist: number; tv: number } | null = null;
        for (const v of murs) {
          if (v === w) continue;
          const X = croisement(w, v);
          if (!X) continue;
          const dist = Math.hypot(X.x - E.x, X.y - E.y);
          const marge = v.e / 2 + w.e / 2 + 0.15;
          if (dist > marge) continue;
          const tv = dot(v.u, X);
          if (tv < v.t0 - w.e / 2 - 0.15 || tv > v.t1 + w.e / 2 + 0.15) continue;
          // le bout ne doit pas « traverser » son mur : le nouveau point reste du même côté du milieu
          const tw = dot(w.u, X);
          const milieu = (w.t0 + w.t1) / 2;
          if ((bout === "t0" && tw > milieu) || (bout === "t1" && tw < milieu)) continue;
          if (!mieux || dist < mieux.dist) mieux = { v, X, dist, tv };
        }
        if (!mieux) continue;
        w[bout] = dot(w.u, mieux.X);
        // angle : le voisin est prolongé jusqu'au croisement
        if (mieux.tv < mieux.v.t0) mieux.v.t0 = mieux.tv;
        if (mieux.tv > mieux.v.t1) mieux.v.t1 = mieux.tv;
      }
    }
  }
}

/** Longueur d'une boîte le long de la direction u */
const etendue = (b: { min: Pt; max: Pt }, u: Pt) => {
  const c = [b.min, { x: b.max.x, y: b.min.y }, b.max, { x: b.min.x, y: b.max.y }].map((q) => dot(u, q));
  return Math.max(...c) - Math.min(...c);
};

/**
 * Assemble les morceaux en murs et place les ouvertures. Les ruptures sans indice restent « à préciser »
 * (type null) : la décision (fenêtre sur un mur extérieur, passage sur une cloison) est prise quand les pièces
 * sont connues (voir projet.ts).
 */
export function assemblerMurs(morceaux: Morceau[], indices: Indice[], opts: OptionsAssemblage = {}): { murs: MurPropose[]; ouvertures: OuvertureBrute[] } {
  const o = { ruptureMin: opts.ruptureMin ?? 0.4, ruptureMax: opts.ruptureMax ?? 3.5 };
  const groupes = grouper(morceaux.filter((m) => m.e >= 0.04 && m.e <= 0.7));
  let bruts = groupes.flatMap((g) => chainer(g, o));
  // indices d'ouvertures dans les ruptures
  const utilises = new Set<Indice>();
  for (const w of bruts) {
    for (const r of w.ruptures) {
      const L = r.t1 - r.t0;
      for (const ind of indices) {
        const dn = Math.abs(dot(w.n, ind.p) - w.d);
        const t = dot(w.u, ind.p);
        if (ind.arc) {
          // charnière près d'un tableau de la rupture, rayon proche de la largeur
          const pres = Math.min(Math.abs(t - r.t0), Math.abs(t - r.t1)) <= 0.3 && dn <= w.e / 2 + 0.3;
          if (pres && ind.largeur && ind.largeur >= 0.6 * L && ind.largeur <= 1.4 * L) {
            r.type = "porte";
            r.source = ind.source;
            // la charnière (centre de l'arc) est sur la face vers laquelle la porte s'ouvre
            if (Math.abs(dot(w.n, ind.p) - w.d) > 0.01) r.cote = Math.sign(dot(w.n, ind.p) - w.d);
            utilises.add(ind);
          }
        } else if (dn <= w.e / 2 + 0.4 && t >= r.t0 - 0.2 && t <= r.t1 + 0.2) {
          if (r.type !== "porte" || ind.type === "porte") {
            r.type = ind.type;
            r.source = ind.source;
          }
          utilises.add(ind);
        }
      }
      if (!r.type && opts.testerRupture) {
        const ty = opts.testerRupture({ u: w.u, n: w.n, d: w.d, e: w.e }, r.t0, r.t1);
        if (ty) {
          r.type = typeof ty === "string" ? ty : ty.type;
          if (typeof ty !== "string") r.cote = ty.cote;
          r.source = "symbole dans la rupture";
        }
      }
    }
  }
  // rupture sans symbole bordée de murs perpendiculaires des deux côtés (deux cloisons alignées de part et
  // d'autre d'un couloir) : ce ne sont pas des ouvertures, mais deux murs distincts
  const bordee = (w: MurBrut, t: number) => {
    const P = pointDe(w, t);
    return bruts.some((v) => {
      if (v === w || ecartAngle(Math.atan2(v.u.y, v.u.x) * (180 / Math.PI), Math.atan2(w.u.y, w.u.x) * (180 / Math.PI)) < 30) return false;
      const tv = dot(v.u, P);
      return tv >= v.t0 - 0.1 && tv <= v.t1 + 0.1 && Math.abs(dot(v.n, P) - v.d) <= v.e / 2 + 0.08;
    });
  };
  for (const w of bruts) for (const r of w.ruptures) if (!r.type && bordee(w, r.t0) && bordee(w, r.t1)) r.source = "entre deux murs";
  // grandes ruptures sans symbole, ou bordées de murs : on sépare les murs
  bruts = bruts.flatMap((w) => {
    const res: MurBrut[] = [];
    let cur: MurBrut = { ...w, ruptures: [] };
    for (const r of w.ruptures) {
      if (!r.type && (r.t1 - r.t0 > 2.2 || r.source === "entre deux murs")) {
        res.push({ ...cur, t1: r.t0 });
        cur = { ...w, t0: r.t1, ruptures: [] };
      } else cur.ruptures.push(r);
    }
    res.push({ ...cur, t1: w.t1 });
    return res.filter((x) => x.t1 - x.t0 > 0.05);
  });
  // morceaux plus courts que épais (tableaux d'ouvertures, bouts de murs) : écartés avant les raccords
  bruts = bruts.filter((w) => w.t1 - w.t0 >= Math.max(0.2, 1.5 * w.e));
  raccorder(bruts);
  bruts = bruts.filter((w) => w.t1 - w.t0 >= 0.25);
  // un mur qui en chevauche un autre plus long, parallèle (battant de porte apparié avec une face de mur…) : écarté
  bruts = bruts.filter((w) => {
    const L = w.t1 - w.t0;
    return !bruts.some((v) => {
      if (v === w || v.t1 - v.t0 <= L || ecartAngle(Math.atan2(v.u.y, v.u.x) * (180 / Math.PI), Math.atan2(w.u.y, w.u.x) * (180 / Math.PI)) > 3) return false;
      const a = pointDe(w, w.t0), b = pointDe(w, w.t1);
      const ecart = Math.max(Math.abs(dot(v.n, a) - v.d), Math.abs(dot(v.n, b) - v.d));
      if (ecart >= (v.e + w.e) / 2 - 0.01) return false;
      const ta = dot(v.u, a), tb = dot(v.u, b);
      return Math.min(v.t1, Math.max(ta, tb)) - Math.max(v.t0, Math.min(ta, tb)) > 0.5 * L;
    });
  });

  // sens du mur : une porte intérieure s'ouvre vers la gauche du mur (sa normale n) ; on retourne le mur si
  // ses portes s'ouvrent en majorité de l'autre côté (le débattement dessiné est ainsi conservé)
  bruts = bruts.map((w) => {
    const somme = w.ruptures.reduce((t, r) => t + (r.type === "porte" ? r.cote ?? 0 : 0), 0);
    if (somme >= 0) return w;
    const u = { x: -w.u.x, y: -w.u.y }, n = { x: -w.n.x, y: -w.n.y };
    return { ...w, u, n, d: -w.d, t0: -w.t1, t1: -w.t0, ruptures: w.ruptures.map((r) => ({ ...r, t0: -r.t1, t1: -r.t0, cote: r.cote === undefined ? undefined : -r.cote })).reverse() };
  });
  const murs: MurPropose[] = [];
  const ouvertures: OuvertureBrute[] = [];
  let no = 0;
  bruts.forEach((w, i) => {
    const id = `imp-mur-${i + 1}`;
    const a = pointDe(w, w.t0), b = pointDe(w, w.t1);
    murs.push({ id, a: { x: r3(a.x), y: r3(a.y) }, b: { x: r3(b.x), y: r3(b.y) }, epaisseur: r3(Math.max(0.05, Math.round(w.e * 100) / 100)), accepte: true, source: w.source });
    for (const r of w.ruptures) {
      const pos = (r.t0 + r.t1) / 2 - w.t0;
      const largeur = r.t1 - r.t0;
      if (pos - largeur / 2 < -0.01 || pos + largeur / 2 > w.t1 - w.t0 + 0.01) continue;
      ouvertures.push({ id: `imp-ouv-${++no}`, type: r.type, murId: id, position: r3(pos), largeur: r3(largeur), accepte: true, source: r.source, ...(r.type ? {} : { aVerifier: "rupture du mur sans symbole" }) });
    }
  });
  // indices hors des ruptures (mur dessiné continu sous le symbole) : ouverture au droit de l'indice
  for (const ind of indices) {
    if (utilises.has(ind)) continue;
    let mieux: { w: MurBrut; i: number; dist: number } | null = null;
    bruts.forEach((w, i) => {
      const t = dot(w.u, ind.p);
      if (t < w.t0 || t > w.t1) return;
      const dist = Math.abs(dot(w.n, ind.p) - w.d);
      if (dist > w.e / 2 + (ind.arc ? 0.25 : 0.45)) return;
      if (!mieux || dist < mieux.dist) mieux = { w, i, dist };
    });
    if (!mieux) continue;
    const { w, i } = mieux as { w: MurBrut; i: number; dist: number };
    const id = `imp-mur-${i + 1}`;
    const largeur = ind.boite ? etendue(ind.boite, w.u) : ind.largeur ?? (ind.type === "porte" ? 0.9 : 1.2);
    if (largeur < 0.4 || largeur > 4) continue;
    // arc de porte : la charnière est au bord de l'ouverture ; on centre du côté de la feuille
    let t = dot(w.u, ind.p);
    if (ind.arc) t = t + (t - w.t0 < (w.t1 - w.t0) / 2 ? largeur / 2 : -largeur / 2);
    const pos = t - w.t0;
    const L = w.t1 - w.t0;
    if (pos - largeur / 2 < 0 || pos + largeur / 2 > L) continue;
    if (ouvertures.some((x) => x.murId === id && Math.abs(x.position - pos) < (x.largeur + largeur) / 2)) continue;
    ouvertures.push({ id: `imp-ouv-${++no}`, type: ind.type, murId: id, position: r3(pos), largeur: r3(largeur), accepte: true, source: ind.source });
  }
  return { murs, ouvertures };
}

/** Point d'un mur proposé à la distance t de son début */
export const pointSurMurPropose = (m: MurPropose, t: number): Pt => {
  const L = Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y) || 1;
  return { x: m.a.x + ((m.b.x - m.a.x) * t) / L, y: m.a.y + ((m.b.y - m.a.y) * t) / L };
};

/** Résumé court d'une proposition */
export function resumeProposition(p: Proposition): string {
  const m = p.murs.filter((x) => x.accepte).length;
  const po = p.ouvertures.filter((x) => x.accepte && x.type === "porte").length;
  const fe = p.ouvertures.filter((x) => x.accepte && x.type === "fenetre").length;
  const av = p.ouvertures.filter((x) => x.accepte && x.aVerifier).length;
  const et = p.etiquettes.filter((x) => x.accepte).length;
  return `${m} mur(s), ${po} porte(s), ${fe} fenêtre(s)${av ? ` (dont ${av} à vérifier)` : ""}, ${et} nom(s) de pièce`;
}

/**
 * Châssis de fenêtres : morceaux nettement plus fins qu'un mur dans lequel ils sont entièrement contenus
 * (traits du châssis appariés entre eux ou avec une face du mur). Ils deviennent des indices de fenêtre.
 */
export function separerChassis(morceaux: Morceau[]): { murs: Morceau[]; indices: Indice[] } {
  const indices: Indice[] = [];
  const murs = morceaux.filter((x) => {
    const c = { x: (x.a.x + x.b.x) / 2, y: (x.a.y + x.b.y) / 2 };
    const th = angleDe(x.a, x.b);
    const Lx = Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y);
    // murs plus épais, alignés, dont la bande contient le morceau : le morceau est dedans, ou entre deux d'entre eux
    const hotes = morceaux.flatMap((w) => {
      if (w === x || w.e < x.e * 1.45 || ecartAngle(angleDe(w.a, w.b), th) > 2) return [];
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
      const n = { x: -u.y, y: u.x };
      const off = (q: Pt) => Math.abs(n.x * (q.x - w.a.x) + n.y * (q.y - w.a.y));
      if (off(x.a) > w.e / 2 + 0.02 || off(x.b) > w.e / 2 + 0.02) return [];
      const t = (q: Pt) => u.x * (q.x - w.a.x) + u.y * (q.y - w.a.y);
      const ta = Math.min(t(x.a), t(x.b)), tb = Math.max(t(x.a), t(x.b));
      return [{ ta, tb, L }];
    });
    const dedans = hotes.some((h) => h.ta >= -0.05 && h.tb <= h.L + 0.05);
    const avant = hotes.some((h) => h.ta >= h.L - 0.05 && h.ta <= h.L + 0.2); // un mur finit juste avant
    const apres = hotes.some((h) => h.tb <= 0.05 && h.tb >= -0.2); // un mur commence juste après
    const chassis = dedans || (avant && apres && Lx <= 3.5);
    if (chassis) indices.push({ type: "fenetre", p: c, largeur: Lx, source: "châssis dans le mur" });
    return !chassis;
  });
  return { murs, indices };
}

/**
 * Traits parallèles dessinés DANS l'épaisseur d'un mur (le trait du milieu d'un châssis, quand les faces du mur
 * passent devant la fenêtre) : indices de fenêtre au droit du trait.
 */
export function traitsDansMurs(traits: { a: Pt; b: Pt }[], murs: Morceau[]): Indice[] {
  const res: Indice[] = [];
  for (const s of traits) {
    const L = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
    if (L < 0.3 || L > 3.5) continue;
    const th = angleDe(s.a, s.b);
    const hote = murs.find((w) => {
      if (w.e < 0.09 || ecartAngle(angleDe(w.a, w.b), th) > 2) return false;
      const Lw = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      const u = { x: (w.b.x - w.a.x) / Lw, y: (w.b.y - w.a.y) / Lw };
      const n = { x: -u.y, y: u.x };
      const off = (q: Pt) => Math.abs(n.x * (q.x - w.a.x) + n.y * (q.y - w.a.y));
      const t = (q: Pt) => u.x * (q.x - w.a.x) + u.y * (q.y - w.a.y);
      const marge = w.e / 2 - Math.max(0.025, w.e * 0.2);
      return off(s.a) <= marge && off(s.b) <= marge && Math.min(t(s.a), t(s.b)) >= -0.05 && Math.max(t(s.a), t(s.b)) <= Lw + 0.05;
    });
    if (hote) res.push({ type: "fenetre", p: { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }, largeur: L, source: "trait de châssis dans le mur" });
  }
  return res;
}

/** Mise à l'échelle de toute la proposition (correction d'unité ou d'échelle avec une cote connue) */
export function echelonnerProposition(p: Proposition, f: number): Proposition {
  const S = (q: Pt) => ({ x: Math.round(q.x * f * 1000) / 1000, y: Math.round(q.y * f * 1000) / 1000 });
  return {
    ...p,
    murs: p.murs.map((w) => ({ ...w, a: S(w.a), b: S(w.b), epaisseur: Math.round(w.epaisseur * f * 1000) / 1000 })),
    ouvertures: p.ouvertures.map((o) => ({ ...o, position: Math.round(o.position * f * 1000) / 1000, largeur: Math.round(o.largeur * f * 1000) / 1000 })),
    etiquettes: p.etiquettes.map((e) => ({ ...e, p: S(e.p) })),
    meubles: p.meubles.map((m) => ({ ...m, ...S(m) })),
  };
}
