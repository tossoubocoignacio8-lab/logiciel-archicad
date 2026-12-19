/**
 * Tests de sécurité des routes serveur (audit du 19 décembre 2026) :
 * origine des requêtes, limite par minute et par adresse IP, taille des requêtes, en-têtes de sécurité.
 * Lancer : NODE_OPTIONS=--conditions=react-server npx tsx tests/securite.ts
 */
delete process.env.IA_TESTS;

let echecs = 0;
const ok = (condition: boolean, nom: string) => {
  console.log(`${condition ? "✓" : "✗"} ${nom}`);
  if (!condition) echecs++;
};

async function main() {
  const { reinitialiserSuivi } = await import("../lib/ia/suivi");
  const routeIA = await import("../app/api/ia/route");
  const routeDiscussion = await import("../app/api/discussion/route");
  const routeMeuble = await import("../app/api/meuble/route");
  const routeNotice = await import("../app/api/notice/route");
  const routeEtat = await import("../app/api/etat-ia/route");
  const { REGLAGES } = await import("../lib/ia/config");

  const HOTE = "logiciel-archicad.vercel.app";
  const req = (chemin: string, entetes: Record<string, string>, corps: unknown = { mode: "concevoir", demande: "x" }, ip = "203.0.113.7") =>
    new Request(`https://${HOTE}${chemin}`, {
      method: "POST",
      headers: { host: HOTE, "content-type": "application/json", "x-forwarded-for": ip, ...entetes },
      body: JSON.stringify(corps),
    });
  const memeSite = { "sec-fetch-site": "same-origin", origin: `https://${HOTE}` };

  console.log("— Origine des requêtes");
  reinitialiserSuivi();
  for (const [nom, route, chemin] of [
    ["/api/ia", routeIA, "/api/ia"],
    ["/api/discussion", routeDiscussion, "/api/discussion"],
    ["/api/meuble", routeMeuble, "/api/meuble"],
    ["/api/notice", routeNotice, "/api/notice"],
  ] as const) {
    const sans = await route.POST(req(chemin, {}));
    ok(sans.status === 403, `${nom} : requête sans origine (script) refusée (${sans.status})`);
    const autre = await route.POST(req(chemin, { "sec-fetch-site": "cross-site", origin: "https://site-pirate.example" }));
    ok(autre.status === 403, `${nom} : requête venant d'un autre site refusée (${autre.status})`);
    const vieux = await route.POST(req(chemin, { origin: "https://site-pirate.example" }));
    ok(vieux.status === 403, `${nom} : Origin d'un autre site (navigateur sans Sec-Fetch-Site) refusée (${vieux.status})`);
    const bon = await route.POST(req(chemin, memeSite, {}, `198.51.100.${chemin.length}`));
    ok(bon.status === 400, `${nom} : requête de la page Ossature acceptée puis validée (${bon.status} : corps invalide)`);
  }
  const ref = await routeIA.POST(req("/api/ia", { referer: `https://${HOTE}/` }, {}, "198.51.100.200"));
  ok(ref.status === 400, `Referer du même site accepté (${ref.status})`);
  const corpsErr = (await (await routeIA.POST(req("/api/ia", {}))).json()) as { erreur: string };
  ok(/Ossature/.test(corpsErr.erreur), `message en français : « ${corpsErr.erreur} »`);

  console.log("— Limite par minute et par adresse IP");
  reinitialiserSuivi();
  const statuts: number[] = [];
  for (let i = 0; i < REGLAGES.limiteParMinute + 3; i++) statuts.push((await routeIA.POST(req("/api/ia", memeSite, {}, "192.0.2.50"))).status);
  ok(statuts.slice(0, REGLAGES.limiteParMinute).every((s) => s === 400), `${REGLAGES.limiteParMinute} premières requêtes de la minute traitées`);
  ok(statuts.slice(REGLAGES.limiteParMinute).every((s) => s === 429), `au-delà : 429 (${statuts.slice(REGLAGES.limiteParMinute).join(", ")})`);
  const r429 = await routeDiscussion.POST(req("/api/discussion", memeSite, {}, "192.0.2.50"));
  const j429 = (await r429.json()) as { erreur: string };
  ok(r429.status === 429 && !!r429.headers.get("retry-after") && /Je dessine/.test(j429.erreur), `limite commune aux routes IA, avec Retry-After et message clair (« ${j429.erreur} »)`);
  const autreIP = await routeIA.POST(req("/api/ia", memeSite, {}, "192.0.2.51"));
  ok(autreIP.status === 400, "une autre adresse IP n'est pas bloquée");

  console.log("— Taille et validation des entrées");
  reinitialiserSuivi();
  const gros = await routeIA.POST(req("/api/ia", { ...memeSite, "content-length": String(10 * 1024 * 1024) }, {}, "192.0.2.60"));
  ok(gros.status === 413, `requête de 10 Mo refusée (${gros.status})`);
  const illisible = await routeIA.POST(new Request(`https://${HOTE}/api/ia`, { method: "POST", headers: { host: HOTE, ...memeSite }, body: "{pas du json" }));
  ok(illisible.status === 400, "JSON illisible : 400");
  const longue = await routeIA.POST(req("/api/ia", memeSite, { mode: "concevoir", demande: "a".repeat(2001) }, "192.0.2.61"));
  ok(longue.status === 400, "demande de plus de 2000 caractères : 400");
  const modeFaux = await routeIA.POST(req("/api/ia", memeSite, { mode: "detruire", demande: "maison" }, "192.0.2.62"));
  const msgFaux = ((await modeFaux.json()) as { erreur: string }).erreur;
  ok(modeFaux.status === 400 && /invalide/i.test(msgFaux) && !/Invalid|expected/.test(msgFaux), `mode inconnu : 400, message en français (« ${msgFaux} »)`);

  console.log("— Essais des fournisseurs (/api/etat-ia?essai=…)");
  reinitialiserSuivi();
  const get = (q: string, entetes: Record<string, string>) => routeEtat.GET(new Request(`https://${HOTE}/api/etat-ia${q}`, { headers: { host: HOTE, "x-forwarded-for": "192.0.2.70", ...entetes } }));
  ok((await get("?essai=inconnu", {})).status === 403, "essai lancé par un script sans origine : refusé");
  ok((await get("?catalogues=1", { "sec-fetch-site": "cross-site" })).status === 403, "catalogues demandés par un autre site : refusés");
  ok((await get("?essai=inconnu", { "sec-fetch-site": "same-origin" })).status === 400, "bouton « Tester » de la page : accepté");
  ok((await get("?essai=inconnu", { "sec-fetch-site": "none" })).status === 400, "adresse tapée dans le navigateur (diagnostic) : acceptée");
  ok((await get("", {})).status === 200, "état simple (sans appel aux IA) : toujours public");

  console.log("— En-têtes de sécurité");
  const config = (await import("../next.config")).default;
  const regles = (await config.headers?.()) ?? [];
  const entetes = Object.fromEntries(regles.flatMap((r) => r.headers.map((h) => [h.key.toLowerCase(), h.value])));
  ok(regles.some((r) => r.source === "/:chemin*"), "en-têtes appliqués à toutes les adresses");
  ok(entetes["x-content-type-options"] === "nosniff", "X-Content-Type-Options: nosniff");
  ok(entetes["x-frame-options"] === "DENY" && /frame-ancestors 'none'/.test(entetes["content-security-policy"] ?? ""), "affichage dans le cadre d'un autre site interdit");
  ok(!!entetes["referrer-policy"] && !!entetes["permissions-policy"], "Referrer-Policy et Permissions-Policy");
  ok(config.poweredByHeader === false, "en-tête X-Powered-By retiré");

  console.log(echecs ? `\n${echecs} test(s) en échec` : "\nTous les tests de sécurité passent");
  process.exit(echecs ? 1 : 0);
}
main();
