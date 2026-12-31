/**
 * parcelle/batiment.ts — LE BÂTIMENT VU DEPUIS LA PARCELLE (V1.8)
 * Emprise au sol (faces extérieures des murs du rez-de-chaussée), porte d'entrée, hauteur, déplacement.
 */

import type { Point, Projet } from "../modele/schema";
import { coteExterieur, directionMur, pointSurMur } from "../modele/geometrie";
import { empreinteNiveau, niveauRDC, niveauxTries } from "../niveaux";
import { aireAnneau } from "../geo/polygones";

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Emprise au sol : contours extérieurs du rez-de-chaussée (faces extérieures des murs) */
export function empriseBatiment(projet: Projet): Point[][] {
  if (!projet.murs.length && !projet.pieces.length) return [];
  return empreinteNiveau(projet, niveauRDC(projet).id).map((p) => p.contour);
}

export const aireEmprise = (polys: Point[][]) => polys.reduce((s, p) => s + aireAnneau(p), 0);

export function boitePolys(polys: Point[][]): { min: Point; max: Point } | null {
  const pts = polys.flat();
  if (!pts.length) return null;
  return { min: { x: Math.min(...pts.map((p) => p.x)), y: Math.min(...pts.map((p) => p.y)) }, max: { x: Math.max(...pts.map((p) => p.x)), y: Math.max(...pts.map((p) => p.y)) } };
}

/** Porte d'entrée du rez-de-chaussée : position (milieu, face extérieure) et normale vers l'extérieur */
export function porteEntree(projet: Projet): { p: Point; normale: Point; largeur: number; murId: string } | null {
  const rdc = niveauRDC(projet);
  const murs = new Map(projet.murs.map((m) => [m.id, m]));
  const portes = projet.portes.filter((o) => murs.get(o.murId)?.niveauId === rdc.id);
  const porte = portes.find((o) => /porte-entree/.test(o.typeId ?? "")) ?? portes.find((o) => /entree|exterieur/.test(o.typeId ?? ""));
  if (!porte) return null;
  const mur = murs.get(porte.murId)!;
  const vue = { ...projet, pieces: projet.pieces.filter((x) => x.niveauId === rdc.id) };
  const cote = coteExterieur(vue, mur);
  const u = directionMur(mur);
  const s = cote === "gauche" ? 1 : -1;
  const n = { x: -u.y * s, y: u.x * s };
  const c = pointSurMur(mur, porte.position);
  return { p: { x: c.x + n.x * (mur.epaisseur / 2), y: c.y + n.y * (mur.epaisseur / 2) }, normale: n, largeur: porte.largeur, murId: mur.id };
}

/** Centre des pièces d'eau du rez-de-chaussée (pour rapprocher la fosse) */
export function centrePiecesEau(projet: Projet): Point | null {
  const rdc = niveauRDC(projet);
  const eau = projet.pieces.filter((p) => p.niveauId === rdc.id && /salle d.eau|salle de bain|douche|wc|toilette|cuisine|buanderie/i.test(p.nom.normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
  const pts = eau.flatMap((p) => p.contour);
  if (!pts.length) return null;
  return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
}

/** Hauteur du bâtiment au-dessus du sol fini du rez-de-chaussée (m) : niveaux + toiture */
export function hauteurBatiment(projet: Projet, zToiture?: number): number {
  const tries = niveauxTries(projet).filter((n) => n.altitude >= -0.01 && (projet.murs.some((m) => m.niveauId === n.id) || projet.dalles.some((d) => d.niveauId === n.id)));
  const haut = tries.reduce((h, n) => Math.max(h, n.altitude + Math.max(n.hauteur, ...projet.murs.filter((m) => m.niveauId === n.id).map((m) => m.hauteur))), 0);
  return Math.max(haut, zToiture ?? 0);
}

/** Nombre de niveaux construits (rez-de-chaussée compris, hors sous-sol) */
export function nombreNiveaux(projet: Projet): number {
  return niveauxTries(projet).filter((n) => n.altitude >= -0.01 && projet.murs.some((m) => m.niveauId === n.id)).length || 1;
}

/** Déplace tout le bâtiment (murs, pièces, meubles, escaliers…) ; la parcelle et ses aménagements ne bougent pas */
export function translaterProjet(projet: Projet, dx: number, dy: number): Projet {
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return projet;
  const t = (q: Point): Point => ({ x: r3(q.x + dx), y: r3(q.y + dy) });
  return {
    ...projet,
    murs: projet.murs.map((m) => ({ ...m, debut: t(m.debut), fin: t(m.fin) })),
    pieces: projet.pieces.map((x) => ({ ...x, contour: x.contour.map(t) })),
    dalles: projet.dalles.map((x) => ({ ...x, contour: x.contour.map(t) })),
    mobilier: projet.mobilier.map((m) => ({ ...m, ...t(m) })),
    cotes: projet.cotes.map((x) => ({ ...x, debut: t(x.debut), fin: t(x.fin) })),
    textes: projet.textes.map((x) => ({ ...x, position: t(x.position) })),
    escaliers: (projet.escaliers ?? []).map((e) => ({ ...e, ...t(e) })),
    gardeCorps: (projet.gardeCorps ?? []).map((g) => ({ ...g, points: g.points.map(t) })),
    luminaires: (projet.luminaires ?? []).map((l) => ({ ...l, ...t(l) })),
    rampes: (projet.rampes ?? []).map((r) => ({ ...r, debut: t(r.debut), fin: t(r.fin) })),
    toitures: (projet.toitures ?? []).map((z) => ({ ...z, zone: z.zone.map(t) })),
    ...(projet.annexes ? { annexes: projet.annexes.map((a) => ({ ...a, ...t(a) })) } : {}),
  };
}
