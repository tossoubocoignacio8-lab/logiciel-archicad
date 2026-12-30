/**
 * plan.ts — DESSIN D'UN PLAN DE NIVEAU SUR UNE PLANCHE
 * ====================================================
 *
 * Plan coupé à 1 m du sol, dessiné avec les conventions des dessinateurs :
 *   - murs coupés en trait épais, pochés (1/100) ou hachurés (1/50) ;
 *   - portes avec leur battant et le sens d'ouverture, fenêtres avec vitrage et appui ;
 *   - noms et surfaces des pièces, hauteurs d'allège, cotes extérieures en chaînes (ouvertures, murs, ensemble),
 *     cotes intérieures des pièces (1/50) ;
 *   - mobilier en trait fin (version meublée).
 * Le mode « fond » dessine les murs en gris clair : c'est le fond des plans techniques et de finition.
 */

import { modificationsCourantes } from "../suivi";
import type { Mur, Point, Projet } from "../modele/schema";
import { centrePolygone, coteExterieur, directionMur, morceauxDeMur, ouverturesDuMur, pointSurMur } from "../modele/geometrie";
import { coterPlan, reglagesCotes, TOUTES_FAMILLES, AUCUNE_FAMILLE, type Familles } from "../cotation";
import { cotesSurFeuille } from "../cotation/rendu";
import { geoEscalier } from "../garde-corps";
import { couchesDuMur, dimensionsMobilier, empreinteMobilier, formeMobilier, localVersPlan, typeFenetre, typePorte } from "../catalogue";
import { EP, Feuille, fmt, largeurTexte } from "./dessin";
import type { Analyse } from "./analyse";

export type OptionsPlan = {
  meuble?: boolean;
  cotes?: "detail" | "ensemble" | "aucune";
  cotesInterieures?: boolean;
  pieces?: "complet" | "nom" | "surface" | "aucun";
  alleges?: boolean;
  fond?: boolean; // murs en gris clair (plans techniques)
  reperes?: boolean; // repères des menuiseries (PO1, FE1…)
  prefixe?: string; // préfixe des identifiants d'étiquettes déplaçables
  remplissages?: Map<string, string>; // couleur de fond par pièce (plan des revêtements)
};

/** Bande le long d'un mur : de d1 à d2, de o1 à o2 (décalage vers la gauche) */
export function bande(mur: Mur, d1: number, d2: number, o1: number, o2: number): Point[] {
  const u = directionMur(mur);
  const g = { x: -u.y, y: u.x };
  const a = pointSurMur(mur, d1), b = pointSurMur(mur, d2);
  return [
    { x: a.x + g.x * o1, y: a.y + g.y * o1 },
    { x: b.x + g.x * o1, y: b.y + g.y * o1 },
    { x: b.x + g.x * o2, y: b.y + g.y * o2 },
    { x: a.x + g.x * o2, y: a.y + g.y * o2 },
  ];
}

/** Point le long d'un mur, décalé de `o` vers la gauche */
export function pointDecale(mur: Mur, d: number, o: number): Point {
  const u = directionMur(mur);
  const p = pointSurMur(mur, d);
  return { x: p.x - u.y * o, y: p.y + u.x * o };
}

const GRIS_MUR = "#c9ccd1";
const TRAIT_FOND = "#8d949b";

/** Murs (coupés) : contours, puis poché ou hachures par-dessus les recouvrements des angles */
export function dessinerMurs(f: Feuille, projet: Projet, o: OptionsPlan = {}) {
  const hachure = f.vue.echelle <= 50;
  const bandes: { mur: Mur; pts: Point[]; couches: { pts: Point[]; fonction: string }[] }[] = [];
  for (const mur of projet.murs) {
    const e2 = mur.epaisseur / 2;
    const couches = couchesDuMur(mur);
    for (const m of morceauxDeMur(projet, mur)) {
      if (m.bas > 0.001 || m.haut < mur.hauteur - 0.001) continue; // allèges et retombées : vues, pas coupées
      let off = -e2;
      const cs = couches.map((c) => {
        const pts = bande(mur, m.debut, m.fin, off, off + c.epaisseur);
        off += c.epaisseur;
        return { pts, fonction: c.fonction };
      });
      bandes.push({ mur, pts: bande(mur, m.debut, m.fin, -e2, e2), couches: cs });
    }
  }
  if (o.fond) {
    for (const b of bandes) f.poly(b.pts, "murs", EP.tresFin, { col: TRAIT_FOND });
    for (const b of bandes) f.poly(b.pts, "murs", 0, { fond: GRIS_MUR });
    return;
  }
  // 1. contours épais (murs coupés)
  for (const b of bandes) f.poly(b.pts, "murs", EP.tresFort);
  // 2. fond blanc sans trait : efface les traits qui se croisent dans les angles
  for (const b of bandes) f.poly(b.pts, "murs", 0, { fond: "#ffffff" });
  // 3. poché (1/100 et moins) ou hachures (1/50 et plus)
  for (const b of bandes) {
    for (const c of b.couches) {
      if (c.fonction === "structure") {
        if (hachure) f.hachures(c.pts, "maconnerie");
        else f.poly(c.pts, "hachures", 0, { fond: "#4a4f55" });
      } else if (c.fonction === "isolant") f.hachures(c.pts, "isolant");
    }
  }
}

/** Portes et fenêtres (symboles normalisés) */
export function dessinerOuvertures(f: Feuille, projet: Projet, a: Analyse | null, o: OptionsPlan = {}) {
  const fond = Boolean(o.fond);
  const trait = fond ? TRAIT_FOND : undefined;
  for (const mur of projet.murs) {
    const e2 = mur.epaisseur / 2;
    const ext = coteExterieur(projet, mur);
    const s = ext === "droite" ? 1 : -1; // côté intérieur (+1 = gauche)
    for (const ov of ouverturesDuMur(projet, mur.id)) {
      const d1 = ov.position - ov.largeur / 2, d2 = ov.position + ov.largeur / 2, l = ov.largeur;
      // tableaux (jambages)
      f.ligne(pointDecale(mur, d1, -e2), pointDecale(mur, d1, e2), "ouvertures", EP.moyen, undefined, trait);
      f.ligne(pointDecale(mur, d2, -e2), pointDecale(mur, d2, e2), "ouvertures", EP.moyen, undefined, trait);
      if (ov.type === "fenetre") {
        const t = typeFenetre(ov.typeId);
        const fn = t?.fonctionnement ?? "battant";
        if (fn === "coulissant") {
          const n = t?.vantaux ?? 2, part = l / n;
          for (let k = 0; k < n; k++) {
            const off = (k % 2 ? -1 : 1) * e2 * 0.2;
            f.ligne(pointDecale(mur, d1 + k * part - (k ? 0.04 : 0), off), pointDecale(mur, d1 + (k + 1) * part + (k < n - 1 ? 0.04 : 0), off), "ouvertures", EP.moyen, undefined, trait);
          }
        } else {
          // vitrage : deux traits fins au milieu du mur
          f.ligne(pointDecale(mur, d1, 0.02), pointDecale(mur, d2, 0.02), "ouvertures", EP.fin, undefined, trait);
          f.ligne(pointDecale(mur, d1, -0.02), pointDecale(mur, d2, -0.02), "ouvertures", EP.fin, undefined, trait);
        }
        // appui (côté extérieur)
        f.ligne(pointDecale(mur, d1 - 0.03, -s * (e2 + 0.03)), pointDecale(mur, d2 + 0.03, -s * (e2 + 0.03)), "ouvertures", EP.tresFin, undefined, trait);
      } else {
        const t = typePorte(ov.typeId);
        const fn = t?.fonctionnement ?? "battant";
        if (fn === "battant" || fn === "double-battant") {
          const vantaux = fn === "battant" ? [{ pivot: d1, sens: 1, l }] : [{ pivot: d1, sens: 1, l: l / 2 }, { pivot: d2, sens: -1, l: l / 2 }];
          for (const v of vantaux) {
            const pivot = pointDecale(mur, v.pivot, s * e2);
            const bout = pointDecale(mur, v.pivot, s * (e2 + v.l));
            f.ligne(pivot, bout, "ouvertures", EP.moyen, undefined, trait);
            // arc de débattement (du vantail ouvert à 90° jusqu'au tableau opposé)
            const u = directionMur(mur);
            const angOuvert = (Math.atan2(u.x * s, -u.y * s) * 180) / Math.PI;
            const angFerme = (Math.atan2(u.y * v.sens, u.x * v.sens) * 180) / Math.PI;
            let da = angFerme - angOuvert;
            while (da > 180) da -= 360;
            while (da < -180) da += 360;
            f.arc(pivot, v.l, angOuvert, angOuvert + da, "ouvertures", EP.tresFin, "tirets");
          }
        } else if (fn === "coulissant" || fn === "galandage") {
          const pts = fn === "coulissant" ? bande(mur, d1 - l * 0.45, d2 - l * 0.45, s * (e2 + 0.02), s * (e2 + 0.06)) : bande(mur, d1 - l * 0.95, d1 + l * 0.05, -0.02, 0.02);
          f.poly(pts, "ouvertures", EP.fin, { st: fn === "galandage" ? "tirets" : undefined, col: trait });
        } else if (fn === "pliant") {
          const pts: Point[] = [];
          for (let k = 0; k <= 4; k++) pts.push(pointDecale(mur, d1 + (k * l) / 4, s * (e2 + (k % 2 ? Math.min(0.15, l / 5) : 0.02))));
          f.poly(pts, "ouvertures", EP.moyen, { ferme: false, col: trait });
        } else {
          const prof = fn === "sectionnelle" ? Math.min(ov.hauteur, 2.5) : ov.hauteur * 0.6;
          f.poly(bande(mur, d1, d2, s * e2, s * (e2 + prof)), "ouvertures", EP.tresFin, { st: "tirets", col: trait });
          f.ligne(pointDecale(mur, d1, 0), pointDecale(mur, d2, 0), "ouvertures", EP.moyen, undefined, trait);
        }
        // seuil
        f.ligne(pointDecale(mur, d1, -s * e2), pointDecale(mur, d2, -s * e2), "ouvertures", EP.tresFin, undefined, trait);
      }

      // allège (fenêtres) et repère de menuiserie
      const u = directionMur(mur);
      const angle = ((Math.atan2(u.y, u.x) * 180) / Math.PI + 360) % 180;
      const rot = angle > 90.5 ? angle - 180 : angle;
      const kmm = f.k;
      if (o.alleges && ov.type === "fenetre" && ov.allege > 0.01 && !fond) {
        const p = pointDecale(mur, ov.position, s * (e2 + 2.6 / kmm)); // côté intérieur, loin des chaînes de cotes
        f.texte(p, `All. ${fmt(ov.allege)}`, f.vue.echelle <= 50 ? 2.0 : 1.7, { ali: "c", rot: Math.round(rot), id: `${o.prefixe ?? ""}all-${ov.id}`, halo: true, c: "cotes" });
      }
      if (o.reperes && a) {
        const rep = a.menuiseries.find((m) => m.id === ov.id)?.repere;
        if (rep) {
          const p = f.P(pointDecale(mur, ov.position, s * (e2 + (o.alleges && ov.type === "fenetre" ? 7 : 5) / kmm)));
          const w = rep.length * 1.55 + 2.2;
          f.rectP(p.x - w / 2, p.y - 2.1, w, 3.6, "textes", EP.tresFin, { fond: "#ffffff" });
          f.texteP(p.x, p.y + 0.9, rep, 2.0, { ali: "c", gras: true, id: `${o.prefixe ?? ""}rep-${ov.id}` });
        }
      }
    }
  }
}

/** Mobilier vu de dessus (trait fin) */
export function dessinerMobilier(f: Feuille, projet: Projet) {
  for (const m of projet.mobilier) {
    const haut = dimensionsMobilier(m).altitude >= 1.6;
    const st = haut ? ("tirets" as const) : undefined;
    const { traits } = formeMobilier(m);
    f.poly(empreinteMobilier(m), "mobilier", EP.tresFin, { st, col: "#555b61" });
    for (const t of traits) {
      if (t.t === "l") f.ligne(localVersPlan(m, t.p[0], t.p[1]), localVersPlan(m, t.p[2], t.p[3]), "mobilier", EP.tresFin, st, "#555b61");
      else if (t.t === "o") f.cercle(localVersPlan(m, t.c[0], t.c[1]), t.r, "mobilier", EP.tresFin, { st, col: "#555b61" });
      else if (t.t === "r") {
        const [cx, cy] = t.c, [dx, dy] = t.d;
        f.poly([localVersPlan(m, cx - dx / 2, cy - dy / 2), localVersPlan(m, cx + dx / 2, cy - dy / 2), localVersPlan(m, cx + dx / 2, cy + dy / 2), localVersPlan(m, cx - dx / 2, cy + dy / 2)], "mobilier", EP.tresFin, { st, col: "#555b61" });
      } else {
        const pts: Point[] = [];
        for (let i = 0; i + 1 < t.p.length; i += 2) pts.push(localVersPlan(m, t.p[i], t.p[i + 1]));
        f.poly(pts, "mobilier", EP.tresFin, { ferme: false, st, col: "#555b61" });
      }
    }
  }
}

/** Noms et surfaces des pièces */
export function dessinerEtiquettesPieces(f: Feuille, projet: Projet, a: Analyse, o: OptionsPlan = {}) {
  if (o.pieces === "aucun") return;
  const grand = f.vue.echelle <= 50;
  for (const piece of projet.pieces) {
    const info = a.pieces.find((p) => p.piece.id === piece.id);
    const c = f.P(centrePolygone(piece.contour));
    const id = `${o.prefixe ?? ""}piece-${piece.id}`;
    const h = grand ? 2.8 : 2.2;
    if (o.pieces !== "surface") f.texteP(c.x, c.y, piece.nom, h, { ali: "c", gras: true, id, halo: true });
    if (o.pieces === "complet" || o.pieces === "surface" || o.pieces === undefined) {
      const s = info?.surfaceUtile ?? 0;
      f.texteP(c.x, c.y + h * 1.25, `${fmt(s)} m²`, h * 0.82, { ali: "c", id, halo: true, col: "#2f3a45" });
      if (grand && o.pieces !== "surface") f.texteP(c.x, c.y + h * 2.3, `HSP ${fmt(info?.hauteur ?? a.alti.hsp)}`, h * 0.66, { ali: "c", id, halo: true, col: "#5f6b76" });
    }
  }
}

/**
 * Cotes du plan (moteur commun avec l'écran, lib/cotation) :
 *   "detail"   toutes les familles (3 chaînes extérieures, intérieures, ouvertures, niveaux, HSP, axes, escaliers, pentes, surfaces) ;
 *   "ensemble" plans techniques : décrochements et cote totale seulement (+ axes si demandé).
 */
export function dessinerCotes(f: Feuille, projet: Projet, o: OptionsPlan & { complet?: Projet; axes?: boolean } = {}) {
  if (o.cotes === "aucune") return null;
  const complet = o.complet ?? projet;
  const detail = o.cotes !== "ensemble";
  const familles: Partial<Familles> = detail
    ? { ...TOUTES_FAMILLES, interieures: o.cotesInterieures !== false }
    : { ...AUCUNE_FAMILLE, exterieures: true, axes: !!o.axes, manuelles: true };
  const r = coterPlan(projet, {
    mmEnM: 1 / f.k,
    echelle: f.vue.echelle,
    reglages: reglagesCotes(complet),
    familles,
    complet,
    chaines: detail ? undefined : ["decrochements", "total"],
    nomsPieces: o.pieces === "aucun" ? false : { h: f.vue.echelle <= 50 ? 2.8 : 2.2 },
    prefixe: o.prefixe,
  });
  cotesSurFeuille(f, r);
  return r;
}

/** Escaliers du niveau : marches (en tirets au-dessus du plan de coupe à 1,10 m) et noyau ; la ligne de foulée est une cote */
export function dessinerEscaliers(f: Feuille, projet: Projet, complet: Projet) {
  const niveauId = projet.niveauActif ?? projet.murs[0]?.niveauId;
  for (const e of (complet.escaliers ?? []).filter((x) => x.niveauId === niveauId)) {
    const g = geoEscalier(complet, e);
    for (const m of g.marches) f.poly(m.pts, "murs", EP.tresFin, m.z > 1.11 ? { st: "tirets", col: "#6b737b" } : {});
    if (g.noyau) f.cercle(g.noyau.c, g.noyau.r, "murs", EP.fin, { fond: "#1f2328" });
  }
}

/** Plan de niveau complet */
export function dessinerPlanNiveau(f: Feuille, projet: Projet, a: Analyse, o: OptionsPlan = {}) {
  if (o.remplissages) {
    for (const p of projet.pieces) {
      const col = o.remplissages.get(p.id);
      if (col) f.poly(p.contour, "hachures", 0, { fond: col });
    }
  }
  if (o.meuble) dessinerMobilier(f, projet);
  dessinerMurs(f, projet, o);
  dessinerOuvertures(f, projet, a, o);
  dessinerEscaliers(f, projet, a.projet);
  // avec les cotes détaillées, surfaces et HSP sont posées par le moteur de cotation (sans chevauchement)
  dessinerEtiquettesPieces(f, projet, a, o.cotes === "detail" && o.pieces === "complet" ? { ...o, pieces: "nom" } : o);
  dessinerCotes(f, projet, { ...o, complet: a.projet });
  for (const t of projet.textes) f.texte(t.position, t.texte, Math.max(1.6, t.taille * f.k), { id: `${o.prefixe ?? ""}txt-${t.id}` });
  dessinerRevisions(f, projet, a.projet);
}

/**
 * Repères de révision (V1.7) : chaque mur, porte, fenêtre ou pièce ajouté ou modifié depuis la dernière version
 * figée porte un triangle (ou un nuage) avec l'indice en cours, au choix dans l'onglet Dossier → Suivi.
 */
export function dessinerRevisions(f: Feuille, vue: Projet, complet: Projet) {
  const d = complet.dossier;
  if (!d?.versions?.length) return;
  const ids = new Set([...vue.murs, ...vue.portes, ...vue.fenetres, ...vue.pieces].map((e) => e.id));
  const mods = modificationsCourantes(complet).filter((m) => ids.has(m.id));
  const indice = d.indice || "B";
  const rouge = "#b3261e";
  // un repère par zone de 1 m (plusieurs modifications voisines partagent le même repère)
  const poses: Point[] = [];
  for (const m of mods) {
    if (poses.some((q) => Math.hypot(q.x - m.p.x, q.y - m.p.y) < 1)) continue;
    poses.push(m.p);
    const c = f.P(m.p);
    if (d.marqueRevision === "nuage") {
      // nuage : festons autour de l'élément (rayon 6 mm sur le papier)
      const R = 6, n = 10, pts: Point[] = [];
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * 2 * Math.PI, a1 = ((i + 1) / n) * 2 * Math.PI;
        for (let k = 0; k <= 4; k++) {
          const t = a0 + ((a1 - a0) * k) / 4;
          const bosse = Math.sin((Math.PI * k) / 4) * 1.4;
          pts.push({ x: c.x + (R + bosse) * Math.cos(t), y: c.y + (R + bosse) * Math.sin(t) });
        }
      }
      f.polyP(pts, "textes", EP.fin, { col: rouge });
      f.texteP(c.x + R + 1.5, c.y - R, indice, 2.2, { gras: true, col: rouge, ali: "g" });
    } else {
      // triangle de révision (5 mm) posé au-dessus de l'élément, indice au centre
      const x = c.x + 3, y = c.y - 4, s = 5;
      f.polyP([{ x, y: y - s * 0.87 }, { x: x + s / 2, y }, { x: x - s / 2, y }], "textes", EP.fin, { col: rouge, fond: "#ffffff" });
      f.texteP(x, y - 0.9, indice, 2.0, { gras: true, col: rouge, ali: "c" });
    }
  }
}
