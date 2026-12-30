/**
 * suivi.ts — SUIVI DU PROJET : versions (indices A, B, C…), journal, repères de révision
 * ======================================================================================
 *
 *   - « Créer une nouvelle version » fige la version courante (indice, date, description, auteur, résultat
 *     résumé de la vérification, dates des prix, instantané du modèle) et passe à l'indice suivant ;
 *   - le journal garde les actions importantes, datées à la minute, avec le projet ;
 *   - à l'indice suivant, les murs, portes, fenêtres et pièces modifiés depuis la version figée sont repérés
 *     sur les plans du dossier (nuage ou triangle de révision portant l'indice, au choix).
 */

import type { Projet, Point } from "./modele/schema";
import { DossierSchema } from "./modele/schema";
import { surfacePolygone } from "./modele/geometrie";
import { verifierPlan } from "./verification/verifier";
import { bordereau, etatPrix } from "./prix";

export type Version = NonNullable<ReturnType<typeof DossierSchema.parse>["versions"]>[number];
export type Instantane = NonNullable<Version["instantane"]>;

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Indice suivant : A → B … Z → AA */
export function indiceSuivant(i: string): string {
  const t = (i || "A").toUpperCase().replace(/[^A-Z]/g, "") || "A";
  const lettres = t.split("");
  let k = lettres.length - 1;
  while (k >= 0) {
    if (lettres[k] !== "Z") {
      lettres[k] = String.fromCharCode(lettres[k].charCodeAt(0) + 1);
      return lettres.join("");
    }
    lettres[k] = "A";
    k--;
  }
  return "A" + lettres.join("");
}

/** Instantané compact du modèle (pour repérer les modifications à l'indice suivant) */
export function instantane(p: Projet): Instantane {
  return {
    murs: p.murs.map((m) => [m.id, r3(m.debut.x), r3(m.debut.y), r3(m.fin.x), r3(m.fin.y), r3(m.epaisseur), m.niveauId]),
    ouvertures: [...p.portes, ...p.fenetres].map((o) => [o.id, o.murId, r3(o.position), r3(o.largeur), r3(o.hauteur), r3(o.allege)]),
    pieces: p.pieces.map((pc) => [pc.id, pc.nom, r3(surfacePolygone(pc.contour))]),
  };
}

/** Ajoute une action au journal (date et heure ISO), 500 entrées au plus */
export function journaliser(p: Projet, action: string, date = new Date()): Projet {
  const j = [...(p.journal ?? []), { date: date.toISOString().slice(0, 16), action: action.slice(0, 300) }];
  return { ...p, journal: j.slice(-500) };
}

/** Résumé de la vérification (pour la fiche de suivi) */
export function resumeVerification(p: Projet): { erreurs: number; avertissements: number; resume: string } {
  const r = verifierPlan(p, { surfaces: "avertissement" });
  const resume = r.nbErreurs === 0 && r.nbAvertissements === 0 ? "Aucun problème détecté" : `${r.nbErreurs} erreur(s), ${r.nbAvertissements} avertissement(s)`;
  return { erreurs: r.nbErreurs, avertissements: r.nbAvertissements, resume };
}

/**
 * Fige la version courante et passe à l'indice suivant.
 * La version figée garde : indice, date, description, auteur, vérification, dates des prix, instantané.
 */
export function creerVersion(p: Projet, o: { description: string; auteur?: string; date?: Date }): Projet {
  const d = DossierSchema.parse(p.dossier ?? {});
  const date = o.date ?? new Date();
  const prix = etatPrix(bordereau(d), date.toISOString().slice(0, 10), d.alertePrixMois);
  const v: Version = {
    indice: d.indice || "A",
    date: date.toISOString().slice(0, 16),
    description: o.description.trim().slice(0, 400) || `Version ${d.indice || "A"}`,
    auteur: (o.auteur ?? d.auteur).slice(0, 120),
    verification: resumeVerification(p),
    prix: { debut: prix.debut, fin: prix.fin, exemples: prix.exemples.length },
    instantane: instantane(p),
  };
  const suivant = indiceSuivant(v.indice);
  const avec = { ...p, dossier: { ...d, versions: [...d.versions, v].slice(-40), indice: suivant } };
  return journaliser(avec, `Version ${v.indice} figée (« ${v.description} ») ; passage à l'indice ${suivant}`, date);
}

export type Modification = { genre: "mur" | "ouverture" | "piece"; id: string; quoi: "ajout" | "modification"; p: Point; niveauId?: string };

/** Éléments ajoutés ou modifiés depuis l'instantané (les suppressions ne sont pas repérées sur le plan) */
export function modificationsDepuis(p: Projet, avant: Instantane | undefined): Modification[] {
  if (!avant) return [];
  const res: Modification[] = [];
  const murs = new Map(avant.murs.map((m) => [m[0], m]));
  for (const m of p.murs) {
    const a = murs.get(m.id);
    const c = { x: (m.debut.x + m.fin.x) / 2, y: (m.debut.y + m.fin.y) / 2 };
    if (!a) res.push({ genre: "mur", id: m.id, quoi: "ajout", p: c, niveauId: m.niveauId });
    else if ([m.debut.x, m.debut.y, m.fin.x, m.fin.y, m.epaisseur].some((v, i) => Math.abs(r3(v) - (a[i + 1] as number)) > 0.004)) res.push({ genre: "mur", id: m.id, quoi: "modification", p: c, niveauId: m.niveauId });
  }
  const ouv = new Map(avant.ouvertures.map((o) => [o[0], o]));
  for (const o of [...p.portes, ...p.fenetres]) {
    const a = ouv.get(o.id);
    const m = p.murs.find((x) => x.id === o.murId);
    if (!m) continue;
    const L = Math.hypot(m.fin.x - m.debut.x, m.fin.y - m.debut.y) || 1;
    const c = { x: m.debut.x + ((m.fin.x - m.debut.x) * o.position) / L, y: m.debut.y + ((m.fin.y - m.debut.y) * o.position) / L };
    if (!a) res.push({ genre: "ouverture", id: o.id, quoi: "ajout", p: c, niveauId: m.niveauId });
    else if (a[1] !== o.murId || [o.position, o.largeur, o.hauteur, o.allege].some((v, i) => Math.abs(r3(v) - (a[i + 2] as number)) > 0.004)) res.push({ genre: "ouverture", id: o.id, quoi: "modification", p: c, niveauId: m.niveauId });
  }
  const pcs = new Map(avant.pieces.map((x) => [x[0], x]));
  for (const pc of p.pieces) {
    const a = pcs.get(pc.id);
    const s = r3(surfacePolygone(pc.contour));
    if (!a || a[1] !== pc.nom || Math.abs(a[2] - s) > 0.01) {
      const c = pc.contour.reduce((acc, q) => ({ x: acc.x + q.x / pc.contour.length, y: acc.y + q.y / pc.contour.length }), { x: 0, y: 0 });
      res.push({ genre: "piece", id: pc.id, quoi: a ? "modification" : "ajout", p: c, niveauId: pc.niveauId });
    }
  }
  return res;
}

/** Modifications depuis la dernière version figée (vide si aucune version) */
export function modificationsCourantes(p: Projet): Modification[] {
  const d = DossierSchema.parse(p.dossier ?? {});
  return modificationsDepuis(p, d.versions.at(-1)?.instantane);
}
