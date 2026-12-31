/**
 * verification/corriger.ts — CORRECTIONS AUTOMATIQUES (en code, sans IA)
 * ======================================================================
 *
 * corrigerPlan(projet) répare tout ce qui peut l'être sans « réfléchir » :
 *   1. murs superposés : le plus court (entièrement recouvert) est supprimé ;
 *   2. fenêtre dans un mur intérieur : déplacée sur un mur extérieur de la pièce ;
 *   3. porte / fenêtre dans un angle, hors du mur ou sur une autre : décalée
 *      (ou rétrécie) dans la partie libre du mur ;
 *   4. chambre ou séjour sans fenêtre : une fenêtre est ajoutée ;
 *   5. pièce sans accès / pas d'entrée : une porte est ajoutée ;
 *   6. meubles mal placés : recalés au plus près, ou replacés le long d'un mur
 *      libre de la pièce ; en dernier recours, retirés (et signalés).
 *
 * Chaque correction est décrite par une phrase (affichée dans le rapport).
 * On corrige d'abord en code pour économiser le quota de l'IA.
 */

import type { Mobilier, Mur, Ouverture, Piece, Point, Projet } from "../modele/schema";
import { centrePolygone, directionMur, longueurMur, pointSurMur, surfacePolygone } from "../modele/geometrie";
import { dimensionsMobilier, typeFenetre, typePorte, DEFAUTS } from "../catalogue";
import {
  distancePointSegment,
  empreinte,
  polysSeCoupent,
  zonesFenetre,
  intersecter,
  intervallesLibres,
  nomMeuble,
  pieceAuPoint,
  piecesDeChaqueCote,
  placerDansIntervalles,
  portionsVers,
  zonesJonction,
  type Intervalle,
} from "./outils";
import {
  contexteMeubles,
  genrePiece,
  infosMeubles,
  liaisonsPieces,
  problemesDuMeuble,
  verifierPlan,
  type InfoMeuble,
  type OptionsVerification,
} from "./verifier";
import { regleMeuble } from "./regles";
import { fusionnerNiveau, niveauRDC, vueNiveau } from "../niveaux";
import { departsNiveau } from "./niveaux";
import { poserGardeCorpsManquants } from "../garde-corps";

export type ResultatCorrection = { projet: Projet; corrections: string[] };

const r2 = (v: number) => Math.round(v * 100) / 100;
const clone = (p: Projet): Projet => JSON.parse(JSON.stringify(p));

export function corrigerPlan(source: Projet, options: OptionsVerification = {}): ResultatCorrection {
  const avecElements = source.niveaux.filter((n) => source.murs.some((m) => m.niveauId === n.id) || source.pieces.some((p) => p.niveauId === n.id));
  let projet: Projet;
  const corrections: string[] = [];
  if (avecElements.length > 1) {
    // chaque niveau est corrigé dans sa vue réduite, puis remis dans le projet
    const rdc = niveauRDC(source);
    projet = clone(source);
    for (const n of avecElements) {
      const vue = clone(vueNiveau(projet, n.id));
      const avant = corrections.length;
      corrigerNiveau(vue, corrections, n.id === rdc.id ? undefined : departsNiveau(projet, n.id));
      for (let i = avant; i < corrections.length; i++) corrections[i] = `${n.nom} : ${corrections[i]}`;
      projet = fusionnerNiveau(projet, n.id, vue);
    }
    projet.niveauActif = source.niveauActif;
  } else {
    projet = clone(source);
    corrigerNiveau(projet, corrections);
  }
  // garde-corps exigés (balcons, terrasses, trémies, escaliers ouverts)
  const gc = poserGardeCorpsManquants(projet);
  if (gc.poses) {
    projet = gc.projet;
    corrections.push(`${gc.poses} garde-corps ajouté(s) là où la hauteur de chute dépasse 1 m.`);
  }
  void options;
  return { projet, corrections };
}

/** Corrections d'un seul niveau (le projet est modifié sur place) */
function corrigerNiveau(projet: Projet, corrections: string[], departs?: string[]) {
  supprimerMursSuperposes(projet, corrections);
  deplacerFenetresInterieures(projet, corrections);
  recalerOuvertures(projet, corrections);
  ajouterFenetresManquantes(projet, corrections);
  ajouterPortesManquantes(projet, corrections, departs);
  recalerOuvertures(projet, corrections); // les ajouts ne doivent rien casser
  placerMeubles(projet, corrections);
}

// ---------------------------------------------------------------------------
// 1. Murs superposés
// ---------------------------------------------------------------------------

function supprimerMursSuperposes(projet: Projet, corrections: string[]) {
  for (let essai = 0; essai < 20; essai++) {
    let supprime = false;
    for (const a of projet.murs) {
      for (const b of projet.murs) {
        if (a === b || a.niveauId !== b.niveauId) continue;
        const La = longueurMur(a);
        const Lb = longueurMur(b);
        if (Lb > La + 1e-6 || (Math.abs(Lb - La) < 1e-6 && a.id > b.id)) continue; // b = le plus court
        const u = directionMur(a);
        const v = directionMur(b);
        if (Math.abs(u.x * v.y - u.y * v.x) > 0.02) continue;
        const ecart = Math.abs(u.x * (b.debut.y - a.debut.y) - u.y * (b.debut.x - a.debut.x));
        if (ecart > Math.max(a.epaisseur, b.epaisseur) / 2) continue;
        const t1 = (b.debut.x - a.debut.x) * u.x + (b.debut.y - a.debut.y) * u.y;
        const t2 = (b.fin.x - a.debut.x) * u.x + (b.fin.y - a.debut.y) * u.y;
        if (Math.min(t1, t2) < -0.05 || Math.max(t1, t2) > La + 0.05) continue; // pas entièrement recouvert
        // les ouvertures du mur supprimé passent sur le mur conservé
        for (const o of [...projet.portes, ...projet.fenetres]) {
          if (o.murId !== b.id) continue;
          const c = pointSurMur(b, o.position);
          o.murId = a.id;
          o.position = r2((c.x - a.debut.x) * u.x + (c.y - a.debut.y) * u.y);
        }
        projet.murs = projet.murs.filter((m) => m !== b);
        corrections.push(`Mur « ${b.id} » supprimé : il doublait le mur « ${a.id} ».`);
        supprime = true;
        break;
      }
      if (supprime) break;
    }
    if (!supprime) return;
  }
}

// ---------------------------------------------------------------------------
// 2-3. Portes et fenêtres
// ---------------------------------------------------------------------------

/**
 * Mur extérieur de la pièce où une ouverture de largeur `l` peut se placer :
 * de préférence sans meuble haut devant, puis dans la plus longue portion libre.
 */
function trouverMurExterieur(projet: Projet, piece: Piece, l: number, ignorer = new Set<string>(), allege = 0.9): { mur: Mur; position: number; libre: number } | null {
  let meilleur: { mur: Mur; position: number; libre: number; score: number } | null = null;
  const hauts = infosMeubles(projet).filter((i) => {
    const d = dimensionsMobilier(i.m);
    return !i.regle.mural && d.altitude < 1 && d.altitude + d.hauteur > allege + 0.05;
  });
  for (const mur of projet.murs) {
    if (mur.niveauId !== piece.niveauId) continue;
    const portions = portionsVers(projet, mur, piece, null);
    if (!portions.length) continue;
    const libres = intersecter(intervallesLibres(projet, mur, ignorer), portions);
    for (const [a, b] of libres) {
      if (b - a < l - 1e-6) continue;
      // positions possibles, du milieu vers les bords
      const milieu = (a + b) / 2;
      const positions: number[] = [];
      for (let k = 0; k <= (b - a - l) / 2 + 1e-6; k += 0.1) positions.push(milieu - k, milieu + k);
      for (const pos of positions) {
        const zones = zonesFenetre(projet, mur, { position: pos, largeur: l });
        const degage = !hauts.some((h) => zones.some((z) => polysSeCoupent(z, h.poly)));
        const score = (degage ? 100 : 0) + (b - a) - Math.abs(pos - milieu);
        if (!meilleur || score > meilleur.score) meilleur = { mur, position: r2(pos), libre: b - a, score };
        if (degage) break;
      }
    }
  }
  return meilleur;
}

function deplacerFenetresInterieures(projet: Projet, corrections: string[]) {
  const murs = new Map(projet.murs.map((m) => [m.id, m]));
  for (const f of [...projet.fenetres]) {
    const mur = murs.get(f.murId);
    if (!mur) continue;
    const c = piecesDeChaqueCote(projet, mur, f.position);
    if (!(c.gauche && c.droite && c.gauche.id !== c.droite.id)) continue;
    // on la met dans celle des deux pièces qui en a le plus besoin
    const besoin = (p: Piece) => (["chambre", "sejour"].includes(genrePiece(p.nom)) ? 2 : 1) - nbFenetres(projet, p, f.id);
    const cibles = [c.gauche, c.droite].sort((a, b) => besoin(b) - besoin(a));
    let place = false;
    for (const piece of cibles) {
      const ou = trouverMurExterieur(projet, piece, f.largeur, new Set([f.id]));
      if (ou) {
        f.murId = ou.mur.id;
        f.position = ou.position;
        corrections.push(`Fenêtre « ${f.id} » déplacée de la cloison vers le mur extérieur « ${ou.mur.id} » (${piece.nom}).`);
        place = true;
        break;
      }
    }
    if (!place) {
      projet.fenetres = projet.fenetres.filter((x) => x !== f);
      corrections.push(`Fenêtre « ${f.id} » retirée : elle était dans un mur intérieur et aucun mur extérieur n'a la place.`);
    }
  }
}

function nbFenetres(projet: Projet, piece: Piece, sauf?: string): number {
  const murs = new Map(projet.murs.map((m) => [m.id, m]));
  // une porte-fenêtre (balcon, terrasse) compte comme une fenêtre
  return [...projet.fenetres, ...projet.portes.filter((o) => /^porte-fenetre/.test(o.typeId ?? ""))].filter((f) => {
    if (f.id === sauf) return false;
    const mur = murs.get(f.murId);
    if (!mur) return false;
    const c = piecesDeChaqueCote(projet, mur, f.position);
    return c.gauche?.id === piece.id || c.droite?.id === piece.id;
  }).length;
}

/** Ouverture dans un angle, hors du mur ou sur une autre : décalée dans une partie libre du mur */
/** Portion(s) du mur bordée(s) par les mêmes pièces qu'à la position d (null si aucune pièce n'y touche) */
function portionMemesPieces(projet: Projet, mur: Mur, d: number): Intervalle[] | null {
  const L = longueurMur(mur);
  const cle = (x: number) => {
    const c = piecesDeChaqueCote(projet, mur, Math.min(Math.max(x, 0.01), L - 0.01));
    return `${c.gauche?.id ?? "-"}|${c.droite?.id ?? "-"}`;
  };
  const ref = cle(d);
  if (ref === "-|-") return null;
  const res: Intervalle[] = [];
  let debut: number | null = null;
  const pas = 0.05;
  for (let x = 0; x <= L + 1e-9; x += pas) {
    const ok = cle(x) === ref;
    if (ok && debut === null) debut = x;
    if (!ok && debut !== null) {
      res.push([debut, x - pas]);
      debut = null;
    }
  }
  if (debut !== null) res.push([debut, L]);
  return res;
}

function recalerOuvertures(projet: Projet, corrections: string[]) {
  const murs = new Map(projet.murs.map((m) => [m.id, m]));
  // les portes d'abord (elles sont prioritaires sur les fenêtres)
  const liste: { o: Ouverture; famille: "portes" | "fenetres" }[] = [
    ...projet.portes.map((o) => ({ o, famille: "portes" as const })),
    ...projet.fenetres.map((o) => ({ o, famille: "fenetres" as const })),
  ];
  const placees = new Set<string>();
  for (const { o, famille } of liste) {
    const mur = murs.get(o.murId);
    if (!mur) continue;
    // n'interdire que les ouvertures déjà validées (les autres bougeront après)
    const ignorer = new Set(liste.map((x) => x.o.id).filter((id) => !placees.has(id)));
    const tousLibres = intervallesLibres(projet, mur, ignorer, 0.1);
    // on reste dans la portion du mur qui borde les MÊMES pièces (sinon une fenêtre décalée change de pièce)
    const memes = portionMemesPieces(projet, mur, o.position);
    const libres = memes ? intersecter(tousLibres, memes) : tousLibres;
    const dedans = tousLibres.some(([a, b]) => o.position - o.largeur / 2 >= a - 0.011 && o.position + o.largeur / 2 <= b + 0.011);
    const nom = famille === "portes" ? "Porte" : "Fenêtre";
    if (!dedans) {
      const pos = placerDansIntervalles(libres, o.largeur, o.position);
      if (pos !== null) {
        corrections.push(`${nom} « ${o.id} » décalée de ${Math.round(Math.abs(pos - o.position) * 100)} cm (angle, bord du mur ou autre ouverture).`);
        o.position = pos;
      } else {
        const max = Math.max(0, ...libres.map(([a, b]) => b - a));
        const min = famille === "portes" ? 0.7 : 0.5;
        if (max >= min) {
          const l = Math.floor(max * 100) / 100;
          // le plus grand intervalle libre (pas de recherche par seuil : arrondis)
          const [a, b] = libres.reduce((m, x) => (x[1] - x[0] > m[1] - m[0] ? x : m), libres[0]);
          corrections.push(`${nom} « ${o.id} » réduite de ${Math.round(o.largeur * 100)} à ${Math.round(l * 100)} cm pour tenir dans le mur.`);
          o.largeur = l;
          o.position = r2((a + b) / 2);
          delete o.typeId; // ses dimensions ne sont plus celles du catalogue
        } else if (famille === "fenetres") {
          projet.fenetres = projet.fenetres.filter((x) => x !== o);
          corrections.push(`Fenêtre « ${o.id} » retirée : pas de place dans le mur « ${mur.id} ».`);
          continue;
        } else {
          // une porte qu'on ne peut pas placer sur son mur : essai sur un autre mur entre les mêmes pièces
          const c = piecesDeChaqueCote(projet, mur, Math.min(Math.max(o.position, 0), longueurMur(mur)));
          const autre = c.gauche && c.droite ? trouverMurEntre(projet, c.gauche, c.droite, o.largeur, new Set([o.id])) : null;
          if (autre) {
            o.murId = autre.mur.id;
            o.position = autre.position;
            corrections.push(`Porte « ${o.id} » déplacée sur le mur « ${autre.mur.id} » (pas de place sur l'ancien mur).`);
          } else continue;
        }
      }
    }
    const L = longueurMur(murs.get(o.murId)!);
    if (o.allege + o.hauteur > (murs.get(o.murId)!.hauteur ?? 2.7)) o.hauteur = r2(Math.max(0.3, murs.get(o.murId)!.hauteur - o.allege));
    o.position = Math.min(Math.max(o.position, o.largeur / 2), L - o.largeur / 2);
    placees.add(o.id);
  }
}

function trouverMurEntre(projet: Projet, p1: Piece, p2: Piece, l: number, ignorer = new Set<string>()) {
  let meilleur: { mur: Mur; position: number; libre: number } | null = null;
  for (const mur of projet.murs) {
    const portions = portionsVers(projet, mur, p1, p2);
    if (!portions.length) continue;
    for (const [a, b] of intersecter(intervallesLibres(projet, mur, ignorer), portions)) {
      if (b - a < l - 1e-6) continue;
      if (!meilleur || b - a > meilleur.libre) meilleur = { mur, position: r2((a + b) / 2), libre: b - a };
    }
  }
  return meilleur;
}

// ---------------------------------------------------------------------------
// 4-5. Fenêtres et portes manquantes
// ---------------------------------------------------------------------------

let compteur = 0;
function nouvelId(projet: Projet, prefixe: string): string {
  const pris = new Set([...projet.murs, ...projet.portes, ...projet.fenetres, ...projet.pieces, ...projet.mobilier, ...projet.dalles].map((e) => e.id));
  let id = "";
  do id = `${prefixe}-auto-${++compteur}`;
  while (pris.has(id));
  return id;
}

function ajouterFenetresManquantes(projet: Projet, corrections: string[]) {
  for (const piece of projet.pieces) {
    if (!["chambre", "sejour"].includes(genrePiece(piece.nom)) || nbFenetres(projet, piece) > 0) continue;
    const essais = genrePiece(piece.nom) === "sejour" ? ["fenetre-battante-2v-140", "fenetre-battante-2v-120"] : ["fenetre-battante-2v-120"];
    let fait = false;
    for (const id of essais) {
      const t = typeFenetre(id);
      if (!t) continue;
      const ou = trouverMurExterieur(projet, piece, t.largeur);
      if (!ou) continue;
      projet.fenetres.push({ id: nouvelId(projet, "fenetre"), murId: ou.mur.id, position: ou.position, largeur: t.largeur, hauteur: t.hauteur, allege: t.allege, materiau: t.materiau, typeId: t.id, protection: undefined });
      corrections.push(`Fenêtre ajoutée dans « ${piece.nom} » (mur « ${ou.mur.id} »).`);
      fait = true;
      break;
    }
    if (!fait) {
      const ou = trouverMurExterieur(projet, piece, 0.6);
      if (ou) {
        const l = Math.min(1.0, Math.floor(ou.libre * 100) / 100);
        projet.fenetres.push({ id: nouvelId(projet, "fenetre"), murId: ou.mur.id, position: ou.position, largeur: l, hauteur: 1.25, allege: 0.9, materiau: "aluminium", typeId: undefined, protection: undefined });
        corrections.push(`Petite fenêtre (${Math.round(l * 100)} cm) ajoutée dans « ${piece.nom} ».`);
      }
    }
  }
}

function ajouterPortesManquantes(projet: Projet, corrections: string[], departs?: string[]) {
  if (!projet.pieces.length || !projet.murs.length) return;
  const porte = (mur: Mur, position: number, typeId: string, raison: string) => {
    const t = typePorte(typeId)!;
    projet.portes.push({ id: nouvelId(projet, "porte"), murId: mur.id, position, largeur: t.largeur, hauteur: Math.min(t.hauteur, mur.hauteur), allege: 0, materiau: t.materiau, typeId: t.id, protection: undefined });
    corrections.push(raison);
  };
  // pas d'entrée : porte d'entrée dans le séjour (ou l'entrée, ou la plus grande pièce)
  const liaisons = liaisonsPieces(projet);
  if (departs && !departs.length) return; // étage sans escalier : rien à relier
  if (!departs && !liaisons.some((l) => l.b === "exterieur" && l.porteId)) {
    const ordre = [...projet.pieces].sort((a, b) => scoreEntree(b) - scoreEntree(a));
    const t = typePorte("porte-entree-pleine-90") ?? typePorte(DEFAUTS.porte)!;
    for (const p of ordre) {
      const ou = trouverMurExterieur(projet, p, t.largeur);
      if (ou) {
        porte(ou.mur, ou.position, t.id, `Porte d'entrée ajoutée dans « ${p.nom} » (aucune entrée n'existait).`);
        break;
      }
    }
  }
  // pièces inaccessibles : on les relie à une pièce accessible voisine (dégagement ou séjour de préférence)
  for (let tour = 0; tour < projet.pieces.length; tour++) {
    const acces = piecesAccessibles(projet, departs);
    const isolee = projet.pieces.find((p) => !acces.has(p.id));
    if (!isolee) return;
    const t = typePorte(DEFAUTS.porte)!;
    const voisines = projet.pieces.filter((p) => acces.has(p.id)).sort((a, b) => scorePassage(b) - scorePassage(a));
    let fait = false;
    for (const v of voisines) {
      const ou = trouverMurEntre(projet, isolee, v, t.largeur);
      if (ou) {
        porte(ou.mur, ou.position, t.id, `Porte ajoutée entre « ${isolee.nom} » et « ${v.nom} » (la pièce n'était pas accessible).`);
        fait = true;
        break;
      }
    }
    if (!fait) return;
  }
}

const scoreEntree = (p: Piece) => ({ circulation: 3, sejour: 2 } as Record<string, number>)[genrePiece(p.nom)] ?? (surfacePolygone(p.contour) > 15 ? 1 : 0);
const scorePassage = (p: Piece) => ({ circulation: 4, sejour: 3, cuisine: 1, autre: 1 } as Record<string, number>)[genrePiece(p.nom)] ?? 0;

function piecesAccessibles(projet: Projet, departs?: string[]): Set<string> {
  const liaisons = liaisonsPieces(projet);
  const vu = new Set<string>(departs ?? ["exterieur"]);
  let change = true;
  while (change) {
    change = false;
    for (const l of liaisons) {
      if (l.b === "exterieur" && (!l.porteId || departs)) continue; // un bord ouvert (ou un balcon d'étage) ne fait pas une entrée
      if (vu.has(l.a) !== vu.has(l.b)) {
        vu.add(l.a);
        vu.add(l.b);
        change = true;
      }
    }
  }
  return vu;
}

// ---------------------------------------------------------------------------
// 6. Meubles
// ---------------------------------------------------------------------------

type Candidat = { x: number; y: number; rotation: number; cout: number };

function placerMeubles(projet: Projet, corrections: string[]) {
  const ctx = contexteMeubles(projet);
  // les plus grands d'abord : ils ont le moins de solutions
  const ordre = [...projet.mobilier].sort((a, b) => aire(b) - aire(a));
  for (let passe = 0; passe < 2; passe++) {
    let rien = true;
    for (const m of ordre) {
      if (!projet.mobilier.includes(m)) continue;
      const infos = infosMeubles(projet);
      const info = infos.find((i) => i.m === m)!;
      const pbs = problemesDuMeuble(projet, info, infos, ctx);
      const erreurs = pbs.filter((p) => p.gravite === "erreur");
      const masqueFenetre = pbs.some((p) => p.code === "fenetres-libres") && info.regle.lit;
      if (!erreurs.length && !masqueFenetre) continue;
      rien = false;
      const piece = info.piece ?? pieceLaPlusProche(projet, m);
      const meilleur = chercherPlace(projet, info, piece, masqueFenetre && !erreurs.length);
      if (meilleur) {
        const avant = { x: m.x, y: m.y, r: m.rotation };
        m.x = meilleur.x;
        m.y = meilleur.y;
        m.rotation = meilleur.rotation;
        const dist = Math.hypot(avant.x - m.x, avant.y - m.y);
        const comment = dist < 0.7 && avant.r === m.rotation ? `recalage de ${Math.round(dist * 100)} cm` : `nouvelle place${piece ? ` dans « ${piece.nom} »` : ""}`;
        corrections.push(`${nomMeuble(m)} « ${m.id} » : ${comment} — motif : ${(erreurs[0] ?? pbs[0]).message.replace(/\.$/, "")}.`);
      } else if (erreurs.length && erreurs.some((e) => e.code === "meubles-pieces" || e.code === "meubles-chevauchement") && passe === 1) {
        projet.mobilier = projet.mobilier.filter((x) => x !== m);
        corrections.push(`${nomMeuble(m)} « ${m.id} » : retrait du plan, faute de place valable${piece ? ` dans « ${piece.nom} »` : ""}.`);
      }
    }
    if (rien) break;
  }
}

const aire = (m: Mobilier) => {
  const d = dimensionsMobilier(m);
  return d.largeur * d.profondeur;
};

function pieceLaPlusProche(projet: Projet, m: Mobilier): Piece | null {
  let best: Piece | null = null;
  let dmin = Infinity;
  for (const p of projet.pieces) {
    const c = centrePolygone(p.contour);
    const d = Math.hypot(c.x - m.x, c.y - m.y);
    if (d < dmin) {
      dmin = d;
      best = p;
    }
  }
  return best;
}

/**
 * Cherche une position sans aucune erreur pour un meuble :
 *   1. petits déplacements autour de la position actuelle (jusqu'à 60 cm) ;
 *   2. dos contre chaque mur de la pièce (meubles « contre un mur ») ;
 *   3. grille sur toute la pièce (tables, fauteuils...).
 * Le coût favorise la position la plus proche, sans fenêtre masquée,
 * et, pour un lit, la tête loin de la porte.
 */
function chercherPlace(projet: Projet, info: InfoMeuble, piece: Piece | null, sansAvertissement: boolean): Candidat | null {
  const m = info.m;
  const r = info.regle;
  const ctx = contexteMeubles(projet);
  const candidats: Candidat[] = [];
  const d = dimensionsMobilier(m);
  // 1. petits déplacements
  for (let dx = -0.6; dx <= 0.6001; dx += 0.05) {
    for (let dy = -0.6; dy <= 0.6001; dy += 0.05) {
      candidats.push({ x: r2(m.x + dx), y: r2(m.y + dy), rotation: m.rotation, cout: Math.hypot(dx, dy) });
    }
  }
  if (piece) {
    // 2. contre les murs de la pièce
    const n = piece.contour.length;
    const sens = surfaceSignee(piece.contour) > 0 ? 1 : -1; // +1 : contour dans le sens inverse des aiguilles d'une montre
    for (let i = 0; i < n; i++) {
      const a = piece.contour[i];
      const b = piece.contour[(i + 1) % n];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < d.largeur) continue;
      const ux = (b.x - a.x) / L;
      const uy = (b.y - a.y) / L;
      const nx = -uy * sens; // normale vers l'intérieur
      const ny = ux * sens;
      const milieu = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const murBord = projet.murs.find((w) => distancePointSegment(milieu, w.debut, w.fin) < 0.05);
      const e2 = (murBord?.epaisseur ?? 0.2) / 2;
      // dos du meuble vers le mur : le dos (local +y) doit pointer vers -n
      const rotation = Math.round(((Math.atan2(nx, -ny) * 180) / Math.PI + 720) % 360);
      const recul = e2 + 0.03 + d.profondeur / 2;
      for (let t = d.largeur / 2; t <= L - d.largeur / 2 + 1e-6; t += 0.1) {
        const x = r2(a.x + ux * t + nx * recul);
        const y = r2(a.y + uy * t + ny * recul);
        const cout = 1 + Math.hypot(x - m.x, y - m.y) * 0.5 + (r.contreMur ? 0 : 1.5);
        candidats.push({ x, y, rotation, cout });
      }
    }
    // 3. grille sur la pièce (meubles « libres »)
    if (!r.contreMur) {
      const xs = piece.contour.map((p) => p.x);
      const ys = piece.contour.map((p) => p.y);
      for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.1) {
        for (let y = Math.min(...ys); y <= Math.max(...ys); y += 0.1) {
          for (const rot of [m.rotation, m.rotation + 90]) candidats.push({ x: r2(x), y: r2(y), rotation: rot % 360, cout: 1 + Math.hypot(x - m.x, y - m.y) * 0.5 });
        }
      }
    }
  }
  candidats.sort((a, b) => a.cout - b.cout);
  const portes = projet.portes.map((p) => {
    const mur = projet.murs.find((w) => w.id === p.murId);
    return mur ? pointSurMur(mur, p.position) : null;
  }).filter(Boolean) as Point[];
  let meilleur: Candidat | null = null;
  const essai: Mobilier = { ...m };
  for (const c of candidats) {
    if (meilleur && c.cout >= meilleur.cout) break;
    essai.x = c.x;
    essai.y = c.y;
    essai.rotation = c.rotation;
    const infoEssai: InfoMeuble = { m: essai, regle: regleMeuble(essai), poly: empreinte(essai), piece: pieceAuPoint(projet, { x: c.x, y: c.y }, m.niveauId) };
    if (piece && !r.exterieur && infoEssai.piece?.id !== piece.id) continue;
    const autres = infosMeubles(projet).map((i) => (i.m === m ? infoEssai : i));
    const pbs = problemesDuMeuble(projet, infoEssai, autres, ctx);
    if (pbs.some((p) => p.gravite === "erreur")) continue;
    // ce meuble ne doit pas non plus créer d'erreur aux AUTRES meubles (dégagements)
    if (autres.some((a) => a !== infoEssai && problemesDuMeuble(projet, a, autres, ctx).some((p) => p.gravite === "erreur" && p.autres.some((x) => x.id === m.id)))) continue;
    const avert = pbs.filter((p) => p.gravite === "avertissement").length;
    if (sansAvertissement && avert) continue;
    let cout = c.cout + avert * 3;
    if (r.lit && portes.length) {
      const { profondeur: p } = dimensionsMobilier(essai);
      const a = (c.rotation * Math.PI) / 180;
      const tete = { x: c.x - Math.sin(a) * (p / 2), y: c.y + Math.cos(a) * (p / 2) }; // milieu du dos (tête de lit)
      const dPorte = Math.min(...portes.map((q) => Math.hypot(q.x - tete.x, q.y - tete.y)));
      if (dPorte < 1.5) cout += 1.5 - dPorte;
    }
    if (!meilleur || cout < meilleur.cout) meilleur = { ...c, cout };
  }
  return meilleur;
}

function surfaceSignee(points: Point[]): number {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Vérifie, corrige en code, et revérifie : ce qui reste doit être traité par l'IA (ou l'utilisateur) */
export function verifierEtCorriger(projet: Projet, options: OptionsVerification = {}) {
  const { projet: corrige, corrections } = corrigerPlan(projet, options);
  return { projet: corrige, corrections, rapport: verifierPlan(corrige, options) };
}

// petite aide exportée pour les tests
export { zonesJonction, type Intervalle };
