/**
 * navigateur.ts — fonctions utilisées uniquement dans le navigateur :
 * sauvegarde automatique (localStorage) et téléchargements.
 */

import { verifierProjet, type Point, type Projet } from "./modele/schema";

const CLE_PROJET = "ossature:projet:v1";
const CLE_COUPE = "ossature:coupe:v1";
/** Vues (onglets) de l'éditeur. L'ancienne vue combinée « Plan + 3D » (double) n'existe plus. */
export const VUES_EDITEUR = ["plan", "3d", "facades", "coupe", "dossier", "variantes"] as const;
export type VueEditeur = (typeof VUES_EDITEUR)[number];

/** Vue demandée valide ; toute valeur inconnue (dont l'ancienne « double ») ouvre la vue Plan */
export function vueValide(v: unknown): VueEditeur {
  return (VUES_EDITEUR as readonly string[]).includes(v as string) ? (v as VueEditeur) : "plan";
}

/** Vue d'ouverture demandée par le lien (« ?vue=3d ») ; le dossier, calculé à la demande, n'est pas rouvert d'office */
export function vueDuLien(): VueEditeur {
  try {
    const v = vueValide(new URLSearchParams(location.search).get("vue"));
    return v === "dossier" ? "plan" : v;
  } catch {
    return "plan";
  }
}

/** Lit le projet sauvegardé (ou null s'il n'y en a pas / s'il est abîmé) */
export function chargerProjetLocal(): Projet | null {
  try {
    const brut = localStorage.getItem(CLE_PROJET);
    if (!brut) return null;
    const verif = verifierProjet(JSON.parse(brut));
    return verif.ok ? verif.projet : null;
  } catch {
    return null;
  }
}

/** Sauvegarde le projet. Renvoie false si le navigateur refuse (navigation privée...) */
export function sauverProjetLocal(projet: Projet): boolean {
  try {
    localStorage.setItem(CLE_PROJET, JSON.stringify(projet));
    return true;
  } catch {
    // place insuffisante : le calque de fond importé (image) est le plus lourd ; on garde au moins le plan
    if (projet.fond) {
      try {
        localStorage.setItem(CLE_PROJET, JSON.stringify({ ...projet, fond: undefined }));
        return true;
      } catch {
        /* rien */
      }
    }
    return false;
  }
}

export function chargerCoupeLocale(): [Point, Point] | null {
  try {
    const brut = localStorage.getItem(CLE_COUPE);
    return brut ? (JSON.parse(brut) as [Point, Point]) : null;
  } catch {
    return null;
  }
}

export function sauverCoupeLocale(ligne: [Point, Point] | null) {
  try {
    if (ligne) localStorage.setItem(CLE_COUPE, JSON.stringify(ligne));
    else localStorage.removeItem(CLE_COUPE);
  } catch {
    /* sans importance */
  }
}

/** Nom de fichier propre à partir du nom du projet */
export function nomFichier(projet: Projet, extension: string): string {
  const base =
    projet.nom
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase() || "projet";
  return `${base}.${extension}`;
}

/** Déclenche le téléchargement d'un fichier */
export function telecharger(contenu: Blob | string, nom: string, type = "application/octet-stream") {
  const blob = typeof contenu === "string" ? new Blob([contenu], { type }) : contenu;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nom;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Convertit un SVG en image PNG (dessinée sur un canevas) */
/** Comme svgVersPNG, en JPEG (pour le PDF) : renvoie les octets et la taille de l'image */
export async function svgVersJPEG(svg: string, largeur: number, hauteur: number): Promise<{ octets: Uint8Array; largeur: number; hauteur: number }> {
  const blob = await svgVersPNG(svg, largeur, hauteur, "image/jpeg");
  const image = await createImageBitmap(blob);
  const res = { octets: new Uint8Array(await blob.arrayBuffer()), largeur: image.width, hauteur: image.height };
  image.close();
  return res;
}

export async function svgVersPNG(svg: string, largeur: number, hauteur: number, format = "image/png"): Promise<Blob> {
  // Limite la taille de l'image pour rester léger sur un petit ordinateur
  const facteur = Math.min(2, 4000 / Math.max(largeur, hauteur));
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.decoding = "async";
    await new Promise<void>((ok, ko) => {
      image.onload = () => ok();
      image.onerror = () => ko(new Error("Image SVG illisible"));
      image.src = url;
    });
    const canevas = document.createElement("canvas");
    canevas.width = Math.round(largeur * facteur);
    canevas.height = Math.round(hauteur * facteur);
    const ctx = canevas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canevas.width, canevas.height);
    ctx.drawImage(image, 0, 0, canevas.width, canevas.height);
    return await new Promise<Blob>((ok, ko) =>
      canevas.toBlob((b) => (b ? ok(b) : ko(new Error("Conversion PNG impossible"))), format, 0.92),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
