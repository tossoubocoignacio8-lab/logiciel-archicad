/**
 * contexte.ts — DONNÉES COMMUNES ET MISE EN PAGE DES PLANCHES
 * ===========================================================
 *
 * `Contexte` regroupe tout ce qui est calculé UNE fois à partir du modèle (analyse, toiture, structure,
 * réseaux, métré, devis) et partagé par les générateurs de planches.
 * `mettreEnPage` choisit le format (celui demandé, sinon le format supérieur), l'orientation
 * et l'échelle la plus grande qui laisse tenir le dessin et ses cotes.
 */

import type { Point } from "../modele/schema";
import { EP, Feuille, largeurTexte } from "./dessin";
import { choisirEchelle, dimensions, FORMATS_CROISSANTS, zoneUtile, type Categorie, type Format, type InfosCartouche, type Orientation, type Planche, type Zone } from "./planche";
import type { Analyse } from "./analyse";
import type { GeoToiture } from "./toiture";
import type { Structure } from "./structure";
import type { Assainissement, Electricite, Plomberie } from "./reseaux";
import type { Devis, Metre } from "./metre";
import type { LigneCoupe } from "./elevation";

export type Images = { exterieures: string[]; interieures: { titre: string; data: string }[]; exterieuresTitres?: string[] };

export type Contexte = {
  a: Analyse;
  toit: GeoToiture;
  st: Structure;
  elec: Electricite;
  plomb: Plomberie;
  ass: Assainissement;
  metre: Metre;
  devis: Devis;
  coupes: LigneCoupe[];
  infos: InfosCartouche;
  format: Format;
  orientation: "auto" | Orientation;
  images: Images | null;
  notice: string;
};

/** Planche en cours de dessin (avant numérotation et habillage) */
export type Brouillon = Omit<Planche, "numero" | "prims"> & { f: Feuille };

export type Mise = { f: Feuille; zone: Zone; brouillon: Brouillon };

type OptionsMise = {
  id: string;
  titre: string;
  categorie: Categorie;
  indicatif: boolean;
  w: number; // emprise du dessin (m)
  h: number;
  echelles: number[]; // échelles acceptées, de la plus grande à la plus petite
  reserve?: number; // mm autour du dessin (cotes)
  reserveBas?: number; // mm sous le dessin (titre, légende)
  reserveDroite?: number; // mm à droite (légende, tableau)
  format?: Format; // format imposé
  orientation?: Orientation;
};

/**
 * Choisit format, orientation et échelle. Essaie d'abord le format demandé, puis les formats supérieurs
 * si l'échelle voulue (la première de la liste) ne tient pas ; en dernier recours, l'échelle la plus petite qui tient.
 */
export function mettreEnPage(ctx: Contexte, o: OptionsMise): Mise {
  const formats = o.format ? [o.format] : FORMATS_CROISSANTS.slice(FORMATS_CROISSANTS.indexOf(ctx.format));
  const orientations: Orientation[] = o.orientation ? [o.orientation] : ctx.orientation === "auto" ? ["paysage", "portrait"] : [ctx.orientation];
  const reserve = o.reserve ?? 0;
  const essai = (fmt: Format, ori: Orientation, echelles: number[]) => {
    const z = zoneUtile(fmt, ori, o.indicatif);
    const zd = { ...z, w: z.w - (o.reserveDroite ?? 0), h: z.h - (o.reserveBas ?? 0) };
    return choisirEchelle(o.w, o.h, zd, echelles, reserve);
  };
  let choix: { fmt: Format; ori: Orientation; e: number } | null = null;
  // 1. l'échelle voulue, au format demandé ; 2. une autre échelle acceptée, au format demandé ; 3. un format plus grand
  for (const fmt of formats.slice(0, 1)) {
    for (const ori of orientations) {
      const e = essai(fmt, ori, [o.echelles[0]]);
      if (e) {
        choix = { fmt, ori, e };
        break;
      }
    }
    if (choix) break;
  }
  if (!choix) {
    for (const ori of orientations) {
      const e = essai(formats[0], ori, o.echelles);
      if (e && (!choix || e < choix.e)) choix = { fmt: formats[0], ori, e };
    }
  }
  if (!choix) {
    for (const fmt of [...formats.slice(1), ...FORMATS_CROISSANTS.filter((x) => !formats.includes(x))]) {
      for (const ori of orientations) {
        const e = essai(fmt, ori, o.echelles) ?? essai(fmt, ori, [1000, 2000, 5000]);
        if (e && (!choix || FORMATS_CROISSANTS.indexOf(fmt) < FORMATS_CROISSANTS.indexOf(choix.fmt) || e < choix.e)) choix = { fmt, ori, e };
      }
      if (choix) break;
    }
  }
  const c = choix ?? { fmt: "A1" as Format, ori: "paysage" as Orientation, e: o.echelles[o.echelles.length - 1] };
  const [W, H] = dimensions(c.fmt, c.ori);
  const zone = zoneUtile(c.fmt, c.ori, o.indicatif);
  const f = new Feuille();
  f.vue = { echelle: c.e, ox: 0, oy: 0 };
  const remarques: string[] = [];
  const agrandi = c.fmt !== ctx.format && !o.format;
  if (agrandi) remarques.push(`Format ${c.fmt} au lieu de ${ctx.format} : le dessin au 1/${o.echelles[0]} ne tenait pas sur le format demandé.`);
  if (c.e !== o.echelles[0]) remarques.push(`Échelle 1/${c.e} au lieu de 1/${o.echelles[0]} (place disponible).`);
  return {
    f,
    zone,
    brouillon: { id: o.id, titre: o.titre, categorie: o.categorie, format: c.fmt, orientation: c.ori, largeur: W, hauteur: H, echelle: c.e, indicatif: o.indicatif, zone, tableaux: [], formatAgrandi: agrandi, remarques, f },
  };
}

/** Planche sans échelle (tableaux, textes, images) */
export function pageSimple(ctx: Contexte, o: { id: string; titre: string; categorie: Categorie; indicatif: boolean; orientation?: Orientation; format?: Format }): Mise {
  const fmt = o.format ?? ctx.format;
  const ori = o.orientation ?? (ctx.orientation === "auto" ? "paysage" : ctx.orientation);
  const [W, H] = dimensions(fmt, ori);
  const zone = zoneUtile(fmt, ori, o.indicatif);
  const f = new Feuille();
  return { f, zone, brouillon: { id: o.id, titre: o.titre, categorie: o.categorie, format: fmt, orientation: ori, largeur: W, hauteur: H, echelle: null, indicatif: o.indicatif, zone, tableaux: [], remarques: [], f } };
}

/** Place un dessin (emprise modèle min → max) dans un rectangle papier, centré */
export function placer(f: Feuille, min: Point, max: Point, x: number, y: number, w: number, h: number) {
  const k = f.k;
  f.vue = { echelle: f.vue.echelle, ox: x + w / 2 - ((min.x + max.x) / 2) * k, oy: y + h / 2 + ((min.y + max.y) / 2) * k };
}

/** Titre d'un dessin (souligné) avec son échelle */
export function titreDessin(f: Feuille, x: number, y: number, titre: string, echelle: number | null, ali: "g" | "c" = "c") {
  const h = 3.2;
  const t = titre.toUpperCase();
  const w = largeurTexte(t, h, true);
  const x0 = ali === "c" ? x - w / 2 : x;
  f.texteP(x0, y, t, h, { gras: true });
  f.ligneP(x0, y + 1.2, x0 + w, y + 1.2, "textes", EP.moyen);
  f.ligneP(x0, y + 2.0, x0 + w, y + 2.0, "textes", EP.tresFin);
  if (echelle) f.texteP(x0 + w + 3, y, `Éch. 1/${echelle}`, 2.4);
}

/** Coupe un texte en lignes de largeur maximale `w` mm */
export function couperTexte(s: string, w: number, h: number, gras = false): string[] {
  const res: string[] = [];
  for (const paragraphe of s.split("\n")) {
    if (!paragraphe.trim()) {
      res.push("");
      continue;
    }
    let ligne = "";
    for (const mot of paragraphe.split(/\s+/)) {
      const essai = ligne ? `${ligne} ${mot}` : mot;
      if (largeurTexte(essai, h, gras) > w && ligne) {
        res.push(ligne);
        ligne = mot;
      } else ligne = essai;
    }
    if (ligne) res.push(ligne);
  }
  return res;
}

/** Bloc de texte (lignes coupées) ; renvoie la hauteur occupée */
export function blocTexte(f: Feuille, x: number, y: number, w: number, s: string, h = 2.3, o: { gras?: boolean; col?: string; interligne?: number } = {}): number {
  const lignes = couperTexte(s, w, h, o.gras);
  const il = h * (o.interligne ?? 1.45);
  lignes.forEach((l, i) => f.texteP(x, y + h + i * il, l, h, { gras: o.gras, col: o.col }));
  return lignes.length * il + h * 0.4;
}

/** Légende : liste de symboles dessinés par `symbole(x, y)` suivis d'un libellé */
export function legende(f: Feuille, x: number, y: number, titre: string, elements: { libelle: string; symbole: (x: number, y: number) => void }[], largeur = 80): number {
  f.texteP(x, y, titre, 2.6, { gras: true });
  let yy = y + 5;
  for (const e of elements) {
    e.symbole(x + 4, yy - 0.9);
    const h = blocTexte(f, x + 10, yy - 2.6, largeur - 10, e.libelle, 2.0);
    yy += Math.max(5, h + 1.2);
  }
  return yy - y;
}
