// relais.ts — tests du relais entre IA gratuites, avec de faux fournisseurs (tests/faux-ia.mjs)
// Lancement : npm run test:relais   (démarre lui-même le faux serveur)

import { spawn } from "node:child_process";
import type { Projet } from "../lib/modele/schema";

const PORT = 4020;
const base = `http://localhost:${PORT}`;
// Clés factices et adresses des faux fournisseurs (AVANT de charger le relais)
for (const f of ["ZAI", "NVIDIA", "GROQ", "OPENROUTER"]) {
  process.env[`${f}_API_KEY`] = "test";
  process.env[`${f}_BASE_URL`] = `${base}/${f.toLowerCase()}`;
}
delete process.env.GEMINI_API_KEY; // Gemini absent : il doit être ignoré sans erreur
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.KV_REST_API_URL;
process.env.IA_DELAI_FOURNISSEUR_MS = "1500"; // délai global réduit pour les tests (« bavard » finit en 3 s)
process.env.IA_PREMIER_MORCEAU_MS = "1000"; // « lent » = premier morceau après 3 s : abandon à 1 s

let echecs = 0;
const ok = (condition: boolean, nom: string) => {
  console.log(`${condition ? "✓" : "✗"} ${nom}`);
  if (!condition) echecs++;
};
const regler = (r: Record<string, string>) => fetch(`${base}/reglage`, { method: "POST", body: JSON.stringify(r) });
type Appel = { fournisseur: string; modele: string; reflexionDesactivee?: boolean; json?: boolean; stream?: boolean };
const journal = async () => (await (await fetch(`${base}/journal`)).json()) as { journal: Appel[]; maxSimultanesZai: number };
const viderJournal = () => fetch(`${base}/journal`, { method: "DELETE" });
const TOUS_OK = { zai: "ok", nvidia: "ok", groq: "ok", openrouter: "ok" };

async function main() {
  const serveur = spawn(process.execPath, ["tests/faux-ia.mjs", String(PORT)], { stdio: "ignore" });
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(`${base}/journal`);
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const { appelerAvecRelais, lireJSON } = await import("../lib/ia/relais");
  const { reinitialiserSuivi, rapportEtat, prochainRenouvellement } = await import("../lib/ia/suivi");
  const { FOURNISSEURS, ROUTES } = await import("../lib/ia/config");
  // Ordre FIXE pour ces tests (l'ordre réel de lib/ia/config.ts change selon les essais en ligne) :
  // on vérifie le mécanisme du relais, pas le classement des fournisseurs.
  Object.assign(ROUTES, {
    conception: ["nvidia-nemotron", "groq-gpt-oss", "groq-qwen", "openrouter-free", "nvidia-qwen"],
    retouche: ["zai-glm-flash", "groq-qwen", "openrouter-free", "nvidia-nemotron", "nvidia-qwen"],
    discussion: ["zai-glm-flash", "groq-qwen", "openrouter-free", "nvidia-nemotron", "nvidia-qwen"],
    meuble: ["zai-glm-flash", "groq-qwen", "openrouter-free", "nvidia-qwen", "nvidia-nemotron"],
  });
  const { genererProjet } = await import("../lib/ia/moteur");
  const { demanderGenieCivil } = await import("../lib/ia/genie-civil");
  const { projetExemple } = await import("../lib/modele/operations");
  const { ErreurIA } = await import("../lib/ia/erreurs");
  const valider = (t: string) => lireJSON(t);
  const conception = (message = `essai ${Math.random()}`) => appelerAvecRelais("conception", "Renvoie un PROGRAMME.", message, { valider, cache: false });

  try {
    console.log("— Relais : ordre et repli");
    await regler(TOUS_OK);
    reinitialiserSuivi();
    let r = await conception();
    ok(r.ia.fournisseur === "NVIDIA" && r.ia.modele.includes("Nemotron"), `conception : 1er choix NVIDIA Nemotron (${r.ia.fournisseur} ${r.ia.id})`);

    await regler({ ...TOUS_OK, nvidia: "epuise" });
    reinitialiserSuivi();
    r = await conception();
    ok(r.ia.fournisseur === "Groq", `NVIDIA épuisé (quota du jour) → Groq répond (${r.ia.modele})`);
    const etat = await rapportEtat();
    const nv = etat.fournisseurs.find((f) => f.id === "nvidia")!.modeles[0];
    ok(nv.exclusJusqua === prochainRenouvellement(FOURNISSEURS.find((f) => f.id === "nvidia")!), "NVIDIA marqué épuisé jusqu'au renouvellement de son quota");
    await viderJournal();
    r = await conception();
    ok(!(await journal()).journal.some((x) => x.fournisseur === "nvidia"), "fournisseur épuisé : plus appelé ensuite");

    await regler({ ...TOUS_OK, nvidia: "panne", groq: "lent" });
    reinitialiserSuivi();
    let t0 = Date.now();
    r = await conception();
    const duree = (Date.now() - t0) / 1000;
    ok(r.ia.fournisseur === "OpenRouter", `NVIDIA en panne (503) + Groq lent → OpenRouter (${duree.toFixed(1)} s)`);
    ok(duree < 4, `streaming : Groq abandonné dès qu'aucun morceau n'arrive en 1 s, sans attendre ses 3 s (${duree.toFixed(1)} s pour 2 modèles Groq)`);
    ok(r.appels === 4, `nombre d'appels à l'IA compté (${r.appels} : 1 NVIDIA, 2 Groq, 1 OpenRouter)`);
    // (Groq atteint vite sa limite de tokens par minute dans ce test : on regarde NVIDIA, en panne)
    const exclusGroq = async () => (await rapportEtat()).fournisseurs.find((f) => f.id === "nvidia")!.modeles.filter((m) => m.exclusJusqua && m.exclusJusqua > Date.now());
    ok((await exclusGroq()).length === 0, "1 seul échec passager (lent, panne) : pas encore mis de côté");
    r = await conception();
    const ex = await exclusGroq();
    ok(ex.length === 1 && ex.every((m) => m.exclusJusqua! - Date.now() <= 10 * 60_000 + 1000), "2 échecs d'affilée : mis de côté 10 minutes");
    await viderJournal();
    r = await conception();
    ok(!(await journal()).journal.some((x) => x.fournisseur === "nvidia" && /nemotron/.test(x.modele)), "modèle mis de côté : plus appelé ensuite");

    await regler({ ...TOUS_OK, nvidia: "bavard" });
    reinitialiserSuivi();
    t0 = Date.now();
    r = await conception();
    ok(r.ia.fournisseur === "Groq" && Date.now() - t0 < 4500, `réponse commencée mais trop longue (délai global) → suivant (${((Date.now() - t0) / 1000).toFixed(1)} s)`);

    await regler({ ...TOUS_OK, nvidia: "panne" });
    reinitialiserSuivi();
    await conception();
    await regler(TOUS_OK);
    await conception();
    await regler({ ...TOUS_OK, nvidia: "panne" });
    await conception();
    ok(!(await rapportEtat()).fournisseurs.find((f) => f.id === "nvidia")!.modeles[0].exclusJusqua, "échec, succès, échec : le compteur repart à zéro après une réponse correcte");

    console.log("— Z.ai : réflexion désactivée, streaming");
    await regler({ ...TOUS_OK, zai: "reflexion" });
    reinitialiserSuivi();
    await viderJournal();
    t0 = Date.now();
    let d = await appelerAvecRelais("discussion", "Consigne", `QUESTION DE L'UTILISATEUR ${Math.random()}`, { valider, cache: false });
    let jz = (await journal()).journal.filter((x) => x.fournisseur === "zai");
    ok(d.ia.fournisseur === "Z.ai" && jz[0]?.reflexionDesactivee === true && jz[0]?.stream === true, `Z.ai reçoit thinking: disabled et stream: true, répond sans réfléchir (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    await regler({ ...TOUS_OK, zai: "refuse-json" });
    await viderJournal();
    d = await appelerAvecRelais("discussion", "Consigne", `QUESTION DE L'UTILISATEUR ${Math.random()}`, { valider, cache: false });
    jz = (await journal()).journal.filter((x) => x.fournisseur === "zai");
    ok(d.ia.fournisseur === "Z.ai" && jz.length === 2 && jz[0].json && !jz[1].json && jz[1].reflexionDesactivee === true, "mode JSON refusé (400) : nouvel essai sans mode JSON, réflexion toujours désactivée");

    await regler({ ...TOUS_OK, nvidia: "invalide" });
    reinitialiserSuivi();
    r = await conception();
    ok(r.ia.fournisseur !== "NVIDIA", `JSON invalide chez NVIDIA → modèle suivant (${r.ia.fournisseur} ${r.ia.modele})`);

    await regler({ ...TOUS_OK, nvidia: "introuvable" });
    reinitialiserSuivi();
    r = await conception();
    ok(r.ia.fournisseur === "NVIDIA" && !r.ia.id.includes("nemotron-3-ultra"), `identifiant de modèle introuvable → identifiant suivant (${r.ia.id})`);

    await regler({ ...TOUS_OK, nvidia: "credit", groq: "minute" });
    reinitialiserSuivi();
    r = await conception();
    ok(r.ia.fournisseur === "OpenRouter", "402 (crédit) et 429 (minute) → fournisseur suivant");

    console.log("— Tout épuisé");
    await regler({ zai: "epuise", nvidia: "epuise", groq: "epuise", openrouter: "epuise" });
    reinitialiserSuivi();
    try {
      await conception();
      ok(false, "tout épuisé : une erreur est attendue");
    } catch (e) {
      ok(e instanceof ErreurIA && e.code === "tous_epuises" && !!e.retourVers && new Date(e.retourVers).getTime() > Date.now(), `tout épuisé : erreur « tous_epuises » avec heure de retour (${e instanceof ErreurIA ? e.retourVers : e})`);
    }
    const sansIA = await genererProjet({ mode: "concevoir", demande: "maison de 3 chambres de 100 m² meublée" });
    ok(sansIA.ia === null && sansIA.verification!.rapport.nbErreurs === 0 && sansIA.projet.pieces.length >= 6 && /sans IA/.test(sansIA.message), `tout épuisé : « L'IA conçoit » dessine quand même, sans IA (${sansIA.projet.pieces.length} pièces, 0 erreur)`);

    console.log("— Z.ai : une requête à la fois");
    await regler(TOUS_OK);
    reinitialiserSuivi();
    await viderJournal();
    const projet = projetExemple();
    const rep = await Promise.all([1, 2, 3].map((i) => demanderGenieCivil(`Question ${i} sur les fondations ?`, projet, [])));
    const j = await journal();
    ok(rep.every((x) => x.ia?.fournisseur === "Z.ai"), "génie civil : Z.ai répond aux 3 questions");
    ok(j.maxSimultanesZai === 1, `file d'attente Z.ai respectée (au plus ${j.maxSimultanesZai} requête à la fois)`);

    console.log("— Retouche : l'IA ne renvoie que les changements");
    {
      const { appliquerChangements } = await import("../lib/ia/moteur");
      const { verifierProjet } = await import("../lib/modele/schema");
      const base = projetExemple();
      const mur = base.murs[0];
      const piece = base.pieces[0];
      const fen = base.fenetres[0];
      const brut = {
        message: "Fenêtre ajoutée.",
        changements: {
          ajouter: { fenetres: [{ id: "fenetre-neuve", murId: mur.id, position: 0.8, largeur: 0.6, hauteur: 0.6, allege: 1.5 }] },
          modifier: { pieces: [{ id: piece.id, nom: "Salon" }] },
          supprimer: fen ? [fen.id] : [],
        },
      };
      const res = appliquerChangements(brut, base) as { message: string; projet: Projet };
      const v = verifierProjet(res.projet);
      ok(
        v.ok && res.projet.fenetres.some((f) => f.id === "fenetre-neuve") && res.projet.pieces.find((x) => x.id === piece.id)?.nom === "Salon" && (!fen || !res.projet.fenetres.some((f) => f.id === fen.id)) && res.projet.murs.length === base.murs.length && base.pieces[0].nom === piece.nom,
        "changements appliqués au projet complet (ajouter, modifier, supprimer), original intact",
      );
      const complet = appliquerChangements({ message: "ok", projet: { ...base, nom: "Autre" } }, base) as { projet: Projet };
      ok(complet.projet.nom === "Autre", "ancien format (projet complet) toujours accepté");
    }

    console.log("— Cache et limite par utilisateur");
    reinitialiserSuivi();
    await viderJournal();
    const a = await appelerAvecRelais("discussion", "Consigne", "même question", { valider });
    const b = await appelerAvecRelais("discussion", "Consigne", "même question", { valider });
    ok(!a.depuisCache && b.depuisCache && (await journal()).journal.length === 1, "demande identique : servie par le cache, sans nouvel appel");
    let refus = 0;
    for (let i = 0; i < 32; i++) {
      try {
        await appelerAvecRelais("meuble", "Consigne", `meuble ${i}`, { valider, utilisateur: "1.2.3.4" });
      } catch (e) {
        if (e instanceof ErreurIA && e.code === "limite_utilisateur") refus++;
      }
    }
    ok(refus === 2, `limite douce : 30 meubles par jour et par utilisateur (${refus} refus sur 32)`);

    console.log("— Conception complète (programme → générateur)");
    await regler({ ...TOUS_OK, nvidia: "epuise" });
    reinitialiserSuivi();
    const c = await genererProjet({ mode: "concevoir", demande: "T3 de 70 m² meublé" });
    ok(c.ia?.fournisseur === "Groq" && c.verification!.rapport.nbErreurs === 0 && c.programme!.pieces.length === 6 && c.nbVariantes === 3, `programme de l'IA → plan dessiné en code, 0 erreur (${c.ia?.fournisseur}, ${c.projet.murs.length} murs, ${c.projet.mobilier.length} meubles)`);

    console.log("— Épuisement de chaque fournisseur, pour chaque tâche (audit)");
    {
      const NOMS: Record<string, string> = { zai: "Z.ai", nvidia: "NVIDIA", groq: "Groq", openrouter: "OpenRouter" };
      for (const tache of ["conception", "retouche", "discussion"] as const) {
        for (const four of ["zai", "nvidia", "groq", "openrouter"]) {
          await regler({ ...TOUS_OK, [four]: "epuise" });
          reinitialiserSuivi();
          // tous les autres fournisseurs épuisés aussi, sauf le dernier de la liste : le relais doit aller jusqu'au bout
          const rep = await appelerAvecRelais(tache, "Renvoie un PROGRAMME.", `essai ${four} ${Math.random()}`, { valider, cache: false });
          const premier = ROUTES[tache].map((c) => c.split("-")[0]).find((x) => x !== four);
          ok(rep.ia.fournisseur !== NOMS[four] && rep.ia.fournisseur === NOMS[premier!], `${tache} : ${NOMS[four]} épuisé → ${rep.ia.fournisseur} prend le relais`);
        }
        // tous épuisés sauf le dernier
        const tous = Object.fromEntries(Object.keys(NOMS).map((k) => [k, "epuise"]));
        const dernier = ROUTES[tache].map((c) => c.split("-")[0]).pop()!;
        await regler({ ...tous, [dernier]: "ok" });
        reinitialiserSuivi();
        const rep = await appelerAvecRelais(tache, "Renvoie un PROGRAMME.", `essai tous ${Math.random()}`, { valider, cache: false });
        ok(rep.ia.fournisseur === NOMS[dernier], `${tache} : tous épuisés sauf ${NOMS[dernier]} (dernier de la liste) → ${rep.ia.fournisseur} répond`);
      }
    }

    console.log("— NVIDIA : identifiant « dégradé » (audit)");
    await regler({ ...TOUS_OK, nvidia: "degrade" });
    reinitialiserSuivi();
    r = await conception();
    ok(r.ia.fournisseur === "NVIDIA" && /lightning/.test(r.ia.id), `Nemotron Ultra « DEGRADED » chez NVIDIA → identifiant de secours Nemotron Lightning (${r.ia.fournisseur} ${r.ia.id})`);

    console.log("— Budget du jour, Z.ai une fois par heure, journal, quota Gemini");
    {
      const { stockage } = await import("../lib/ia/stockage");
      const { jourDe, lireJournal, capaciteRestante, etatsModeles } = await import("../lib/ia/suivi");
      const { MODELES } = await import("../lib/ia/config");
      const { erreurHTTP } = await import("../lib/ia/clients");
      const groq = FOURNISSEURS.find((f) => f.id === "groq")!;
      const gonfler = (cle: string, n: number) => stockage().incrby(`oss:j:${jourDe(groq)}:${cle}:req`, n, 3600);
      // Groq Qwen à 85 % de ses requêtes du jour : passé en fin de liste pour la discussion
      await regler({ ...TOUS_OK, zai: "panne" });
      reinitialiserSuivi();
      await gonfler("groq-qwen", 850);
      let d = await appelerAvecRelais("discussion", "Consigne", `QUESTION ${Math.random()}`, { valider, cache: false });
      ok(d.ia.fournisseur === "OpenRouter" && d.essais.some((x) => /85 % du quota du jour/.test(x)), `discussion : Groq Qwen à 85 % de son quota → fin de liste, OpenRouter répond (${d.ia.fournisseur})`);
      // à 50 % : ordre normal
      reinitialiserSuivi();
      await gonfler("groq-qwen", 500);
      d = await appelerAvecRelais("discussion", "Consigne", `QUESTION ${Math.random()}`, { valider, cache: false });
      ok(d.ia.fournisseur === "Groq", `discussion : Groq Qwen à 50 % → reste à sa place (${d.ia.fournisseur})`);
      // conception : l'ordre ne change pas même au-delà de 80 %
      await regler({ ...TOUS_OK, nvidia: "panne" });
      reinitialiserSuivi();
      await gonfler("groq-gpt-oss", 900);
      const c = await conception();
      ok(c.ia.fournisseur === "Groq" && /gpt-oss/i.test(c.ia.id), `conception : Groq gpt-oss garde sa place malgré 90 % du quota (${c.ia.id})`);

      // Z.ai : mis de côté une heure dès le premier échec
      await regler({ ...TOUS_OK, zai: "panne" });
      reinitialiserSuivi();
      await viderJournal();
      await appelerAvecRelais("discussion", "Consigne", `QUESTION ${Math.random()}`, { valider, cache: false });
      const zai = (await rapportEtat()).fournisseurs.find((f) => f.id === "zai")!.modeles[0];
      ok(!!zai.exclusJusqua && zai.exclusJusqua - Date.now() > 55 * 60_000 && zai.exclusJusqua - Date.now() <= 60 * 60_000 + 1000, "Z.ai saturé : laissé de côté une heure dès le 1er échec");
      await appelerAvecRelais("discussion", "Consigne", `QUESTION ${Math.random()}`, { valider, cache: false });
      ok((await journal()).journal.filter((x) => x.fournisseur === "zai").length === 1, "Z.ai : pas de nouvel essai pendant l'heure");

      // journal quotidien
      await regler(TOUS_OK);
      reinitialiserSuivi();
      await appelerAvecRelais("discussion", "Consigne", `Q ${Math.random()}`, { valider, cache: false });
      await appelerAvecRelais("discussion", "Consigne", `Q ${Math.random()}`, { valider, cache: false });
      await conception();
      await appelerAvecRelais("discussion", "Consigne", "même", { valider });
      await appelerAvecRelais("discussion", "Consigne", "même", { valider });
      const jr = await lireJournal();
      ok(jr.length === 30 && jr[0].parFournisseur.zai?.discussion === 3 && jr[0].parFournisseur.nvidia?.conception === 1 && jr[0].parFournisseur.cache?.discussion === 1 && jr[0].total === 4, `journal du jour : ${JSON.stringify(jr[0].parFournisseur)}`);
      const r = await rapportEtat();
      ok(Array.isArray(r.journal) && r.capacite.conception.estime > 0 && r.capacite.discussion.estime > 0, `capacité restante : ≈ ${r.capacite.conception.estime} conceptions, ${r.capacite.discussion.estime} messages`);

      // capacité : le quota déjà consommé est retiré
      const route = ["groq-qwen"];
      const avant = capaciteRestante("discussion", await etatsModeles(MODELES.filter((m) => route.includes(m.cle))), route).estime;
      await stockage().incrby(`oss:j:${jourDe(groq)}:groq-qwen:tok`, 25_000, 3600); // 25 000 tokens = 10 messages de 2 500
      const apres = capaciteRestante("discussion", await etatsModeles(MODELES.filter((m) => route.includes(m.cle))), route).estime;
      ok(avant - apres === 10, `capacité : 25 000 tokens consommés → ${avant} puis ${apres} messages possibles chez Groq Qwen`);

      // Gemini : quota réel lu dans la réponse 429
      const gemini = FOURNISSEURS.find((f) => f.id === "gemini")!;
      const corps = JSON.stringify({ error: { code: 429, message: "You exceeded your current quota", details: [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaMetric: "generativelanguage.googleapis.com/generate_content_free_tier_requests", quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier", quotaDimensions: { model: "gemini-2.5-flash-lite" }, quotaValue: "1000" }] }] } });
      const eg = erreurHTTP(gemini, "gemini-2.5-flash-lite", 429, corps);
      ok(eg.quotaAnnonce?.parJour === true && eg.quotaAnnonce.valeur === 1000, `Gemini 429 : quota du jour réel relevé (${JSON.stringify(eg.quotaAnnonce)})`);
    }

    console.log("— Santé des IA : un fournisseur en panne ou trop lent ne fait plus attendre personne");
    {
      const S = await import("../lib/ia/sante");
      const { modele: modeleDe } = await import("../lib/ia/config");
      const routesAvant = { ...ROUTES };
      Object.assign(ROUTES, { conception: ["groq-gpt-oss", "openrouter-free"] });
      const groq = modeleDe("groq-gpt-oss")!;
      const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const appelsA = async (f: string) => (await journal()).journal.filter((x) => x.fournisseur === f);

      // référence : OpenRouter seul
      await regler(TOUS_OK);
      reinitialiserSuivi();
      Object.assign(ROUTES, { conception: ["openrouter-free"] });
      let t = Date.now();
      await conception();
      const reference = Date.now() - t;
      Object.assign(ROUTES, { conception: ["groq-gpt-oss", "openrouter-free"] });

      // 1re requête : Groq ne répond pas (aucun morceau en 1 s ici, 8 s en vrai) → OpenRouter, et Groq est marqué « trop lent »
      await regler({ ...TOUS_OK, groq: "lent" });
      reinitialiserSuivi();
      t = Date.now();
      let r = await conception();
      const premiere = Date.now() - t;
      let sg = (await S.lireSantes([groq])).get(groq.cle);
      ok(r.ia.fournisseur === "OpenRouter" && premiere >= 900 && sg?.etat === "lent" && sg.source === "requete", `1re requête : Groq lent (${premiere} ms perdus), marqué « trop lent » par la vraie requête`);

      // requêtes suivantes : Groq sauté sans attendre (0 appel, pas plus lent qu'OpenRouter seul)
      await viderJournal();
      const temps: number[] = [];
      for (let i = 0; i < 3; i++) {
        t = Date.now();
        r = await conception();
        temps.push(Date.now() - t);
      }
      const pire = Math.max(...temps);
      ok(r.ia.fournisseur === "OpenRouter" && (await appelsA("groq")).length === 0, "requêtes suivantes : Groq (« trop lent ») n'est plus appelé");
      ok(pire < reference + 300, `aucune seconde d'attente ajoutée : ${temps.join(" / ")} ms (OpenRouter seul : ${reference} ms)`);
      ok(r.essais.some((e) => /trop lent .*sauté/.test(e)), `le journal de la requête l'explique (« ${r.essais[0]} »)`);

      // retest en arrière-plan au bout de 10 min : il ne bloque pas la requête, et ne coûte que quelques tokens
      await S.noterSante(groq, { etat: "lent", t: Date.now() - 11 * 60_000, source: "requete" });
      await viderJournal();
      t = Date.now();
      r = await conception();
      const avecRetest = Date.now() - t;
      ok(r.ia.fournisseur === "OpenRouter" && avecRetest < reference + 300, `marque de plus de 10 min : requête toujours immédiate (${avecRetest} ms), Groq retesté à part`);
      await attendre(1800);
      const tests = await appelsA("groq");
      sg = (await S.lireSantes([groq])).get(groq.cle);
      ok(tests.length === 1 && (tests[0] as { tokensMax?: number }).tokensMax! <= 16 && sg?.source === "controle" && sg.etat === "lent", `retest en arrière-plan : 1 seul appel, ${(tests[0] as { tokensMax?: number })?.tokensMax} tokens au plus, toujours « trop lent »`);
      await conception();
      await attendre(300);
      ok((await appelsA("groq")).length === 1, "pas de 2e retest avant 10 minutes");

      // Groq rétabli : le retest suivant le remet « disponible », et le relais le réutilise aussitôt
      await regler(TOUS_OK);
      await S.noterSante(groq, { etat: "lent", t: Date.now() - 21 * 60_000, source: "controle" });
      await conception();
      await attendre(800);
      sg = (await S.lireSantes([groq])).get(groq.cle);
      r = await conception();
      // (Groq peut encore être retenu par sa limite de tokens par minute, atteinte par les essais ci-dessus : ce n'est pas la santé)
      ok(sg?.etat === "disponible" && sg.source === "controle" && !r.essais.some((e) => /gpt-oss.*sauté/.test(e)) && (r.ia.fournisseur === "Groq" || r.essais.some((e) => /gpt-oss.*tokens\/minute/.test(e))), `Groq rétabli : contrôle « disponible » (${sg?.ms} ms), plus sauté par le relais (${r.essais[0]})`);

      // dernier recours : tout est marqué en panne, mais un modèle répond quand même → la demande aboutit
      reinitialiserSuivi();
      for (const cle of ["groq-gpt-oss", "openrouter-free"]) await S.noterSante(modeleDe(cle)!, { etat: "panne", source: "controle" });
      r = await conception();
      ok(r.ia.fournisseur === "Groq", "tout est marqué en panne : les modèles sont quand même essayés en dernier recours");

      // contrôle planifié : petites requêtes en parallèle, fournisseur injoignable → « en panne », comptées à part
      reinitialiserSuivi();
      await viderJournal();
      const urlGroq = process.env.GROQ_BASE_URL;
      process.env.GROQ_BASE_URL = "http://127.0.0.1:9/groq"; // personne n'écoute
      await regler({ ...TOUS_OK, nvidia: "lent" });
      Object.assign(ROUTES, { conception: ["groq-gpt-oss", "nvidia-nemotron", "openrouter-free", "zai-glm-flash"] });
      t = Date.now();
      const bilan = await S.controlerTout();
      const duree = Date.now() - t;
      process.env.GROQ_BASE_URL = urlGroq;
      const etatDe = (c: string) => bilan.find((b) => b.modele === c)?.etat;
      ok(etatDe("groq-gpt-oss") === "panne" && etatDe("nvidia-nemotron") === "lent" && etatDe("openrouter-free") === "disponible" && etatDe("zai-glm-flash") === "disponible", `contrôle planifié : ${bilan.map((b) => `${b.modele} ${b.etat}`).join(", ")}`);
      ok(duree < 3000, `les contrôles partent en parallèle (${duree} ms au total)`);
      const appels = (await journal()).journal;
      ok(appels.length > 0 && appels.every((a) => ((a as { tokensMax?: number }).tokensMax ?? 99) <= 16), "chaque contrôle demande 16 tokens au plus");
      const jour = (await rapportEtat()).journal[0];
      ok(Object.values(jour.controles).reduce((s, n) => s + n, 0) === bilan.length && !Object.keys(jour.parFournisseur).length, `journal : ${JSON.stringify(jour.controles)} contrôles comptés à part, aucune « vraie » requête`);
      ok((await S.controlerTout()).length === 0, "contrôle relancé tout de suite : rien n'est retesté (déjà à jour)");
      const etatPage = await rapportEtat();
      const sGroq = etatPage.fournisseurs.flatMap((f) => f.modeles).find((m) => m.cle === "groq-gpt-oss")?.sante;
      ok(sGroq?.etat === "panne" && sGroq.source === "controle" && typeof sGroq.t === "number", "page État des IA : état et heure du dernier contrôle");

      // budget : jamais plus de 5 % du quota du jour en contrôles
      const minutes = (c: string) => Math.round(S.intervalleControle(modeleDe(c)!) / 60_000);
      const panne = (c: string) => Math.round(Math.max(S.SANTE.retestMs, S.intervalleControle(modeleDe(c)!, S.SANTE.partQuotaPanne)) / 60_000);
      ok(panne("groq-gpt-oss") === 10 && panne("gemini-lite") === 12 && panne("gemini-flash") === 288, `retest d'un modèle en panne : Groq toutes les ${panne("groq-gpt-oss")} min, Flash-Lite ${panne("gemini-lite")} min, Flash ${panne("gemini-flash")} min (25 % du quota au plus)`);
      ok(minutes("nvidia-nemotron") === 5 && minutes("groq-gpt-oss") === 29 && minutes("gemini-flash") === 1440 && minutes("gemini-lite") === 58, `intervalle des contrôles : NVIDIA ${minutes("nvidia-nemotron")} min, Groq ${minutes("groq-gpt-oss")} min, Gemini Flash-Lite ${minutes("gemini-lite")} min, Gemini Flash ${minutes("gemini-flash")} min`);

      // route planifiée : protégée par CRON_SECRET quand il est défini
      const { GET } = await import("../app/api/sante/route");
      process.env.CRON_SECRET = "secret-de-test";
      const refus = await GET(new Request("http://localhost/api/sante"));
      const accepte = await GET(new Request("http://localhost/api/sante", { headers: { authorization: "Bearer secret-de-test" } }));
      delete process.env.CRON_SECRET;
      ok(refus.status === 401 && accepte.status === 200 && Array.isArray((await accepte.json()).controles), "GET /api/sante : 401 sans le secret, 200 avec");

      Object.assign(ROUTES, routesAvant);
      await regler(TOUS_OK);
      reinitialiserSuivi();
    }

    console.log("— Relais au hasard : il trouve toujours un fournisseur disponible");
    const modes = ["ok", "epuise", "minute", "credit", "panne", "lent", "bavard", "invalide", "introuvable", "refuse-json", "reflexion"];
    let trouves = 0;
    const N = 25;
    for (let i = 0; i < N; i++) {
      const r2: Record<string, string> = {};
      for (const f of ["nvidia", "groq", "openrouter", "zai"]) r2[f] = modes[Math.floor(Math.random() * modes.length)];
      const sauveur = ["nvidia", "groq", "openrouter"][i % 3];
      r2[sauveur] = Math.random() < 0.5 ? "ok" : "introuvable";
      await regler(r2);
      reinitialiserSuivi();
      try {
        await conception();
        trouves++;
      } catch (e) {
        console.log("   échec avec", r2, e instanceof Error ? e.message : e);
      }
    }
    ok(trouves === N, `${trouves}/${N} scénarios aléatoires résolus`);
  } finally {
    serveur.kill();
  }
  console.log(echecs ? `\n${echecs} test(s) en échec` : "\nTous les tests du relais passent");
  process.exit(echecs ? 1 : 0);
}
main();
