/**
 * historique.ts — ANNULER, RÉTABLIR ET PANNEAU « HISTORIQUE »
 * ===========================================================
 *
 * L'historique est une liste d'états du projet (150 au plus) et un index :
 *   - annuler = reculer d'une étape, rétablir = avancer ;
 *   - cliquer une ligne du panneau = aller directement à cet état ;
 *   - une nouvelle modification efface les étapes « en avant ».
 * Chaque étape a un nom (« Mur ajouté », « Porte déplacée »...). S'il n'est pas
 * donné, il est déduit en comparant l'état avec le précédent (decrireChangement).
 */

import type { Famille, Projet } from "./modele/schema";
import { objetCatalogue } from "./catalogue";

export const LIMITE_HISTORIQUE = 150;

export type Etape = { projet: Projet; libelle?: string };
export type Historique = { etapes: Etape[]; index: number };

export type ActionHistorique =
  | { type: "appliquer"; projet: Projet; historique: boolean; libelle?: string }
  // modification calculée sur l'état COURANT (et non sur une copie affichée plus tôt) : deux saisies
  // rapprochées, ou une saisie pendant un calcul en arrière-plan, ne s'écrasent jamais
  | { type: "modifier"; f: (p: Projet) => Projet; libelle?: string }
  | { type: "geste"; libelle?: string } // début d'un glisser : nouvelle étape, mise à jour en continu
  | { type: "annuler" }
  | { type: "retablir" }
  | { type: "aller"; index: number }
  | { type: "remplacer"; projet: Projet; libelle?: string }; // chargement : l'historique repart de zéro

export function historiqueInitial(projet: Projet, libelle = "Ouverture du projet"): Historique {
  return { etapes: [{ projet, libelle }], index: 0 };
}

export function reducteurHistorique(h: Historique, a: ActionHistorique): Historique {
  const present = h.etapes[h.index].projet;
  switch (a.type) {
    case "appliquer": {
      if (a.projet === present) return h;
      if (!a.historique) {
        // changement « en continu » : on remplace l'état courant (pendant un glisser)
        const etapes = h.etapes.slice();
        etapes[h.index] = { ...etapes[h.index], projet: a.projet };
        return { etapes, index: h.index };
      }
      const etapes = [...h.etapes.slice(0, h.index + 1), { projet: a.projet, libelle: a.libelle }].slice(-LIMITE_HISTORIQUE);
      return { etapes, index: etapes.length - 1 };
    }
    case "modifier": {
      const suivant = a.f(present);
      if (suivant === present) return h;
      const etapes = [...h.etapes.slice(0, h.index + 1), { projet: suivant, libelle: a.libelle }].slice(-LIMITE_HISTORIQUE);
      return { etapes, index: etapes.length - 1 };
    }
    case "geste": {
      const etapes = [...h.etapes.slice(0, h.index + 1), { projet: present, libelle: a.libelle }].slice(-LIMITE_HISTORIQUE);
      return { etapes, index: etapes.length - 1 };
    }
    case "annuler":
      return h.index > 0 ? { ...h, index: h.index - 1 } : h;
    case "retablir":
      return h.index < h.etapes.length - 1 ? { ...h, index: h.index + 1 } : h;
    case "aller":
      return a.index >= 0 && a.index < h.etapes.length ? { ...h, index: a.index } : h;
    case "remplacer":
      return historiqueInitial(a.projet, a.libelle);
  }
}

// ---------------------------------------------------------------------------
// Nom automatique d'une étape
// ---------------------------------------------------------------------------

const NOMS: Record<Famille, [string, "m" | "f"]> = {
  murs: ["Mur", "m"],
  portes: ["Porte", "f"],
  fenetres: ["Fenêtre", "f"],
  dalles: ["Dalle", "f"],
  pieces: ["Pièce", "f"],
  mobilier: ["Meuble", "m"],
  cotes: ["Cote", "f"],
  textes: ["Texte", "m"],
  escaliers: ["Escalier", "m"],
  gardeCorps: ["Garde-corps", "m"],
  luminaires: ["Luminaire", "m"],
  rampes: ["Rampe", "f"],
};
const accord = (genre: "m" | "f", mot: string) => (genre === "f" ? mot + "e" : mot);
const FAMILLES_SUIVIES: Famille[] = ["murs", "portes", "fenetres", "pieces", "mobilier", "dalles", "cotes", "textes", "escaliers", "gardeCorps", "luminaires", "rampes"];

/** Nom lisible d'un changement entre deux états (« Mur ajouté », « 3 éléments supprimés »...) */
export function decrireChangement(avant: Projet, apres: Projet): string {
  if (avant === apres) return "Aucun changement";
  if (avant.statut !== apres.statut) return apres.statut === "valide" ? "Projet validé" : "Modification reprise";
  type Diff = { famille: Famille; ajoutes: string[]; supprimes: string[]; modifies: { id: string; champs: string[] }[] };
  const diffs: Diff[] = [];
  for (const f of FAMILLES_SUIVIES) {
    const a = new Map(((avant[f] ?? []) as { id: string }[]).map((e) => [e.id, e]));
    const b = new Map(((apres[f] ?? []) as { id: string }[]).map((e) => [e.id, e]));
    const d: Diff = { famille: f, ajoutes: [], supprimes: [], modifies: [] };
    for (const [id, e] of b) {
      const ancien = a.get(id);
      if (!ancien) d.ajoutes.push(id);
      else if (ancien !== e) {
        const champs = Object.keys({ ...ancien, ...e }).filter(
          (k) => JSON.stringify((ancien as Record<string, unknown>)[k]) !== JSON.stringify((e as Record<string, unknown>)[k]),
        );
        if (champs.length) d.modifies.push({ id, champs });
      }
    }
    for (const id of a.keys()) if (!b.has(id)) d.supprimes.push(id);
    if (d.ajoutes.length || d.supprimes.length || d.modifies.length) diffs.push(d);
  }
  if (!diffs.length) {
    if (avant.nom !== apres.nom) return "Projet renommé";
    if (JSON.stringify(avant.structure) !== JSON.stringify(apres.structure)) return "Structure modifiée";
    if (JSON.stringify(avant.etudeSol) !== JSON.stringify(apres.etudeSol)) return "Étude de sol modifiée";
    if (avant.discussion !== apres.discussion) return "Discussion mise à jour";
    return "Projet modifié";
  }
  const murs = diffs.find((d) => d.famille === "murs");
  // Outil Couper : un mur supprimé, deux ajoutés
  if (murs && murs.supprimes.length === 1 && murs.ajoutes.length === 2 && diffs.every((d) => d.famille === "murs" || (!d.ajoutes.length && !d.supprimes.length)))
    return "Mur coupé en deux";
  const total = diffs.reduce((s, d) => s + d.ajoutes.length + d.supprimes.length + d.modifies.length, 0);
  // un mur supprimé emporte ses ouvertures : on ne parle que du mur
  const principaux = diffs.filter((d) => !(murs?.supprimes.length && (d.famille === "portes" || d.famille === "fenetres") && !d.ajoutes.length && !d.modifies.length));
  if (principaux.length === 1) {
    const d = principaux[0];
    const [nom, g] = NOMS[d.famille];
    const nb = d.ajoutes.length + d.supprimes.length + d.modifies.length;
    if (d.ajoutes.length === 1 && nb === 1) {
      if (d.famille === "mobilier") {
        const m = apres.mobilier.find((x) => x.id === d.ajoutes[0]);
        const o = m && objetCatalogue(m.catalogueId);
        return o ? `Meuble ajouté (${o.nom})` : "Meuble ajouté";
      }
      return `${nom} ${accord(g, "ajouté")}`;
    }
    if (d.supprimes.length && !d.ajoutes.length && !d.modifies.length) {
      return d.supprimes.length === 1 ? `${nom} ${accord(g, "supprimé")}` : `${d.supprimes.length} éléments supprimés`;
    }
    if (d.modifies.length && !d.ajoutes.length && !d.supprimes.length) {
      const champs = new Set(d.modifies.flatMap((m) => m.champs));
      const quoi = d.modifies.length === 1 ? nom : `${d.modifies.length} ${nom.toLowerCase()}s`;
      const plur = d.modifies.length > 1 ? "s" : "";
      if (champs.size === 1 && champs.has("rotation")) return `${quoi} ${accord(g, "tourné")}${plur}`;
      if ([...champs].every((c) => ["x", "y", "debut", "fin", "position", "contour", "murId"].includes(c))) return `${quoi} ${accord(g, "déplacé")}${plur}`;
      if (champs.has("typeId")) return `${quoi} : type changé`;
      if (champs.has("materiauSol")) return "Sol de la pièce changé";
      if (champs.has("revetementGauche") || champs.has("revetementDroite")) return "Revêtement du mur changé";
      if (champs.has("nom")) return `${nom} ${accord(g, "renommé")}`;
      return `${quoi} ${accord(g, "modifié")}${plur}`;
    }
  }
  if (total > 8) return `Plan modifié (${total} changements)`;
  const morceaux = principaux.map((d) => {
    const [nom] = NOMS[d.famille];
    const nb = d.ajoutes.length + d.supprimes.length + d.modifies.length;
    return nb > 1 ? `${nb} ${nom.toLowerCase()}s` : nom.toLowerCase();
  });
  return `Modification : ${morceaux.join(", ")}`;
}

/** Les noms de toutes les étapes (calculés seulement quand le panneau est affiché) */
export function libellesHistorique(h: Historique): string[] {
  return h.etapes.map((e, i) => e.libelle ?? (i === 0 ? "Ouverture du projet" : decrireChangement(h.etapes[i - 1].projet, e.projet)));
}
