/**
 * import/fichier.ts — LECTURE DU FICHIER IMPORTÉ, DANS LE NAVIGATEUR (V1.11)
 * =========================================================================
 * DXF (texte), PNG, JPG, PDF (une page au choix, rendue par pdf.js). Rien n'est envoyé au serveur ici.
 * Limites : fichier de 20 Mo au plus ; image analysée réduite à 2 400 px ; calque de fond gardé en JPEG de
 * 2 000 px au plus ; image envoyée à l'IA (seulement avec accord) réduite à 1 280 px.
 */

export const TAILLE_FICHIER_MAX = 20 * 1024 * 1024;
export const PX_ANALYSE = 2400;
export const PX_FOND = 2000;
export const PX_IA = 1280;

export type GenreFichier = "dxf" | "image" | "pdf";

export function genreDe(f: File): GenreFichier | null {
  const n = f.name.toLowerCase();
  if (n.endsWith(".dxf")) return "dxf";
  if (n.endsWith(".pdf") || f.type === "application/pdf") return "pdf";
  if (/\.(png|jpe?g)$/.test(n) || f.type === "image/png" || f.type === "image/jpeg") return "image";
  return null;
}

export function verifierTaille(f: File): string | null {
  if (f.size > TAILLE_FICHIER_MAX) return `Fichier trop lourd (${(f.size / 1048576).toFixed(1).replace(".", ",")} Mo) : 20 Mo au plus.`;
  if (f.size === 0) return "Fichier vide.";
  return null;
}

/** Image (PNG/JPG) → canvas, réduite à maxPx */
export async function imageVersCanvas(f: Blob, maxPx = PX_ANALYSE): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(f);
  const k = Math.min(1, maxPx / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff";
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}

type PdfJs = typeof import("pdfjs-dist");
let pdfjs: Promise<PdfJs> | null = null;
function chargerPdfJs(): Promise<PdfJs> {
  pdfjs ??= import("pdfjs-dist").then((m) => {
    m.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    return m;
  });
  return pdfjs;
}

/** Nombre de pages d'un PDF */
export async function pagesPDF(f: File): Promise<number> {
  const m = await chargerPdfJs();
  const tache = m.getDocument({ data: new Uint8Array(await f.arrayBuffer()) });
  const doc = await tache.promise;
  const n = doc.numPages;
  await tache.destroy();
  return n;
}

/** Une page d'un PDF → canvas (plus grand côté maxPx) */
export async function pdfVersCanvas(f: File, page = 1, maxPx = PX_ANALYSE): Promise<{ canvas: HTMLCanvasElement; pages: number }> {
  const m = await chargerPdfJs();
  const tache = m.getDocument({ data: new Uint8Array(await f.arrayBuffer()) });
  const doc = await tache.promise;
  try {
    const p = await doc.getPage(Math.min(Math.max(1, page), doc.numPages));
    const v0 = p.getViewport({ scale: 1 });
    const vue = p.getViewport({ scale: maxPx / Math.max(v0.width, v0.height) });
    const c = document.createElement("canvas");
    c.width = Math.round(vue.width);
    c.height = Math.round(vue.height);
    const x = c.getContext("2d")!;
    x.fillStyle = "#fff";
    x.fillRect(0, 0, c.width, c.height);
    await p.render({ canvas: c, canvasContext: x, viewport: vue }).promise;
    return { canvas: c, pages: doc.numPages };
  } finally {
    await tache.destroy();
  }
}

/** Canvas réduit (plus grand côté maxPx) en data URL JPEG */
export function canvasEnJPEG(c: HTMLCanvasElement, maxPx: number, qualite = 0.82): string {
  const k = Math.min(1, maxPx / Math.max(c.width, c.height));
  if (k === 1) return c.toDataURL("image/jpeg", qualite);
  const d = document.createElement("canvas");
  d.width = Math.round(c.width * k);
  d.height = Math.round(c.height * k);
  const x = d.getContext("2d")!;
  x.drawImage(c, 0, 0, d.width, d.height);
  return d.toDataURL("image/jpeg", qualite);
}

/** Canvas en niveaux de gris (pour l'analyse) */
export function canvasEnGris(c: HTMLCanvasElement): { l: number; h: number; px: Uint8Array } {
  const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  const px = new Uint8Array(c.width * c.height);
  for (let i = 0, j = 0; i < px.length; i++, j += 4) px[i] = Math.round(0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]);
  return { l: c.width, h: c.height, px };
}

/** Niveaux de gris → canvas (image redressée) */
export function grisEnCanvas(g: { l: number; h: number; px: Uint8Array }): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = g.l;
  c.height = g.h;
  const x = c.getContext("2d")!;
  const im = x.createImageData(g.l, g.h);
  for (let i = 0; i < g.px.length; i++) {
    im.data[4 * i] = im.data[4 * i + 1] = im.data[4 * i + 2] = g.px[i];
    im.data[4 * i + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  return c;
}
