/**
 * import/analyse-dxf.ts — DU DXF À LA PROPOSITION (V1.11)
 * ======================================================
 *   - unité : lue dans l'en-tête ($INSUNITS) ou déduite de la taille du dessin et de l'épaisseur des murs,
 *     puis vérifiable avec une cote connue ;
 *   - rôle des calques : d'après le nom (« MURS », « A-WALL », « PORTES », « FEN »…), sinon d'après le contenu
 *     (paires de lignes parallèles = murs, arcs de 60 cm à 1,30 m = portes, cotes, textes…) ;
 *   - murs : paires de lignes parallèles écartées de 5 à 60 cm (l'épaisseur), mises bout à bout ;
 *   - portes : arcs et blocs de porte ; fenêtres : blocs de fenêtre, traits fins dans les ruptures des murs ;
 *   - noms des pièces : textes ; meubles : blocs reconnus par leur nom (lit, table, WC…).
 */

import { boiteDe, UNITES_DXF, type ArcDXF, type DessinDXF, type Pt, type SegDXF } from "./dxf";
import { angleDe, assemblerMurs, separerChassis, traitsDansMurs, resumeProposition, type EtiquettePropose, type Indice, type Morceau, type Proposition } from "./murs";
import { nomDePiece } from "./projet";
import { MOBILIER } from "../catalogue";

export const ROLES = ["murs", "portes", "fenetres", "cotes", "mobilier", "textes", "ignorer"] as const;
export type Role = (typeof ROLES)[number];
export const NOMS_ROLES: Record<Role, string> = { murs: "Murs", portes: "Portes", fenetres: "Fenêtres", cotes: "Cotes", mobilier: "Mobilier", textes: "Noms des pièces", ignorer: "Ignorer" };
export type RoleCalque = { calque: string; role: Role; raison: string };
export type UniteDXF = { cle: string; nom: string; m: number };

export const UNITES: UniteDXF[] = [
  { cle: "mm", nom: "millimètres", m: 0.001 },
  { cle: "cm", nom: "centimètres", m: 0.01 },
  { cle: "m", nom: "mètres", m: 1 },
];

const MOTIFS: [Role, RegExp][] = [
  ["ignorer", /hach|hatch|defpoint|cadre|cartouche|viewport|fenetre.?de.?pr|axe|grille|trame|^tn$|terrain|vrd|topo/i],
  ["cotes", /cot(e|ation)|dim|mesur/i],
  ["portes", /porte|door|^a-door|\bpte/i],
  ["fenetres", /fen[eê]tre|\bfen\b|window|baie|vitr|glaz|chassis|ch[aâ]ssis|^a-glaz/i],
  ["mobilier", /mob|meubl|furn|equip|[ée]quip|sanit|cuisine|^a-furn|^a-flor-fixt/i],
  ["textes", /text|nom|pi[eè]ce|room|libell|annot|[ée]tiq|local|surface/i],
  ["murs", /mur|wall|cloison|ma[cç]on|parpaing|b[ée]ton|structure|poteau|voile|^a-wall|cloisons/i],
];

/** Unité du fichier : en-tête, sinon taille du dessin (une maison fait de 5 à 60 m) */
export function detecterUnite(d: DessinDXF): { unite: UniteDXF; certain: boolean; raison: string } {
  if (d.insunits && UNITES_DXF[d.insunits]) {
    const u = UNITES_DXF[d.insunits];
    const unite = UNITES.find((x) => x.m === u.m) ?? { cle: u.nom, nom: u.nom, m: u.m };
    return { unite, certain: true, raison: `unité indiquée dans le fichier ($INSUNITS = ${d.insunits}, ${u.nom})` };
  }
  if (!d.boite) return { unite: UNITES[2], certain: false, raison: "dessin vide : mètres par défaut" };
  const E = Math.max(d.boite.max.x - d.boite.min.x, d.boite.max.y - d.boite.min.y);
  // épaisseur typique des murs : écart le plus fréquent entre lignes parallèles proches
  const ecarts = ecartsParalleles(d.segs.slice(0, 4000));
  let mieux = UNITES[2], note = Infinity;
  for (const u of UNITES) {
    const taille = E * u.m;
    let s = Math.abs(Math.log(taille / 15)); // 15 m : taille type d'un plan de maison
    if (taille < 3 || taille > 300) s += 3;
    if (ecarts.length) {
      const bons = ecarts.filter((e) => e * u.m >= 0.07 && e * u.m <= 0.45).length / ecarts.length;
      s -= bons * 1.5;
    }
    if (s < note) (note = s), (mieux = u);
  }
  return { unite: mieux, certain: false, raison: `pas d'unité dans le fichier : déduite de la taille du dessin (${Math.round(E).toLocaleString("fr-FR")} unités ≈ ${(E * mieux.m).toFixed(1).replace(".", ",")} m)` };
}

/** Écarts entre segments parallèles proches (unités du fichier), pour deviner l'unité */
function ecartsParalleles(segs: SegDXF[]): number[] {
  const res: number[] = [];
  const info = segs
    .map((s) => {
      const L = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
      return { s, L, th: angleDe(s.a, s.b) };
    })
    .filter((x) => x.L > 0)
    .sort((a, b) => b.L - a.L)
    .slice(0, 600);
  for (let i = 0; i < info.length; i++) {
    let best = Infinity;
    const a = info[i];
    const n = { x: -Math.sin((a.th * Math.PI) / 180), y: Math.cos((a.th * Math.PI) / 180) };
    for (let j = 0; j < info.length; j++) {
      if (i === j) continue;
      const b = info[j];
      const dth = Math.abs(a.th - b.th) % 180;
      if (Math.min(dth, 180 - dth) > 1) continue;
      const d = Math.abs(n.x * (b.s.a.x - a.s.a.x) + n.y * (b.s.a.y - a.s.a.y));
      if (d > 0 && d < best && recouvrement(a.s, b.s, a.th) > 0) best = d;
    }
    if (Number.isFinite(best)) res.push(best);
  }
  return res;
}

function recouvrement(a: SegDXF, b: SegDXF, th: number): number {
  const u = { x: Math.cos((th * Math.PI) / 180), y: Math.sin((th * Math.PI) / 180) };
  const ta = [a.a.x * u.x + a.a.y * u.y, a.b.x * u.x + a.b.y * u.y].sort((x, y) => x - y);
  const tb = [b.a.x * u.x + b.a.y * u.y, b.b.x * u.x + b.b.y * u.y].sort((x, y) => x - y);
  return Math.min(ta[1], tb[1]) - Math.max(ta[0], tb[0]);
}

const NOM_PORTE = /porte|door|^p\d|pte|^dr\b/i;
const NOM_FENETRE = /fen|window|baie|^f\d|chassis|vitr|^win/i;

/** Rôle de chaque calque : d'après son nom, sinon d'après son contenu */
export function devinerRoles(d: DessinDXF, m: number): RoleCalque[] {
  return d.calques.map((c) => {
    for (const [role, re] of MOTIFS) if (re.test(c.nom)) return { calque: c.nom, role, raison: `nom du calque « ${c.nom} »` };
    // d'après le contenu
    const segs = d.segs.filter((s) => s.calque === c.nom && !s.bloc);
    const arcsPorte = d.arcs.filter((a) => a.calque === c.nom && a.r * m >= 0.55 && a.r * m <= 1.35 && Math.abs(balayage(a) - 90) < 25).length;
    const blocsPorte = c.nomsBlocs.filter((n) => NOM_PORTE.test(n)).length;
    const blocsFen = c.nomsBlocs.filter((n) => NOM_FENETRE.test(n)).length;
    if (c.cotes >= 1 && c.cotes * 4 >= c.lignes) return { calque: c.nom, role: "cotes", raison: `${c.cotes} cotes dans ce calque` };
    if (c.textes >= 2 && c.textes >= c.lignes) return { calque: c.nom, role: "textes", raison: `${c.textes} textes dans ce calque` };
    if (blocsFen > 0 && blocsFen >= blocsPorte) return { calque: c.nom, role: "fenetres", raison: `blocs de fenêtres (${c.nomsBlocs.filter((n) => NOM_FENETRE.test(n)).slice(0, 3).join(", ")})` };
    if (blocsPorte > 0) return { calque: c.nom, role: "portes", raison: `blocs de portes (${c.nomsBlocs.filter((n) => NOM_PORTE.test(n)).slice(0, 3).join(", ")})` };
    const longueur = segs.reduce((t, s) => t + Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y), 0) * m;
    // traits courts groupés par 2 ou 3 de même longueur, écartés de moins de 30 cm : châssis de fenêtres
    if (segs.length >= 3 && segs.every((s) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) * m <= 3.5) && fenetresProbables(segs, m)) return { calque: c.nom, role: "fenetres", raison: "traits courts, parallèles et de même longueur, par groupes (châssis)" };
    const apparie = longueurAppariee(segs, m);
    if (longueur > 6 && apparie / longueur >= 0.45 && arcsPorte <= Math.max(2, segs.length / 20)) return { calque: c.nom, role: "murs", raison: `${Math.round(apparie)} m de lignes parallèles écartées de 5 à 50 cm` };
    if (arcsPorte >= 1 && arcsPorte * 6 >= segs.length) return { calque: c.nom, role: "portes", raison: `${arcsPorte} arc(s) de porte` };
    if (c.blocs > 0) return { calque: c.nom, role: "mobilier", raison: `${c.blocs} bloc(s) (${c.nomsBlocs.slice(0, 3).join(", ")})` };
    return { calque: c.nom, role: "ignorer", raison: "contenu non reconnu" };
  });
}

const balayage = (a: ArcDXF) => (((a.a1 - a.a0) % 360) + 360) % 360 || 360;

function longueurAppariee(segs: SegDXF[], m: number): number {
  const morceaux = apparier(segs.slice(0, 3000), m, 0.05, 0.5);
  return morceaux.reduce((t, x) => t + Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y), 0) * 2;
}

function fenetresProbables(segs: SegDXF[], m: number): boolean {
  // chaque trait a un voisin parallèle, proche (< 30 cm), de mêmes extrémités (à 3 cm près)
  const info = segs.map((s) => {
    const th = angleDe(s.a, s.b);
    const u = { x: Math.cos((th * Math.PI) / 180), y: Math.sin((th * Math.PI) / 180) };
    const t = [s.a.x * u.x + s.a.y * u.y, s.b.x * u.x + s.b.y * u.y].sort((a, b) => a - b);
    return { th, u, n: { x: -u.y, y: u.x }, t0: t[0] * m, t1: t[1] * m, d: (-u.y * s.a.x + u.x * s.a.y) * m };
  });
  let jumeaux = 0;
  for (const a of info) {
    const ok = info.some((b) => {
      if (a === b) return false;
      const dth = Math.abs(a.th - b.th) % 180;
      if (Math.min(dth, 180 - dth) > 1) return false;
      const sens = a.u.x * b.u.x + a.u.y * b.u.y > 0 ? 1 : -1;
      const b0 = sens > 0 ? b.t0 : -b.t1, b1 = sens > 0 ? b.t1 : -b.t0;
      const db = sens > 0 ? b.d : -b.d;
      return Math.abs(db - a.d) > 0.005 && Math.abs(db - a.d) < 0.3 && Math.abs(b0 - a.t0) < 0.03 && Math.abs(b1 - a.t1) < 0.03;
    });
    if (ok) jumeaux++;
  }
  return jumeaux >= 0.7 * info.length;
}

/**
 * Paires de lignes parallèles → morceaux d'axe de mur (en mètres). Chaque ligne se partage, sur sa longueur,
 * avec sa voisine parallèle la plus proche de chaque côté (une face de mur ne sert qu'à un mur de chaque côté).
 */
export function apparier(segs: SegDXF[], m: number, eMin = 0.05, eMax = 0.6): Morceau[] {
  type S = { u: Pt; n: Pt; d: number; t0: number; t1: number; th: number; src: SegDXF; couverts: [number, number][][] };
  const L: S[] = [];
  for (const s of segs) {
    const a = { x: s.a.x * m, y: s.a.y * m }, b = { x: s.b.x * m, y: s.b.y * m };
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 0.08) continue;
    const th = angleDe(a, b);
    const rad = (th * Math.PI) / 180;
    const u = { x: Math.cos(rad), y: Math.sin(rad) }, n = { x: -u.y, y: u.x };
    const ta = a.x * u.x + a.y * u.y, tb = b.x * u.x + b.y * u.y;
    L.push({ u, n, d: n.x * a.x + n.y * a.y, t0: Math.min(ta, tb), t1: Math.max(ta, tb), th, src: s, couverts: [[], []] });
  }
  // paires candidates (même direction à 1° près), triées par écart croissant
  const parAngle = new Map<number, S[]>();
  for (const s of L) {
    const k = Math.round(s.th) % 180;
    for (const kk of [k]) (parAngle.get(kk) ?? parAngle.set(kk, []).get(kk)!).push(s);
  }
  const cand: { a: S; b: S; e: number; cle: number }[] = [];
  for (const a of L) {
    const k = Math.round(a.th) % 180;
    for (const kk of [(k + 179) % 180, k, (k + 1) % 180]) {
      for (const b of parAngle.get(kk) ?? []) {
        if (b === a || b.src === a.src) continue;
        const dth = Math.abs(a.th - b.th);
        if (Math.min(dth, 180 - dth) > 1) continue;
        // b exprimé dans le repère de a (les directions peuvent être opposées de ~180°)
        const db = a.n.x * (b.src.a.x * m) + a.n.y * (b.src.a.y * m);
        const e = db - a.d;
        if (e < eMin || e > eMax) continue; // b est du côté +n de a uniquement (chaque paire vue une fois)
        const tb0 = a.u.x * b.src.a.x * m + a.u.y * b.src.a.y * m, tb1 = a.u.x * b.src.b.x * m + a.u.y * b.src.b.y * m;
        const o0 = Math.max(a.t0, Math.min(tb0, tb1)), o1 = Math.min(a.t1, Math.max(tb0, tb1));
        if (o1 - o0 < 0.1) continue;
        // priorité aux paires proches ET de même longueur (les deux faces d'un mur), avant un battant de porte
        // ou un meuble qui longe une seule face
        const ratio = (o1 - o0) / Math.max(a.t1 - a.t0, b.t1 - b.t0);
        cand.push({ a, b, e, cle: e / (0.3 + ratio) });
      }
    }
  }
  cand.sort((x, y) => x.cle - y.cle);
  const res: Morceau[] = [];
  const soustraire = (ints: [number, number][], couverts: [number, number][]) => {
    let r = ints;
    for (const [c0, c1] of couverts) r = r.flatMap(([a, b]) => (c1 <= a || c0 >= b ? [[a, b] as [number, number]] : ([[a, Math.max(a, c0)], [Math.min(b, c1), b]] as [number, number][]).filter(([x, y]) => y - x > 1e-6)));
    return r;
  };
  for (const { a, b, e } of cand) {
    const tb0 = a.u.x * b.src.a.x * m + a.u.y * b.src.a.y * m, tb1 = a.u.x * b.src.b.x * m + a.u.y * b.src.b.y * m;
    const o0 = Math.max(a.t0, Math.min(tb0, tb1)), o1 = Math.min(a.t1, Math.max(tb0, tb1));
    // côté +n de a, côté « vers a » de b ; b peut être orienté à l'envers : ses intervalles sont exprimés en t de a
    const sensB = a.u.x * b.u.x + a.u.y * b.u.y > 0 ? 1 : -1;
    const cotB = b.n.x * a.n.x + b.n.y * a.n.y > 0 ? 1 : 0; // a est du côté −n de b si les normales sont dans le même sens
    const versB = (x: [number, number]): [number, number] => (sensB > 0 ? x : [-x[1], -x[0]]);
    let libres: [number, number][] = [[o0, o1]];
    // une face de mur ne borde qu'un seul mur : une portion de ligne déjà appariée d'un côté ne sert plus de l'autre
    // (un battant de porte ou un meuble contre un mur ne forme pas un second mur)
    libres = soustraire(libres, [...a.couverts[0], ...a.couverts[1]]);
    libres = soustraire(libres, [...b.couverts[0], ...b.couverts[1]].map(versB));
    for (const [t0, t1] of libres) {
      if (t1 - t0 < 0.1) continue;
      const dm = a.d + e / 2;
      const p0 = { x: a.n.x * dm + a.u.x * t0, y: a.n.y * dm + a.u.y * t0 }, p1 = { x: a.n.x * dm + a.u.x * t1, y: a.n.y * dm + a.u.y * t1 };
      res.push({ a: p0, b: p1, e, source: `calque « ${a.src.calque} »` });
      a.couverts[0].push([t0, t1]);
      b.couverts[cotB].push(versB([t0, t1]));
    }
  }
  return res;
}

/** Familles de meubles reconnues par le nom du bloc ; le meuble du catalogue est choisi par ses dimensions */
const MEUBLES: [RegExp, RegExp][] = [
  [/lit|bed/i, /^lit-/],
  [/canap|sofa|couch/i, /^canape-/],
  [/fauteuil|armchair/i, /^fauteuil$/],
  [/table.?basse|coffee|salon.?table/i, /^table-basse/],
  [/table|dining/i, /^table-(?!basse)/],
  [/chevet|nightstand|bedside/i, /^chevet$/],
  [/meuble.?tv|tv|t[ée]l[ée]/i, /^meuble-tv$/],
  [/plaque|cuisson|cooktop|hob/i, /^plaques-cuisson$/],
  [/plan.?(de.?)?travail|worktop|counter/i, /^plan-travail-/],
  [/chaise|chair/i, /^chaise$/],
  [/\bwc\b|wc[_-]|toilet|cuvette/i, /^wc$/],
  [/douche|shower/i, /^douche-/],
  [/baignoire|bath/i, /^baignoire$/],
  [/lavabo|vasque|basin/i, /^(lavabo|meuble-vasque|meuble-double-vasque)$/],
  [/[ée]vier|sink|kitchen/i, /^evier$/],
  [/frigo|r[ée]frig|fridge/i, /^refrigerateur/],
  [/armoire|wardrobe|placard/i, /^armoire-/],
  [/bureau|desk/i, /^bureau$/],
];

/** Meuble du catalogue le plus proche (famille d'après le nom, puis dimensions de la boîte du bloc) */
export function meubleDuCatalogue(nomBloc: string, largeur: number, profondeur: number): string | null {
  const f = MEUBLES.find(([re]) => re.test(nomBloc));
  if (!f) return null;
  const cands = MOBILIER.filter((o) => f[1].test(o.id));
  if (!cands.length) return null;
  const ecart = (o: (typeof cands)[number]) => Math.min(Math.abs(o.largeur - largeur) + Math.abs(o.profondeur - profondeur), Math.abs(o.largeur - profondeur) + Math.abs(o.profondeur - largeur));
  return cands.reduce((m, o) => (ecart(o) < ecart(m) ? o : m), cands[0]).id;
}

export type OptionsDXF = { m: number; roles: Map<string, Role> | Record<string, Role> };

/** Proposition (murs, ouvertures, noms de pièces, meubles) à partir du DXF, de l'unité et des rôles des calques */
export function propositionDXF(d: DessinDXF, o: OptionsDXF): Proposition {
  const m = o.m;
  const roleDe = (c: string): Role => (o.roles instanceof Map ? o.roles.get(c) : o.roles[c]) ?? "ignorer";
  const avertissements: string[] = [];
  const segsMurs = d.segs.filter((s) => roleDe(s.calque) === "murs" && !(s.bloc && (NOM_PORTE.test(s.bloc) || NOM_FENETRE.test(s.bloc))));
  let morceaux = apparier(segsMurs, m);
  // traits fins dans l'épaisseur d'un mur plus épais (châssis de fenêtre dessiné sur le calque des murs)
  const sep = separerChassis(morceaux);
  morceaux = sep.murs;
  const indices: Indice[] = [...sep.indices, ...traitsDansMurs(segsMurs.map((x) => ({ a: { x: x.a.x * m, y: x.a.y * m }, b: { x: x.b.x * m, y: x.b.y * m } })), morceaux)];
  if (!morceaux.length) avertissements.push("Aucune paire de lignes parallèles (murs) trouvée : vérifiez le calque des murs et l'unité.");
  // portes : arcs (calque des portes, ou blocs de portes), blocs de portes
  const M = (q: Pt): Pt => ({ x: q.x * m, y: q.y * m });
  for (const a of d.arcs) {
    const role = roleDe(a.calque);
    const dansBlocPorte = !!a.bloc && NOM_PORTE.test(a.bloc) && role !== "mobilier" && role !== "ignorer";
    if (role !== "portes" && !dansBlocPorte && role !== "murs") continue;
    const r = a.r * m;
    if (r < 0.5 || r > 1.6 || Math.abs(balayage(a) - 90) > 30) continue;
    indices.push({ type: "porte", p: M(a.c), largeur: r, arc: true, source: dansBlocPorte ? `bloc « ${a.bloc} »` : `arc du calque « ${a.calque} »` });
  }
  for (const ins of d.inserts) {
    if (!ins.boite || ins.nom.startsWith("*")) continue;
    const role = roleDe(ins.calque);
    // un bloc du calque mobilier (« ARMOIRE 2 PORTES ») ou ignoré n'est jamais une ouverture
    if (role !== "murs" && role !== "portes" && role !== "fenetres") continue;
    const estPorte = NOM_PORTE.test(ins.nom) || (role === "portes" && !NOM_FENETRE.test(ins.nom));
    const estFen = NOM_FENETRE.test(ins.nom) || (role === "fenetres" && !estPorte);
    if (!estPorte && !estFen) continue;
    // une porte en bloc : son arc suffit déjà (charnière précise) ; le bloc sert si l'arc manque
    if (estPorte && d.arcs.some((a) => a.insert === ins.id && a.r * m >= 0.5)) continue;
    const b = { min: M(ins.boite.min), max: M(ins.boite.max) };
    indices.push({ type: estPorte ? "porte" : "fenetre", p: { x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2 }, boite: b, source: `bloc « ${ins.nom} »` });
  }
  // traits du calque des fenêtres (châssis), par groupes : un indice au milieu de chaque groupe
  const fen = d.segs.filter((s) => roleDe(s.calque) === "fenetres" && !s.bloc);
  for (const s of fen) {
    const a = M(s.a), b = M(s.b);
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 0.3 || L > 4) continue;
    indices.push({ type: "fenetre", p: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, largeur: L, source: `traits du calque « ${s.calque} »` });
  }
  const { murs, ouvertures } = assemblerMurs(morceaux, indices);
  // noms des pièces : textes (calque des textes, sinon tous les textes hors cotes)
  const aCalqueTextes = d.textes.some((t) => roleDe(t.calque) === "textes");
  const etiquettes: EtiquettePropose[] = [];
  for (const t of d.textes) {
    const role = roleDe(t.calque);
    if (aCalqueTextes ? role !== "textes" : role === "cotes" || role === "ignorer") continue;
    const nom = nomDePiece(t.texte);
    if (!nom) continue;
    // le point d'insertion d'un texte est en bas à gauche : on vise le milieu approximatif
    const p = { x: t.p.x * m + (t.texte.length * t.hauteur * m) / 4, y: t.p.y * m + (t.hauteur * m) / 2 };
    etiquettes.push({ id: `imp-nom-${etiquettes.length + 1}`, nom, p, accepte: true, source: `texte « ${t.texte.slice(0, 40)} »` });
  }
  // meubles : blocs du calque mobilier, reconnus par leur nom
  const meubles: Proposition["meubles"] = [];
  let ignores = 0;
  for (const ins of d.inserts) {
    if (roleDe(ins.calque) !== "mobilier" || !ins.boite || ins.nom.startsWith("*")) continue;
    const b = { min: M(ins.boite.min), max: M(ins.boite.max) };
    // dimensions propres du bloc (avant rotation) : boîte « à plat » approchée par l'échelle et la rotation
    const r = (ins.rotation * Math.PI) / 180;
    const W = b.max.x - b.min.x, H = b.max.y - b.min.y;
    const c0 = Math.abs(Math.cos(r)), s0 = Math.abs(Math.sin(r));
    const det = c0 * c0 - s0 * s0;
    const larg = Math.abs(det) > 0.2 ? (W * c0 - H * s0) / det : W, prof = Math.abs(det) > 0.2 ? (H * c0 - W * s0) / det : H;
    const id = meubleDuCatalogue(ins.nom, Math.abs(larg), Math.abs(prof));
    if (!id) {
      ignores++;
      continue;
    }
    meubles.push({ id: `imp-meuble-${meubles.length + 1}`, catalogueId: id, x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, rotation: ins.rotation, accepte: true, source: `bloc « ${ins.nom} »` });
  }
  if (ignores) avertissements.push(`${ignores} meuble(s) du plan non reconnu(s) par leur nom : à poser depuis la bibliothèque.`);
  const res: Proposition = { murs, ouvertures: ouvertures.map((x) => ({ ...x, type: x.type ?? "fenetre" })), etiquettes, meubles, avertissements };
  // les ruptures sans symbole gardent leur marque « à vérifier » : le type définitif dépend du côté (projet.ts)
  res.resume = resumeProposition(res);
  return res;
}

/** Cotes du fichier (pour vérifier l'unité) : valeur mesurée dans le fichier, en mètres selon l'unité choisie */
export function cotesDuFichier(d: DessinDXF, m: number): { valeur: number; texte: string; a: Pt; b: Pt }[] {
  return d.cotes
    .map((c) => {
      const v = c.valeur ?? Math.hypot(c.b.x - c.a.x, c.b.y - c.a.y);
      return { valeur: v * m, texte: c.texte, a: { x: c.a.x * m, y: c.a.y * m }, b: { x: c.b.x * m, y: c.b.y * m } };
    })
    .filter((c) => c.valeur > 0.3)
    .sort((a, b) => b.valeur - a.valeur);
}

/** Valeur lisible d'un texte de cote (« 4,20 », « 420 », « 4.20 m ») en nombre, ou null */
export function valeurTexteCote(t: string): number | null {
  const x = t.replace(/\s/g, "").match(/(\d+(?:[.,]\d+)?)/);
  return x ? parseFloat(x[1].replace(",", ".")) : null;
}

/**
 * Contrôle de l'échelle avec une cote connue : la cote mesure `mesureM` mètres dans le fichier (unité choisie),
 * elle vaut `reelleM` mètres en vrai. Renvoie le facteur à appliquer et l'écart (%).
 */
export function controleCote(mesureM: number, reelleM: number): { facteur: number; ecart: number; ok: boolean } {
  const facteur = reelleM / mesureM;
  const ecart = (mesureM / reelleM - 1) * 100;
  return { facteur, ecart, ok: Math.abs(ecart) <= 2 };
}

/** Le dessin d'origine en SVG (calque de fond), en mètres ; y vers le haut ramené au repère de l'image */
export function svgFond(d: DessinDXF, m: number, roles: Map<string, Role> | Record<string, Role>, o: { decalage?: Pt } = {}): { svg: string; x: number; y: number; largeur: number; hauteur: number } | null {
  const roleDe = (c: string): Role => (roles instanceof Map ? roles.get(c) : roles[c]) ?? "ignorer";
  const pts: Pt[] = [];
  for (const s of d.segs) if (roleDe(s.calque) !== "ignorer") pts.push(s.a, s.b);
  for (const a of d.arcs) if (roleDe(a.calque) !== "ignorer") pts.push({ x: a.c.x - a.r, y: a.c.y - a.r }, { x: a.c.x + a.r, y: a.c.y + a.r });
  if (!pts.length) return null;
  const b0 = boiteDe(pts);
  const dx = o.decalage?.x ?? 0, dy = o.decalage?.y ?? 0;
  const X0 = b0.min.x * m + dx - 0.5, Y0 = b0.min.y * m + dy - 0.5;
  const W = (b0.max.x - b0.min.x) * m + 1, H = (b0.max.y - b0.min.y) * m + 1;
  const k = 100; // 1 unité SVG = 1 cm
  const X = (x: number) => Math.round((x * m + dx - X0) * k);
  const Y = (y: number) => Math.round((Y0 + H - (y * m + dy)) * k);
  const couleur: Record<Role, string> = { murs: "#1b1b1b", portes: "#8a5a00", fenetres: "#1d5fa8", cotes: "#7a7a7a", mobilier: "#9a9a9a", textes: "#444", ignorer: "#bbb" };
  const chemins = new Map<Role, string[]>();
  let nb = 0;
  for (const s of d.segs) {
    const r = roleDe(s.calque);
    if (r === "ignorer" || ++nb > 60000) continue;
    (chemins.get(r) ?? chemins.set(r, []).get(r)!).push(`M${X(s.a.x)} ${Y(s.a.y)}L${X(s.b.x)} ${Y(s.b.y)}`);
  }
  for (const a of d.arcs) {
    const r = roleDe(a.calque);
    if (r === "ignorer") continue;
    const sw = balayage(a);
    const p0 = { x: a.c.x + a.r * Math.cos((a.a0 * Math.PI) / 180), y: a.c.y + a.r * Math.sin((a.a0 * Math.PI) / 180) };
    const p1 = { x: a.c.x + a.r * Math.cos((a.a1 * Math.PI) / 180), y: a.c.y + a.r * Math.sin((a.a1 * Math.PI) / 180) };
    const R = Math.round(a.r * m * k);
    const c = chemins.get(r) ?? chemins.set(r, []).get(r)!;
    if (sw >= 359.9) c.push(`M${X(a.c.x) - R} ${Y(a.c.y)}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0`);
    else c.push(`M${X(p0.x)} ${Y(p0.y)}A${R} ${R} 0 ${sw > 180 ? 1 : 0} 0 ${X(p1.x)} ${Y(p1.y)}`);
  }
  const textes = d.textes
    .filter((t) => roleDe(t.calque) !== "ignorer")
    .slice(0, 400)
    .map((t) => `<text x="${X(t.p.x)}" y="${Y(t.p.y)}" font-size="${Math.max(8, Math.round(t.hauteur * m * k))}" fill="#444" font-family="sans-serif">${t.texte.replace(/[<&>"]/g, " ").slice(0, 60)}</text>`)
    .join("");
  const corps = [...chemins.entries()].map(([r, l]) => `<path d="${l.join("")}" fill="none" stroke="${couleur[r]}" stroke-width="${r === "murs" ? 2 : 1.4}"/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(W * k)} ${Math.round(H * k)}" width="${Math.round(W * k)}" height="${Math.round(H * k)}"><rect width="100%" height="100%" fill="#fff"/>${corps}${textes}</svg>`;
  return { svg, x: X0, y: Y0, largeur: W, hauteur: H };
}

/** Recentre le plan importé près de l'origine (le coin bas-gauche des murs en 0,0) */
export function decalageVersOrigine(p: Proposition): Pt {
  const pts = p.murs.flatMap((w) => [w.a, w.b]);
  if (!pts.length) return { x: 0, y: 0 };
  const b = boiteDe(pts);
  return { x: -Math.round(b.min.x * 100) / 100, y: -Math.round(b.min.y * 100) / 100 };
}

/** Applique un décalage à toute la proposition */
export function decalerProposition(p: Proposition, d: Pt): Proposition {
  const D = (q: Pt) => ({ x: Math.round((q.x + d.x) * 1000) / 1000, y: Math.round((q.y + d.y) * 1000) / 1000 });
  return { ...p, murs: p.murs.map((w) => ({ ...w, a: D(w.a), b: D(w.b) })), etiquettes: p.etiquettes.map((e) => ({ ...e, p: D(e.p) })), meubles: p.meubles.map((x) => ({ ...x, ...D(x) })) };
}
