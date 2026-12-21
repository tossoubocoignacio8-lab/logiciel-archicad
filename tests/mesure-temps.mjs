// mesure-temps.mjs — temps de réponse réel des routes IA en ligne (conception, retouche, discussion).
// Chaque demande est différente (pas de cache). Un appel toutes les 6 s (limite : 12 par minute).
// Lancer : node tests/mesure-temps.mjs <fichier-resultat.json> [nombre par tâche, 4 par défaut]
import fs from "node:fs";

const URL = process.env.URL_EN_LIGNE || "https://logiciel-archicad.vercel.app";
const [sortie = "temps.json", nb = "4"] = process.argv.slice(2);
const N = Number(nb);
const projet = JSON.parse(fs.readFileSync(new globalThis.URL("../docs/essais/audit-2026-12-19/projets/projet-studio.json", import.meta.url), "utf8"));
const marque = Date.now().toString(36);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const appeler = async (route, corps) => {
  const t = Date.now();
  const r = await fetch(`${URL}${route}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: URL }, body: JSON.stringify(corps) });
  const c = await r.json().catch(() => ({}));
  return { statut: r.status, ms: Date.now() - t, ia: c.ia ? `${c.ia.fournisseur} ${c.ia.modele}` : c.erreur ?? "sans IA", essais: c.essais ?? [], cache: !!c.depuisCache };
};

const demandes = [
  ...Array.from({ length: N }, (_, i) => ["conception", "/api/ia", { mode: "concevoir", demande: `Maison de plain-pied de ${2 + (i % 3)} chambres, essai ${marque}-${i}` }]),
  ...Array.from({ length: N }, (_, i) => ["retouche", "/api/ia", { mode: "modifier", demande: `ajoute une fenêtre de ${(1 + i / 10).toFixed(1)} m dans le séjour (essai ${marque}-${i})`, projet }]),
  ...Array.from({ length: N }, (_, i) => ["discussion", "/api/discussion", { question: `Quelle section de poteau pour cette maison ? (essai ${marque}-${i})`, projet, historique: [] }]),
];

const resultats = [];
for (const [tache, route, corps] of demandes) {
  const r = { tache, ...(await appeler(route, corps)) };
  resultats.push(r);
  console.log(`${tache.padEnd(10)} ${String(r.statut).padEnd(4)} ${(r.ms / 1000).toFixed(1).padStart(5)} s  ${r.ia}  [${r.essais.length} essai(s)]`);
  await pause(6000);
}
const moyenne = (l) => (l.length ? Math.round(l.reduce((s, r) => s + r.ms, 0) / l.length) : 0);
const bilan = Object.fromEntries(["conception", "retouche", "discussion"].map((t) => [t, moyenne(resultats.filter((r) => r.tache === t))]));
bilan.toutes = moyenne(resultats);
bilan.maximum = Math.max(...resultats.map((r) => r.ms));
console.log("moyennes (ms)", JSON.stringify(bilan));
fs.writeFileSync(sortie, JSON.stringify({ date: new Date().toISOString(), bilan, resultats }, null, 1));
