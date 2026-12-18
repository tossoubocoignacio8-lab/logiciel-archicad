// Conception réelle sur le site en ligne : intercepte la réponse de /api/ia, puis capture le plan 2D.
const { chromium } = require("playwright");
const fs = require("fs");
const URL = "https://logiciel-archicad.vercel.app";
const DEMANDE = "maison de plain-pied de 120 m², 3 chambres, salon ouvert sur la cuisine, 2 salles d'eau";
(async () => {
  const nav = await chromium.launch();
  const page = await nav.newPage({ viewport: { width: 1500, height: 950 }, deviceScaleFactor: 2 });
  await page.goto(URL);
  await page.waitForSelector('[data-testid="plan2d"] svg');
  await page.click('button[role="tab"]:has-text("L\'IA conçoit")');
  await page.fill('[data-testid="conception-ia"] textarea', DEMANDE);
  const t0 = Date.now();
  const attente = page.waitForResponse((r) => r.url().endsWith("/api/ia") && r.request().method() === "POST", { timeout: 300000 });
  await page.click("text=Concevoir le plan");
  const rep = await attente;
  const corps = await rep.json();
  const totalNavigateur = Date.now() - t0;
  await page.waitForSelector('[data-testid="bandeau-verification"]', { timeout: 30000 });
  await page.waitForTimeout(1500);
  const resume = {
    statut: rep.status(),
    totalNavigateurMs: totalNavigateur,
    dureeServeurMs: corps.dureeMs,
    ia: corps.ia,
    appels: corps.appels,
    essais: corps.essais,
    depuisCache: corps.depuisCache,
    tentatives: corps.tentatives,
    message: corps.message,
    rapport: corps.verification && { nbErreurs: corps.verification.rapport.nbErreurs, nbAvertissements: corps.verification.rapport.nbAvertissements, problemes: corps.verification.rapport.problemes?.map((p) => `${p.gravite} — ${p.message}`), controles: corps.verification.rapport.controles?.map((c) => `${c.erreurs ? "ERREUR" : c.avertissements ? "avertissement" : "OK"} — ${c.libelle}`) },
    corrections: corps.verification?.corrections,
    programme: corps.programme && corps.programme.pieces.map((p) => `${p.type} ${Math.round((p.cible ?? 0) * 10) / 10} m²`),
    pieces: corps.projet?.pieces.map((p) => p.nom),
    nbMurs: corps.projet?.murs.length, nbPortes: corps.projet?.portes.length, nbFenetres: corps.projet?.fenetres.length, nbMeubles: corps.projet?.mobilier.length,
    erreur: corps.erreur, code: corps.code,
  };
  fs.writeFileSync(process.argv[2] + "/resultat.json", JSON.stringify(resume, null, 2));
  fs.writeFileSync(process.argv[2] + "/projet.json", JSON.stringify(corps.projet ?? null));
  await page.screenshot({ path: process.argv[2] + "/atelier.png" });
  await page.locator('[data-testid="plan2d"]').screenshot({ path: process.argv[2] + "/plan2d.png" });
  console.log(JSON.stringify(resume, null, 2));
  await nav.close();
})();
