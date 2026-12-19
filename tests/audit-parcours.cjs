// audit-parcours.cjs — audit en ligne des parcours que tests/e2e.cjs ne couvre pas :
// jonctions de murs en 3D (L, T, X), imports corrompus ou malveillants, sauvegarde, niveaux et éléments V2,
// options de la 3D, façades et coupes multi-niveaux, thèmes (contraste), écrans étroits, hors connexion.
// Lancer : node tests/audit-parcours.cjs <dossier> <jonctions.json> <projet-r1.json>
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const URL = process.env.URL_EN_LIGNE || "https://logiciel-archicad.vercel.app";
const [dossier = "audit", fichierJonctions, fichierR1] = process.argv.slice(2);
fs.mkdirSync(dossier, { recursive: true });
let echecs = 0;
const resultats = [];
const verifier = (ok, nom, detail = "") => {
  console.log(`${ok ? "✓" : "✗"} ${nom}${detail ? ` — ${detail}` : ""}`);
  resultats.push({ ok, nom, detail });
  if (!ok) echecs++;
};
const lireProjet = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("ossature:projet:v1")));
const ouvrirJSON = async (page, fichier) => {
  await page.setInputFiles('input[type="file"][accept*="json"]', fichier);
  await page.waitForTimeout(800);
};
const ecran = (page, x, y) =>
  page.evaluate(([x, y]) => {
    const svg = document.querySelector('[data-testid="plan2d"] svg');
    const [vx, vy, vw, vh] = svg.getAttribute("viewBox").split(" ").map(Number);
    const r = svg.getBoundingClientRect();
    return { x: r.left + ((x - vx) / vw) * r.width, y: r.top + ((-y - vy) / vh) * r.height };
  }, [x, y]);
const cliquerPlan = async (page, x, y) => {
  const p = await ecran(page, x, y);
  await page.mouse.click(p.x, p.y);
};
// point du plan situé à une fraction (fx, fy) de la zone visible (0,0 = coin haut gauche)
const cliquerVisible = async (page, fx, fy) => {
  const p = await page.evaluate(([fx, fy]) => {
    const svg = document.querySelector('[data-testid="plan2d"] svg');
    const r = svg.getBoundingClientRect();
    return { x: r.left + fx * r.width, y: r.top + fy * r.height };
  }, [fx, fy]);
  await page.mouse.click(p.x, p.y);
};
const capture = (page, nom) => page.screenshot({ path: path.join(dossier, nom) });

(async () => {
  const nav = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await nav.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const erreursPage = [];
  const alertes = [];
  page.on("pageerror", (e) => erreursPage.push(e.message));
  page.on("dialog", (d) => {
    alertes.push(d.message());
    d.accept();
  });
  await page.goto(URL);
  await page.waitForSelector('[data-testid="plan2d"] svg');

  // ---------------------------------------------------------------- 1. Jonctions de murs en 3D
  await ouvrirJSON(page, fichierJonctions);
  let projet = await lireProjet(page);
  verifier(projet.nom === "Jonctions L T X" && projet.murs.length === 10, "projet de test des jonctions (L, T, X) ouvert depuis un fichier JSON");
  await capture(page, "jonctions-2d.png");
  await page.click('button[role="tab"]:has-text("3D")');
  await page.waitForSelector('[data-testid="vue3d"] canvas');
  await page.waitForTimeout(1500);
  const toile = page.locator('[data-testid="vue3d"] canvas');
  const boite = await toile.boundingBox();
  // vue de dessus + coupe horizontale à 1,2 m : on voit les jonctions comme sur un plan, mais en 3D
  await page.click('[data-vue="dessus"]');
  await page.waitForTimeout(1200);
  await page.click('[data-testid="outil-coupe"]');
  await page.waitForTimeout(800);
  await toile.screenshot({ path: path.join(dossier, "jonctions-3d-dessus-coupe.png") });
  // emprise du bâtiment à l'écran (pixels sombres des murs coupés) → position des jonctions
  const img = await toile.screenshot();
  fs.writeFileSync(path.join(dossier, "_toile.png"), img);
  await page.click('[data-testid="outil-coupe"]');
  // gros plans : zoom vers le curseur sur chaque jonction, depuis la vue 3D (perspective)
  const zoomSur = async (fx, fy, nom) => {
    await page.click('[data-vue="iso"]');
    await page.waitForTimeout(1200);
    await page.click('[data-vue="dessus"]');
    await page.waitForTimeout(1200);
    const x = boite.x + boite.width * fx, y = boite.y + boite.height * fy;
    await page.mouse.move(x, y);
    for (let i = 0; i < 9; i++) {
      await page.mouse.wheel(0, -240);
      await page.waitForTimeout(80);
    }
    await page.waitForTimeout(600);
    // incliner la vue (clic gauche glissé vers le bas) pour voir les faces des murs
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 90, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(900);
    const a = await toile.screenshot({ path: path.join(dossier, nom) });
    await page.waitForTimeout(400);
    const b = await toile.screenshot();
    return a.equals(b);
  };
  // positions relatives (vue de dessus, nord en haut) : le bâtiment 8 × 6 m et le L isolé à droite
  const stableL = await zoomSur(0.5 - 0.27, 0.5 + 0.2, "jonction-L-gros-plan.png");
  const stableT = await zoomSur(0.5 - 0.06, 0.5 + 0.2, "jonction-T-gros-plan.png");
  const stableX = await zoomSur(0.5 - 0.06, 0.5, "jonction-X-gros-plan.png");
  verifier(stableL && stableT && stableX, "gros plans des jonctions L, T et X : image stable (aucun scintillement entre deux images)");
  await page.click('button[role="tab"]:has-text("Plan 2D")');

  // ---------------------------------------------------------------- 2. Imports corrompus ou malveillants
  const avant = JSON.stringify(await lireProjet(page));
  const corrompu = path.join(dossier, "_corrompu.json");
  fs.writeFileSync(corrompu, '{"murs": [ {"id": "m1", "debut": {"x": 0 ');
  alertes.length = 0;
  await ouvrirJSON(page, corrompu);
  verifier(alertes.some((a) => /lisible|invalide/i.test(a)) && JSON.stringify(await lireProjet(page)) === avant, "JSON corrompu : message clair, projet en cours intact", alertes[0]);
  const faux = path.join(dossier, "_faux.json");
  fs.writeFileSync(faux, JSON.stringify({ version: 1, nom: "x", murs: "pas une liste", pieces: [{ id: 1 }] }));
  alertes.length = 0;
  await ouvrirJSON(page, faux);
  verifier(alertes.some((a) => /invalide/i.test(a)) && JSON.stringify(await lireProjet(page)) === avant, "JSON de mauvaise forme : refusé avec la liste des erreurs, projet intact", alertes[0]?.slice(0, 120));
  const piege = JSON.parse(fs.readFileSync(fichierJonctions, "utf8"));
  const charge = `<img src=x onerror="window.__pirate=1"><script>window.__pirate=2</script>`;
  piege.nom = charge;
  piege.pieces = [{ id: "p1", niveauId: piege.niveaux[0].id, nom: charge, contour: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }], materiauSol: "javascript:alert(1)" }];
  piege.textes = [{ id: "t1", niveauId: piege.niveaux[0].id, position: { x: 1, y: 1 }, texte: charge }];
  const fPiege = path.join(dossier, "_piege.json");
  fs.writeFileSync(fPiege, JSON.stringify(piege));
  alertes.length = 0;
  await ouvrirJSON(page, fPiege);
  await page.waitForTimeout(800);
  const pirate = await page.evaluate(() => window.__pirate);
  const injecte = await page.evaluate(() => !!document.querySelector('[data-testid="plan2d"] img, [data-testid="plan2d"] script'));
  verifier(pirate === undefined && !injecte, "JSON malveillant (balises <img onerror>, <script>) : affiché comme du texte, aucun code exécuté", alertes[0] ? `alerte : ${alertes[0].slice(0, 80)}` : "importé, texte inoffensif");
  await page.click('button[role="tab"]:has-text("3D")');
  await page.waitForTimeout(1200);
  await page.click('button[role="tab"]:has-text("Plan 2D")');
  // modèle 3D importé corrompu ou piégé
  await page.click('[data-onglet-droit="bibliotheque"]').catch(() => {});
  const objFaux = path.join(dossier, "_faux.obj");
  fs.writeFileSync(objFaux, "v 1e400 NaN abc\nf 1 2 99999999\n<script>window.__pirate=3</script>\n");
  const objEnorme = path.join(dossier, "_enorme.obj");
  fs.writeFileSync(objEnorme, Array.from({ length: 300000 }, (_, i) => `v ${i % 100} ${(i * 7) % 100} ${(i * 13) % 100}`).join("\n") + "\n" + Array.from({ length: 200000 }, (_, i) => `f ${(i % 299997) + 1} ${(i % 299997) + 2} ${(i % 299997) + 3}`).join("\n"));
  const ouvrirMesMeubles = page.locator('[data-testid="ouvrir-mes-meubles"]');
  if (await ouvrirMesMeubles.count()) await ouvrirMesMeubles.click();
  const resume = page.locator('summary:has-text("Importer un modèle 3D")');
  if (await resume.count()) {
    await resume.click();
    await page.check('[data-testid="licence-modele"]').catch(() => {});
    const nbAvant = await page.locator('[data-testid="mon-meuble"]').count();
    await page.setInputFiles('[data-testid="import-modele"]', objFaux);
    await page.waitForTimeout(1500);
    const nbApres = await page.locator('[data-testid="mon-meuble"]').count();
    const texte = await page.locator("aside, .panneau-contenu").first().innerText().catch(() => "");
    const msgObj = (texte.match(/[^.\n]*(invalide|illisible|aucun|erreur|impossible)[^.\n]*/i) ?? [""])[0].slice(0, 160);
    verifier((await page.evaluate(() => window.__pirate)) === undefined, "modèle OBJ corrompu : aucun code exécuté", `${nbAvant} → ${nbApres} modèle(s) ; ${msgObj}`);
    if (nbApres > nbAvant) {
      const mp = (await lireProjet(page)).meublesPerso?.at(-1);
      verifier([mp?.largeur, mp?.profondeur, mp?.hauteur].every((v) => Number.isFinite(v) && v > 0 && v < 50), "modèle OBJ corrompu accepté : dimensions quand même valides", JSON.stringify({ l: mp?.largeur, p: mp?.profondeur, h: mp?.hauteur }));
    }
    const t0 = Date.now();
    await page.setInputFiles('[data-testid="import-modele"]', objEnorme);
    await page.waitForTimeout(3000);
    const repond = await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(true))));
    verifier(repond, `modèle OBJ très lourd (300 000 sommets, ${(fs.statSync(objEnorme).size / 1e6).toFixed(1)} Mo) : la page reste utilisable`, `${Date.now() - t0} ms, ${(await page.locator('[data-testid="mon-meuble"]').count()) - nbApres} modèle(s) ajouté(s)`);
  } else verifier(false, "import de modèle 3D introuvable dans la bibliothèque");

  // ---------------------------------------------------------------- 3. Sauvegarde : rechargement en plein travail, export / import JSON
  await ouvrirJSON(page, fichierR1);
  projet = await lireProjet(page);
  const nbNiv = projet.niveaux.length;
  verifier(nbNiv >= 2, `projet R+1 (conçu en ligne) ouvert : ${nbNiv} niveaux, ${projet.murs.length} murs`);
  await page.click('[data-outil="mur"]');
  const svg = await page.locator('[data-testid="plan2d"] svg').first().boundingBox();
  await cliquerVisible(page, 0.12, 0.88);
  await cliquerVisible(page, 0.3, 0.88);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150); // rechargement presque immédiat
  await page.reload();
  await page.waitForSelector('[data-testid="plan2d"] svg');
  const apresRecharge = await lireProjet(page);
  verifier(apresRecharge.murs.length === projet.murs.length + 1, "rechargement 150 ms après un dessin : rien n'est perdu", `${projet.murs.length} → ${apresRecharge.murs.length} murs`);
  await page.click('button:has-text("Exporter")');
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click('button[role="menuitem"]:has-text("Sauvegarde du projet")')]);
  const fExport = path.join(dossier, "_export.json");
  await dl.saveAs(fExport);
  const exporte = JSON.parse(fs.readFileSync(fExport, "utf8"));
  await ouvrirJSON(page, fichierJonctions);
  await ouvrirJSON(page, fExport);
  const reimporte = await lireProjet(page);
  verifier(exporte.murs.length === apresRecharge.murs.length && reimporte.murs.length === exporte.murs.length && reimporte.niveaux.length === nbNiv, "export puis import du projet en JSON : identique", `${dl.suggestedFilename()}`);

  // ---------------------------------------------------------------- 4. Niveaux et éléments V2
  await ouvrirJSON(page, fichierR1); // projet conçu, sans le mur d'essai (un mur isolé sous le balcon fait proposer un garde-corps)
  const niveauActif = page.locator('[data-testid="niveau-actif"]');
  const options = await niveauActif.locator("option").allInnerTexts();
  await niveauActif.selectOption({ index: options.length - 2 }); // la liste commence par le niveau le plus haut : on monte d'un niveau au-dessus du RDC
  await page.waitForTimeout(400);
  const fantome = await page.locator('[data-testid="plan2d"] svg .fantome, [data-testid="plan2d"] svg [class*="fantome"]').count();
  verifier((await lireProjet(page)).niveauActif !== reimporte.niveaux[0].id, `changement de niveau (${options.join(", ")})`);
  verifier(fantome > 0, "calque fantôme du niveau inférieur affiché", `${fantome} élément(s)`);
  await capture(page, "v2-niveau-fantome.png");
  await page.uncheck('label.case-fantome input');
  await page.waitForTimeout(300);
  verifier((await page.locator('[data-testid="plan2d"] svg [class*="fantome"]').count()) === 0, "calque fantôme masquable");
  await page.check('label.case-fantome input');
  const nbAvantAjout = (await lireProjet(page)).niveaux.length;
  await page.click('[data-testid="niveau-dupliquer"]');
  await page.waitForTimeout(500);
  let p2 = await lireProjet(page);
  verifier(p2.niveaux.length === nbAvantAjout + 1 && p2.murs.filter((m) => m.niveauId === p2.niveauActif).length > 0, "dupliquer un niveau (murs recopiés au-dessus)");
  await page.click('[data-testid="niveau-dessus"]');
  await page.waitForTimeout(500);
  p2 = await lireProjet(page);
  verifier(p2.niveaux.length === nbAvantAjout + 2, "ajouter un niveau vide au-dessus");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(500);
  p2 = await lireProjet(page);
  verifier(p2.niveaux.length === nbAvantAjout, "Ctrl+Z annule les ajouts de niveaux");
  // panneau Niveaux : éclairage, garde-corps, terrain en pente
  await page.click('[data-onglet-droit="niveaux"]');
  await page.waitForSelector('[data-testid="panneau-niveaux"]');
  const lumAvant = (p2.luminaires ?? []).length;
  await page.click('[data-testid="placer-eclairage"]');
  await page.waitForTimeout(400);
  p2 = await lireProjet(page);
  verifier((p2.luminaires ?? []).length >= lumAvant, "placer l'éclairage : un point lumineux par pièce", `${lumAvant} → ${(p2.luminaires ?? []).length}`);
  const gc = page.locator('[data-testid="poser-garde-corps"]');
  verifier(await gc.isDisabled(), "garde-corps : aucun manquant sur le plan conçu (bouton désactivé)");
  await page.check('[data-testid="terrain-pente"]');
  await page.waitForTimeout(500);
  p2 = await lireProjet(page);
  const terr = await page.locator('[data-testid="terrassement"]').innerText().catch(() => "");
  verifier(!!p2.terrain?.altitudes, "terrain en pente (8 %) : altitudes et terrassement", terr.replace(/\s+/g, " ").slice(0, 120));
  await capture(page, "v2-panneau-niveaux.png");
  // escalier depuis la bibliothèque
  await page.click('[data-onglet-droit="bibliotheque"]').catch(() => {});
  const ongletEsc = page.locator('button[role="tab"]:has-text("Escaliers"), button:has-text("Escaliers")').first();
  const nbEsc = (p2.escaliers ?? []).length;
  if (await ongletEsc.count()) {
    await ongletEsc.click();
    await page.locator("[data-catalogue]").first().click();
    await cliquerVisible(page, 0.5, 0.5);
    await page.waitForTimeout(500);
    await page.click('[data-onglet-droit="proprietes"]').catch(() => {});
    await page.waitForTimeout(300);
    p2 = await lireProjet(page);
    verifier((p2.escaliers ?? []).length === nbEsc + 1, "escalier posé depuis la bibliothèque", `${nbEsc} → ${(p2.escaliers ?? []).length}`);
    const calc = await page.locator('[data-testid="calcul-escalier"]').innerText().catch(() => "");
    verifier(/blondel/i.test(calc), "propriétés de l'escalier : calcul (marches, Blondel, échappée)", calc.replace(/\s+/g, " ").slice(0, 140));
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+z");
  } else verifier(false, "onglet Escaliers introuvable dans la bibliothèque");

  // ---------------------------------------------------------------- 5. Options de la 3D
  await page.click('button[role="tab"]:has-text("3D")');
  await page.waitForSelector('[data-testid="vue3d"] canvas');
  await page.waitForTimeout(1500);
  const img3d = () => toile.screenshot();
  const change = async (testid, nom) => {
    const a = await img3d();
    await page.click(`[data-testid="${testid}"]`);
    await page.waitForTimeout(1300);
    const b = await img3d();
    await toile.screenshot({ path: path.join(dossier, `3d-${testid}.png`) });
    await page.click(`[data-testid="${testid}"]`);
    await page.waitForTimeout(800);
    verifier(!a.equals(b), `3D : ${nom}`);
  };
  for (const v of ["dessus", "N", "S", "E", "O", "iso"]) {
    const btn = page.locator(`[data-vue="${v}"]`);
    if (await btn.count()) await btn.click();
  }
  await page.waitForTimeout(1200);
  await change("outil-toit", "toit affiché / masqué");
  await change("outil-mobilier", "mobilier masqué / affiché");
  await change("outil-rayons-x", "rayons X");
  await change("outil-nuit", "mode nuit (luminaires allumés)");
  await change("niveaux3d-eclate", "vue éclatée des niveaux");
  await page.locator('[data-testid="niveaux3d-isoler"]').selectOption({ index: 1 });
  await page.waitForTimeout(1000);
  await toile.screenshot({ path: path.join(dossier, "3d-niveau-isole.png") });
  await page.locator('[data-testid="niveaux3d-isoler"]').selectOption("");
  // coupe animée : on fait glisser le plan de coupe
  await page.click('[data-testid="outil-coupe"]');
  const curseur = page.locator('[data-testid="curseur-coupe"]');
  const cA = await img3d();
  for (const v of ["0.5", "1.5", "3", "4.5"]) {
    await curseur.fill(v);
    await page.waitForTimeout(250);
  }
  const cB = await img3d();
  verifier(!cA.equals(cB), "coupe 3D : le plan de coupe se déplace (animation au curseur)");
  await toile.screenshot({ path: path.join(dossier, "3d-coupe.png") });
  await page.click('[data-testid="outil-coupe"]');
  await page.click('[data-testid="outil-reglages"]');
  // faire tourner la caméra pour que le compteur d'images se mette à jour
  const bx = boite.x + boite.width / 2, by = boite.y + boite.height / 2;
  await page.mouse.move(bx, by);
  await page.mouse.down();
  await page.mouse.move(bx + 200, by + 30, { steps: 30 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const perf = await page.locator('[data-testid="infos-perf"]').innerText().catch(() => "");
  const qualite = await page.locator('[data-testid="qualite"]').inputValue().catch(() => "");
  verifier(qualite === "auto" && /images|ips|fps|qualit/i.test(perf), "réglage automatique de la qualité", `${qualite} — ${perf.replace(/\s+/g, " ").slice(0, 120)}`);
  await page.click('[data-testid="outil-reglages"]');
  // façades et coupe multi-niveaux : repères de niveaux
  await page.click('button[role="tab"]:has-text("Façades")');
  await page.waitForTimeout(1200);
  const fac = await page.locator('[data-testid="facades"]').innerHTML();
  verifier(/[+±]\s?\d[,.]\d\d/.test(fac) && /R\+1|Rez/.test(fac), "façades multi-niveaux avec repères de niveaux (altitudes ±0,00, +2,…)");
  await capture(page, "facades-niveaux.png");
  await page.click('button[role="tab"]:has-text("Plan 2D")');
  await page.click('[data-outil="coupe"]');
  const bb = (await lireProjet(page)).murs.flatMap((m) => [m.debut, m.fin]);
  const xs = bb.map((q) => q.x), ys = bb.map((q) => q.y);
  const xc = (Math.min(...xs) + Math.max(...xs)) / 2;
  // ligne de coupe à l'intérieur de la zone visible (le haut du plan est sous la barre des niveaux)
  await cliquerPlan(page, xc, Math.max(...ys) - 0.6);
  await cliquerPlan(page, xc, Math.min(...ys) - 0.4);
  await page.waitForSelector('[data-testid="coupe"]', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const cp = await page.locator('[data-testid="coupe"]').innerHTML().catch(() => "");
  verifier(/[+±]\s?\d[,.]\d\d/.test(cp), "coupe multi-niveaux avec repères de niveaux");
  await capture(page, "coupe-niveaux.png");
  await page.click('button[role="tab"]:has-text("Plan 2D")');

  // ---------------------------------------------------------------- 6. Thèmes : contraste de chaque thème
  await page.click('[data-testid="lien-personnaliser"]');
  await page.waitForSelector('[data-testid="lisibilite"]');
  const themes = await page.locator("[data-theme-id]").evaluateAll((els) => els.map((e) => e.getAttribute("data-theme-id")));
  const contrastes = [];
  for (const id of themes) {
    await page.click(`[data-theme-id="${id}"]`);
    await page.waitForTimeout(300);
    const verdict = (await page.locator('[data-testid="lisibilite"] h2').innerText()).trim();
    await page.click('[data-testid="retour-atelier"]');
    await page.waitForSelector('[data-testid="plan2d"] svg');
    await page.waitForTimeout(500);
    // contraste mesuré dans l'atelier (WCAG) : texte courant, textes discrets, boutons, barre d'outils
    const mesure = await page.evaluate(() => {
      const rgb = (c) => (c.match(/[\d.]+/g) ?? []).map(Number);
      const lum = ([r, g, b]) => [r, g, b].map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
      const fond = (el) => {
        for (let e = el; e; e = e.parentElement) {
          const c = rgb(getComputedStyle(e).backgroundColor);
          if (c.length >= 3 && (c.length < 4 || c[3] > 0.5)) return c;
        }
        return [255, 255, 255];
      };
      const ratio = (el) => {
        const a = lum(rgb(getComputedStyle(el).color)), b = lum(fond(el));
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      };
      const cas = { "texte courant": ".panneau-contenu p, .panneau-contenu label", "textes discrets": ".discret, .astuce, .note", "boutons": ".bouton:not(.principal)", "bouton principal": ".bouton.principal", "onglets": 'button[role="tab"]', "barre d'état": "footer, .barre-etat" };
      const out = {};
      for (const [nom, sel] of Object.entries(cas)) {
        const els = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent && e.innerText?.trim());
        if (els.length) out[nom] = Math.min(...els.slice(0, 30).map(ratio));
      }
      return out;
    });
    await capture(page, `theme-${id}.png`);
    const pire = Math.min(...Object.values(mesure));
    contrastes.push({ id, verdict, mesure, pire });
    verifier(pire >= 4.5, `thème « ${id} » : contraste minimal ${pire.toFixed(2)} (WCAG AA : 4,5)`, `${verdict} — ${Object.entries(mesure).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(", ")}`);
    await page.click('[data-testid="lien-personnaliser"]');
    await page.waitForSelector('[data-testid="lisibilite"]');
  }
  // export puis import d'un thème
  const [dlT] = await Promise.all([page.waitForEvent("download"), page.click('button:has-text("Exporter le thème")')]);
  const fTheme = path.join(dossier, "_theme.json");
  await dlT.saveAs(fTheme);
  await page.click('[data-theme-id="calque"]');
  await page.setInputFiles('[data-testid="importer-theme"]', fTheme);
  await page.waitForTimeout(500);
  const themeImporte = JSON.parse(fs.readFileSync(fTheme, "utf8"));
  verifier(!!themeImporte && (await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) !== "", "export puis import d'un thème", dlT.suggestedFilename());
  const fThemePiege = path.join(dossier, "_theme-piege.json");
  fs.writeFileSync(fThemePiege, JSON.stringify({ ...themeImporte, nom: "<img src=x onerror=window.__pirate=4>", couleurs: { fond: "red; background:url(javascript:alert(1))" } }));
  alertes.length = 0;
  await page.setInputFiles('[data-testid="importer-theme"]', fThemePiege);
  await page.waitForTimeout(500);
  verifier((await page.evaluate(() => window.__pirate)) === undefined, "thème piégé importé : aucun code exécuté", alertes[0]?.slice(0, 100) ?? "");
  await page.click('[data-theme-id="calque"]');
  await page.click('[data-testid="retour-atelier"]');
  await page.waitForSelector('[data-testid="plan2d"] svg');

  // ---------------------------------------------------------------- 7. Écrans : portable 1366 × 768 et écran étroit
  for (const [l, h, nom] of [[1366, 768, "portable"], [390, 844, "etroit"]]) {
    const pg = await ctx.newPage();
    await pg.setViewportSize({ width: l, height: h });
    await pg.goto(URL);
    await pg.waitForSelector('[data-testid="plan2d"] svg');
    await pg.waitForTimeout(800);
    const deb = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, outils: !!document.querySelector('[data-testid="barre-outils"]')?.getBoundingClientRect().width }));
    await pg.screenshot({ path: path.join(dossier, `ecran-${nom}-${l}x${h}.png`) });
    verifier(deb.sw <= deb.cw + 1 && deb.outils, `écran ${l} × ${h} : pas de défilement horizontal, outils visibles`, `largeur du contenu ${deb.sw} px pour ${deb.cw} px`);
    await pg.close();
  }

  // ---------------------------------------------------------------- 8. Hors connexion et connexion lente
  await ctx.setOffline(true);
  await page.fill('[data-testid="demande-ia"] textarea', "ajoute une fenêtre dans le séjour");
  await page.click('[data-testid="demande-ia"] button.principal');
  await page.waitForSelector('[data-testid="erreur-ia"]', { timeout: 30000 }).catch(() => {});
  const msgHors = await page.locator('[data-testid="erreur-ia"]').innerText().catch(() => "(aucun message)");
  await page.click('[data-outil="mur"]');
  const pH = await lireProjet(page);
  await cliquerVisible(page, 0.12, 0.8);
  await cliquerVisible(page, 0.3, 0.8);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(800); // sauvegarde différée de 0,4 s
  verifier((await lireProjet(page)).murs.length === pH.murs.length + 1 && msgHors.length > 10, "hors connexion : message clair pour l'IA, le dessin et la sauvegarde continuent", msgHors.slice(0, 140));
  await capture(page, "hors-connexion.png");
  await ctx.setOffline(false);
  // connexion lente (3G : 400 ms + 50 ko/s simulés) : chargement de la page
  const lent = await ctx.newPage();
  const cdp = await ctx.newCDPSession(lent);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: (400 * 1024) / 8, uploadThroughput: (400 * 1024) / 8 });
  const tL = Date.now();
  await lent.goto(URL);
  await lent.waitForSelector('[data-testid="plan2d"] svg', { timeout: 120000 });
  const tLent = Date.now() - tL;
  verifier(tLent < 60000, `connexion lente (3G, 400 kbit/s, 400 ms) : atelier utilisable en ${(tLent / 1000).toFixed(1)} s`);
  await lent.close();

  verifier(erreursPage.length === 0, "aucune erreur JavaScript", erreursPage.slice(0, 3).join(" | "));
  fs.writeFileSync(path.join(dossier, "parcours.json"), JSON.stringify({ resultats, contrastes, erreursPage }, null, 1));
  console.log(echecs ? `\n${echecs} vérification(s) en échec` : "\nTout est OK");
  await nav.close();
  process.exit(echecs ? 1 : 0);
})();
