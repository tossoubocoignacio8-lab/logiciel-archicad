/**
 * Tests de non-régression de l'audit du 19 décembre 2026 (bugs trouvés en ligne, avec les vraies IA).
 * Les programmes ci-dessous reprennent ceux que les IA ont réellement renvoyés.
 * Lancer : NODE_OPTIONS=--conditions=react-server npx tsx tests/audit.ts
 */
let echecs = 0;
const ok = (condition: boolean, nom: string) => {
  console.log(`${condition ? "✓" : "✗"} ${nom}`);
  if (!condition) echecs++;
};

async function main() {
  const { validerProgramme } = await import("../lib/ia/moteur");
  const { genererPlan } = await import("../lib/generateur/generer");
  const { chambresDemandees } = await import("../lib/generateur/programme");
  const piece = (s: string) => {
    const [t, c] = s.split(" ");
    const [type, niv] = t.split("@");
    return { type, surface: Number(c), ...(niv !== undefined ? { niveau: Number(niv) } : {}) };
  };
  const reponseIA = (pieces: string[], extra: Record<string, unknown> = {}) => JSON.stringify({ nom: "Maison", message: "Programme.", pieces: pieces.map(piece), ...extra });
  const nbChambres = (p: { pieces: { type: string }[] }) => p.pieces.filter((x) => x.type === "chambre").length;

  console.log("— Nombre de chambres écrit dans la demande");
  ok(chambresDemandees("T3 de 70 m²") === 2 && chambresDemandees("F4 avec garage") === 3 && chambresDemandees("maison de 4 chambres") === 4 && chambresDemandees("studio de 30 m²") === 0 && chambresDemandees("maison R+1 de 120 m²") === null, "T3 → 2, F4 → 3, « 4 chambres » → 4, studio → 0, rien → laissé à l'IA");
  // Groq Qwen a répondu 3 chambres pour « T3 de 70 m² » : 81 m² obtenus (+15,7 %), hors tolérance
  const t3 = validerProgramme(reponseIA(["sejour 28", "cuisine 10", "chambre 12", "chambre 10", "chambre 10", "salle-eau 5", "wc 1.5", "entree 4"], { surfaceHabitable: 70 }), "T3 de 70 m²");
  ok(nbChambres(t3.programme) === 2 && /2 chambres comme demandé \(l'IA en proposait 3\)/.test(t3.message), `T3 : 3 chambres de l'IA ramenées à 2 (« ${t3.message.slice(-60)} »)`);
  for (let v = 0; v < 3; v++) {
    const r = genererPlan(t3.programme, v);
    const c = r.rapport.surfaces?.cible;
    ok(!!c?.dansTolerance && r.rapport.nbErreurs === 0, `T3 de 70 m², variante ${v + 1} : ${r.rapport.surfaces?.habitable} m² (${c?.ecart} %), 0 erreur`);
  }
  const quatre = validerProgramme(reponseIA(["sejour 30", "cuisine 10", "chambre 12", "chambre 11", "chambre 11", "salle-eau 5", "wc 1.5"]), "maison de plain-pied de 4 chambres");
  ok(nbChambres(quatre.programme) === 4, "« 4 chambres » : une chambre ajoutée quand l'IA n'en propose que 3");
  const sans = validerProgramme(reponseIA(["sejour 30", "cuisine 10", "chambre 12", "chambre 11", "chambre 11", "salle-eau 5"]), "maison familiale avec jardin");
  ok(nbChambres(sans.programme) === 3, "sans nombre de chambres dans la demande : le choix de l'IA est gardé");

  console.log("— Surface : seulement celle que l'utilisateur a écrite");
  // Gemini Flash-Lite a ajouté « surfaceHabitable: 130 » à une demande sans surface : rapport « 130 m² demandés, +16,5 % »
  const r14 = validerProgramme(
    reponseIA(["sejour-cuisine@0 40", "cellier@0 5", "entree@0 5", "wc@0 2", "chambre@0 12", "salle-eau@0 5", "chambre@1 14", "chambre@1 12", "chambre@1 12", "salle-eau@1 6"], { niveaux: 1, surfaceHabitable: 130, balcons: 0, toiture: { type: "terrasse", accessible: true } }),
    "maison R+1 de 4 chambres avec balcon et toiture-terrasse accessible",
  );
  ok(!r14.programme.cible, "surface estimée par l'IA : ce n'est pas une « surface demandée » (pas de cible)");
  const plan14 = genererPlan(r14.programme, 0);
  ok(!plan14.rapport.surfaces?.cible && !plan14.rapport.problemes.some((p) => /demandés/.test(p.message)), "le rapport n'annonce pas de surface demandée");
  ok(r14.programme.balcons >= 1 && plan14.projet.dalles.some((d) => d.usage === "balcon"), "« avec balcon » : balcon posé même si l'IA répond « balcons: 0 »");
  ok(!plan14.avertissements.some((a) => /surface demandée/.test(a)), "pièce polyvalente sans cible : le message ne parle plus de « surface demandée »");
  const r120 = validerProgramme(reponseIA(["sejour-cuisine@0 42", "chambre@1 14", "chambre@1 12", "salle-eau@1 6"], { niveaux: 1, surfaceHabitable: 150 }), "maison R+1 de 120 m²");
  ok(r120.programme.cible?.valeur === 120 && !r120.programme.cible.parNiveau, "surface écrite (120 m²) : elle prime sur celle de l'IA (150)");

  console.log("— Forme et terrain écrits dans la demande");
  const rL = validerProgramme(reponseIA(["sejour@0 26", "cuisine@0 10", "wc@0 1.5", "chambre@1 12", "salle-eau@1 5", "chambre@2 12", "salle-eau@2 5"], { niveaux: 2, forme: "rectangle" }), "maison R+2 en L avec toiture 4 versants en tôle");
  ok(rL.programme.forme === "L", "« en L » : forme en L même si l'IA répond « rectangle »");
  const rP = validerProgramme(reponseIA(["sejour 28", "cuisine 10", "chambre 12", "salle-eau 6"], { penteTerrain: 0 }), "maison sur terrain en pente de 8 %");
  ok(rP.programme.penteTerrain === 8, "« pente de 8 % » : pente gardée même si l'IA répond 0");

  console.log("— Dossier : même surface habitable que le rapport de conception");
  {
    // en ligne : rapport 151,5 m² mais tableau des surfaces du dossier 175,25 m² (édicule compté, escaliers non déduits)
    const { preparer } = await import("../lib/dossier/index");
    const { bilanSurfaces } = await import("../lib/surfaces");
    const r4 = genererPlan(r14.programme, 0);
    const shRapport = bilanSurfaces(r4.projet).habitable;
    const m = preparer(r4.projet).metre;
    const terrasse = r4.projet.niveaux.find((n) => n.type === "terrasse");
    ok(!!terrasse && Math.abs(m.surfaces.sh - shRapport) <= 0.2, `R+1 4 chambres + toiture-terrasse : dossier ${m.surfaces.sh} m² = rapport ${shRapport} m²`);
    ok(m.surfaces.parNiveau.find((n) => n.niveau === terrasse?.nom)?.sh === 0, "niveau toiture-terrasse (édicule) : 0 m² habitable dans le dossier");
  }

  console.log("— Contraste des couleurs par défaut (avant tout thème)");
  {
    // Lighthouse en ligne : « Sauvegardé » en vert #1f8a4c sur blanc = 4,37:1 (< 4,5 exigé)
    const fs = await import("node:fs");
    const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
    const racine = css.slice(css.indexOf(":root"), css.indexOf("}", css.indexOf(":root")));
    const v = (nom: string) => new RegExp(`--${nom}:\\s*(#[0-9a-f]{6})`, "i").exec(racine)?.[1] ?? "#000000";
    const lum = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    for (const t of ["texte", "texte-doux", "accent-texte", "danger", "succes", "accent2-texte"]) ok(ratio(v(t), v("panneau")) >= 4.5, `--${t} ${v(t)} sur --panneau ${v("panneau")} : ${ratio(v(t), v("panneau")).toFixed(2)}:1`);
  }

  console.log("— Poids du démarrage : une seule langue de validation");
  {
    // z.locales.fr() importait les ~50 langues de Zod dans le navigateur (+38 ko compressés mesurés en ligne)
    const fs = await import("node:fs");
    const src = fs.readFileSync(new URL("../lib/modele/schema.ts", import.meta.url), "utf8");
    const { z } = await import("zod");
    ok(!/z\.locales/.test(src) && /zod\/v4\/locales\/fr/.test(src), "schema.ts importe seulement la langue française de Zod");
    const r = z.object({ a: z.string() }).safeParse({ a: 3 });
    ok(!r.success && /attendu/.test(r.error.issues[0].message), `messages de validation en français (« ${r.success ? "" : r.error.issues[0].message} »)`);
  }

  console.log("— Import d'un modèle 3D corrompu");
  {
    const { analyserModele } = await import("../lib/catalogue/modeles3d");
    const octets = (t: string) => new TextEncoder().encode(t).buffer as ArrayBuffer;
    let refus = "";
    try {
      const r = await analyserModele("piege.obj", octets("v 1e400 NaN abc\nv 0 0 0\nv 1 1 1\nf 1 2 3\n<script>window.x=1</script>\n"));
      refus = `accepté : ${r.taille.join(" × ")}`;
    } catch (e) {
      refus = e instanceof Error ? e.message : String(e);
    }
    ok(/coordonnées 3D valides/.test(refus), `OBJ aux coordonnées infinies : refusé (« ${refus} »)`);
    const bon = await analyserModele("cube.obj", octets("v 0 0 0\nv 60 0 0\nv 60 60 0\nv 0 60 60\nf 1 2 3\nf 1 3 4\n"));
    ok(bon.taille.every((v) => v > 0 && Number.isFinite(v)), `OBJ valide toujours accepté (${bon.taille.join(" × ")})`);
  }

  console.log(echecs ? `\n${echecs} test(s) en échec` : "\nTous les tests de l'audit passent");
  process.exit(echecs ? 1 : 0);
}
main();
