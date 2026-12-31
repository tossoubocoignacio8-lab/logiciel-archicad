/**
 * operations.ts — fonctions qui créent ou modifient le projet
 *
 * Règle d'or : on ne modifie JAMAIS un projet « sur place ».
 * Chaque fonction renvoie un NOUVEAU projet. C'est ce qui rend
 * « annuler / rétablir » très simple : on garde les anciennes versions.
 */

import { creerAnnexe, nomAnnexe } from "../climat/annexes";
import type { TypeAnnexe } from "./schema";
import type { Cote, Famille, ModeCote, Mobilier, Mur, Ouverture, Point, Projet, Selection, Texte } from "./schema";
import {
  arrondi,
  distance,
  boiteEnglobante,
  coteDuMur,
  longueurMur,
  pieceDuCote,
  pointDansPolygone,
  pointSurMur,
  projeterSurMur,
  surfacePolygone,
} from "./geometrie";
import {
  DEFAUTS,
  dimensionsMobilier,
  empreinteMobilier,
  epaisseurType,
  genreDe,
  materiauStructure,
  objetCatalogue,
  revetementMural,
  trouverMateriau,
  trouverSol,
  typeFenetre,
  typeMur,
  typePorte,
  meublePersoSource,
} from "../catalogue";
import { infosNiveau, migrerNiveaux, niveauActif } from "../niveaux";
import { typeEscalier, typeGardeCorps, typeLuminaire } from "../catalogue/v2";
import { geoEscalier, portions } from "../garde-corps";
import { pointDansPoly, distanceSegment as distanceSegmentPlan } from "../geo/polygones";
import { attacherPoints } from "../cotation/manuelles";

/** Enchaîne des segments bout à bout en polylignes (pose d'un garde-corps sur un balcon) */
function chainer(segs: [Point, Point][]): Point[][] {
  const res: Point[][] = [];
  for (const [a, b] of segs) {
    const l = res.find((x) => Math.hypot(x[x.length - 1].x - a.x, x[x.length - 1].y - a.y) < 0.02);
    if (l) l.push(b);
    else res.push([a, b]);
  }
  for (let i = 0; i < res.length; i++)
    for (let j = 0; j < res.length; j++)
      if (i !== j && res[i].length && res[j].length && Math.hypot(res[i][res[i].length - 1].x - res[j][0].x, res[i][res[i].length - 1].y - res[j][0].y) < 0.02) {
        res[i] = [...res[i], ...res[j].slice(1)];
        res[j] = [];
      }
  return res.filter((l) => l.length >= 2);
}

/** Crée un identifiant unique, ex. « mur-k3x9 » */
export function nouvelId(prefixe: string): string {
  return `${prefixe}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Le niveau sur lequel on travaille (niveau actif du plan 2D, sinon le rez-de-chaussée) */
export function niveauCourant(projet: Projet) {
  return niveauActif(projet);
}

/** Projet de départ : une pièce de 5 m × 4 m avec une porte, une fenêtre et quelques meubles */
export function projetExemple(): Projet {
  const n = "niv-0";
  const typeId = DEFAUTS.mur; // parpaing 20 cm enduit 2 faces : 0,23 m
  const e = 0.23;
  const mur = (id: string, debut: Point, fin: Point): Mur => ({ id, niveauId: n, debut, fin, epaisseur: e, hauteur: 2.7, materiau: "parpaing", typeId });
  const m = e / 2;
  return {
    version: 1,
    nom: "Ma première pièce",
    statut: "brouillon",
    niveaux: [{ id: n, nom: "Rez-de-chaussée", type: "rdc", altitude: 0, hauteur: 2.7, hauteurEtage: 2.7, epaisseurDalle: 0.16 }],
    murs: [
      mur("mur-sud", { x: 0, y: 0 }, { x: 5, y: 0 }),
      mur("mur-est", { x: 5, y: 0 }, { x: 5, y: 4 }),
      mur("mur-nord", { x: 5, y: 4 }, { x: 0, y: 4 }),
      mur("mur-ouest", { x: 0, y: 4 }, { x: 0, y: 0 }),
    ],
    portes: [{ id: "porte-1", murId: "mur-sud", position: 1.45, largeur: 0.9, hauteur: 2.15, allege: 0, materiau: "bois-iroko", typeId: "porte-entree-pleine-90" }],
    fenetres: [{ id: "fenetre-1", murId: "mur-nord", position: 2.4, largeur: 1.2, hauteur: 1.25, allege: 0.9, materiau: "aluminium", typeId: "fenetre-battante-2v-120" }],
    dalles: [
      {
        id: "dalle-1",
        niveauId: n,
        contour: [{ x: -m, y: -m }, { x: 5 + m, y: -m }, { x: 5 + m, y: 4 + m }, { x: -m, y: 4 + m }],
        epaisseur: 0.2,
        materiau: "beton",
      },
    ],
    pieces: [
      {
        id: "piece-1",
        niveauId: n,
        nom: "Séjour",
        contour: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }, { x: 0, y: 4 }],
        materiauSol: "sol-parquet-chene",
      },
    ],
    mobilier: [
      { id: "meuble-1", niveauId: n, catalogueId: "canape-3-places", x: 2.5, y: 3.4, rotation: 0 },
      { id: "meuble-2", niveauId: n, catalogueId: "table-basse", x: 2.5, y: 2.35, rotation: 0 },
      { id: "meuble-3", niveauId: n, catalogueId: "plante-grande", x: 0.5, y: 3.5, rotation: 0 },
    ],
    ...extrasVides(),
  };
}

/** Projet vide (un seul niveau, aucun élément) */
export function projetVide(): Projet {
  return {
    version: 1,
    nom: "Nouveau projet",
    statut: "brouillon",
    niveaux: [{ id: "niv-0", nom: "Rez-de-chaussée", type: "rdc", altitude: 0, hauteur: 2.7, hauteurEtage: 2.7, epaisseurDalle: 0.16 }],
    murs: [],
    portes: [],
    fenetres: [],
    dalles: [],
    pieces: [],
    mobilier: [],
    ...extrasVides(),
  };
}

/** Champs ajoutés en V1.3 (cotes, textes, structure, discussion, meubles perso), vides */
export function extrasVides(): Pick<Projet, "cotes" | "textes" | "structure" | "discussion" | "meublesPerso" | "escaliers" | "gardeCorps" | "luminaires" | "rampes" | "toitures"> {
  return { cotes: [], textes: [], structure: {}, discussion: [], meublesPerso: [], escaliers: [], gardeCorps: [], luminaires: [], rampes: [], toitures: [] };
}

/** Ajoute un mur entre deux points (par défaut : le type de mur courant du catalogue) */
export function ajouterMur(projet: Projet, debut: Point, fin: Point, typeId: string = DEFAUTS.mur): Projet {
  const niveau = niveauCourant(projet);
  const type = typeMur(typeId);
  const mur: Mur = {
    id: nouvelId("mur"),
    niveauId: niveau.id,
    debut,
    fin,
    epaisseur: type ? epaisseurType(type) : 0.2,
    hauteur: infosNiveau(niveau, projet).hauteurEtage,
    materiau: type ? materiauStructure(type) : "parpaing",
    typeId: type?.id,
  };
  return { ...projet, murs: [...projet.murs, mur] };
}

/** Ajoute une porte ou une fenêtre dans un mur, centrée à `position` (type du catalogue au choix) */
export function ajouterOuverture(
  projet: Projet,
  type: "portes" | "fenetres",
  mur: Mur,
  position: number,
  typeId?: string,
): Projet {
  const porte = type === "portes";
  const cat = porte ? typePorte(typeId ?? DEFAUTS.porte) : typeFenetre(typeId ?? DEFAUTS.fenetre);
  const largeur = Math.min(cat?.largeur ?? (porte ? 0.9 : 1.2), longueurMur(mur) - 0.1);
  if (largeur < 0.3) return projet; // mur trop court
  const allege = porte ? 0 : Math.min((cat as { allege?: number })?.allege ?? 0.9, Math.max(0, mur.hauteur - 0.6));
  const hauteur = Math.min(cat?.hauteur ?? (porte ? 2.1 : 1.2), mur.hauteur - allege);
  const pos = Math.max(largeur / 2, Math.min(longueurMur(mur) - largeur / 2, position));
  const o: Ouverture = {
    id: nouvelId(porte ? "porte" : "fenetre"),
    murId: mur.id,
    position: arrondi(pos),
    largeur,
    hauteur,
    allege,
    materiau: cat?.materiau ?? (porte ? "bois-samba" : "aluminium"),
    typeId: cat?.id,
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
        materiauSol: DEFAUTS.sol,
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
  if (famille === "mobilier") {
    const el = projet.mobilier.find((e) => e.id === id);
    if (!el) return projet;
    return modifier(projet, "mobilier", id, { x: arrondi(el.x + dx), y: arrondi(el.y + dy) });
  }
  if (famille === "cotes") {
    const el = projet.cotes.find((e) => e.id === id);
    if (!el) return projet;
    return modifier(projet, "cotes", id, { debut: bouge(el.debut), fin: bouge(el.fin) });
  }
  if (famille === "textes") {
    const el = projet.textes.find((e) => e.id === id);
    if (!el) return projet;
    return modifier(projet, "textes", id, { position: bouge(el.position) });
  }
  if (famille === "escaliers" || famille === "luminaires") {
    const el = (projet[famille] as { id: string; x: number; y: number }[]).find((e) => e.id === id);
    if (!el) return projet;
    return modifier(projet, famille, id, { x: arrondi(el.x + dx), y: arrondi(el.y + dy) });
  }
  if (famille === "gardeCorps") {
    const el = projet.gardeCorps.find((e) => e.id === id);
    if (!el) return projet;
    return modifier(projet, "gardeCorps", id, { points: el.points.map(bouge) });
  }
  if (famille === "rampes") {
    const el = projet.rampes.find((e) => e.id === id);
    if (!el) return projet;
    return modifier(projet, "rampes", id, { debut: bouge(el.debut), fin: bouge(el.fin) });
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

// ---------------------------------------------------------------------------
// Catalogue : types, revêtements, mobilier
// ---------------------------------------------------------------------------

/** Change le type d'un mur (épaisseur et matériau suivent le type ; la hauteur est gardée) */
export function appliquerTypeMur(projet: Projet, murId: string, typeId: string): Projet {
  const type = typeMur(typeId);
  if (!type) return projet;
  return recadrerOuvertures(modifier(projet, "murs", murId, { typeId, epaisseur: epaisseurType(type), materiau: materiauStructure(type) }));
}

/** Change le type d'une porte ou d'une fenêtre (dimensions du catalogue, position gardée) */
export function appliquerTypeOuverture(projet: Projet, famille: "portes" | "fenetres", id: string, typeId: string): Projet {
  const o = projet[famille].find((x) => x.id === id);
  const mur = o && projet.murs.find((m) => m.id === o.murId);
  const cat = famille === "portes" ? typePorte(typeId) : typeFenetre(typeId);
  if (!o || !mur || !cat) return projet;
  const allege = famille === "portes" ? 0 : Math.min((cat as { allege: number }).allege, Math.max(0, mur.hauteur - 0.6));
  return recadrerOuvertures(
    modifier(projet, famille, id, {
      typeId,
      largeur: Math.min(cat.largeur, longueurMur(mur) - 0.1),
      hauteur: Math.min(cat.hauteur, mur.hauteur - allege),
      allege,
      materiau: cat.materiau,
      protection: undefined,
    }),
  );
}

/** Pose un revêtement sur une face de mur (null = enlever le revêtement) */
export function appliquerRevetementMur(
  projet: Projet,
  murId: string,
  face: "gauche" | "droite",
  revetementId: string | null,
  couleur?: string,
): Projet {
  const rev = revetementId ? { id: revetementId, ...(couleur ? { couleur } : {}) } : null;
  return modifier(projet, "murs", murId, face === "gauche" ? { revetementGauche: rev } : { revetementDroite: rev });
}

/** Retourne un mur (début ↔ fin) : utile pour mettre les couches extérieures du bon côté */
export function inverserMur(projet: Projet, murId: string): Projet {
  const mur = projet.murs.find((m) => m.id === murId);
  if (!mur) return projet;
  const L = longueurMur(mur);
  const retourne = (o: Ouverture) => (o.murId === murId ? { ...o, position: arrondi(L - o.position) } : o);
  return {
    ...modifier(projet, "murs", murId, {
      debut: mur.fin,
      fin: mur.debut,
      revetementGauche: mur.revetementDroite ?? null,
      revetementDroite: mur.revetementGauche ?? null,
    }),
    portes: projet.portes.map(retourne),
    fenetres: projet.fenetres.map(retourne),
  };
}

/** Ajoute un meuble (ou un objet de décoration) du catalogue, centré en `point` */
export function ajouterMobilier(projet: Projet, catalogueId: string, point: Point, rotation = 0): Projet {
  if (!objetCatalogue(catalogueId)) return projet;
  const m: Mobilier = {
    id: nouvelId("meuble"),
    niveauId: niveauCourant(projet).id,
    catalogueId,
    x: arrondi(point.x),
    y: arrondi(point.y),
    rotation,
  };
  return { ...projet, mobilier: [...projet.mobilier, m] };
}

/** Normalise un angle entre 0 et 360° */
export const angleNormal = (a: number) => Math.round((((a % 360) + 360) % 360) * 100) / 100;

/** Tourne un meuble de `delta` degrés (sens inverse des aiguilles d'une montre) */
export function tourner(projet: Projet, id: string, delta: number): Projet {
  const m = projet.mobilier.find((x) => x.id === id);
  if (!m) return projet;
  return modifier(projet, "mobilier", id, { rotation: angleNormal(m.rotation + delta) });
}

/** Duplique un meuble (la copie est décalée de 30 cm). Renvoie le projet et l'identifiant de la copie. */
export function dupliquer(projet: Projet, famille: Famille, id: string): { projet: Projet; id: string | null } {
  const pp = copier(projet, famille, id);
  if (!pp) return { projet, id: null };
  return coller(projet, pp, 0.3, -0.3);
}

/**
 * Met à jour un projet ancien (V1) : les anciens noms de matériaux (« béton », « parquet »...)
 * deviennent des identifiants du catalogue. Sans danger sur un projet déjà à jour.
 */
export function migrerProjet(projet: Projet): Projet {
  const mat = (nom: string) => trouverMateriau(nom)?.id ?? nom;
  return migrerNiveaux({
    ...extrasVides(),
    ...projet,
    murs: projet.murs.map((m) => ({ ...m, materiau: mat(m.materiau) })),
    portes: projet.portes.map((o) => ({ ...o, materiau: mat(o.materiau) })),
    fenetres: projet.fenetres.map((o) => ({ ...o, materiau: mat(o.materiau) })),
    dalles: projet.dalles.map((d) => ({ ...d, materiau: mat(d.materiau) })),
    pieces: projet.pieces.map((p) => ({ ...p, materiauSol: trouverSol(p.materiauSol)?.id ?? p.materiauSol })),
    mobilier: projet.mobilier ?? [],
  });
}

// ---------------------------------------------------------------------------
// Glisser-déposer depuis la bibliothèque
// ---------------------------------------------------------------------------

export type ResultatDepot = { projet: Projet; selection: Selection; message: string } | { erreur: string };

/** Le mur le plus proche d'un point (à moins de `tolerance` mètres de sa face) */
export function murSous(projet: Projet, p: Point, tolerance = 0.3): Mur | null {
  let res: Mur | null = null;
  let dMin = Infinity;
  for (const m of projet.murs) {
    const { ecart } = projeterSurMur(m, p);
    const d = ecart - m.epaisseur / 2;
    if (d < tolerance && d < dMin) [res, dMin] = [m, d];
  }
  return res;
}

/** La plus petite pièce qui contient un point */
export function pieceSous(projet: Projet, p: Point) {
  return (
    projet.pieces
      .filter((x) => pointDansPolygone(p, x.contour))
      .sort((a, b) => surfacePolygone(a.contour) - surfacePolygone(b.contour))[0] ?? null
  );
}

/**
 * Ce qui se passe quand on dépose un élément du catalogue en `point` sur le plan :
 *   - meuble / décoration : il est posé à cet endroit ;
 *   - porte / fenêtre : elle est posée dans le mur le plus proche ;
 *   - type de mur : il remplace le type du mur visé ;
 *   - revêtement de sol : il est appliqué à la pièce visée ;
 *   - revêtement mural : il est appliqué à la face du mur visée (côté de la souris) ;
 *   - matériau : il devient le matériau du mur, de la porte, de la fenêtre ou du meuble visé.
 */
export function deposer(projet: Projet, catalogueId: string, point: Point, tolerance = 0.3): ResultatDepot {
  const genre = genreDe(catalogueId);
  const p = { x: arrondi(point.x), y: arrondi(point.y) };
  if (!genre) return { erreur: "Élément inconnu du catalogue." };

  if (genre === "mobilier" || genre === "decoration") {
    let nouveau = ajouterMobilier(projet, catalogueId, p);
    // Meuble sur mesure pas encore dans ce projet : on l'y recopie (le projet reste autonome)
    const perso = meublePersoSource(catalogueId);
    if (perso && !nouveau.meublesPerso.some((x) => x.id === catalogueId)) nouveau = { ...nouveau, meublesPerso: [...nouveau.meublesPerso, perso] };
    const m = nouveau.mobilier.at(-1)!;
    return { projet: nouveau, selection: { famille: "mobilier", id: m.id }, message: `${objetCatalogue(catalogueId)!.nom} posé.` };
  }

  if (genre === "portes" || genre === "fenetres") {
    const mur = murSous(projet, p, tolerance + 0.3);
    if (!mur) return { erreur: "Déposez la porte ou la fenêtre sur un mur." };
    const nouveau = ajouterOuverture(projet, genre, mur, projeterSurMur(mur, p).t, catalogueId);
    if (nouveau === projet) return { erreur: "Ce mur est trop court pour cette ouverture." };
    const o = nouveau[genre].at(-1)!;
    const nom = genre === "portes" ? typePorte(catalogueId)!.nom : typeFenetre(catalogueId)!.nom;
    return { projet: nouveau, selection: { famille: genre, id: o.id }, message: `${nom} posée dans le mur.` };
  }

  if (genre === "murs") {
    const mur = murSous(projet, p, tolerance);
    if (!mur) return { erreur: "Déposez le type de mur sur un mur existant (ou choisissez-le pour l'outil Mur)." };
    return { projet: appliquerTypeMur(projet, mur.id, catalogueId), selection: { famille: "murs", id: mur.id }, message: `Mur changé en « ${typeMur(catalogueId)!.nom} ».` };
  }

  if (genre === "sols") {
    const piece = pieceSous(projet, p);
    if (!piece) return { erreur: "Déposez le revêtement de sol dans une pièce." };
    return {
      projet: modifier(projet, "pieces", piece.id, { materiauSol: catalogueId }),
      selection: { famille: "pieces", id: piece.id },
      message: `Sol de « ${piece.nom} » : ${trouverSol(catalogueId)!.nom}.`,
    };
  }

  if (genre === "revetements") {
    const mur = murSous(projet, p, tolerance);
    if (!mur) return { erreur: "Déposez le revêtement mural sur une face de mur." };
    const face = coteDuMur(mur, p);
    const piece = pieceDuCote(projet, mur, face);
    const rev = revetementMural(catalogueId)!;
    return {
      projet: appliquerRevetementMur(projet, mur.id, face, catalogueId),
      selection: { famille: "murs", id: mur.id },
      message: `${rev.nom} posé sur la face ${piece ? `côté « ${piece.nom} »` : "extérieure"} du mur.`,
    };
  }

  // V2 : escaliers, garde-corps, luminaires
  if (genre === "escaliers") {
    const t = typeEscalier(catalogueId);
    const e = { id: nouvelId("esc"), niveauId: niveauCourant(projet).id, catalogueId, x: p.x, y: p.y, rotation: 0, largeur: t.largeur, sens: "gauche" as const, materiau: t.materiau, mainCourante: "droite" as const, exterieur: /exterieur|secours/.test(catalogueId) || undefined };
    return { projet: { ...projet, escaliers: [...projet.escaliers, e] }, selection: { famille: "escaliers", id: e.id }, message: `${t.nom} posé (le départ est au point choisi, la trémie est créée au niveau du dessus).` };
  }
  // V1.9 : espace ou équipement extérieur (varangue, citerne…) posé au point choisi, au rez-de-chaussée
  if (genre === "annexes") {
    const type = catalogueId.replace(/^annexe-/, "") as TypeAnnexe;
    const a = creerAnnexe(type, p.x, p.y, { id: nouvelId("annexe") });
    return { projet: { ...projet, annexes: [...(projet.annexes ?? []), a] }, selection: null, message: `${nomAnnexe(a)} posé(e) : glissez-le pour l'ajuster ; il figure au métré (supprimer : panneau Niveaux › Climat).` };
  }
  if (genre === "eclairage") {
    const t = typeLuminaire(catalogueId);
    const l = { id: nouvelId("lum"), niveauId: niveauCourant(projet).id, catalogueId, x: p.x, y: p.y, rotation: 0 };
    return { projet: { ...projet, luminaires: [...projet.luminaires, l] }, selection: { famille: "luminaires", id: l.id }, message: `${t.nom} posé.` };
  }
  if (genre === "gardecorps") {
    const t = typeGardeCorps(catalogueId);
    const gc = projet.gardeCorps.find((g) => g.points.some((a, i) => i + 1 < g.points.length && distanceSegmentPlan(p, a, g.points[i + 1]) <= tolerance));
    if (gc) return { projet: modifier(projet, "gardeCorps", gc.id, { catalogueId }), selection: { famille: "gardeCorps", id: gc.id }, message: `Garde-corps changé en « ${t.nom} ».` };
    const esc = projet.escaliers.find((e) => geoEscalier(projet, e).contour.some((q) => pointDansPoly(p, q)));
    if (esc) return { projet: modifier(projet, "escaliers", esc.id, { gardeCorpsId: catalogueId }), selection: { famille: "escaliers", id: esc.id }, message: `Garde-corps de l'escalier et de sa trémie : « ${t.nom} ».` };
    const dalle = projet.dalles.find((d) => d.usage && d.usage !== "plancher" && d.usage !== "dallage" && pointDansPolygone(p, d.contour));
    if (dalle) {
      const murs = projet.murs.filter((m) => m.niveauId === dalle.niveauId);
      const segs = portions(dalle.contour, (q) => !murs.some((m) => projeterSurMur(m, q).ecart <= m.epaisseur / 2 + 0.06), true);
      if (!segs.length) return { erreur: "Ce balcon est entièrement bordé de murs." };
      const usage = dalle.usage === "loggia" ? "loggia" : dalle.usage === "coursive" ? "coursive" : dalle.usage === "terrasse" ? "terrasse" : "balcon";
      const nouveaux = chainer(segs).map((pts) => ({ id: nouvelId("gc"), niveauId: dalle.niveauId, catalogueId, points: pts, hauteur: 1, usage: usage as "balcon", altitude: 0 }));
      return { projet: { ...projet, gardeCorps: [...projet.gardeCorps, ...nouveaux] }, selection: { famille: "gardeCorps", id: nouveaux[0].id }, message: `${t.nom} posé sur les bords libres.` };
    }
    // ailleurs : un garde-corps droit de 2 m, à ajuster
    const g = { id: nouvelId("gc"), niveauId: niveauCourant(projet).id, catalogueId, points: [{ x: p.x - 1, y: p.y }, { x: p.x + 1, y: p.y }], hauteur: 1, usage: "mezzanine" as const, altitude: 0 };
    return { projet: { ...projet, gardeCorps: [...projet.gardeCorps, g] }, selection: { famille: "gardeCorps", id: g.id }, message: `${t.nom} posé (2 m) : ajustez ses points dans les propriétés, ou déposez-le sur un balcon ou un escalier.` };
  }

  // Matériau : appliqué à l'élément visé
  const mat = trouverMateriau(catalogueId)!;
  const meuble = [...projet.mobilier].reverse().find((m) => pointDansPolygone(p, empreinteMobilier(m)));
  if (meuble) {
    return { projet, selection: { famille: "mobilier", id: meuble.id }, message: "Les meubles gardent les couleurs du catalogue : changez la couleur dans le panneau des propriétés." };
  }
  const mur = murSous(projet, p, tolerance);
  if (mur) {
    for (const famille of ["portes", "fenetres"] as const) {
      const t = projeterSurMur(mur, p).t;
      const o = projet[famille].find((x) => x.murId === mur.id && Math.abs(x.position - t) <= x.largeur / 2);
      if (o) return { projet: modifier(projet, famille, o.id, { materiau: mat.id }), selection: { famille, id: o.id }, message: `Matériau : ${mat.nom}.` };
    }
    // Le mur devient « personnalisé » : une seule couche du nouveau matériau
    return {
      projet: modifier(projet, "murs", mur.id, { materiau: mat.id, typeId: undefined }),
      selection: { famille: "murs", id: mur.id },
      message: `Mur en ${mat.nom} (mur personnalisé, sans type).`,
    };
  }
  const dalle = projet.dalles.find((d) => pointDansPolygone(p, d.contour));
  if (dalle && !pieceSous(projet, p)) {
    return { projet: modifier(projet, "dalles", dalle.id, { materiau: mat.id }), selection: { famille: "dalles", id: dalle.id }, message: `Dalle en ${mat.nom}.` };
  }
  return { erreur: "Déposez le matériau sur un mur, une porte, une fenêtre ou une dalle." };
}

/** Dimensions affichables d'un meuble (pour le panneau) */
export { dimensionsMobilier };

// ---------------------------------------------------------------------------
// V1.3 : cotes, textes, outil Couper, gomme, presse-papiers
// ---------------------------------------------------------------------------

/** Ajoute une cote (ligne de dimension) entre deux points */
export function ajouterCote(projet: Projet, debut: Point, fin: Point, decalage = 0.4): Projet {
  const cote: Cote = { id: nouvelId("cote"), niveauId: niveauCourant(projet).id, debut, fin, decalage };
  return { ...projet, cotes: [...projet.cotes, cote] };
}

/**
 * Outil Cotation (Q), tous modes : linéaire horizontale ou verticale, alignée, en chaîne, cumulée, angulaire,
 * rayon, diamètre, cote de niveau, étiquette de surface. Les points cliqués sont attachés aux murs et ouvertures
 * les plus proches : la cote suit ensuite ces éléments quand on les déplace (cote associative).
 */
export function ajouterCoteMode(projet: Projet, mode: ModeCote, points: Point[], o: { decalage?: number; valeur?: number } = {}): Projet {
  const niveauId = niveauCourant(projet).id;
  const debut = points[0], fin = points[points.length - 1] ?? points[0];
  const multi = mode === "chaine" || mode === "cumulee" || mode === "angulaire" || mode === "rayon" || mode === "diametre";
  const ponctuel = mode === "niveau" || mode === "surface";
  const attaches = ponctuel ? undefined : attacherPoints(projet, niveauId, points);
  const cote: Cote = {
    id: nouvelId("cote"),
    niveauId,
    debut,
    fin,
    decalage: o.decalage ?? (mode === "angulaire" || mode === "rayon" || mode === "diametre" ? 0 : 0.4),
    mode,
    ...(multi ? { points } : {}),
    ...(attaches && attaches.some(Boolean) ? { attaches } : {}),
    ...(mode === "niveau" && o.valeur !== undefined ? { valeur: o.valeur } : {}),
    ...(mode === "surface" ? { pieceId: projet.pieces.find((p) => p.niveauId === niveauId && pointDansPolygone(debut, p.contour))?.id } : {}),
  };
  return { ...projet, cotes: [...projet.cotes, cote] };
}

/** Ajoute un texte libre */
export function ajouterTexte(projet: Projet, position: Point, texte: string, taille = 0.25): Projet {
  const t: Texte = { id: nouvelId("texte"), niveauId: niveauCourant(projet).id, position, texte: texte.slice(0, 300), taille };
  return { ...projet, textes: [...projet.textes, t] };
}

/**
 * Outil Couper : coupe un mur en deux au point de distance `d` depuis son début.
 * Les portes et fenêtres suivent le morceau qui contient leur centre.
 * Renvoie le projet et les identifiants des deux morceaux (ou null si la coupe est trop près d'un bout).
 */
export function couperMur(projet: Projet, murId: string, d: number): { projet: Projet; ids: [string, string] } | null {
  const mur = projet.murs.find((m) => m.id === murId);
  if (!mur) return null;
  const L = longueurMur(mur);
  if (d < 0.05 || d > L - 0.05) return null;
  const c = pointSurMur(mur, d);
  const point = { x: arrondi(c.x), y: arrondi(c.y) };
  const a: Mur = { ...mur, id: nouvelId("mur"), fin: point };
  const b: Mur = { ...mur, id: nouvelId("mur"), debut: point };
  const reaffecter = (o: Ouverture): Ouverture => {
    if (o.murId !== murId) return o;
    return o.position <= d ? { ...o, murId: a.id } : { ...o, murId: b.id, position: arrondi(o.position - d) };
  };
  const i = projet.murs.findIndex((m) => m.id === murId);
  const murs = [...projet.murs.slice(0, i), a, b, ...projet.murs.slice(i + 1)];
  return {
    projet: recadrerOuvertures({ ...projet, murs, portes: projet.portes.map(reaffecter), fenetres: projet.fenetres.map(reaffecter) }),
    ids: [a.id, b.id],
  };
}

/** Coupe une cote en deux (l'outil Couper marche aussi sur les lignes de cote) */
export function couperCote(projet: Projet, coteId: string, p: Point): Projet {
  const c = projet.cotes.find((x) => x.id === coteId);
  if (!c) return projet;
  const L = distance(c.debut, c.fin);
  const ux = (c.fin.x - c.debut.x) / L;
  const uy = (c.fin.y - c.debut.y) / L;
  const t = (p.x - c.debut.x) * ux + (p.y - c.debut.y) * uy;
  if (t < 0.05 || t > L - 0.05) return projet;
  const m = { x: arrondi(c.debut.x + ux * t), y: arrondi(c.debut.y + uy * t) };
  return { ...projet, cotes: projet.cotes.flatMap((x) => (x.id === coteId ? [{ ...x, fin: m }, { ...x, id: nouvelId("cote"), debut: m }] : [x])) };
}

/** Outil Gomme : supprime plusieurs éléments d'un coup */
export function supprimerPlusieurs(projet: Projet, elements: { famille: Famille; id: string }[]): Projet {
  return elements.reduce((p, e) => supprimer(p, e.famille, e.id), projet);
}

/** Contenu du presse-papiers : une copie d'un élément (et des ouvertures d'un mur) */
export type PressePapiers = { famille: Famille; element: unknown; ouvertures?: { famille: "portes" | "fenetres"; element: Ouverture }[] };

export function copier(projet: Projet, famille: Famille, id: string): PressePapiers | null {
  const el = (projet[famille] as { id: string }[]).find((e) => e.id === id);
  if (!el) return null;
  const res: PressePapiers = { famille, element: JSON.parse(JSON.stringify(el)) };
  if (famille === "murs") {
    res.ouvertures = [
      ...projet.portes.filter((o) => o.murId === id).map((o) => ({ famille: "portes" as const, element: { ...o } })),
      ...projet.fenetres.filter((o) => o.murId === id).map((o) => ({ famille: "fenetres" as const, element: { ...o } })),
    ];
  }
  return res;
}

/**
 * Colle le contenu du presse-papiers, décalé de (dx, dy).
 * Une porte ou une fenêtre est recollée dans son mur, un peu plus loin s'il y a la place.
 */
export function coller(projet: Projet, pp: PressePapiers, dx = 0.5, dy = -0.5): { projet: Projet; id: string | null } {
  const bouge = (p: Point) => ({ x: arrondi(p.x + dx), y: arrondi(p.y + dy) });
  const f = pp.famille;
  const prefixe: Record<Famille, string> = { murs: "mur", portes: "porte", fenetres: "fenetre", dalles: "dalle", pieces: "piece", mobilier: "meuble", cotes: "cote", textes: "texte", escaliers: "escalier", gardeCorps: "gc", luminaires: "lum", rampes: "rampe" };
  const id = nouvelId(prefixe[f]);
  const el = { ...(pp.element as Record<string, unknown>), id } as Record<string, unknown>;
  if (f === "portes" || f === "fenetres") {
    const o = el as unknown as Ouverture;
    const mur = projet.murs.find((m) => m.id === o.murId);
    if (!mur) return { projet, id: null };
    const L = longueurMur(mur);
    const autres = [...projet.portes, ...projet.fenetres].filter((x) => x.murId === mur.id);
    const libre = (pos: number) =>
      pos - o.largeur / 2 >= 0.1 && pos + o.largeur / 2 <= L - 0.1 && autres.every((x) => Math.abs(x.position - pos) >= (x.largeur + o.largeur) / 2 + 0.1);
    const essais = [1, -1, 2, -2, 3, -3].map((k) => arrondi(o.position + k * (o.largeur + 0.2)));
    const pos = essais.find(libre);
    if (pos === undefined) return { projet, id: null };
    return { projet: { ...projet, [f]: [...projet[f], { ...o, position: pos }] }, id };
  }
  if (f === "murs") {
    const m = el as unknown as Mur;
    const mur: Mur = { ...m, debut: bouge(m.debut), fin: bouge(m.fin) };
    const ouvertures = pp.ouvertures ?? [];
    const p2: Projet = { ...projet, murs: [...projet.murs, mur] };
    for (const o of ouvertures) p2[o.famille] = [...p2[o.famille], { ...o.element, id: nouvelId(o.famille === "portes" ? "porte" : "fenetre"), murId: id }];
    return { projet: p2, id };
  }
  if (f === "pieces" || f === "dalles") {
    const c = (el.contour as Point[]).map(bouge);
    return { projet: { ...projet, [f]: [...projet[f], { ...el, contour: c }] }, id };
  }
  if (f === "mobilier") return { projet: { ...projet, mobilier: [...projet.mobilier, { ...(el as unknown as Mobilier), x: arrondi((el.x as number) + dx), y: arrondi((el.y as number) + dy) }] }, id };
  if (f === "cotes") return { projet: { ...projet, cotes: [...projet.cotes, { ...(el as unknown as Cote), debut: bouge(el.debut as Point), fin: bouge(el.fin as Point) }] }, id };
  if (f === "textes") return { projet: { ...projet, textes: [...projet.textes, { ...(el as unknown as Texte), position: bouge(el.position as Point) }] }, id };
  return { projet, id: null };
}
