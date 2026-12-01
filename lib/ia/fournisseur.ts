/**
 * fournisseur.ts — LE SEUL FICHIER QUI PARLE AU SERVICE D'IA
 * ==========================================================
 *
 * Ce fichier est utilisé UNIQUEMENT côté serveur (route /api/ia).
 * La clé secrète n'est jamais envoyée au navigateur.
 *
 * ►► POUR CHANGER DE FOURNISSEUR D'IA, MODIFIEZ SEULEMENT CE FICHIER :
 *
 *    - Gemini (Google, offre gratuite)  : FOURNISSEUR = "gemini"  + clé GEMINI_API_KEY dans Vercel
 *    - Claude (Anthropic, payant)       : FOURNISSEUR = "claude"  + clé ANTHROPIC_API_KEY dans Vercel
 *
 * Le reste de l'application ne voit qu'une fonction : appelerIA(consigne, message),
 * qui renvoie le texte produit par l'IA (ici : du JSON).
 */

import "server-only"; // sécurité : provoque une erreur si ce fichier est importé dans le navigateur

// ============================================================================
// RÉGLAGES — à modifier ici
// ============================================================================

/** Quel fournisseur utiliser : "gemini" ou "claude" */
const FOURNISSEUR: "gemini" | "claude" = "gemini";

/**
 * Nom du modèle Gemini. « gemini-flash-latest » désigne toujours la dernière
 * version « Flash » (rapide, disponible dans l'offre gratuite de Google AI Studio).
 * Pour figer une version précise, écrivez par exemple "gemini-2.5-flash".
 * (On peut aussi le changer sans toucher au code avec la variable GEMINI_MODEL dans Vercel.)
 */
const MODELE_GEMINI = process.env.GEMINI_MODEL || "gemini-flash-latest";

/** Nom du modèle Claude (utilisé seulement si FOURNISSEUR = "claude") */
const MODELE_CLAUDE = "claude-opus-5-5";

/** Temps maximum laissé à l'IA pour répondre (millisecondes) */
const DELAI_MAX_MS = 55_000;

// ============================================================================
// Les erreurs possibles, avec un code simple que l'interface sait expliquer
// ============================================================================

export type CodeErreurIA =
  | "cle_absente" // aucune clé configurée sur le serveur
  | "cle_invalide" // la clé est refusée
  | "limite_minute" // trop de requêtes en peu de temps
  | "quota_jour" // quota gratuit du jour épuisé
  | "modele_introuvable" // le nom du modèle n'existe pas (ou plus)
  | "surcharge" // service indisponible / surchargé / réseau
  | "delai" // l'IA a mis trop de temps
  | "reponse_invalide"; // la réponse n'est pas un plan valide

export class ErreurIA extends Error {
  constructor(
    public code: CodeErreurIA,
    message: string,
    public attenteSecondes?: number, // pour « limite_minute » : combien de temps patienter
  ) {
    super(message);
  }
}

/** Nom lisible du fournisseur et du modèle (affiché dans l'interface) */
export function descriptionFournisseur(): string {
  return FOURNISSEUR === "gemini" ? `Google Gemini (${MODELE_GEMINI})` : `Anthropic Claude (${MODELE_CLAUDE})`;
}

/** Fonction principale : envoie une consigne + un message, renvoie le texte de l'IA */
export async function appelerIA(consigne: string, message: string): Promise<string> {
  return FOURNISSEUR === "gemini" ? appelerGemini(consigne, message) : appelerClaude(consigne, message);
}

// ============================================================================
// GOOGLE GEMINI (API REST « generateContent »)
// ============================================================================

async function appelerGemini(consigne: string, message: string): Promise<string> {
  const cle = process.env.GEMINI_API_KEY;
  if (!cle) throw new ErreurIA("cle_absente", "Clé GEMINI_API_KEY absente");

  // L'adresse peut être remplacée pour les tests automatiques (GEMINI_BASE_URL)
  const base = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta";
  const url = `${base}/models/${encodeURIComponent(MODELE_GEMINI)}:generateContent`;

  let reponse: Response;
  try {
    reponse = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": cle },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: consigne }] },
        contents: [{ role: "user", parts: [{ text: message }] }],
        generationConfig: {
          responseMimeType: "application/json", // on demande du JSON pur
          temperature: 0.4,
          maxOutputTokens: 32768,
        },
      }),
      signal: AbortSignal.timeout(DELAI_MAX_MS),
    });
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new ErreurIA("delai", "Délai dépassé");
    }
    throw new ErreurIA("surcharge", "Service Gemini injoignable");
  }

  const corps = await reponse.text();

  if (!reponse.ok) {
    // Les erreurs Google sont du JSON : { error: { code, message, status, details } }
    const texte = corps.toLowerCase();
    let detailGoogle = "";
    try {
      detailGoogle = String(JSON.parse(corps)?.error?.message ?? "").slice(0, 300);
    } catch {
      detailGoogle = corps.slice(0, 200);
    }
    console.error(`[IA] Gemini a répondu ${reponse.status} : ${detailGoogle}`);
    if (reponse.status === 429) {
      // Quota du jour (« ...PerDay... ») ou limite par minute ?
      if (texte.includes("perday") || texte.includes("per day") || texte.includes("daily")) {
        throw new ErreurIA("quota_jour", "Quota du jour atteint");
      }
      const attente = corps.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
      throw new ErreurIA("limite_minute", "Trop de requêtes", attente ? Math.ceil(Number(attente[1])) : 60);
    }
    if (reponse.status === 400 && texte.includes("api key")) throw new ErreurIA("cle_invalide", `Clé refusée : ${detailGoogle}`);
    if (reponse.status === 401 || reponse.status === 403) throw new ErreurIA("cle_invalide", `Clé refusée : ${detailGoogle}`);
    if (reponse.status === 404) throw new ErreurIA("modele_introuvable", `Modèle ${MODELE_GEMINI} introuvable`);
    throw new ErreurIA("surcharge", `Gemini ${reponse.status} : ${detailGoogle}`);
  }

  // Réponse réussie : on récupère le texte (en ignorant les « pensées » éventuelles)
  type PartieGemini = { text?: string; thought?: boolean };
  let donnees: {
    candidates?: { content?: { parts?: PartieGemini[] }; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
  };
  try {
    donnees = JSON.parse(corps);
  } catch {
    throw new ErreurIA("reponse_invalide", "Réponse Gemini illisible");
  }
  const candidat = donnees.candidates?.[0];
  if (!candidat) throw new ErreurIA("reponse_invalide", "Gemini n'a renvoyé aucune réponse");
  if (candidat.finishReason === "MAX_TOKENS") {
    throw new ErreurIA("reponse_invalide", "Réponse trop longue (projet trop grand)");
  }
  const texte = (candidat.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("");
  if (!texte.trim()) throw new ErreurIA("reponse_invalide", "Réponse vide");
  return texte;
}

// ============================================================================
// ANTHROPIC CLAUDE (SDK officiel @anthropic-ai/sdk) — utilisé si FOURNISSEUR = "claude"
// ============================================================================

async function appelerClaude(consigne: string, message: string): Promise<string> {
  if (!process.env.ANTHROPIC_API_KEY) throw new ErreurIA("cle_absente", "Clé ANTHROPIC_API_KEY absente");

  // Chargé seulement si on utilise Claude
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic({ timeout: DELAI_MAX_MS, maxRetries: 1 }); // lit ANTHROPIC_API_KEY tout seul

  try {
    const reponse = await client.messages.create({
      model: MODELE_CLAUDE,
      max_tokens: 16000,
      system: consigne,
      messages: [{ role: "user", content: message }],
    });
    if (reponse.stop_reason === "max_tokens") {
      throw new ErreurIA("reponse_invalide", "Réponse trop longue (projet trop grand)");
    }
    const texte = reponse.content
      .map((bloc) => (bloc.type === "text" ? bloc.text : ""))
      .join("");
    if (!texte.trim()) throw new ErreurIA("reponse_invalide", "Réponse vide");
    return texte;
  } catch (e) {
    if (e instanceof ErreurIA) throw e;
    if (e instanceof Anthropic.RateLimitError) {
      const attente = Number(e.headers?.get?.("retry-after")) || 60;
      throw new ErreurIA("limite_minute", "Trop de requêtes", attente);
    }
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      throw new ErreurIA("cle_invalide", "Clé refusée");
    }
    if (e instanceof Anthropic.NotFoundError) {
      throw new ErreurIA("modele_introuvable", `Modèle ${MODELE_CLAUDE} introuvable`);
    }
    if (e instanceof Anthropic.APIConnectionTimeoutError) throw new ErreurIA("delai", "Délai dépassé");
    throw new ErreurIA("surcharge", "Service Claude indisponible");
  }
}
