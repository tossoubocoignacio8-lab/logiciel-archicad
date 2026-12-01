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
import { recadrerOuvertures } from "../modele/operations";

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

const CONSIGNE = `Tu es le moteur de conception d'un logiciel d'architecture (BIM) francophone.
Tu reçois une demande et tu renvoies UNIQUEMENT un objet JSON de la forme :
{ "message": "<1 à 3 phrases en français expliquant ce que tu as fait>", "projet": <PROJET> }

FORMAT DE <PROJET> (toutes les dimensions en mètres, nombres décimaux) :
{
  "version": 1,
  "nom": "Maison de plain-pied",
  "statut": "brouillon",
  "niveaux": [ { "id": "niv-0", "nom": "Rez-de-chaussée", "altitude": 0, "hauteur": 2.7 } ],
  "murs": [ { "id": "mur-1", "niveauId": "niv-0", "debut": {"x":0,"y":0}, "fin": {"x":10,"y":0}, "epaisseur": 0.25, "hauteur": 2.7, "materiau": "parpaing" } ],
  "portes": [ { "id": "porte-1", "murId": "mur-1", "position": 2.0, "largeur": 0.9, "hauteur": 2.1, "allege": 0, "materiau": "bois" } ],
  "fenetres": [ { "id": "fenetre-1", "murId": "mur-1", "position": 5.0, "largeur": 1.2, "hauteur": 1.25, "allege": 0.9, "materiau": "aluminium" } ],
  "dalles": [ { "id": "dalle-1", "niveauId": "niv-0", "contour": [{"x":-0.125,"y":-0.125},{"x":10.125,"y":-0.125},{"x":10.125,"y":8.125},{"x":-0.125,"y":8.125}], "epaisseur": 0.2, "materiau": "béton" } ],
  "pieces": [ { "id": "piece-1", "niveauId": "niv-0", "nom": "Séjour", "contour": [{"x":0,"y":0},{"x":6,"y":0},{"x":6,"y":5},{"x":0,"y":5}], "materiauSol": "parquet" } ]
}

CONVENTIONS OBLIGATOIRES :
- Plan vu de dessus. X vers l'EST, Y vers le NORD. Origine (0,0) au coin sud-ouest du bâtiment.
- Un mur est le segment de son AXE (milieu de l'épaisseur), de "debut" à "fin". Les murs qui se rejoignent partagent exactement le même point d'extrémité. Un mur droit = un seul segment.
- Une porte/fenêtre appartient à un mur ("murId"). "position" = distance entre le "debut" du mur et le CENTRE de l'ouverture. L'ouverture doit tenir entièrement dans le mur : position - largeur/2 >= 0.1 et position + largeur/2 <= longueur du mur - 0.1. "allege" = hauteur du bas de l'ouverture (0 pour une porte). allege + hauteur <= hauteur du mur.
- Une pièce est un polygone fermé (au moins 3 points, sans répéter le premier point) qui suit l'axe des murs qui l'entourent. Les pièces ne se chevauchent pas. La surface d'une pièce est celle de son polygone.
- Une dalle de sol couvre toute l'emprise du bâtiment (contour extérieur des murs).
- Identifiants uniques et courts : "mur-1", "porte-1", "fenetre-1", "piece-1", "dalle-1"...
- Matériaux possibles : béton, brique, parpaing, pierre, bois, plâtre, verre, aluminium, carrelage, parquet.
- Coordonnées arrondies au centimètre, de préférence sur une trame de 5 cm.

RÈGLES D'ARCHITECTURE (habitation, bon sens français) :
- Murs extérieurs : épaisseur 0.25 à 0.30, matériau parpaing ou brique. Cloisons intérieures : épaisseur 0.10, matériau plâtre. Hauteur 2.70 par défaut.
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
    for (const famille of ["murs", "portes", "fenetres", "dalles", "pieces"]) {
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
    projet.statut = "brouillon";
    projet.version = 1;
  }
  return { message, projet };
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

  // Heure limite commune à toutes les tentatives (Vercel coupe la fonction à 60 s)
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

    const texte = await appelerIA(CONSIGNE, texteMessage, finAvant);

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
    if (verif.ok) return { projet: verif.projet, message: explication, tentatives: tentative };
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
