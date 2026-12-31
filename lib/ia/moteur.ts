/**
 * moteur.ts — LE MOTEUR IA DE L'APPLICATION
 * =========================================
 *
 * CONCEVOIR (méthode par défaut, « l'IA programme, le code dessine ») :
 *   demande ──► IA (relais de fournisseurs gratuits) ──► PROGRAMME JSON court (pièces, surfaces…)
 *           ──► vérification Zod ──► générateur en code (lib/generateur) ──► plan + mobilier
 *           ──► vérificateur et correcteur ──► rapport.
 *   L'IA n'est rappelée qu'une fois, si le programme est impossible à dessiner.
 *   Si toutes les IA sont épuisées : programme déduit du texte, sans IA.
 *
 * MODIFIER : l'IA reçoit le projet COMPACTÉ (sans discussion, cotes ni textes) et le renvoie modifié ;
 *   le correcteur passe ensuite, puis un seul tour de correction par l'IA si besoin.
 *
 * L'ancienne méthode (l'IA dessine tout le plan) reste disponible : IA_METHODE_CONCEPTION=directe.
 */

import "server-only";
import { ErreurIA } from "./erreurs";
import { appelerAvecRelais, lireJSON, type InfoIA } from "./relais";
import { REGLAGES } from "./config";
import { decrirePieces } from "./aide-retouche";
import { corrigerPlan, verifierPlan, type OptionsVerification, type Rapport } from "../verification";
import { ProjetSchema, verifierProjet, type Projet, type Selection } from "../modele/schema";
import { migrerProjet, recadrerOuvertures } from "../modele/operations";
import { genererPlan, NB_VARIANTES, ProgrammeImpossible } from "../generateur/generer";
import { concevoirSurParcelle, ParcelleTropPetite, resumeParcelle, type VarianteImplantation } from "../parcelle/implanter";
import { surParcelle } from "../parcelle/controles";
import { appliquerLogementEtage, elementsDemandes, typeDePiece } from "../generateur/programme";
import { TYPES_ANNEXE } from "../modele/schema";
import { ajusterChambres, chambresDemandees, fusionnerCuisineOuverte, normaliserProgramme, programmeDepuisTexte, ProgrammeSchema, TYPES_PIECE, type ProgrammeNormalise } from "../generateur/programme";
import {
  DEFAUTS,
  enregistrerMeublesPerso,
  epaisseurType,
  materiauStructure,
  MOBILIER,
  objetCatalogue,
  resumeCataloguePourIA,
  revetementMural,
  trouverMateriau,
  trouverSol,
  typeFenetre,
  TYPES_MURS,
  typeMur,
  typePorte,
} from "../catalogue";

export { ErreurIA } from "./erreurs";

export type DemandeIA = {
  mode: "concevoir" | "modifier"; // « L'IA conçoit » ou « Demander à l'IA » sur le plan en cours
  demande: string; // le texte tapé par l'utilisateur
  projet?: Projet; // le projet actuel (mode « modifier »)
  selection?: Selection; // l'élément sélectionné, pour comprendre « ce mur », « cette pièce »
  parcelle?: Pick<Projet, "terrain" | "regles">; // V1.8 : la parcelle saisie (« Ma parcelle ») et les règles de la commune
};

/** Ce que le vérificateur a fait après l'IA (affiché dans le « Rapport de vérification ») */
export type InfosVerification = {
  rapport: Rapport; // l'état final : contrôles réussis / à revoir
  corrections: string[]; // corrections faites automatiquement en code
  tours: number; // nombre de tours de correction demandés à l'IA
};

export type ReponseIA = {
  projet: Projet;
  message: string;
  tentatives: number;
  verification?: InfosVerification;
  ia: InfoIA | null; // l'IA qui a répondu (null : plan dessiné sans IA)
  depuisCache?: boolean;
  programme?: ProgrammeNormalise; // pour générer d'autres variantes dans le navigateur, sans IA
  variante?: number;
  nbVariantes?: number;
  retourVers?: string; // toutes les IA épuisées : heure de retour (ISO)
  appels?: number; // requêtes réellement envoyées aux IA (0 : cache ou sans IA)
  essais?: string[]; // journal du relais (« Groq (id) : delai », « OpenRouter (id) : OK en 3,2 s »…)
  dureeMs?: number; // temps total côté serveur
  implantation?: VarianteImplantation; // V1.8 : variante d'implantation retenue sur la parcelle
  variantesImplantation?: VarianteImplantation[]; // V1.8 : variantes d'implantation possibles (sans IA)
};

// ---------------------------------------------------------------------------
// Méthode « programme » : consigne courte
// ---------------------------------------------------------------------------

const MEUBLES_COURANTS = MOBILIER.filter((o) => !/monde|exterieur|bureau-pro|commerce/i.test(o.categorie)).slice(0, 70).map((o) => o.id).join(", ");

const CONSIGNE_PROGRAMME = `Tu es architecte. On te décrit une habitation en français. Tu ne dessines PAS le plan : tu renvoies seulement son PROGRAMME, en JSON, sans texte autour.
FORMAT :
{"message":"1 à 2 phrases en français","nom":"Maison T3","pieces":[{"type":"sejour","surface":28},{"type":"cuisine","surface":10},{"type":"chambre","surface":12,"meubles":["lit-160","chevet","chevet","armoire-2-portes"]},{"type":"salle-eau","surface":5},{"type":"wc"}],"voisinages":[["cuisine","sejour"]],"sejour":"sud","entree":"sud","terrain":{"largeur":15,"profondeur":20},"meuble":true,"murExterieur":"mur-parpaing-20-enduit"}
RÈGLES :
- "type" parmi : ${TYPES_PIECE.join(", ")}. Un studio = une "sejour-cuisine" + une "salle-eau". Cuisine ouverte (« salon ouvert sur la cuisine », « cuisine américaine ») = UNE seule pièce "sejour-cuisine" (surface du séjour + de la cuisine).
- "surface" en m² (ou "surfaceMin"/"surfaceMax"). Chambre 9 à 14, séjour 18 à 30, cuisine 8 à 12, salle d'eau 4 à 6, WC 1.2 à 2. "surfaceHabitable" : surface demandée en m², TOTALE (tous niveaux) sauf si l'utilisateur écrit « par niveau » ou « par étage » ("surfaceParNiveau": true). Le code ajuste les pièces et les circulations pour la respecter.
- "sejour" et "entree" : façade (sud, nord, est, ouest). "terrain" seulement s'il est donné.
- "meuble": true seulement si l'utilisateur veut un plan meublé ; "meubles" facultatif, identifiants parmi : ${MEUBLES_COURANTS}.
- "murExterieur" facultatif parmi : ${TYPES_MURS.filter((t) => t.ifc.exterieur).map((t) => t.id).join(", ")}.
- ÉTAGES (facultatif) : "niveaux" = nombre d'étages au-dessus du RDC (0 = plain-pied, 1 = R+1, 2 = R+2…, max 5). Chaque pièce peut porter "niveau" (0 = RDC, 1 = R+1…) : séjour, cuisine, WC au RDC ; chambres et salles d'eau à l'étage, de préférence superposées.
- "escalier": {"type": "escalier-demi-tournant"} parmi escalier-droit, escalier-quart-tournant, escalier-deux-quarts, escalier-demi-tournant, escalier-l-palier, escalier-balance, escalier-helicoidal (seulement si des étages).
- "toiture": {"type": "terrasse|1-pan|2-pans|4-pans|demi-croupe|pyramidale|mansarde|papillon|sheds", "couverture": "tole-bac|tole-ondulee|bac-alu|tuile-terre-cuite|tuile-beton|bardeaux|dalle|vegetalisee", "pente": 30, "accessible": false}. "terrasse": true = toiture-terrasse accessible (garde-corps posés automatiquement).
- "balcons" : nombre de balcons à l'étage ; "forme": "rectangle" ou "L" ; "eclairage": true pour placer les luminaires ; "penteTerrain" : pente du terrain en %.
- BÉNIN (climat chaud et humide) : "salon-reception" (salon de réception séparé du séjour familial), "magasin" (réserve), "boutique" (local commercial sur la rue, au RDC, avec sa propre porte), WC ou douche visiteurs ("wc" ou "salle-eau" avec "nom": "WC visiteurs"). Seulement si l'utilisateur les demande.
- "annexes" (facultatif, hors de la maison) parmi : ${TYPES_ANNEXE.join(", ")} (« véranda » = varangue, « cuisine dehors » = cuisine-exterieure). "varangue": "jardin" ou "voie" si le côté est précisé.
- N'ajoute JAMAIS de bureau ni de « pièce polyvalente » non demandés : le code agrandit le séjour et la cuisine s'il reste de la place.
- Pas de coordonnées : le code dessine les niveaux, l'escalier, les garde-corps et la toiture.`;

/** Lit et vérifie le programme renvoyé par l'IA (erreur = fournisseur suivant) */
export function validerProgramme(texte: string, demande = ""): { programme: ProgrammeNormalise; message: string } {
  const ajustes: string[] = [];
  const brut = lireJSON(texte) as Record<string, unknown>;
  const source = (brut.programme && typeof brut.programme === "object" ? { ...brut, ...(brut.programme as object) } : brut) as Record<string, unknown>;
  const lu = ProgrammeSchema.safeParse(source);
  if (!lu.success) throw new ErreurIA("reponse_invalide", `programme invalide : ${lu.error.issues[0]?.message}`);
  // V2 : ce que la demande dit clairement (R+1, toiture, balcon, pente…) complète un programme incomplet
  if (demande) {
    const t = programmeDepuisTexte(demande);
    const d = lu.data;
    if (d.niveaux === undefined && (t.niveaux ?? 0) > 0 && !d.pieces.some((x) => x.niveau)) d.niveaux = t.niveaux;
    d.toiture ??= t.toiture;
    d.escalier ??= t.escalier;
    // ce que la demande dit EXPLICITEMENT prime sur les valeurs par défaut de l'IA (« balcons: 0 », « forme: rectangle »…)
    if (t.terrasse) d.terrasse = true;
    if (t.balcons && (d.balcons ?? 0) < t.balcons) d.balcons = t.balcons;
    if (t.forme === "L") d.forme = "L";
    else d.forme ??= t.forme;
    if (t.penteTerrain !== undefined && !(d.penteTerrain && d.penteTerrain > 0)) d.penteTerrain = t.penteTerrain;
    // surface demandée : lue dans le texte (total sauf « par niveau »), elle prime sur celle de l'IA ; sans surface
    // dans la demande, il n'y a pas de cible (une surface estimée par l'IA n'est pas une « surface demandée »)
    if (t.surfaceHabitable) {
      d.surfaceHabitable = t.surfaceHabitable;
      d.surfaceParNiveau = t.surfaceParNiveau;
    } else {
      delete d.surfaceHabitable;
      delete d.surfaceParNiveau;
    }
    // V1.9 : espaces demandés dans le texte (véranda, boutique, salon de réception, guérite…) : le texte prime
    const el = elementsDemandes(demande);
    for (const x of el.pieces) {
      const deja = d.pieces.some((y) => typeDePiece(y.type) === x.type && (!x.nom || (y.nom ?? "").toLowerCase().includes("visiteur")));
      if (!deja) {
        d.pieces.push({ ...x });
        ajustes.push(`${x.nom ?? x.type.replace("-", " ")} ajouté(e) comme demandé`);
      }
    }
    if (el.annexes.length) d.annexes = [...new Set([...(d.annexes ?? []), ...el.annexes])];
    if (el.varangue) d.varangue = el.varangue;
    if (el.logementEtage && (d.niveaux ?? t.niveaux ?? 0) > 0) appliquerLogementEtage(d.pieces);
    // bureau ou « pièce polyvalente » que la demande ne cite pas : retiré (la place va au séjour et à la cuisine)
    if (!/bureau|polyvalent|etude|bibliotheque|chambre d.amis|salle de travail/.test(demande.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase())) {
      const avant = d.pieces.length;
      d.pieces = d.pieces.filter((x) => typeDePiece(x.type) !== "bureau" && !/polyvalent/i.test(x.nom ?? ""));
      if (d.pieces.length < avant) ajustes.push("bureau non demandé retiré");
    }
    // nombre de chambres écrit dans la demande (« T3 » = 2 chambres, « 4 chambres ») : imposé au programme
    const voulu = chambresDemandees(demande);
    if (voulu !== null) {
      const r = ajusterChambres(d, voulu);
      if (r.avant !== voulu) {
        d.pieces = r.programme.pieces;
        ajustes.push(`${voulu} chambre${voulu > 1 ? "s" : ""} comme demandé (l'IA en proposait ${r.avant})`);
      }
    }
  }
  // « salon ouvert sur la cuisine » : une seule pièce, sans cloison, même si l'IA les a séparés
  const { programme: brutProg, fusion } = fusionnerCuisineOuverte(lu.data, demande);
  const programme = normaliserProgramme(brutProg);
  if (programme.pieces.length < 1) throw new ErreurIA("reponse_invalide", "programme sans pièce reconnue");
  let message = typeof brut.message === "string" ? brut.message.slice(0, 500) : `Plan conçu : ${programme.pieces.length} pièces, ${Math.round(programme.surfaceTotale)} m².`;
  if (fusion) message = `${message.trim().replace(/[.!?…]?$/, ".")} Séjour et cuisine réunis en une seule pièce (cuisine ouverte demandée).`;
  if (ajustes.length) message = `${message.trim().replace(/[.!?…]?$/, ".")} ${ajustes.join(" ; ").replace(/^./, (c) => c.toUpperCase())}.`;
  return { programme, message };
}

/** Le projet produit par le générateur, au format de la réponse */
function depuisGenerateur(programme: ProgrammeNormalise, variante = 0, parcelle?: DemandeIA["parcelle"]) {
  if (parcelle && surParcelle(parcelle)) {
    // V1.8 : conception et implantation sur la vraie parcelle (en code, sans IA)
    try {
      const r = concevoirSurParcelle(programme, parcelle, variante);
      const projet = { ...r.projet, nom: programme.nom };
      return { projet, verification: { rapport: r.rapport, corrections: r.corrections, tours: 0 }, avertissements: r.avertissements, variante: r.variante, implantation: r.implantation, variantesImplantation: r.variantesImplantation };
    } catch (e) {
      if (!(e instanceof ParcelleTropPetite)) throw e;
      const err = new ErreurIA("parcelle_trop_petite", e.message);
      err.donnees = { programme: e.programme ?? programme, solutions: e.solutions };
      throw err;
    }
  }
  const r = genererPlan(programme, variante);
  const projet = { ...r.projet, nom: programme.nom };
  return { projet, verification: { rapport: r.rapport, corrections: r.corrections, tours: 0 }, avertissements: r.avertissements, variante: r.variante, implantation: undefined, variantesImplantation: undefined };
}

const heureParis = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

async function concevoirParProgramme(d: DemandeIA, utilisateur?: string): Promise<ReponseIA> {
  const debut = Date.now();
  const finAvant = debut + 200_000;
  let appels = 0;
  const essais: string[] = [];
  let ia: InfoIA | null = null;
  let depuisCache = false;
  let programme: ProgrammeNormalise;
  let message: string;
  let retourVers: string | undefined;
  // V1.8 : le résumé de la parcelle accompagne la demande (dimensions, surface, orientation, voie, zone constructible, existants)
  const resume = d.parcelle ? resumeParcelle(d.parcelle) : "";
  const contexte = resume ? `\n\nPARCELLE : ${resume}\nLe programme doit tenir dans la zone constructible (emprise au sol et nombre de niveaux maximaux compris) ; n'indique pas de terrain, il est déjà connu.` : "";
  try {
    const r = await appelerAvecRelais("conception", CONSIGNE_PROGRAMME, `DEMANDE : ${d.demande.trim()}${contexte}`, { valider: (t) => validerProgramme(t, d.demande), finAvant, utilisateur });
    ({ programme, message } = r.resultat);
    ia = r.ia;
    depuisCache = r.depuisCache;
    appels += r.appels;
    essais.push(...r.essais);
  } catch (e) {
    // Plus aucune IA disponible : on déduit le programme du texte, sans IA
    if (!(e instanceof ErreurIA) || !["tous_epuises", "cle_absente"].includes(e.code)) throw e;
    retourVers = e.retourVers;
    programme = normaliserProgramme(programmeDepuisTexte(d.demande));
    message =
      (e.code === "cle_absente" ? "Aucune IA n'est configurée sur le serveur" : `Toutes les IA gratuites sont épuisées pour le moment${retourVers ? ` (retour prévu vers ${heureParis(retourVers)}, heure de Paris)` : ""}`) +
      ` : plan dessiné directement à partir de votre texte, sans IA (${programme.pieces.length} pièces, ${Math.round(programme.surfaceTotale)} m²).`;
  }

  let tentatives = 1;
  let plan: ReturnType<typeof depuisGenerateur>;
  try {
    plan = depuisGenerateur(programme, 0, d.parcelle);
  } catch (e) {
    if (!(e instanceof ProgrammeImpossible)) throw e;
    if (!ia) throw new ErreurIA("programme_impossible", e.message);
    // un seul rappel de l'IA, avec la raison
    tentatives = 2;
    const r = await appelerAvecRelais(
      "conception",
      CONSIGNE_PROGRAMME,
      `DEMANDE : ${d.demande.trim()}${contexte}

TON PROGRAMME PRÉCÉDENT EST IMPOSSIBLE À DESSINER : ${e.message}
PROGRAMME PRÉCÉDENT : ${JSON.stringify({ pieces: programme.pieces.map((p) => ({ type: p.type, surface: Math.round(p.cible * 10) / 10 })), terrain: programme.terrain })}
Renvoie un programme corrigé.`,
      { valider: (t) => validerProgramme(t, d.demande), finAvant, cache: false },
    );
    ({ programme, message } = r.resultat);
    ia = r.ia;
    appels += r.appels;
    essais.push(...r.essais);
    try {
      plan = depuisGenerateur(programme, 0, d.parcelle);
    } catch (e2) {
      if (e2 instanceof ProgrammeImpossible) throw new ErreurIA("programme_impossible", e2.message);
      throw e2;
    }
  }
  if (plan.avertissements.length) message = `${message.trim().replace(/[.!?…]?$/, ".")} ${plan.avertissements.join(" ")}`;
  return { projet: plan.projet, message, tentatives, verification: plan.verification, ia, depuisCache, programme, variante: plan.variante, nbVariantes: NB_VARIANTES, retourVers, appels, essais, dureeMs: Date.now() - debut, implantation: plan.implantation, variantesImplantation: plan.variantesImplantation };
}

// ---------------------------------------------------------------------------
// Méthode « directe » (ancienne, désactivée par défaut) et mode « modifier »
// ---------------------------------------------------------------------------

const CONSIGNE_BASE = `Tu es le moteur de conception d'un logiciel d'architecture (BIM) francophone.
Tu reçois une demande et tu renvoies UNIQUEMENT un objet JSON de la forme :
{ "message": "<1 à 3 phrases en français expliquant ce que tu as fait>", "projet": <PROJET> }

FORMAT DE <PROJET> (toutes les dimensions en mètres, nombres décimaux) :
{
  "version": 1,
  "nom": "Maison de plain-pied",
  "statut": "brouillon",
  "niveaux": [ { "id": "niv-0", "nom": "Rez-de-chaussée", "altitude": 0, "hauteur": 2.7 } ],
  "murs": [ { "id": "mur-1", "niveauId": "niv-0", "debut": {"x":0,"y":0}, "fin": {"x":10,"y":0}, "epaisseur": 0.23, "hauteur": 2.7, "materiau": "parpaing", "typeId": "mur-parpaing-20-enduit", "revetementGauche": {"id": "mural-peinture-couleur", "couleur": "#F2EFE6"} } ],
  "portes": [ { "id": "porte-1", "murId": "mur-1", "position": 2.0, "largeur": 0.9, "hauteur": 2.15, "allege": 0, "materiau": "bois-iroko", "typeId": "porte-entree-pleine-90" } ],
  "fenetres": [ { "id": "fenetre-1", "murId": "mur-1", "position": 5.0, "largeur": 1.2, "hauteur": 1.25, "allege": 0.9, "materiau": "aluminium", "typeId": "fenetre-battante-2v-120", "protection": "aucune" } ],
  "dalles": [ { "id": "dalle-1", "niveauId": "niv-0", "contour": [{"x":-0.115,"y":-0.115},{"x":10.115,"y":-0.115},{"x":10.115,"y":8.115},{"x":-0.115,"y":8.115}], "epaisseur": 0.2, "materiau": "beton" } ],
  "pieces": [ { "id": "piece-1", "niveauId": "niv-0", "nom": "Séjour", "contour": [{"x":0,"y":0},{"x":6,"y":0},{"x":6,"y":5},{"x":0,"y":5}], "materiauSol": "sol-carrelage-60x60" } ],
  "mobilier": [ { "id": "meuble-1", "niveauId": "niv-0", "catalogueId": "canape-3-places", "x": 3.0, "y": 4.4, "rotation": 0 } ]
}

CONVENTIONS OBLIGATOIRES :
- Plan vu de dessus. X vers l'EST, Y vers le NORD. Origine (0,0) au coin sud-ouest du bâtiment.
- Un mur est le segment de son AXE (milieu de l'épaisseur), de "debut" à "fin". Les murs qui se rejoignent partagent exactement le même point d'extrémité. Un mur droit = un seul segment.
- Une porte/fenêtre appartient à un mur ("murId"). "position" = distance entre le "debut" du mur et le CENTRE de l'ouverture. L'ouverture doit tenir entièrement dans le mur : position - largeur/2 >= 0.1 et position + largeur/2 <= longueur du mur - 0.1. "allege" = hauteur du bas de l'ouverture (0 pour une porte). allege + hauteur <= hauteur du mur.
- Une pièce est un polygone fermé (au moins 3 points, sans répéter le premier point) qui suit l'axe des murs qui l'entourent. Les pièces ne se chevauchent pas. La surface d'une pièce est celle de son polygone.
- Une dalle de sol couvre toute l'emprise du bâtiment (contour extérieur des murs).
- Identifiants uniques et courts : "mur-1", "porte-1", "fenetre-1", "piece-1", "dalle-1"...
- CATALOGUE : utilise les identifiants listés plus bas (champs "typeId", "materiauSol", "revetementGauche/Droite", "catalogueId"). N'invente JAMAIS un identifiant. Avec un "typeId" de mur, mets l'épaisseur du type ; avec un "typeId" de porte/fenêtre, reprends ses dimensions.
- Matériaux (champ "materiau") : beton, parpaing, btc, laterite, brique-cuite, pierre, bois-iroko, bois-teck, bois-samba, acier, aluminium, verre, tole-bac-acier, tuile, enduit-ciment, enduit-chaux, platre.
- Faces d'un mur : "revetementDroite" = face à DROITE quand on va de "debut" vers "fin" ; "revetementGauche" = face à GAUCHE. Si tu traces le contour extérieur dans le sens inverse des aiguilles d'une montre, la face droite est l'extérieur.
- MOBILIER : "x","y" = CENTRE du meuble ; "rotation" en degrés (sens inverse des aiguilles d'une montre). À rotation 0 le DOS du meuble est au NORD (+Y) et on l'utilise face au sud. Dos contre le mur nord : 0 ; dos contre le mur sud : 180 ; dos contre le mur ouest : 90 ; dos contre le mur est : 270. Le meuble reste DANS la pièce, à 5 cm des murs (tiens compte de la demi-épaisseur des murs), sans chevaucher les autres meubles ni bloquer les portes. Lit : tête de lit contre un mur, 60 cm de passage de chaque côté si possible.
- Ne mets du mobilier QUE si l'utilisateur le demande (« meublé », « meuble la chambre », « ajoute un canapé »...). Sinon "mobilier": [] (ou garde le mobilier existant).
- Coordonnées arrondies au centimètre, de préférence sur une trame de 5 cm.

RÈGLES D'ARCHITECTURE (habitation, bon sens français) :
- Murs extérieurs : type "mur-parpaing-20-enduit" (0.23) par défaut, ou BTC / brique / pierre si demandé. Cloisons intérieures : "cloison-platre-72" (0.072) ou "cloison-parpaing-10" en pièce humide. Hauteur 2.70 par défaut.
- Sols : carrelage dans les pièces humides (cuisine, salle d'eau, WC), au choix ailleurs ; respecte les demandes (« carrelage 60×60 dans le salon » → "sol-carrelage-60x60").
- Chaque pièce est entièrement fermée par des murs (ou ouverte sur une autre pièce si demandé, ex. cuisine ouverte sur le séjour : pas de cloison entre elles).
- Porte d'entrée sur un mur extérieur (largeur 0.9 à 1.0). Portes intérieures de 0.83 pour relier les pièces ; chaque pièce doit être accessible.
- Fenêtres dans toutes les pièces de vie et chambres (largeur 1.0 à 2.4, hauteur 1.25, allège 0.9 ; baie vitrée : allège 0, hauteur 2.15). Petite fenêtre possible en salle d'eau (allège 1.5, hauteur 0.6).
- Surfaces raisonnables : chambre 9 à 14 m², séjour 20 à 40 m², salle d'eau 4 à 7 m², WC 1.5 à 2 m², dégagement pour desservir les chambres. Respecte la surface totale demandée (somme des pièces ≈ surface demandée, à ±10 %).
- Un seul niveau (plain-pied) dans cette version : utilise uniquement "niv-0".

RÈGLES DE MINUTIE (un vérificateur automatique contrôle TOUT, sois rigoureux) :
- Aucun chevauchement : pas deux murs superposés, pas deux ouvertures qui se recouvrent sur un mur (porte sur fenêtre, fenêtre sur fenêtre), au moins 10 cm de mur plein entre deux ouvertures.
- Pas d'ouverture dans un angle ni contre un mur perpendiculaire : au moins 10 cm de mur plein entre le bord de l'ouverture et la face du mur qui le croise.
- Fenêtres UNIQUEMENT dans les murs extérieurs (jamais dans une cloison entre deux pièces).
- Chaque pièce a au moins une porte (ou est ouverte sur une pièce voisine) ; toutes les pièces sont accessibles depuis la porte d'entrée ; chaque chambre et le séjour ont au moins une fenêtre ; chambre ≥ 9 m², séjour ≥ 18 m² sauf demande contraire ; salle d'eau près des chambres (par le dégagement).
- Mobilier : entièrement dans sa pièce, jamais dans un mur (tiens compte de la demi-épaisseur des murs), pas de meubles qui se chevauchent, rien dans le débattement d'une porte (carré de la largeur de la porte, côté intérieur), pas de meuble haut devant une fenêtre.
- Dégagements : 70 cm libres sur les côtés accessibles d'un lit (les deux côtés pour un lit double), 90 cm de passage entre les portes, 1 m devant un plan de travail / évier / plaques / réfrigérateur, 60 cm devant WC, douche et baignoire, 70 cm devant un lavabo et une armoire.
- Placement logique : lit tête contre un mur PLEIN (pas sous une fenêtre si possible), tête loin de la porte ; canapé face au meuble TV (ou à la table basse) ; table à manger près de la cuisine ; meubles de cuisine alignés le long des murs ; chevets de part et d'autre de la tête du lit.

SI UN PROJET ACTUEL EST FOURNI :
- Modifie-le selon la demande, en gardant les identifiants et les éléments qui ne sont pas concernés.
- Renvoie le projet COMPLET mis à jour (pas seulement les changements).
- Si un élément sélectionné est indiqué, « ce mur », « cette pièce », « ici » le désignent.

Réponds uniquement avec le JSON, sans texte autour et sans bloc de code.`;

/** Consigne complète : règles + catalogue (construit une seule fois) */
const CONSIGNE = `${CONSIGNE_BASE}\n\nCATALOGUE DISPONIBLE :\n${resumeCataloguePourIA()}`;

/**
 * Consigne des RETOUCHES : l'IA voit le projet actuel et ne renvoie QUE les changements.
 * Avant : le projet complet était renvoyé (≈ 5 000 tokens à écrire, 15 000 au total) → trop lent pour
 * le délai de 20 s et au-delà de la limite de Groq (8 000 tokens par minute). Maintenant : quelques centaines.
 */
const CONSIGNE_RETOUCHE = `Tu modifies le plan d'un logiciel d'architecture francophone. Tu reçois une DEMANDE et le PROJET ACTUEL (JSON, mètres, X vers l'est, Y vers le nord).
Renvoie UNIQUEMENT un objet JSON contenant SEULEMENT LES CHANGEMENTS :
{ "message": "<1 à 3 phrases en français>",
  "changements": {
    "ajouter": { "<famille>": [ <éléments complets avec un nouvel "id"> ] },
    "modifier": { "<famille>": [ { "id": "<id existant>", <seulement les champs qui changent> } ] },
    "supprimer": [ "<id>", ... ]
  } }
Familles : murs, portes, fenetres, dalles, pieces, mobilier, luminaires, escaliers, gardeCorps, rampes. Omets ce qui ne sert pas. Ne renvoie JAMAIS le projet complet.

RÈGLES :
- Garde les identifiants existants ; un nouvel élément prend un id unique (ex. "fenetre-12") et le "niveauId" des éléments de la même pièce (portes et fenêtres : pas de niveauId, seulement "murId").
- Mur : segment de son AXE ("debut", "fin"), "epaisseur" = celle de son "typeId". Porte/fenêtre : "murId", "position" = distance du début du mur au CENTRE de l'ouverture, "largeur", "hauteur", "allege" (0 pour une porte), "typeId" du catalogue (reprends ses dimensions). L'ouverture tient dans le mur avec 10 cm de mur plein à chaque bout et 10 cm entre deux ouvertures ; jamais dans un angle.
- Fenêtres UNIQUEMENT dans les murs extérieurs de la pièce concernée (largeur 1,0 à 2,4, hauteur 1,25, allège 0,9 ; salle d'eau : allège 1,5, hauteur 0,6). Chaque pièce reste accessible et fermée.
- Pièce : polygone "contour" sur l'axe des murs, sans chevauchement. Mobilier : "x","y" = centre, "rotation" en degrés (0 = dos au nord), dans la pièce, sans chevauchement, hors débattement des portes.
- N'invente JAMAIS un identifiant de catalogue : utilise ceux ci-dessous. Coordonnées au centimètre.
- Si un élément sélectionné est indiqué, « ce mur », « cette pièce », « ici » le désignent.
Réponds uniquement avec le JSON, sans texte autour.

CATALOGUE :
${resumeCataloguePourIA(true)}`;

/** En-tête des repères calculés en code (voir aide-retouche.ts) */
const REPERES = `REPÈRES DES PIÈCES (calculés, fiables) : pour chaque pièce, les murs qui la bordent et la portion du mur qui la touche, en « position » depuis le début du mur. Une ouverture de largeur L dans cette pièce a sa « position » (centre) entre début + L/2 + 0,1 et fin − L/2 − 0,1 de la portion. « occupé » = ouvertures existantes (bords) ; « libre » = intervalles où une NOUVELLE ouverture doit tenir entièrement (réduis sa largeur si besoin, au moins 0,6 m pour une fenêtre).`;

const FAMILLES_MODIFIABLES = ["murs", "portes", "fenetres", "dalles", "pieces", "mobilier", "luminaires", "escaliers", "gardeCorps", "rampes", "niveaux"] as const;

/**
 * Applique une réponse « changements » au projet d'origine (complet) et renvoie { message, projet }
 * au format attendu par normaliser(). Une réponse « projet complet » (ancien format) passe telle quelle.
 */
export function appliquerChangements(brut: unknown, original: Projet): unknown {
  if (!brut || typeof brut !== "object") return brut;
  const b = brut as Record<string, unknown>;
  const ch = (b.changements ?? (b.ajouter || b.modifier || b.supprimer ? b : null)) as Record<string, unknown> | null;
  if (!ch || typeof ch !== "object") return restaurer(brut, original);
  const projet = JSON.parse(JSON.stringify(original)) as Record<string, unknown>;
  const liste = (f: string) => (Array.isArray(projet[f]) ? (projet[f] as Record<string, unknown>[]) : ((projet[f] = []) as Record<string, unknown>[]));
  const famille = (f: string) => (FAMILLES_MODIFIABLES as readonly string[]).includes(f);
  // supprimer (un mur supprimé emporte ses ouvertures)
  const sup = new Set((Array.isArray(ch.supprimer) ? ch.supprimer : []).filter((x): x is string => typeof x === "string"));
  if (sup.size) {
    for (const f of FAMILLES_MODIFIABLES) projet[f] = liste(f).filter((e) => !sup.has(String(e.id)));
    for (const f of ["portes", "fenetres"]) projet[f] = liste(f).filter((e) => !sup.has(String(e.murId)));
  }
  // modifier (fusion champ par champ ; si la famille est fausse, on cherche l'id partout)
  const mod = (ch.modifier && typeof ch.modifier === "object" ? ch.modifier : {}) as Record<string, unknown>;
  for (const [f, els] of Object.entries(mod)) {
    if (!Array.isArray(els)) continue;
    for (const e of els as Record<string, unknown>[]) {
      if (!e || typeof e.id !== "string") continue;
      const cible = (famille(f) ? liste(f) : []).find((x) => x.id === e.id) ?? FAMILLES_MODIFIABLES.flatMap((g) => liste(g)).find((x) => x.id === e.id);
      if (cible) Object.assign(cible, e);
    }
  }
  // ajouter
  const ajo = (ch.ajouter && typeof ch.ajouter === "object" ? ch.ajouter : {}) as Record<string, unknown>;
  for (const [f, els] of Object.entries(ajo)) {
    if (!famille(f) || !Array.isArray(els)) continue;
    const l = liste(f);
    for (const e of els as Record<string, unknown>[]) {
      if (!e || typeof e !== "object") continue;
      if (typeof e.id !== "string" || l.some((x) => x.id === e.id)) e.id = `${f.replace(/s$/, "")}-ia-${Math.random().toString(36).slice(2, 7)}`;
      if (f !== "portes" && f !== "fenetres" && f !== "niveaux" && !e.niveauId) e.niveauId = original.niveauActif ?? original.niveaux[0]?.id;
      l.push(e);
    }
  }
  return { message: typeof b.message === "string" ? b.message : "Plan mis à jour.", projet };
}

/**
 * Petites corrections automatiques sans risque, AVANT la vérification :
 * identifiants ou niveau manquants, statut forcé à « brouillon ».
 */
function normaliser(brut: unknown): { message: string; projet: unknown } {
  const obj = (brut ?? {}) as Record<string, unknown>;
  // L'IA peut renvoyer { message, projet } ou directement le projet
  const projet = (obj.projet ?? obj) as Record<string, unknown>;
  const message = typeof obj.message === "string" ? obj.message : "Plan mis à jour.";
  if (projet && typeof projet === "object") {
    if (!Array.isArray(projet.niveaux) || projet.niveaux.length === 0) {
      projet.niveaux = [{ id: "niv-0", nom: "Rez-de-chaussée", altitude: 0, hauteur: 2.7 }];
    }
    const niveauId = (projet.niveaux as { id?: string }[])[0]?.id ?? "niv-0";
    let compteur = 0;
    for (const famille of ["murs", "portes", "fenetres", "dalles", "pieces", "mobilier"]) {
      const liste = projet[famille];
      if (!Array.isArray(liste)) continue;
      for (const el of liste as Record<string, unknown>[]) {
        if (!el.id) el.id = `${famille.slice(0, -1)}-auto-${++compteur}`;
        if (famille !== "portes" && famille !== "fenetres" && !el.niveauId) el.niveauId = niveauId;
        // supprime un point final qui répète le premier point d'un contour
        const c = el.contour as { x: number; y: number }[] | undefined;
        if (Array.isArray(c) && c.length > 3) {
          const a = c[0];
          const b = c[c.length - 1];
          if (a && b && a.x === b.x && a.y === b.y) c.pop();
        }
      }
    }
    nettoyerCatalogue(projet);
    projet.statut = "brouillon";
    projet.version = 1;
  }
  return { message, projet };
}

/**
 * Identifiants du catalogue : on corrige ce qui peut l'être sans risque
 * (anciens noms de matériaux, épaisseur d'un type de mur) et on retire
 * ce que l'IA aurait inventé (type inconnu → mur « personnalisé », meuble inconnu → retiré).
 */
function nettoyerCatalogue(projet: Record<string, unknown>) {
  const liste = (cle: string) => (Array.isArray(projet[cle]) ? (projet[cle] as Record<string, unknown>[]) : []);
  const matiere = (el: Record<string, unknown>) => {
    if (typeof el.materiau === "string") el.materiau = trouverMateriau(el.materiau)?.id ?? el.materiau;
  };
  for (const m of liste("murs")) {
    const t = typeof m.typeId === "string" ? typeMur(m.typeId) : undefined;
    if (m.typeId !== undefined && !t) delete m.typeId;
    if (t) {
      m.epaisseur = epaisseurType(t);
      m.materiau = materiauStructure(t);
    }
    matiere(m);
    for (const face of ["revetementGauche", "revetementDroite"]) {
      const r = m[face] as { id?: unknown } | null | undefined;
      if (r && (typeof r !== "object" || typeof r.id !== "string" || !revetementMural(r.id))) delete m[face];
    }
  }
  for (const [famille, trouve] of [
    ["portes", typePorte],
    ["fenetres", typeFenetre],
  ] as const) {
    for (const o of liste(famille)) {
      if (o.typeId !== undefined && (typeof o.typeId !== "string" || !trouve(o.typeId))) delete o.typeId;
      matiere(o);
    }
  }
  for (const d of liste("dalles")) matiere(d);
  for (const p of liste("pieces")) {
    const sol = typeof p.materiauSol === "string" ? trouverSol(p.materiauSol) : undefined;
    p.materiauSol = sol?.id ?? DEFAUTS.sol;
  }
  if (Array.isArray(projet.mobilier)) {
    const perso = new Set(liste("meublesPerso").map((p) => p.id));
    projet.mobilier = liste("mobilier").filter((m) => typeof m.catalogueId === "string" && (objetCatalogue(m.catalogueId) || perso.has(m.catalogueId)));
  } else {
    projet.mobilier = [];
  }
}

/** Projet allégé envoyé à l'IA : on n'envoie jamais ce dont elle n'a pas besoin */
function compacter(p: Projet, demande = "") {
  const { discussion: _d, cotes: _c, textes: _t, meublesPerso, etudeSol: _e, structure: _s, repere: _r, terrain: _te, toiture: _to, dossier: _do, luminaires, ...reste } = p;
  // les luminaires (souvent 20 à 40, posés automatiquement) ne sont envoyés que si la demande parle d'éclairage
  const lumiere = /lumi|[ée]clair|lampe|spot|applique|plafonnier|suspension|lustre|led\b/i.test(demande);
  return { ...reste, ...(lumiere ? { luminaires } : {}), meublesPerso: meublesPerso.map((m) => ({ id: m.id, nom: m.nom, largeur: m.largeur, profondeur: m.profondeur, hauteur: m.hauteur })) };
}

/** Remet dans le projet modifié ce qui n'a pas été envoyé à l'IA */
function restaurer(brut: unknown, original?: Projet): unknown {
  if (!original || !brut || typeof brut !== "object") return brut;
  const p = brut as Record<string, unknown>;
  return { ...p, discussion: original.discussion, cotes: original.cotes, textes: original.textes, meublesPerso: original.meublesPerso, etudeSol: original.etudeSol, structure: original.structure, repere: original.repere, terrain: original.terrain, toiture: original.toiture, dossier: original.dossier, luminaires: p.luminaires ?? original.luminaires };
}

export async function genererProjet(d: DemandeIA, utilisateur?: string): Promise<ReponseIA> {
  enregistrerMeublesPerso(d.projet?.meublesPerso);
  if (d.mode === "concevoir" && REGLAGES.methodeConception === "programme") return concevoirParProgramme(d, utilisateur);

  const tache = d.mode === "modifier" ? "retouche" : "conception";
  let message = `DEMANDE DE L'UTILISATEUR :\n${d.demande.trim()}\n`;
  if (d.mode === "modifier" && d.projet) {
    message += `\nPROJET ACTUEL (à modifier) :\n${JSON.stringify(compacter(d.projet, d.demande))}\n`;
    message += `\n${REPERES}\n${decrirePieces(d.projet)}\n`;
    if (d.selection) message += `\nÉLÉMENT SÉLECTIONNÉ : ${d.selection.famille} « ${d.selection.id} »\n`;
  } else {
    message += `\nConçois un nouveau projet complet à partir de zéro.\n`;
  }

  const debut = Date.now();
  const finAvant = debut + 200_000;
  let ia: InfoIA | null = null;
  // La validation (JSON + Zod + cohérence) fait partie du relais : réponse invalide = fournisseur suivant
  let dernierProjet: unknown = null;
  const valider = (texte: string) => {
    const brut = lireJSON(texte);
    const { message: explication, projet } = normaliser(d.mode === "modifier" && d.projet ? appliquerChangements(brut, d.projet) : restaurer(brut, d.projet));
    dernierProjet = projet;
    const v = verifierProjet(projet);
    if (v.ok) return { explication, projet: migrerProjet(v.projet) };
    // dernière chance : ouvertures recadrées dans leur mur
    const forme = ProjetSchema.safeParse(projet);
    if (forme.success) {
      const recadre = recadrerOuvertures(forme.data);
      const r = verifierProjet(recadre);
      if (r.ok && recadre.portes.length === forme.data.portes.length && recadre.fenetres.length === forme.data.fenetres.length) return { explication, projet: r.projet };
    }
    throw new ErreurIA("reponse_invalide", v.erreurs.slice(0, 3).join(" ; "));
  };
  let r;
  try {
    r = await appelerAvecRelais(tache, tache === "retouche" ? CONSIGNE_RETOUCHE : CONSIGNE, message, { valider, finAvant, utilisateur });
  } catch (e) {
    if (dernierProjet) console.error("[IA] dernier projet invalide reçu");
    throw e;
  }
  ia = r.ia;
  const peaufine = await peaufiner(r.resultat.projet, d, debut);
  return {
    projet: peaufine.projet,
    message: r.resultat.explication,
    tentatives: 1,
    verification: peaufine.verification,
    ia,
    depuisCache: r.depuisCache,
    appels: r.appels + peaufine.appels,
    essais: [...r.essais, ...peaufine.essais],
    dureeMs: Date.now() - debut,
  };
}

// ---------------------------------------------------------------------------
// Vérification minutieuse après l'IA
// ---------------------------------------------------------------------------

/** Les surfaces minimales sont des erreurs, sauf si l'utilisateur demande « petit », « studio »... */
export function optionsPour(demande: string, mode: DemandeIA["mode"]): OptionsVerification {
  const petit = /studio|petit|mini|compact|t1\b|chambre de [1-8]\b|[1-8] ?m²/i.test(demande);
  return { surfaces: petit || mode === "modifier" ? "avertissement" : "erreur" };
}

/** Un seul tour de correction par l'IA (économie) : le correcteur en code fait l'essentiel */
const MAX_TOURS_IA = 1;

/**
 * Après chaque plan de l'IA :
 *   1. vérification + correction automatique EN CODE (gratuit, instantané) ;
 *   2. s'il reste des erreurs : on ne renvoie à l'IA que la liste des erreurs et le projet compacté (1 tour) ;
 *   3. on garde la meilleure version (le moins d'erreurs).
 */
export async function peaufiner(projet: Projet, d: DemandeIA, debut: number): Promise<{ projet: Projet; verification: InfosVerification; appels: number; essais: string[] }> {
  const options = optionsPour(d.demande, d.mode);
  const finTotale = debut + 280_000;
  let courant = projet;
  let corrections: string[] = [];
  let meilleur: { projet: Projet; rapport: Rapport; corrections: string[] } | null = null;
  let tours = 0;
  let appels = 0;
  const essais: string[] = [];
  for (let tour = 0; tour <= MAX_TOURS_IA; tour++) {
    const c = corrigerPlan(courant, options);
    corrections = [...corrections, ...c.corrections];
    const rapport = verifierPlan(c.projet, options);
    if (!meilleur || rapport.nbErreurs < meilleur.rapport.nbErreurs) meilleur = { projet: c.projet, rapport, corrections: [...corrections] };
    if (rapport.nbErreurs === 0 || tour === MAX_TOURS_IA) break;
    if (finTotale - Date.now() < 45_000) break;
    const erreurs = rapport.problemes.filter((p) => p.gravite === "erreur").map((p) => p.message);
    const message =
      `PROJET ACTUEL (à corriger) :\n${JSON.stringify(compacter(c.projet))}\n\n${REPERES}\n${decrirePieces(c.projet)}\n\n` +
      `ERREURS DU VÉRIFICATEUR À CORRIGER :\n- ${erreurs.slice(0, 15).join("\n- ")}\n` +
      `Corrige UNIQUEMENT ces erreurs en changeant le moins de choses possible (garde les identifiants) : renvoie seulement les changements.`;
    try {
      const r = await appelerAvecRelais("retouche", CONSIGNE_RETOUCHE, message, {
        valider: (texte) => {
          const v = verifierProjet(normaliser(appliquerChangements(lireJSON(texte), c.projet)).projet);
          if (!v.ok) throw new ErreurIA("reponse_invalide", v.erreurs[0] ?? "projet invalide");
          return migrerProjet(v.projet);
        },
        finAvant: Math.min(finTotale, Date.now() + 90_000),
        cache: false,
      });
      courant = r.resultat;
      tours++;
      appels += r.appels;
      essais.push(...r.essais);
    } catch (e) {
      console.warn("[IA] tour de correction interrompu :", e instanceof Error ? e.message : e);
      break;
    }
  }
  return { projet: meilleur!.projet, verification: { rapport: meilleur!.rapport, corrections: meilleur!.corrections, tours }, appels, essais };
}

/** Traduit une erreur en message clair pour l'utilisateur */
export function messageErreur(e: unknown): { code: string; message: string; statut: number; detail?: string; retourVers?: string; donnees?: unknown } {
  const res = messageErreurSansDetail(e);
  if (e instanceof ErreurIA) {
    const detail = ["surcharge", "cle_invalide", "modele_introuvable", "tous_epuises"].includes(e.code) ? e.message : undefined;
    return { ...res, detail, retourVers: e.retourVers, donnees: e.donnees };
  }
  return res;
}

function messageErreurSansDetail(e: unknown): { code: string; message: string; statut: number } {
  if (!(e instanceof ErreurIA)) {
    console.error("[IA] erreur inattendue :", e);
    return { code: "inconnue", message: "Erreur inattendue du moteur IA. Réessayez dans un instant.", statut: 500 };
  }
  const repli = " Le mode « Je dessine » et le générateur de variantes restent disponibles sans IA.";
  switch (e.code) {
    case "cle_absente":
      return { code: e.code, statut: 503, message: "Aucune IA n'est configurée sur le serveur (aucune clé trouvée)." + repli };
    case "cle_invalide":
      return { code: e.code, statut: 503, message: "Les clés d'IA sont refusées. Vérifiez-les dans les réglages Vercel." + repli };
    case "limite_minute":
      return { code: e.code, statut: 429, message: `Trop de demandes en peu de temps. Patientez environ ${e.attenteSecondes ?? 60} secondes puis réessayez.` };
    case "quota_jour":
    case "tous_epuises": {
      const quand = e.retourVers ? ` Retour prévu vers ${heureParis(e.retourVers)} (heure de Paris).` : "";
      return { code: "tous_epuises", statut: 429, message: "Toutes les IA gratuites sont épuisées pour le moment." + quand + repli };
    }
    case "limite_utilisateur":
      return { code: e.code, statut: 429, message: `Vous avez atteint la limite quotidienne de demandes à l'IA (${e.message.match(/\d+/)?.[0] ?? "quelques dizaines"} par jour). Elle se renouvelle demain.` + repli };
    case "programme_impossible":
      return { code: e.code, statut: 422, message: `Ce programme ne peut pas être dessiné : ${e.message}` };
    case "parcelle_trop_petite":
      return { code: e.code, statut: 422, message: e.message };
    case "modele_introuvable":
      return { code: e.code, statut: 503, message: `Le modèle d'IA demandé n'est pas disponible (${e.message}). Changez-le dans lib/ia/config.ts.` };
    case "delai":
      return { code: e.code, statut: 504, message: "L'IA a mis trop de temps à répondre. Essayez une demande plus courte ou plus simple." };
    case "reponse_invalide":
      return { code: e.code, statut: 422, message: "Les IA ont proposé une réponse incohérente. Reformulez votre demande (plus simple ou plus précise) et réessayez." };
    default:
      return { code: e.code, statut: 503, message: "Les serveurs d'IA sont momentanément surchargés. Réessayez dans une minute." + repli };
  }
}
