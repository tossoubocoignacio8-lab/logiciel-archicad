/**
 * verification.ts — VÉRIFICATION AUTOMATIQUE AVANT EXPORT
 * =======================================================
 * Contrôles sur chaque planche :
 *   - textes qui se chevauchent (étiquettes, cotes) ;
 *   - cotes illisibles (texte plus long que la ligne de cote, ou trop petit) ;
 *   - planches vides ;
 *   - éléments hors du cadre ou sous le cartouche.
 * Chaque problème indique la planche et, si possible, les étiquettes à déplacer (surlignées dans l'aperçu).
 */

import { boiteTexte, emprisePrims, largeurTexte, type Prim } from "./dessin";
import { MARGE, type Planche } from "./planche";

export type Probleme = { plancheId: string; numero: string; titre: string; genre: "chevauchement" | "cote" | "vide" | "hors-cadre"; message: string; ids: string[]; x?: number; y?: number };

type Txt = Extract<Prim, { t: "txt" }>;
const habillage = (c: string) => c === "cadre" || c === "cartouche";

export function verifierPlanche(pl: Planche): Probleme[] {
  const res: Probleme[] = [];
  const base = { plancheId: pl.id, numero: pl.numero, titre: pl.titre };
  const contenu = pl.prims.filter((p) => !habillage(p.c));
  // 1. planche vide
  if (contenu.length < 8) res.push({ ...base, genre: "vide", message: "Planche vide ou presque vide.", ids: [] });

  // 2. textes qui se chevauchent
  const textes = contenu.filter((p): p is Txt => p.t === "txt" && p.s.trim().length > 0).map((p) => ({ p, b: boiteTexte(p) }));
  let n = 0;
  for (let i = 0; i < textes.length && n < 12; i++) {
    for (let j = i + 1; j < textes.length && n < 12; j++) {
      const A = textes[i], B = textes[j];
      if (A.p.id && A.p.id === B.p.id) continue;
      const ix = Math.min(A.b.x2, B.b.x2) - Math.max(A.b.x1, B.b.x1);
      const iy = Math.min(A.b.y2, B.b.y2) - Math.max(A.b.y1, B.b.y1);
      if (ix <= 0.3 || iy <= 0.3) continue;
      const aire = Math.min((A.b.x2 - A.b.x1) * (A.b.y2 - A.b.y1), (B.b.x2 - B.b.x1) * (B.b.y2 - B.b.y1));
      if (ix * iy < aire * 0.2) continue;
      // seules les étiquettes déplaçables sont signalées (les tableaux et légendes sont mis en page sans chevauchement)
      if (!A.p.id && !B.p.id) continue;
      n++;
      res.push({ ...base, genre: "chevauchement", message: `Textes qui se chevauchent : « ${A.p.s} » et « ${B.p.s} ».`, ids: [A.p.id, B.p.id].filter((x): x is string => Boolean(x)), x: (A.b.x1 + A.b.x2) / 2, y: (A.b.y1 + A.b.y2) / 2 });
    }
  }

  // 3. cotes illisibles
  let nc = 0;
  for (const { p } of textes) {
    if (!p.cote || nc >= 8) continue;
    const w = largeurTexte(p.s, p.h);
    if (p.h < 1.4 || (p.longueurCote !== undefined && w > p.longueurCote + 1.5)) {
      nc++;
      res.push({ ...base, genre: "cote", message: `Cote « ${p.s} » illisible : texte plus long que la ligne de cote (${w.toFixed(1)} mm pour ${(p.longueurCote ?? 0).toFixed(1)} mm). Déplacez-la ou agrandissez l'échelle.`, ids: p.id ? [p.id] : [], x: p.x, y: p.y });
    }
  }

  // 4. éléments hors cadre ou sous le cartouche
  const cartouche = pl.prims.find((p) => p.c === "cartouche" && p.t === "pl" && p.ep >= 0.5);
  const bc = cartouche ? emprisePrims([cartouche]) : null;
  let nh = 0;
  for (const p of contenu) {
    if (nh >= 6) break;
    const b = emprisePrims([p]);
    if (!b) continue;
    const hors = b.x1 < MARGE - 0.5 || b.y1 < MARGE - 0.5 || b.x2 > pl.largeur - MARGE + 0.5 || b.y2 > pl.hauteur - MARGE + 0.5;
    const sousCartouche = bc && b.x2 > bc.x1 + 0.5 && b.x1 < bc.x2 - 0.5 && b.y2 > bc.y1 + 0.5 && b.y1 < bc.y2 - 0.5;
    if (hors || sousCartouche) {
      nh++;
      const quoi = p.t === "txt" ? `texte « ${p.s} »` : "élément de dessin";
      res.push({ ...base, genre: "hors-cadre", message: `${quoi} ${hors ? "hors du cadre" : "sous le cartouche"}.`, ids: p.t === "txt" && p.id ? [p.id] : [], x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });
    }
  }
  return res;
}

export function verifierDossier(planches: Planche[]): Probleme[] {
  return planches.flatMap(verifierPlanche);
}

/**
 * Placement automatique des étiquettes : une étiquette déplaçable (texte avec identifiant, hors cotes)
 * qui chevauche un autre texte est décalée de quelques millimètres, dans la première position libre.
 * Les textes qui partagent un identifiant (nom + surface d'une pièce) bougent ensemble.
 * Les déplacements manuels de l'utilisateur sont appliqués après, et restent prioritaires.
 */
export function desenchevetrer(prims: Prim[]): number {
  type Boite = { x1: number; y1: number; x2: number; y2: number };
  const textes = prims.filter((p): p is Txt => p.t === "txt" && p.s.trim().length > 0 && !habillage(p.c));
  const fixes: Boite[] = textes.filter((p) => !p.id).map(boiteTexte);
  // les textes de cote d'abord (glissés le long de leur ligne), puis les étiquettes
  const groupes = new Map<string, Txt[]>();
  for (const p of textes) if (p.id && p.cote) groupes.set("c:" + p.id + ":" + p.x.toFixed(1) + ":" + p.y.toFixed(1), [p]);
  for (const p of textes) if (p.id && !p.cote) groupes.set(p.id, [...(groupes.get(p.id) ?? []), p]);
  const touche = (a: Boite, b: Boite) => Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > 0.3 && Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > 0.3;
  const essais: [number, number][] = [[0, 0]];
  for (const r of [1.5, 3, 4.5, 6]) essais.push([0, -r], [0, r], [r, 0], [-r, 0], [r, -r], [-r, -r], [r, r], [-r, r]);
  let deplaces = 0;
  for (const g of groupes.values()) {
    const boites = g.map(boiteTexte);
    let choisi: [number, number] | null = null;
    let liste = essais;
    if (g[0].cote) {
      const r = ((g[0].rot ?? 0) * Math.PI) / 180;
      const ux = Math.cos(r), uy = -Math.sin(r);
      liste = [[0, 0]];
      for (const d of [1.5, 3, 4.5, 6, 8]) liste.push([ux * d, uy * d], [-ux * d, -uy * d]);
    }
    for (const [dx, dy] of liste) {
      const dec = boites.map((b) => ({ x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy }));
      if (!dec.some((b) => fixes.some((f) => touche(b, f)))) { choisi = [dx, dy]; break; }
    }
    const [dx, dy] = choisi ?? [0, 0];
    if (dx || dy) {
      deplaces++;
      for (const p of g) { p.x += dx; p.y += dy; }
    }
    for (const b of boites) fixes.push({ x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy });
  }
  return deplaces;
}
