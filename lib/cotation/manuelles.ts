/**
 * manuelles.ts — COTES POSÉES À LA MAIN : ASSOCIATIVITÉ
 * =====================================================
 *
 * Quand on pose une cote, chaque point cliqué est « attaché » à l'élément le plus proche :
 *   - un bord de porte ou de fenêtre (le point suit l'ouverture quand on la déplace) ;
 *   - un mur (distance depuis son début ou sa fin, décalage vers une face) : le point suit le mur.
 * À l'affichage et dans le dossier, la cote est recalculée à partir de ces attaches : elle se met à jour toute seule.
 * Si l'élément a été supprimé, la cote garde ses derniers points connus.
 */

import type { Attache, Cote, Mur, Point, Projet } from "../modele/schema";
import { directionMur, longueurMur, pointSurMur } from "../modele/geometrie";

const gauche = (m: Mur) => {
  const u = directionMur(m);
  return { x: -u.y, y: u.x };
};

/** Position actuelle d'un point attaché (null si l'élément n'existe plus) */
export function resoudreAttache(projet: Pick<Projet, "murs" | "portes" | "fenetres">, a: Attache): Point | null {
  if ("murId" in a) {
    const m = projet.murs.find((x) => x.id === a.murId);
    if (!m) return null;
    const L = longueurMur(m);
    const p = pointSurMur(m, a.depuis === "debut" ? a.t : L - a.t);
    const g = gauche(m);
    return { x: p.x + g.x * a.o, y: p.y + g.y * a.o };
  }
  const o = [...projet.portes, ...projet.fenetres].find((x) => x.id === a.ouvertureId);
  const m = o && projet.murs.find((x) => x.id === o.murId);
  if (!o || !m) return null;
  const d = a.bord === "debut" ? o.position - o.largeur / 2 : a.bord === "fin" ? o.position + o.largeur / 2 : o.position;
  const p = pointSurMur(m, d);
  const g = gauche(m);
  return { x: p.x + g.x * a.o, y: p.y + g.y * a.o };
}

/** Points de définition d'une cote, selon son mode (avant résolution des attaches) */
export function pointsBruts(c: Cote): Point[] {
  const mode = c.mode ?? "alignee";
  if ((mode === "chaine" || mode === "cumulee" || mode === "angulaire" || mode === "rayon" || mode === "diametre") && c.points?.length) return c.points;
  if (mode === "niveau" || mode === "surface") return [c.debut];
  return [c.debut, c.fin];
}

/** Points actuels d'une cote : chaque point attaché suit son mur ou son ouverture */
export function pointsCote(projet: Pick<Projet, "murs" | "portes" | "fenetres">, c: Cote): Point[] {
  const pts = pointsBruts(c);
  return pts.map((p, i) => {
    const a = c.attaches?.[i];
    return (a && resoudreAttache(projet, a)) || p;
  });
}

/**
 * Attache d'un point cliqué : bord d'ouverture le plus proche (à `tol` près), sinon mur le plus proche
 * (le point est sur l'épaisseur du mur ou sur son prolongement d'une demi-épaisseur). Sinon null (point libre).
 */
export function attacherPoint(projet: Pick<Projet, "murs" | "portes" | "fenetres">, niveauId: string | null, p: Point, tol = 0.06): Attache | null {
  const murs = projet.murs.filter((m) => !niveauId || m.niveauId === niveauId);
  // 1. bords d'ouvertures
  let best: { a: Attache; d: number } | null = null;
  for (const o of [...projet.portes, ...projet.fenetres]) {
    const m = murs.find((x) => x.id === o.murId);
    if (!m) continue;
    const u = directionMur(m), g = gauche(m);
    const t = (p.x - m.debut.x) * u.x + (p.y - m.debut.y) * u.y;
    const off = (p.x - m.debut.x) * g.x + (p.y - m.debut.y) * g.y;
    if (Math.abs(off) > m.epaisseur / 2 + tol) continue;
    for (const [bord, d] of [["debut", o.position - o.largeur / 2], ["fin", o.position + o.largeur / 2]] as const) {
      const ecart = Math.abs(t - d);
      if (ecart <= tol && (!best || ecart < best.d)) best = { a: { ouvertureId: o.id, bord, o: arrondirFace(off, m) }, d: ecart };
    }
  }
  if (best) return best.a;
  // 2. murs (y compris le prolongement d'une demi-épaisseur aux extrémités : angles extérieurs)
  let meilleur: { a: Attache; d: number } | null = null;
  for (const m of murs) {
    const u = directionMur(m), g = gauche(m);
    const L = longueurMur(m), e2 = m.epaisseur / 2;
    const t = (p.x - m.debut.x) * u.x + (p.y - m.debut.y) * u.y;
    const off = (p.x - m.debut.x) * g.x + (p.y - m.debut.y) * g.y;
    if (t < -e2 - tol || t > L + e2 + tol || Math.abs(off) > e2 + tol) continue;
    const d = Math.max(0, Math.abs(off) - e2) + Math.max(0, -e2 - t, t - L - e2);
    const a: Attache = t <= L / 2 ? { murId: m.id, depuis: "debut", t: r4(t), o: arrondirFace(off, m) } : { murId: m.id, depuis: "fin", t: r4(L - t), o: arrondirFace(off, m) };
    if (!meilleur || d < meilleur.d) meilleur = { a, d };
  }
  return meilleur?.a ?? null;
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
/** Décalage ramené sur une face ou l'axe quand il en est tout proche (2 cm) */
function arrondirFace(off: number, m: Mur): number {
  const e2 = m.epaisseur / 2;
  for (const v of [-e2, 0, e2]) if (Math.abs(off - v) < 0.02) return r4(v);
  return r4(off);
}

/** Attaches de tous les points d'une cote (null pour un point libre) */
export function attacherPoints(projet: Pick<Projet, "murs" | "portes" | "fenetres">, niveauId: string | null, pts: Point[]): (Attache | null)[] {
  return pts.map((p) => attacherPoint(projet, niveauId, p));
}
