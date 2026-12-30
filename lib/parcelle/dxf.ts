/**
 * parcelle/dxf.ts — IMPORT D'UN LEVÉ TOPOGRAPHIQUE (DXF texte) (V1.8)
 * ===================================================================
 * Lit les polylignes fermées (LWPOLYLINE, POLYLINE) et les lignes (LINE) mises bout à bout, puis propose
 * comme contour de la parcelle celle qui est sur un calque identifiable (« PARCELLE », « LIMITES »,
 * « CADASTRE », « PROPRIETE »…) ; à défaut, la plus grande. L'utilisateur confirme avant l'import.
 * Les altitudes (code 30) des sommets sont gardées si elles existent.
 */

import { surfaceBornes } from "./geometrie";

export type ContourDXF = { calque: string; points: { x: number; y: number; z?: number }[]; surface: number; reconnu: boolean; source: string };

export const MOTIF_CALQUE_PARCELLE = /parcel|limite|cadastr|propri|contour|lot\b|lotissement|terrain|perim|perim[eè]tre|bornage|borne/i;

type Paire = { code: number; valeur: string };

function paires(texte: string): Paire[] {
  const l = texte.replace(/\r/g, "").split("\n");
  const res: Paire[] = [];
  for (let i = 0; i + 1 < l.length; i += 2) {
    const code = parseInt(l[i].trim(), 10);
    if (Number.isNaN(code)) {
      i--; // ligne décalée : on se resynchronise
      continue;
    }
    res.push({ code, valeur: l[i + 1].trim() });
  }
  return res;
}

const proche = (a: { x: number; y: number }, b: { x: number; y: number }, tol: number) => Math.hypot(a.x - b.x, a.y - b.y) <= tol;

/** Retire le dernier point s'il répète le premier, et les points en double */
function nettoyer(pts: { x: number; y: number; z?: number }[]) {
  const res: typeof pts = [];
  for (const p of pts) if (!res.length || !proche(res[res.length - 1], p, 1e-4)) res.push(p);
  if (res.length > 2 && proche(res[0], res[res.length - 1], 1e-4)) res.pop();
  return res;
}

/** Contours fermés trouvés dans un fichier DXF (le premier est celui proposé) */
export function contoursDXF(texte: string): ContourDXF[] {
  const p = paires(texte);
  const res: ContourDXF[] = [];
  const lignes: { calque: string; a: { x: number; y: number; z?: number }; b: { x: number; y: number; z?: number } }[] = [];
  let i = p.findIndex((x) => x.code === 2 && x.valeur.toUpperCase() === "ENTITIES");
  if (i < 0) i = 0;
  while (i < p.length) {
    const x = p[i];
    if (x.code === 0 && x.valeur === "ENDSEC") break;
    if (x.code === 0 && x.valeur === "LWPOLYLINE") {
      let calque = "0", ferme = false;
      const pts: { x: number; y: number; z?: number }[] = [];
      let elev: number | undefined;
      i++;
      while (i < p.length && p[i].code !== 0) {
        const q = p[i];
        if (q.code === 8) calque = q.valeur;
        else if (q.code === 70) ferme = (parseInt(q.valeur, 10) & 1) === 1;
        else if (q.code === 38) elev = parseFloat(q.valeur);
        else if (q.code === 10) pts.push({ x: parseFloat(q.valeur), y: 0 });
        else if (q.code === 20 && pts.length) pts[pts.length - 1].y = parseFloat(q.valeur);
        i++;
      }
      const n = nettoyer(pts.map((q) => (elev !== undefined && elev !== 0 ? { ...q, z: elev } : q)));
      if (n.length >= 3 && (ferme || proche(pts[0], pts[pts.length - 1], 1e-3))) res.push({ calque, points: n, surface: surfaceBornes(n), reconnu: MOTIF_CALQUE_PARCELLE.test(calque), source: "polyligne" });
      else if (n.length >= 2) for (let k = 0; k + 1 < n.length; k++) lignes.push({ calque, a: n[k], b: n[k + 1] });
      continue;
    }
    if (x.code === 0 && x.valeur === "POLYLINE") {
      let calque = "0", ferme = false;
      const pts: { x: number; y: number; z?: number }[] = [];
      i++;
      while (i < p.length && p[i].code !== 0) {
        if (p[i].code === 8) calque = p[i].valeur;
        if (p[i].code === 70) ferme = (parseInt(p[i].valeur, 10) & 1) === 1;
        i++;
      }
      while (i < p.length && p[i].code === 0 && p[i].valeur === "VERTEX") {
        i++;
        const v: { x: number; y: number; z?: number } = { x: 0, y: 0 };
        while (i < p.length && p[i].code !== 0) {
          if (p[i].code === 10) v.x = parseFloat(p[i].valeur);
          if (p[i].code === 20) v.y = parseFloat(p[i].valeur);
          if (p[i].code === 30 && parseFloat(p[i].valeur) !== 0) v.z = parseFloat(p[i].valeur);
          i++;
        }
        pts.push(v);
      }
      if (i < p.length && p[i].valeur === "SEQEND") i++;
      const n = nettoyer(pts);
      if (n.length >= 3 && (ferme || proche(pts[0], pts[pts.length - 1], 1e-3))) res.push({ calque, points: n, surface: surfaceBornes(n), reconnu: MOTIF_CALQUE_PARCELLE.test(calque), source: "polyligne" });
      continue;
    }
    if (x.code === 0 && x.valeur === "LINE") {
      let calque = "0";
      const a: { x: number; y: number; z?: number } = { x: 0, y: 0 }, b: { x: number; y: number; z?: number } = { x: 0, y: 0 };
      i++;
      while (i < p.length && p[i].code !== 0) {
        const q = p[i];
        const v = parseFloat(q.valeur);
        if (q.code === 8) calque = q.valeur;
        else if (q.code === 10) a.x = v;
        else if (q.code === 20) a.y = v;
        else if (q.code === 30 && v !== 0) a.z = v;
        else if (q.code === 11) b.x = v;
        else if (q.code === 21) b.y = v;
        else if (q.code === 31 && v !== 0) b.z = v;
        i++;
      }
      lignes.push({ calque, a, b });
      continue;
    }
    i++;
  }
  // lignes mises bout à bout, calque par calque
  const parCalque = new Map<string, typeof lignes>();
  for (const l of lignes) parCalque.set(l.calque, [...(parCalque.get(l.calque) ?? []), l]);
  for (const [calque, ls] of parCalque) {
    const reste = [...ls];
    while (reste.length) {
      const premier = reste.shift()!;
      const chaine = [premier.a, premier.b];
      let ajoute = true;
      while (ajoute) {
        ajoute = false;
        const fin = chaine[chaine.length - 1];
        const k = reste.findIndex((l) => proche(l.a, fin, 0.01) || proche(l.b, fin, 0.01));
        if (k >= 0) {
          const l = reste.splice(k, 1)[0];
          chaine.push(proche(l.a, fin, 0.01) ? l.b : l.a);
          ajoute = true;
        }
      }
      if (chaine.length >= 4 && proche(chaine[0], chaine[chaine.length - 1], 0.01)) {
        const n = nettoyer(chaine);
        if (n.length >= 3) res.push({ calque, points: n, surface: surfaceBornes(n), reconnu: MOTIF_CALQUE_PARCELLE.test(calque), source: "lignes" });
      }
    }
  }
  // calque reconnu d'abord, puis la plus grande surface
  return res.filter((c) => c.surface > 1).sort((a, b) => Number(b.reconnu) - Number(a.reconnu) || b.surface - a.surface);
}

/** Petit DXF d'exemple (pour les essais) : un contour sur le calque « PARCELLE » et un bâtiment voisin */
export function dxfExemple(points: { x: number; y: number }[], calque = "PARCELLE"): string {
  const l = ["0", "SECTION", "2", "ENTITIES"];
  l.push("0", "LWPOLYLINE", "8", "BATI_VOISIN", "90", "4", "70", "1");
  for (const q of [{ x: -12, y: 2 }, { x: -4, y: 2 }, { x: -4, y: 10 }, { x: -12, y: 10 }]) l.push("10", String(q.x), "20", String(q.y));
  l.push("0", "LWPOLYLINE", "8", calque, "90", String(points.length), "70", "1");
  for (const q of points) l.push("10", String(q.x), "20", String(q.y));
  l.push("0", "ENDSEC", "0", "EOF");
  return l.join("\n");
}
