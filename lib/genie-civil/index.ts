/**
 * genie-civil/index.ts — L'ASSISTANT GÉNIE CIVIL : CE QUI NE DÉPEND PAS DE L'IA
 * =============================================================================
 *   - resumeProjet() : le projet résumé en texte (surfaces, murs, matériaux,
 *     niveaux, structure, étude de sol) pour que l'assistant le « connaisse » ;
 *   - appliquerProposition() : les SEULES modifications que l'assistant peut
 *     proposer, codées ici à l'avance. Elles ne sont appliquées qu'après
 *     confirmation de l'utilisateur (bouton « Appliquer au plan »).
 */

import type { Projet, Proposition } from "../modele/schema";
import { ACTIONS_PROPOSEES, TYPES_FONDATION } from "../modele/schema";
import { longueurMur, pieceDuCote, surfacePolygone } from "../modele/geometrie";
import { appliquerTypeMur } from "../modele/operations";
import { epaisseurType, trouverMateriau, trouverSol, typeMur, TYPES_MURS } from "../catalogue";

export const AVERTISSEMENT_GC =
  "Les réponses de l'assistant sont des estimations indicatives. Elles ne remplacent ni une étude géotechnique réalisée par un laboratoire agréé, ni la validation des calculs par un ingénieur structure qualifié.";

const f = (v: number, d = 2) => v.toFixed(d).replace(".", ",");

/** Un mur est extérieur si l'une de ses faces ne touche aucune pièce */
export function estExterieur(projet: Projet, murId: string): boolean {
  const m = projet.murs.find((x) => x.id === murId);
  if (!m) return false;
  return !pieceDuCote(projet, m, "gauche") || !pieceDuCote(projet, m, "droite");
}

/** Résumé texte du projet, envoyé à l'assistant avec chaque question */
export function resumeProjet(projet: Projet): string {
  const l: string[] = [];
  const niv = projet.niveaux.map((n) => `${n.nom} (altitude ${f(n.altitude)} m, hauteur ${f(n.hauteur)} m)`).join(" ; ");
  l.push(`Projet « ${projet.nom} » — niveaux : ${niv}.`);
  const surf = projet.pieces.reduce((s, p) => s + surfacePolygone(p.contour), 0);
  l.push(`Pièces (${projet.pieces.length}, total ${f(surf, 1)} m²) : ${projet.pieces.map((p) => `${p.nom} ${f(surfacePolygone(p.contour), 1)} m² (sol : ${trouverSol(p.materiauSol)?.nom ?? p.materiauSol})`).join(" ; ") || "aucune"}.`);
  // murs regroupés par type
  const groupes = new Map<string, { n: number; L: number; ext: number; e: number; h: number }>();
  for (const m of projet.murs) {
    const nom = typeMur(m.typeId)?.nom ?? `mur ${trouverMateriau(m.materiau)?.nom ?? m.materiau} ${f(m.epaisseur * 100, 0)} cm`;
    const g = groupes.get(nom) ?? { n: 0, L: 0, ext: 0, e: m.epaisseur, h: m.hauteur };
    g.n++;
    g.L += longueurMur(m);
    if (estExterieur(projet, m.id)) g.ext += longueurMur(m);
    groupes.set(nom, g);
  }
  l.push(
    `Murs (${projet.murs.length}) : ` +
      ([...groupes].map(([nom, g]) => `${nom} — ${g.n} mur(s), ${f(g.L, 1)} m linéaires dont ${f(g.ext, 1)} m extérieurs, épaisseur ${f(g.e * 100, 0)} cm, hauteur ${f(g.h)} m`).join(" ; ") || "aucun") +
      ".",
  );
  l.push(`Ouvertures : ${projet.portes.length} porte(s), ${projet.fenetres.length} fenêtre(s).`);
  if (projet.dalles.length) l.push(`Dalles : ${projet.dalles.map((d) => `${f(surfacePolygone(d.contour), 1)} m², épaisseur ${f(d.epaisseur * 100, 0)} cm, ${trouverMateriau(d.materiau)?.nom ?? d.materiau}`).join(" ; ")}.`);
  const s = projet.structure ?? {};
  if (s.fondation) l.push(`Fondation déjà prévue : ${s.fondation.type}, largeur ${f(s.fondation.largeur)} m, hauteur ${f(s.fondation.hauteur)} m, profondeur ${f(s.fondation.profondeur)} m, béton ${s.fondation.beton}.`);
  if (s.chainages) l.push(`Chaînages prévus : ${s.chainages.horizontaux ? "horizontaux" : ""} ${s.chainages.verticaux ? "verticaux" : ""}, section ${s.chainages.section} cm, ${s.chainages.armatures}.`);
  const e = projet.etudeSol;
  if (e && Object.values(e).some((v) => v !== undefined && v !== "")) {
    const morceaux = [
      e.typeSol && `type de sol : ${e.typeSol}`,
      e.contrainteAdmissible !== undefined && `contrainte admissible : ${f(e.contrainteAdmissible)} bar`,
      e.nappe !== undefined && `nappe à ${f(e.nappe)} m`,
      e.spt && `SPT : ${e.spt}`,
      e.penetrometre && `pénétromètre : ${e.penetrometre}`,
      e.pressiometre && `pressiomètre : ${e.pressiometre}`,
      e.granulometrie && `granulométrie : ${e.granulometrie}`,
      e.atterberg && `limites d'Atterberg : ${e.atterberg}`,
      e.remarques && `remarques : ${e.remarques}`,
    ].filter(Boolean);
    l.push(`ÉTUDE DE SOL fournie par l'utilisateur : ${morceaux.join(" ; ")}.`);
  } else l.push("Aucune étude de sol n'a été saisie.");
  return l.join("\n");
}

// ---------------------------------------------------------------------------
// Actions proposées (appliquées après confirmation)
// ---------------------------------------------------------------------------

const nombre = (v: unknown, defaut: number, min: number, max: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : defaut;
};

/** Description en français de ce que l'action va changer (affichée avant confirmation) */
export function decrireProposition(projet: Projet, p: Proposition): string {
  const q = p.params ?? {};
  switch (p.action) {
    case "fondation":
      return `Enregistrer une fondation « ${TYPES_FONDATION.includes(q.type as never) ? q.type : "semelle-filante"} » (largeur ${f(nombre(q.largeur, 0.6, 0.2, 5))} m, hauteur ${f(nombre(q.hauteur, 0.3, 0.1, 3))} m, profondeur ${f(nombre(q.profondeur, 0.8, 0.2, 30))} m) dans la structure du projet.`;
    case "chainages":
      return `Ajouter des chaînages horizontaux (tête de murs) et verticaux (angles), section ${q.section ?? "20×20"} cm.`;
    case "type-murs-exterieurs": {
      const t = typeMur(String(q.typeId ?? ""));
      const n = projet.murs.filter((m) => estExterieur(projet, m.id)).length;
      return t ? `Passer les ${n} murs extérieurs en « ${t.nom} » (${f(epaisseurType(t) * 100, 0)} cm).` : "Type de mur inconnu : rien ne sera changé.";
    }
    case "type-cloisons": {
      const t = typeMur(String(q.typeId ?? ""));
      const n = projet.murs.filter((m) => !estExterieur(projet, m.id)).length;
      return t ? `Passer les ${n} murs intérieurs en « ${t.nom} ».` : "Type de mur inconnu : rien ne sera changé.";
    }
    case "epaisseur-dalle":
      return `Mettre les dalles à ${f(nombre(q.epaisseur, 0.15, 0.08, 0.6) * 100, 0)} cm d'épaisseur.`;
    case "hauteur-murs":
      return `Mettre tous les murs à ${f(nombre(q.hauteur, 2.7, 2.2, 6))} m de hauteur.`;
  }
}

/** Applique une action proposée. Renvoie le projet modifié (ou le même si l'action est impossible). */
export function appliquerProposition(projet: Projet, p: Proposition): Projet {
  const q = p.params ?? {};
  switch (p.action) {
    case "fondation":
      return {
        ...projet,
        structure: {
          ...projet.structure,
          fondation: {
            type: TYPES_FONDATION.includes(q.type as never) ? (q.type as (typeof TYPES_FONDATION)[number]) : "semelle-filante",
            largeur: nombre(q.largeur, 0.6, 0.2, 5),
            hauteur: nombre(q.hauteur, 0.3, 0.1, 3),
            profondeur: nombre(q.profondeur, 0.8, 0.2, 30),
            beton: typeof q.beton === "string" ? q.beton.slice(0, 20) : "C25/30",
          },
        },
      };
    case "chainages":
      return {
        ...projet,
        structure: {
          ...projet.structure,
          chainages: {
            horizontaux: q.horizontaux !== false,
            verticaux: q.verticaux !== false,
            section: typeof q.section === "string" ? q.section.slice(0, 20) : "20×20",
            armatures: typeof q.armatures === "string" ? q.armatures.slice(0, 60) : "4 HA10, cadres HA6 / 20 cm",
          },
        },
      };
    case "type-murs-exterieurs":
    case "type-cloisons": {
      const t = typeMur(String(q.typeId ?? ""));
      if (!t) return projet;
      const ext = p.action === "type-murs-exterieurs";
      return projet.murs.filter((m) => estExterieur(projet, m.id) === ext).reduce((acc, m) => appliquerTypeMur(acc, m.id, t.id), projet);
    }
    case "epaisseur-dalle": {
      const e = nombre(q.epaisseur, 0.15, 0.08, 0.6);
      return { ...projet, dalles: projet.dalles.map((d) => ({ ...d, epaisseur: e })) };
    }
    case "hauteur-murs": {
      const h = nombre(q.hauteur, 2.7, 2.2, 6);
      return { ...projet, murs: projet.murs.map((m) => ({ ...m, hauteur: h })), niveaux: projet.niveaux.map((n) => ({ ...n, hauteur: h })) };
    }
  }
}

/** Liste des actions pour la consigne de l'IA */
export function actionsPourIA(): string {
  const types = TYPES_MURS.map((t) => `${t.id} (${t.nom})`).join(", ");
  return [
    `Actions possibles (champ "action") : ${ACTIONS_PROPOSEES.join(", ")}.`,
    `- "fondation" : params { "type": ${TYPES_FONDATION.map((t) => `"${t}"`).join(" | ")}, "largeur": m, "hauteur": m, "profondeur": m, "beton": "C25/30" }`,
    `- "chainages" : params { "section": "20×20", "armatures": "4 HA10, cadres HA6 / 20 cm" }`,
    `- "type-murs-exterieurs" / "type-cloisons" : params { "typeId": un de : ${types} }`,
    `- "epaisseur-dalle" : params { "epaisseur": m }    - "hauteur-murs" : params { "hauteur": m }`,
  ].join("\n");
}
