/**
 * clients.ts — LES DEUX FAÇONS DE PARLER À UNE IA (côté serveur uniquement)
 * ==========================================================================
 *
 *   - format « openai » : Z.ai, NVIDIA, Groq, OpenRouter (même API « chat/completions ») ;
 *   - format « gemini » : Google Gemini (API « generateContent »).
 *
 * Chaque appel renvoie le texte de la réponse et le nombre de tokens consommés,
 * ou lève une ErreurIA avec un code clair (quota, surcharge, délai...).
 */

import "server-only";
import { ErreurIA } from "./erreurs";
import { baseDe, type Fournisseur, type Modele } from "./config";

export type ReponseClient = { texte: string; tokens: number };
export type OptionsAppel = { json: boolean; tokensMax: number; delaiMs: number };

/** Estimation grossière du nombre de tokens d'un texte (≈ 3,5 caractères par token en français) */
export const estimerTokens = (t: string) => Math.ceil(t.length / 3.5);

/** Retire les « pensées » éventuelles et les blocs de code autour du JSON */
export function nettoyerTexte(t: string): string {
  return t.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^\s*<think>[\s\S]*$/i, "").trim();
}

/** Classe une réponse HTTP en erreur claire */
function erreurHTTP(f: Fournisseur, id: string, statut: number, corps: string): ErreurIA {
  const t = corps.toLowerCase();
  let detail = corps.slice(0, 240);
  try {
    const j = JSON.parse(corps);
    detail = String(j?.error?.message ?? j?.message ?? j?.detail ?? detail).slice(0, 240);
  } catch {
    /* corps non JSON */
  }
  const quoi = `${f.nom} ${statut} (${id}) : ${detail}`;
  if (statut === 429) {
    if (/per ?day|daily|perday|per-day|tokens per day|requests per day|tpd|rpd|free-models-per-day|quota exceeded for today/.test(t)) return new ErreurIA("quota_jour", quoi);
    const attente = corps.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/) ?? corps.match(/try again in (\d+(?:\.\d+)?)s/i);
    return new ErreurIA("limite_minute", quoi, attente ? Math.ceil(Number(attente[1])) : 60, true);
  }
  if (statut === 402) return new ErreurIA("credit", quoi);
  if (statut === 401 || statut === 403 || (statut === 400 && /api key|api_key|unauthorized|invalid key/.test(t))) return new ErreurIA("cle_invalide", quoi);
  // 410 : modèle arrivé en fin de vie chez le fournisseur → identifiant suivant
  if (statut === 404 || statut === 410 || (statut === 400 && /model.*(not|n't).*(exist|found|support)|unknown model|invalid model|model_not_found|no endpoints/.test(t))) {
    return new ErreurIA("modele_introuvable", quoi);
  }
  return new ErreurIA("surcharge", quoi, undefined, statut >= 500 || statut === 408);
}

async function envoyer(url: string, init: RequestInit, delaiMs: number, f: Fournisseur): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(delaiMs) });
  } catch (e) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) throw new ErreurIA("delai", `${f.nom} : pas de réponse en ${Math.round(delaiMs / 1000)} s`);
    throw new ErreurIA("surcharge", `${f.nom} injoignable`, undefined, true);
  }
}

// ============================================================================
// Format OpenAI (chat/completions)
// ============================================================================

export async function appelerOpenAI(f: Fournisseur, m: Modele, id: string, consigne: string, message: string, o: OptionsAppel): Promise<ReponseClient> {
  const cle = process.env[f.cle];
  if (!cle) throw new ErreurIA("cle_absente", `Clé ${f.cle} absente`);
  if (f.id === "openrouter" && !id.endsWith(":free")) throw new ErreurIA("modele_introuvable", `OpenRouter : « ${id} » n'est pas un modèle gratuit (:free)`);
  const debut = Date.now();
  const corpsDe = (avecExtras: boolean) =>
    JSON.stringify({
      model: id,
      messages: [
        { role: "system", content: consigne },
        { role: "user", content: message },
      ],
      temperature: 0.3,
      max_tokens: o.tokensMax,
      stream: false,
      ...(avecExtras && o.json && m.json ? { response_format: { type: "json_object" } } : {}),
      ...(avecExtras ? (m.extra ?? {}) : {}),
    });
  const entetes: Record<string, string> = { "content-type": "application/json", authorization: `Bearer ${cle}` };
  if (f.id === "openrouter") entetes["x-title"] = "Ossature";

  const url = `${baseDe(f)}/chat/completions`;
  let rep = await envoyer(url, { method: "POST", headers: entetes, body: corpsDe(true) }, o.delaiMs, f);
  // Paramètre refusé (réflexion, mode JSON...) : on renvoie la demande sans les extras
  if (rep.status === 400 || rep.status === 422) {
    const t = await rep.clone().text();
    if (!/api key|unauthorized|model.*(not|n't).*(exist|found)/i.test(t)) {
      rep = await envoyer(url, { method: "POST", headers: entetes, body: corpsDe(false) }, Math.max(3000, o.delaiMs - (Date.now() - debut)), f);
    }
  }
  const corps = await rep.text();
  if (!rep.ok) throw erreurHTTP(f, id, rep.status, corps);
  let d: { choices?: { message?: { content?: string | null }; finish_reason?: string }[]; usage?: { total_tokens?: number } };
  try {
    d = JSON.parse(corps);
  } catch {
    throw new ErreurIA("reponse_invalide", `${f.nom} : réponse illisible`);
  }
  const choix = d.choices?.[0];
  const texte = nettoyerTexte(choix?.message?.content ?? "");
  if (!texte) throw new ErreurIA("reponse_invalide", `${f.nom} : réponse vide${choix?.finish_reason === "length" ? " (trop longue)" : ""}`);
  return { texte, tokens: d.usage?.total_tokens ?? estimerTokens(consigne + message + texte) };
}

// ============================================================================
// Format Gemini (generateContent)
// ============================================================================

/** « Réflexion » de Gemini (tokens). 0 = aucune. Modifiable avec GEMINI_THINKING_BUDGET. */
const BUDGET_REFLEXION = Number(process.env.GEMINI_THINKING_BUDGET ?? 512);

export async function appelerGemini(f: Fournisseur, _m: Modele, id: string, consigne: string, message: string, o: OptionsAppel): Promise<ReponseClient> {
  const cle = process.env[f.cle];
  if (!cle) throw new ErreurIA("cle_absente", `Clé ${f.cle} absente`);
  const url = `${baseDe(f)}/models/${encodeURIComponent(id)}:generateContent`;
  const debut = Date.now();
  const corpsDe = (reflexion: boolean) =>
    JSON.stringify({
      systemInstruction: { parts: [{ text: consigne }] },
      contents: [{ role: "user", parts: [{ text: message }] }],
      generationConfig: {
        ...(o.json ? { responseMimeType: "application/json" } : {}),
        temperature: 0.3,
        maxOutputTokens: o.tokensMax + (reflexion ? BUDGET_REFLEXION : 0),
        ...(reflexion ? { thinkingConfig: { thinkingBudget: BUDGET_REFLEXION } } : {}),
      },
    });
  const entetes = { "content-type": "application/json", "x-goog-api-key": cle };
  const avecReflexion = Number.isFinite(BUDGET_REFLEXION) && BUDGET_REFLEXION >= 0;
  let rep = await envoyer(url, { method: "POST", headers: entetes, body: corpsDe(avecReflexion) }, o.delaiMs, f);
  if (rep.status === 400 && /thinking/i.test(await rep.clone().text())) {
    rep = await envoyer(url, { method: "POST", headers: entetes, body: corpsDe(false) }, Math.max(3000, o.delaiMs - (Date.now() - debut)), f);
  }
  const corps = await rep.text();
  if (!rep.ok) throw erreurHTTP(f, id, rep.status, corps);
  type Partie = { text?: string; thought?: boolean };
  let d: { candidates?: { content?: { parts?: Partie[] }; finishReason?: string }[]; usageMetadata?: { totalTokenCount?: number } };
  try {
    d = JSON.parse(corps);
  } catch {
    throw new ErreurIA("reponse_invalide", "Gemini : réponse illisible");
  }
  const c = d.candidates?.[0];
  if (c?.finishReason === "MAX_TOKENS") throw new ErreurIA("reponse_invalide", "Gemini : réponse trop longue");
  const texte = nettoyerTexte((c?.content?.parts ?? []).filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join(""));
  if (!texte) throw new ErreurIA("reponse_invalide", "Gemini : réponse vide");
  return { texte, tokens: d.usageMetadata?.totalTokenCount ?? estimerTokens(consigne + message + texte) };
}

/** Liste des modèles annoncés par un fournisseur (page « État des IA » : vérifier les identifiants) */
export async function listerModeles(f: Fournisseur): Promise<string[]> {
  const cle = process.env[f.cle];
  if (!cle) return [];
  const url = f.format === "gemini" ? `${baseDe(f)}/models?pageSize=200` : `${baseDe(f)}/models`;
  const entetes: Record<string, string> = f.format === "gemini" ? { "x-goog-api-key": cle } : { authorization: `Bearer ${cle}` };
  const rep = await fetch(url, { headers: entetes, signal: AbortSignal.timeout(15_000) });
  if (!rep.ok) throw new Error(`${f.nom} : ${rep.status}`);
  const d = (await rep.json()) as { data?: { id: string }[]; models?: { name: string }[] };
  return f.format === "gemini" ? (d.models ?? []).map((x) => x.name.replace(/^models\//, "")) : (d.data ?? []).map((x) => x.id);
}
