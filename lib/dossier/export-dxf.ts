/**
 * export-dxf.ts — DXF D'UNE PLANCHE (reprise dans AutoCAD ou tout autre logiciel de DAO)
 * ======================================================================================
 * Bibliothèque légère : dxf-writer.
 * - Unités : millimètres RÉELS. Les coordonnées papier sont multipliées par l'échelle de la planche
 *   (un plan au 1/100 est donc exporté en vraie grandeur : 1 unité = 1 mm sur le chantier).
 *   Les documents sans échelle (tableaux) sont exportés en millimètres papier.
 * - Calques séparés : MURS, OUVERTURES, COTATIONS, TEXTES, MOBILIER, RESEAUX, STRUCTURE, HACHURES,
 *   TERRAIN, TOITURE, AXES, CADRE, CARTOUCHE. Les traits interrompus vont sur un calque
 *   « <CALQUE>_TIRETS » ou « <CALQUE>_POINTILLES » qui porte le type de ligne.
 * - Les aplats de couleur et les images (perspectives) ne sont pas exportés (traits et textes seulement).
 */

import Drawing from "dxf-writer";
import { CALQUES, largeurTexte, type Calque, type Style } from "./dessin";
import type { Planche } from "./planche";

/** Texte DXF : caractères non ASCII en \U+XXXX (lisible par toutes les versions) */
function texteDxf(s: string): string {
  let r = "";
  for (const c of s) {
    const code = c.codePointAt(0)!;
    r += code < 128 ? c : `\\U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
  }
  return r;
}

export function plancheVersDXF(pl: Planche): string {
  const d = new Drawing();
  d.setUnits("Millimeters");
  const k = pl.echelle ?? 1;
  d.header("LTSCALE", [[40, k]]);
  d.addLineType("MIXTE", "__ . __ . ", [6, -1.5, 0.5, -1.5]);
  const couleurs = new Map<Calque, { nom: string; aci: number }>(CALQUES.map((c) => [c.id, { nom: c.nom, aci: c.couleurDXF }]));
  const crees = new Set<string>();
  const calque = (c: Calque, st?: Style) => {
    const base = couleurs.get(c) ?? { nom: c.toUpperCase(), aci: 7 };
    const suffixe = st === "tirets" ? "_TIRETS" : st === "pointilles" ? "_POINTILLES" : st === "mixte" ? "_MIXTE" : "";
    const nom = base.nom + suffixe;
    if (!crees.has(nom)) {
      d.addLayer(nom, base.aci, st === "tirets" ? "DASHED" : st === "pointilles" ? "DOTTED" : st === "mixte" ? "MIXTE" : "CONTINUOUS");
      crees.add(nom);
    }
    d.setActiveLayer(nom);
  };
  const X = (x: number) => x * k;
  const Y = (y: number) => (pl.hauteur - y) * k;
  for (const p of pl.prims) {
    if (p.t === "l") {
      if (p.ep <= 0) continue;
      calque(p.c, p.st);
      d.drawLine(X(p.x1), Y(p.y1), X(p.x2), Y(p.y2));
    } else if (p.t === "pl") {
      if (p.ep <= 0 || p.pts.length < 4) continue;
      calque(p.c, p.st);
      const pts: [number, number][] = [];
      for (let i = 0; i + 1 < p.pts.length; i += 2) pts.push([X(p.pts[i]), Y(p.pts[i + 1])]);
      d.drawPolyline(pts, p.ferme !== false);
    } else if (p.t === "cercle") {
      if (p.ep <= 0) continue;
      calque(p.c, p.st);
      d.drawCircle(X(p.x), Y(p.y), p.r * k);
    } else if (p.t === "txt") {
      if (!p.s.trim()) continue;
      calque(p.c === "cotes" ? "cotes" : p.c === "cadre" || p.c === "cartouche" ? p.c : p.c === "murs" || p.c === "ouvertures" ? "textes" : p.c);
      // alignement fait à la main (point de base à gauche) : plus fiable d'un logiciel à l'autre
      const w = largeurTexte(p.s, p.h, p.gras);
      const dx = p.ali === "c" ? -w / 2 : p.ali === "d" ? -w : 0;
      const a = ((p.rot ?? 0) * Math.PI) / 180;
      d.drawText(X(p.x + dx * Math.cos(a)), Y(p.y - dx * Math.sin(a)), p.h * k * 0.72, p.rot ?? 0, texteDxf(p.s));
    }
  }
  return d.toDxfString();
}
