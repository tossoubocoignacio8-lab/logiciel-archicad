/**
 * clients.ts — LES DEUX FAÇONS DE PARLER À UNE IA (côté serveur uniquement)
 * ==========================================================================
 *
 *   - format « openai » : Z.ai, NVIDIA, Groq, OpenRouter (même API « chat/completions ») ;
 *   - format « gemini » : Google Gemini (API « streamGenerateContent »).
 *
 * Les réponses arrivent en STREAMING (morceau par morceau). Deux délais :
 *   - premier morceau : si rien n'arrive en 8 s, on abandonne (le relais passe au fournisseur suivant) ;
 *   - délai global : la réponse complète doit arriver avant `delaiMs`.
 * Chaque appel renvoie le texte, les tokens consommés et quelques mesures (temps du premier morceau,
 * « réflexion » observée, réglages refusés), ou lève une ErreurIA avec un code clair.
 */

import "server-only";
import { ErreurIA } from "./erreurs";
import { baseDe, REGLAGES, type Fournisseur, type Modele } from "./config";

export type ReponseClient = {
  texte: string;
  tokens: number;
  premierMorceauMs: number; // temps jusqu'au premier morceau de réponse
  totalMs: number;
  reflexion: boolean; // des morceaux de « réflexion » (thinking) ont été reçus
  reglages: string; // réglages finalement acceptés (ex. « json + extras », « sans extras »)
};
/** Image jointe (lecture d'un plan, V1.11) : envoyée seulement aux modèles capables de lire les images */
export type ImageJointe = { mime: "image/jpeg" | "image/png"; base64: string };
export type OptionsAppel = { json: boolean; tokensMax: number; delaiMs: number; premierMorceauMs?: number; image?: ImageJointe };

/** Estimation grossière du nombre de tokens d'un texte (≈ 3,5 caractères par token en français) */
export const estimerTokens = (t: string) => Math.ceil(t.length / 3.5);

/** Retire les « pensées » éventuelles et les blocs de code autour du JSON */
export function nettoyerTexte(t: string): string {
  return t.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^\s*<think>[\s\S]*$/i, "").trim();
}

/** Classe une réponse HTTP en erreur claire */
export function erreurHTTP(f: Fournisseur, id: string, statut: number, corps: string): ErreurIA {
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
    const e = erreur429(f, quoi, corps, t);
    // Gemini indique le quota réel du compte : « quotaId »: « GenerateRequestsPerDayPerProjectPerModel-FreeTier », « quotaValue »: « 500 »
    const q = corps.match(/"quotaId"\s*:\s*"([^"]+)"[\s\S]{0,400}?"quotaValue"\s*:\s*"?(\d+)/);
    if (q) e.quotaAnnonce = { parJour: /PerDay/i.test(q[1]), valeur: Number(q[2]) };
    return e;
  }
  return erreurAutre(f, quoi, statut, t);
}

function erreur429(f: Fournisseur, quoi: string, corps: string, t: string): ErreurIA {
  // OpenRouter : modèle gratuit saturé chez son hébergeur (pas notre quota) → autre modèle gratuit
  if (f.id === "openrouter" && /provider returned error|rate-limited upstream/.test(t)) return new ErreurIA("surcharge", `${quoi} (hébergeur du modèle saturé)`, undefined, true);
  // Z.ai : modèle payant sans crédit (« insufficient balance ») ou serveur surchargé (« overloaded »)
  if (/insufficient balance|no resource package|recharge/.test(t)) return new ErreurIA("credit", `${quoi} (modèle payant)`);
  if (/overloaded/.test(t)) return new ErreurIA("surcharge", `${quoi} (serveur surchargé)`, undefined, true);
  if (/per ?day|daily|perday|per-day|tokens per day|requests per day|tpd|rpd|free-models-per-day|quota exceeded for today/.test(t)) return new ErreurIA("quota_jour", quoi);
  const attente = corps.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/) ?? corps.match(/try again in (\d+(?:\.\d+)?)s/i);
  return new ErreurIA("limite_minute", quoi, attente ? Math.ceil(Number(attente[1])) : 60, true);
}

function erreurAutre(f: Fournisseur, quoi: string, statut: number, t: string): ErreurIA {
  if (statut === 402) return new ErreurIA("credit", quoi);
  if (statut === 401 || statut === 403 || (statut === 400 && /api key|api_key|unauthorized|invalid key/.test(t))) return new ErreurIA("cle_invalide", quoi);
  // 410 : modèle arrivé en fin de vie chez le fournisseur → identifiant suivant
  if (statut === 404 || statut === 410 || (statut === 400 && /model.*(not|n't).*(exist|found|support)|unknown model|invalid model|model_not_found|no endpoints/.test(t))) {
    return new ErreurIA("modele_introuvable", quoi);
  }
  // NVIDIA : « DEGRADED function cannot be invoked » → ce modèle est en panne chez NVIDIA, son identifiant de secours peut répondre
  if (/degraded function/.test(t)) return new ErreurIA("surcharge", `${quoi} (${ID_SUIVANT})`, undefined, true);
  return new ErreurIA("surcharge", quoi, undefined, statut >= 500 || statut === 408);
}

/** Marque d'une erreur propre à un identifiant : le relais essaie l'identifiant de secours du même modèle */
export const ID_SUIVANT = "modèle dégradé chez le fournisseur";

/**
 * Envoie la requête et lit le flux SSE. `lire(json)` reçoit chaque événement et renvoie
 * « contenu » / « reflexion » / null selon ce qu'il contient.
 */
async function enFlux(
  f: Fournisseur,
  id: string,
  url: string,
  init: RequestInit,
  o: OptionsAppel,
  lire: (evenement: unknown) => "contenu" | "reflexion" | null,
): Promise<{ statut: number; corpsErreur?: string; premierMorceauMs: number; reflexion: boolean }> {
  const debut = Date.now();
  const premier = o.premierMorceauMs ?? REGLAGES.premierMorceauMs;
  const ctrl = new AbortController();
  let cause: "delai" | "premier" | null = null;
  const tGlobal = setTimeout(() => ((cause = "delai"), ctrl.abort()), o.delaiMs);
  const tPremier = setTimeout(() => ((cause = cause ?? "premier"), ctrl.abort()), Math.min(premier, o.delaiMs));
  let premierMorceauMs = -1;
  let reflexion = false;
  const delai = () =>
    cause === "premier"
      ? new ErreurIA("delai", `${f.nom} : aucun morceau de réponse en ${Math.round(premier / 1000)} s (${id})`)
      : new ErreurIA("delai", `${f.nom} : réponse incomplète après ${Math.round(o.delaiMs / 1000)} s (${id})`);
  try {
    let rep: Response;
    try {
      rep = await fetch(url, { ...init, signal: ctrl.signal, cache: "no-store" });
    } catch (e) {
      if (cause) throw delai();
      throw new ErreurIA("surcharge", `${f.nom} injoignable (${e instanceof Error ? e.message : e})`, undefined, true);
    }
    if (!rep.ok) {
      clearTimeout(tPremier);
      return { statut: rep.status, corpsErreur: await rep.text().catch(() => ""), premierMorceauMs, reflexion };
    }
    if (!rep.body) throw new ErreurIA("reponse_invalide", `${f.nom} : réponse vide`);
    const lecteur = rep.body.getReader();
    const decodeur = new TextDecoder();
    let tampon = "";
    try {
      for (;;) {
        const { done, value } = await lecteur.read();
        if (done) break;
        tampon += decodeur.decode(value, { stream: true });
        let i: number;
        while ((i = tampon.indexOf("\n")) >= 0) {
          const ligne = tampon.slice(0, i).trim();
          tampon = tampon.slice(i + 1);
          if (!ligne.startsWith("data:")) continue;
          const donnee = ligne.slice(5).trim();
          if (!donnee || donnee === "[DONE]") continue;
          let ev: unknown;
          try {
            ev = JSON.parse(donnee);
          } catch {
            continue;
          }
          const err = (ev as { error?: { message?: string; code?: number } }).error;
          if (err) throw erreurHTTP(f, id, Number(err.code) || 503, JSON.stringify(ev));
          const genre = lire(ev);
          if (genre && premierMorceauMs < 0) {
            premierMorceauMs = Date.now() - debut;
            clearTimeout(tPremier);
          }
          if (genre === "reflexion") reflexion = true;
        }
      }
    } catch (e) {
      if (e instanceof ErreurIA) throw e;
      if (cause) throw delai();
      throw new ErreurIA("surcharge", `${f.nom} : flux interrompu`, undefined, true);
    }
    return { statut: 200, premierMorceauMs, reflexion };
  } finally {
    clearTimeout(tGlobal);
    clearTimeout(tPremier);
  }
}

// ============================================================================
// Format OpenAI (chat/completions, stream: true)
// ============================================================================

type MorceauOpenAI = {
  choices?: { delta?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null }; finish_reason?: string | null }[];
  usage?: { total_tokens?: number } | null;
};

export async function appelerOpenAI(f: Fournisseur, m: Modele, id: string, consigne: string, message: string, o: OptionsAppel): Promise<ReponseClient> {
  const cle = process.env[f.cle];
  if (!cle) throw new ErreurIA("cle_absente", `Clé ${f.cle} absente`);
  if (f.id === "openrouter" && !id.endsWith(":free")) throw new ErreurIA("modele_introuvable", `OpenRouter : « ${id} » n'est pas un modèle gratuit (:free)`);
  const debut = Date.now();
  const entetes: Record<string, string> = { "content-type": "application/json", authorization: `Bearer ${cle}` };
  if (f.id === "openrouter") entetes["x-title"] = "Ossature";
  const url = `${baseDe(f)}/chat/completions`;

  // Réglages essayés dans l'ordre si le fournisseur en refuse un (400/422) :
  // 1. mode JSON + extras (réflexion désactivée…) ; 2. extras seuls (on garde « réflexion désactivée ») ; 3. rien.
  const essais: { nom: string; json: boolean; extras: boolean }[] = [
    { nom: "json + extras", json: o.json && !!m.json, extras: !!m.extra },
    { nom: "extras sans mode JSON", json: false, extras: !!m.extra },
    { nom: "sans extras", json: false, extras: false },
  ].filter((e, i, l) => l.findIndex((x) => x.json === e.json && x.extras === e.extras) === i);

  for (let k = 0; k < essais.length; k++) {
    const e = essais[k];
    let texte = "";
    let fin: string | null | undefined;
    let tokens = 0;
    const corps = JSON.stringify({
      model: id,
      messages: [
        { role: "system", content: consigne },
        { role: "user", content: o.image ? [{ type: "text", text: message }, { type: "image_url", image_url: { url: `data:${o.image.mime};base64,${o.image.base64}` } }] : message },
      ],
      temperature: 0.3,
      max_tokens: o.tokensMax,
      stream: true,
      ...(e.json ? { response_format: { type: "json_object" } } : {}),
      ...(e.extras ? m.extra : {}),
    });
    const reste = o.delaiMs - (Date.now() - debut);
    if (reste < 1000) throw new ErreurIA("delai", `${f.nom} : délai dépassé (${id})`);
    const r = await enFlux(f, id, url, { method: "POST", headers: entetes, body: corps }, { ...o, delaiMs: reste }, (ev) => {
      const x = ev as MorceauOpenAI;
      if (x.usage?.total_tokens) tokens = x.usage.total_tokens;
      const c = x.choices?.[0];
      if (!c) return null;
      if (c.finish_reason) fin = c.finish_reason;
      if (c.delta?.content) {
        texte += c.delta.content;
        return "contenu";
      }
      if (c.delta?.reasoning_content || c.delta?.reasoning) return "reflexion";
      return null;
    });
    if (r.statut !== 200) {
      const t = r.corpsErreur ?? "";
      // paramètre refusé : réglage suivant (sauf clé ou modèle en cause)
      if ((r.statut === 400 || r.statut === 422) && k < essais.length - 1 && !/api key|unauthorized|model.*(not|n't).*(exist|found)/i.test(t)) continue;
      throw erreurHTTP(f, id, r.statut, t);
    }
    const propre = nettoyerTexte(texte);
    if (!propre) throw new ErreurIA("reponse_invalide", `${f.nom} : réponse vide${fin === "length" ? " (trop longue)" : ""}${r.reflexion ? " (uniquement de la réflexion)" : ""}`);
    if (fin === "length") throw new ErreurIA("reponse_invalide", `${f.nom} : réponse coupée (trop longue)`);
    return { texte: propre, tokens: tokens || estimerTokens(consigne + message + texte), premierMorceauMs: r.premierMorceauMs, totalMs: Date.now() - debut, reflexion: r.reflexion, reglages: e.nom };
  }
  throw new ErreurIA("surcharge", `${f.nom} : aucun réglage accepté (${id})`);
}

// ============================================================================
// Format Gemini (streamGenerateContent, SSE)
// ============================================================================

/** « Réflexion » de Gemini (tokens). 0 = aucune. Modifiable avec GEMINI_THINKING_BUDGET. */
const BUDGET_REFLEXION = Number(process.env.GEMINI_THINKING_BUDGET ?? 512);

type MorceauGemini = {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  usageMetadata?: { totalTokenCount?: number };
};

export async function appelerGemini(f: Fournisseur, _m: Modele, id: string, consigne: string, message: string, o: OptionsAppel): Promise<ReponseClient> {
  const cle = process.env[f.cle];
  if (!cle) throw new ErreurIA("cle_absente", `Clé ${f.cle} absente`);
  const url = `${baseDe(f)}/models/${encodeURIComponent(id)}:streamGenerateContent?alt=sse`;
  const debut = Date.now();
  const entetes = { "content-type": "application/json", "x-goog-api-key": cle };
  const avecReflexion = Number.isFinite(BUDGET_REFLEXION) && BUDGET_REFLEXION >= 0;
  for (const reflexionDemandee of avecReflexion ? [true, false] : [false]) {
    let texte = "";
    let fin: string | undefined;
    let tokens = 0;
    const corps = JSON.stringify({
      systemInstruction: { parts: [{ text: consigne }] },
      contents: [{ role: "user", parts: [{ text: message }, ...(o.image ? [{ inlineData: { mimeType: o.image.mime, data: o.image.base64 } }] : [])] }],
      generationConfig: {
        ...(o.json ? { responseMimeType: "application/json" } : {}),
        temperature: 0.3,
        maxOutputTokens: o.tokensMax + (reflexionDemandee ? BUDGET_REFLEXION : 0),
        // includeThoughts : le résumé de la réflexion arrive en morceaux, ce qui compte comme « premier morceau »
        ...(reflexionDemandee ? { thinkingConfig: { thinkingBudget: BUDGET_REFLEXION, ...(BUDGET_REFLEXION > 0 ? { includeThoughts: true } : {}) } } : {}),
      },
    });
    const reste = o.delaiMs - (Date.now() - debut);
    if (reste < 1000) throw new ErreurIA("delai", `${f.nom} : délai dépassé (${id})`);
    const r = await enFlux(f, id, url, { method: "POST", headers: entetes, body: corps }, { ...o, delaiMs: reste }, (ev) => {
      const x = ev as MorceauGemini;
      if (x.usageMetadata?.totalTokenCount) tokens = x.usageMetadata.totalTokenCount;
      const c = x.candidates?.[0];
      if (c?.finishReason) fin = c.finishReason;
      let genre: "contenu" | "reflexion" | null = null;
      for (const p of c?.content?.parts ?? []) {
        if (p.thought) genre = genre ?? "reflexion";
        else if (typeof p.text === "string" && p.text) {
          texte += p.text;
          genre = "contenu";
        }
      }
      return genre;
    });
    if (r.statut !== 200) {
      if (r.statut === 400 && reflexionDemandee && /thinking/i.test(r.corpsErreur ?? "")) continue;
      throw erreurHTTP(f, id, r.statut, r.corpsErreur ?? "");
    }
    if (fin === "MAX_TOKENS") throw new ErreurIA("reponse_invalide", "Gemini : réponse trop longue");
    const propre = nettoyerTexte(texte);
    if (!propre) throw new ErreurIA("reponse_invalide", "Gemini : réponse vide");
    return { texte: propre, tokens: tokens || estimerTokens(consigne + message + texte), premierMorceauMs: r.premierMorceauMs, totalMs: Date.now() - debut, reflexion: r.reflexion, reglages: reflexionDemandee ? `réflexion ${BUDGET_REFLEXION} tokens` : "sans réflexion" };
  }
  throw new ErreurIA("surcharge", "Gemini : aucun réglage accepté");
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
