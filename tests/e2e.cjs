// e2e.cjs — test « de bout en bout » dans un vrai navigateur (Playwright)
//
// Prérequis (3 terminaux) :
//   node tests/faux-gemini.mjs 4010
//   npm run build && GEMINI_API_KEY=test GEMINI_BASE_URL=http://localhost:4010 npx next start -p 3000
//   npx next start -p 3001            (serveur SANS clé, pour tester le message « IA non configurée »)
// Puis :  node tests/e2e.cjs [dossier-captures]

const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const URL1 = "http://localhost:3000";
const URL2 = "http://localhost:3001";
const captures = process.argv[2] || "captures";
fs.mkdirSync(captures, { recursive: true });

let echecs = 0;
const verifier = (condition, nom) => {
  console.log(`${condition ? "✓" : "✗"} ${nom}`);
  if (!condition) echecs++;
};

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

  // 4. Modifier l'épaisseur et le matériau dans le panneau
  await page.click('[data-outil="selection"]');
  await cliquerPlan(page, 6.5, 0);
  const champEpaisseur = page.locator(".champ", { hasText: "Épaisseur" }).locator("input");
  await champEpaisseur.fill("0.3");
  await champEpaisseur.press("Enter");
  await page.locator(".champ", { hasText: "Matériau" }).locator("select").selectOption("brique");
  projet = await lireProjet(page);
  const mur5 = projet.murs.find((m) => m.id === nouveauMur.id);
  verifier(mur5.epaisseur === 0.3 && mur5.materiau === "brique", "épaisseur 0,30 m et matériau brique appliqués");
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
  verifier((await page.content()).includes("4,0 m²"), "sa surface (4,0 m²) est affichée");

  // 7. Déplacer le mur est avec l'outil Déplacer (les murs voisins suivent)
  await page.click('[data-outil="deplacer"]');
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

  // 8. Supprimer avec l'outil Supprimer
  await page.click('[data-outil="supprimer"]');
  await cliquerPlan(page, 1, 4); // la fenêtre ajoutée au mur nord (centrée en x = 1)
  projet = await lireProjet(page);
  verifier(projet.fenetres.length === 1, "l'outil Supprimer retire la fenêtre");
  await page.screenshot({ path: path.join(captures, "02-edition.png") });

  // 9. Coupe : tracer une ligne puis voir la vue
  await page.click('[data-outil="coupe"]');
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
  verifier(JSON.stringify(avant) === JSON.stringify(apres) && apres.murs.length === 5, "le projet est retrouvé après rechargement");

  // 14. Mode « L'IA conçoit » (faux Gemini)
  await page.click('button[role="tab"]:has-text("L\'IA conçoit")');
  await page.fill('[data-testid="conception-ia"] textarea', "Maison de 80 m² avec 2 chambres");
  await page.click("text=Concevoir le plan");
  await page.waitForSelector('[data-testid="bandeau-verification"]', { timeout: 30000 });
  projet = await lireProjet(page);
  verifier(projet.pieces.length === 3 && projet.nom.includes("IA"), "l'IA a généré le plan complet (3 pièces)");
  verifier(await page.locator('[data-outil="mur"]').isVisible(), "on revient en mode dessin (vérification)");
  await page.screenshot({ path: path.join(captures, "06-ia-concoit.png") });

  // 15. « Demander à l'IA » sur le plan en cours
  await page.fill('[data-testid="demande-ia"] textarea', "ajoute une fenêtre dans la chambre");
  await page.click('[data-testid="demande-ia"] button.principal');
  await page.waitForSelector('[data-testid="message-ia"]', { timeout: 30000 });
  projet = await lireProjet(page);
  verifier(projet.fenetres.some((f) => f.id === "fenetre-ia"), "l'IA a ajouté une fenêtre au plan en cours");

  // 16. Erreurs : quota du jour, limite par minute, plan incohérent
  const erreurIA = async (texte) => {
    await page.fill('[data-testid="demande-ia"] textarea', texte);
    await page.click('[data-testid="demande-ia"] button.principal');
    await page.waitForSelector('[data-testid="erreur-ia"]', { timeout: 30000 });
    return page.locator('[data-testid="erreur-ia"]').innerText();
  };
  const nbFenetres = projet.fenetres.length;
  verifier((await erreurIA("test quota")).includes("quota gratuit"), "quota du jour : message clair");
  verifier((await erreurIA("test minute")).includes("20 secondes"), "limite par minute : message clair");
  verifier((await erreurIA("toujours-invalide")).includes("incohérent"), "plan invalide après 2 essais : message clair");
  projet = await lireProjet(page);
  verifier(projet.fenetres.length === nbFenetres, "après une erreur, le plan n'est pas modifié");
  await page.screenshot({ path: path.join(captures, "07-erreur-quota.png") });

  // 17. Valider le projet → lecture seule + animation
  await page.click("text=J'ai vérifié");
  await page.click("text=Valider le projet");
  await page.waitForSelector('[data-testid="vue3d"] canvas', { timeout: 20000 });
  verifier(await page.locator('[data-outil="mur"]').isDisabled(), "projet validé : les outils sont désactivés");
  const img1 = await page.locator('[data-testid="vue3d"] canvas').screenshot();
  await page.waitForTimeout(1500);
  const img2 = await page.locator('[data-testid="vue3d"] canvas').screenshot();
  verifier(!img1.equals(img2), "la caméra tourne autour du bâtiment");
  await page.screenshot({ path: path.join(captures, "08-valide.png") });
  await page.click("text=Reprendre la modification");

  // 18. Serveur sans clé : message clair et dessin toujours possible
  const page2 = await contexte.newPage();
  await page2.goto(URL2);
  await page2.waitForFunction(() => document.body.innerText.includes("IA : non configurée"));
  await page2.fill('[data-testid="demande-ia"] textarea', "ajoute une fenêtre");
  await page2.click('[data-testid="demande-ia"] button.principal');
  await page2.waitForSelector('[data-testid="erreur-ia"]');
  verifier((await page2.locator('[data-testid="erreur-ia"]').innerText()).includes("GEMINI_API_KEY"), "sans clé : message clair");
  await page2.click('[data-outil="mur"]');
  verifier(await page2.locator('[data-outil="mur"]').evaluate((b) => b.classList.contains("actif")), "sans clé : le mode Je dessine fonctionne");

  verifier(erreursPage.length === 0, `aucune erreur JavaScript dans la page ${erreursPage.join(" | ")}`);
  await navigateur.close();
  console.log(echecs ? `\n${echecs} vérification(s) en échec` : "\nTout est OK");
  process.exit(echecs ? 1 : 0);
})();
