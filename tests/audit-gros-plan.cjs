// audit-gros-plan.cjs — audit en ligne : gros projet (R+3, 312 meubles) et saisies invalides dans les propriétés.
// Lancer : node tests/audit-gros-plan.cjs <dossier> <projet-r3.json>
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const URL = process.env.URL_EN_LIGNE || "https://logiciel-archicad.vercel.app";
const [dossier = "gros", fichier] = process.argv.slice(2);
fs.mkdirSync(dossier, { recursive: true });
let echecs = 0;
const mesures = {};
const verifier = (ok, nom, detail = "") => {
  console.log(`${ok ? "✓" : "✗"} ${nom}${detail ? ` — ${detail}` : ""}`);
  if (!ok) echecs++;
};
const lire = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("ossature:projet:v1")));

(async () => {
  const nav = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await nav.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(e.message));
  page.on("dialog", (d) => d.accept());
  const cdp = await ctx.newCDPSession(page);
  await page.goto(URL);
  await page.waitForSelector('[data-testid="plan2d"] svg');

  // ---------------------------------------------------------------- 1. Gros projet : ouverture, plan, niveaux
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const t0 = Date.now();
  await page.setInputFiles('input[type="file"][accept*="json"]', fichier);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("ossature:projet:v1") || "{}").mobilier?.length > 300, null, { timeout: 60000 });
  const tOuvre = Date.now() - t0;
  const p = await lire(page);
  verifier(p.niveaux.length === 4 && p.mobilier.length === 312, `CPU ×4 : R+3 (${p.murs.length} murs, ${p.mobilier.length} meubles, ${p.niveaux.length} niveaux) ouvert et sauvegardé en ${(tOuvre / 1000).toFixed(1)} s`);
  const options = await page.locator('[data-testid="niveau-actif"] option').count();
  const tN = Date.now();
  for (let i = 0; i < options; i++) {
    await page.locator('[data-testid="niveau-actif"]').selectOption({ index: i });
    await page.waitForTimeout(50);
  }
  const tNiveaux = (Date.now() - tN) / options;
  verifier(tNiveaux < 1500, `CPU ×4 : changement de niveau en ${Math.round(tNiveaux)} ms en moyenne`);
  // fluidité du zoom
  const svg = await page.locator('[data-testid="plan2d"] svg').first().boundingBox();
  await page.evaluate(() => {
    window.__t = [];
    window.__stop = false;
    const b = (t) => { window.__t.push(t); if (!window.__stop) requestAnimationFrame(b); };
    requestAnimationFrame(b);
  });
  await page.mouse.move(svg.x + svg.width / 2, svg.y + svg.height / 2);
  for (let i = 0; i < 10; i++) {
    await page.mouse.wheel(0, i < 5 ? -200 : 200);
    await page.waitForTimeout(60);
  }
  const zoom = await page.evaluate(() => {
    window.__stop = true;
    const t = window.__t;
    const d = t.slice(1).map((v, i) => v - t[i]);
    return { ips: Math.round(((t.length - 1) * 1000) / (t.at(-1) - t[0])), pire: Math.round(Math.max(...d)) };
  });
  verifier(zoom.ips >= 15, `CPU ×4 : zoom du plan meublé ${zoom.ips} img/s (pire image ${zoom.pire} ms)`);
  await page.screenshot({ path: path.join(dossier, "gros-plan-r3-2d.png") });

  // ---------------------------------------------------------------- 2. Gros projet en 3D
  const t3 = Date.now();
  await page.click('button[role="tab"]:has-text("3D")');
  await page.waitForFunction(() => window.__ossature3d?.stats?.appels > 0, null, { timeout: 90000 });
  const tOuv3d = Date.now() - t3;
  await page.click('[data-testid="outil-reglages"]');
  await page.locator('[data-testid="qualite"]').selectOption("basse");
  await page.click('[data-testid="outil-reglages"]');
  await page.waitForTimeout(1500);
  const fpsX4 = await page.evaluate(() => window.__ossature3d.mesurerFps(4000));
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  const fps = await page.evaluate(() => window.__ossature3d.mesurerFps(3000));
  const st = await page.evaluate(() => window.__ossature3d.stats);
  await page.locator('[data-testid="vue3d"] canvas').screenshot({ path: path.join(dossier, "gros-plan-r3-3d.png") });
  mesures.gros3d = { ouvertureX4Ms: tOuv3d, basseX4: +fpsX4.toFixed(1), basse: +fps.toFixed(1), appels: st.appels, triangles: st.triangles };
  verifier(fpsX4 >= 8, `3D du R+3 meublé (rendu logiciel) : ${fpsX4.toFixed(1)} img/s en basse ×4, ${fps.toFixed(1)} sans ralentissement — ${st.appels} appels, ${Math.round(st.triangles / 1000)} k triangles, ouverte en ${(tOuv3d / 1000).toFixed(1)} s`);
  await page.click('[data-testid="outil-reglages"]');
  await page.locator('[data-testid="qualite"]').selectOption("auto");
  await page.click('[data-testid="outil-reglages"]');
  await page.click('button[role="tab"]:has-text("Plan 2D")');

  // ---------------------------------------------------------------- 3. Saisies invalides dans les propriétés d'un mur
  // on essaie les murs du rez-de-chaussée jusqu'à en sélectionner un (les meubles peuvent cacher le milieu d'un mur)
  await page.locator('[data-testid="niveau-actif"]').selectOption(p.niveaux[0].id);
  await page.waitForTimeout(300);
  await page.click('[data-outil="selection"]').catch(() => {});
  let mur = null;
  for (const m of p.murs.filter((m) => m.niveauId === p.niveaux[0].id)) {
    for (const f of [0.5, 0.25, 0.75]) {
      const pt = await page.evaluate(([x, y]) => {
        const s = document.querySelector('[data-testid="plan2d"] svg');
        const [vx, vy, vw, vh] = s.getAttribute("viewBox").split(" ").map(Number);
        const r = s.getBoundingClientRect();
        return { x: r.left + ((x - vx) / vw) * r.width, y: r.top + ((-y - vy) / vh) * r.height };
      }, [m.debut.x + (m.fin.x - m.debut.x) * f, m.debut.y + (m.fin.y - m.debut.y) * f]);
      await page.mouse.click(pt.x, pt.y);
      await page.waitForTimeout(150);
      if (await page.locator('[data-testid="proprietes"] h2', { hasText: "Mur" }).count()) { mur = m; break; }
    }
    if (mur) break;
  }
  await page.click('[data-onglet-droit="proprietes"]').catch(() => {});
  await page.waitForTimeout(300);
  mur ??= p.murs[0];
  const champ = page.locator('label.champ:has-text("Épaisseur") input').first();
  if (await champ.count()) {
    const essais = [];
    for (const v of ["-5", "abc", "1e9", "", "0,2"]) {
      await champ.fill("");
      if (v) await champ.type(v).catch(() => {});
      await champ.press("Enter");
      await page.waitForTimeout(700);
      const q = await lire(page);
      const e = q.murs.find((m) => m.id === mur.id)?.epaisseur;
      essais.push(`« ${v} » → ${e}`);
    }
    const final = (await lire(page)).murs.find((m) => m.id === mur.id)?.epaisseur;
    verifier(essais.every((s) => /→ (0\.\d+|1(\.5)?)$/.test(s)) && Math.abs(final - 0.2) < 1e-6, "épaisseur de mur : valeurs négatives, lettres, énormes ou vides ramenées dans les bornes", essais.join(" ; "));
  } else verifier(false, "champ Épaisseur introuvable (mur non sélectionné)");
  await page.keyboard.press("Escape");
  // la page se recharge : le projet reste lisible (aucune valeur invalide sauvegardée)
  await page.reload();
  await page.waitForSelector('[data-testid="plan2d"] svg');
  verifier((await lire(page)).mobilier.length === 312, "rechargement : le gros projet est toujours là");

  verifier(erreurs.length === 0, "aucune erreur JavaScript", erreurs.slice(0, 3).join(" | "));
  fs.writeFileSync(path.join(dossier, "gros-plan.json"), JSON.stringify(mesures, null, 1));
  console.log(echecs ? `\n${echecs} vérification(s) en échec` : "\nTout est OK");
  await nav.close();
  process.exit(echecs ? 1 : 0);
})();
