// faux-ia.mjs — de FAUX fournisseurs d'IA au format OpenAI (Z.ai, NVIDIA, Groq, OpenRouter),
// pour tester le relais sans clé ni quota.
//
//   node tests/faux-ia.mjs 4020
//   ZAI_BASE_URL=http://localhost:4020/zai  NVIDIA_BASE_URL=http://localhost:4020/nvidia  (etc.)
//
// Chaque fournisseur a un comportement, réglable par POST /reglage {"nvidia":"epuise","groq":"lent",...} :
//   ok          → réponse correcte (programme, discussion, meuble ou projet modifié selon la demande)
//   epuise      → 429 « quota du jour dépassé »
//   minute      → 429 « trop de requêtes par minute »
//   credit      → 402 « crédit épuisé »
//   panne       → 503 « surchargé »
//   lent        → le premier morceau arrive après 3 s (au-delà du délai réglé pour les tests)
//   reflexion   → envoie de la « réflexion » (reasoning_content) pendant 3 s si la réflexion n'est pas
//                 désactivée (thinking: {type: "disabled"}), puis la réponse
//   bavard      → premier morceau tout de suite, puis la fin après 3 s (délai global dépassé)
//   invalide    → texte qui n'est pas du JSON
//   refuse-json → 400 si response_format est présent (le client doit réessayer sans)
//   degrade     → 400 « DEGRADED function » (NVIDIA) pour « nemotron-3-ultra » (l'identifiant suivant répond)
//   introuvable → 404 pour les identifiants « nemotron-3-ultra » / « kimi-k3.1 » (les suivants répondent)
// GET /journal : la liste des appels reçus (fournisseur, modèle) ; DELETE /journal la vide.

import { createServer } from "node:http";

const port = Number(process.argv[2] || 4020);
const reglages = { zai: "ok", nvidia: "ok", groq: "ok", openrouter: "ok" };
let journal = [];
let enCours = { zai: 0 };
let maxSimultanesZai = 0;

const programme = {
  message: "Programme d'un T3 de 70 m² (IA simulée).",
  nom: "T3 simulé",
  pieces: [{ type: "sejour", surface: 26 }, { type: "cuisine", surface: 9 }, { type: "chambre", surface: 12 }, { type: "chambre", surface: 11 }, { type: "salle-eau", surface: 5 }, { type: "wc" }],
  sejour: "sud",
  meuble: true,
};

function reponseOK(consigne, message) {
  if (consigne.includes("PROGRAMME")) return JSON.stringify(programme);
  if (message.includes("QUESTION DE L'UTILISATEUR")) return JSON.stringify({ reponse: "**Semelle filante** de 0,60 m. À faire valider par un laboratoire géotechnique agréé et un ingénieur structure.", propositions: [] });
  if (message.includes("MEUBLE À CRÉER")) return JSON.stringify({ nom: "Tabouret", largeur: 0.4, profondeur: 0.4, hauteur: 0.45, couleur: "#8a6a4a", solides: [{ t: "b", c: [0, 0, 0.4], d: [0.4, 0.4, 0.05], col: "principal" }] });
  const marque = "PROJET ACTUEL (à modifier) :\n";
  if (message.includes(marque)) {
    const projet = JSON.parse(message.split(marque)[1].split("\n")[0]);
    return JSON.stringify({ message: "Rien à changer.", projet });
  }
  return JSON.stringify({ message: "?" });
}

const json = (res, statut, corps) => {
  res.writeHead(statut, { "content-type": "application/json" });
  res.end(JSON.stringify(corps));
};

createServer((req, res) => {
  let corps = "";
  req.on("data", (c) => (corps += c));
  req.on("end", () => {
    const [, f, ...reste] = req.url.split("/");
    if (f === "reglage" && req.method === "POST") {
      Object.assign(reglages, JSON.parse(corps || "{}"));
      return json(res, 200, reglages);
    }
    if (f === "journal") {
      if (req.method === "DELETE") {
        journal = [];
        maxSimultanesZai = 0;
      }
      return json(res, 200, { journal, maxSimultanesZai });
    }
    if (!(f in reglages)) return json(res, 404, { error: { message: "fournisseur inconnu" } });
    if (req.headers.authorization !== "Bearer test") return json(res, 401, { error: { message: "Invalid API key" } });
    if (reste.join("/") === "models") return json(res, 200, { data: [{ id: "nvidia/nemotron-3-ultra-550b-a55b" }, { id: "openai/gpt-oss-120b" }] });
    const r = JSON.parse(corps || "{}");
    const consigne = r.messages?.find((m) => m.role === "system")?.content ?? "";
    const message = r.messages?.find((m) => m.role === "user")?.content ?? "";
    const mode = reglages[f];
    journal.push({ fournisseur: f, modele: r.model, mode });
    journal[journal.length - 1].reflexionDesactivee = r.thinking?.type === "disabled" || r.chat_template_kwargs?.thinking === false;
    journal[journal.length - 1].tokensMax = r.max_tokens ?? r.max_completion_tokens;
    journal[journal.length - 1].json = !!r.response_format;
    journal[journal.length - 1].stream = !!r.stream;
    // réponse en streaming (SSE) comme les vrais fournisseurs ; `attente` avant la fin
    const repondre = (texte, { reflexionMs = 0, attente = 0 } = {}) => {
      if (!r.stream) return json(res, 200, { choices: [{ message: { role: "assistant", content: texte }, finish_reason: "stop" }], usage: { total_tokens: 1234 } });
      res.writeHead(200, { "content-type": "text/event-stream" });
      const envoyer = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      const contenu = () => {
        const milieu = Math.ceil(texte.length / 2);
        envoyer({ choices: [{ delta: { content: texte.slice(0, milieu) } }] });
        setTimeout(() => {
          envoyer({ choices: [{ delta: { content: texte.slice(milieu) }, finish_reason: "stop" }], usage: { total_tokens: 1234 } });
          res.end("data: [DONE]\n\n");
        }, attente);
      };
      if (!reflexionMs) return contenu();
      const t = setInterval(() => envoyer({ choices: [{ delta: { reasoning_content: "Je réfléchis… " } }] }), 300);
      setTimeout(() => (clearInterval(t), contenu()), reflexionMs);
    };
    if (mode === "epuise") return json(res, 429, { error: { message: "Rate limit reached: tokens per day (TPD) exceeded. Please try again tomorrow." } });
    if (mode === "minute") return json(res, 429, { error: { message: "Rate limit reached: requests per minute. Please try again in 20s." } });
    if (mode === "credit") return json(res, 402, { error: { message: "Insufficient credits" } });
    if (mode === "panne") return json(res, 503, { error: { message: "Service overloaded" } });
    if (mode === "degrade" && /nemotron-3-ultra/.test(r.model)) return json(res, 400, { status: 400, title: "Bad Request", detail: "Function id '948fe171': DEGRADED function cannot be invoked" });
    if (mode === "introuvable" && /nemotron-3-ultra|kimi-k3\.1|glm-4\.7-flash|gpt-oss/.test(r.model)) return json(res, 404, { error: { message: `The model ${r.model} does not exist` } });
    if (mode === "invalide") return repondre("Désolé, je ne peux pas répondre en JSON aujourd'hui.");
    if (mode === "refuse-json" && r.response_format) return json(res, 400, { error: { message: "response_format is not supported" } });
    if (mode === "lent") return setTimeout(() => repondre(reponseOK(consigne, message)), 3000);
    if (mode === "bavard") return repondre(reponseOK(consigne, message), { attente: 3000 });
    if (mode === "reflexion") {
      const desactivee = journal[journal.length - 1].reflexionDesactivee;
      return repondre(reponseOK(consigne, message), { reflexionMs: desactivee ? 0 : 3000 });
    }
    // Z.ai : une seule requête à la fois (on mesure si le relais respecte la file)
    if (f === "zai") {
      enCours.zai++;
      maxSimultanesZai = Math.max(maxSimultanesZai, enCours.zai);
      return setTimeout(() => {
        enCours.zai--;
        repondre(reponseOK(consigne, message));
      }, 300);
    }
    return repondre(reponseOK(consigne, message));
  });
}).listen(port, () => console.log(`Faux fournisseurs d'IA sur http://localhost:${port}`));
