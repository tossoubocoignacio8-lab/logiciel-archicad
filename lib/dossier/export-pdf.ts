/**
 * export-pdf.ts — PDF VECTORIEL DU DOSSIER (écrit à la main, sans moteur de rendu)
 * ================================================================================
 * Chaque planche devient une page au format réel (A4, A3 ou A1) : les traits, hachures, cotes et
 * textes restent vectoriels (nets à toutes les échelles d'impression). Les perspectives 3D sont
 * incluses en JPEG. Police Helvetica (présente dans tous les lecteurs), encodage WinAnsi.
 * Les flux de page sont compressés (fflate) pour garder des fichiers légers.
 */

import { zlibSync } from "fflate";
import { largeurTexte, type Prim, type Style } from "./dessin";
import type { Planche } from "./planche";

const PT = 72 / 25.4; // 1 mm en points

const CP1252: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‰": 0x89, "Œ": 0x8c, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94,
  "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99, "œ": 0x9c, "Ÿ": 0x9f,
};

/** Texte → octets Windows-1252 (les caractères inconnus deviennent des équivalents simples) */
function octets(t: string): Uint8Array {
  const res = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    const code = c.charCodeAt(0);
    res[i] = code < 256 ? code : (CP1252[c] ?? 63);
  }
  return res;
}

function nettoyer(t: string): string {
  return t
    .replace(/≤/g, "<=")
    .replace(/≥/g, ">=")
    .replace(/≈/g, "~")
    .replace(/×/g, "x")
    .replace(/Ø/g, "Ø")
    .replace(/→/g, "->")
    .replace(/↓/g, "v")
    .replace(/±/g, "±")
    .replace(/[\u2009\u202f\u00a0]/g, " ")
    .replace(/[^\x20-\xff€‚„…‰Œ‘’“”•–—™œŸ]/g, "?");
}

const echapper = (t: string) => t.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const n = (v: number) => (Math.abs(v) < 1e-4 ? "0" : v.toFixed(2));

/** Couleur CSS (#rgb, #rrggbb) → composantes PDF (0..1) */
function couleur(c: string | undefined): [number, number, number] {
  if (!c) return [0.07, 0.07, 0.07];
  let h = c.replace("#", "");
  if (h.length === 3) h = h.split("").map((x) => x + x).join("");
  if (!/^[0-9a-f]{6}$/i.test(h)) return [0.07, 0.07, 0.07];
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}
const rgb = (c: [number, number, number]) => c.map((v) => v.toFixed(3)).join(" ");

/** Motif de tirets identique à l'aperçu SVG (en points) */
function tirets(st: Style | undefined, ep: number): string {
  const k = Math.max(1, ep / 0.25) * PT;
  if (st === "tirets") return `[${n(2.4 * k)} ${n(1.3 * k)}] 0 d`;
  if (st === "pointilles") return `[${n(0.35 * k)} ${n(0.9 * k)}] 0 d`;
  if (st === "mixte") return `[${n(5 * k)} ${n(1.2 * k)} ${n(0.6 * k)} ${n(1.2 * k)}] 0 d`;
  return "[] 0 d";
}

/** Dimensions d'un JPEG (lecture du segment SOF) */
function tailleJpeg(b: Uint8Array): { w: number; h: number } | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
    i += 2 + len;
  }
  return null;
}

function base64(s: string): Uint8Array {
  if (typeof atob === "function") {
    const bin = atob(s);
    const r = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) r[i] = bin.charCodeAt(i);
    return r;
  }
  return new Uint8Array(Buffer.from(s, "base64"));
}

type ImagePDF = { nom: string; data: Uint8Array; w: number; h: number };

/** Flux de dessin d'une page */
function fluxPage(pl: Planche, images: ImagePDF[]): string {
  const H = pl.hauteur;
  const X = (x: number) => n(x * PT);
  const Y = (y: number) => n((H - y) * PT);
  const out: string[] = ["1 J 1 j"];
  let trait = "", fond = "", epais = -1, motif = "";
  const regler = (col: string | undefined, ep: number, st: Style | undefined) => {
    const c = rgb(couleur(col));
    if (c !== trait) { out.push(`${c} RG`); trait = c; }
    if (ep !== epais) { out.push(`${n(ep * PT)} w`); epais = ep; }
    const d = tirets(st, ep);
    if (d !== motif) { out.push(d); motif = d; }
  };
  const remplir = (col: string) => {
    const c = rgb(couleur(col));
    if (c !== fond) { out.push(`${c} rg`); fond = c; }
  };
  for (const p of pl.prims) {
    if (p.t === "l") {
      if (p.ep <= 0) continue;
      regler(p.col, p.ep, p.st);
      out.push(`${X(p.x1)} ${Y(p.y1)} m ${X(p.x2)} ${Y(p.y2)} l S`);
    } else if (p.t === "pl") {
      if (p.pts.length < 4) continue;
      const ferme = p.ferme !== false;
      const chemin: string[] = [`${X(p.pts[0])} ${Y(p.pts[1])} m`];
      for (let i = 2; i + 1 < p.pts.length; i += 2) chemin.push(`${X(p.pts[i])} ${Y(p.pts[i + 1])} l`);
      const aFond = ferme && p.fond && p.fond !== "none";
      const aTrait = p.ep > 0;
      if (!aFond && !aTrait) continue;
      if (aFond) remplir(p.fond!);
      if (aTrait) regler(p.col, p.ep, p.st);
      out.push(chemin.join(" ") + (ferme ? " h" : "") + (aFond && aTrait ? " B" : aFond ? " f" : " S"));
    } else if (p.t === "cercle") {
      const aFond = p.fond && p.fond !== "none";
      if (!aFond && p.ep <= 0) continue;
      // cercle en 4 courbes de Bézier
      const k = 0.5523 * p.r;
      const cx = p.x, cy = p.y, r = p.r;
      const c = `${X(cx + r)} ${Y(cy)} m ${X(cx + r)} ${Y(cy - k)} ${X(cx + k)} ${Y(cy - r)} ${X(cx)} ${Y(cy - r)} c ${X(cx - k)} ${Y(cy - r)} ${X(cx - r)} ${Y(cy - k)} ${X(cx - r)} ${Y(cy)} c ${X(cx - r)} ${Y(cy + k)} ${X(cx - k)} ${Y(cy + r)} ${X(cx)} ${Y(cy + r)} c ${X(cx + k)} ${Y(cy + r)} ${X(cx + r)} ${Y(cy + k)} ${X(cx + r)} ${Y(cy)} c h`;
      if (aFond) remplir(p.fond!);
      if (p.ep > 0) regler(p.col, p.ep, p.st);
      out.push(c + (aFond && p.ep > 0 ? " B" : aFond ? " f" : " S"));
    } else if (p.t === "txt") {
      const s = nettoyer(p.s);
      if (!s.trim()) continue;
      const w = largeurTexte(p.s, p.h, p.gras);
      const dx = p.ali === "c" ? -w / 2 : p.ali === "d" ? -w : 0;
      const a = ((p.rot ?? 0) * Math.PI) / 180;
      const ca = Math.cos(a), sa = Math.sin(a);
      // point de départ (papier, y vers le bas) après l'alignement le long de la direction du texte
      const x0 = p.x + dx * ca, y0 = p.y - dx * sa;
      const tm = `${n(ca)} ${n(sa)} ${n(-sa)} ${n(ca)} ${X(x0)} ${Y(y0)} Tm`;
      const police = p.gras ? "/F2" : "/F1";
      const taille = n(p.h * PT);
      if (p.halo) out.push(`q 1 1 1 RG ${n(p.h * 0.28 * PT)} w [] 0 d BT ${police} ${taille} Tf 1 Tr ${tm} (${echapper(s)}) Tj ET Q`);
      remplir(p.col ?? "#111111");
      out.push(`BT ${police} ${taille} Tf 0 Tr ${tm} (${echapper(s)}) Tj ET`);
    } else if (p.t === "img") {
      const m = /^data:image\/jpe?g;base64,(.*)$/.exec(p.data);
      if (!m) continue;
      const data = base64(m[1]);
      const t = tailleJpeg(data);
      if (!t) continue;
      const nom = `Im${images.length + 1}`;
      images.push({ nom, data, w: t.w, h: t.h });
      // l'image remplit la case en gardant ses proportions (recadrage centré, comme l'aperçu)
      const rc = p.w / p.h, ri = t.w / t.h;
      let iw = p.w, ih = p.h;
      if (ri > rc) iw = p.h * ri;
      else ih = p.w / ri;
      const ix = p.x + (p.w - iw) / 2, iy = p.y + (p.h - ih) / 2;
      out.push(`q ${X(p.x)} ${Y(p.y + p.h)} ${n(p.w * PT)} ${n(p.h * PT)} re W n ${n(iw * PT)} 0 0 ${n(ih * PT)} ${X(ix)} ${Y(iy + ih)} cm /${nom} Do Q`);
      trait = fond = motif = ""; epais = -1;
    }
  }
  return out.join("\n");
}

/** PDF multipage (dossier complet) ou d'une seule planche ; renvoie les octets du fichier */
export function dossierVersPDF(planches: Planche[], titre = "Dossier de plans"): Uint8Array {
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  const positions: number[] = [];
  const ajouter = (m: Uint8Array) => { morceaux.push(m); taille += m.length; };
  const objet = (i: number, ...contenu: (string | Uint8Array)[]) => {
    positions[i] = taille;
    ajouter(octets(`${i} 0 obj\n`));
    for (const c of contenu) ajouter(typeof c === "string" ? octets(c) : c);
    ajouter(octets("\nendobj\n"));
  };
  ajouter(octets("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"));
  // numérotation : 1 catalogue, 2 pages, 3-4 polices, 5 infos, puis par page : page, contenu, images
  let suivant = 6;
  const pagesIds: number[] = [];
  const corps: (() => void)[] = [];
  for (const pl of planches) {
    const images: ImagePDF[] = [];
    const flux = zlibSync(octets(fluxPage(pl, images)), { level: 6 });
    const idPage = suivant++, idFlux = suivant++;
    const idsImages = images.map(() => suivant++);
    pagesIds.push(idPage);
    corps.push(() => {
      const xobj = images.length ? ` /XObject << ${images.map((im, k) => `/${im.nom} ${idsImages[k]} 0 R`).join(" ")} >>` : "";
      objet(idPage, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(pl.largeur * PT)} ${n(pl.hauteur * PT)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobj} >> /Contents ${idFlux} 0 R >>`);
      objet(idFlux, `<< /Length ${flux.length} /Filter /FlateDecode >>\nstream\n`, flux, "\nendstream");
      images.forEach((im, k) => objet(idsImages[k], `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.data.length} >>\nstream\n`, im.data, "\nendstream"));
    });
  }
  objet(1, "<< /Type /Catalog /Pages 2 0 R >>");
  objet(2, `<< /Type /Pages /Kids [${pagesIds.map((i) => `${i} 0 R`).join(" ")}] /Count ${pagesIds.length} >>`);
  objet(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  objet(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  objet(5, `<< /Title (${echapper(nettoyer(titre))}) /Producer (Ossature) >>`);
  for (const f of corps) f();
  const xref = taille;
  let fin = `xref\n0 ${suivant}\n0000000000 65535 f \n`;
  for (let i = 1; i < suivant; i++) fin += `${String(positions[i] ?? 0).padStart(10, "0")} 00000 n \n`;
  fin += `trailer\n<< /Size ${suivant} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  ajouter(octets(fin));
  const res = new Uint8Array(taille);
  let k = 0;
  for (const m of morceaux) { res.set(m, k); k += m.length; }
  return res;
}

export type { Prim };
