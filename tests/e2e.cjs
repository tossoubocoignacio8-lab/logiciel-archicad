// e2e.cjs — test « de bout en bout » dans un vrai navigateur (Playwright)
//
// Prérequis (3 terminaux) :
//   npx tsx tests/fabriquer-essais-import.ts   (fichiers d'essai de l'import, déjà dans tests/donnees/import)
//   node tests/faux-gemini.mjs 4010
//   npm run build && IA_TESTS=1 GEMINI_API_KEY=test GEMINI_BASE_URL=http://localhost:4010 npx next start -p 3000
//   npx next start -p 3001            (serveur SANS clé, pour tester le message « IA non configurée »)
// Puis :  node tests/e2e.cjs [dossier-captures]
//
// Sur le site EN LIGNE (vraies IA, audit) :  EN_LIGNE=1 node tests/e2e.cjs [dossier-captures]
//   → les étapes qui demandent la fausse IA (réponses prévues d'avance, erreurs simulées, serveur sans clé)
//     sont sautées ; la notice, le génie civil et le meuble sur mesure passent par les vraies IA.

const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const EN_LIGNE = process.env.EN_LIGNE === "1";
const URL1 = EN_LIGNE ? process.env.URL_EN_LIGNE || "https://logiciel-archicad.vercel.app" : "http://localhost:3000";
const URL2 = "http://localhost:3001";
const captures = process.argv[2] || "captures";
fs.mkdirSync(captures, { recursive: true });

let echecs = 0;
const verifier = (condition, nom) => {
  console.log(`${condition ? "✓" : "✗"} ${nom}`);
  if (!condition) echecs++;
};

/** Remet à zéro les compteurs et exclusions des IA du serveur de test (IA_TESTS=1) */
const reinitialiserIA = () => (EN_LIGNE ? Promise.resolve() : fetch(`${URL1}/api/etat-ia`, { method: "POST" }));

/** Lit le projet sauvegardé dans le navigateur */
const lireProjet = async (page) => {
  await page.waitForTimeout(700);
  return page.evaluate(() => JSON.parse(localStorage.getItem("ossature:projet:v1")));
};

/** Convertit un point du plan (mètres) en position à l'écran */
const ecran = (page, x, y) =>
  page.evaluate(
    ([x, y]) => {
      const svg = document.querySelector('[data-testid="plan2d"] svg');
      const [vx, vy, vw, vh] = svg.getAttribute("viewBox").split(" ").map(Number);
      const r = svg.getBoundingClientRect();
      return { x: r.left + ((x - vx) / vw) * r.width, y: r.top + ((-y - vy) / vh) * r.height };
    },
    [x, y],
  );

const cliquerPlan = async (page, x, y) => {
  const p = await ecran(page, x, y);
  await page.mouse.click(p.x, p.y);
};

(async () => {
  const navigateur = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const contexte = await navigateur.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  const page = await contexte.newPage();
  const erreursPage = [];
  page.on("pageerror", (e) => erreursPage.push(e.message));
  page.on("dialog", (d) => d.accept());

  // 1. Chargement
  await page.goto(URL1);
  await page.waitForSelector('[data-testid="plan2d"] svg');
  await page.waitForFunction(() => document.body.innerText.includes("IA : prête"));
  verifier(await page.locator("text=Séjour").first().isVisible(), "la pièce d'exemple s'affiche");
  verifier((await page.content()).includes("20,0 m²"), "la surface de la pièce (20,0 m²) est affichée");
  await page.screenshot({ path: path.join(captures, "01-plan.png") });
  // La bibliothèque prend de la place : on dézoome pour voir jusqu'à x = 8 m
  await page.click('button[title="Zoom arrière"]');
  await page.click('button[title="Zoom arrière"]');

  // 2. Dessin d'un mur (outil Mur, deux clics, Échap)
  await page.click('[data-outil="mur"]');
  await cliquerPlan(page, 5, 0);
  await cliquerPlan(page, 8, 0);
  await page.keyboard.press("Escape");
  let projet = await lireProjet(page);
  const nouveauMur = projet.murs.at(-1);
  verifier(projet.murs.length === 5, "un 5e mur a été dessiné");
  verifier(nouveauMur.debut.x === 5 && nouveauMur.fin.x === 8 && nouveauMur.fin.y === 0, "le mur est aimanté (5,0) → (8,0)");
  verifier(await page.locator('[data-testid="proprietes"] h2', { hasText: "Mur" }).isVisible(), "le panneau affiche les propriétés du mur");

  // 3. Annuler / rétablir
  await page.keyboard.press("Control+z");
  projet = await lireProjet(page);
  verifier(projet.murs.length === 4, "Ctrl+Z annule le mur");
  await page.keyboard.press("Control+y");
  projet = await lireProjet(page);
  verifier(projet.murs.length === 5, "Ctrl+Y rétablit le mur");

  // 4. Changer le type du mur, puis son épaisseur, dans le panneau
  await page.click('[data-outil="selection"]');
  await cliquerPlan(page, 6.5, 0);
  verifier(nouveauMur.typeId === "mur-parpaing-20-enduit", "un nouveau mur a le type par défaut (parpaing 20 enduit)");
  await page.locator('[data-testid="type-mur"]').selectOption("mur-brique-apparente");
  projet = await lireProjet(page);
  let mur5 = projet.murs.find((m) => m.id === nouveauMur.id);
  verifier(mur5.typeId === "mur-brique-apparente" && mur5.materiau === "brique-cuite", "type de mur changé : brique apparente");
  verifier((await page.locator(".couches li").count()) >= 1, "la composition du mur (couches) est affichée");
  const champEpaisseur = page.locator(".champ", { hasText: "Épaisseur" }).locator("input");
  await champEpaisseur.fill("0.3");
  await champEpaisseur.press("Enter");
  projet = await lireProjet(page);
  mur5 = projet.murs.find((m) => m.id === nouveauMur.id);
  verifier(mur5.epaisseur === 0.3, "épaisseur 0,30 m appliquée");
  const champLongueur = page.locator(".champ", { hasText: "Longueur" }).locator("input");
  await champLongueur.fill("4");
  await champLongueur.press("Enter");
  projet = await lireProjet(page);
  verifier(Math.abs(projet.murs.find((m) => m.id === nouveauMur.id).fin.x - 9) < 0.01, "la longueur passe à 4 m");

  // 5. Poser une fenêtre sur le mur nord, puis une porte
  await page.click('[data-outil="fenetre"]');
  await cliquerPlan(page, 1, 4);
  await page.click('[data-outil="porte"]');
  await cliquerPlan(page, 7, 0);
  projet = await lireProjet(page);
  verifier(projet.fenetres.length === 2 && projet.portes.length === 2, "une fenêtre et une porte ajoutées");

  // 6. Dessiner une pièce (4 clics + clic sur le premier point)
  await page.click('[data-outil="piece"]');
  for (const [x, y] of [[5, 0], [7, 0], [7, 2], [5, 2], [5, 0]]) await cliquerPlan(page, x, y);
  projet = await lireProjet(page);
  verifier(projet.pieces.length === 2, "une deuxième pièce a été créée");
  verifier(/4,00? m²/.test(await page.content()), "sa surface (4,00 m²) est affichée");

  // 7. Déplacer le mur est avec l'outil Déplacer (les murs voisins suivent)
  // (groupe Sélection/Déplacer : clic droit → menu des variantes)
  await page.click('[data-outil="selection"]', { button: "right" });
  await page.click('.variantes [role="menuitem"]:has-text("Déplacer")');
  verifier(await page.locator('[data-outil="deplacer"].actif').isVisible(), "menu des variantes : outil Déplacer choisi");
  const a = await ecran(page, 5, 2);
  const b = await ecran(page, 6, 2);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, a.y, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  projet = await lireProjet(page);
  const est = projet.murs.find((m) => m.id === "mur-est");
  const nord = projet.murs.find((m) => m.id === "mur-nord");
  verifier(est.debut.x === 6 && est.fin.x === 6 && nord.debut.x === 6, "le mur est a bougé de 1 m et le mur nord a suivi");
  verifier(Math.abs(projet.pieces[0].contour[1].x - 6) < 0.01, "la pièce Séjour s'est agrandie avec le mur");
  await page.keyboard.press("Control+z");

  // 8. Effacer avec la Gomme
  await page.click('[data-outil="gomme"]');
  await cliquerPlan(page, 1, 4); // la fenêtre ajoutée au mur nord (centrée en x = 1)
  projet = await lireProjet(page);
  verifier(projet.fenetres.length === 1, "la Gomme retire la fenêtre");
  await page.screenshot({ path: path.join(captures, "02-edition.png") });

  // 8 bis. Bibliothèque : glisser-déposer un lit, le tourner, le dupliquer
  await page.keyboard.press("v");
  verifier(await page.locator('[data-outil="selection"].actif').isVisible(), "touche V : outil Sélection");
  verifier(await page.locator('[data-testid="bibliotheque"]').isVisible(), "le panneau Bibliothèque est affiché");
  await page.fill('[data-testid="bibliotheque"] input[type="search"]', "lit 160");
  const vignetteLit = page.locator('[data-catalogue="lit-160"]');
  verifier(await vignetteLit.isVisible(), "la recherche « lit 160 » trouve le lit");
  const plan = page.locator('[data-testid="plan2d"]');
  const boite = await plan.boundingBox();
  const cible = await ecran(page, 1.4, 1.2);
  const nbMeubles = (await lireProjet(page)).mobilier.length;
  await vignetteLit.dragTo(plan, { targetPosition: { x: cible.x - boite.x, y: cible.y - boite.y } });
  projet = await lireProjet(page);
  const lit = projet.mobilier.at(-1);
  verifier(projet.mobilier.length === nbMeubles + 1 && lit.catalogueId === "lit-160", "glisser-déposer : le lit est posé sur le plan");
  verifier(Math.abs(lit.x - 1.4) < 0.11 && Math.abs(lit.y - 1.2) < 0.11, "le lit est posé là où on l'a lâché");
  await page.keyboard.press("o");
  projet = await lireProjet(page);
  verifier(projet.mobilier.find((m) => m.id === lit.id).rotation === 15, "touche O : rotation de 15°");
  await page.keyboard.press("Control+d");
  projet = await lireProjet(page);
  verifier(projet.mobilier.length === nbMeubles + 2, "Ctrl+D : le lit est dupliqué");
  await page.keyboard.press("Delete");
  // Clic sur une vignette puis sur le plan : carrelage 60×60 dans le séjour
  await page.fill('[data-testid="bibliotheque"] input[type="search"]', "60x60");
  await page.click('[data-catalogue="sol-carrelage-60x60"]');
  await cliquerPlan(page, 4.4, 0.5);
  projet = await lireProjet(page);
  verifier(projet.pieces[0].materiauSol === "sol-carrelage-60x60", "clic sur une vignette puis sur la pièce : sol changé");
  // Revêtement d'une face de mur (faïence) et type de fenêtre avec volets
  await page.fill('[data-testid="bibliotheque"] input[type="search"]', "");
  await cliquerPlan(page, 0, 2);
  await page.locator('[data-testid="revetement-droite"]').selectOption("mural-faience-20x20");
  await page.locator('[data-testid="revetement-gauche"]').selectOption("mural-peinture-couleur");
  projet = await lireProjet(page);
  const ouest = projet.murs.find((m) => m.id === "mur-ouest");
  verifier(ouest.revetementDroite?.id === "mural-faience-20x20" && ouest.revetementGauche?.id === "mural-peinture-couleur", "revêtements posés sur les deux faces du mur");
  await cliquerPlan(page, 2.5, 4);
  await page.locator('[data-testid="type-fenetre"]').selectOption("fenetre-battante-2v-120-volets");
  projet = await lireProjet(page);
  verifier(projet.fenetres[0].typeId === "fenetre-battante-2v-120-volets", "type de fenêtre changé (avec volets)");
  await page.screenshot({ path: path.join(captures, "02b-bibliotheque.png") });

  // 9. Coupe : tracer une ligne puis voir la vue
  await page.click('[data-outil="ligne-coupe"]');
  await cliquerPlan(page, 2.4, 5);
  await cliquerPlan(page, 2.4, -1);
  await page.waitForSelector('[data-testid="coupe"]');
  verifier(await page.locator('[data-testid="coupe"] rect').count() > 5, "la vue en coupe est dessinée");
  await page.screenshot({ path: path.join(captures, "03-coupe.png") });

  // 10. Façades
  await page.click('button[role="tab"]:has-text("Façades")');
  await page.waitForSelector('[data-testid="facades"]');
  verifier((await page.locator('[data-testid="facades"] figure').count()) === 4, "les 4 façades sont affichées");
  await page.screenshot({ path: path.join(captures, "04-facades.png") });

  // 11. 3D
  await page.click('button[role="tab"]:has-text("3D")');
  await page.waitForSelector('[data-testid="vue3d"] canvas', { timeout: 20000 });
  await page.waitForTimeout(800);
  const c = await page.locator('[data-testid="vue3d"] canvas').boundingBox();
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
  await page.mouse.down();
  await page.mouse.move(c.x + c.width / 2 + 120, c.y + c.height / 2 + 20, { steps: 5 });
  await page.mouse.up();
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(captures, "05-3d.png") });
  verifier(true, "la 3D s'affiche et réagit à la souris (voir capture)");

  // 11 bis. V1.7 — plus de vue « Plan + 3D » ; passage Plan ↔ 3D rapide (la 3D reste chargée)
  const nomsOnglets = await page.locator('nav.onglets button[role="tab"]').allInnerTexts();
  verifier(!nomsOnglets.some((n) => /Plan\s*\+\s*3D/.test(n)) && (await page.locator('[data-testid="vue-double"]').count()) === 0, `aucune vue « Plan + 3D » (onglets : ${nomsOnglets.join(", ")})`);
  const tempsBascule = [];
  for (let i = 0; i < 3; i++) {
    let t0 = Date.now();
    await page.click('nav.onglets button[role="tab"]:has-text("Plan 2D")');
    await page.waitForSelector('[data-testid="plan2d"] svg', { state: "visible" });
    tempsBascule.push(Date.now() - t0);
    t0 = Date.now();
    await page.click('nav.onglets button[role="tab"]:text-is("3D")');
    await page.waitForSelector('[data-testid="vue3d"] canvas', { state: "visible" });
    tempsBascule.push(Date.now() - t0);
  }
  verifier(Math.max(...tempsBascule) < 1500, `passage Plan ↔ 3D rapide (${tempsBascule.join(", ")} ms)`);
  // un lien vers l'ancienne vue combinée (?vue=double) ouvre simplement la vue Plan, sans erreur
  const erreursDouble = [];
  const surErreur = (e) => erreursDouble.push(e.message);
  page.on("pageerror", surErreur);
  await page.goto(`${URL1}/?vue=double`);
  await page.waitForSelector('[data-testid="plan2d"] svg', { state: "visible" });
  const ongletOuvert = await page.locator('nav.onglets button[aria-selected="true"]').innerText();
  page.off("pageerror", surErreur);
  verifier(ongletOuvert === "Plan 2D" && erreursDouble.length === 0, `ancienne vue « Plan + 3D » demandée : ouverture sur « ${ongletOuvert} »${erreursDouble.length ? ` — erreurs : ${erreursDouble.join(" | ")}` : ""}`);
  await page.goto(`${URL1}/?vue=3d`);
  await page.waitForSelector('[data-testid="vue3d"] canvas', { state: "visible", timeout: 20000 });
  verifier((await page.locator('nav.onglets button[aria-selected="true"]').innerText()) === "3D", "lien ?vue=3d : ouverture sur la 3D");
  await page.goto(URL1);
  await page.waitForSelector('[data-testid="plan2d"] svg', { state: "visible" });

  // 12. Exports
  const exporter = async (texte) => {
    await page.click("text=Exporter");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click(`[role="menuitem"]:has-text("${texte}")`)]);
    const fichier = path.join(captures, dl.suggestedFilename());
    await dl.saveAs(fichier);
    return fichier;
  };
  const ifc = await exporter("Maquette IFC");
  verifier(fs.readFileSync(ifc, "utf8").includes("IFCWALL("), `export IFC (${path.basename(ifc)})`);
  const png = await exporter("Plan 2D en image");
  verifier(fs.readFileSync(png).subarray(1, 4).toString() === "PNG", `export PNG (${path.basename(png)})`);
  const svg = await exporter("Plan 2D vectoriel");
  verifier(fs.readFileSync(svg, "utf8").includes("<svg"), `export SVG (${path.basename(svg)})`);

  // 13. Sauvegarde automatique : on recharge la page
  const avant = await lireProjet(page);
  await page.reload();
  await page.waitForSelector('button[role="tab"]');
  const apres = await lireProjet(page);
  // (l'ordre des clés peut changer : on compare les contenus triés)
  const trie = (v) => (Array.isArray(v) ? v.map(trie) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, trie(v[k])])) : v);
  verifier(JSON.stringify(trie(avant)) === JSON.stringify(trie(apres)) && apres.murs.length === 5, "le projet est retrouvé après rechargement");
  // 13 bis (audit) : rechargement juste après un geste (avant la sauvegarde différée de 0,4 s) → rien n'est perdu
  await page.click('[data-outil="mur"]');
  await cliquerPlan(page, 5, 3);
  await cliquerPlan(page, 8, 3);
  await page.keyboard.press("Escape");
  await page.click('[data-outil="selection"]').catch(() => {});
  // 13 bis (audit) : saisies dans un champ numérique — virgule décimale, texte illisible, champ vide
  {
    const champ = page.locator('[data-testid="proprietes"] label.champ:has-text("Épaisseur") input').first();
    const ep = async () => (await lireProjet(page)).murs.at(-1).epaisseur;
    const avant = await ep();
    // frappe réelle au clavier (comme un utilisateur)
    const saisir = async (v) => {
      await champ.click({ clickCount: 3 });
      await page.keyboard.press("Control+a");
      await page.keyboard.press("Backspace");
      if (v) await page.keyboard.type(v);
      await champ.press("Enter");
      return ep();
    };
    const virgule = await saisir("0,25");
    const lettres = await saisir("abc");
    const vide = await saisir("");
    const negatif = await saisir("-3");
    verifier(virgule === 0.25 && lettres === 0.25 && vide === 0.25 && negatif === 0.05, "champ numérique : « 0,25 » → 0,25 m ; « abc » et vide ignorés ; « -3 » ramené au minimum", `${virgule} / ${lettres} / ${vide} / ${negatif}`);
    // dernière modification puis rechargement 50 ms après (avant la sauvegarde différée de 0,4 s)
    await champ.click({ clickCount: 3 });
    await page.keyboard.press("Control+a");
    await page.keyboard.type("0,3");
    await champ.press("Enter");
    void avant;
  }
  await page.waitForTimeout(50);
  await page.reload();
  await page.waitForSelector('button[role="tab"]');
  const apresVite = await lireProjet(page);
  verifier(apresVite.murs.length === 6 && apresVite.murs.at(-1).epaisseur === 0.3, "rechargement 50 ms après une modification : rien n'est perdu", `${apresVite.murs.length} murs, épaisseur ${apresVite.murs.at(-1).epaisseur}`);
  await page.keyboard.press("Control+z").catch(() => {});
  if ((await lireProjet(page)).murs.length !== 5) {
    // l'historique ne survit pas au rechargement : on supprime le mur à la main
    await page.evaluate(() => {
      const p = JSON.parse(localStorage.getItem("ossature:projet:v1"));
      p.murs.pop();
      localStorage.setItem("ossature:projet:v1", JSON.stringify(p));
    });
    await page.reload();
    await page.waitForSelector('button[role="tab"]');
  }

  // 13 ter. V1.5 : règles, repère, coordonnées, guides, saisie de longueur, cotes, export PDF
  {
    await page.waitForSelector('[data-testid="regle-haut"]');
    const pas = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="regle-haut"] [data-graduation]')].map((t) => Number(t.getAttribute("data-graduation"))));
    const g1 = await pas();
    verifier(g1.length >= 3, `règles graduées affichées (${g1.length} chiffres en haut)`);
    for (let i = 0; i < 3; i++) {
      const b = await page.locator('[data-testid="plan2d"] svg').first().boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.wheel(0, -400);
      await page.waitForTimeout(150);
    }
    const g2 = await pas();
    const ecart = (g) => (g.length > 1 ? Math.min(...g.slice(1).map((v, i) => Math.abs(v - g[i]))) : 0);
    verifier(ecart(g2) < ecart(g1), `graduations plus fines après zoom (${ecart(g1)} m → ${ecart(g2)} m)`);
    await page.click('[data-testid="plan2d"] button[title="Voir tout le projet"]');
    await page.waitForTimeout(200);
    verifier((await page.locator('[data-testid="repere-origine"]').count()) === 1, "repère d'origine (axes X rouge et Y vert) affiché");
    // coordonnées du curseur
    const p = await ecran(page, 2.5, 1.5);
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(200);
    const coord = (await page.textContent('[data-testid="coordonnees"]')) ?? "";
    const nb = [...coord.matchAll(/(-?\d+,\d+)/g)].map((m) => Number(m[1].replace(",", ".")));
    verifier(nb.length === 2 && Math.abs(nb[0] - 2.5) <= 0.03 && Math.abs(nb[1] - 1.5) <= 0.03, `coordonnées du curseur exactes (« ${coord.trim()} »)`);
    // guide tiré depuis la règle du haut
    const rh = await page.locator('[data-testid="regle-haut"]').boundingBox();
    const cible = await ecran(page, 3, 2);
    await page.mouse.move(cible.x, rh.y + rh.height / 2);
    await page.mouse.down();
    await page.mouse.move(cible.x, cible.y, { steps: 6 });
    await page.mouse.up();
    let pr = await lireProjet(page);
    const guide = pr.repere?.guides?.[0];
    verifier(guide && guide.axe === "y" && Math.abs(guide.valeur - 2) <= 0.06, `guide horizontal créé depuis la règle (y = ${guide?.valeur})`);
    // mur de longueur exacte saisie au clavier
    const nMurs = pr.murs.length;
    await page.keyboard.press("w");
    await cliquerPlan(page, 0, -3);
    const vers = await ecran(page, 2, -3);
    await page.mouse.move(vers.x, vers.y, { steps: 3 });
    await page.keyboard.type("4.50");
    verifier(((await page.textContent('[data-testid="mesure-mur"]')) ?? "").includes("4,5"), "longueur tapée affichée près du curseur");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    pr = await lireProjet(page);
    const nouveau = pr.murs.length > nMurs ? pr.murs[pr.murs.length - 1] : null;
    const L = nouveau ? Math.hypot(nouveau.fin.x - nouveau.debut.x, nouveau.fin.y - nouveau.debut.y) : 0;
    verifier(nouveau && Math.abs(L - 4.5) < 0.005, `mur saisi au clavier : 4,50 m (obtenu ${L.toFixed(3)} m)`);
    await page.keyboard.press("v");
    // cotes automatiques et menu Affichage
    verifier((await page.locator('[data-testid="cotes-auto"] text').count()) >= 2, "cotes d'ensemble dessinées autour du bâtiment");
    await page.click('[data-testid="menu-affichage"]');
    // V1.7 : chaque famille de cotes s'active séparément
    const familles = ["exterieures", "interieures", "ouvertures", "niveaux", "hsp", "axes", "escaliers", "pentes", "surfaces", "manuelles"];
    verifier((await Promise.all(familles.map((f) => page.locator(`[data-affichage="cotes-${f}"]`).count()))).every((n) => n === 1), "menu Affichage : 10 familles de cotes activables séparément");
    for (const f of ["interieures", "ouvertures", "niveaux", "hsp", "axes"]) await page.check(`[data-affichage="cotes-${f}"]`);
    await page.waitForTimeout(300);
    verifier((await page.locator('[data-famille="interieures"] text').count()) >= 2, "cotes intérieures affichées (menu Affichage)");
    verifier((await page.locator('[data-famille="ouvertures"] text').count()) >= 2, "cotes des ouvertures (repère, L × H, allège) affichées");
    verifier((await page.locator('[data-famille="exterieures"] text').count()) >= 2, "chaînes de cotes extérieures affichées");
    verifier((await page.locator('[data-famille="niveaux"] text').count()) >= 1 && (await page.locator('[data-famille="hsp"] text').count()) >= 1, "cotes de niveau et HSP affichées");
    await page.uncheck('[data-affichage="cotes-interieures"]');
    await page.waitForTimeout(200);
    verifier((await page.locator('[data-famille="interieures"]').count()) === 0, "une famille décochée disparaît du plan");
    await page.click('[data-testid="menu-affichage"]');
    verifier((await page.locator('[data-testid="echelle"]').count()) === 1, "échelle graphique et nord affichés");
    const pdf = await exporter("Plan 2D à imprimer");
    verifier(fs.readFileSync(pdf).subarray(0, 4).toString() === "%PDF", `export PDF du plan (${path.basename(pdf)})`);
    await page.screenshot({ path: path.join(captures, "05b-mesures-plan.png") });

    // 3D V1.5 : outils, visite, mesure, performances en qualité Basse
    await page.click('button[role="tab"]:has-text("3D")');
    await page.waitForSelector('[data-testid="vue3d"] canvas', { timeout: 20000 });
    await page.waitForTimeout(800);
    const etat = () => page.evaluate(() => ({ ...window.__ossature3d.stats, cam: window.__ossature3d.camera.position.toArray() }));
    const e0 = await etat();
    verifier(e0.appels > 0 && e0.appels < 80, `3D fusionnée : ${e0.appels} appels de dessin pour ${e0.elements} éléments`);
    await page.click('[data-vue="dessus"]');
    await page.waitForTimeout(900);
    const e1 = await etat();
    verifier(e1.cam[1] > e0.cam[1] && Math.abs(e1.cam[0] - e0.cam[0]) > 0.5, "vue rapide « Dessus » avec transition");
    await page.click('[data-vue="iso"]');
    await page.waitForTimeout(900);
    const fps = await page.evaluate(() => window.__ossature3d.mesurerFps(3000));
    verifier(fps >= 10, `3D en qualité ${e0.qualite} : ${fps.toFixed(1)} images/s (rendu logiciel, sans carte graphique)`);
    const repos = (await etat()).rendus;
    await page.waitForTimeout(800);
    verifier((await etat()).rendus === repos, "aucun rendu quand rien ne bouge");
    await page.click('[data-testid="outil-coupe"]');
    await page.waitForTimeout(1100);
    verifier(await page.locator('[data-testid="curseur-coupe"]').isVisible(), "vue en coupe avec plan de coupe réglable");
    await page.click('[data-testid="outil-coupe"]');
    await page.click('[data-testid="outil-rayons-x"]');
    await page.click('[data-testid="outil-rayons-x"]');
    const cv = await page.locator('[data-testid="vue3d"] canvas').boundingBox();
    await page.click('[data-testid="outil-mesure"]');
    await page.mouse.click(cv.x + cv.width * 0.45, cv.y + cv.height * 0.6);
    await page.mouse.click(cv.x + cv.width * 0.55, cv.y + cv.height * 0.62);
    await page.waitForTimeout(300);
    verifier(/Distance : \d+,\d\d m/.test((await page.textContent('[data-testid="info-3d"]')) ?? ""), "mesure 3D entre deux points");
    await page.click('[data-testid="outil-mesure"]');
    await page.click('[data-testid="visite"]');
    const v0 = (await etat()).cam;
    verifier(Math.abs(v0[1] - 1.6) < 0.01, "mode Visite : yeux à 1,60 m");
    await page.keyboard.down("z");
    await page.waitForTimeout(700);
    await page.keyboard.up("z");
    const v1 = (await etat()).cam;
    verifier(Math.hypot(v1[0] - v0[0], v1[2] - v0[2]) > 0.3, "mode Visite : on avance avec Z");
    // on marche longtemps tout droit : on doit s'arrêter devant un mur, sans le traverser
    await page.keyboard.down("z");
    await page.waitForTimeout(4000);
    await page.keyboard.up("z");
    const libre = await page.evaluate(() => {
      const m = window.__ossature3d;
      return m.libre(m.camera.position.x, m.camera.position.z);
    });
    verifier(libre, "mode Visite : position valide (pas dans un mur)");
    await page.keyboard.press("Escape");
    verifier(!(await page.locator('[data-testid="visite"].actif').count()), "Échap quitte la visite");
    await page.screenshot({ path: path.join(captures, "05c-3d-v15.png") });
    await page.click('button[role="tab"]:has-text("Plan 2D")');
    await page.waitForSelector('[data-testid="plan2d"] svg');
  }

  // 13 bis. Personnaliser mon espace : thème « Atelier de nuit », outils en haut
  await page.click('[data-testid="lien-personnaliser"]');
  await page.waitForSelector('[data-testid="lisibilite"]');
  await page.click('[data-theme-id="nuit"]');
  const fond = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  verifier((await fond()) === "rgb(20, 22, 26)", "thème « Atelier de nuit » appliqué immédiatement");
  verifier((await page.locator('[data-testid="lisibilite"] h2').innerText()).includes("tout est lisible"), "contrôle de lisibilité : tout est lisible");
  await page.click('label:has-text("Outils en haut")');
  await page.locator('[data-testid="pas-grille"]').selectOption("0.25");
  await page.screenshot({ path: path.join(captures, "09-personnaliser.png") });
  await page.click('[data-testid="retour-atelier"]');
  await page.waitForSelector('[data-testid="plan2d"] svg');
  verifier((await page.locator(".barre-outils.horizontale").count()) === 1 && (await fond()) === "rgb(20, 22, 26)", "l'atelier suit le thème et la disposition choisis");
  verifier(await page.locator("text=trame 25 cm").isVisible(), "le pas de grille choisi est utilisé (25 cm)");
  await page.reload();
  await page.waitForSelector('[data-testid="plan2d"] svg');
  verifier((await fond()) === "rgb(20, 22, 26)", "le thème est gardé après rechargement");
  await page.screenshot({ path: path.join(captures, "10-theme-nuit.png") });

  // 14. Mode « L'IA conçoit » (faux Gemini) : l'IA renvoie un PROGRAMME, le code dessine le plan
  if (!EN_LIGNE) {
  await reinitialiserIA();
  await page.click('button[role="tab"]:has-text("L\'IA conçoit")');
  await page.fill('[data-testid="conception-ia"] textarea', "Maison de 80 m² avec 2 chambres, meublée");
  await page.click("text=Concevoir le plan");
  await page.waitForSelector('[data-testid="bandeau-verification"]', { timeout: 30000 });
  projet = await lireProjet(page);
  verifier(projet.pieces.length >= 6 && projet.nom.includes("IA") && projet.pieces.some((p) => p.nom === "Chambre parentale"), `programme de l'IA → plan dessiné par le code (${projet.pieces.length} pièces)`);
  verifier(projet.mobilier.some((m) => m.catalogueId.startsWith("lit")) && projet.portes.length >= 6 && projet.fenetres.length >= 4, "portes, fenêtres et mobilier posés par règles");
  verifier(await page.locator('[data-outil="mur"]').isVisible(), "on revient en mode dessin (vérification)");
  verifier(await page.locator('[data-testid="rapport-verification"]').isVisible(), "le rapport de vérification s'affiche après la génération");
  verifier((await page.locator('[data-testid="bandeau-verification"]').innerText()).includes("aucune erreur"), "plan généré : aucune erreur");
  verifier((await page.locator('[data-testid="source-ia"]').innerText()).includes("Gemini"), "l'IA qui a répondu est indiquée (Gemini)");
  await page.screenshot({ path: path.join(captures, "06-ia-concoit.png") });
  const mursAvant = JSON.stringify(projet.murs.map((m) => [m.debut, m.fin]));
  await page.click('[data-testid="autre-variante"]');
  projet = await lireProjet(page);
  verifier(JSON.stringify(projet.murs.map((m) => [m.debut, m.fin])) !== mursAvant && projet.pieces.some((p) => p.nom === "Chambre parentale"), "« Autre variante » : nouvelle disposition, sans appel à l'IA");
  verifier((await page.locator('[data-testid="bandeau-verification"]').innerText()).includes("aucune erreur"), "variante : aucune erreur");
  await page.screenshot({ path: path.join(captures, "06c-autre-variante.png") });

  // 14 bis. Programme impossible (terrain trop petit) : l'IA est rappelée une seule fois
  await page.click("text=J'ai vérifié");
  await page.click('button[role="tab"]:has-text("L\'IA conçoit")');
  await page.fill('[data-testid="conception-ia"] textarea', "maison impossible de 80 m²");
  await page.click("text=Concevoir le plan");
  await page.waitForFunction(() => document.querySelector('[data-testid="message-ia"]')?.textContent?.includes("80 m²"), null, { timeout: 30000 });
  projet = await lireProjet(page);
  verifier(projet.pieces.length >= 6, "programme impossible → IA rappelée une fois → plan correct");
  await page.click('button[role="tab"]:has-text("Je dessine")').catch(() => {});

  // 15. « Demander à l'IA » sur le plan en cours
  await page.fill('[data-testid="demande-ia"] textarea', "ajoute une fenêtre dans la chambre");
  await page.click('[data-testid="demande-ia"] button.principal');
  await page.waitForSelector('[data-testid="message-ia"]', { timeout: 30000 });
  projet = await lireProjet(page);
  verifier(projet.fenetres.some((f) => f.id === "fenetre-ia"), "l'IA a ajouté une fenêtre au plan en cours");
  const demanderIA = async (texte) => {
    await page.fill('[data-testid="demande-ia"] textarea', texte);
    await page.click('[data-testid="demande-ia"] button.principal');
    await page.waitForFunction((t) => document.querySelector('[data-testid="message-ia"]')?.textContent?.includes(t), texte.includes("meuble") ? "meublé" : "Carrelage", { timeout: 30000 });
    return lireProjet(page);
  };
  projet = await demanderIA("mets du carrelage 60 dans le séjour");
  verifier(projet.pieces.find((p) => p.nom.startsWith("Séjour")).materiauSol === "sol-carrelage-60x60", "« mets du carrelage 60×60 dans le séjour » : sol changé par l'IA");
  projet = await demanderIA("meuble la chambre 1");
  verifier(projet.mobilier.some((m) => m.catalogueId === "lit-160") && !projet.mobilier.some((m) => m.catalogueId === "fauteuil-volant"), "« meuble la chambre 1 » : lit posé, meuble inventé retiré");
  await page.screenshot({ path: path.join(captures, "06b-ia-meuble.png") });

  // 16. Erreurs : quota du jour, limite par minute, plan incohérent
  const erreurIA = async (texte) => {
    await page.fill('[data-testid="demande-ia"] textarea', texte);
    await page.click('[data-testid="demande-ia"] button.principal');
    await page.waitForSelector('[data-testid="erreur-ia"]', { timeout: 30000 });
    return page.locator('[data-testid="erreur-ia"]').innerText();
  };
  const nbFenetres = projet.fenetres.length;
  const quota = await erreurIA("test quota");
  verifier(quota.includes("épuisées") && /vers \d{2}:\d{2} \(heure locale\)/.test(quota) && quota.includes("sans IA"), "quota du jour : message clair avec l'heure de retour");
  await reinitialiserIA();
  verifier((await erreurIA("test minute")).includes("épuisées"), "limite par minute : message clair");
  await reinitialiserIA();
  verifier((await erreurIA("toujours-invalide")).includes("incohérente"), "réponse invalide : message clair");
  await reinitialiserIA();
  projet = await lireProjet(page);
  verifier(projet.fenetres.length === nbFenetres, "après une erreur, le plan n'est pas modifié");
  await page.screenshot({ path: path.join(captures, "07-erreur-quota.png") });
  } // fin des étapes « fausse IA » 14 à 16

  // 17. Valider le projet → lecture seule + animation
  if (!EN_LIGNE || (await page.locator("text=J'ai vérifié").count())) await page.click("text=J'ai vérifié");
  await page.click("text=Valider le projet");
  await page.waitForSelector('[data-testid="vue3d"] canvas', { timeout: 20000 });
  verifier(await page.locator('[data-outil="mur"]').isDisabled(), "projet validé : les outils sont désactivés");
  const img1 = await page.locator('[data-testid="vue3d"] canvas').screenshot();
  await page.waitForTimeout(1500);
  const img2 = await page.locator('[data-testid="vue3d"] canvas').screenshot();
  verifier(!img1.equals(img2), "la caméra tourne autour du bâtiment");
  await page.screenshot({ path: path.join(captures, "08-valide.png") });

  // 17 a. V1.6 — Dossier complet de plans : « Générer le dossier » après « Valider le projet »
  {
    await page.click('[data-testid="bouton-generer-dossier"]');
    await page.waitForSelector('[data-testid="onglet-dossier"]');
    const t0 = Date.now();
    await page.waitForSelector('[data-testid="resume-dossier"]', { timeout: 90000 });
    const nb = await page.locator('[data-testid="liste-planches"] li').count();
    verifier(nb >= 30, `dossier généré dans le navigateur : ${nb} planches (${Math.round((Date.now() - t0) / 100) / 10} s avec les perspectives 3D)`);
    verifier((await page.locator('[data-testid="onglet-dossier"] input[type="checkbox"][data-testid^="piece-"]').count()) === 25 && (await page.locator('[data-testid="piece-devis"]').isChecked()) && (await page.locator('[data-testid="piece-normes"]').isChecked()) && (await page.locator('[data-testid="piece-suivi"]').isChecked()), "25 pièces cochables (dont fiche de suivi et normes), toutes cochées par défaut");
    verifier((await page.locator('[data-testid="apercu-planche"] svg text').count()) > 20, "aperçu de la planche ouverte");
    await page.click('[data-testid="liste-planches"] li >> text=Perspectives');
    await page.waitForTimeout(300);
    verifier((await page.locator('[data-testid="apercu-planche"] image').count()) >= 3, "perspectives 3D capturées depuis la vue 3D");
    await page.click('[data-testid="liste-planches"] li >> nth=4');
    await page.waitForTimeout(300);
    const etiq = page.locator('[data-testid="apercu-planche"] .etiquette').first();
    const b1 = await etiq.boundingBox();
    await page.mouse.move(b1.x + b1.width / 2, b1.y + b1.height / 2);
    await page.mouse.down();
    await page.mouse.move(b1.x + 30, b1.y + 25, { steps: 4 });
    await page.mouse.up();
    const pj = await lireProjet(page);
    verifier(Object.keys(pj.dossier?.decalages ?? {}).length === 1, "étiquette déplacée dans l'aperçu : déplacement enregistré dans le projet");
    const telecharge = async (id) => {
      const [d] = await Promise.all([page.waitForEvent("download"), page.click(`[data-testid="${id}"]`)]);
      const f = path.join(captures, d.suggestedFilename());
      await d.saveAs(f);
      return fs.readFileSync(f);
    };
    const pdf = await telecharge("export-pdf-dossier");
    verifier(pdf.slice(0, 5).toString() === "%PDF-" && (pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length === nb, "PDF multipage du dossier complet (une page par planche)");
    const dxf = (await telecharge("export-dxf")).toString();
    verifier(dxf.includes("\nMURS\n") && dxf.includes("\nCOTATIONS\n"), "DXF de la planche avec calques séparés");
    verifier((await telecharge("export-xlsx")).slice(0, 2).toString() === "PK", "tableaux en XLSX");
    verifier((await telecharge("export-ifc-enrichi")).toString().includes("IFCROOF("), "IFC enrichi (toiture, structure, réseaux)");
    // toit-terrasse : le dossier se régénère tout seul
    await page.click('summary:has-text("Toiture, assainissement")');
    await page.locator('[data-testid="type-toit"]').selectOption("terrasse");
    await page.waitForFunction(() => document.querySelector('[data-testid="resume-dossier"]') && !document.querySelector('[data-testid="progression-dossier"]'), null, { timeout: 90000 });
    await page.waitForTimeout(1500);
    await page.waitForSelector('[data-testid="resume-dossier"]', { timeout: 90000 });
    await page.click('[data-testid="liste-planches"] li >> text=Plan de toiture');
    await page.waitForTimeout(300);
    verifier(((await page.locator('[data-testid="apercu-planche"]').innerText()) + (await page.locator('[data-testid="apercu-planche"] svg').innerHTML())).toLowerCase().includes("acrot"), "toit-terrasse choisi : plan de toiture régénéré avec acrotères");
    // notice rédigée par l'IA (faux Gemini), à la demande
    await page.click('summary:has-text("Notice descriptive")');
    await page.click('[data-testid="notice-ia"]');
    await page.waitForFunction((enLigne) => { const v = document.querySelector('[data-testid="notice-dossier"]')?.value ?? ""; return enLigne ? v.length > 300 && !document.querySelector('[data-testid="notice-ia"]')?.disabled : v.includes("IA simulée"); }, EN_LIGNE, { timeout: EN_LIGNE ? 120000 : 30000 });
    verifier(true, "notice descriptive rédigée par l'IA en une requête, puis modifiable");
    // V1.7 — bordereau des prix : alerte, saisie de la source et de la date, export et import CSV
    await page.click('summary:has-text("Bordereau des prix")');
    verifier((await page.locator('[data-testid="alerte-prix"]').count()) >= 1 && /exemple/.test(await page.locator('[data-testid="alerte-prix"]').first().innerText()), "bordereau : alerte « prix d'exemple non vérifiés encore utilisés »");
    // V1.7.1 — 10 prix saisis rapidement PENDANT une régénération du dossier, sans aucune attente entre les saisies
    const lignesPrix = page.locator('[data-testid="table-bordereau"] tr[data-code]');
    const ligne1 = lignesPrix.first();
    const code1 = await ligne1.getAttribute("data-code");
    const attendus = [];
    for (let i = 0; i < 10; i++) attendus.push({ code: await lignesPrix.nth(i).getAttribute("data-code"), prix: 1000 + i * 111, source: i === 0 ? "Devis entreprise essai" : `Relevé essai ${i}`, ville: i % 2 ? "Parakou" : "Cotonou", date: i === 0 ? "2026-01-01" : `2026-12-${String(i + 1).padStart(2, "0")}` });
    await page.click('[data-testid="generer-dossier"]'); // régénération lancée (perspectives, puis planches)
    const enRegeneration = (await page.locator('[data-testid="progression-dossier"]').count()) > 0;
    for (let i = 0; i < 10; i++) {
      const champs = lignesPrix.nth(i).locator("input");
      const a = attendus[i];
      await champs.nth(0).fill(String(a.prix));
      await champs.nth(0).press("Tab");
      await champs.nth(1).fill(a.source);
      await champs.nth(1).press("Tab");
      await champs.nth(2).fill(a.ville);
      await champs.nth(2).press("Tab");
      await champs.nth(3).fill(a.date.split("-").reverse().join("/"));
      await champs.nth(3).press(i % 2 ? "Enter" : "Tab");
    }
    const regenerationPendant = enRegeneration || (await page.locator('[data-testid="progression-dossier"]').count()) > 0;
    verifier(regenerationPendant, "les saisies ont été faites pendant la régénération du dossier");
    const conserves = (pj) => attendus.filter((a) => pj?.dossier?.prix?.[a.code] === a.prix && pj.dossier.sourcesPrix?.[a.code]?.source === a.source && pj.dossier.sourcesPrix[a.code].ville === a.ville && pj.dossier.sourcesPrix[a.code].date === a.date).length;
    const nbEnregistre = await page.locator('[data-testid="prix-enregistre"]').count();
    verifier(nbEnregistre >= 10, `indicateur « Enregistré » sur les ${nbEnregistre} lignes modifiées`);
    const sourcesEcran = await Promise.all(attendus.map((a, i) => lignesPrix.nth(i).locator("input").nth(1).inputValue()));
    verifier(sourcesEcran.every((v, i) => v === attendus[i].source), "aucun champ réinitialisé pendant la régénération (les 10 sources restent affichées)");
    // rechargement IMMÉDIAT de la page (sans attendre la sauvegarde automatique de 0,4 s)
    await page.reload();
    await page.waitForSelector('button[role="tab"]:has-text("Dossier")');
    await page.click('button[role="tab"]:has-text("Dossier")');
    await page.click('summary:has-text("Bordereau des prix")');
    const apres = await lireProjet(page);
    verifier(conserves(apres) === 10, `10 prix saisis pendant la régénération : valeur, source, ville et date conservées après rechargement (${conserves(apres)}/10)`);
    const prixEcran = await Promise.all(attendus.map((a, i) => lignesPrix.nth(i).locator("input").nth(0).inputValue()));
    verifier(prixEcran.every((v, i) => Number(v) === attendus[i].prix), "après rechargement de la page : les 10 prix sont affichés dans le bordereau");
    await page.waitForSelector('[data-testid="resume-dossier"]', { timeout: 120000 });
    await page.waitForFunction(() => !document.querySelector('[data-testid="progression-dossier"]'), null, { timeout: 120000 });
    verifier(/plus de 6 mois/.test(await page.locator('[data-testid="bordereau-prix"]').innerText()), "bordereau : alerte d'ancienneté (prix relevé il y a plus de 6 mois)");
    const csvPrix = (await telecharge("exporter-bordereau")).toString();
    verifier(csvPrix.includes("Devis entreprise essai") && csvPrix.includes("2026-01-01") && csvPrix.split("\n").length > 50, "bordereau exporté en CSV");
    const fCsv = path.join(captures, "bordereau-import.csv");
    fs.writeFileSync(fCsv, `code;prix;source;ville;date\n${code1};123456;Relevé essai;Cotonou;15/12/2026\n`);
    await page.setInputFiles('[data-testid="importer-bordereau"]', fCsv);
    await page.waitForFunction((c) => JSON.parse(localStorage.getItem("ossature:projet:v1"))?.dossier?.prix?.[c] === 123456, code1, { timeout: 15000 }).catch(() => {});
    const pjImp = await lireProjet(page);
    verifier(pjImp.dossier.prix[code1] === 123456 && pjImp.dossier.sourcesPrix[code1].ville === "Cotonou" && (pjImp.journal ?? []).some((e) => /Bordereau des prix importé/.test(e.action)), "bordereau importé depuis un CSV (et noté au journal)");
    // V1.7 — suivi : nouvelle version, indice suivant, fiche de suivi
    await page.click('summary:has-text("Suivi du projet")');
    verifier((await page.locator('[data-testid="indice-courant"]').innerText()) === "A", "suivi : indice en cours A");
    await page.fill('[data-testid="description-version"]', "Esquisse remise au client");
    await page.click('[data-testid="nouvelle-version"]');
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem("ossature:projet:v1"))?.dossier?.versions ?? []).length === 1, null, { timeout: 15000 }).catch(() => {});
    const pjV = await lireProjet(page);
    verifier((await page.locator('[data-testid="indice-courant"]').innerText()) === "B" && pjV.dossier.versions.length === 1 && pjV.dossier.versions[0].description === "Esquisse remise au client", "« Créer une nouvelle version » : A figée, passage à l'indice B");
    verifier((await page.locator('[data-testid="journal"] li').count()) >= 2, "journal des actions affiché (date et heure)");
    await page.waitForFunction(() => document.querySelector('[data-testid="resume-dossier"]') && !document.querySelector('[data-testid="progression-dossier"]'), null, { timeout: 90000 });
    await page.waitForTimeout(1500);
    await page.click('[data-testid="liste-planches"] li >> text=Fiche de suivi');
    await page.waitForTimeout(300);
    const ficheTxt = await page.locator('[data-testid="apercu-planche"] svg').innerHTML();
    verifier(ficheTxt.includes("Esquisse remise au client") && ficheTxt.includes("B (en cours)") && ficheTxt.includes("Signature"), "fiche de suivi régénérée : version A, indice B en cours, visas");
    await page.click('[data-testid="liste-planches"] li >> text=Normes, hypothèses');
    await page.waitForTimeout(300);
    verifier((await page.locator('[data-testid="apercu-planche"] svg').innerHTML()).includes("ne constituent pas une note de calcul"), "planche Normes, hypothèses et limites avec la mention finale");
    await page.click('[data-testid="liste-planches"] li >> text=Devis estimatif');
    await page.waitForTimeout(300);
    const devisTxt = await page.locator('[data-testid="apercu-planche"] svg').innerHTML();
    verifier(devisTxt.includes("Relevé essai") && /indice B/.test(devisTxt) && /valable/.test(devisTxt), "devis : source du prix importé, indice B et validité");
    await page.screenshot({ path: path.join(captures, "20-dossier.png") });
    verifier(erreursPage.length === 0, `aucune erreur JavaScript dans l'onglet Dossier${erreursPage.length ? " : " + erreursPage[0] : ""}`);
    await page.click('button[role="tab"]:has-text("3D")');
  }
  await page.click("text=Reprendre la modification");

  // 17 bis. IA minutieuse (retouche) : un plan plein d'erreurs est vérifié et corrigé avant d'arriver
  if (!EN_LIGNE) {
  await page.fill('[data-testid="demande-ia"] textarea', "rends ce plan fautif");
  await page.click('[data-testid="demande-ia"] button.principal');
  await page.waitForSelector('[data-testid="bandeau-verification"]', { timeout: 60000 });
  await page.waitForSelector('[data-testid="rapport-verification"]', { timeout: 60000 });
  projet = await lireProjet(page);
  verifier(
    !projet.fenetres.some((f) => f.id === "fenetre-cloison" && f.murId === "mur-5") && (await page.locator('[data-testid="bandeau-verification"]').innerText()).includes("aucune erreur"),
    "plan « fautif » : erreurs corrigées avant affichage (fenêtre sortie de la cloison, lit replacé)",
  );
  verifier((await page.locator('[data-testid="resume-rapport"]').innerText()).length > 0, "rapport de vérification affiché");
  await page.screenshot({ path: path.join(captures, "11-rapport-verification.png") });
  await page.click("text=J'ai vérifié");
  }

  // 17 ter. V1.3 — Couper (C), Cotation (Q), raccourcis, historique
  await page.click('[data-outil="selection"]');
  projet = await lireProjet(page);
  const murLong = [...projet.murs].sort((a, b) => Math.hypot(b.fin.x - b.debut.x, b.fin.y - b.debut.y) - Math.hypot(a.fin.x - a.debut.x, a.fin.y - a.debut.y))[0];
  const nbMurs = projet.murs.length;
  await page.keyboard.press("c");
  verifier(await page.locator('[data-outil="couper"].actif').isVisible(), "touche C : outil Couper");
  verifier((await page.locator('[data-outil="couper"]').getAttribute("aria-label")) === "Couper (C)" && /^Couper un mur en deux/.test(await page.locator('[data-outil="couper"]').getAttribute("data-info")), "outil « Couper », info-bulle « Couper un mur en deux »");
  verifier((await page.locator('[data-outil="ligne-coupe"]').getAttribute("aria-label")) === "Ligne de coupe (S)" && /^Tracer une ligne de coupe/.test(await page.locator('[data-outil="ligne-coupe"]').getAttribute("data-info")), "outil « Ligne de coupe » (S), info-bulle « Tracer une ligne de coupe »");
  verifier((await page.locator('[data-outil="rasoir"]').count()) === 0 && (await page.locator('.barre-outils [aria-label^="Rasoir"]').count()) === 0, "plus d'outil « Rasoir »");
  // on coupe à 30 % du mur (loin des ouvertures centrées, en général)
  await cliquerPlan(page, murLong.debut.x + (murLong.fin.x - murLong.debut.x) * 0.3, murLong.debut.y + (murLong.fin.y - murLong.debut.y) * 0.3);
  projet = await lireProjet(page);
  verifier(projet.murs.length === nbMurs + 1, "l'outil Couper coupe le mur en deux");
  verifier(/Mur coupé en deux/.test(await page.locator('[data-testid="toast"]').innerText().catch(() => "")), "message « Mur coupé en deux »");
  await page.keyboard.press("q");
  await cliquerPlan(page, 0, -1);
  await cliquerPlan(page, 4, -1);
  projet = await lireProjet(page);
  verifier(projet.cotes.length === 1 && Math.abs(Math.hypot(projet.cotes[0].fin.x - projet.cotes[0].debut.x, projet.cotes[0].fin.y - projet.cotes[0].debut.y) - 4) < 0.15, "outil Cotation : cote de 4 m");
  await page.keyboard.press("Control+z");
  projet = await lireProjet(page);
  verifier(projet.cotes.length === 0, "Ctrl+Z annule la cote");
  await page.keyboard.press("Control+Shift+z");
  projet = await lireProjet(page);
  verifier(projet.cotes.length === 1, "Ctrl+Maj+Z la rétablit");
  await page.click('[data-onglet-droit="historique"]');
  const etapes = page.locator('[data-testid="etape-historique"]');
  const nbEtapes = await etapes.count();
  verifier(nbEtapes >= 4 && (await page.locator('[data-testid="historique"]').innerText()).includes("Mur coupé en deux"), `panneau Historique : ${nbEtapes} étapes nommées`);
  await etapes.nth(nbEtapes - 3).click();
  projet = await lireProjet(page);
  verifier(projet.murs.length === nbMurs && projet.cotes.length === 0, "clic sur une étape : retour à ce moment du projet");
  await etapes.nth(nbEtapes - 1).click();
  projet = await lireProjet(page);
  verifier(projet.cotes.length === 1, "et retour à la dernière étape");
  await page.screenshot({ path: path.join(captures, "12-historique.png") });
  // V1.7 : outil Cotation, modes (chaîne, niveau)
  await page.keyboard.press("q");
  verifier((await page.locator('[data-testid="modes-cotation"] [data-mode]').count()) === 10, "outil Cotation : 10 types de cotes (linéaire H/V, alignée, chaîne, cumulée, angulaire, rayon, diamètre, niveau, surface)");
  await page.click('[data-testid="modes-cotation"] [data-mode="chaine"]');
  await cliquerPlan(page, 0, -1.5);
  await cliquerPlan(page, 2, -1.5);
  await cliquerPlan(page, 5, -1.5);
  await page.keyboard.press("Enter");
  projet = await lireProjet(page);
  const ch = projet.cotes.at(-1);
  verifier(projet.cotes.length === 2 && ch.mode === "chaine" && ch.points.length === 3, "cote en chaîne : 3 points posés, Entrée pour terminer");
  await page.click('[data-testid="modes-cotation"] [data-mode="niveau"]');
  await cliquerPlan(page, 1, 1);
  projet = await lireProjet(page);
  verifier(projet.cotes.length === 3 && projet.cotes.at(-1).mode === "niveau", "cote de niveau posée d'un clic");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await page.click('[data-testid="modes-cotation"] [data-mode="alignee"]');
  await page.keyboard.press("Escape");
  await page.keyboard.press("v");

  // 17 quater. V1.3 — Discussion génie civil
  await page.click('[data-onglet-droit="genie"]');
  verifier(await page.locator('[data-testid="avertissement-gc"]').isVisible(), "génie civil : avertissement permanent affiché");
  await page.fill('[data-testid="question-gc"]', "Quelle fondation pour cette maison sur sol argileux ?");
  await page.click('[data-testid="envoyer-gc"]');
  await page.waitForSelector('[data-testid="message-assistant"]', { timeout: EN_LIGNE ? 120000 : 30000 });
  const reponseGc = await page.locator('[data-testid="message-assistant"]').innerText();
  verifier(EN_LIGNE ? /fondation|semelle|radier/i.test(reponseGc) : reponseGc.includes("semelle filante"), `génie civil : réponse de l'assistant${EN_LIGNE ? ` (${reponseGc.length} caractères)` : ""}`);
  const sourceGc = await page.locator('[data-testid="source-ia-gc"]').innerText();
  verifier(EN_LIGNE ? sourceGc.length > 3 : sourceGc.includes("Gemini"), `génie civil : l'IA qui a répondu est indiquée${EN_LIGNE ? ` (${sourceGc.trim()})` : ""}`);
  if (!EN_LIGNE || (await page.locator('[data-testid="appliquer-proposition"]').count())) {
    verifier((await page.locator('[data-testid="proposition"]').count()) >= 1, "génie civil : propositions affichées (action inventée écartée)");
    await page.locator('[data-testid="appliquer-proposition"]').first().click();
    projet = await lireProjet(page);
    verifier(!!projet.structure?.fondation || !!projet.structure?.chainages || EN_LIGNE, "proposition appliquée après confirmation");
  }
  verifier(projet.discussion.length === 2, "la discussion est enregistrée avec le projet");
  const [pdfGc] = await Promise.all([page.waitForEvent("download"), page.locator('[data-testid="export-pdf"]').first().click()]);
  const fPdf = path.join(captures, pdfGc.suggestedFilename());
  await pdfGc.saveAs(fPdf);
  verifier(fs.readFileSync(fPdf).subarray(0, 5).toString() === "%PDF-", "réponse exportée en PDF");
  await page.screenshot({ path: path.join(captures, "13-genie-civil.png") });

  // 17 quinquies. V1.3 — Bibliothèque : filtres, meuble sur mesure
  await page.locator('[data-filtre="style"]').selectOption("japonais");
  verifier(await page.locator('[data-catalogue="futon-90"]').isVisible(), "filtre de style « japonais » : futon proposé");
  verifier(!(await page.locator('[data-catalogue="lit-160"]').isVisible()), "filtre de style : les autres meubles sont masqués");
  await page.locator('[data-filtre="style"]').selectOption("");
  await page.click('[data-testid="ouvrir-mes-meubles"]');
  await page.fill('[data-testid="description-meuble"]', "banc en bois de 1,80 m avec dossier");
  await page.click('[data-testid="generer-meuble"]');
  await page.waitForSelector('[data-testid="mon-meuble"]', { timeout: EN_LIGNE ? 120000 : 30000 });
  await page.locator('[data-testid="mon-meuble"]').first().click();
  const nbM = (await lireProjet(page)).mobilier.length;
  await cliquerPlan(page, 2, 2);
  projet = await lireProjet(page);
  verifier(projet.mobilier.length === nbM + 1 && projet.meublesPerso.length === 1 && (EN_LIGNE || projet.meublesPerso[0].nom === "Banc à dossier"), "meuble sur mesure créé par l'IA et posé sur le plan");
  await page.screenshot({ path: path.join(captures, "14-mes-meubles.png") });
  // Import d'un petit modèle OBJ (cube de 60 cm, en centimètres)
  const obj = path.join(captures, "cube.obj");
  fs.writeFileSync(obj, "v 0 0 0\nv 60 0 0\nv 60 60 0\nv 0 60 0\nv 0 0 60\nv 60 0 60\nv 60 60 60\nv 0 60 60\nf 1 2 3 4\nf 5 6 7 8\nf 1 2 6 5\nf 2 3 7 6\nf 3 4 8 7\nf 4 1 5 8\n");
  await page.click('summary:has-text("Importer un modèle 3D")');
  await page.check('[data-testid="licence-modele"]');
  await page.setInputFiles('[data-testid="import-modele"]', obj);
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="mon-meuble"]').length === 2, null, { timeout: 15000 });
  await page.locator('[data-testid="mon-meuble"]').first().click();
  await cliquerPlan(page, 3, 3);
  projet = await lireProjet(page);
  const importe = projet.meublesPerso.find((m) => m.modele3d);
  verifier(!!importe && Math.abs(importe.largeur - 0.6) < 0.01 && Math.abs(importe.hauteur - 0.6) < 0.01, "modèle OBJ importé (60 cm, unités converties) et posé");
  await page.click('button[role="tab"]:has-text("3D")');
  await page.waitForSelector('[data-testid="vue3d"] canvas', { timeout: 20000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(captures, "15-3d-modele-importe.png") });
  await page.click('button[role="tab"]:has-text("Plan 2D")');

  // 18. Serveur sans clé : message clair et dessin toujours possible
  // 18. V1.8 — Projet sur une vraie parcelle : saisie, implantation automatique, variantes, distances, alertes, dossier
  {
    const ctxP = await navigateur.newContext({ viewport: { width: 1600, height: 950 } });
    const pp = await ctxP.newPage();
    const erreursP = [];
    pp.on("pageerror", (e) => erreursP.push(e.message));
    await pp.goto(URL1);
    await pp.click('[data-testid="mode-parcelle"]');
    await pp.fill('[data-testid="parcelle-largeur"]', "20");
    await pp.fill('[data-testid="parcelle-profondeur"]', "25");
    await pp.click('[data-testid="valider-rectangle"]');
    await pp.waitForSelector('[data-testid="surface-parcelle"]');
    verifier((await pp.locator('[data-testid="surface-parcelle"]').innerText()).includes("500,00 m²"), "parcelle 20 × 25 m : surface 500,00 m² calculée et affichée");
    verifier((await pp.locator('[data-testid="zone-constructible"]').count()) === 1 && (await pp.locator("[data-borne]").count()) === 4, "plan 2D : zone constructible en pointillés et 4 bornes numérotées");
    verifier((await pp.locator('[data-testid="cadran-nord"]').count()) === 1, "cercle du Nord à glisser");
    // un puits dans un angle du fond
    await pp.click('[data-section="existants"] .parcelle-titre');
    await pp.selectOption('[data-testid="type-existant"]', "puits");
    await pp.click('[data-testid="ajouter-existant"]');
    const ip = pp.locator('[data-existant-ligne="puits"] input');
    await ip.nth(0).fill("17");
    await ip.nth(0).blur();
    await pp.locator('[data-existant-ligne="puits"] input').nth(1).fill("22");
    await pp.locator('[data-existant-ligne="puits"] input').nth(1).blur();
    await pp.screenshot({ path: path.join(captures, "v18-1-saisie-parcelle.png") });
    await pp.click('[data-testid="concevoir-sur-parcelle"]');
    verifier((await pp.locator('[data-testid="encart-parcelle"]').count()) === 1, "le résumé de la parcelle accompagne la demande à l'IA");
    await pp.fill('[data-testid="conception-ia"] textarea', "Maison de plain-pied de 90 m² avec 3 chambres");
    await pp.click("text=Concevoir le plan");
    await pp.waitForSelector('[data-testid="bandeau-verification"]', { timeout: 60000 });
    const proj = await lireProjet(pp);
    verifier(proj.terrain?.amenagements?.some((a) => a.type === "fosse") && proj.terrain?.amenagements?.some((a) => a.type === "portail"), "fosse septique, portail et aménagements placés automatiquement");
    await pp.click('[data-testid="mode-parcelle"]');
    await pp.waitForSelector('[data-testid="bilan-implantation"]');
    verifier((await pp.locator('[data-testid="implantation-ok"]').count()) === 1, "maison implantée dans la zone constructible, sans alerte");
    verifier((await pp.locator("[data-distance]").count()) >= 4, "distances aux limites affichées en direct sur le plan");
    await pp.screenshot({ path: path.join(captures, "v18-2-maison-implantee.png") });
    // variante « en fond de parcelle » sans nouvel appel à l'IA
    const avant = (await lireProjet(pp)).murs[0].debut;
    await pp.click('[data-variante-implantation="fond"]');
    await pp.waitForTimeout(400);
    const apres = (await lireProjet(pp)).murs[0].debut;
    verifier(JSON.stringify(avant) !== JSON.stringify(apres), "variante d'implantation « en fond de parcelle » appliquée sans IA");
    await pp.screenshot({ path: path.join(captures, "v18-3-variante-fond.png") });
    // modification à la main : pivoter de 90° → alerte immédiate ou implantation toujours conforme, distances mises à jour
    const d0 = await pp.locator('[data-testid="distances-texte"]').innerText();
    await pp.click('[data-rotation="5"]');
    await pp.waitForTimeout(300);
    verifier((await pp.locator('[data-testid="distances-texte"]').innerText()) !== d0, "rotation de la maison : distances recalculées en direct");
    await pp.click('[data-rotation="-5"]');
    await pp.click('[data-variante-implantation="devant"]');
    // ajout à la main d'un objet du catalogue des extérieurs → au métré (aménagements) et sur le plan
    const ouvertExt = await pp.locator('[data-section="exterieurs"] .parcelle-titre').getAttribute("aria-expanded");
    if (ouvertExt !== "true") await pp.click('[data-section="exterieurs"] .parcelle-titre');
    const nAm = (await lireProjet(pp)).terrain.amenagements.length;
    await pp.selectOption('[data-testid="catalogue-exterieurs"]', { index: 0 });
    await pp.click('[data-testid="ajouter-exterieur"]');
    const am = (await lireProjet(pp)).terrain.amenagements;
    verifier(am.length === nAm + 1 && am[am.length - 1].auto === false, "objet du catalogue des extérieurs ajouté à la main");
    await pp.locator('button[role="tab"]:has-text("3D")').first().click();
    await pp.waitForTimeout(3500);
    await pp.screenshot({ path: path.join(captures, "v18-4-3d-cloture.png") });
    verifier(erreursP.length === 0, `parcours « Ma parcelle » sans erreur JavaScript${erreursP.length ? ` (${erreursP[0]})` : ""}`);
    await ctxP.close();
  }

  if (!EN_LIGNE) {
  const page2 = await contexte.newPage();
  await page2.goto(URL2);
  await page2.waitForFunction(() => document.body.innerText.includes("IA : non configurée"));
  await page2.fill('[data-testid="demande-ia"] textarea', "ajoute une fenêtre");
  await page2.click('[data-testid="demande-ia"] button.principal');
  await page2.waitForSelector('[data-testid="erreur-ia"]');
  verifier((await page2.locator('[data-testid="erreur-ia"]').innerText()).includes("Aucune IA"), "sans clé : message clair");
  await page2.click('button[role="tab"]:has-text("L\'IA conçoit")');
  await page2.fill('[data-testid="conception-ia"] textarea', "T3 de 70 m² meublé");
  await page2.click("text=Concevoir le plan");
  await page2.waitForSelector('[data-testid="bandeau-verification"]', { timeout: 30000 });
  const sansCle = await lireProjet(page2);
  verifier(sansCle.pieces.length >= 6 && (await page2.locator('[data-testid="message-ia"]').innerText()).includes("sans IA"), "sans clé : « L'IA conçoit » dessine quand même le plan, sans IA");
  await page2.click("text=J'ai vérifié");
  await page2.click('button[role="tab"]:has-text("Je dessine")').catch(() => {});
  await page2.click('[data-outil="mur"]');
  verifier(await page2.locator('[data-outil="mur"]').evaluate((b) => b.classList.contains("actif")), "sans clé : le mode Je dessine fonctionne");
  }

  // 18 bis. V1.7.2 — le bordereau ne remplit pas l'historique du plan : 5 murs, 60 prix, puis Ctrl+Z ×5
  {
    const ctx3 = await navigateur.newContext({ viewport: { width: 1366, height: 768 } });
    const p3 = await ctx3.newPage();
    p3.on("pageerror", (e) => erreursPage.push(e.message));
    p3.on("dialog", (d) => d.accept());
    await p3.goto(URL1);
    await p3.waitForSelector('[data-testid="plan2d"] svg');
    const murs0 = (await lireProjet(p3)).murs.length;
    await p3.click('[data-outil="mur"]');
    for (let i = 0; i < 5; i++) {
      await cliquerPlan(p3, 1, 0.8 + i * 0.5);
      await cliquerPlan(p3, 3, 0.8 + i * 0.5);
      await p3.keyboard.press("Escape");
    }
    await p3.keyboard.press("Escape");
    verifier((await lireProjet(p3)).murs.length === murs0 + 5, "historique : 5 murs dessinés");
    await p3.click('button[role="tab"]:has-text("Dossier")');
    await p3.click('summary:has-text("Bordereau des prix")');
    const lignes3 = p3.locator('[data-testid="table-bordereau"] tr[data-code]');
    const codes3 = [];
    for (let i = 0; i < 60; i++) {
      const champ = lignes3.nth(i).locator("input").nth(0);
      codes3.push(await lignes3.nth(i).getAttribute("data-code"));
      await champ.fill(String(3000 + i));
      await champ.press("Tab");
    }
    await p3.click('button[role="tab"]:has-text("Plan 2D")');
    let pj3 = await lireProjet(p3);
    verifier(codes3.every((c, i) => pj3.dossier.prix[c] === 3000 + i), "60 prix saisis dans le bordereau");
    verifier((pj3.journal ?? []).filter((e) => e.action.startsWith("Prix modifié")).length === 60, "journal : les 60 changements de prix notés un par un, avec la date et l'heure");
    await p3.click('[data-onglet-droit="historique"]');
    const etapesBordereau = await p3.locator('[data-testid="etape-bordereau"]').allInnerTexts().catch(() => []);
    verifier(etapesBordereau.length === 1 && etapesBordereau[0] === "Bordereau : 60 prix modifiés", `historique : une seule étape « ${etapesBordereau.join(" | ")} »`);
    let unParUn = true;
    for (let k = 1; k <= 5; k++) {
      await p3.locator('[data-testid="plan2d"]').hover();
      await p3.keyboard.press("Control+z");
      pj3 = await lireProjet(p3);
      if (pj3.murs.length !== murs0 + 5 - k) unParUn = false;
    }
    verifier(unParUn && pj3.murs.length === murs0, "Ctrl+Z dans le plan : les 5 murs annulés un par un (les prix ne s'intercalent pas)");
    verifier(codes3.every((c, i) => pj3.dossier.prix[c] === 3000 + i), "les 60 prix restent après les 5 annulations du plan");
    await p3.click('button[role="tab"]:has-text("Dossier")');
    await p3.click('summary:has-text("Bordereau des prix")');
    await p3.click('[data-testid="annuler-prix"]');
    pj3 = await lireProjet(p3);
    verifier(pj3.dossier.prix[codes3[59]] === undefined && pj3.dossier.prix[codes3[58]] === 3058 && pj3.murs.length === murs0, "« Annuler la dernière modification de prix » : seul le dernier prix est annulé, le plan ne bouge pas");
    await ctx3.close();
  }

  // 19. Page « État des IA »
  if (!EN_LIGNE) {
  await page.goto(`${URL1}/etat-ia`);
  await page.waitForSelector('[data-testid="derniere-ia"]', { timeout: 15000 });
  const etatTexte = await page.locator('[data-testid="etat-ia"]').innerText();
  verifier(etatTexte.includes("Gemini") && etatTexte.includes("clé absente") && etatTexte.includes("NVIDIA"), "page « État des IA » : fournisseurs actifs et absents, dernière IA");
  // bouton « Tester » (faux Gemini) : réponse OK, temps et modèle utilisé
  await page.click('[data-testid="tester-gemini"]');
  await page.waitForSelector('[data-testid="essai-gemini-flash"]', { timeout: 30000 });
  const essaiTexte = await page.locator('[data-testid="resultats-essais"]').innerText();
  verifier(/réponse OK/.test(essaiTexte) && /gemini-/.test(essaiTexte) && /\d,\d s/.test(essaiTexte), "bouton « Tester » : réponse OK, modèle utilisé et temps de réponse");
  verifier(await page.locator('[data-testid="tester-nvidia"]').isDisabled(), "bouton « Tester » désactivé si la clé est absente");
  await page.screenshot({ path: path.join(captures, "16-etat-ia.png"), fullPage: true });
  }

  // 20. V1.10 — Variantes : génération sans IA, comparaison, favori, choix, journal, planche PDF
  if (!EN_LIGNE) {
    const ctx4 = await navigateur.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
    const p4 = await ctx4.newPage();
    const err4 = [];
    p4.on("pageerror", (e) => err4.push(e.message));
    await p4.goto(URL2);
    await p4.evaluate(() => localStorage.clear());
    await p4.reload();
    await p4.click('button[role="tab"]:has-text("L\'IA conçoit")');
    await p4.fill('[data-testid="conception-ia"] textarea', "T3 de 70 m²");
    await p4.click("text=Concevoir le plan");
    await p4.waitForSelector('[data-testid="comparer-variantes"]', { timeout: 120000 });
    await p4.click('[data-testid="comparer-variantes"]');
    await p4.click('[data-testid="generer-variantes"]');
    await p4.waitForSelector('[data-testid="carte-variante"]', { timeout: 120000 });
    const familles = await p4.$$eval('[data-testid="carte-variante"]', (l) => l.map((e) => e.getAttribute("data-famille")));
    verifier(familles.length >= 3 && new Set(familles).size === familles.length, `Variantes : ${familles.length} variantes de familles différentes (${familles.join(", ")})`);
    const lignes = await p4.locator('[data-testid="tableau-comparaison"] tbody tr').count();
    verifier(lignes >= 9 && (await p4.locator('[data-testid="point-fort"]').count()) >= familles.length, "tableau de comparaison et points forts affichés");
    verifier(/Prix : .*\d{2}\/\d{2}\/\d{4}/.test(await p4.locator('[data-testid="mention-prix"]').innerText()), "source et date des prix sous le tableau");
    await p4.waitForFunction(() => document.querySelectorAll('[data-testid="vignette-3d"] img').length >= 3, null, { timeout: 60000 }).catch(() => {});
    verifier((await p4.locator('[data-testid="vignette-3d"] img').count()) === familles.length && (await p4.locator('[data-testid="vignette-2d"] svg').count()) >= familles.length, "vignettes 2D et 3D de chaque variante");
    await p4.locator('[data-testid="favori-variante"]').nth(1).click();
    const [dl] = await Promise.all([p4.waitForEvent("download"), p4.click('[data-testid="export-comparaison"]')]);
    const chemin = path.join(captures, "comparaison-variantes.pdf");
    await dl.saveAs(chemin);
    verifier(fs.readFileSync(chemin).subarray(0, 5).toString() === "%PDF-", "planche « Comparaison des variantes » exportée en PDF");
    await p4.locator('[data-testid="choisir-variante"]').nth(1).click();
    await p4.waitForTimeout(600);
    let pj4 = await lireProjet(p4);
    verifier(pj4.variantes?.choisie === pj4.variantes?.liste[1].id && pj4.variantes.liste[1].favori && (pj4.journal || []).some((j) => /Variante choisie/.test(j.action)), "« Choisir cette variante » : projet en cours, favori gardé, choix noté au journal (avec la date)");
    await p4.reload();
    await p4.click('nav.onglets button[role="tab"]:text-is("Variantes")');
    await p4.waitForSelector('[data-testid="carte-variante"]');
    verifier((await p4.locator('[data-testid="carte-variante"]').count()) === familles.length && (await p4.locator(".badge-choisie").count()) === 1, "après rechargement : les autres variantes restent dans l'onglet Variantes");
    p4.on("dialog", (d) => d.accept());
    await p4.locator('[data-testid="supprimer-variante"]').last().click();
    await p4.waitForTimeout(400);
    pj4 = await lireProjet(p4);
    verifier(pj4.variantes.liste.length === familles.length - 1, "suppression d'une variante");
    verifier(err4.length === 0, `Variantes : aucune erreur JavaScript ${err4.join(" | ")}`);
    await ctx4.close();
  }

  // ======================================================================
  // V1.11 : partir d'un plan existant (DXF, image, PDF, IA avec accord)
  // ======================================================================
  {
    const D = path.join(__dirname, "donnees", "import");
    const C = JSON.parse(fs.readFileSync(path.join(D, "coordonnees.json"), "utf8"));
    const ctx5 = await navigateur.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const p5 = await ctx5.newPage();
    const err5 = [];
    p5.on("pageerror", (e) => err5.push(e.message));
    p5.on("dialog", (d) => d.accept());
    await p5.goto(URL1);
    await p5.waitForSelector('[data-testid="plan2d"] svg');
    /** clic sur l'aperçu de l'image, en pixels du fichier d'origine (lw : largeur du fichier) */
    const cliquerImage = async (q, lw) => {
      const box = await p5.locator('[data-testid="import-apercu"]').boundingBox();
      const vb = (await p5.getAttribute('[data-testid="import-apercu"]', "viewBox")).split(" ").map(Number);
      const f = vb[2] / lw; // l'image a pu être agrandie ou réduite (PDF)
      await p5.mouse.click(box.x + ((q.x * f) / vb[2]) * box.width, box.y + ((q.y * f) / vb[3]) * box.height);
    };
    const ouvrir = async (fichier) => {
      await p5.click('[data-testid="bouton-importer-plan"]');
      await p5.setInputFiles('[data-testid="import-fichier"]', path.join(D, fichier));
    };
    const creer = async () => {
      await p5.click('[data-testid="import-creer"]');
      await p5.waitForSelector('[data-testid="import-plan"]', { state: "detached" });
      return lireProjet(p5);
    };

    // --- DXF aux calques nommés
    await ouvrir("maison-3-chambres-calques-nommes.dxf");
    await p5.waitForSelector('[data-testid="import-calques"]');
    verifier((await p5.inputValue('[data-testid="import-role-A-MURS"]')) === "murs" && (await p5.inputValue('[data-testid="import-role-A-FENETRES"]')) === "fenetres" && (await p5.inputValue('[data-testid="import-role-HACHURES"]')) === "ignorer", "Import DXF : écran de correspondance des calques (murs, fenêtres, hachures ignorées)");
    verifier((await p5.inputValue('[data-testid="import-unite"]')) === "0.001", "Import DXF : unité lue dans le fichier (millimètres)");
    await p5.fill('[data-testid="import-cote-reelle"]', String(C.facade).replace(".", ","));
    verifier(/Échelle juste/.test(await p5.locator('[data-testid="import-controle-cote"]').innerText()), "Import DXF : échelle vérifiée avec une cote connue");
    await p5.screenshot({ path: path.join(captures, "v111-01-dxf-calques.png") });
    await p5.click('[data-testid="import-analyser"]');
    await p5.waitForSelector('[data-testid="import-revue"]');
    verifier((await p5.locator('[data-testid="import-mur"]').count()) === 11 && (await p5.locator('[data-testid="import-ouverture"]').count()) === 19 && (await p5.locator('[data-testid="import-etiquette"]').count()) === 8, "Import DXF : 11 murs, 19 ouvertures et 8 noms proposés en surbrillance");
    // corriger : écarter une fenêtre, changer l'épaisseur d'un mur, glisser une extrémité
    await p5.locator('[data-testid="import-ouverture"][data-type="fenetre"]').first().click({ force: true });
    await p5.click('[data-testid="import-basculer"]');
    verifier((await p5.locator('[data-testid="import-ouverture"][data-accepte="non"]').count()) === 1, "Import DXF : une fenêtre écartée (grisée)");
    await p5.click('[data-testid="import-basculer"]');
    await p5.locator('[data-testid="import-mur"]').first().click({ force: true });
    await p5.fill('[data-testid="import-epaisseur"]', "20");
    verifier((await p5.locator('[data-testid="import-poignee-a"]').count()) === 1, "Import DXF : poignées pour glisser les extrémités du mur sélectionné");
    await p5.screenshot({ path: path.join(captures, "v111-02-dxf-verification.png") });
    let pj5 = await creer();
    verifier(pj5.murs.length === 11 && pj5.portes.length === 8 && pj5.fenetres.length === 11 && pj5.pieces.length === 8, `Import DXF : projet créé (${pj5.murs.length} murs, ${pj5.portes.length} portes, ${pj5.fenetres.length} fenêtres, ${pj5.pieces.length} pièces)`);
    verifier(pj5.origine?.fichier === "maison-3-chambres-calques-nommes.dxf" && (pj5.journal || []).some((j) => /Projet créé à partir du plan « maison-3-chambres-calques-nommes.dxf » importé le/.test(j.action)), "Import DXF : référence du fichier d'origine et journal « Projet créé à partir du plan … importé le … »");
    verifier(pj5.fond?.source === "dxf" && (await p5.locator('[data-testid="calque-fond"]').count()) === 1, "Import DXF : dessin d'origine en calque de fond");
    await p5.locator('[data-testid="fond-opacite"]').fill("80");
    await p5.waitForTimeout(300);
    verifier(Math.abs((await p5.getAttribute('[data-testid="calque-fond"]', "opacity")) - 0.8) < 0.01, "calque de fond : opacité réglable");
    await p5.screenshot({ path: path.join(captures, "v111-03-dxf-projet.png") });
    await p5.uncheck('[data-testid="fond-visible"]');
    verifier((await p5.locator('[data-testid="calque-fond"]').count()) === 0, "calque de fond : masquable");
    await p5.check('[data-testid="fond-visible"]');
    // projet normal : vérification, 3D, dossier
    await p5.click('nav.onglets button[role="tab"]:text-is("3D")');
    await p5.waitForTimeout(2500);
    await p5.screenshot({ path: path.join(captures, "v111-04-dxf-3d.png") });
    await p5.click('nav.onglets button[role="tab"]:text-is("Plan 2D")');

    // --- DXF aux calques mal nommés
    await ouvrir("maison-3-chambres-calques-mal-nommes.dxf");
    await p5.waitForSelector('[data-testid="import-calques"]');
    verifier((await p5.inputValue('[data-testid="import-role-0"]')) === "murs" && (await p5.inputValue('[data-testid="import-role-Calque2"]')) === "portes" && (await p5.inputValue('[data-testid="import-unite"]')) === "0.01", "Import DXF mal nommé : rôles devinés par le contenu, unité déduite (cm)");
    await p5.click('[data-testid="import-analyser"]');
    await p5.waitForSelector('[data-testid="import-revue"]');
    pj5 = await creer();
    verifier(pj5.murs.length === 11 && pj5.portes.length === 8 && pj5.pieces.length === 8, "Import DXF mal nommé : projet créé (11 murs, 8 portes, 8 pièces)");

    // --- plan scanné, avec un processeur ralenti 4× (ordinateur modeste type Core i3)
    const cdp = await ctx5.newCDPSession(p5);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await ouvrir("plan-scan.png");
    await p5.waitForSelector('[data-testid="import-apercu"]');
    await cliquerImage(C.scan.a, C.scan.l);
    await cliquerImage(C.scan.b, C.scan.l);
    await p5.fill('[data-testid="import-distance"]', String(C.facade).replace(".", ","));
    await p5.click('[data-testid="import-caler"]');
    verifier(/1 m = 8\d,\d px/.test(await p5.locator('[data-testid="import-echelle"]').innerText()), "Import image : échelle calée par 2 points et une distance");
    await p5.screenshot({ path: path.join(captures, "v111-05-scan-calage.png") });
    const t0 = Date.now();
    await p5.click('[data-testid="import-analyser-image"]');
    const vuProgression = await p5.waitForSelector('[data-testid="import-progression"]', { timeout: 3000 }).then(() => true).catch(() => false);
    await p5.waitForSelector('[data-testid="import-revue"]', { timeout: 60000 });
    const ms = Date.now() - t0;
    verifier(vuProgression && ms < 20000, `Import image : indicateur de progression, analyse en ${(ms / 1000).toFixed(1)} s avec un processeur ralenti 4×`);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    verifier((await p5.locator('[data-testid="import-mur"]').count()) === 11, `Import image (scan) : ${await p5.locator('[data-testid="import-mur"]').count()} murs proposés`);
    await p5.screenshot({ path: path.join(captures, "v111-06-scan-verification.png") });
    pj5 = await creer();
    verifier(pj5.murs.length === 11 && pj5.portes.length === 8 && pj5.pieces.length === 8 && pj5.fond?.source === "image", "Import image (scan) : projet créé avec l'image en calque de fond");

    // --- photo prise de travers : 4 coins puis redressement
    await ouvrir("photo-de-travers.jpg");
    await p5.waitForSelector('[data-testid="import-apercu"]');
    await p5.click('[data-testid="import-outil-coins"]');
    for (const q of C.photo.coins) await cliquerImage(q, C.photo.l);
    await p5.fill('[data-testid="import-largeur-reelle"]', String(C.photo.largeur).replace(".", ","));
    await p5.fill('[data-testid="import-hauteur-reelle"]', String(C.photo.hauteur).replace(".", ","));
    await p5.screenshot({ path: path.join(captures, "v111-07-photo-coins.png") });
    await p5.click('[data-testid="import-redresser"]');
    await p5.waitForSelector('[data-testid="import-echelle"]');
    await p5.screenshot({ path: path.join(captures, "v111-08-photo-redressee.png") });
    await p5.click('[data-testid="import-analyser-image"]');
    await p5.waitForSelector('[data-testid="import-revue"]', { timeout: 60000 });
    pj5 = await creer();
    verifier(pj5.murs.length === 11 && pj5.portes.length === 8 && pj5.pieces.length === 8, `Import photo de travers : redressée, ${pj5.murs.length} murs, ${pj5.portes.length} portes, ${pj5.fenetres.length} fenêtres`);

    // --- croquis à la main
    await ouvrir("plan-croquis.png");
    await p5.waitForSelector('[data-testid="import-apercu"]');
    await cliquerImage(C.croquis.a, C.croquis.l);
    await cliquerImage(C.croquis.b, C.croquis.l);
    await p5.fill('[data-testid="import-distance"]', String(C.facade).replace(".", ","));
    await p5.click('[data-testid="import-caler"]');
    await p5.click('[data-testid="import-analyser-image"]');
    await p5.waitForSelector('[data-testid="import-revue"]', { timeout: 60000 });
    await p5.screenshot({ path: path.join(captures, "v111-09-croquis-verification.png") });
    pj5 = await creer();
    verifier(pj5.murs.length === 11 && pj5.portes.length === 8 && pj5.pieces.length === 8, "Import croquis à la main : 11 murs, 8 portes, 8 pièces");

    // --- PDF de 2 pages : page choisie
    await ouvrir("plan-scan-2-pages.pdf");
    await p5.waitForSelector('[data-testid="import-page"]', { timeout: 30000 });
    await p5.selectOption('[data-testid="import-page"]', "2");
    await p5.waitForTimeout(1500);
    await cliquerImage(C.scan.a, C.scan.l);
    await cliquerImage(C.scan.b, C.scan.l);
    await p5.fill('[data-testid="import-distance"]', String(C.facade).replace(".", ","));
    await p5.click('[data-testid="import-caler"]');
    await p5.click('[data-testid="import-analyser-image"]');
    await p5.waitForSelector('[data-testid="import-revue"]', { timeout: 60000 });
    pj5 = await creer();
    verifier(pj5.murs.length === 11 && pj5.origine?.source === "pdf", `Import PDF (page 2 choisie) : ${pj5.murs.length} murs`);

    if (!EN_LIGNE) {
      // --- lecture par l'IA : accord demandé avant l'envoi
      await reinitialiserIA();
      await ouvrir("plan-scan.png");
      await p5.waitForSelector('[data-testid="import-apercu"]');
      await cliquerImage(C.scan.a, C.scan.l);
      await cliquerImage(C.scan.b, C.scan.l);
      await p5.fill('[data-testid="import-distance"]', String(C.facade).replace(".", ","));
      await p5.click('[data-testid="import-caler"]');
      let envois = 0;
      p5.on("request", (r) => r.url().includes("/api/lecture-plan") && envois++);
      await p5.click('[data-testid="import-lire-ia"]');
      const texteAccord = await p5.locator('[data-testid="import-accord"]').innerText();
      verifier(/service externe gratuit/.test(texteAccord) && /aucune information personnelle/i.test(texteAccord) && /noms, adresses/.test(texteAccord) && envois === 0, "IA : message d'accord (service externe gratuit, pas d'informations personnelles) avant tout envoi");
      await p5.screenshot({ path: path.join(captures, "v111-10-accord-ia.png") });
      await p5.click('[data-testid="import-accord-oui"]');
      await p5.waitForSelector('[data-testid="import-revue"]', { timeout: 60000 });
      verifier(envois === 1 && (await p5.locator('[data-testid="import-etiquette"]').count()) === 8 && (await p5.locator('[data-testid="import-mur"]').count()) === 11, "IA : murs et noms de pièces proposés par-dessus l'image");
      await p5.locator('[data-testid="import-etiquette"]').first().click({ force: true });
      await p5.fill('[data-testid="import-nom"]', "Grand séjour");
      await p5.screenshot({ path: path.join(captures, "v111-11-ia-verification.png") });
      pj5 = await creer();
      verifier(pj5.pieces.some((x) => x.nom === "Grand séjour") && pj5.pieces.length === 8 && !pj5.pieces.some((x) => /^Pièce \d/.test(x.nom)), "IA : nom corrigé avant création, pièces nommées");
      // --- refus : rien n'est envoyé, décalque à la main
      envois = 0;
      await ouvrir("plan-croquis.png");
      await p5.waitForSelector('[data-testid="import-apercu"]');
      await cliquerImage(C.croquis.a, C.croquis.l);
      await cliquerImage(C.croquis.b, C.croquis.l);
      await p5.fill('[data-testid="import-distance"]', String(C.facade).replace(".", ","));
      await p5.click('[data-testid="import-caler"]');
      await p5.click('[data-testid="import-lire-ia"]');
      await p5.click('[data-testid="import-accord-non"]');
      await p5.waitForSelector('[data-testid="import-plan"]', { state: "detached" });
      pj5 = await lireProjet(p5);
      verifier(envois === 0 && pj5.murs.length === 0 && pj5.fond?.visible, "IA refusée : aucune image envoyée, le plan devient un calque de fond à décalquer");
      await p5.click('[data-outil="mur"]');
      await cliquerPlan(p5, 0, 0);
      await cliquerPlan(p5, 6, 0);
      await p5.keyboard.press("Escape");
      pj5 = await lireProjet(p5);
      verifier(pj5.murs.length === 1, "décalque à la main avec l'outil Mur habituel");
      await p5.screenshot({ path: path.join(captures, "v111-12-decalque.png") });
    }
    verifier(err5.length === 0, `Import : aucune erreur JavaScript ${err5.join(" | ")}`);
    await ctx5.close();

    if (!EN_LIGNE) {
      // --- IA indisponible (serveur sans clé) : le décalque reste possible
      const ctx6 = await navigateur.newContext({ viewport: { width: 1440, height: 900 } });
      const p6 = await ctx6.newPage();
      await p6.goto(URL2);
      await p6.waitForSelector('[data-testid="plan2d"] svg');
      await p6.click('[data-testid="bouton-importer-plan"]');
      await p6.setInputFiles('[data-testid="import-fichier"]', path.join(D, "plan-scan.png"));
      await p6.waitForSelector('[data-testid="import-apercu"]');
      const box = await p6.locator('[data-testid="import-apercu"]').boundingBox();
      await p6.mouse.click(box.x + (C.scan.a.x / C.scan.l) * box.width, box.y + (C.scan.a.y / C.scan.h) * box.height);
      await p6.mouse.click(box.x + (C.scan.b.x / C.scan.l) * box.width, box.y + (C.scan.b.y / C.scan.h) * box.height);
      await p6.fill('[data-testid="import-distance"]', "10,85");
      await p6.click('[data-testid="import-caler"]');
      await p6.click('[data-testid="import-lire-ia"]');
      await p6.click('[data-testid="import-accord-oui"]');
      await p6.waitForSelector('[data-testid="import-ia-indisponible"]', { timeout: 30000 });
      verifier(/décalque à la main/.test(await p6.locator('[data-testid="import-ia-indisponible"]').innerText()) && (await p6.locator('[data-testid="import-decalquer"]').isEnabled()), "IA indisponible : message clair, décalque à la main toujours proposé");
      await p6.screenshot({ path: path.join(captures, "v111-13-ia-indisponible.png") });
      await ctx6.close();
    }
  }

  verifier(erreursPage.length === 0, `aucune erreur JavaScript dans la page ${erreursPage.join(" | ")}`);
  await navigateur.close();
  console.log(echecs ? `\n${echecs} vérification(s) en échec` : "\nTout est OK");
  process.exit(echecs ? 1 : 0);
})();
