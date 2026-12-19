// audit-conceptions.cjs — audit en ligne : 6 conceptions réelles, 2 retouches, 2 questions de génie civil, cache.
// Lancer : node tests/audit-conceptions.cjs <dossier>   (URL_EN_LIGNE pour un autre site)
// Écrit <dossier>/conceptions.json (mesures) et <dossier>/projet-<n>.json (plans obtenus, pour l'analyse de qualité).
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const URL = process.env.URL_EN_LIGNE || "https://logiciel-archicad.vercel.app";
const dossier = process.argv[2] || "audit";
fs.mkdirSync(dossier, { recursive: true });

const DEMANDES = [
  { id: "studio", texte: "studio de 30 m²" },
  { id: "t3", texte: "T3 de 70 m²" },
  { id: "r1-120", texte: "maison R+1 de 120 m²" },
  { id: "r1-4ch", texte: "maison R+1 de 4 chambres avec balcon et toiture-terrasse accessible" },
  { id: "r2-l", texte: "maison R+2 en L avec toiture 4 versants en tôle", retouche: "ajoute une fenêtre dans la chambre 1" },
  { id: "pente", texte: "maison sur terrain en pente de 8 %", retouche: "mets du carrelage 60x60 dans le séjour" },
];

const lireProjet = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("ossature:projet:v1")));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const nav = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await nav.newPage({ viewport: { width: 1500, height: 950 } });
  const erreursPage = [];
  page.on("pageerror", (e) => erreursPage.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(URL);
  await page.waitForSelector('[data-testid="plan2d"] svg');
  const resultats = [];

  for (const [n, d] of DEMANDES.entries()) {
    await page.click('button[role="tab"]:has-text("L\'IA conçoit")');
    await page.fill('[data-testid="conception-ia"] textarea', d.texte);
    const t0 = Date.now();
    const attente = page.waitForResponse((r) => r.url().endsWith("/api/ia") && r.request().method() === "POST", { timeout: 300000 });
    await page.click("text=Concevoir le plan");
    const rep = await attente;
    const corps = await rep.json().catch(() => ({}));
    const tempsMs = Date.now() - t0;
    await page.waitForSelector('[data-testid="bandeau-verification"]', { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const projet = await lireProjet(page);
    fs.writeFileSync(path.join(dossier, `projet-${d.id}.json`), JSON.stringify(projet));
    const rapport = corps.verification?.rapport;
    const s = rapport?.surfaces;
    const r = {
      demande: d.texte,
      statut: rep.status(),
      fournisseur: corps.ia ? `${corps.ia.fournisseur} ${corps.ia.modele}` : corps.erreur ? `erreur : ${corps.erreur}` : "sans IA",
      id: corps.ia?.id,
      tempsMs,
      dureeServeurMs: corps.dureeMs,
      appels: corps.appels,
      essais: corps.essais,
      depuisCache: corps.depuisCache,
      message: corps.message,
      erreurs: rapport?.nbErreurs,
      avertissements: rapport?.nbAvertissements,
      problemes: rapport?.problemes?.map((p) => `${p.gravite} — ${p.message}`),
      niveaux: projet.niveaux?.length ?? 1,
      surfaces: s && { habitable: s.habitable, parNiveau: s.niveaux.map((x) => x.habitable), cible: s.cible?.attendu, ecart: s.cible?.ecart, dansTolerance: s.cible?.dansTolerance, circulations: s.partCirculations, interpretation: s.cible?.interpretation },
      programme: corps.programme && { niveaux: corps.programme.niveaux, pieces: corps.programme.pieces?.map((p) => `${p.type}${p.niveau !== undefined ? "@" + p.niveau : ""} ${Math.round((p.cible ?? 0) * 10) / 10}`), toiture: corps.programme.toiture, terrain: corps.programme.terrain, surfaceHabitable: corps.programme.surfaceHabitable },
      pieces: projet.pieces.map((p) => p.nom),
      elements: { murs: projet.murs.length, portes: projet.portes.length, fenetres: projet.fenetres.length, meubles: projet.mobilier.length, escaliers: projet.escaliers?.length ?? 0, gardeCorps: projet.gardeCorps?.length ?? 0, toitures: projet.toitures?.length ?? 0, luminaires: projet.luminaires?.length ?? 0, rampes: projet.rampes?.length ?? 0, pente: !!projet.terrain?.altitudes },
    };
    await page.screenshot({ path: path.join(dossier, `conception-${n + 1}-${d.id}-2d.png`) });
    // 3D
    await page.click('button[role="tab"]:has-text("3D")').catch(() => {});
    await page.waitForSelector('[data-testid="vue3d"] canvas', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(dossier, `conception-${n + 1}-${d.id}-3d.png`) });
    await page.click('button[role="tab"]:has-text("Plan 2D")').catch(() => {});

    // retouche
    if (d.retouche) {
      if (await page.locator("text=J'ai vérifié").count()) await page.click("text=J'ai vérifié");
      await page.click('button[role="tab"]:has-text("Je dessine")').catch(() => {});
      const avant = await lireProjet(page);
      await page.fill('[data-testid="demande-ia"] textarea', d.retouche);
      const t1 = Date.now();
      const a2 = page.waitForResponse((x) => x.url().endsWith("/api/ia") && x.request().method() === "POST", { timeout: 300000 });
      await page.click('[data-testid="demande-ia"] button.principal');
      const rep2 = await a2;
      const c2 = await rep2.json().catch(() => ({}));
      await page.waitForTimeout(2000);
      const apres = await lireProjet(page);
      r.retouche = {
        demande: d.retouche,
        statut: rep2.status(),
        fournisseur: c2.ia ? `${c2.ia.fournisseur} ${c2.ia.modele}` : `erreur : ${c2.erreur}`,
        tempsMs: Date.now() - t1,
        appels: c2.appels,
        essais: c2.essais,
        message: c2.message,
        erreurs: c2.verification?.rapport?.nbErreurs,
        fenetres: `${avant.fenetres.length} → ${apres.fenetres.length}`,
        solSejour: apres.pieces.filter((p) => /séjour/i.test(p.nom)).map((p) => p.materiauSol),
        niveauxConserves: (apres.niveaux?.length ?? 1) === (avant.niveaux?.length ?? 1),
        murs: `${avant.murs.length} → ${apres.murs.length}`,
      };
      fs.writeFileSync(path.join(dossier, `projet-${d.id}-retouche.json`), JSON.stringify(apres));
      await page.screenshot({ path: path.join(dossier, `conception-${n + 1}-${d.id}-retouche.png`) });
    }
    if (await page.locator("text=J'ai vérifié").count()) await page.click("text=J'ai vérifié");
    resultats.push(r);
    console.log(JSON.stringify({ demande: r.demande, fournisseur: r.fournisseur, tempsMs: r.tempsMs, appels: r.appels, erreurs: r.erreurs, surfaces: r.surfaces, retouche: r.retouche && { f: r.retouche.fournisseur, t: r.retouche.tempsMs, e: r.retouche.erreurs, fen: r.retouche.fenetres, sol: r.retouche.solSejour } }));
    fs.writeFileSync(path.join(dossier, "conceptions.json"), JSON.stringify({ resultats }, null, 1));
    await pause(4000); // laisse respirer les quotas par minute
  }

  // Cache : la même conception une deuxième fois ne rappelle pas l'IA
  await page.click('button[role="tab"]:has-text("L\'IA conçoit")');
  await page.fill('[data-testid="conception-ia"] textarea', DEMANDES[0].texte);
  const ac = page.waitForResponse((r) => r.url().endsWith("/api/ia") && r.request().method() === "POST", { timeout: 300000 });
  const tc = Date.now();
  await page.click("text=Concevoir le plan");
  const cc = await (await ac).json().catch(() => ({}));
  const cache = { depuisCache: cc.depuisCache, appels: cc.appels, tempsMs: Date.now() - tc, fournisseur: cc.ia && `${cc.ia.fournisseur} ${cc.ia.modele}` };
  console.log("cache", JSON.stringify(cache));
  await page.waitForTimeout(1500);
  if (await page.locator("text=J'ai vérifié").count()) await page.click("text=J'ai vérifié");

  // Génie civil : une question simple, puis une avec l'étude de sol remplie
  await page.click('button[role="tab"]:has-text("Je dessine")').catch(() => {});
  await page.click('[data-onglet-droit="genie"]');
  const gc = [];
  const question = async (q) => {
    const avant = await page.locator('[data-testid="message-assistant"]').count();
    const t = Date.now();
    const a = page.waitForResponse((r) => r.url().endsWith("/api/discussion"), { timeout: 300000 });
    await page.fill('[data-testid="question-gc"]', q);
    await page.click('[data-testid="envoyer-gc"]');
    const rr = await a;
    const c = await rr.json().catch(() => ({}));
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid="message-assistant"]').length > n, avant, { timeout: 60000 }).catch(() => {});
    const texte = c.reponse ?? c.erreur ?? "";
    gc.push({ question: q, statut: rr.status(), fournisseur: c.ia ? `${c.ia.fournisseur} ${c.ia.modele}` : `erreur : ${c.erreur}`, tempsMs: Date.now() - t, longueur: texte.length, propositions: c.propositions?.length ?? 0, extrait: texte.slice(0, 300) });
  };
  await question("Quelle épaisseur de dalle pour le plancher de l'étage de cette maison ?");
  await page.click('[data-testid="ouvrir-etude-sol"]');
  const champs = await page.locator("[data-champ-sol]").evaluateAll((els) => els.map((e) => ({ cle: e.getAttribute("data-champ-sol"), type: e.getAttribute("type") })));
  const valeurs = { contrainte: "1.5", nature: "argile gonflante", nappe: "1.2", profondeur: "1.5", portance: "1.5" };
  for (const c of champs) {
    const k = Object.keys(valeurs).find((v) => c.cle.toLowerCase().includes(v));
    await page.fill(`[data-champ-sol="${c.cle}"]`, k ? valeurs[k] : c.type === "number" ? "1.5" : "argile gonflante");
  }
  await question("Avec cette étude de sol, quelles fondations recommandes-tu ?");
  gc[1].etudeSol = champs.map((c) => c.cle);
  gc[1].tientCompteDuSol = /argil|nappe|1[,.]5|gonfl/i.test(gc[1].extrait + (await page.locator('[data-testid="message-assistant"]').last().innerText()));
  await page.screenshot({ path: path.join(dossier, "genie-civil-etude-sol.png") });
  console.log("gc", JSON.stringify(gc.map((g) => ({ q: g.question, f: g.fournisseur, t: g.tempsMs, l: g.longueur, sol: g.tientCompteDuSol }))));

  fs.writeFileSync(path.join(dossier, "conceptions.json"), JSON.stringify({ resultats, cache, genieCivil: gc, erreursPage }, null, 1));
  console.log("erreurs JavaScript :", erreursPage.length ? erreursPage : "aucune");
  await nav.close();
})();
