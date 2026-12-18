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

/**
 * Modèles de secours, essayés si le modèle principal est surchargé chez Google
 * (erreur « high demand »). Un modèle de cette liste qui n'existe pas est simplement sauté.
 */
const MODELES_SECOURS = ["gemini-2.5-flash", "gemini-flash-lite-latest"];

/**
 * « Réflexion » de Gemini avant de répondre (en jetons). Sans limite, les modèles Flash récents
 * réfléchissent longtemps et dépassent le délai de Vercel. 0 = pas de réflexion (plus rapide).
 * Modifiable sans toucher au code avec la variable GEMINI_THINKING_BUDGET.
 */
const BUDGET_REFLEXION = Number(process.env.GEMINI_THINKING_BUDGET ?? 1024);

/** Temps maximum accordé au modèle principal : au-delà, on passe au modèle de secours le plus rapide */
const PLAFOND_PRINCIPAL_MS = 75_000;

/** Nom du modèle Claude (utilisé seulement si FOURNISSEUR = "claude") */
const MODELE_CLAUDE = "claude-opus-5-5";

/** Temps maximum laissé à l'IA pour répondre, toutes tentatives comprises (millisecondes).
 *  Doit rester sous la limite de Vercel (maxDuration = 120 s dans app/api/ia/route.ts). */
export const DELAI_MAX_MS = 110_000;
/** Durée maximale totale d'une demande, tours de vérification compris (la route Vercel coupe à 300 s) */
export const DELAI_TOTAL_MS = 270_000;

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
    public reessayable = false, // true = surcharge passagère du service : on peut réessayer
  ) {
    super(message);
  }
}

/** Nom lisible du fournisseur et du modèle (affiché dans l'interface) */
export function descriptionFournisseur(): string {
  return FOURNISSEUR === "gemini" ? `Google Gemini (${MODELE_GEMINI})` : `Anthropic Claude (${MODELE_CLAUDE})`;
}

/**
 * Fonction principale : envoie une consigne + un message, renvoie le texte de l'IA.
 * `finAvant` : heure limite (Date.now() + ...) au-delà de laquelle on abandonne.
 */
export async function appelerIA(
  consigne: string,
  message: string,
  finAvant = Date.now() + DELAI_MAX_MS,
  options: { rapide?: boolean } = {},
): Promise<string> {
  return FOURNISSEUR === "gemini" ? appelerGemini(consigne, message, finAvant, options.rapide) : appelerClaude(consigne, message, finAvant);
}

/** Temps restant avant l'heure limite (lève une erreur « délai » s'il n'en reste presque plus) */
function tempsRestant(finAvant: number): number {
  const reste = finAvant - Date.now();
  if (reste < 3000) throw new ErreurIA("delai", "Délai dépassé");
  return reste;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ============================================================================
// GOOGLE GEMINI (API REST « generateContent »)
// ============================================================================

/**
 * Essaie le modèle principal (2 fois si Google est surchargé), puis les modèles de secours.
 */
async function appelerGemini(consigne: string, message: string, finAvant: number, rapide = false): Promise<string> {
  const cle = process.env.GEMINI_API_KEY;
  if (!cle) throw new ErreurIA("cle_absente", "Clé GEMINI_API_KEY absente");

  const plusRapide = MODELES_SECOURS.at(-1)!;
  // « rapide » : tours de correction, confiés au modèle le plus léger (Flash-Lite, quota plus large)
  const essais = rapide
    ? [plusRapide, plusRapide, ...MODELES_SECOURS.filter((m) => m !== plusRapide)]
    : [MODELE_GEMINI, MODELE_GEMINI, ...MODELES_SECOURS.filter((m) => m !== MODELE_GEMINI)];
  let derniere: ErreurIA | null = null;
  for (let i = 0; i < essais.length; i++) {
    const modele = essais[i];
    const secours = i >= 2;
    // Le modèle principal ne doit pas consommer tout le temps : on garde de quoi essayer le secours
    const limite = secours ? finAvant : Math.min(finAvant, Date.now() + PLAFOND_PRINCIPAL_MS);
    try {
      return await appelerUnModeleGemini(consigne, message, modele, cle, limite);
    } catch (e) {
      if (!(e instanceof ErreurIA)) throw e;
      // Un modèle de secours inexistant : on passe au suivant
      if (secours && e.code === "modele_introuvable") continue;
      // Trop lent : on tente directement le modèle le plus rapide avec le temps qui reste
      if (e.code === "delai" && modele !== plusRapide && finAvant - Date.now() > 10_000) {
        console.warn(`[IA] ${modele} trop lent, passage à ${plusRapide}…`);
        try {
          return await appelerUnModeleGemini(consigne, message, plusRapide, cle, finAvant);
        } catch (e2) {
          throw e2 instanceof ErreurIA && e2.code === "modele_introuvable" ? e : e2;
        }
      }
      // Toute autre erreur que la surcharge passagère est définitive (quota, clé...)
      if (!e.reessayable) throw e;
      derniere = e;
      console.warn(`[IA] ${modele} surchargé, essai suivant…`);
      await pause(i === 0 ? 1500 : 500);
    }
  }
  throw derniere ?? new ErreurIA("surcharge", "Service Gemini indisponible");
}

async function appelerUnModeleGemini(
  consigne: string,
  message: string,
  modele: string,
  cle: string,
  finAvant: number,
): Promise<string> {
  // L'adresse peut être remplacée pour les tests automatiques (GEMINI_BASE_URL)
  const base = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta";
  const url = `${base}/models/${encodeURIComponent(modele)}:generateContent`;

  const envoyer = (avecReflexion: boolean) =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": cle },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: consigne }] },
        contents: [{ role: "user", parts: [{ text: message }] }],
        generationConfig: {
          responseMimeType: "application/json", // on demande du JSON pur
          temperature: 0.4,
          maxOutputTokens: 32768,
          ...(avecReflexion ? { thinkingConfig: { thinkingBudget: BUDGET_REFLEXION } } : {}),
        },
      }),
      signal: AbortSignal.timeout(tempsRestant(finAvant)),
    });

  let reponse: Response;
  try {
    reponse = await envoyer(Number.isFinite(BUDGET_REFLEXION) && BUDGET_REFLEXION >= 0);
    // Un modèle qui ne connaît pas le réglage de réflexion : on renvoie la demande sans lui
    if (reponse.status === 400) {
      const t = await reponse.clone().text();
      if (/thinking/i.test(t)) reponse = await envoyer(false);
    }
  } catch (e) {
    if (e instanceof ErreurIA) throw e;
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new ErreurIA("delai", "Délai dépassé");
    }
    throw new ErreurIA("surcharge", "Service Gemini injoignable", undefined, true);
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
    if (reponse.status === 404) throw new ErreurIA("modele_introuvable", `Modèle ${modele} introuvable`);
    // 500, 503 (« high demand »)... : surcharge passagère, on pourra réessayer
    throw new ErreurIA("surcharge", `Gemini ${reponse.status} (${modele}) : ${detailGoogle}`, undefined, reponse.status >= 500);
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

async function appelerClaude(consigne: string, message: string, finAvant: number): Promise<string> {
  if (!process.env.ANTHROPIC_API_KEY) throw new ErreurIA("cle_absente", "Clé ANTHROPIC_API_KEY absente");

  // Chargé seulement si on utilise Claude
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic({ timeout: tempsRestant(finAvant), maxRetries: 1 }); // lit ANTHROPIC_API_KEY tout seul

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
