/**
 * moteur.ts — LE MOTEUR IA DE L'APPLICATION
 * =========================================
 *
 * Il transforme une demande en français en un modèle de bâtiment JSON valide.
 *
 *   demande ──► consigne + message ──► IA ──► texte JSON
 *           ──► lecture + vérification (Zod + cohérence)
 *           ──► si invalide : on renvoie les erreurs à l'IA et on réessaie UNE fois
 *           ──► si encore invalide : petite réparation automatique, sinon erreur claire
 *
 * Ce fichier ne dépend d'aucun fournisseur : il utilise appelerIA() (fournisseur.ts).
 */

import "server-only";
import { appelerIA, DELAI_MAX_MS, ErreurIA } from "./fournisseur";
import { ProjetSchema, verifierProjet, type Projet, type Selection } from "../modele/schema";
import { migrerProjet, recadrerOuvertures } from "../modele/operations";
import {
  DEFAUTS,
  epaisseurType,
  materiauStructure,
  objetCatalogue,
  resumeCataloguePourIA,
  revetementMural,
  trouverMateriau,
  trouverSol,
  typeFenetre,
  typeMur,
  typePorte,
} from "../catalogue";

export type DemandeIA = {
  mode: "concevoir" | "modifier"; // « L'IA conçoit » ou « Demander à l'IA » sur le plan en cours
  demande: string; // le texte tapé par l'utilisateur
  projet?: Projet; // le projet actuel (mode « modifier »)
  selection?: Selection; // l'élément sélectionné, pour comprendre « ce mur », « cette pièce »
};

export type ReponseIA = { projet: Projet; message: string; tentatives: number };

// ---------------------------------------------------------------------------
// La consigne (« prompt système ») : elle explique à l'IA son rôle et le format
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

SI UN PROJET ACTUEL EST FOURNI :
- Modifie-le selon la demande, en gardant les identifiants et les éléments qui ne sont pas concernés.
- Renvoie le projet COMPLET mis à jour (pas seulement les changements).
- Si un élément sélectionné est indiqué, « ce mur », « cette pièce », « ici » le désignent.

Réponds uniquement avec le JSON, sans texte autour et sans bloc de code.`;

/** Consigne complète : règles + catalogue (construit une seule fois) */
const CONSIGNE = `${CONSIGNE_BASE}\n\nCATALOGUE DISPONIBLE :\n${resumeCataloguePourIA()}`;

// ---------------------------------------------------------------------------
// Lecture du texte renvoyé par l'IA
// ---------------------------------------------------------------------------

/** Extrait l'objet JSON du texte (enlève les éventuels ```json ... ```) */
function lireJSON(texte: string): unknown {
  let t = texte.trim();
  t = t.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const debut = t.indexOf("{");
  const fin = t.lastIndexOf("}");
  if (debut === -1 || fin <= debut) throw new Error("aucun objet JSON trouvé");
  return JSON.parse(t.slice(debut, fin + 1));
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
    projet.mobilier = liste("mobilier").filter((m) => typeof m.catalogueId === "string" && objetCatalogue(m.catalogueId));
  } else {
    projet.mobilier = [];
  }
}

// ---------------------------------------------------------------------------
// Fonction principale
// ---------------------------------------------------------------------------

export async function genererProjet(d: DemandeIA): Promise<ReponseIA> {
  // Le message envoyé à l'IA
  let message = `DEMANDE DE L'UTILISATEUR :\n${d.demande.trim()}\n`;
  if (d.mode === "modifier" && d.projet) {
    message += `\nPROJET ACTUEL (à modifier) :\n${JSON.stringify(d.projet)}\n`;
    if (d.selection) {
      message += `\nÉLÉMENT SÉLECTIONNÉ : ${d.selection.famille} « ${d.selection.id} »\n`;
    }
  } else {
    message += `\nConçois un nouveau projet complet à partir de zéro.\n`;
  }

  // Heure limite commune à toutes les tentatives (Vercel coupe la fonction à 120 s)
  const finAvant = Date.now() + DELAI_MAX_MS;
  let erreursPrecedentes: string[] = [];
  let dernierProjet: unknown = null;

  for (let tentative = 1; tentative <= 2; tentative++) {
    let texteMessage = message;
    if (tentative === 2) {
      // Deuxième essai : on montre à l'IA ce qui n'allait pas
      texteMessage +=
        `\nTA RÉPONSE PRÉCÉDENTE ÉTAIT INVALIDE. Erreurs à corriger :\n- ${erreursPrecedentes.join("\n- ")}\n` +
        `Renvoie le JSON complet corrigé, en respectant strictement le format.`;
    }

    let texte: string;
    try {
      texte = await appelerIA(CONSIGNE, texteMessage, finAvant);
    } catch (e) {
      // Plus de temps pour un 2e essai : on tente la réparation du 1er plan (plus bas)
      if (tentative === 2 && e instanceof ErreurIA && e.code === "delai" && dernierProjet) break;
      throw e;
    }

    let brut: unknown;
    try {
      brut = lireJSON(texte);
    } catch (e) {
      erreursPrecedentes = [`le texte n'est pas du JSON valide (${(e as Error).message})`];
      continue;
    }

    const { message: explication, projet } = normaliser(brut);
    dernierProjet = projet;
    const verif = verifierProjet(projet);
    if (verif.ok) return { projet: migrerProjet(verif.projet), message: explication, tentatives: tentative };
    erreursPrecedentes = verif.erreurs;
  }

  // Dernière chance : réparation automatique simple (ouvertures recadrées dans leur mur)
  const forme = ProjetSchema.safeParse(dernierProjet);
  if (forme.success) {
    const recadre = recadrerOuvertures(forme.data);
    const rienPerdu =
      recadre.portes.length === forme.data.portes.length && recadre.fenetres.length === forme.data.fenetres.length;
    const repare = verifierProjet(recadre);
    if (rienPerdu && repare.ok) {
      return {
        projet: repare.projet,
        message: "Plan généré (certaines portes ou fenêtres ont été recadrées automatiquement).",
        tentatives: 2,
      };
    }
  }

  console.error("[IA] réponse invalide après 2 tentatives :", erreursPrecedentes);
  throw new ErreurIA("reponse_invalide", erreursPrecedentes.slice(0, 3).join(" ; "));
}

/** Traduit une erreur en message clair pour l'utilisateur */
export function messageErreur(e: unknown): { code: string; message: string; statut: number; detail?: string } {
  const res = messageErreurSansDetail(e);
  // Détail technique (texte d'erreur du fournisseur, sans aucune clé) pour aider au diagnostic
  if (e instanceof ErreurIA && ["surcharge", "cle_invalide", "modele_introuvable"].includes(e.code)) {
    return { ...res, detail: e.message };
  }
  return res;
}

function messageErreurSansDetail(e: unknown): { code: string; message: string; statut: number } {
  if (!(e instanceof ErreurIA)) {
    console.error("[IA] erreur inattendue :", e);
    return { code: "inconnue", message: "Erreur inattendue du moteur IA. Réessayez dans un instant.", statut: 500 };
  }
  const repli = " Le mode « Je dessine » reste disponible.";
  switch (e.code) {
    case "cle_absente":
      return {
        code: e.code,
        statut: 503,
        message: "Le moteur IA n'est pas configuré : la clé GEMINI_API_KEY est absente du serveur." + repli,
      };
    case "cle_invalide":
      return {
        code: e.code,
        statut: 503,
        message: "La clé de l'IA est refusée. Vérifiez GEMINI_API_KEY dans les réglages Vercel." + repli,
      };
    case "limite_minute":
      return {
        code: e.code,
        statut: 429,
        message: `Trop de demandes en peu de temps (limite de l'offre gratuite). Patientez environ ${e.attenteSecondes ?? 60} secondes puis réessayez.`,
      };
    case "quota_jour":
      return {
        code: e.code,
        statut: 429,
        message:
          "Le quota gratuit de l'IA pour aujourd'hui est atteint. Il se renouvelle chaque jour (vers 9 h, heure de Paris)." +
          repli,
      };
    case "modele_introuvable":
      return {
        code: e.code,
        statut: 503,
        message: `Le modèle d'IA demandé n'est pas disponible (${e.message}). Changez MODELE_GEMINI dans lib/ia/fournisseur.ts.`,
      };
    case "delai":
      return {
        code: e.code,
        statut: 504,
        message: "L'IA a mis trop de temps à répondre. Essayez une demande plus courte ou plus simple.",
      };
    case "reponse_invalide":
      return {
        code: e.code,
        statut: 422,
        message:
          "L'IA a proposé un plan incohérent, même après une deuxième tentative. Reformulez votre demande (plus simple ou plus précise) et réessayez.",
      };
    default:
      return {
        code: e.code,
        statut: 503,
        message: "Les serveurs de l'IA sont momentanément surchargés (forte demande chez le fournisseur). Réessayez dans une minute." + repli,
      };
  }
}
