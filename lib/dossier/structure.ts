/**
 * structure.ts — STRUCTURE ET FONDATIONS INDICATIVES (prédimensionnement)
 * ======================================================================
 *
 * Règles simples, prudentes et clairement INDICATIVES (à faire valider par un ingénieur) :
 *   - poteaux (chaînages verticaux) aux extrémités et jonctions des murs porteurs,
 *     puis au moins tous les 4 m, en évitant les ouvertures ; section = épaisseur porteuse × 20 cm ;
 *   - chaînage haut sur les murs porteurs, longrine (chaînage bas) sous tous les murs ;
 *   - linteau au-dessus de chaque ouverture : largeur + 2 × 20 cm d'appui ;
 *   - dallage de 10 cm sur hérisson ; dalle de toiture de 16 cm pour un toit-terrasse ;
 *   - semelles filantes : largeur B = charge linéaire / contrainte admissible du sol,
 *     hauteur H = (B − e) / 4 + 5 cm (au moins 25 cm), ancrage 0,80 m par défaut ;
 *   - semelles isolées sous les poteaux : côté A = √(N / σ), au moins 0,60 m.
 *
 * La contrainte admissible vient de l'outil « Étude de sol » (bar), sinon du type de sol
 * (rocher 4 · latérite 2 · sable 1,5 · argile 1 · remblai 0,8 bar ; 1,5 bar si rien n'est saisi).
 */

import type { Mur, Point } from "../modele/schema";
import { directionMur, longueurMur, ouverturesDuMur, pointSurMur } from "../modele/geometrie";
import { epaisseurStructure, type Analyse } from "./analyse";
import type { GeoToiture } from "./toiture";

export type Poteau = { repere: string; p: Point; a: number; b: number; angle: number; semelle: number };
export type Poutre = { repere: string; murId: string; a: Point; b: Point; section: string; genre: "chainage" | "longrine" };
export type Linteau = { repere: string; ouvertureId: string; a: Point; b: Point; longueur: number; section: string; murId: string };
export type Semelle = { repere: string; murId: string; a: Point; b: Point; largeur: number; hauteur: number; porteur: boolean; charge: number };

export type Structure = {
  sigma: number; // contrainte admissible retenue (kPa)
  sourceSigma: string; // d'où vient la valeur
  profondeur: number; // fond de fouille sous le terrain naturel (m)
  poteaux: Poteau[];
  poutres: Poutre[];
  linteaux: Linteau[];
  semelles: Semelle[];
  dallage: number; // épaisseur (m)
  dalleToiture: number | null; // épaisseur (m) si toit-terrasse
  beton: string;
  armatures: { semelles: string; poteaux: string; chainages: string; linteaux: string; dallage: string };
  hypotheses: string[];
};

/** Contrainte admissible (kPa) d'après l'étude de sol */
export function contrainteSol(a: Analyse): { sigma: number; source: string } {
  const e = a.projet.etudeSol;
  if (e?.contrainteAdmissible && e.contrainteAdmissible > 0) return { sigma: e.contrainteAdmissible * 100, source: `étude de sol : ${String(e.contrainteAdmissible).replace(".", ",")} bar` };
  const t = (e?.typeSol ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const table: [RegExp, number, string][] = [
    [/roche|rocher|granite|gres/, 400, "rocher"],
    [/laterite|graveleu/, 200, "latérite"],
    [/sable|sableu/, 150, "sable"],
    [/argil|limon|vase|marne/, 100, "argile"],
    [/remblai|tourbe/, 80, "remblai"],
  ];
  for (const [r, s, nom] of table) if (r.test(t)) return { sigma: s, source: `type de sol « ${nom} » : ${String(s / 100).replace(".", ",")} bar (valeur courante, prudente)` };
  return { sigma: 150, source: "aucune étude de sol saisie : 1,5 bar par défaut (prudent)" };
}

const arrondiSup = (v: number, pas: number) => Math.ceil(v / pas - 1e-9) * pas;
const cle = (p: Point) => `${Math.round(p.x * 20)}|${Math.round(p.y * 20)}`;

export function calculerStructure(a: Analyse, toit: GeoToiture): Structure {
  const projet = a.projet;
  const murs0 = projet.murs.filter((m) => m.niveauId === a.niveau0.id);
  const porteurs = murs0.filter((m) => a.porteurs.has(m.id));
  const { sigma, source } = contrainteSol(a);
  const fond = projet.structure?.fondation;
  const profondeur = fond?.profondeur ?? 0.8;
  const hypotheses: string[] = [];

  // --- poteaux : extrémités et jonctions des murs porteurs
  const noeuds = new Map<string, { p: Point; murs: Mur[] }>();
  const ajouterNoeud = (p: Point, m: Mur) => {
    const k = cle(p);
    const n = noeuds.get(k) ?? { p, murs: [] };
    if (!n.murs.includes(m)) n.murs.push(m);
    noeuds.set(k, n);
  };
  for (const m of porteurs) {
    ajouterNoeud(m.debut, m);
    ajouterNoeud(m.fin, m);
  }
  // jonctions en T : extrémité d'un mur porteur posée sur l'axe d'un autre
  for (const m of porteurs) {
    for (const n of noeuds.values()) {
      if (n.murs.includes(m)) continue;
      const u = directionMur(m);
      const t = (n.p.x - m.debut.x) * u.x + (n.p.y - m.debut.y) * u.y;
      const ecart = Math.abs((n.p.x - m.debut.x) * -u.y + (n.p.y - m.debut.y) * u.x);
      if (t > 0.05 && t < longueurMur(m) - 0.05 && ecart < 0.05) n.murs.push(m);
    }
  }
  const pts: { p: Point; e: number; angle: number }[] = [];
  for (const n of noeuds.values()) {
    const e = Math.max(...n.murs.map(epaisseurStructure));
    const u = directionMur(n.murs[0]);
    pts.push({ p: n.p, e, angle: (Math.atan2(u.y, u.x) * 180) / Math.PI });
  }
  // poteaux intermédiaires : au plus 4 m entre deux poteaux, hors ouvertures
  for (const m of porteurs) {
    const L = longueurMur(m);
    const u = directionMur(m);
    const sur = pts
      .map((q) => (q.p.x - m.debut.x) * u.x + (q.p.y - m.debut.y) * u.y)
      .filter((t, i) => t >= -0.05 && t <= L + 0.05 && Math.abs((pts[i].p.x - m.debut.x) * -u.y + (pts[i].p.y - m.debut.y) * u.x) < 0.05)
      .sort((x, y) => x - y);
    const ouv = ouverturesDuMur(projet, m.id);
    const libre = (t: number) => !ouv.some((o) => t > o.position - o.largeur / 2 - 0.15 && t < o.position + o.largeur / 2 + 0.15);
    for (let i = 1; i < sur.length; i++) {
      const g = sur[i] - sur[i - 1];
      if (g <= 4.0) continue;
      const n = Math.ceil(g / 4.0) - 1;
      for (let k = 1; k <= n; k++) {
        let t = sur[i - 1] + (g * k) / (n + 1);
        // on décale le poteau hors d'une ouverture (au plus proche bord libre)
        if (!libre(t)) {
          const o = ouv.find((ov) => t > ov.position - ov.largeur / 2 - 0.15 && t < ov.position + ov.largeur / 2 + 0.15)!;
          const avant = o.position - o.largeur / 2 - 0.2, apres = o.position + o.largeur / 2 + 0.2;
          t = Math.abs(t - avant) < Math.abs(t - apres) && avant > sur[i - 1] + 0.5 ? avant : apres < sur[i] - 0.5 ? apres : avant;
          if (!libre(t)) continue;
        }
        pts.push({ p: pointSurMur(m, t), e: epaisseurStructure(m), angle: (Math.atan2(u.y, u.x) * 180) / Math.PI });
      }
    }
  }
  // tri : du sud-ouest vers le nord-est (repères lisibles sur le plan)
  pts.sort((p1, p2) => Math.round((p1.p.y - p2.p.y) * 10) || p1.p.x - p2.p.x);

  // --- charges (kN/m) et semelles filantes
  const chargeToit = toit.type === "terrasse" ? 0.16 * 25 + 1.5 + 1.5 : 0.6 + 1.0; // kN/m² (G + Q, état de service)
  const largeurReprise = (m: Mur) => {
    if (toit.type === "terrasse") return a.exterieurs.has(m.id) ? 2.0 : 3.0;
    // toit en pente : murs d'égout ≈ moitié de la portée du pan ; pignons et refends ≈ 1 m (pannes)
    const u = directionMur(m);
    const parallelX = Math.abs(u.x) > Math.abs(u.y);
    const egoutX = toit.egouts.some((e) => e === "sud" || e === "nord");
    const portee = egoutX ? toit.murs.y1 - toit.murs.y0 : toit.murs.x1 - toit.murs.x0;
    return parallelX === egoutX ? portee / (toit.type === "1-pan" ? 1 : 2) / (a.exterieurs.has(m.id) ? 2 : 1) + toit.debord : 1.0;
  };
  const semelles: Semelle[] = [];
  const classes = new Map<string, string>();
  let nsf = 0;
  for (const m of murs0) {
    const porteur = a.porteurs.has(m.id);
    const e = epaisseurStructure(m);
    const mur = 13 * e * m.hauteur; // maçonnerie de blocs creux ≈ 13 kN/m³
    const soubassement = 20 * e * (profondeur + 0.2); // blocs pleins sous le dallage
    const chainages = 25 * e * 0.2 * (porteur ? 2 : 1);
    const toitLin = porteur ? chargeToit * largeurReprise(m) : 0;
    const q = mur + soubassement + chainages + toitLin;
    let B: number, H: number;
    if (porteur) {
      B = Math.max(0.5, arrondiSup(q / sigma, 0.05), fond?.type === "semelle-filante" ? fond.largeur : 0);
      H = Math.max(0.25, arrondiSup((B - e) / 4 + 0.05, 0.05), fond?.type === "semelle-filante" ? fond.hauteur : 0);
    } else {
      B = Math.max(0.4, arrondiSup(q / sigma, 0.05));
      H = 0.2;
    }
    const k = `${B.toFixed(2)}|${H.toFixed(2)}`;
    let rep = classes.get(k);
    if (!rep) {
      rep = `SF${++nsf}`;
      classes.set(k, rep);
    }
    semelles.push({ repere: rep, murId: m.id, a: m.debut, b: m.fin, largeur: B, hauteur: H, porteur, charge: Math.round(q * 10) / 10 });
  }

  // --- poteaux et semelles isolées
  const poteaux: Poteau[] = pts.map((q, i) => {
    const s = Math.round(q.e * 100) / 100;
    // charge du poteau : environ 3 m de mur porteur de part et d'autre + toiture reprise
    const N = (13 * q.e * a.alti.hautMurs + chargeToit * 2) * 3 + 25 * s * 0.2 * a.alti.hautMurs;
    const A = Math.max(0.6, arrondiSup(Math.sqrt(N / sigma), 0.05));
    return { repere: `P${i + 1}`, p: q.p, a: s, b: 0.2, angle: q.angle, semelle: A };
  });

  // --- chaînages hauts (porteurs) et longrines (tous les murs)
  const poutres: Poutre[] = [];
  let npo = 0;
  for (const m of porteurs) poutres.push({ repere: `PO${++npo}`, murId: m.id, a: m.debut, b: m.fin, section: `${Math.round(epaisseurStructure(m) * 100)}×20`, genre: "chainage" });
  for (const m of murs0) poutres.push({ repere: "LG", murId: m.id, a: m.debut, b: m.fin, section: `${Math.round(epaisseurStructure(m) * 100)}×20`, genre: "longrine" });

  // --- linteaux (regroupés par longueur)
  const linteaux: Linteau[] = [];
  const parLongueur = new Map<string, string>();
  let nl = 0;
  for (const m of murs0) {
    for (const o of ouverturesDuMur(projet, m.id)) {
      const L = Math.round((o.largeur + 0.4) * 100) / 100;
      const sec = `${Math.round(epaisseurStructure(m) * 100)}×20`;
      const k = `${L}|${sec}`;
      let rep = parLongueur.get(k);
      if (!rep) {
        rep = `L${++nl}`;
        parLongueur.set(k, rep);
      }
      linteaux.push({ repere: rep, ouvertureId: o.id, a: pointSurMur(m, o.position - L / 2), b: pointSurMur(m, o.position + L / 2), longueur: L, section: sec, murId: m.id });
    }
  }

  hypotheses.push(`Contrainte admissible du sol : ${source}.`);
  hypotheses.push(`Charges de service : maçonnerie 13 kN/m³, béton armé 25 kN/m³, toiture ${String(chargeToit.toFixed(1)).replace(".", ",")} kN/m² (charges permanentes + exploitation).`);
  hypotheses.push(`Fond de fouille à ${String(profondeur.toFixed(2)).replace(".", ",")} m sous le terrain naturel, sur béton de propreté de 5 cm.`);
  if (a.projet.etudeSol?.nappe !== undefined && a.projet.etudeSol.nappe < profondeur + 0.5) hypotheses.push("Nappe proche du fond de fouille : drainage et étude spécifique nécessaires.");

  return {
    sigma,
    sourceSigma: source,
    profondeur,
    poteaux,
    poutres,
    linteaux,
    semelles,
    dallage: a.alti.dallage >= 0.08 ? a.alti.dallage : 0.1,
    dalleToiture: toit.type === "terrasse" ? 0.16 : null,
    beton: fond?.beton ?? "C25/30",
    armatures: {
      semelles: "HA10 filants + HA8 / 20 cm (transversal)",
      poteaux: projet.structure?.chainages?.armatures ?? "4 HA10, cadres HA6 / 15 cm",
      chainages: projet.structure?.chainages?.armatures ?? "4 HA10, cadres HA6 / 20 cm",
      linteaux: "4 HA10, cadres HA6 / 15 cm",
      dallage: "treillis soudé ST 25 C",
    },
    hypotheses,
  };
}
