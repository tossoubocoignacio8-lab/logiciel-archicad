/**
 * erreurs.ts — les erreurs du moteur IA, avec un code simple que l'interface sait expliquer
 */

export type CodeErreurIA =
  | "cle_absente" // aucune clé configurée sur le serveur
  | "cle_invalide" // la clé est refusée
  | "limite_minute" // trop de requêtes en peu de temps
  | "quota_jour" // quota gratuit du jour épuisé
  | "credit" // 402 : crédit épuisé chez le fournisseur
  | "modele_introuvable" // le nom du modèle n'existe pas (ou plus)
  | "surcharge" // service indisponible / surchargé / réseau
  | "delai" // l'IA a mis trop de temps
  | "reponse_invalide" // la réponse n'est pas du JSON valide (après vérification Zod)
  | "tous_epuises" // aucun fournisseur disponible pour le moment
  | "limite_utilisateur" // limite douce par utilisateur atteinte
  | "programme_impossible" // le programme ne peut pas être dessiné
  | "parcelle_trop_petite"; // V1.8 : la parcelle est trop petite pour le programme (solutions jointes)

export class ErreurIA extends Error {
  constructor(
    public code: CodeErreurIA,
    message: string,
    public attenteSecondes?: number, // « limite_minute » : combien de temps patienter
    public reessayable = false, // surcharge passagère : on peut réessayer
    public retourVers?: string, // « tous_epuises » : heure approximative de retour (ISO)
  ) {
    super(message);
  }
  /** Quota réel annoncé par le fournisseur dans sa réponse 429 (Gemini : « quotaValue ») */
  quotaAnnonce?: { parJour: boolean; valeur: number };
  /** « parcelle_trop_petite » : programme retenu et solutions vérifiées (renvoyés à l'interface) */
  donnees?: unknown;
}
