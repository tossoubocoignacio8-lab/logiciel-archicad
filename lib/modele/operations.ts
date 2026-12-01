/**
 * operations.ts — fonctions qui créent ou modifient le projet
 *
 * Règle d'or : on ne modifie JAMAIS un projet « sur place ».
 * Chaque fonction renvoie un NOUVEAU projet. C'est ce qui rend
 * « annuler / rétablir » très simple : on garde les anciennes versions.
 */

import type { Famille, Mur, Ouverture, Point, Projet } from "./schema";
import { arrondi, boiteEnglobante, longueurMur } from "./geometrie";

/** Crée un identifiant unique, ex. « mur-k3x9 » */
export function nouvelId(prefixe: string): string {
  return `${prefixe}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Le niveau sur lequel on travaille (V1 : un seul niveau, le premier) */
export function niveauCourant(projet: Projet) {
  return projet.niveaux[0];
}

/** Projet de départ : une pièce de 5 m × 4 m avec une porte et une fenêtre */
export function projetExemple(): Projet {
  const n = "niv-0";
  const murs: Mur[] = [
    { id: "mur-sud", niveauId: n, debut: { x: 0, y: 0 }, fin: { x: 5, y: 0 }, epaisseur: 0.2, hauteur: 2.7, materiau: "parpaing" },
    { id: "mur-est", niveauId: n, debut: { x: 5, y: 0 }, fin: { x: 5, y: 4 }, epaisseur: 0.2, hauteur: 2.7, materiau: "parpaing" },
    { id: "mur-nord", niveauId: n, debut: { x: 5, y: 4 }, fin: { x: 0, y: 4 }, epaisseur: 0.2, hauteur: 2.7, materiau: "parpaing" },
    { id: "mur-ouest", niveauId: n, debut: { x: 0, y: 4 }, fin: { x: 0, y: 0 }, epaisseur: 0.2, hauteur: 2.7, materiau: "parpaing" },
  ];
  return {
    version: 1,
    nom: "Ma première pièce",
    statut: "brouillon",
    niveaux: [{ id: n, nom: "Rez-de-chaussée", altitude: 0, hauteur: 2.7 }],
    murs,
    portes: [{ id: "porte-1", murId: "mur-sud", position: 1.45, largeur: 0.9, hauteur: 2.1, allege: 0, materiau: "bois" }],
    fenetres: [{ id: "fenetre-1", murId: "mur-nord", position: 2.4, largeur: 1.2, hauteur: 1.2, allege: 0.9, materiau: "aluminium" }],
    dalles: [
      {
        id: "dalle-1",
        niveauId: n,
        contour: [{ x: -0.1, y: -0.1 }, { x: 5.1, y: -0.1 }, { x: 5.1, y: 4.1 }, { x: -0.1, y: 4.1 }],
        epaisseur: 0.2,
        materiau: "béton",
      },
    ],
    pieces: [
      {
        id: "piece-1",
        niveauId: n,
        nom: "Séjour",
        contour: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }, { x: 0, y: 4 }],
        materiauSol: "parquet",
      },
    ],
  };
}

/** Projet vide (un seul niveau, aucun élément) */
export function projetVide(): Projet {
  return {
    version: 1,
    nom: "Nouveau projet",
    statut: "brouillon",
    niveaux: [{ id: "niv-0", nom: "Rez-de-chaussée", altitude: 0, hauteur: 2.7 }],
    murs: [],
    portes: [],
    fenetres: [],
    dalles: [],
    pieces: [],
  };
}

/** Ajoute un mur entre deux points */
export function ajouterMur(projet: Projet, debut: Point, fin: Point, modele?: Partial<Mur>): Projet {
  const niveau = niveauCourant(projet);
  const mur: Mur = {
    id: nouvelId("mur"),
    niveauId: niveau.id,
    debut,
    fin,
    epaisseur: modele?.epaisseur ?? 0.2,
    hauteur: modele?.hauteur ?? niveau.hauteur,
    materiau: modele?.materiau ?? "parpaing",
  };
  return { ...projet, murs: [...projet.murs, mur] };
}

/** Ajoute une porte ou une fenêtre dans un mur, centrée à `position` */
export function ajouterOuverture(
  projet: Projet,
  type: "portes" | "fenetres",
  mur: Mur,
  position: number,
): Projet {
  const porte = type === "portes";
  const largeur = Math.min(porte ? 0.9 : 1.2, longueurMur(mur) - 0.1);
  if (largeur < 0.3) return projet; // mur trop court
  const pos = Math.max(largeur / 2, Math.min(longueurMur(mur) - largeur / 2, position));
  const o: Ouverture = {
    id: nouvelId(porte ? "porte" : "fenetre"),
    murId: mur.id,
    position: arrondi(pos),
    largeur,
    hauteur: porte ? 2.1 : 1.2,
    allege: porte ? 0 : 0.9,
    materiau: porte ? "bois" : "aluminium",
  };
  return { ...projet, [type]: [...projet[type], o] };
}

/** Ajoute une pièce (polygone) */
export function ajouterPiece(projet: Projet, contour: Point[], nom?: string): Projet {
  const numero = projet.pieces.length + 1;
  return {
    ...projet,
    pieces: [
      ...projet.pieces,
      {
        id: nouvelId("piece"),
        niveauId: niveauCourant(projet).id,
        nom: nom ?? `Pièce ${numero}`,
        contour,
        materiauSol: "carrelage",
      },
    ],
  };
}

/** Supprime un élément. Supprimer un mur supprime aussi ses portes et fenêtres. */
export function supprimer(projet: Projet, famille: Famille, id: string): Projet {
  const p: Projet = { ...projet, [famille]: (projet[famille] as { id: string }[]).filter((e) => e.id !== id) };
  if (famille === "murs") {
    p.portes = p.portes.filter((o) => o.murId !== id);
    p.fenetres = p.fenetres.filter((o) => o.murId !== id);
  }
  return p;
}

/** Modifie quelques champs d'un élément */
export function modifier<T extends Famille>(
  projet: Projet,
  famille: T,
  id: string,
  champs: Partial<Projet[T][number]>,
): Projet {
  return {
    ...projet,
    [famille]: (projet[famille] as { id: string }[]).map((e) => (e.id === id ? { ...e, ...champs } : e)),
  };
}

/** Déplace un élément entier de (dx, dy) */
export function deplacer(projet: Projet, famille: Famille, id: string, dx: number, dy: number): Projet {
  const bouge = (p: Point) => ({ x: arrondi(p.x + dx), y: arrondi(p.y + dy) });
  if (famille === "murs") {
    const mur = projet.murs.find((m) => m.id === id);
    if (!mur) return projet;
    return modifier(projet, "murs", id, { debut: bouge(mur.debut), fin: bouge(mur.fin) });
  }
  if (famille === "pieces" || famille === "dalles") {
    const el = projet[famille].find((e) => e.id === id);
    if (!el) return projet;
    return modifier(projet, famille, id, { contour: el.contour.map(bouge) });
  }
  return projet; // les ouvertures se déplacent le long de leur mur (voir l'éditeur)
}

/**
 * Change la longueur d'un mur en gardant son début fixe.
 * Les ouvertures qui ne tiennent plus sont recadrées.
 */
export function changerLongueurMur(projet: Projet, id: string, longueur: number): Projet {
  const mur = projet.murs.find((m) => m.id === id);
  if (!mur || longueur < 0.1) return projet;
  const l = longueurMur(mur) || 1;
  const fin = {
    x: arrondi(mur.debut.x + ((mur.fin.x - mur.debut.x) / l) * longueur),
    y: arrondi(mur.debut.y + ((mur.fin.y - mur.debut.y) / l) * longueur),
  };
  return recadrerOuvertures(modifier(projet, "murs", id, { fin }));
}

/** Remet dans leur mur les ouvertures qui dépassent (après un changement de longueur) */
export function recadrerOuvertures(projet: Projet): Projet {
  const murs = new Map(projet.murs.map((m) => [m.id, m]));
  const recadre = (o: Ouverture): Ouverture | null => {
    const mur = murs.get(o.murId);
    if (!mur) return null;
    const L = longueurMur(mur);
    const largeur = Math.min(o.largeur, Math.max(0.3, L - 0.1));
    if (L < 0.4) return null;
    const position = Math.max(largeur / 2, Math.min(L - largeur / 2, o.position));
    const hauteur = Math.min(o.hauteur, mur.hauteur - o.allege);
    return { ...o, largeur, position: arrondi(position), hauteur: Math.max(0.3, hauteur) };
  };
  return {
    ...projet,
    portes: projet.portes.map(recadre).filter((o): o is Ouverture => o !== null),
    fenetres: projet.fenetres.map(recadre).filter((o): o is Ouverture => o !== null),
  };
}

/** Crée (ou remplace) une dalle de sol rectangulaire sous tous les murs */
export function genererDalle(projet: Projet): Projet {
  const boite = boiteEnglobante({ ...projet, dalles: [], pieces: [] });
  if (!boite) return projet;
  const m = Math.max(0.1, ...projet.murs.map((mur) => mur.epaisseur / 2));
  const { min, max } = boite;
  return {
    ...projet,
    dalles: [
      {
        id: nouvelId("dalle"),
        niveauId: niveauCourant(projet).id,
        contour: [
          { x: arrondi(min.x - m), y: arrondi(min.y - m) },
          { x: arrondi(max.x + m), y: arrondi(min.y - m) },
          { x: arrondi(max.x + m), y: arrondi(max.y + m) },
          { x: arrondi(min.x - m), y: arrondi(max.y + m) },
        ],
        epaisseur: 0.2,
        materiau: "béton",
      },
    ],
  };
}

/** Retrouve un élément à partir de la sélection */
export function trouver(projet: Projet, famille: Famille, id: string) {
  return (projet[famille] as { id: string }[]).find((e) => e.id === id);
}
