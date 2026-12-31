/**
 * verification/verifier.ts — LE VÉRIFICATEUR DE PLAN (en code, sans IA)
 * =====================================================================
 *
 * verifierPlan(projet) passe le plan au crible et renvoie un « rapport » :
 *   - la liste des contrôles (✓ réussi / ⚠ à revoir) ;
 *   - la liste des problèmes, chacun avec les éléments concernés et un point
 *     du plan (pour zoomer dessus quand on clique).
 *
 * Il sert à trois endroits : après chaque génération de l'IA (avant de lui
 * renvoyer les erreurs), en direct dans « Je dessine » (contours rouges),
 * et dans les tests automatiques (plans volontairement faux).
 */

import { confortClimatique, type ConfortClimatique } from "../climat";
import type { Famille, Mobilier, Mur, Piece, Point, Projet } from "../modele/schema";
import { directionMur, longueurMur, pointDansPolygone, pointSurMur, surfacePolygone, centrePolygone } from "../modele/geometrie";
import { dimensionsMobilier } from "../catalogue";
import {
  centre,
  corpsMur,
  distanceAuBord,
  distancePointPoly,
  distancePointSegment,
  empreinte,
  nomMeuble,
  pieceAuPoint,
  piecesDeChaqueCote,
  pointDecale,
  polysSeCoupent,
  rectLocal,
  zonesFenetre,
  zonesJonction,
  zonesPorte,
  type Poly,
} from "./outils";
import { regleMeuble, superpositionPermise, type RegleMeuble } from "./regles";
import { niveauRDC, vueNiveau } from "../niveaux";
import { departsNiveau, verifierV2 } from "./niveaux";
import { bilanSurfaces, type BilanSurfaces } from "../surfaces";
import { regles } from "../regles";
import { bilanImplantation } from "../parcelle/controles";

export type Gravite = "erreur" | "avertissement";
export type RefElement = { famille: Famille; id: string };
export type Probleme = {
  code: CodeControle;
  gravite: Gravite;
  message: string;
  elements: RefElement[];
  point?: Point;
};

export const CONTROLES = [
  { code: "murs", libelle: "Murs sans doublon ni croisement" },
  { code: "ouvertures-mur", libelle: "Portes et fenêtres entièrement dans leur mur, loin des angles" },
  { code: "ouvertures-chevauchement", libelle: "Aucune porte ou fenêtre superposée" },
  { code: "fenetres-exterieures", libelle: "Fenêtres seulement dans les murs extérieurs" },
  { code: "meubles-pieces", libelle: "Meubles entièrement dans leur pièce, hors des murs" },
  { code: "meubles-chevauchement", libelle: "Meubles sans chevauchement" },
  { code: "portes-libres", libelle: "Ouverture des portes dégagée" },
  { code: "fenetres-libres", libelle: "Fenêtres non masquées par un meuble haut" },
  { code: "degagements", libelle: "Dégagements (lit 70 cm, cuisine 1 m, sanitaires)" },
  { code: "passages", libelle: "Passages de 90 cm entre les portes" },
  { code: "pieces-portes", libelle: "Chaque pièce a une porte" },
  { code: "pieces-fenetres", libelle: "Chambres et séjour avec une fenêtre" },
  { code: "surfaces", libelle: "Surfaces minimales (chambre 9 m², séjour 18 m²)" },
  { code: "accessibilite", libelle: "Toutes les pièces accessibles depuis l'entrée" },
  { code: "sanitaires", libelle: "Salle d'eau proche des chambres" },
  // V2
  { code: "escaliers", libelle: "Escaliers : marches, Blondel, échappée, étages desservis" },
  { code: "garde-corps", libelle: "Garde-corps partout où la chute dépasse 1 m" },
  { code: "structure", libelle: "Murs porteurs et poteaux alignés d'un niveau à l'autre" },
  { code: "pieces-eau", libelle: "Pièces d'eau superposées" },
  { code: "pentes", libelle: "Pentes : toiture, rampes, terrasses" },
  { code: "eclairage", libelle: "Un point lumineux par pièce" },
  { code: "surface-cible", libelle: "Surface habitable conforme à la demande" },
  { code: "circulations", libelle: "Circulations limitées (couloirs, paliers)" },
  // V1.8 : parcelle réelle
  { code: "implantation", libelle: "Implantation : reculs, emprise au sol, hauteur, existants" },
  { code: "assainissement", libelle: "Assainissement : distances aux limites, au bâtiment et aux puits" },
  // V1.9 : climat chaud et humide
  { code: "ventilation", libelle: "Ventilation traversante des chambres et du séjour" },
  { code: "protection-solaire", libelle: "Peu de vitrages à l'Est et à l'Ouest, protégés du soleil bas" },
  { code: "pluie", libelle: "Pluie : débords, descentes, sol surélevé" },
] as const;
export type CodeControle = (typeof CONTROLES)[number]["code"];

export type LigneControle = { code: CodeControle; libelle: string; erreurs: number; avertissements: number };
export type Rapport = {
  problemes: Probleme[];
  controles: LigneControle[];
  nbErreurs: number;
  nbAvertissements: number;
  /** Surface habitable par niveau et totale, écart à la demande, part des circulations */
  surfaces?: BilanSurfaces;
  /** V1.9 : confort climatique (ventilation, protection solaire, pluie) */
  climat?: ConfortClimatique;
};

export type OptionsVerification = {
  /** Gravité des surfaces minimales (« non » : contrôle désactivé) */
  surfaces?: Gravite | "non";
  /** Contrôle des passages de 90 cm (un peu plus coûteux) */
  passages?: boolean;
  /** (interne) pièces d'arrivée de l'escalier : départ du contrôle d'accès d'un étage */
  departs?: string[];
};

// ---------------------------------------------------------------------------
// Nature des pièces (d'après leur nom)
// ---------------------------------------------------------------------------

export type GenrePiece = "chambre" | "sejour" | "cuisine" | "sdb" | "wc" | "circulation" | "annexe" | "autre";
const sansAccent = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function genrePiece(nom: string): GenrePiece {
  const n = sansAccent(nom);
  if (/chambre|suite parentale/.test(n)) return "chambre";
  if (/sejour|salon|living|salle a manger|piece de vie|piece a vivre/.test(n)) return "sejour";
  if (/cuisine|kitchenette/.test(n)) return "cuisine";
  if (/salle d.eau|salle de bain|sdb|douche/.test(n)) return "sdb";
  if (/^wc|toilette|\bwc\b/.test(n)) return "wc";
  if (/degagement|couloir|circulation|hall|entree|palier|vestibule/.test(n)) return "circulation";
  if (/garage|terrasse|veranda|buanderie|cellier|placard|dressing|rangement|local|debarras|magasin|boutique/.test(n)) return "annexe";
  return "autre";
}

// ---------------------------------------------------------------------------
// Les liaisons entre pièces (portes et passages ouverts)
// ---------------------------------------------------------------------------

export type Liaison = { a: string; b: string | "exterieur"; porteId?: string; point: Point };

/** Toutes les liaisons : portes (pièce ↔ pièce ou extérieur) et bords de pièces sans mur */
export function liaisonsPieces(projet: Projet): Liaison[] {
  const res: Liaison[] = [];
  const murs = new Map(projet.murs.map((m) => [m.id, m]));
  for (const p of projet.portes) {
    const mur = murs.get(p.murId);
    if (!mur) continue;
    const c = piecesDeChaqueCote(projet, mur, p.position);
    const point = pointSurMur(mur, p.position);
    if (c.gauche && c.droite) {
      if (c.gauche.id !== c.droite.id) res.push({ a: c.gauche.id, b: c.droite.id, porteId: p.id, point });
    } else if (c.gauche || c.droite) res.push({ a: (c.gauche ?? c.droite)!.id, b: "exterieur", porteId: p.id, point });
  }
  // Passages ouverts : bord de pièce qu'aucun mur ne recouvre (cuisine ouverte, terrasse...)
  for (const piece of projet.pieces) {
    const n = piece.contour.length;
    const longueurs = new Map<string, { l: number; point: Point }>();
    for (let i = 0; i < n; i++) {
      const a = piece.contour[i];
      const b = piece.contour[(i + 1) % n];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 0.3) continue;
      const ux = (b.x - a.x) / L;
      const uy = (b.y - a.y) / L;
      for (let d = 0.15; d < L - 0.1; d += 0.2) {
        const p = { x: a.x + ux * d, y: a.y + uy * d };
        const couvert = projet.murs.some((m) => m.niveauId === piece.niveauId && distancePointSegment(p, m.debut, m.fin) < m.epaisseur / 2 + 0.03);
        if (couvert) continue;
        const cotes = [1, -1].map((s) => pieceAuPoint(projet, { x: p.x - uy * 0.15 * s, y: p.y + ux * 0.15 * s }, piece.niveauId));
        const autre = cotes.find((c) => c && c.id !== piece.id);
        const cle = autre ? autre.id : cotes.some((c) => c === null) ? "exterieur" : "";
        if (!cle) continue;
        const v = longueurs.get(cle) ?? { l: 0, point: p };
        v.l += 0.2;
        longueurs.set(cle, v);
      }
    }
    for (const [cle, v] of longueurs) {
      if (v.l >= 0.6) res.push({ a: piece.id, b: cle, point: v.point });
    }
  }
  return res;
}

/** Distance (en nombre de pièces traversées) depuis l'extérieur, par pièce */
function graphe(projet: Projet, liaisons: Liaison[]) {
  const voisins = new Map<string, Set<string>>();
  const ajouter = (a: string, b: string) => {
    if (!voisins.has(a)) voisins.set(a, new Set());
    voisins.get(a)!.add(b);
  };
  for (const l of liaisons) {
    ajouter(l.a, l.b);
    ajouter(l.b, l.a);
  }
  const parcours = (depart: string[], interdit = new Set<string>()) => {
    const dist = new Map<string, number>(depart.map((d) => [d, 0]));
    const file = [...depart];
    while (file.length) {
      const x = file.shift()!;
      for (const v of voisins.get(x) ?? []) {
        if (dist.has(v) || interdit.has(v)) continue;
        dist.set(v, dist.get(x)! + 1);
        file.push(v);
      }
    }
    return dist;
  };
  return { voisins, parcours };
}

// ---------------------------------------------------------------------------
// Le vérificateur
// ---------------------------------------------------------------------------

const cm = (v: number) => `${Math.round(v * 100)} cm`;

/**
 * Vérifie tout le projet : chaque niveau séparément (sa vue réduite), puis les contrôles qui
 * concernent plusieurs niveaux et les éléments V2 (escaliers, garde-corps, structure, pentes).
 */
export function verifierPlan(projet: Projet, options: OptionsVerification = {}): Rapport {
  const pb: Probleme[] = [];
  const avecElements = projet.niveaux.filter((n) => projet.murs.some((m) => m.niveauId === n.id) || projet.pieces.some((p) => p.niveauId === n.id));
  if (avecElements.length > 1) {
    const rdc = niveauRDC(projet);
    for (const n of avecElements) {
      const vue = vueNiveau(projet, n.id);
      pb.push(...verifierNiveau(vue, n.id === rdc.id ? options : { ...options, departs: departsNiveau(projet, n.id) }));
    }
  } else pb.push(...verifierNiveau(projet, options));
  pb.push(...verifierV2(projet));
  // V1.8 : implantation sur la parcelle (reculs, emprise, assainissement…)
  try {
    const bi = bilanImplantation(projet);
    if (bi) for (const x of bi.problemes) pb.push({ code: x.code, gravite: x.gravite, message: x.message, elements: [], point: x.point });
  } catch {
    /* parcelle incomplète : contrôles d'implantation ignorés */
  }
  // surfaces : écart à la surface demandée, part des circulations (conseils)
  let surfaces: BilanSurfaces | undefined;
  try {
    surfaces = bilanSurfaces(projet);
  } catch {
    surfaces = undefined;
  }
  if (surfaces && surfaces.habitable > 0) {
    const c = surfaces.cible;
    const f = (v: number) => v.toFixed(1).replace(".", ",");
    if (c && !c.dansTolerance)
      pb.push({ code: "surface-cible", gravite: "avertissement", message: `Surface habitable de ${f(surfaces.habitable)} m² pour ${f(c.attendu)} m² demandés (écart ${c.ecart > 0 ? "+" : ""}${f(c.ecart)} %, toléré de −${c.toleranceMoins} % à +${c.tolerancePlus} %).`, elements: [] });
    const nbNiv = surfaces.niveaux.length;
    // petits logements : un dégagement de 3 à 4 m² reste raisonnable même s'il dépasse la part conseillée
    if (surfaces.partCirculations > surfaces.circulationsMax + 1e-9 && surfaces.circulations > 4 * nbNiv)
      pb.push({ code: "circulations", gravite: "avertissement", message: `Circulations : ${f(surfaces.circulations)} m², soit ${f(surfaces.partCirculations)} % de la surface habitable (conseillé : ${surfaces.circulationsMax} % au plus).`, elements: [] });
  }
  // V1.9 : confort climatique (conseils, jamais bloquants)
  let climat: ConfortClimatique | undefined;
  try {
    if (projet.murs.length && projet.pieces.length) {
      climat = confortClimatique(projet);
      const sans = climat.ventilation.filter((v) => !v.traversante);
      if (sans.length)
        pb.push({ code: "ventilation", gravite: "avertissement", message: `Ventilation traversante absente : ${sans.map((v) => v.piece.nom).join(", ")} (ajoutez une ouverture sur une autre façade ou une porte à imposte).`, elements: sans.map((v) => ({ famille: "pieces" as const, id: v.piece.id })) });
      const so = climat.soleil;
      if (so.baiesTropLarges.length || so.nonProtegees.length)
        pb.push({ code: "protection-solaire", gravite: "avertissement", message: `${so.baiesTropLarges.length + so.nonProtegees.length} fenêtre(s) à l'Est ou à l'Ouest trop larges ou sans protection (brise-soleil, claustra, volets, varangue).`, elements: [...new Set([...so.baiesTropLarges, ...so.nonProtegees].map((e) => e.o.id))].map((id) => ({ famille: "fenetres" as const, id })) });
      const pl = climat.pluie;
      const manques = [
        pl.enPente && pl.debord + 1e-6 < pl.debordConseille ? `débord de toiture ${Math.round(pl.debord * 100)} cm (conseillé ${Math.round(pl.debordConseille * 100)} cm)` : "",
        !pl.descentesSuffisantes ? `${pl.descentes} descente(s) d'eaux pluviales pour ${pl.descentesConseillees} conseillées` : "",
        pl.surelevation + 1e-6 < pl.surelevationConseillee ? `sol fini à ${Math.round(pl.surelevation * 100)} cm au-dessus du terrain (conseillé ${Math.round(pl.surelevationConseillee * 100)} cm)` : "",
      ].filter(Boolean);
      if (manques.length) pb.push({ code: "pluie", gravite: "avertissement", message: `Pluie : ${manques.join(" ; ")}.`, elements: [] });
    }
  } catch {
    climat = undefined;
  }
  const controles = CONTROLES.map((c) => ({
    code: c.code,
    libelle: c.libelle,
    erreurs: pb.filter((p) => p.code === c.code && p.gravite === "erreur").length,
    avertissements: pb.filter((p) => p.code === c.code && p.gravite === "avertissement").length,
  }));
  return {
    problemes: pb,
    controles,
    nbErreurs: pb.filter((p) => p.gravite === "erreur").length,
    nbAvertissements: pb.filter((p) => p.gravite === "avertissement").length,
    surfaces,
    climat,
  };
}

/** Contrôles d'un seul niveau (murs, ouvertures, meubles, pièces, passages) */
function verifierNiveau(projet: Projet, options: OptionsVerification): Probleme[] {
  const pb: Probleme[] = [];
  const ajout = (code: CodeControle, gravite: Gravite, message: string, elements: RefElement[], point?: Point) =>
    pb.push({ code, gravite, message, elements, point });

  const murs = new Map(projet.murs.map((m) => [m.id, m]));
  verifierMurs(projet, ajout);
  verifierOuvertures(projet, murs, ajout);
  verifierMeubles(projet, murs, ajout);
  verifierPieces(projet, ajout, options);
  if (options.passages !== false) verifierPassages(projet, murs, ajout);
  return pb;
}

type Ajout = (code: CodeControle, gravite: Gravite, message: string, elements: RefElement[], point?: Point) => void;

// 1. Murs : doublons et croisements
function verifierMurs(projet: Projet, ajout: Ajout) {
  const liste = projet.murs;
  for (let i = 0; i < liste.length; i++) {
    for (let j = i + 1; j < liste.length; j++) {
      const a = liste[i];
      const b = liste[j];
      if (a.niveauId !== b.niveauId) continue;
      const u = directionMur(a);
      const v = directionMur(b);
      const La = longueurMur(a);
      const croix = u.x * v.y - u.y * v.x;
      if (Math.abs(croix) < 0.02) {
        // parallèles : même ligne et recouvrement ?
        const ecart = Math.abs(u.x * (b.debut.y - a.debut.y) - u.y * (b.debut.x - a.debut.x));
        if (ecart > Math.max(a.epaisseur, b.epaisseur) / 2) continue;
        const t1 = (b.debut.x - a.debut.x) * u.x + (b.debut.y - a.debut.y) * u.y;
        const t2 = (b.fin.x - a.debut.x) * u.x + (b.fin.y - a.debut.y) * u.y;
        const recouvrement = Math.min(La, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2));
        if (recouvrement > 0.1) {
          ajout("murs", "erreur", `Les murs « ${a.id} » et « ${b.id} » sont superposés sur ${cm(recouvrement)}.`, [
            { famille: "murs", id: a.id },
            { famille: "murs", id: b.id },
          ], pointSurMur(a, Math.max(0, Math.min(t1, t2)) + recouvrement / 2));
        }
        continue;
      }
      // croisement en X (aucun des deux ne s'arrête sur l'autre)
      const wx = b.debut.x - a.debut.x;
      const wy = b.debut.y - a.debut.y;
      const t = (wx * v.y - wy * v.x) / croix;
      const s = (wx * u.y - wy * u.x) / croix;
      const Lb = longueurMur(b);
      const ma = b.epaisseur / 2 + 0.05;
      const mb = a.epaisseur / 2 + 0.05;
      if (t > ma && t < La - ma && s > mb && s < Lb - mb) {
        ajout("murs", "avertissement", `Les murs « ${a.id} » et « ${b.id} » se croisent sans jonction : coupez-les au croisement (outil Couper, touche C).`, [
          { famille: "murs", id: a.id },
          { famille: "murs", id: b.id },
        ], pointSurMur(a, t));
      }
    }
  }
}

// 2. Portes et fenêtres
function verifierOuvertures(projet: Projet, murs: Map<string, Mur>, ajout: Ajout) {
  const toutes = [
    ...projet.portes.map((o) => ({ ...o, famille: "portes" as const, nom: "La porte" })),
    ...projet.fenetres.map((o) => ({ ...o, famille: "fenetres" as const, nom: "La fenêtre" })),
  ];
  for (const o of toutes) {
    const mur = murs.get(o.murId);
    if (!mur) continue;
    const L = longueurMur(mur);
    const d1 = o.position - o.largeur / 2;
    const d2 = o.position + o.largeur / 2;
    const ref = [{ famille: o.famille, id: o.id }];
    const point = pointSurMur(mur, Math.min(Math.max(o.position, 0), L));
    if (d1 < -0.005 || d2 > L + 0.005) {
      ajout("ouvertures-mur", "erreur", `${o.nom} « ${o.id} » dépasse du mur « ${mur.id} ».`, ref, point);
      continue;
    }
    // angles et murs perpendiculaires (marge 10 cm, tolérance 1 cm)
    const jonction = zonesJonction(projet, mur, 0.09).find(([a, b]) => d2 > a && d1 < b);
    if (jonction) {
      ajout("ouvertures-mur", "erreur", `${o.nom} « ${o.id} » est dans un angle ou contre un mur perpendiculaire (il faut au moins 10 cm de mur plein).`, ref, point);
    }
    if (o.famille === "fenetres") {
      const c = piecesDeChaqueCote(projet, mur, o.position);
      if (c.gauche && c.droite && c.gauche.id !== c.droite.id) {
        ajout("fenetres-exterieures", "erreur", `La fenêtre « ${o.id} » est dans un mur intérieur (entre « ${c.gauche.nom} » et « ${c.droite.nom} ») : une fenêtre va dans un mur extérieur.`, ref, point);
      }
    }
  }
  // chevauchements sur un même mur
  for (let i = 0; i < toutes.length; i++) {
    for (let j = i + 1; j < toutes.length; j++) {
      const a = toutes[i];
      const b = toutes[j];
      if (a.murId !== b.murId) continue;
      const ecart = Math.abs(a.position - b.position) - (a.largeur + b.largeur) / 2;
      if (ecart < 0.05) {
        const mur = murs.get(a.murId)!;
        const quoi =
          a.famille !== b.famille ? "Une porte et une fenêtre se chevauchent" : a.famille === "portes" ? "Deux portes se chevauchent" : "Deux fenêtres se chevauchent";
        ajout("ouvertures-chevauchement", "erreur", `${quoi} (« ${a.id} » et « ${b.id} », mur « ${mur.id} »).`, [
          { famille: a.famille, id: a.id },
          { famille: b.famille, id: b.id },
        ], pointSurMur(mur, (a.position + b.position) / 2));
      }
    }
  }
}

// 3. Meubles
export type InfoMeuble = { m: Mobilier; regle: RegleMeuble; poly: Poly; piece: Piece | null };

export function infosMeubles(projet: Projet): InfoMeuble[] {
  return projet.mobilier.map((m) => ({ m, regle: regleMeuble(m), poly: empreinte(m), piece: pieceAuPoint(projet, { x: m.x, y: m.y }, m.niveauId) }));
}

/** Zones de dégagement d'un meuble (repère du plan) : devant, côté gauche, côté droit */
export function zonesDegagement(m: Mobilier, r: RegleMeuble): { avant?: Poly; cotes: Poly[] } {
  const { largeur: l, profondeur: p } = dimensionsMobilier(m);
  const res: { avant?: Poly; cotes: Poly[] } = { cotes: [] };
  if (r.avant > 0) res.avant = rectLocal(m, -l / 2 + 0.02, -p / 2 - r.avant, l / 2 - 0.02, -p / 2 - 0.02);
  if (r.cotes > 0) {
    const haut = r.lit ? p / 2 - 0.5 : p / 2 - 0.02; // lit : la tête reste libre pour les chevets
    res.cotes.push(rectLocal(m, -l / 2 - r.cotes, -p / 2 + 0.02, -l / 2 - 0.02, haut));
    res.cotes.push(rectLocal(m, l / 2 + 0.02, -p / 2 + 0.02, l / 2 + r.cotes, haut));
  }
  return res;
}

/** Une zone est-elle libre (pas de mur, pas de meuble, dans le bâtiment ou dehors pour un meuble de jardin) ? */
export function zoneLibre(projet: Projet, zone: Poly, proprietaire: InfoMeuble, autres: InfoMeuble[], corps: Poly[]): boolean {
  if (corps.some((c) => polysSeCoupent(zone, c))) return false;
  if (!proprietaire.regle.exterieur && zone.some((p) => !pieceAuPoint(projet, p) && distanceAuPlusProche(projet, p) > 0.03)) return false;
  for (const a of autres) {
    if (a.m.id === proprietaire.m.id || !a.regle.obstacle) continue;
    if (a.regle.siege && proprietaire.regle.table) continue;
    if (a.regle.siege && /^bureau/.test(proprietaire.m.catalogueId)) continue;
    if (polysSeCoupent(zone, a.poly)) return false;
  }
  return true;
}

function distanceAuPlusProche(projet: Projet, p: Point): number {
  let d = Infinity;
  for (const piece of projet.pieces) d = Math.min(d, distancePointPoly(p, piece.contour));
  return d;
}

export type ProblemeMeuble = { code: CodeControle; gravite: Gravite; message: string; autres: RefElement[] };

/**
 * Tous les problèmes d'UN meuble (utilisé par le rapport et par la correction automatique,
 * qui essaie des positions jusqu'à n'en trouver aucun).
 */
export function problemesDuMeuble(projet: Projet, info: InfoMeuble, infos: InfoMeuble[], ctx: ContexteMeubles): ProblemeMeuble[] {
  const res: ProblemeMeuble[] = [];
  const { m, regle, poly } = info;
  const nom = `${nomMeuble(m)} « ${m.id} »`;
  // dans un mur
  if (!regle.mural) {
    const mur = ctx.corpsParMur.find((c) => polysSeCoupent(poly, c.poly));
    if (mur) res.push({ code: "meubles-pieces", gravite: "erreur", message: `${nom} empiète sur le mur « ${mur.id} ».`, autres: [{ famille: "murs", id: mur.id }] });
  }
  // dans sa pièce
  if (!regle.exterieur) {
    const dehors = poly.some((p) => !pieceAuPoint(projet, p, m.niveauId) && distanceAuPlusProche(projet, p) > 0.02);
    if (!info.piece) res.push({ code: "meubles-pieces", gravite: "erreur", message: `${nom} est hors de toute pièce.`, autres: [] });
    else if (dehors) res.push({ code: "meubles-pieces", gravite: "erreur", message: `${nom} dépasse de la pièce « ${info.piece.nom} ».`, autres: [] });
  } else if (poly.some((p) => pieceAuPoint(projet, p, m.niveauId)) && info.piece) {
    res.push({ code: "meubles-pieces", gravite: "avertissement", message: `${nom} est un meuble d'extérieur posé dans « ${info.piece.nom} ».`, autres: [] });
  }
  if (regle.obstacle) {
    // chevauchements
    for (const a of infos) {
      if (a.m.id === m.id || !a.regle.obstacle || superpositionPermise(regle, a.regle)) continue;
      if (polysSeCoupent(poly, a.poly)) {
        res.push({ code: "meubles-chevauchement", gravite: "erreur", message: `${nom} chevauche ${nomMeuble(a.m)} « ${a.m.id} ».`, autres: [{ famille: "mobilier", id: a.m.id }] });
      }
    }
    // portes
    for (const z of ctx.zonesPortes) {
      if (z.polys.some((zp) => polysSeCoupent(poly, zp))) {
        res.push({ code: "portes-libres", gravite: "erreur", message: `${nom} bloque l'ouverture de la porte « ${z.id} ».`, autres: [{ famille: "portes", id: z.id }] });
      }
    }
    // dégagements des AUTRES meubles (on ne se met pas devant le plan de travail d'un autre)
    for (const a of infos) {
      if (a.m.id === m.id || (regle.siege && a.regle.table) || (regle.siege && /^bureau/.test(a.m.catalogueId))) continue;
      const z = zonesDegagement(a.m, a.regle);
      if (z.avant && polysSeCoupent(poly, z.avant)) {
        res.push({ code: "degagements", gravite: "erreur", message: `${nom} encombre l'espace devant ${nomMeuble(a.m)} « ${a.m.id} ».`, autres: [{ famille: "mobilier", id: a.m.id }] });
      }
    }
  }
  // fenêtres masquées par un meuble haut
  const d = dimensionsMobilier(m);
  if (!regle.mural && d.altitude < 1) {
    for (const z of ctx.zonesFenetres) {
      if (d.altitude + d.hauteur > z.allege + 0.05 && z.polys.some((zp) => polysSeCoupent(poly, zp))) {
        res.push({ code: "fenetres-libres", gravite: "avertissement", message: `${nom} masque en partie la fenêtre « ${z.id} ».`, autres: [{ famille: "fenetres", id: z.id }] });
      }
    }
  }
  // ses propres dégagements
  if (regle.avant > 0 || regle.cotes > 0) {
    const z = zonesDegagement(m, regle);
    if (z.avant && !zoneLibre(projet, z.avant, info, infos, ctx.corps)) {
      res.push({ code: "degagements", gravite: "erreur", message: `Il faut ${cm(regle.avant)} libres devant ${nom}.`, autres: [] });
    }
    if (z.cotes.length) {
      const libres = z.cotes.filter((zc) => zoneLibre(projet, zc, info, infos, ctx.corps)).length;
      if (libres === 0) res.push({ code: "degagements", gravite: "erreur", message: `Il faut ${cm(regle.cotes)} libres sur au moins un côté de ${nom}.`, autres: [] });
      else if (libres === 1 && regle.lit && d.largeur > 1.2) {
        res.push({ code: "degagements", gravite: "avertissement", message: `Lit double « ${m.id} » : un seul côté accessible (${cm(regle.cotes)} conseillés des deux côtés).`, autres: [] });
      }
    }
  }
  return res;
}

export type ContexteMeubles = {
  corps: Poly[];
  corpsParMur: { id: string; poly: Poly }[];
  zonesPortes: { id: string; polys: Poly[] }[];
  zonesFenetres: { id: string; allege: number; polys: Poly[] }[];
};

export function contexteMeubles(projet: Projet): ContexteMeubles {
  const murs = new Map(projet.murs.map((m) => [m.id, m]));
  const corpsParMur = projet.murs.map((m) => ({ id: m.id, poly: corpsMur(m) }));
  const zonesPortes = projet.portes.flatMap((p) => {
    const mur = murs.get(p.murId);
    return mur ? [{ id: p.id, polys: zonesPorte(projet, mur, p) }] : [];
  });
  const zonesFenetres = projet.fenetres.flatMap((f) => {
    const mur = murs.get(f.murId);
    return mur ? [{ id: f.id, allege: f.allege, polys: zonesFenetre(projet, mur, f) }] : [];
  });
  return { corps: corpsParMur.map((c) => c.poly), corpsParMur, zonesPortes, zonesFenetres };
}

function verifierMeubles(projet: Projet, _murs: Map<string, Mur>, ajout: Ajout) {
  const infos = infosMeubles(projet);
  const ctx = contexteMeubles(projet);
  const dejaVu = new Set<string>();
  for (const info of infos) {
    for (const p of problemesDuMeuble(projet, info, infos, ctx)) {
      // un chevauchement entre A et B n'est signalé qu'une fois
      if (p.code === "meubles-chevauchement") {
        const cle = [info.m.id, p.autres[0]?.id].sort().join("|");
        if (dejaVu.has(cle)) continue;
        dejaVu.add(cle);
      }
      ajout(p.code, p.gravite, p.message, [{ famille: "mobilier", id: info.m.id }, ...p.autres], { x: info.m.x, y: info.m.y });
    }
  }
}

// 4. Pièces : portes, fenêtres, surfaces, accès, sanitaires
function verifierPieces(projet: Projet, ajout: Ajout, options: OptionsVerification) {
  if (!projet.pieces.length) return;
  const liaisons = liaisonsPieces(projet);
  const { voisins, parcours } = graphe(projet, liaisons);
  const murs = new Map(projet.murs.map((m) => [m.id, m]));
  const ref = (p: Piece) => [{ famille: "pieces" as const, id: p.id }];

  for (const piece of projet.pieces) {
    const genre = genrePiece(piece.nom);
    const c = centrePolygone(piece.contour);
    if (!voisins.get(piece.id)?.size) {
      ajout("pieces-portes", "erreur", `La pièce « ${piece.nom} » n'a aucune porte.`, ref(piece), c);
    }
    if (genre === "chambre" || genre === "sejour") {
      const aFenetre = [...projet.fenetres, ...projet.portes.filter((o) => /^porte-fenetre/.test(o.typeId ?? ""))].some((f) => {
        const mur = murs.get(f.murId);
        if (!mur) return false;
        const cotes = piecesDeChaqueCote(projet, mur, f.position);
        return cotes.gauche?.id === piece.id || cotes.droite?.id === piece.id;
      });
      if (!aFenetre) ajout("pieces-fenetres", "erreur", `La pièce « ${piece.nom} » n'a pas de fenêtre.`, ref(piece), c);
    }
    const surfaces = options.surfaces ?? "erreur";
    if (surfaces !== "non" && (genre === "chambre" || genre === "sejour")) {
      // un séjour ouvert sur la cuisine compte avec elle
      let s = surfacePolygone(piece.contour);
      if (genre === "sejour") {
        for (const l of liaisons) {
          if (l.porteId) continue;
          const autre = l.a === piece.id ? l.b : l.b === piece.id ? l.a : null;
          const p2 = autre && autre !== "exterieur" ? projet.pieces.find((x) => x.id === autre) : undefined;
          if (p2 && ["cuisine", "sejour"].includes(genrePiece(p2.nom))) s += surfacePolygone(p2.contour);
        }
      }
      const Rs = regles(projet).surfaces;
      const min = genre === "chambre" ? Rs.chambreMin : Rs.sejourMin;
      if (s < min - 0.05) {
        ajout("surfaces", surfaces, `« ${piece.nom} » fait ${s.toFixed(1)} m² (minimum conseillé : ${min} m²).`, ref(piece), c);
      }
    }
  }

  // accès depuis l'entrée
  const entrees = liaisons.filter((l) => l.b === "exterieur" && l.porteId);
  if (options.departs) {
    // étage ou sous-sol : on arrive par l'escalier
    if (!options.departs.length) {
      ajout("accessibilite", "erreur", "Aucun escalier n'arrive dans une pièce de ce niveau.", [], projet.pieces[0] ? centrePolygone(projet.pieces[0].contour) : undefined);
    } else {
      const dist = parcours(options.departs);
      for (const piece of projet.pieces) {
        if (!dist.has(piece.id) && voisins.get(piece.id)?.size) {
          ajout("accessibilite", "erreur", `La pièce « ${piece.nom} » n'est pas accessible depuis l'escalier.`, ref(piece), centrePolygone(piece.contour));
        }
      }
    }
  } else if (!entrees.length && projet.murs.length) {
    ajout("accessibilite", "erreur", "Aucune porte d'entrée : ajoutez une porte dans un mur extérieur.", [], undefined);
  } else if (entrees.length) {
    const dist = parcours(["exterieur"]);
    for (const piece of projet.pieces) {
      if (!dist.has(piece.id) && voisins.get(piece.id)?.size) {
        ajout("accessibilite", "erreur", `La pièce « ${piece.nom} » n'est pas accessible depuis l'entrée.`, ref(piece), centrePolygone(piece.contour));
      }
    }
  }

  // salle d'eau proche des chambres (2 pièces au plus : chambre → dégagement → salle d'eau)
  const chambres = projet.pieces.filter((p) => genrePiece(p.nom) === "chambre");
  const sdbs = projet.pieces.filter((p) => genrePiece(p.nom) === "sdb");
  if (chambres.length && sdbs.length) {
    const dist = parcours(sdbs.map((s) => s.id), new Set(["exterieur"]));
    for (const ch of chambres) {
      const d = dist.get(ch.id);
      if (d === undefined || d > 2) {
        ajout("sanitaires", "avertissement", `La chambre « ${ch.nom} » est loin de la salle d'eau.`, ref(ch), centrePolygone(ch.contour));
      }
    }
  }
}

// 5. Passages de 90 cm entre les portes d'une même pièce (grille de 5 cm)
const RAYON = 0.44; // demi-largeur de passage (90 cm, tolérance 2 cm)

/** Points d'accès d'une pièce : devant chaque porte (côté pièce) et chaque passage ouvert */
export function accesDePiece(projet: Projet, piece: Piece, liaisons = liaisonsPieces(projet), murs = new Map(projet.murs.map((m) => [m.id, m]))): Point[] {
  const acces: Point[] = [];
  for (const l of liaisons) {
    if (l.a !== piece.id && l.b !== piece.id) continue;
    if (l.porteId) {
      const porte = projet.portes.find((p) => p.id === l.porteId)!;
      const mur = murs.get(porte.murId)!;
      for (const s of [1, -1]) {
        const q = pointDecale(mur, porte.position, s * (mur.epaisseur / 2 + RAYON + 0.02));
        if (pointDansPolygone(q, piece.contour)) acces.push(q);
      }
    } else if (pointDansPolygone(l.point, piece.contour) || distanceAuBord(l.point, piece.contour) < 0.05) {
      acces.push(l.point);
    }
  }
  return acces;
}

/** Un passage de 90 cm relie-t-il tous les accès malgré ces obstacles (meubles) ? Vrai aussi si les murs seuls le bloquent déjà. */
export function passageLibre(projet: Projet, piece: Piece, acces: Point[], meubles: Poly[]): boolean {
  if (acces.length < 2 || !meubles.length) return true;
  let cache = PASSAGES_MURS.get(projet);
  if (!cache) PASSAGES_MURS.set(projet, (cache = { corps: projet.murs.map((m) => corpsMur(m, 0)), murs: new Map() }));
  if (connexe(piece, acces, [...cache.corps, ...meubles])) return true;
  // les murs seuls bloquent-ils déjà ? (mémorisé : le générateur essaie de nombreuses positions dans la même pièce)
  const cle = `${piece.contour.map((q) => `${q.x},${q.y}`).join(";")}|${acces.map((a) => `${a.x},${a.y}`).join(";")}`;
  let seuls = cache.murs.get(cle);
  if (seuls === undefined) cache.murs.set(cle, (seuls = connexe(piece, acces, cache.corps)));
  return !seuls;
}
const PASSAGES_MURS = new WeakMap<Projet, { corps: Poly[]; murs: Map<string, boolean> }>();

function verifierPassages(projet: Projet, murs: Map<string, Mur>, ajout: Ajout) {
  const liaisons = liaisonsPieces(projet);
  const infos = infosMeubles(projet).filter((i) => i.regle.obstacle);
  const corps = projet.murs.map((m) => corpsMur(m, 0));
  for (const piece of projet.pieces) {
    const acces = accesDePiece(projet, piece, liaisons, murs);
    if (acces.length < 2) continue;
    const meubles = infos.filter((i) => i.piece?.id === piece.id).map((i) => i.poly);
    if (!meubles.length) continue; // pièce vide : rien ne peut bloquer le passage
    const avec = connexe(piece, acces, [...corps, ...meubles]);
    if (avec) continue;
    const sans = connexe(piece, acces, corps);
    if (sans) {
      ajout("passages", "erreur", `Dans « ${piece.nom} », les meubles empêchent un passage de 90 cm entre les portes.`, [{ famille: "pieces", id: piece.id }], centre(piece.contour));
    }
  }
}

const MASQUES = new Map<string, Uint8Array>();

/** Tous les points d'accès sont-ils reliés par un chemin assez large ? */
function connexe(piece: Piece, acces: Point[], obstacles: Poly[]): boolean {
  const pas = 0.05;
  const xs = piece.contour.map((p) => p.x);
  const ys = piece.contour.map((p) => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const nx = Math.ceil((Math.max(...xs) - x0) / pas) + 1;
  const ny = Math.ceil((Math.max(...ys) - y0) / pas) + 1;
  if (nx * ny > 200_000) return true; // pièce immense : on ne vérifie pas
  const proches = obstacles.filter((o) => o.some((p) => p.x > x0 - 1 && p.x < x0 + nx * pas + 1 && p.y > y0 - 1 && p.y < y0 + ny * pas + 1));
  // masque de la pièce : calculé une fois par contour (le générateur teste de nombreuses positions de meubles)
  const cle = piece.contour.map((q) => `${q.x},${q.y}`).join(";");
  let masque = MASQUES.get(cle);
  if (!masque) {
    masque = new Uint8Array(nx * ny);
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        if (pointDansPolygone({ x: x0 + i * pas, y: y0 + j * pas }, piece.contour)) masque[j * nx + i] = 1;
      }
    }
    if (MASQUES.size > 200) MASQUES.clear();
    MASQUES.set(cle, masque);
  }
  const libre = masque.slice();
  // V1.10 : chaque obstacle ne teste que les cases de son rectangle englobant élargi du rayon (même résultat,
  // beaucoup plus rapide quand le générateur essaie de nombreuses positions de meubles)
  for (const o of proches) {
    const oxs = o.map((q) => q.x);
    const oys = o.map((q) => q.y);
    const i0 = Math.max(0, Math.floor((Math.min(...oxs) - RAYON - x0) / pas));
    const i1 = Math.min(nx - 1, Math.ceil((Math.max(...oxs) + RAYON - x0) / pas));
    const j0 = Math.max(0, Math.floor((Math.min(...oys) - RAYON - y0) / pas));
    const j1 = Math.min(ny - 1, Math.ceil((Math.max(...oys) + RAYON - y0) / pas));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * nx + i;
        if (libre[k] && distancePointPoly({ x: x0 + i * pas, y: y0 + j * pas }, o) < RAYON) libre[k] = 0;
      }
    }
  }
  const departs = acces.map((a) => {
    const res: number[] = [];
    const ia = Math.max(0, Math.floor((a.x - 0.35 - x0) / pas)), ib = Math.min(nx - 1, Math.ceil((a.x + 0.35 - x0) / pas));
    const ja = Math.max(0, Math.floor((a.y - 0.35 - y0) / pas)), jb = Math.min(ny - 1, Math.ceil((a.y + 0.35 - y0) / pas));
    for (let j = ja; j <= jb; j++) for (let i = ia; i <= ib; i++) {
      if (libre[j * nx + i] && Math.hypot(x0 + i * pas - a.x, y0 + j * pas - a.y) < 0.35) res.push(j * nx + i);
    }
    return res;
  });
  if (departs.some((d) => d.length === 0)) return false;
  const vu = new Uint8Array(nx * ny);
  const file = [...departs[0]];
  for (const k of file) vu[k] = 1;
  while (file.length) {
    const k = file.pop()!;
    const i = k % nx;
    const j = (k - i) / nx;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di;
      const b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
      const q = b * nx + a;
      if (!vu[q] && libre[q]) {
        vu[q] = 1;
        file.push(q);
      }
    }
  }
  return departs.every((d) => d.some((k) => vu[k]));
}
