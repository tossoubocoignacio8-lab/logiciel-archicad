// audit-perf.cjs — audit en ligne : performances sur un ordinateur modeste (processeur ralenti ×4)
// et contrôle du dossier complet (planches, cartouche, échelles, mention, visas, exports).
// Lancer : node tests/audit-perf.cjs <dossier> <projet-r2.json> <projet-r1-4ch.json>
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const URL = process.env.URL_EN_LIGNE || "https://logiciel-archicad.vercel.app";
const [dossier = "perf", fichierR2, fichierR1] = process.argv.slice(2);
fs.mkdirSync(dossier, { recursive: true });
const mesures = {};
let echecs = 0;
const verifier = (ok, nom, detail = "") => {
  console.log(`${ok ? "✓" : "✗"} ${nom}${detail ? ` — ${detail}` : ""}`);
  if (!ok) echecs++;
};
const ouvrirJSON = async (page, fichier) => {
  await page.setInputFiles('input[type="file"][accept*="json"]', fichier);
  await page.waitForTimeout(1000);
};
// mesure la fluidité : intervalles entre images pendant une action
const fluidite = async (page, action) => {
  await page.evaluate(() => {
    window.__images = [];
    const boucle = (t) => {
      window.__images.push(t);
      if (window.__images.length < 2000 && !window.__stop) requestAnimationFrame(boucle);
    };
    window.__stop = false;
    requestAnimationFrame(boucle);
  });
  await action();
  return page.evaluate(() => {
    window.__stop = true;
    const t = window.__images;
    const d = t.slice(1).map((v, i) => v - t[i]).sort((a, b) => a - b);
    return { ips: Math.round(((t.length - 1) * 1000) / (t.at(-1) - t[0])), p95: Math.round(d[Math.floor(d.length * 0.95)] ?? 0), pire: Math.round(d.at(-1) ?? 0) };
  });
};

(async () => {
  const nav = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await nav.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("dialog", (d) => d.accept());
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });

  // ---------------------------------------------------------------- 1. Poids du démarrage (sans cache, sans ralentissement)
  await page.goto(URL);
  await page.waitForSelector('[data-testid="plan2d"] svg');
  const poids = await page.evaluate(() => {
    const r = performance.getEntriesByType("resource");
    const js = r.filter((e) => /\.js(\?|$)/.test(e.name));
    const css = r.filter((e) => /\.css(\?|$)/.test(e.name));
    const somme = (l, k) => Math.round(l.reduce((s, e) => s + (e[k] || 0), 0) / 1024);
    const nav = performance.getEntriesByType("navigation")[0];
    return { jsKo: somme(js, "transferSize"), jsDecodeKo: somme(js, "decodedBodySize"), nbJs: js.length, cssKo: somme(css, "transferSize"), htmlKo: Math.round((nav?.transferSize ?? 0) / 1024) };
  });
  mesures.demarrage = poids;
  verifier(poids.jsKo < 600, `JavaScript au démarrage : ${poids.jsKo} ko transférés (${poids.jsDecodeKo} ko décompressés, ${poids.nbJs} fichiers), CSS ${poids.cssKo} ko, HTML ${poids.htmlKo} ko`);

  // ---------------------------------------------------------------- 2. Processeur ralenti ×4 : chargement
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: false });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const t0 = Date.now();
  await page.goto(URL);
  await page.waitForSelector('[data-testid="plan2d"] svg');
  const tCharge = Date.now() - t0;
  const vitals = await page.evaluate(() => {
    const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime;
    const nav = performance.getEntriesByType("navigation")[0];
    return { fcp: Math.round(fcp ?? 0), domInteractif: Math.round(nav?.domInteractive ?? 0), charge: Math.round(nav?.loadEventEnd ?? 0) };
  });
  mesures.chargementX4 = { atelierMs: tCharge, ...vitals };
  verifier(tCharge < 8000, `CPU ×4 : atelier utilisable en ${(tCharge / 1000).toFixed(1)} s (premier affichage ${vitals.fcp} ms, page chargée ${vitals.charge} ms)`);

  // ---------------------------------------------------------------- 3. CPU ×4 : 2D sur le R+2 en L
  await ouvrirJSON(page, fichierR2);
  const svg = await page.locator('[data-testid="plan2d"] svg').first().boundingBox();
  const cx = svg.x + svg.width / 2, cy = svg.y + svg.height / 2;
  const zoom2d = await fluidite(page, async () => {
    await page.mouse.move(cx, cy);
    for (let i = 0; i < 12; i++) {
      await page.mouse.wheel(0, i < 6 ? -200 : 200);
      await page.waitForTimeout(60);
    }
  });
  const pan2d = await fluidite(page, async () => {
    await page.keyboard.down("Space").catch(() => {});
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(cx + 250, cy + 120, { steps: 40 });
    await page.mouse.up({ button: "middle" });
    await page.keyboard.up("Space").catch(() => {});
  });
  mesures.plan2dX4 = { zoom: zoom2d, deplacement: pan2d };
  verifier(zoom2d.ips >= 20 && pan2d.ips >= 20, `CPU ×4, plan R+2 : zoom ${zoom2d.ips} img/s (pire ${zoom2d.pire} ms), déplacement ${pan2d.ips} img/s (pire ${pan2d.pire} ms)`);

  // ---------------------------------------------------------------- 4. CPU ×4 : 3D du R+2 en qualité basse
  const t3 = Date.now();
  await page.click('button[role="tab"]:has-text("3D")');
  await page.waitForSelector('[data-testid="vue3d"] canvas', { timeout: 60000 });
  await page.waitForFunction(() => window.__ossature3d?.stats?.appels > 0, null, { timeout: 60000 });
  const tOuverture3d = Date.now() - t3;
  await page.click('[data-testid="outil-reglages"]');
  await page.locator('[data-testid="qualite"]').selectOption("basse");
  await page.click('[data-testid="outil-reglages"]');
  await page.waitForTimeout(1500);
  const fpsBasseX4 = await page.evaluate(() => window.__ossature3d.mesurerFps(4000));
  const stats = await page.evaluate(() => window.__ossature3d.stats);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  const fpsBasse = await page.evaluate(() => window.__ossature3d.mesurerFps(3000));
  await page.click('[data-testid="outil-reglages"]');
  await page.locator('[data-testid="qualite"]').selectOption("moyenne");
  await page.click('[data-testid="outil-reglages"]');
  await page.waitForTimeout(1500);
  const fpsMoyenne = await page.evaluate(() => window.__ossature3d.mesurerFps(3000));
  await page.click('[data-testid="outil-reglages"]');
  await page.locator('[data-testid="qualite"]').selectOption("auto");
  await page.click('[data-testid="outil-reglages"]');
  await page.locator('[data-testid="vue3d"] canvas').screenshot({ path: path.join(dossier, "perf-3d-r2.png") });
  mesures.vue3d = { ouvertureX4Ms: tOuverture3d, basseX4: +fpsBasseX4.toFixed(1), basse: +fpsBasse.toFixed(1), moyenne: +fpsMoyenne.toFixed(1), appels: stats.appels, triangles: stats.triangles, elements: stats.elements };
  verifier(fpsBasseX4 >= 10, `3D R+2 (rendu logiciel sans carte graphique) : basse ×4 ${fpsBasseX4.toFixed(1)} img/s, basse ${fpsBasse.toFixed(1)}, moyenne ${fpsMoyenne.toFixed(1)} — ${stats.appels} appels, ${Math.round(stats.triangles / 1000)} k triangles, ouverture ${(tOuverture3d / 1000).toFixed(1)} s`);

  // ---------------------------------------------------------------- 5. CPU ×4 : dossier complet du R+1 4 chambres
  await page.click('button[role="tab"]:has-text("Plan 2D")');
  await ouvrirJSON(page, fichierR1);
  if (await page.locator("text=J'ai vérifié").count()) await page.click("text=J'ai vérifié");
  await page.click("text=Valider le projet");
  await page.waitForSelector('[data-testid="vue3d"] canvas', { timeout: 30000 });
  await page.waitForTimeout(1000);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.click('[data-testid="bouton-generer-dossier"]');
  await page.waitForSelector('[data-testid="onglet-dossier"]');
  const tD = Date.now();
  await page.waitForSelector('[data-testid="resume-dossier"]', { timeout: 300000 });
  const tDossier = Date.now() - tD;
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  const planches = await page.locator('[data-testid="liste-planches"] li').allInnerTexts();
  mesures.dossierX4 = { ms: tDossier, planches: planches.length };
  verifier(planches.length >= 30, `CPU ×4 : dossier du R+1 4 chambres généré en ${(tDossier / 1000).toFixed(1)} s (${planches.length} planches)`);
  const problemes = await page.locator('[data-testid="problemes-dossier"]').innerText().catch(() => "(aucun bloc de contrôle)");
  verifier(problemes.length > 0, "contrôle avant export affiché", problemes.replace(/\s+/g, " ").slice(0, 200));
  mesures.controle = problemes.replace(/\s+/g, " ").slice(0, 600);

  // chaque planche : cartouche, échelle, mention « document indicatif », visas
  const bilan = [];
  for (let i = 0; i < planches.length; i++) {
    await page.click(`[data-testid="liste-planches"] li >> nth=${i}`);
    await page.waitForTimeout(120);
    const t = await page.locator('[data-testid="apercu-planche"] svg').first().evaluate((s) => [...s.querySelectorAll("text")].map((e) => e.textContent).join(" | "));
    bilan.push({
      planche: planches[i].replace(/\s+/g, " ").trim(),
      cartouche: /TITRE DE LA PLANCHE/.test(t),
      echelle: /1\/\d+|sans échelle/i.test(t),
      indicatif: /DOCUMENT INDICATIF/.test(t),
      visas: /VISA ARCHITECTE/.test(t) && /VISA INGÉNIEUR/.test(t),
    });
    if (/Façade|Coupe A|R\+1 au 1\/100|Devis|Métré|Tableau des surfaces/.test(planches[i]) && !bilan.some((b) => b.capture === planches[i])) {
      await page.locator('[data-testid="apercu-planche"]').screenshot({ path: path.join(dossier, `dossier-${String(i + 1).padStart(2, "0")}.png`) });
    }
  }
  mesures.planches = bilan;
  const sansCartouche = bilan.filter((b) => !b.cartouche).map((b) => b.planche);
  // tableaux, notice et perspectives : pas d'échelle (normal)
  const sansEchelle = bilan.filter((b) => !b.echelle && !/^D\d|^00|Tableau/.test(b.planche)).map((b) => b.planche);
  const sansMention = bilan.filter((b) => !b.indicatif).map((b) => b.planche);
  const sansVisa = bilan.filter((b) => !b.visas).map((b) => b.planche);
  verifier(sansCartouche.length === 0, `cartouche sur chaque planche`, sansCartouche.join(", "));
  verifier(sansEchelle.length === 0, `échelle indiquée sur chaque planche`, sansEchelle.join(", "));
  verifier(sansVisa.length === 0, `zones de visa (architecte, ingénieur) sur chaque planche`, sansVisa.join(", "));
  mesures.sansMention = sansMention;
  const techniques = bilan.filter((b) => /^T\d|Métré|Devis|Détails/.test(b.planche));
  verifier(techniques.length > 0 && techniques.every((b) => b.indicatif), `mention « Document indicatif » sur les ${techniques.length} planches techniques, métrés et devis`, `absente de ${sansMention.length} planches d'architecture et documents (choix de la V1.6)`);

  // exports
  const telecharge = async (id) => {
    const [d] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }), page.click(`[data-testid="${id}"]`)]);
    const f = path.join(dossier, d.suggestedFilename());
    await d.saveAs(f);
    return { nom: d.suggestedFilename(), octets: fs.readFileSync(f) };
  };
  const tPdf = Date.now();
  const pdf = await telecharge("export-pdf-dossier");
  const pagesPdf = (pdf.octets.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;
  verifier(pdf.octets.slice(0, 5).toString() === "%PDF-" && pagesPdf === planches.length, `PDF du dossier : ${pagesPdf} pages, ${(pdf.octets.length / 1e6).toFixed(1)} Mo, ${((Date.now() - tPdf) / 1000).toFixed(1)} s`);
  await page.click('[data-testid="liste-planches"] li >> text=/Plan du rez-de-chaussée non meublé/ >> nth=0');
  await page.waitForTimeout(300);
  const dxf = (await telecharge("export-dxf")).octets.toString();
  verifier(dxf.includes("\nMURS\n"), "DXF avec calques");
  const ifc = (await telecharge("export-ifc-enrichi")).octets.toString();
  verifier(ifc.startsWith("ISO-10303-21") && /IFCBUILDINGSTOREY\(/.test(ifc), `IFC enrichi (${(ifc.match(/IFCBUILDINGSTOREY\(/g) ?? []).length} niveaux, ${(ifc.match(/IFCWALL/g) ?? []).length} murs)`);
  const csv = await telecharge("export-csv");
  verifier(csv.octets.length > 100, `CSV (${csv.nom}, ${csv.octets.length} octets)`);
  fs.writeFileSync(path.join(dossier, "_csv.txt"), csv.octets);
  const xlsx = await telecharge("export-xlsx");
  verifier(xlsx.octets.slice(0, 2).toString() === "PK", `XLSX (${xlsx.nom})`);
  await page.screenshot({ path: path.join(dossier, "dossier-onglet.png") });

  verifier(erreurs.length === 0, "aucune erreur JavaScript", erreurs.slice(0, 3).join(" | "));
  fs.writeFileSync(path.join(dossier, "perf.json"), JSON.stringify(mesures, null, 1));
  console.log(echecs ? `\n${echecs} vérification(s) en échec` : "\nTout est OK");
  await nav.close();
  process.exit(echecs ? 1 : 0);
})();
