/**
 * import/dxf.ts — LECTURE D'UN PLAN DXF (V1.11)
 * =============================================
 * Lit un fichier DXF texte (AutoCAD ou autre logiciel) : en-tête (unité $INSUNITS), blocs, et les entités
 * utiles d'un plan d'architecture — lignes, polylignes (avec arrondis), arcs, cercles, blocs insérés
 * (portes, fenêtres, meubles : leurs traits sont « éclatés » dans le plan), textes et cotes.
 * Les coordonnées restent dans l'unité du fichier : la conversion en mètres se fait après le choix de l'unité.
 * Les calques sont recensés, avec le contenu de chacun, pour l'écran de correspondance.
 */

export type Pt = { x: number; y: number };
export type SegDXF = { a: Pt; b: Pt; calque: string; bloc?: string; insert?: number };
export type ArcDXF = { c: Pt; r: number; a0: number; a1: number; calque: string; bloc?: string; insert?: number }; // angles en degrés (sens trigonométrique)
export type InsertDXF = { id: number; nom: string; calque: string; p: Pt; echelle: Pt; rotation: number; boite: { min: Pt; max: Pt } | null };
export type TexteDXF = { p: Pt; texte: string; hauteur: number; calque: string };
export type CoteDXF = { a: Pt; b: Pt; valeur: number | null; texte: string; calque: string };
export type CalqueDXF = { nom: string; lignes: number; longueur: number; arcs: number; blocs: number; textes: number; cotes: number; nomsBlocs: string[] };

export type DessinDXF = {
  insunits: number | null; // code d'unité de l'en-tête (4 = mm, 5 = cm, 6 = m…), null s'il manque
  segs: SegDXF[];
  arcs: ArcDXF[];
  inserts: InsertDXF[];
  textes: TexteDXF[];
  cotes: CoteDXF[];
  calques: CalqueDXF[];
  boite: { min: Pt; max: Pt } | null;
  avertissements: string[];
};

/** Unités DXF ($INSUNITS) → mètres */
export const UNITES_DXF: Record<number, { nom: string; m: number }> = {
  1: { nom: "pouces", m: 0.0254 },
  2: { nom: "pieds", m: 0.3048 },
  4: { nom: "mm", m: 0.001 },
  5: { nom: "cm", m: 0.01 },
  6: { nom: "m", m: 1 },
  14: { nom: "dm", m: 0.1 },
};

type Paire = { code: number; v: string };
type Entite = { type: string; p: Paire[] };

const MAX_ENTITES = 200_000;

function paires(texte: string): Paire[] {
  const l = texte.replace(/\r/g, "").split("\n");
  const res: Paire[] = [];
  for (let i = 0; i + 1 < l.length; i += 2) {
    const code = parseInt(l[i].trim(), 10);
    if (Number.isNaN(code)) {
      i--; // ligne décalée : on se resynchronise
      continue;
    }
    res.push({ code, v: l[i + 1].trim() });
  }
  return res;
}

/** Découpe une section en entités (code 0 = début d'entité) */
function entites(p: Paire[], debut: number, fin: number): Entite[] {
  const res: Entite[] = [];
  let cur: Entite | null = null;
  for (let i = debut; i < fin; i++) {
    const x = p[i];
    if (x.code === 0) {
      cur = { type: x.v.toUpperCase(), p: [] };
      res.push(cur);
    } else if (cur) cur.p.push(x);
  }
  return res;
}

const num = (e: Entite, code: number, defaut = 0) => {
  const x = e.p.find((q) => q.code === code);
  const v = x ? parseFloat(x.v) : NaN;
  return Number.isFinite(v) ? v : defaut;
};
const txt = (e: Entite, code: number, defaut = "") => e.p.find((q) => q.code === code)?.v ?? defaut;

/** Texte MTEXT/TEXT sans les codes de mise en forme */
export function texteBrut(t: string): string {
  return t
    .replace(/\\P/g, " ")
    .replace(/\\[A-Za-z][^;\\]*;/g, "")
    .replace(/[{}]/g, "")
    .replace(/%%[cdp]/gi, "")
    .replace(/\\~/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

type Transfo = (q: Pt) => Pt;
const identite: Transfo = (q) => q;

/** Arc d'une polyligne avec « bulge » (tangente de 1/4 de l'angle) entre deux sommets */
function arcBulge(a: Pt, b: Pt, bulge: number): { c: Pt; r: number; a0: number; a1: number } | null {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (d < 1e-9 || Math.abs(bulge) < 1e-9) return null;
  const theta = 4 * Math.atan(bulge); // angle balayé
  const r = d / (2 * Math.sin(Math.abs(theta) / 2));
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const h = Math.sqrt(Math.max(0, r * r - (d / 2) ** 2)) * Math.sign(bulge) * (Math.abs(theta) > Math.PI ? -1 : 1);
  const u = { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
  const c = { x: m.x - u.y * h, y: m.y + u.x * h };
  let a0 = (Math.atan2(a.y - c.y, a.x - c.x) * 180) / Math.PI;
  let a1 = (Math.atan2(b.y - c.y, b.x - c.x) * 180) / Math.PI;
  if (bulge < 0) [a0, a1] = [a1, a0];
  return { c, r, a0, a1 };
}

/**
 * Lit un fichier DXF. Les blocs insérés sont éclatés (jusqu'à 4 niveaux d'imbrication) ; leurs traits gardent le
 * nom du bloc (indice précieux : « PORTE-90 », « FEN120 »…) et le calque de l'insertion pour les traits du calque 0.
 */
export function lireDXF(texte: string): DessinDXF {
  const p = paires(texte);
  const avertissements: string[] = [];
  // sections
  const sections = new Map<string, [number, number]>();
  for (let i = 0; i < p.length; i++) {
    if (p[i].code === 0 && p[i].v === "SECTION" && p[i + 1]?.code === 2) {
      const nom = p[i + 1].v.toUpperCase();
      let j = i + 2;
      while (j < p.length && !(p[j].code === 0 && p[j].v === "ENDSEC")) j++;
      sections.set(nom, [i + 2, j]);
      i = j;
    }
  }
  if (!sections.size) sections.set("ENTITIES", [0, p.length]); // fichier réduit à ses entités
  // en-tête : unité
  let insunits: number | null = null;
  const h = sections.get("HEADER");
  if (h) {
    for (let i = h[0]; i < h[1]; i++) {
      if (p[i].code === 9 && p[i].v.toUpperCase() === "$INSUNITS") {
        const v = parseInt(p[i + 1]?.v ?? "", 10);
        if (Number.isFinite(v) && v > 0) insunits = v;
      }
    }
  }
  // blocs
  const blocs = new Map<string, { base: Pt; ents: Entite[] }>();
  const b = sections.get("BLOCKS");
  if (b) {
    const ents = entites(p, b[0], b[1]);
    let cur: { nom: string; base: Pt; ents: Entite[] } | null = null;
    for (const e of ents) {
      if (e.type === "BLOCK") cur = { nom: txt(e, 2) || txt(e, 3), base: { x: num(e, 10), y: num(e, 20) }, ents: [] };
      else if (e.type === "ENDBLK") {
        if (cur && !cur.nom.startsWith("*")) blocs.set(cur.nom, { base: cur.base, ents: cur.ents });
        else if (cur) blocs.set(cur.nom, { base: cur.base, ents: cur.ents }); // blocs anonymes (*D… des cotes) gardés aussi
        cur = null;
      } else if (cur) cur.ents.push(e);
    }
  }

  const segs: SegDXF[] = [];
  const arcs: ArcDXF[] = [];
  const inserts: InsertDXF[] = [];
  const textes: TexteDXF[] = [];
  const cotes: CoteDXF[] = [];
  let compte = 0;
  let idInsert = 0;

  const traiter = (ents: Entite[], T: Transfo, rot: number, ech: number, calqueParent: string | null, bloc: string | undefined, insert: number | undefined, profondeur: number) => {
    const calqueDe = (e: Entite) => {
      const c = txt(e, 8, "0");
      return calqueParent && c === "0" ? calqueParent : c;
    };
    for (let k = 0; k < ents.length; k++) {
      const e = ents[k];
      if (++compte > MAX_ENTITES) return;
      const calque = calqueDe(e);
      switch (e.type) {
        case "LINE": {
          segs.push({ a: T({ x: num(e, 10), y: num(e, 20) }), b: T({ x: num(e, 11), y: num(e, 21) }), calque, bloc, insert });
          break;
        }
        case "LWPOLYLINE": {
          const ferme = (num(e, 70) & 1) === 1;
          const pts: { q: Pt; bulge: number }[] = [];
          for (const q of e.p) {
            if (q.code === 10) pts.push({ q: { x: parseFloat(q.v), y: 0 }, bulge: 0 });
            else if (q.code === 20 && pts.length) pts[pts.length - 1].q.y = parseFloat(q.v);
            else if (q.code === 42 && pts.length) pts[pts.length - 1].bulge = parseFloat(q.v) || 0;
          }
          polyligne(pts, ferme, T, calque, bloc, insert);
          break;
        }
        case "POLYLINE": {
          const ferme = (num(e, 70) & 1) === 1;
          const pts: { q: Pt; bulge: number }[] = [];
          let j = k + 1;
          while (j < ents.length && ents[j].type === "VERTEX") {
            pts.push({ q: { x: num(ents[j], 10), y: num(ents[j], 20) }, bulge: num(ents[j], 42) });
            j++;
          }
          if (j < ents.length && ents[j].type === "SEQEND") j++;
          k = j - 1;
          polyligne(pts, ferme, T, calque, bloc, insert);
          break;
        }
        case "ARC": {
          const c = T({ x: num(e, 10), y: num(e, 20) });
          arcs.push({ c, r: num(e, 40) * ech, a0: num(e, 50) + rot, a1: num(e, 51) + rot, calque, bloc, insert });
          break;
        }
        case "CIRCLE": {
          const c = T({ x: num(e, 10), y: num(e, 20) });
          arcs.push({ c, r: num(e, 40) * ech, a0: 0, a1: 360, calque, bloc, insert });
          break;
        }
        case "TEXT":
        case "MTEXT": {
          let t = txt(e, 1);
          if (e.type === "MTEXT") t = e.p.filter((q) => q.code === 3).map((q) => q.v).join("") + t;
          const s = texteBrut(t);
          if (s) textes.push({ p: T({ x: num(e, 10), y: num(e, 20) }), texte: s, hauteur: num(e, 40, 0.25) * ech, calque });
          break;
        }
        case "DIMENSION": {
          const a = T({ x: num(e, 13), y: num(e, 23) });
          const bb = T({ x: num(e, 14), y: num(e, 24) });
          const m = e.p.find((q) => q.code === 42);
          const v = m ? parseFloat(m.v) * ech : NaN;
          const t = texteBrut(txt(e, 1));
          cotes.push({ a, b: bb, valeur: Number.isFinite(v) && v > 0 ? v : null, texte: t === "<>" ? "" : t, calque });
          break;
        }
        case "INSERT": {
          const nom = txt(e, 2);
          const bl = blocs.get(nom);
          if (!bl || profondeur > 4) break;
          const pos = T({ x: num(e, 10), y: num(e, 20) });
          const sx = num(e, 41, 1) || 1, sy = num(e, 42, 1) || 1;
          const r = num(e, 50);
          const rr = ((r + rot) * Math.PI) / 180;
          const cos = Math.cos(rr), sin = Math.sin(rr);
          const base = bl.base;
          const T2: Transfo = (q) => {
            const lx = (q.x - base.x) * sx * ech, ly = (q.y - base.y) * sy * ech;
            return { x: pos.x + lx * cos - ly * sin, y: pos.y + lx * sin + ly * cos };
          };
          const ins: InsertDXF = { id: ++idInsert, nom, calque, p: pos, echelle: { x: sx * ech, y: sy * ech }, rotation: r + rot, boite: null };
          inserts.push(ins);
          const avant = { s: segs.length, a: arcs.length };
          // les cotes associatives (*D…) gardent leur calque ; leurs traits ne sont pas du dessin utile
          if (nom.startsWith("*D")) break;
          traiter(bl.ents, T2, r + rot, Math.abs(sx) * ech, calque, bloc ?? nom, insert ?? ins.id, profondeur + 1);
          // boîte du bloc dans le plan
          const pts: Pt[] = [];
          for (let i = avant.s; i < segs.length; i++) pts.push(segs[i].a, segs[i].b);
          for (let i = avant.a; i < arcs.length; i++) {
            const ar = arcs[i];
            pts.push({ x: ar.c.x - ar.r, y: ar.c.y - ar.r }, { x: ar.c.x + ar.r, y: ar.c.y + ar.r });
          }
          if (pts.length) ins.boite = boiteDe(pts);
          break;
        }
        default:
          break;
      }
    }
  };

  const polyligne = (pts: { q: Pt; bulge: number }[], ferme: boolean, T: Transfo, calque: string, bloc?: string, insert?: number) => {
    const n = pts.length;
    for (let i = 0; i < (ferme ? n : n - 1); i++) {
      const a = pts[i], c = pts[(i + 1) % n];
      const arc = arcBulge(a.q, c.q, a.bulge);
      if (arc) {
        // arc d'une polyligne : en arc (porte dessinée en polyligne) et en cordes pour le dessin de fond
        const ta = T(arc.c);
        const ech = Math.hypot(T({ x: 1, y: 0 }).x - T({ x: 0, y: 0 }).x, T({ x: 1, y: 0 }).y - T({ x: 0, y: 0 }).y) || 1;
        const rot = (Math.atan2(T({ x: 1, y: 0 }).y - T({ x: 0, y: 0 }).y, T({ x: 1, y: 0 }).x - T({ x: 0, y: 0 }).x) * 180) / Math.PI;
        arcs.push({ c: ta, r: arc.r * ech, a0: arc.a0 + rot, a1: arc.a1 + rot, calque, bloc, insert });
      } else if (Math.hypot(c.q.x - a.q.x, c.q.y - a.q.y) > 1e-9) segs.push({ a: T(a.q), b: T(c.q), calque, bloc, insert });
    }
  };

  const e = sections.get("ENTITIES");
  if (e) traiter(entites(p, e[0], e[1]), identite, 0, 1, null, undefined, undefined, 0);
  if (compte > MAX_ENTITES) avertissements.push(`Fichier très chargé : seules les ${MAX_ENTITES.toLocaleString("fr-FR")} premières entités ont été lues.`);
  if (!segs.length && !arcs.length) avertissements.push("Aucun trait lisible dans ce fichier (DXF binaire, ou plan vide ?). Enregistrez le plan en DXF ASCII.");

  // recensement des calques
  const calques = new Map<string, CalqueDXF>();
  const cq = (nom: string) => {
    let c = calques.get(nom);
    if (!c) calques.set(nom, (c = { nom, lignes: 0, longueur: 0, arcs: 0, blocs: 0, textes: 0, cotes: 0, nomsBlocs: [] }));
    return c;
  };
  for (const s of segs) {
    const c = cq(s.calque);
    c.lignes++;
    c.longueur += Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
  }
  for (const a of arcs) cq(a.calque).arcs++;
  for (const i of inserts) {
    if (i.nom.startsWith("*")) continue;
    const c = cq(i.calque);
    c.blocs++;
    if (!c.nomsBlocs.includes(i.nom) && c.nomsBlocs.length < 12) c.nomsBlocs.push(i.nom);
  }
  for (const t of textes) cq(t.calque).textes++;
  for (const c of cotes) cq(c.calque).cotes++;

  const tous = [...segs.flatMap((s) => [s.a, s.b]), ...arcs.map((a) => a.c)];
  return { insunits, segs, arcs, inserts, textes, cotes, calques: [...calques.values()].sort((a, b) => a.nom.localeCompare(b.nom)), boite: tous.length ? boiteRobuste(tous) : null, avertissements };
}

export function boiteDe(pts: Pt[]): { min: Pt; max: Pt } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of pts) {
    if (q.x < x0) x0 = q.x;
    if (q.y < y0) y0 = q.y;
    if (q.x > x1) x1 = q.x;
    if (q.y > y1) y1 = q.y;
  }
  return { min: { x: x0, y: y0 }, max: { x: x1, y: y1 } };
}

/** Boîte sans les points isolés très lointains (cartouche, origine oubliée) : 1 % à 99 % des points */
function boiteRobuste(pts: Pt[]): { min: Pt; max: Pt } {
  if (pts.length < 50) return boiteDe(pts);
  const xs = pts.map((q) => q.x).sort((a, b) => a - b), ys = pts.map((q) => q.y).sort((a, b) => a - b);
  const q = (l: number[], f: number) => l[Math.min(l.length - 1, Math.max(0, Math.floor(f * (l.length - 1))))];
  return { min: { x: q(xs, 0.01), y: q(ys, 0.01) }, max: { x: q(xs, 0.99), y: q(ys, 0.99) } };
}
