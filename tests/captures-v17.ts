/**
 * Captures V1.7 pour docs/essais : plan coté, façade cotée, planche Normes, devis avec sources, fiche de suivi.
 * Projet : R+1 4 chambres (docs/essais/audit-2026-12-19/projets/projet-r1-4ch.json), avec 2 versions figées
 * et quelques prix relevés, pour montrer les sources, l'alerte d'ancienneté et les repères de révision.
 *   npx tsx tests/captures-v17.ts [dossier]
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { verifierProjet, DossierSchema, type Projet } from "../lib/modele/schema";
import { genererDossier } from "../lib/dossier";
import { plancheVersSvg } from "../lib/dossier/svg";
import { creerVersion, journaliser } from "../lib/suivi";

const sortie = process.argv[2] ?? "docs/essais";
mkdirSync(sortie, { recursive: true });
const brut = JSON.parse(readFileSync("docs/essais/audit-2026-12-19/projets/projet-r1-4ch.json", "utf8"));
const v = verifierProjet(brut);
if (!v.ok) throw new Error("projet illisible");
let p: Projet = { ...v.projet, statut: "valide" };
const d0 = DossierSchema.parse(p.dossier ?? {});
p = {
  ...p,
  dossier: {
    ...d0,
    maitreOuvrage: "Client essai",
    auteur: "Atelier essai",
    prix: { "GO-INST": 300000, "GO-FOUIL": 5000, "GO-PROPR": 70000 },
    sourcesPrix: {
      "GO-INST": { source: "Devis entreprise (essai)", ville: "Cotonou", date: "2026-12-10" },
      "GO-FOUIL": { source: "Relevé chantier (essai)", ville: "Cotonou", date: "2026-11-20" },
      "GO-PROPR": { source: "Centrale à béton (essai)", ville: "Abomey-Calavi", date: "2026-03-02" },
    },
    visas: { architecte: { nom: "Architecte essai", qualite: "Architecte", date: "2026-12-21" }, ingenieur: { nom: "", qualite: "", date: "" }, client: { nom: "Client essai", qualite: "Maître d'ouvrage", date: "" } },
  },
};
p = journaliser(p, "Plan généré (projet d'essai R+1 4 chambres)", new Date("2026-12-01T09:15:00Z"));
p = creerVersion(p, { description: "Esquisse remise au client", date: new Date("2026-12-02T10:00:00Z") });
// modification entre A et B : la porte d'entrée élargie, puis version B
const porte = p.portes[0];
p = { ...p, portes: p.portes.map((o) => (o.id === porte.id ? { ...o, largeur: o.largeur + 0.1 } : o)) };
p = creerVersion(p, { description: "Porte d'entrée élargie à la demande du client", date: new Date("2026-12-20T16:30:00Z") });
// modification après B : une fenêtre élargie (repérée par un triangle C)
const fen = p.fenetres[0];
p = { ...p, fenetres: p.fenetres.map((o) => (o.id === fen.id ? { ...o, largeur: o.largeur + 0.2 } : o)) };

const d = genererDossier(p, { date: "30/12/2026" });
const choix: [string, (id: string) => boolean][] = [
  ["v1.7-plan-cote", (id) => /^niveau-niv-0-50$/.test(id)],
  ["v1.7-facade-cotee", (id) => id.startsWith("facade-")],
  ["v1.7-planche-normes", (id) => id === "normes"],
  ["v1.7-devis-avec-sources", (id) => id === "devis"],
  ["v1.7-fiche-de-suivi", (id) => id === "suivi"],
];
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
(async () => {
  const nav = await chromium.launch();
  const page = await nav.newPage({ viewport: { width: 1600, height: 1131 }, deviceScaleFactor: 2 });
  for (const [nom, test] of choix) {
    const pl = d.planches.find((x) => test(x.id));
    if (!pl) {
      console.log(`  ✗ ${nom} : planche introuvable`);
      continue;
    }
    const svg = plancheVersSvg(pl, { largeurPx: 1600 });
    await page.setViewportSize({ width: 1600, height: Math.round((1600 * pl.hauteur) / pl.largeur) });
    await page.setContent(`<html><body style="margin:0">${svg}</body></html>`);
    await page.screenshot({ path: path.join(sortie, `${nom}.png`) });
    console.log(`  ✓ ${nom}.png (${pl.numero} ${pl.titre})`);
  }
  writeFileSync(path.join(sortie, "v1.7-projet-suivi.json"), JSON.stringify(p, null, 1));
  await nav.close();
})();
