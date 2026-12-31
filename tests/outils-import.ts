/**
 * tests/outils-import.ts — FABRIQUE DE PLANS D'ESSAI POUR L'IMPORT (V1.11)
 * ========================================================================
 * Écrit, à partir d'un projet Ossature connu (la « vérité »), un DXF tel qu'un logiciel de dessin le produit :
 * contours des murs (paires de lignes, coupées aux ouvertures), arcs et battants des portes, fenêtres en blocs
 * ou en traits, noms des pièces, cotes, meubles en blocs. Deux styles : calques bien nommés (mm, unité dans
 * l'en-tête) et calques mal nommés (« 0 », « Calque1 »…, en cm, sans unité, sans blocs de fenêtres).
 * Sert aussi à dessiner les images d'essai (SVG : plan scanné, croquis à la main).
 */

import type { Mur, Ouverture, Point, Projet } from "../lib/modele/schema";
import { difference, rectangleSegment, union } from "../lib/geo/polygones";
import { objetCatalogue } from "../lib/catalogue";

export type StyleDXF = "nomme" | "mal-nomme";

const centre = (pts: Point[]) => ({ x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length });
const surMur = (m: Mur, t: number) => {
  const L = Math.hypot(m.fin.x - m.debut.x, m.fin.y - m.debut.y);
  return { x: m.debut.x + ((m.fin.x - m.debut.x) * t) / L, y: m.debut.y + ((m.fin.y - m.debut.y) * t) / L };
};
const dirMur = (m: Mur) => {
  const L = Math.hypot(m.fin.x - m.debut.x, m.fin.y - m.debut.y);
  return { u: { x: (m.fin.x - m.debut.x) / L, y: (m.fin.y - m.debut.y) / L }, L };
};

export function dxfDepuisProjet(p: Projet, style: StyleDXF): string {
  const nomme = style === "nomme";
  const k = nomme ? 1000 : 100; // mm ou cm
  const C = nomme
    ? { murs: "A-MURS", portes: "A-PORTES", fen: "A-FENETRES", cotes: "COTATION", textes: "NOMS-PIECES", mob: "MOBILIER", hach: "HACHURES" }
    : { murs: "0", portes: "Calque2", fen: "Calque3", cotes: "Calque6", textes: "Calque5", mob: "Calque4", hach: "Calque7" };
  const L: string[] = [];
  const f = (v: number) => (Math.round(v * k * 10) / 10).toString();
  const ligne = (calque: string, a: Point, b: Point) => L.push("0", "LINE", "8", calque, "10", f(a.x), "20", f(a.y), "11", f(b.x), "21", f(b.y));
  const arc = (calque: string, c: Point, r: number, a0: number, a1: number) => L.push("0", "ARC", "8", calque, "10", f(c.x), "20", f(c.y), "40", f(r), "50", String(a0), "51", String(a1));
  // contours des murs : union des corps moins les ouvertures
  const corps = p.murs.map((m) => rectangleSegment(m.debut, m.fin, m.epaisseur));
  const trous = [...p.portes, ...p.fenetres].map((o) => {
    const m = p.murs.find((x) => x.id === o.murId)!;
    const { u } = dirMur(m);
    const a = surMur(m, o.position - o.largeur / 2), b = surMur(m, o.position + o.largeur / 2);
    void u;
    return rectangleSegment(a, b, m.epaisseur + 0.02, false);
  });
  const formes = difference(union(corps), trous);
  for (const fo of formes) for (const anneau of [fo.contour, ...fo.trous]) for (let i = 0; i < anneau.length; i++) ligne(C.murs, anneau[i], anneau[(i + 1) % anneau.length]);
  // hachures des murs (calque à ignorer) : quelques traits obliques
  for (const m of p.murs.slice(0, 4)) {
    const { u, L: Lm } = dirMur(m);
    for (let t = 0.3; t < Lm - 0.3; t += 0.6) {
      const c = surMur(m, t);
      ligne(C.hach, { x: c.x - u.x * 0.05 - u.y * 0.08, y: c.y - u.y * 0.05 + u.x * 0.08 }, { x: c.x + u.x * 0.05 + u.y * 0.08, y: c.y + u.y * 0.05 - u.x * 0.08 });
    }
  }
  // portes : arc (90°) + battant ; charnière sur une face du mur, au bord de l'ouverture
  const blocs: string[] = [];
  const portesBloc = new Set<number>();
  for (const o of p.portes) {
    const m = p.murs.find((x) => x.id === o.murId)!;
    const { u } = dirMur(m);
    const n = { x: -u.y, y: u.x };
    const h = surMur(m, o.position - o.largeur / 2);
    const charniere = { x: h.x + (n.x * m.epaisseur) / 2, y: h.y + (n.y * m.epaisseur) / 2 };
    const a0 = (Math.atan2(u.y, u.x) * 180) / Math.PI;
    arc(C.portes, charniere, o.largeur, Math.round(a0 * 100) / 100, Math.round((a0 + 90) * 100) / 100);
    ligne(C.portes, charniere, { x: charniere.x + n.x * o.largeur, y: charniere.y + n.y * o.largeur });
  }
  void portesBloc;
  // fenêtres : bloc « FEN_<largeur> » (3 traits) ou traits directs
  const definis = new Set<string>();
  for (const o of p.fenetres) {
    const m = p.murs.find((x) => x.id === o.murId)!;
    const { u } = dirMur(m);
    const c = surMur(m, o.position);
    const rot = (Math.atan2(u.y, u.x) * 180) / Math.PI;
    if (nomme) {
      const nom = `FEN_${Math.round(o.largeur * 100)}x${Math.round(m.epaisseur * 100)}`;
      if (!definis.has(nom)) {
        definis.add(nom);
        const w = o.largeur * k, e = m.epaisseur * k;
        blocs.push("0", "BLOCK", "8", "0", "2", nom, "70", "0", "10", "0", "20", "0");
        for (const y of [-e / 2, 0, e / 2]) blocs.push("0", "LINE", "8", "0", "10", String(-w / 2), "20", String(y), "11", String(w / 2), "21", String(y));
        blocs.push("0", "ENDBLK", "8", "0");
      }
      L.push("0", "INSERT", "8", C.fen, "2", nom, "10", f(c.x), "20", f(c.y), "50", String(Math.round(rot * 100) / 100));
    } else {
      const n = { x: -u.y, y: u.x };
      for (const d of [-m.epaisseur / 2, 0, m.epaisseur / 2]) {
        const a = { x: c.x - (u.x * o.largeur) / 2 + n.x * d, y: c.y - (u.y * o.largeur) / 2 + n.y * d };
        const b = { x: c.x + (u.x * o.largeur) / 2 + n.x * d, y: c.y + (u.y * o.largeur) / 2 + n.y * d };
        ligne(C.fen, a, b);
      }
    }
  }
  // noms des pièces
  for (const pc of p.pieces) {
    const c = centre(pc.contour);
    L.push("0", "MTEXT", "8", C.textes, "10", f(c.x - 0.6), "20", f(c.y), "40", f(0.25), "1", `${pc.nom.toUpperCase()}\\P${(Math.abs(pc.contour.reduce((s, a, i) => s + a.x * pc.contour[(i + 1) % pc.contour.length].y - pc.contour[(i + 1) % pc.contour.length].x * a.y, 0)) / 2).toFixed(2).replace(".", ",")} m²`);
  }
  // cotes : longueur totale de la façade sud (mur le plus long)
  const plusLong = [...p.murs].sort((a, b) => dirMur(b).L - dirMur(a).L)[0];
  if (plusLong) {
    const { u, L: Lm } = dirMur(plusLong);
    const n = { x: -u.y, y: u.x };
    const off = -1.2;
    L.push("0", "DIMENSION", "8", C.cotes, "2", "*D1", "70", "0", "13", f(plusLong.debut.x), "23", f(plusLong.debut.y), "14", f(plusLong.fin.x), "24", f(plusLong.fin.y), "10", f(plusLong.debut.x + n.x * off), "20", f(plusLong.debut.y + n.y * off), "42", f(Lm));
  }
  // meubles en blocs
  for (const [i, mb] of p.mobilier.entries()) {
    // calques nommés : blocs au nom parlant (« LIT_160 », « TABLE_BASSE »…) ; sinon noms anonymes
    const nom = nomme ? mb.catalogueId.toUpperCase().replace(/-/g, "_") : `BLOC${i + 10}`;
    if (!definis.has(nom)) {
      definis.add(nom);
      blocs.push("0", "BLOCK", "8", "0", "2", nom, "70", "0", "10", "0", "20", "0");
      const o = objetCatalogue(mb.catalogueId);
      const w = (o?.largeur ?? 0.8) * k, d = (o?.profondeur ?? 0.6) * k;
      const pts = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
      blocs.push("0", "LWPOLYLINE", "8", "0", "90", "4", "70", "1", ...pts.flatMap(([x, y]) => ["10", String(x), "20", String(y)]));
      blocs.push("0", "ENDBLK", "8", "0");
    }
    L.push("0", "INSERT", "8", C.mob, "2", nom, "10", f(mb.x), "20", f(mb.y), "50", String(mb.rotation ?? 0));
  }
  const entete = nomme ? ["0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1015", "9", "$INSUNITS", "70", "4", "0", "ENDSEC"] : [];
  return [...entete, "0", "SECTION", "2", "BLOCKS", ...blocs, "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES", ...L, "0", "ENDSEC", "0", "EOF"].join("\n");
}

/** Plan en SVG pour les images d'essai : « scan » (murs pleins) ou « croquis » (traits doubles tremblés, cotes) */
export function svgEssai(p: Projet, style: "scan" | "croquis", o: { pxParM?: number; marge?: number } = {}): { svg: string; largeurPx: number; hauteurPx: number; pxParM: number; versPx: (q: Point) => Point } {
  const k = o.pxParM ?? 60;
  const marge = o.marge ?? 1.5;
  const xs = p.murs.flatMap((m) => [m.debut.x, m.fin.x]), ys = p.murs.flatMap((m) => [m.debut.y, m.fin.y]);
  const x0 = Math.min(...xs) - marge, y1 = Math.max(...ys) + marge;
  const W = (Math.max(...xs) + marge - x0) * k, H = (y1 - (Math.min(...ys) - marge)) * k;
  const P = (q: Point) => ({ x: (q.x - x0) * k, y: (y1 - q.y) * k });
  let graine = 7;
  const alea = () => ((graine = (graine * 16807) % 2147483647) / 2147483647 - 0.5);
  const el: string[] = [];
  if (style === "scan") {
    const corps = p.murs.map((m) => rectangleSegment(m.debut, m.fin, m.epaisseur));
    const trous = [...p.portes, ...p.fenetres].map((ou) => {
      const m = p.murs.find((x) => x.id === ou.murId)!;
      return rectangleSegment(surMur(m, ou.position - ou.largeur / 2), surMur(m, ou.position + ou.largeur / 2), m.epaisseur + 0.02, false);
    });
    for (const fo of difference(union(corps), trous)) {
      const d = [fo.contour, ...fo.trous].map((a) => "M" + a.map((q) => `${P(q).x.toFixed(1)} ${P(q).y.toFixed(1)}`).join("L") + "Z").join("");
      el.push(`<path d="${d}" fill="#1a1a1a" fill-rule="evenodd"/>`);
    }
    for (const ou of p.fenetres) el.push(traitsFenetre(p, ou, P, k, 1.2));
    for (const ou of p.portes) el.push(arcPorte(p, ou, P, k, 1.3));
    for (const pc of p.pieces) {
      const c = P(centre(pc.contour));
      el.push(`<text x="${c.x.toFixed(0)}" y="${c.y.toFixed(0)}" font-size="${(0.28 * k).toFixed(0)}" font-family="Arial" text-anchor="middle" fill="#222">${pc.nom}</text>`);
    }
  } else {
    // croquis : deux traits tremblés par mur, au feutre, ouvertures laissées libres, cotes écrites à la main
    for (const m of p.murs) {
      const { u, L: Lm } = dirMur(m);
      const n = { x: -u.y, y: u.x };
      const ouv = [...p.portes, ...p.fenetres].filter((x) => x.murId === m.id).sort((a, b) => a.position - b.position);
      let t = -m.epaisseur / 2;
      const morceaux: [number, number][] = [];
      for (const x of ouv) {
        morceaux.push([t, x.position - x.largeur / 2]);
        t = x.position + x.largeur / 2;
      }
      morceaux.push([t, Lm + m.epaisseur / 2]);
      for (const [a, b] of morceaux) {
        if (b - a < 0.05) continue;
        for (const s of [-1, 1]) {
          const pts: string[] = [];
          for (let i = 0; i <= 8; i++) {
            const tt = a + ((b - a) * i) / 8;
            const c = surMur(m, tt);
            const q = { x: c.x + (n.x * s * m.epaisseur) / 2 + alea() * 0.03, y: c.y + (n.y * s * m.epaisseur) / 2 + alea() * 0.03 };
            const pp = P(q);
            pts.push(`${pp.x.toFixed(1)} ${pp.y.toFixed(1)}`);
          }
          el.push(`<path d="M${pts.join("L")}" fill="none" stroke="#223" stroke-width="${(0.03 * k).toFixed(1)}" stroke-linecap="round"/>`);
        }
      }
    }
    for (const ou of p.portes) el.push(arcPorte(p, ou, P, k, 1.6));
    for (const ou of p.fenetres) el.push(traitsFenetre(p, ou, P, k, 1.4));
    for (const pc of p.pieces) {
      const c = P(centre(pc.contour));
      el.push(`<text x="${c.x.toFixed(0)}" y="${c.y.toFixed(0)}" font-size="${(0.3 * k).toFixed(0)}" font-family="Comic Sans MS, cursive" text-anchor="middle" fill="#334" transform="rotate(${(alea() * 6).toFixed(1)} ${c.x.toFixed(0)} ${c.y.toFixed(0)})">${pc.nom}</text>`);
    }
  }
  // cote de la façade la plus longue (texte), sous le plan
  const plusLong = [...p.murs].sort((a, b) => dirMur(b).L - dirMur(a).L)[0];
  const { L: Lm } = dirMur(plusLong);
  const a = P(plusLong.debut), b = P(plusLong.fin);
  const yc = Math.max(a.y, b.y) + 0.9 * k;
  el.push(`<path d="M${a.x} ${yc}L${b.x} ${yc}M${a.x} ${yc - 10}L${a.x} ${yc + 10}M${b.x} ${yc - 10}L${b.x} ${yc + 10}" stroke="#333" stroke-width="1.5"/>`);
  el.push(`<text x="${((a.x + b.x) / 2).toFixed(0)}" y="${(yc - 8).toFixed(0)}" font-size="${(0.3 * k).toFixed(0)}" font-family="${style === "croquis" ? "Comic Sans MS, cursive" : "Arial"}" text-anchor="middle" fill="#333">${Lm.toFixed(2).replace(".", ",")} m</text>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(0)}" height="${H.toFixed(0)}" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}"><rect width="100%" height="100%" fill="${style === "croquis" ? "#fbf8ef" : "#fff"}"/>${el.join("")}</svg>`;
  return { svg, largeurPx: Math.round(W), hauteurPx: Math.round(H), pxParM: k, versPx: P };
}

function arcPorte(p: Projet, o: Ouverture, P: (q: Point) => Point, k: number, ep: number): string {
  const m = p.murs.find((x) => x.id === o.murId)!;
  const { u } = dirMur(m);
  const n = { x: -u.y, y: u.x };
  const h = surMur(m, o.position - o.largeur / 2);
  const c = { x: h.x + (n.x * m.epaisseur) / 2, y: h.y + (n.y * m.epaisseur) / 2 };
  const a = P({ x: c.x + u.x * o.largeur, y: c.y + u.y * o.largeur }), b = P({ x: c.x + n.x * o.largeur, y: c.y + n.y * o.largeur }), cc = P(c);
  const r = o.largeur * k;
  return `<path d="M${a.x.toFixed(1)} ${a.y.toFixed(1)}A${r.toFixed(1)} ${r.toFixed(1)} 0 0 0 ${b.x.toFixed(1)} ${b.y.toFixed(1)}L${cc.x.toFixed(1)} ${cc.y.toFixed(1)}" fill="none" stroke="#333" stroke-width="${ep}"/>`;
}

function traitsFenetre(p: Projet, o: Ouverture, P: (q: Point) => Point, k: number, ep: number): string {
  const m = p.murs.find((x) => x.id === o.murId)!;
  const { u } = dirMur(m);
  const n = { x: -u.y, y: u.x };
  const c = surMur(m, o.position);
  const d: string[] = [];
  for (const s of [-0.5, 0, 0.5]) {
    const a = P({ x: c.x - (u.x * o.largeur) / 2 + n.x * s * m.epaisseur, y: c.y - (u.y * o.largeur) / 2 + n.y * s * m.epaisseur });
    const b = P({ x: c.x + (u.x * o.largeur) / 2 + n.x * s * m.epaisseur, y: c.y + (u.y * o.largeur) / 2 + n.y * s * m.epaisseur });
    d.push(`M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`);
  }
  void k;
  return `<path d="${d.join("")}" stroke="#333" stroke-width="${ep}"/>`;
}

/** SVG → niveaux de gris, par le navigateur (Playwright) */
export async function rasteriser(svg: string, l: number, h: number): Promise<{ l: number; h: number; px: Uint8Array; png: Buffer }> {
  // Playwright est installé hors du projet (NODE_PATH) : chargé par require
  const { createRequire } = await import("node:module");
  const { chromium } = createRequire(process.cwd() + "/")("playwright") as typeof import("playwright");
  const nav = await chromium.launch();
  try {
    const page = await nav.newPage({ viewport: { width: Math.min(l, 4000), height: Math.min(h, 4000) } });
    const url = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
    const res = await page.evaluate(
      async ({ url, l, h }) => {
        const img = new Image();
        img.src = url;
        await img.decode();
        const c = document.createElement("canvas");
        c.width = l;
        c.height = h;
        const x = c.getContext("2d")!;
        x.fillStyle = "#fff";
        x.fillRect(0, 0, l, h);
        x.drawImage(img, 0, 0, l, h);
        const d = x.getImageData(0, 0, l, h).data;
        const g: number[] = new Array(l * h);
        for (let i = 0; i < l * h; i++) g[i] = Math.round(0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2]);
        return { g, png: c.toDataURL("image/png") };
      },
      { url, l, h },
    );
    return { l, h, px: Uint8Array.from(res.g), png: Buffer.from(res.png.split(",")[1], "base64") };
  } finally {
    await nav.close();
  }
}

/** « Photo prise de travers » : perspective (homographie connue), éclairage inégal et bruit */
export function photographier(g: { l: number; h: number; px: Uint8Array }, coinsPhoto: Point[], l: number, h: number, H: (q: Point) => Point): { l: number; h: number; px: Uint8Array } {
  // H : point de la photo → point de l'image d'origine
  const px = new Uint8Array(l * h);
  let graine = 11;
  const alea = () => ((graine = (graine * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < l; x++) {
      const s = H({ x: x + 0.5, y: y + 0.5 });
      const sx = Math.floor(s.x), sy = Math.floor(s.y);
      let v = sx >= 0 && sy >= 0 && sx < g.l && sy < g.h ? g.px[sy * g.l + sx] : 90; // table sombre autour de la feuille
      const lumiere = 0.72 + 0.28 * (x / l) * (1 - 0.4 * (y / h)); // ombre d'un côté
      v = v * lumiere + (alea() - 0.5) * 26;
      px[y * l + x] = Math.max(0, Math.min(255, Math.round(v)));
    }
  void coinsPhoto;
  return { l, h, px };
}

/** Niveaux de gris → PNG (par le navigateur) */
export async function grisEnPNG(g: { l: number; h: number; px: Uint8Array }): Promise<Buffer> {
  const { createRequire } = await import("node:module");
  const { chromium } = createRequire(process.cwd() + "/")("playwright") as typeof import("playwright");
  const nav = await chromium.launch();
  try {
    const page = await nav.newPage();
    const url = await page.evaluate(
      ({ d, l, h }) => {
        const c = document.createElement("canvas");
        c.width = l;
        c.height = h;
        const x = c.getContext("2d")!;
        const im = x.createImageData(l, h);
        const b = atob(d);
        for (let i = 0; i < b.length; i++) {
          im.data[4 * i] = im.data[4 * i + 1] = im.data[4 * i + 2] = b.charCodeAt(i);
          im.data[4 * i + 3] = 255;
        }
        x.putImageData(im, 0, 0);
        return c.toDataURL("image/jpeg", 0.9);
      },
      { d: Buffer.from(g.px).toString("base64"), l: g.l, h: g.h },
    );
    return Buffer.from(url.split(",")[1], "base64");
  } finally {
    await nav.close();
  }
}

/** PDF de 2 pages (page 1 : garde, page 2 : le plan) */
export async function pdfEssai(png: Buffer, l: number, h: number): Promise<Buffer> {
  const { createRequire } = await import("node:module");
  const { chromium } = createRequire(process.cwd() + "/")("playwright") as typeof import("playwright");
  const nav = await chromium.launch();
  try {
    const page = await nav.newPage();
    await page.setContent(`<style>@page{size:${l}px ${h}px;margin:0}body{margin:0}div{width:${l}px;height:${h}px;page-break-after:always;display:flex;align-items:center;justify-content:center;font:40px sans-serif}</style><div>Dossier d'essai — page de garde</div><div><img src="data:image/png;base64,${png.toString("base64")}" width="${l}" height="${h}"></div>`);
    return await page.pdf({ width: `${l}px`, height: `${h}px`, printBackground: true });
  } finally {
    await nav.close();
  }
}
