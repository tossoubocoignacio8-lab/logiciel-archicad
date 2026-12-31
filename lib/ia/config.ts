/**
 * config.ts — LA CONFIGURATION DES IA GRATUITES (un seul fichier à modifier)
 * ==========================================================================
 *
 * Ici se trouvent :
 *   1. les FOURNISSEURS (adresse, nom de la clé dans Vercel, limites de l'offre gratuite) ;
 *   2. les MODÈLES utilisés chez chaque fournisseur (avec des identifiants de secours) ;
 *   3. l'ORDRE DU RELAIS pour chaque tâche (conception, retouches, discussion, meubles) ;
 *   4. quelques réglages (délais, cache, limite par utilisateur).
 *
 * Les clés restent dans Vercel (variables d'environnement) : elles ne sont JAMAIS écrites ici.
 * Un fournisseur dont la clé est absente est simplement ignoré.
 *
 * ►► Changer un modèle : modifiez la liste « ids » du modèle (le premier qui existe est utilisé).
 * ►► Ajouter un fournisseur compatible OpenAI : ajoutez une entrée dans FOURNISSEURS,
 *    un ou plusieurs modèles dans MODELES, puis placez-les dans ROUTES.
 */

export type Tache = "conception" | "retouche" | "discussion" | "meuble" | "notice" | "lecture-plan";

export type Fournisseur = {
  id: string;
  nom: string; // affiché dans l'interface
  format: "openai" | "gemini";
  base: string; // adresse de l'API (remplaçable pour les tests : variable <ID>_BASE_URL)
  cle: string; // NOM de la variable d'environnement qui contient la clé
  /** Limites partagées par tous les modèles du fournisseur (offre gratuite) */
  requetesParMinute?: number;
  requetesParJour?: number;
  /** Heure (UTC) à laquelle le quota du jour se renouvelle */
  renouvellementUTC: number;
  remarque: string; // affichée sur la page « État des IA » et dans LISEZMOI
};

export type Modele = {
  cle: string; // identifiant interne court, unique
  fournisseur: string; // id du fournisseur
  nom: string; // nom lisible
  /** Identifiants possibles chez le fournisseur, par ordre de préférence (le 1er qui existe sert) */
  ids: string[];
  requetesParMinute?: number;
  requetesParJour?: number;
  tokensParMinute?: number;
  tokensParJour?: number;
  /** Requêtes simultanées autorisées (Z.ai : 1 seule → file d'attente) */
  simultanees?: number;
  /** Paramètres en plus envoyés à l'API (réflexion désactivée...). Retirés automatiquement s'ils sont refusés. */
  extra?: Record<string, unknown>;
  /** Le modèle accepte le mode « réponse JSON » (response_format) */
  json?: boolean;
  /** Délai propre à ce modèle (ms), s'il est plus court que le délai général */
  delaiMs?: number;
  /** Après UN échec (surcharge, délai, quota…), mis de côté pendant cette durée (Z.ai : réessayé une fois par heure) */
  pauseApresEchecMs?: number;
  /** Le modèle sait lire une image (lecture d'un plan importé, V1.11) */
  vision?: boolean;
};

// ============================================================================
// 1. Les fournisseurs
// ============================================================================

export const FOURNISSEURS: Fournisseur[] = [
  {
    id: "zai",
    nom: "Z.ai",
    format: "openai",
    base: "https://api.z.ai/api/paas/v4",
    cle: "ZAI_API_KEY",
    renouvellementUTC: 16, // minuit à Pékin
    remarque: "GLM-4.7-Flash gratuit ; une seule requête à la fois (file d'attente). Souvent surchargé (décembre 2026) : placé en dernier.",
  },
  {
    id: "nvidia",
    nom: "NVIDIA",
    format: "openai",
    base: "https://integrate.api.nvidia.com/v1",
    cle: "NVIDIA_API_KEY",
    requetesParMinute: 40,
    renouvellementUTC: 0,
    remarque: "40 requêtes par minute. Offre réservée aux tests et au développement : à remplacer avant un lancement public.",
  },
  {
    id: "groq",
    nom: "Groq",
    format: "openai",
    base: "https://api.groq.com/openai/v1",
    cle: "GROQ_API_KEY",
    renouvellementUTC: 0,
    remarque: "Environ 8 000 tokens par minute et 200 000 par jour, pour chaque modèle.",
  },
  {
    id: "openrouter",
    nom: "OpenRouter",
    format: "openai",
    base: "https://openrouter.ai/api/v1",
    cle: "OPENROUTER_API_KEY",
    requetesParMinute: 20,
    requetesParJour: 50,
    renouvellementUTC: 0,
    remarque: "Uniquement les modèles « :free » ; 50 requêtes par jour au total.",
  },
  {
    id: "gemini",
    nom: "Google Gemini",
    format: "gemini",
    base: "https://generativelanguage.googleapis.com/v1beta",
    cle: "GEMINI_API_KEY",
    renouvellementUTC: 8, // minuit en Californie (≈ 9 h à Paris en hiver)
    remarque: "Flash (≈ 20 requêtes/jour) et Flash-Lite (≈ 500 requêtes/jour) en offre gratuite ; le quota réel du compte est relevé dans les réponses 429 de Google. Flash souvent surchargé.",
  },
];

// ============================================================================
// 2. Les modèles
// ============================================================================

export const MODELES: Modele[] = [
  {
    cle: "zai-glm-flash",
    fournisseur: "zai",
    nom: "GLM-4.7-Flash",
    // seul modèle gratuit de Z.ai (glm-5.3-flash est payant : « insufficient balance »).
    // Réflexion désactivée ci-dessous ; essais du 19/12/2026 : « service overloaded » (429) ou aucune réponse en 30 s.
    ids: ["glm-4.7-flash", "glm-4.5-flash"],
    simultanees: 1,
    extra: { thinking: { type: "disabled" } },
    json: true,
    pauseApresEchecMs: 60 * 60_000, // saturé en permanence : essayé au plus une fois par heure tant qu'il échoue
  },
  {
    cle: "nvidia-nemotron",
    fournisseur: "nvidia",
    nom: "Nemotron 3 Ultra",
    // Remplace DeepSeek V4 (19/12/2026) : deepseek-v4-pro et deepseek-v4.1-flash sont en fin de vie (410)
    // et NVIDIA ne propose plus aucun DeepSeek. Nemotron 3 Ultra (550B) est le grand modèle ouvert équivalent ;
    // Nemotron 3.5 Lightning (30B, très rapide) sert de secours.
    ids: ["nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3.5-lightning-30b-a3b"],
    extra: { chat_template_kwargs: { thinking: false } },
  },
  {
    cle: "nvidia-kimi",
    fournisseur: "nvidia",
    nom: "Kimi",
    // présent dans le catalogue NVIDIA, mais aucun morceau de réponse en 40 s lors des essais du 19/12/2026 :
    // retiré du relais (gardé ici pour le bouton « Tester »)
    ids: ["moonshotai/kimi-k3.1-pro"],
    extra: { chat_template_kwargs: { thinking: false } },
    delaiMs: 30_000, // souvent lent : on n'attend pas plus de 30 s (même en conception)
  },
  {
    cle: "nvidia-glm",
    fournisseur: "nvidia",
    nom: "GLM-5",
    // présent dans le catalogue NVIDIA, mais aucun morceau de réponse en 40 s lors des essais du 19/12/2026 :
    // retiré du relais (gardé ici pour le bouton « Tester »)
    ids: ["z-ai/glm-5.3-flash"],
    extra: { chat_template_kwargs: { enable_thinking: false } },
  },
  {
    cle: "nvidia-qwen",
    fournisseur: "nvidia",
    nom: "Qwen",
    ids: ["qwen/qwen4-35b-a3b"], // vérifié dans le catalogue NVIDIA (décembre 2026)
  },
  {
    cle: "groq-gpt-oss",
    fournisseur: "groq",
    nom: "gpt-oss-120b",
    ids: ["openai/gpt-oss-120b"],
    requetesParMinute: 30,
    requetesParJour: 1000,
    tokensParMinute: 8000,
    tokensParJour: 200_000,
    extra: { reasoning_effort: "low" },
    json: true,
  },
  {
    cle: "groq-qwen",
    fournisseur: "groq",
    nom: "Qwen (Groq)",
    ids: ["qwen/qwen3.8-27b", "qwen/qwen3-32b"],
    requetesParMinute: 30,
    requetesParJour: 1000,
    tokensParMinute: 7000, // limite réelle d'entrée annoncée par Groq (erreur 413 du 19/12/2026)
    tokensParJour: 200_000,
    extra: { reasoning_format: "hidden" },
    json: true,
  },
  {
    cle: "openrouter-free",
    fournisseur: "openrouter",
    nom: "OpenRouter (gratuit)",
    // UNIQUEMENT des identifiants qui finissent par « :free » (vérifié dans le code)
    // vérifiés dans le catalogue OpenRouter (décembre 2026)
    ids: ["z-ai/glm-5.3:free", "nvidia/nemotron-3-ultra-550b-a55b:free", "google/gemma-4-31b-it:free"],
  },
  {
    // lecture d'images seulement (V1.11) : modèle multimodal de l'offre gratuite Groq
    cle: "groq-vision",
    fournisseur: "groq",
    nom: "Groq Llama 4 Scout (images)",
    ids: ["meta-llama/llama-4-scout-17b-16e-instruct"],
    requetesParMinute: 30,
    requetesParJour: 1000,
    json: true,
    vision: true,
  },
  {
    // lecture d'images seulement (V1.11) : modèle gratuit (:free) qui lit les images
    cle: "openrouter-vision",
    fournisseur: "openrouter",
    nom: "OpenRouter Gemma (images, gratuit)",
    ids: ["google/gemma-4-31b-it:free", "google/gemma-3-27b-it:free"],
    vision: true,
  },
  {
    cle: "gemini-flash",
    fournisseur: "gemini",
    nom: "Gemini Flash",
    ids: [process.env.GEMINI_MODEL || "gemini-flash-latest", "gemini-3.5-flash"], // 2.5 : retiré pour les nouveaux comptes
    // offre gratuite (fin 2026, relevés publiés) : 5 requêtes/minute, 20 par jour ; remplacé par le quota réel s'il est annoncé
    requetesParMinute: 5,
    requetesParJour: 20,
    json: true,
    vision: true,
  },
  {
    cle: "gemini-lite",
    fournisseur: "gemini",
    nom: "Gemini Flash-Lite",
    ids: ["gemini-flash-lite-latest", "gemini-3.5-flash-lite"], // 2.5 : retiré pour les nouveaux comptes
    // offre gratuite (fin 2026) : 15 requêtes/minute et 500 par jour (Google ne publie pas de chiffre fixe : la valeur
    // réelle du compte, lue dans la réponse 429 « quotaValue », remplace automatiquement celle-ci)
    requetesParMinute: 15,
    requetesParJour: 500,
    json: true,
    vision: true,
  },
];

// ============================================================================
// 3. L'ordre du relais pour chaque tâche
// ============================================================================

export const ROUTES: Record<Tache, string[]> = {
  // Ordre fixé d'après les essais en ligne (19/12/2026) et l'audit du 21/12/2026 :
  // - NVIDIA Qwen retiré partout (aucune réponse en 8 s, ni en 25 s) ;
  // - NVIDIA Nemotron 3 Ultra gardé seulement pour la conception, en avant-dernier (avant Z.ai).
  // Les modèles marqués « en panne » ou « trop lents » par le contrôle de santé (sante.ts) sont sautés sans attendre.
  // le programme du plan (court, demande du raisonnement)
  conception: ["groq-gpt-oss", "groq-qwen", "gemini-flash", "gemini-lite", "openrouter-free", "nvidia-nemotron", "zai-glm-flash"],
  // retouches d'un plan existant : l'IA ne renvoie que les changements
  // Groq est sauté automatiquement si le plan dépasse sa limite de tokens par minute (Gemini Flash-Lite prend alors le relais)
  retouche: ["groq-qwen", "gemini-lite", "groq-gpt-oss", "gemini-flash", "openrouter-free", "zai-glm-flash"],
  // discussion génie civil
  discussion: ["groq-qwen", "gemini-lite", "groq-gpt-oss", "openrouter-free", "zai-glm-flash"],
  // meuble sur mesure
  meuble: ["groq-qwen", "gemini-lite", "openrouter-free", "zai-glm-flash"],
  // notice descriptive du dossier de plans (un seul texte, à la demande)
  notice: ["gemini-lite", "groq-qwen", "openrouter-free", "zai-glm-flash"],
  // lecture d'un plan en image (V1.11) : uniquement des modèles qui lisent les images
  "lecture-plan": ["gemini-lite", "gemini-flash", "groq-vision", "openrouter-vision"],
};

// ============================================================================
// 4. Réglages
// ============================================================================

export const REGLAGES = {
  /**
   * Délai global par fournisseur (ms) : au-delà, on passe au suivant.
   * IA_DELAI_FOURNISSEUR_MS (tests) plafonne toutes les tâches.
   */
  delaiParTacheMs: { conception: 45_000, retouche: 20_000, discussion: 20_000, meuble: 20_000, notice: 40_000, "lecture-plan": 45_000 } as Record<Tache, number>,
  delaiMaxMs: Number(process.env.IA_DELAI_FOURNISSEUR_MS) || Infinity,
  /** Si aucun morceau de réponse n'arrive dans ce délai (streaming), on passe au suivant */
  premierMorceauMs: Number(process.env.IA_PREMIER_MORCEAU_MS) || 8_000,
  /** Échecs passagers (délai, surcharge, réponse invalide) d'affilée avant de mettre un modèle de côté */
  echecsAvantExclusion: 2,
  /** Durée d'exclusion : après un 429 ou un 402 (tout de suite), ou après 2 échecs passagers d'affilée */
  exclusionMs: 10 * 60_000,
  /** Durée d'exclusion après une clé refusée ou un modèle introuvable */
  exclusionLongueMs: 60 * 60_000,
  /** Attente maximale dans la file d'un modèle « une requête à la fois » avant de passer au suivant */
  attenteFileMs: 15_000,
  /** Durée de vie d'une réponse en cache (une demande identique ne rappelle pas l'IA) */
  cacheSecondes: 24 * 3600,
  /** Limite douce par utilisateur (adresse IP) et par jour */
  /** Au plus N requêtes IA par minute et par adresse IP, toutes routes IA confondues (lib/securite.ts) */
  limiteParMinute: 12,
  limiteParJour: { conception: 40, retouche: 60, discussion: 80, meuble: 30, notice: 20, "lecture-plan": 20 } as Record<Tache, number>,
  /** Taille maximale des réponses (tokens) */
  tokensMax: { conception: 4000, retouche: 12000, discussion: 2500, meuble: 2000, notice: 4000, "lecture-plan": 6000 } as Record<Tache, number>,
  /**
   * Budget du jour : au-delà de cette part du quota (requêtes ou tokens), un modèle passe en fin de liste pour les
   * tâches courantes (discussion, retouche, meuble, notice), pour garder Groq gpt-oss-120b et les autres pour la conception.
   */
  seuilBudget: 0.8,
  tachesEconomes: ["discussion", "retouche", "meuble", "notice", "lecture-plan"] as Tache[],
  /** Tokens d'une demande type (entrée + réponse), pour estimer la « capacité restante aujourd'hui » */
  tokensParDemande: { conception: 3500, retouche: 6000, discussion: 2500, meuble: 2500, notice: 5000, "lecture-plan": 4000 } as Record<Tache, number>,
  /** Journal de l'usage réel : nombre de jours gardés */
  joursJournal: 30,
  /** Méthode du mode « L'IA conçoit » : « programme » (l'IA programme, le code dessine) ou « directe » (ancienne méthode) */
  methodeConception: (process.env.IA_METHODE_CONCEPTION === "directe" ? "directe" : "programme") as "programme" | "directe",
};

// ============================================================================
// Petites fonctions utiles
// ============================================================================

export const fournisseurDe = (m: Modele) => FOURNISSEURS.find((f) => f.id === m.fournisseur)!;
export const modele = (cle: string) => MODELES.find((m) => m.cle === cle);

/** Adresse de l'API (les tests la remplacent par un faux serveur : ZAI_BASE_URL, GROQ_BASE_URL...) */
export const baseDe = (f: Fournisseur) => process.env[`${f.id.toUpperCase()}_BASE_URL`] || f.base;

/** La clé du fournisseur est-elle configurée ? (sans jamais lire sa valeur ailleurs que dans clients.ts) */
export const aUneCle = (f: Fournisseur) => Boolean(process.env[f.cle]);

/** Fournisseurs configurés (au moins une clé) */
export const fournisseursActifs = () => FOURNISSEURS.filter(aUneCle);
