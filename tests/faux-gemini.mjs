// faux-gemini.mjs — un FAUX serveur Gemini, pour tester le moteur IA sans clé ni quota.
//
// Utilisation (deux terminaux) :
//   node tests/faux-gemini.mjs 4010
//   GEMINI_API_KEY=test GEMINI_BASE_URL=http://localhost:4010 npm run dev
//
// Selon les mots présents dans la demande, il simule différentes situations :
//   « quota »            → quota du jour atteint (erreur 429)
//   « minute »           → trop de requêtes par minute (erreur 429)
//   « surcharge »        → le modèle principal répond 503 (« high demand »), le modèle de secours répond
//   « tout-surcharge »   → tous les modèles répondent 503
//   « invalide-puis-ok » → 1re réponse incohérente, 2e réponse correcte
//   « toujours-invalide »→ réponses toujours incohérentes
//   « lent »             → le modèle principal ne répond pas avant 50 s, le modèle « lite » répond vite
//   « carrelage 60 »     → (modifier) sol en carrelage 60×60 dans le séjour / salon
//   « meuble »           → (modifier) un lit, deux chevets et un meuble INVENTÉ (qui doit être retiré)
//   sinon                → une maison simple (mode concevoir) ou le projet + une fenêtre (mode modifier)

import { createServer } from "node:http";

const port = Number(process.argv[2] || 4010);
let compteurInvalide = 0;

const maison = () => ({
  version: 1,
  nom: "Maison de test (IA simulée)",
  statut: "brouillon",
  niveaux: [{ id: "niv-0", nom: "Rez-de-chaussée", altitude: 0, hauteur: 2.7 }],
  murs: [
    { id: "mur-1", niveauId: "niv-0", debut: { x: 0, y: 0 }, fin: { x: 10, y: 0 }, epaisseur: 0.25, hauteur: 2.7, materiau: "parpaing", typeId: "mur-imaginaire" },
    { id: "mur-2", niveauId: "niv-0", debut: { x: 10, y: 0 }, fin: { x: 10, y: 8 }, epaisseur: 0.25, hauteur: 2.7, materiau: "parpaing" },
    { id: "mur-3", niveauId: "niv-0", debut: { x: 10, y: 8 }, fin: { x: 0, y: 8 }, epaisseur: 0.25, hauteur: 2.7, materiau: "parpaing" },
    { id: "mur-4", niveauId: "niv-0", debut: { x: 0, y: 8 }, fin: { x: 0, y: 0 }, epaisseur: 0.25, hauteur: 2.7, materiau: "parpaing" },
    { id: "mur-5", niveauId: "niv-0", debut: { x: 6, y: 0 }, fin: { x: 6, y: 8 }, epaisseur: 0.1, hauteur: 2.7, materiau: "plâtre" },
    { id: "mur-6", niveauId: "niv-0", debut: { x: 6, y: 4 }, fin: { x: 10, y: 4 }, epaisseur: 0.1, hauteur: 2.7, materiau: "plâtre" },
  ],
  portes: [
    { id: "porte-1", murId: "mur-1", position: 3, largeur: 0.9, hauteur: 2.1, allege: 0, materiau: "bois" },
    { id: "porte-2", murId: "mur-5", position: 2, largeur: 0.83, hauteur: 2.1, allege: 0, materiau: "bois" },
    { id: "porte-3", murId: "mur-5", position: 6, largeur: 0.83, hauteur: 2.1, allege: 0, materiau: "bois" },
  ],
  fenetres: [
    { id: "fenetre-1", murId: "mur-1", position: 8, largeur: 1.2, hauteur: 1.25, allege: 0.9, materiau: "aluminium" },
    { id: "fenetre-2", murId: "mur-3", position: 2, largeur: 1.2, hauteur: 1.25, allege: 0.9, materiau: "aluminium" },
    { id: "fenetre-3", murId: "mur-3", position: 6, largeur: 2.4, hauteur: 2.15, allege: 0, materiau: "aluminium" },
  ],
  dalles: [
    {
      id: "dalle-1",
      niveauId: "niv-0",
      contour: [{ x: -0.125, y: -0.125 }, { x: 10.125, y: -0.125 }, { x: 10.125, y: 8.125 }, { x: -0.125, y: 8.125 }],
      epaisseur: 0.2,
      materiau: "béton",
    },
  ],
  pieces: [
    { id: "piece-1", niveauId: "niv-0", nom: "Séjour-cuisine", contour: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 8 }, { x: 0, y: 8 }], materiauSol: "parquet" },
    { id: "piece-2", niveauId: "niv-0", nom: "Chambre 1", contour: [{ x: 6, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 6, y: 4 }], materiauSol: "parquet" },
    { id: "piece-3", niveauId: "niv-0", nom: "Chambre 2", contour: [{ x: 6, y: 4 }, { x: 10, y: 4 }, { x: 10, y: 8 }, { x: 6, y: 8 }], materiauSol: "parquet" },
  ],
});

const repondreTexte = (res, texte) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: texte }] }, finishReason: "STOP" }] }));
};

createServer((req, res) => {
  let corps = "";
  req.on("data", (c) => (corps += c));
  req.on("end", () => {
    if (req.headers["x-goog-api-key"] !== "test") {
      res.writeHead(400, { "content-type": "application/json" });
      return res.end(JSON.stringify({ error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } }));
    }
    const requete = JSON.parse(corps || "{}");
    const message = requete.contents?.[0]?.parts?.[0]?.text ?? "";
    const demande = message.split("\n")[1] ?? "";

    const surcharge503 = () => {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: 503, status: "UNAVAILABLE", message: "This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later." } }));
    };
    if (demande.includes("lent") && !req.url.includes("lite")) return setTimeout(() => repondreTexte(res, JSON.stringify({ message: "trop tard", projet: maison() })), 50000);
    if (requete.generationConfig?.thinkingConfig?.thinkingBudget === undefined) console.log("(sans réglage de réflexion)");
    if (demande.includes("tout-surcharge")) return surcharge503();
    if (demande.includes("surcharge") && !req.url.includes("gemini-2.5-flash")) return surcharge503();

    if (demande.includes("quota")) {
      res.writeHead(429, { "content-type": "application/json" });
      return res.end(JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "You exceeded your current quota.", details: [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }] } }));
    }
    if (demande.includes("minute")) {
      res.writeHead(429, { "content-type": "application/json" });
      return res.end(JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded.", details: [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier" }] }, { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "20s" }] } }));
    }

    const invalide = () => {
      const m = maison();
      m.portes[0].position = 9.9; // la porte dépasse du mur : plan incohérent
      return JSON.stringify({ message: "Plan (invalide)", projet: m });
    };
    if (demande.includes("toujours-invalide")) {
      const m = maison();
      m.portes[0].murId = "mur-inexistant"; // erreur impossible à réparer automatiquement
      return repondreTexte(res, JSON.stringify({ message: "Plan (invalide)", projet: m }));
    }
    if (demande.includes("invalide-puis-ok")) {
      compteurInvalide++;
      if (!message.includes("TA RÉPONSE PRÉCÉDENTE ÉTAIT INVALIDE")) return repondreTexte(res, invalide());
      return repondreTexte(res, "```json\n" + JSON.stringify({ message: "Corrigé au 2e essai.", projet: maison() }) + "\n```");
    }

    // Mode modifier : on ajoute une fenêtre au premier mur assez long
    const marque = "PROJET ACTUEL (à modifier) :\n";
    if (message.includes(marque)) {
      const json = message.split(marque)[1].split("\n")[0];
      const projet = JSON.parse(json);
      if (demande.includes("carrelage 60")) {
        const cibles = projet.pieces.filter((p) => /s[ée]jour|salon/i.test(p.nom));
        for (const p of cibles.length ? cibles : projet.pieces) p.materiauSol = "sol-carrelage-60x60";
        return repondreTexte(res, JSON.stringify({ message: "Carrelage 60×60 posé dans le séjour.", projet }));
      }
      if (demande.includes("meuble")) {
        const piece = projet.pieces.find((p) => /chambre/i.test(p.nom)) ?? projet.pieces[0];
        const xs = piece.contour.map((q) => q.x);
        const ys = piece.contour.map((q) => q.y);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
        const haut = Math.max(...ys) - 0.15;
        projet.mobilier = projet.mobilier ?? [];
        projet.mobilier.push(
          { id: "meuble-ia-1", catalogueId: "lit-160", x: cx, y: haut - 1.05, rotation: 0 },
          { id: "meuble-ia-2", catalogueId: "chevet", x: cx - 1.1, y: haut - 0.2, rotation: 0 },
          { id: "meuble-ia-3", catalogueId: "chevet", x: cx + 1.1, y: haut - 0.2, rotation: 0 },
          { id: "meuble-ia-4", catalogueId: "fauteuil-volant", x: cx, y: haut - 2.5, rotation: 0 },
        );
        return repondreTexte(res, JSON.stringify({ message: `J'ai meublé « ${piece.nom} ».`, projet }));
      }
      const mur = projet.murs.find((m) => Math.hypot(m.fin.x - m.debut.x, m.fin.y - m.debut.y) > 2);
      if (mur) {
        const L = Math.hypot(mur.fin.x - mur.debut.x, mur.fin.y - mur.debut.y);
        projet.fenetres.push({ id: "fenetre-ia", murId: mur.id, position: L / 2, largeur: 1, hauteur: 1.2, allege: 0.9, materiau: "bois" });
      }
      return repondreTexte(res, JSON.stringify({ message: "J'ai ajouté une fenêtre.", projet }));
    }

    setTimeout(() => repondreTexte(res, JSON.stringify({ message: "Voici une maison de 80 m² avec 2 chambres.", projet: maison() })), 800);
  });
}).listen(port, () => console.log(`Faux Gemini sur http://localhost:${port}`));
