/**
 * meubler.ts — PLACEMENT DU MOBILIER PAR RÈGLES (code, sans IA)
 * ==============================================================
 *
 * Pour chaque pièce, les meubles sont posés un par un, du plus contraignant au plus libre.
 * Pour chacun, on essaie des positions (dos contre chaque mur, ou sur une grille) et on garde
 * la meilleure position SANS ERREUR d'après le vérificateur de la V1.3 (problemesDuMeuble) :
 *   - lit : tête contre un mur plein (pas sous une fenêtre), loin de la porte, 70 cm sur les côtés ;
 *   - chevets de part et d'autre de la tête du lit ;
 *   - cuisine : réfrigérateur, évier, plan de travail, plaques à la suite, le long des murs ;
 *   - canapé face au meuble TV (mur opposé, ou à 2,8 m), table basse entre les deux ;
 *   - table à manger près de la cuisine ;
 *   - douche dans un angle, WC loin de la porte, bureau près d'une fenêtre ;
 *   - débattement des portes et passages de 90 cm toujours libres (vérifiés).
 * Un meuble sans place valable n'est pas posé (il est signalé).
 */

import type { Mobilier, Piece, Point, Projet } from "../modele/schema";
import { dimensionsMobilier, localVersPlan, objetCatalogue } from "../catalogue";
import { pointSurMur } from "../modele/geometrie";
import { accesDePiece, contexteMeubles, passageLibre, problemesDuMeuble, type ContexteMeubles, type InfoMeuble } from "../verification/verifier";
import { regleMeuble } from "../verification/regles";
import { distancePointSegment, empreinte, pieceAuPoint } from "../verification/outils";
import type { TypePiece } from "./programme";

export type DemandeMeubles = { piece: Piece; type: TypePiece; meubles: string[] };

type Rect = { x0: number; y0: number; x1: number; y1: number };
type Cote = "bas" | "haut" | "gauche" | "droite";
type Candidat = { x: number; y: number; rotation: number; cout: number; cote?: Cote };

const r2 = (v: number) => Math.round(v * 100) / 100;
const CUISINE = /^(refrigerateur|evier|plan-travail|plaques|cuisiniere|lave-vaisselle|four)/;
const PRIORITE: [RegExp, number][] = [
  [/^lit|^futon/, 0],
  [/^refrigerateur/, 1],
  [/^(evier|plaques|plan-travail|cuisiniere|lave-vaisselle)/, 2],
  [/^(douche|baignoire)/, 3],
  [/^wc/, 4],
  [/^(lavabo|meuble-vasque|meuble-double-vasque)/, 5],
  [/^armoire|^dressing|^penderie/, 6],
  [/^meuble-tv/, 7],
  [/^canape/, 8],
  [/^bureau/, 9],
  [/^table-(?!basse)/, 10],
  [/^buffet|^commode/, 11],
  [/^chevet/, 0.5],
  [/^table-basse/, 21],
  [/^chaise/, 22],
];
const priorite = (id: string) => PRIORITE.find(([r]) => r.test(formeDe(id)))?.[1] ?? 15;
const formeDe = (id: string) => objetCatalogue(id)?.forme ?? id;

/** Rectangle intérieur d'une pièce rectangulaire (faces des murs) */
function interieur(projet: Projet, piece: Piece): Rect {
  const xs = piece.contour.map((p) => p.x);
  const ys = piece.contour.map((p) => p.y);
  const r = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  const demi = (a: Point, b: Point) => {
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const mur = projet.murs.find((w) => distancePointSegment(m, w.debut, w.fin) < 0.02);
    return (mur?.epaisseur ?? 0.1) / 2;
  };
  return {
    x0: r.x0 + demi({ x: r.x0, y: r.y0 }, { x: r.x0, y: r.y1 }),
    x1: r.x1 - demi({ x: r.x1, y: r.y0 }, { x: r.x1, y: r.y1 }),
    y0: r.y0 + demi({ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y0 }),
    y1: r.y1 - demi({ x: r.x0, y: r.y1 }, { x: r.x1, y: r.y1 }),
  };
}

/** Positions « dos contre un mur » sur les 4 côtés de la pièce */
function contreLesMurs(r: Rect, l: number, p: number, pas = 0.05): Candidat[] {
  const res: Candidat[] = [];
  const jeu = 0.02;
  for (let t = r.x0 + l / 2 + jeu; t <= r.x1 - l / 2 - jeu + 1e-6; t += pas) {
    res.push({ x: r2(t), y: r2(r.y0 + jeu + p / 2), rotation: 180, cout: 0, cote: "bas" });
    res.push({ x: r2(t), y: r2(r.y1 - jeu - p / 2), rotation: 0, cout: 0, cote: "haut" });
  }
  for (let t = r.y0 + l / 2 + jeu; t <= r.y1 - l / 2 - jeu + 1e-6; t += pas) {
    res.push({ x: r2(r.x0 + jeu + p / 2), y: r2(t), rotation: 90, cout: 0, cote: "gauche" });
    res.push({ x: r2(r.x1 - jeu - p / 2), y: r2(t), rotation: 270, cout: 0, cote: "droite" });
  }
  return res;
}

/** Positions libres sur une grille (tables, fauteuils...) */
function surGrille(r: Rect, pas = 0.1): Candidat[] {
  const res: Candidat[] = [];
  for (let x = r.x0 + 0.3; x <= r.x1 - 0.3; x += pas) for (let y = r.y0 + 0.3; y <= r.y1 - 0.3; y += pas) for (const rotation of [0, 90]) res.push({ x: r2(x), y: r2(y), rotation, cout: 0 });
  return res;
}

/** Milieu du dos d'un meuble (tête de lit) */
function dos(c: { x: number; y: number; rotation: number }, p: number): Point {
  const a = (c.rotation * Math.PI) / 180;
  return { x: c.x - Math.sin(a) * (p / 2), y: c.y + Math.cos(a) * (p / 2) };
}
/** Point devant le meuble, à `d` mètres de sa face avant */
function devant(c: { x: number; y: number; rotation: number }, p: number, d: number): Point {
  const a = (c.rotation * Math.PI) / 180;
  return { x: c.x + Math.sin(a) * (p / 2 + d), y: c.y - Math.cos(a) * (p / 2 + d) };
}
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function meubler(projet: Projet, demandes: DemandeMeubles[]): { projet: Projet; nonPlaces: string[] } {
  const res: Projet = { ...projet, mobilier: [...projet.mobilier] };
  const ctx = contexteMeubles(res);
  const nonPlaces: string[] = [];
  let compteur = 0;
  const ids = new Set(res.mobilier.map((m) => m.id));
  const murs = new Map(res.murs.map((m) => [m.id, m]));

  // les cuisines d'abord : la table à manger se place ensuite près d'elles
  const ordrePieces = [...demandes].sort((a, b) => Number(b.type === "cuisine") - Number(a.type === "cuisine"));
  const cuisineGlobale = (): Point | null => {
    const c = res.mobilier.filter((m) => CUISINE.test(formeDe(m.catalogueId)));
    return c.length ? { x: c.reduce((s, m) => s + m.x, 0) / c.length, y: c.reduce((s, m) => s + m.y, 0) / c.length } : null;
  };

  for (const dm of ordrePieces) {
    if (!dm.meubles.length) continue;
    // plusieurs positions du lit sont essayées si tout ne rentre pas (armoire, chevets…)
    const avant = res.mobilier.length;
    const compteurAvant = compteur;
    let meilleurEssai: { mobilier: Projet["mobilier"]; compteur: number; manque: string[] } | null = null;
    const aUnLit = dm.meubles.some((id) => /^lit|^futon/.test(formeDe(id)));
    for (let rangLit = 0; rangLit < (aUnLit ? 4 : 1); rangLit++) {
      for (const m of res.mobilier.slice(avant)) ids.delete(m.id);
      res.mobilier.length = avant;
      compteur = compteurAvant;
      const manque = meublerPiece(dm, rangLit);
      if (!meilleurEssai || manque.length < meilleurEssai.manque.length) meilleurEssai = { mobilier: res.mobilier.slice(avant), compteur, manque };
      if (!manque.length) break;
    }
    for (const m of res.mobilier.slice(avant)) ids.delete(m.id);
    res.mobilier.length = avant;
    res.mobilier.push(...meilleurEssai!.mobilier);
    for (const m of meilleurEssai!.mobilier) ids.add(m.id);
    compteur = meilleurEssai!.compteur;
    nonPlaces.push(...meilleurEssai!.manque);
  }
  return { projet: res, nonPlaces };

  function meublerPiece(dm: DemandeMeubles, rangLit: number): string[] {
    const manque: string[] = [];
    const piece = dm.piece;
    const r = interieur(res, piece);
    const centre = { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
    // portes et fenêtres de la pièce
    const portes = res.portes
      .map((o) => ({ o, mur: murs.get(o.murId)! }))
      .filter(({ mur }) => !!mur)
      .map(({ o, mur }) => pointSurMur(mur, o.position))
      .filter((pt) => pt.x >= r.x0 - 0.3 && pt.x <= r.x1 + 0.3 && pt.y >= r.y0 - 0.3 && pt.y <= r.y1 + 0.3);
    const fenetres = res.fenetres
      .map((o) => ({ o, mur: murs.get(o.murId)! }))
      .filter(({ mur }) => !!mur)
      .map(({ o, mur }) => pointSurMur(mur, o.position))
      .filter((pt) => pt.x >= r.x0 - 0.3 && pt.x <= r.x1 + 0.3 && pt.y >= r.y0 - 0.3 && pt.y <= r.y1 + 0.3);
    const distPorte = (pt: Point) => (portes.length ? Math.min(...portes.map((q) => dist(q, pt))) : 5);
    const distFenetre = (pt: Point) => (fenetres.length ? Math.min(...fenetres.map((q) => dist(q, pt))) : 5);
    const coins = [
      { x: r.x0, y: r.y0 },
      { x: r.x1, y: r.y0 },
      { x: r.x0, y: r.y1 },
      { x: r.x1, y: r.y1 },
    ];
    const distCoin = (pt: Point) => Math.min(...coins.map((c) => dist(c, pt)));
    const infos: InfoMeuble[] = [];
    const acces = accesDePiece(res, piece);

    /** Nombre d'avertissements si le meuble est valable, null s'il crée une erreur */
    const essayer = (m: Mobilier): number | null => {
      const info: InfoMeuble = { m, regle: regleMeuble(m), poly: empreinte(m), piece: pieceAuPoint(res, { x: m.x, y: m.y }, m.niveauId) };
      if (info.piece?.id !== piece.id) return null;
      const tous = [...infos, info];
      const pbs = problemesDuMeuble(res, info, tous, ctx);
      if (pbs.some((p) => p.gravite === "erreur")) return null;
      for (const a of infos) if (problemesDuMeuble(res, a, tous, ctx).some((p) => p.gravite === "erreur" && p.autres.some((x) => x.id === m.id))) return null;
      // garder 90 cm de passage entre les portes de la pièce
      if (info.regle.obstacle && acces.length >= 2 && !passageLibre(res, piece, acces, tous.filter((i) => i.regle.obstacle).map((i) => i.poly))) return null;
      return pbs.length;
    };
    const nouveau = (catalogueId: string, c: Candidat): Mobilier => ({ id: "meuble-essai", niveauId: piece.niveauId, catalogueId, x: c.x, y: c.y, rotation: c.rotation });
    const poser = (m: Mobilier) => {
      do m.id = `meuble-${++compteur}`;
      while (ids.has(m.id));
      ids.add(m.id);
      res.mobilier.push(m);
      infos.push({ m, regle: regleMeuble(m), poly: empreinte(m), piece });
    };
    /** Meilleur candidat valable (coût + 3 par avertissement) */
    const meilleur = (catalogueId: string, candidats: Candidat[], rang = 0): Mobilier | null => {
      candidats.sort((a, b) => a.cout - b.cout);
      if (rang > 0) {
        // le rang-ième emplacement valable, nettement différent des précédents
        const vus: Mobilier[] = [];
        for (const c of candidats) {
          const m = nouveau(catalogueId, c);
          if (essayer(m) === null) continue;
          if (vus.some((v) => v.rotation === m.rotation && dist(v, m) < 0.6)) continue;
          vus.push(m);
          if (vus.length > rang) break;
        }
        return vus[Math.min(rang, vus.length - 1)] ?? null;
      }
      let best: { m: Mobilier; cout: number } | null = null;
      for (const c of candidats) {
        if (best && c.cout >= best.cout) break;
        const m = nouveau(catalogueId, c);
        const av = essayer(m);
        if (av === null) continue;
        const cout = c.cout + av * 3;
        if (!best || cout < best.cout) best = { m, cout };
      }
      return best?.m ?? null;
    };

    const ordre = [...dm.meubles].sort((a, b) => priorite(a) - priorite(b));
    const poses: { id: string; m: Mobilier }[] = [];
    const lits: Mobilier[] = [];
    const chevetsPoses = new Map<string, number>();
    let tv: Mobilier | null = null;
    let canape: Mobilier | null = null;

    for (const id of ordre) {
      const o = objetCatalogue(id);
      if (!o) continue;
      const forme = formeDe(id);
      const l = o.largeur;
      const p = o.profondeur;
      const regle = regleMeuble({ id: "t", niveauId: piece.niveauId, catalogueId: id, x: 0, y: 0, rotation: 0 });
      let m: Mobilier | null = null;

      if (/^chevet/.test(forme) && lits.length) {
        // de part et d'autre de la tête du lit
        for (const lit of lits) {
          const dl = dimensionsMobilier(lit);
          const n = chevetsPoses.get(lit.id) ?? 0;
          for (const cote of n === 0 ? [-1, 1] : n === 1 ? [1, -1] : []) {
            const pt = localVersPlan(lit, cote * (dl.largeur / 2 + 0.03 + l / 2), dl.profondeur / 2 - p / 2);
            const essai = nouveau(id, { x: r2(pt.x), y: r2(pt.y), rotation: lit.rotation, cout: 0 });
            if (essayer(essai) !== null) {
              m = essai;
              chevetsPoses.set(lit.id, n + 1);
              break;
            }
                      }
          if (m) break;
        }
      } else if (/^table-basse/.test(forme) && canape) {
        const dc = dimensionsMobilier(canape);
        for (const ecart of [0.4, 0.45, 0.35, 0.55, 0.65]) {
          const pt = devant(canape, dc.profondeur, ecart + p / 2);
          const essai = nouveau(id, { x: r2(pt.x), y: r2(pt.y), rotation: canape.rotation, cout: 0 });
          if (essayer(essai) !== null) {
            m = essai;
            break;
          }
                  }
      } else if (/^chaise/.test(forme) && poses.some((x) => /^bureau/.test(formeDe(x.id)))) {
        const b = poses.find((x) => /^bureau/.test(formeDe(x.id)))!.m;
        const pt = devant(b, dimensionsMobilier(b).profondeur, -p / 2 + 0.15);
        const essai = nouveau(id, { x: r2(pt.x), y: r2(pt.y), rotation: b.rotation, cout: 0 });
        m = essayer(essai) !== null ? essai : null;
      } else if (/^canape/.test(forme) && tv) {
        // face au meuble TV : mur opposé si la distance est raisonnable, sinon à 2,8 m
        const dt = dimensionsMobilier(tv);
        const candidats: Candidat[] = [];
        for (const d of [2.6, 2.8, 3.0, 2.4, 3.3, 2.2, 3.6, 2.0, 1.8]) {
          const pt = devant(tv, dt.profondeur, d + p / 2);
          candidats.push({ x: r2(pt.x), y: r2(pt.y), rotation: (tv.rotation + 180) % 360, cout: Math.abs(d - 2.8) });
        }
        // contre le mur d'en face
        for (const c of contreLesMurs(r, l, p, 0.05)) {
          if ((c.rotation + 180) % 360 !== tv.rotation) continue;
          const decalage = tv.rotation % 180 === 0 ? Math.abs(c.x - tv.x) : Math.abs(c.y - tv.y);
          const d = dist(c, tv);
          if (d < 1.8 || d > 5) continue;
          candidats.push({ ...c, cout: decalage * 2 + Math.abs(d - 3) * 0.3 });
        }
        m = meilleur(id, candidats);
      } else if (/^table-/.test(forme) && regle.table) {
        // table à manger : près de la cuisine
        const cuisine = cuisineGlobale();
        const ancre = cuisine ?? centre;
        // jamais entre le canapé et la télévision
        const axe = tv && canape ? [tv as Mobilier, canape as Mobilier] : null;
        m = meilleur(
          id,
          surGrille(r).map((c) => ({ ...c, cout: dist(c, ancre) * (cuisine ? 1 : 0.3) + (axe && distancePointSegment(c, axe[0], axe[1]) < 1.1 ? 6 : 0) })),
        );
      } else if (regle.contreMur) {
        const candidats = contreLesMurs(r, l, p).map((c) => {
          const mid = c.cote === "bas" || c.cote === "haut" ? (r.x0 + r.x1) / 2 : (r.y0 + r.y1) / 2;
          const t = c.cote === "bas" || c.cote === "haut" ? c.x : c.y;
          let cout = Math.abs(t - mid) * 0.05;
          if (regle.lit) cout += 4 * Math.max(0, 3 - distPorte(dos(c, p))) + (distFenetre(dos(c, p)) < 1 ? 2 : 0);
          else if (CUISINE.test(forme)) {
            const deja = poses.filter((x) => CUISINE.test(formeDe(x.id)));
            cout = deja.length ? Math.min(...deja.map((x) => dist(x.m, c))) : distCoin(c) * 0.5;
          } else if (/^(douche|baignoire)/.test(forme)) cout = distCoin(c);
          else if (/^wc/.test(forme)) cout = -0.5 * distPorte(c);
          else if (/^bureau/.test(forme)) cout = distFenetre(c);
          else if (/^meuble-tv/.test(forme)) {
            // assez de recul en face pour le canapé
            const recul = c.cote === "bas" || c.cote === "haut" ? r.y1 - r.y0 : r.x1 - r.x0;
            const cuisineEnFace = poses.some((x) => CUISINE.test(formeDe(x.id)) && (x.m.rotation + 180) % 360 === c.rotation);
            cout = Math.abs(t - mid) * 0.2 + (distPorte(c) < 1.2 ? 2 : 0) + Math.max(0, 3.6 + (cuisineEnFace ? 1.6 : 0) - recul) * 2;
          }
          else if (/^armoire|^dressing|^penderie/.test(forme)) cout = 0.1 * distPorte(c) + (lits.some((b) => dist(dos(c, p), dos(b, dimensionsMobilier(b).profondeur)) < 1) ? 1 : 0);
          return { ...c, cout };
        });
        m = meilleur(id, candidats, regle.lit ? rangLit : 0);
      } else {
        m = meilleur(id, surGrille(r).map((c) => ({ ...c, cout: dist(c, centre) * 0.2 })));
      }

      if (m) {
        poser(m);
        poses.push({ id, m });
        if (regle.lit) lits.push(m);
        if (/^meuble-tv/.test(forme)) tv = m;
        if (/^canape/.test(forme)) canape = m;
      } else {
        manque.push(`${o.nom} (${piece.nom})`);
      }
    }
    return manque;
  }
}
