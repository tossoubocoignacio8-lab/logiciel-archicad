/**
 * Tests V1.7 : normes et hypothèses, source et date des prix, fiche de suivi (versions, visas, journal, révisions).
 *   npx tsx tests/suivi.ts
 */
import { readFileSync } from "node:fs";
import { verifierProjet, DossierSchema, type Projet } from "../lib/modele/schema";
import { genererDossier, PIECES_DOSSIER } from "../lib/dossier";
import { verifierPlanche } from "../lib/dossier/verification";
import { INVENTAIRE, inventaireNormes, MENTION_NOTE_DE_CALCUL, MENTION_REFERENCES, referencesCitees, remplirValeur } from "../lib/normes";
import { ageMois, bordereau, bordereauCsv, dateFr, dateIso, erreurSaisiePrix, etatPrix, importerBordereauCsv, modifierPrix, SOURCE_EXEMPLE, DATE_CREATION_PRIX } from "../lib/prix";
import { groupesPrix, historiqueInitial, LIMITE_HISTORIQUE, presentDe, reducteurHistorique, type Historique } from "../lib/historique";
import { ajouterMur } from "../lib/modele/operations";
import { creerVersion, indiceSuivant, journaliser, modificationsCourantes } from "../lib/suivi";
/** déplace un mur (et ses extrémités seulement) : suffit pour le repérage des révisions */
function deplacerMur(p: Projet, id: string, d: { x: number; y: number }): Projet {
  return { ...p, murs: p.murs.map((m) => (m.id === id ? { ...m, debut: { x: m.debut.x + d.x, y: m.debut.y + d.y }, fin: { x: m.fin.x + d.x, y: m.fin.y + d.y } } : m)) };
}

let echecs = 0;
function ok(condition: unknown, message: string) {
  if (condition) console.log("  ✓ " + message);
  else {
    echecs++;
    console.log("  ✗ " + message);
  }
}
const textes = (p: { prims: { t: string; s?: string }[] }) => p.prims.filter((x) => x.t === "txt").map((x) => x.s ?? "");

const brut = JSON.parse(readFileSync("docs/essais/audit-2026-12-19/projets/projet-r1-4ch.json", "utf8"));
const v = verifierProjet(brut);
if (!v.ok) throw new Error("projet R+1 illisible");
const base: Projet = { ...v.projet, statut: "valide" };

// ============================================================================
console.log("\n— Normes, hypothèses et limites");
// ============================================================================
{
  ok(INVENTAIRE.domaines.length >= 8, `inventaire : ${INVENTAIRE.domaines.length} domaines`);
  const regles = inventaireNormes(base);
  ok(regles.length >= 30, `${regles.length} règles inventoriées`);
  ok(regles.every((r) => r.references.length > 0 && ["appliquee", "simplifiee", "indicative"].includes(r.conformite)), "chaque règle a au moins une référence et un niveau de conformité");
  ok(regles.every((r) => !/\{[a-zA-Z]/.test(r.valeur)), "toutes les valeurs sont remplies depuis les règles du projet (aucun {groupe.cle} restant)");
  ok(/0,18|18 cm|0,17/.test(remplirValeur("{escaliers.hauteurMarcheMax}", base)) || remplirValeur("{escaliers.hauteurMarcheMax}", base) !== "{escaliers.hauteurMarcheMax}", "remplirValeur lit les règles");
  const refs = referencesCitees(base).map((r) => r.reference);
  ok(refs.some((r) => /Eurocode|EN 199/.test(r)) && refs.some((r) => /NF C 15-100/.test(r)) && refs.some((r) => /Blondel/.test(r)) && refs.some((r) => /DTU/.test(r)), `références citées : ${refs.length} (Eurocodes, NF C 15-100, DTU, Blondel)`);
  ok(!refs.some((r) => /article\s+\d/i.test(r)), "aucun numéro d'article inventé dans les références");

  const d = genererDossier(base, { date: "30/12/2026" });
  const n = d.planches.filter((p) => p.id === "normes" || p.id.startsWith("normes-"));
  ok(n.length >= 1, `planche « Normes, hypothèses et limites » générée (${n.map((p) => p.numero).join(", ")})`);
  const tout = n.flatMap(textes).join(" ");
  ok(tout.includes(MENTION_NOTE_DE_CALCUL) || tout.replace(/\s+/g, " ").includes("ne constituent pas une note de calcul"), "mention finale « Ces règles simplifiées ne constituent pas une note de calcul… »");
  ok(tout.replace(/\s+/g, " ").includes(MENTION_REFERENCES) && MENTION_REFERENCES === "Références françaises et européennes utilisées par défaut. Les règles applicables au Bénin restent à vérifier et à compléter.", "mention en tête : « Références françaises et européennes utilisées par défaut… Bénin… »");
  ok(tout.indexOf("Références françaises") < tout.indexOf("HYPOTHÈSES DU PROJET"), "la mention Bénin est en tête de la planche, avant le tableau");
  ok(MENTION_NOTE_DE_CALCUL === "Ces règles simplifiées ne constituent pas une note de calcul. Une note de calcul doit être établie et signée par un ingénieur qualifié.", "texte exact de la mention");
  ok(/HYPOTHÈSES DU PROJET/.test(tout) && /Sol/.test(tout) && /bar/.test(tout) && /Matériaux/.test(tout) && /Zone/.test(tout) && /kN/.test(tout), "hypothèses du projet : sol, charges, matériaux, zone");
  ok(/Appliquée/.test(tout) && /Simplifiée/.test(tout) && /Valeur par défaut indicative/.test(tout), "les trois niveaux de conformité apparaissent");
  ok(/Blondel/.test(tout) && /NF C 15-100/.test(tout), "références visibles sur la planche");
  ok(n.every((p) => verifierPlanche(p).length === 0), "planche Normes sans chevauchement ni débordement");
  const num = n[0]?.numero ?? "";
  const avecRenvoi = d.planches.filter((p) => textes(p).some((s) => /^Voir planche Normes/.test(s)) && textes(p).some((s) => s.includes(`(${num})`)));
  const techniques = d.planches.filter((p) => p.categorie === "technique");
  ok(techniques.length > 0 && techniques.every((p) => avecRenvoi.includes(p)), `les ${techniques.length} planches techniques renvoient à la planche ${num}`);
  ok(avecRenvoi.some((p) => p.id === "devis") && avecRenvoi.some((p) => p.id === "metre"), "le métré et le devis y renvoient aussi");
  ok(!avecRenvoi.some((p) => p.id.startsWith("normes")), "la planche Normes ne se renvoie pas à elle-même");
  const surf = d.planches.find((p) => p.id === "surfaces");
  ok(surf && textes(surf).join(" ").replace(/\s+/g, " ").includes("ne sont pas déduites"), "planche surfaces : la règle des 1,80 m n'est plus annoncée comme appliquée");
}

// ============================================================================
console.log("\n— Source et date des prix");
// ============================================================================
{
  const b = bordereau(null);
  ok(b.length > 50 && b.every((p) => p.prix >= 0 && p.unite && p.source && p.date), `${b.length} prix : valeur, unité, source et date`);
  ok(b.every((p) => p.exemple && p.source === SOURCE_EXEMPLE && p.date === DATE_CREATION_PRIX), `prix par défaut marqués « ${SOURCE_EXEMPLE} », datés du ${dateFr(DATE_CREATION_PRIX)}`);
  ok(dateIso("05/03/2026") === "2026-03-05" && dateIso("2026-3-5") === "2026-03-05" && dateIso("mars") === null, "lecture des dates JJ/MM/AAAA et AAAA-MM-JJ");
  ok(Math.abs(ageMois("2026-06-30", "2026-12-30") - 6) < 0.1, "âge d'un prix en mois");

  const d = genererDossier(base, { date: "30/12/2026" });
  const dv = d.contexte.devis;
  ok(dv.lignes.every((l) => l.source && l.datePrix), "chaque ligne du devis porte sa source et sa date");
  ok(dv.date === "2026-12-30" && dv.validiteMois === 3 && dv.finValidite === "2027-03-30" && dv.indice === "A", `devis du ${dateFr(dv.date)}, valable 3 mois (jusqu'au ${dateFr(dv.finValidite)}), indice A`);
  ok(dv.prix.alertes.some((t) => /exemple/.test(t)), "alerte : prix d'exemple encore utilisés");
  ok(dv.prix.alertes.some((t) => /plus de 6 mois/.test(t)) === ageMois(DATE_CREATION_PRIX, "2026-12-30") > 6, "pas d'alerte d'ancienneté pour des prix de moins de 6 mois");
  const pl = d.planches.filter((p) => p.id === "devis" || p.id.startsWith("devis-"));
  const t = pl.flatMap(textes).join(" ");
  ok(/Prix relevés le|Prix relevés entre/.test(t) && /Sources :/.test(t), "en-tête « Prix relevés entre … et … Sources : … »");
  ok(/Devis du 30\/12\/2026, indice A, valable 3 mois/.test(t), "le devis affiche sa date, son indice et sa validité");
  ok(/ALERTE/.test(t), "l'alerte apparaît sur le devis");
  const lignesSource = pl.flatMap(textes).filter((s) => /· \d{2}\/\d{2}\/\d{4}$/.test(s));
  ok(lignesSource.length >= dv.lignes.length * 0.95, `source et date sur ${lignesSource.length} lignes de devis (${dv.lignes.length} lignes de prix)`);
  ok(pl.every((p) => verifierPlanche(p).length === 0), "devis sans chevauchement");
  const csv = d.planches.find((p) => p.id === "devis")!.tableaux[0];
  ok(csv.lignes[0].includes("Source du prix · date"), "colonne source et date dans le tableau exporté (CSV/XLSX)");

  // prix relevés, dont un ancien : alerte d'ancienneté (seuil réglable)
  const code1 = dv.lignes[0].code, code2 = dv.lignes[1].code;
  const projetPrix: Projet = {
    ...base,
    dossier: {
      ...DossierSchema.parse(base.dossier ?? {}),
      prix: { [code1]: 300000, [code2]: 1200 },
      sourcesPrix: { [code1]: { source: "Devis entreprise X", ville: "Cotonou", date: "2026-11-15" }, [code2]: { source: "Relevé marché Dantokpa", ville: "Cotonou", date: "2026-02-01" } },
    },
  };
  const d2 = genererDossier(projetPrix, { date: "30/12/2026" });
  const E = d2.contexte.devis.prix;
  ok(E.anciens.length === 1 && E.anciens[0].code === code2, "prix de plus de 6 mois détecté");
  ok(E.alertes.some((t) => /1 prix relevés il y a plus de 6 mois/.test(t)), "alerte d'ancienneté des prix");
  const l1 = d2.contexte.devis.lignes.find((l) => l.code === code1)!;
  ok(l1.source === "Devis entreprise X" && l1.ville === "Cotonou" && l1.datePrix === "2026-11-15" && !l1.exemple, "ligne du devis : source, ville et date du relevé");
  ok(E.sources.includes("Devis entreprise X (Cotonou)") && E.fin === "2026-12-19" && E.debut === "2026-02-01", `période des relevés ${dateFr(E.debut)} → ${dateFr(E.fin)}`);
  const d3 = genererDossier({ ...projetPrix, dossier: { ...projetPrix.dossier!, alertePrixMois: 12 } }, { date: "30/12/2026" });
  ok(d3.contexte.devis.prix.anciens.length === 0, "seuil d'ancienneté réglable (12 mois : plus d'alerte)");

  // CSV : export, import, aller-retour
  const exp = bordereauCsv(bordereau(projetPrix.dossier));
  ok(exp.split("\r\n")[0].includes("source") && exp.includes("Devis entreprise X") && exp.includes("2026-11-15"), "export CSV du bordereau");
  const r = importerBordereauCsv(exp, {});
  ok(r.prix[code1] === 300000 && r.sourcesPrix[code1].source === "Devis entreprise X" && r.sourcesPrix[code2].date === "2026-02-01", "import CSV : prix, source et date relus");
  ok(Object.keys(r.prix).length === 2, "les lignes d'exemple ré-importées telles quelles restent des exemples");
  const r2 = importerBordereauCsv(`code;prix;source;ville;date\n${code1};"350 000";Quincaillerie Y;Parakou;12/12/2026\nINCONNU;5;a;b;c\n${code2};abc;;;\n`, {});
  ok(r2.prix[code1] === 350000 && r2.sourcesPrix[code1].date === "2026-12-12" && r2.lus === 1 && r2.erreurs.length === 2, "import CSV : espaces dans les nombres, dates JJ/MM/AAAA, lignes erronées signalées");
}

// ============================================================================
console.log("\n— V1.7.1 : saisies du bordereau appliquées à l'état courant");
// ============================================================================
{
  ok(erreurSaisiePrix({ prix: "12 500" }) === null && erreurSaisiePrix({ prix: "abc" }) !== null && erreurSaisiePrix({ date: "31/13" }) !== null && erreurSaisiePrix({ date: "" }) === null, "contrôle des saisies (prix, date)");
  const codes = bordereau(null).slice(0, 10).map((p) => p.code);
  // 10 prix saisis coup sur coup : chaque saisie est calculée sur l'état COURANT (action « modifier »)
  let h = historiqueInitial(base);
  const saisir = (code: string, patch: Parameters<typeof modifierPrix>[2]) =>
    (h = reducteurHistorique(h, { type: "bordereau", libelle: code, session: "s1", t: Date.now(), f: (p) => { const d = DossierSchema.parse(p.dossier ?? {}); const r = modifierPrix(d, code, patch); return r ? { ...p, dossier: { ...d, ...r } } : p; } }));
  codes.forEach((c, i) => {
    saisir(c, { prix: String(1000 + i) });
    saisir(c, { source: `Source ${i}` });
    saisir(c, { ville: "Cotonou" });
    saisir(c, { date: `0${(i % 9) + 1}/12/2026` });
  });
  // une modification calculée sur une copie ancienne (comme une régénération) n'efface rien : elle passe aussi par l'état courant
  h = reducteurHistorique(h, { type: "modifier", f: (p) => ({ ...p, dossier: { ...DossierSchema.parse(p.dossier ?? {}), notice: "Notice de l'IA" } }) });
  const fin = DossierSchema.parse(presentDe(h).dossier);
  ok(codes.every((c, i) => fin.prix[c] === 1000 + i && fin.sourcesPrix[c].source === `Source ${i}` && fin.sourcesPrix[c].ville === "Cotonou" && fin.sourcesPrix[c].date === `2026-12-0${(i % 9) + 1}`), "10 prix, sources, villes et dates conservés après 40 saisies rapprochées");
  ok(fin.notice === "Notice de l'IA", "une mise à jour du dossier arrivée ensuite ne les efface pas");
  ok(modifierPrix(fin, codes[0], { prix: "x" }) === null && modifierPrix(fin, "INCONNU", { prix: "1" }) === null, "saisie illisible ou code inconnu : rien n'est modifié");
}

// ============================================================================
console.log("\n— V1.7.2 : bordereau hors de l'historique du plan");
// ============================================================================
{
  const codes = bordereau(null).slice(0, 60).map((p) => p.code);
  ok(codes.length === 60, "60 prix dans le catalogue");
  const prixDe = (h: Historique) => DossierSchema.parse(presentDe(h).dossier).prix;
  const saisirPrix = (h: Historique, code: string, v: number, session: string, t: number): Historique =>
    reducteurHistorique(h, {
      type: "bordereau",
      libelle: `${code} : prix → ${v}`,
      session,
      t,
      f: (p) => {
        const d = DossierSchema.parse(p.dossier ?? {});
        const r = modifierPrix(d, code, { prix: String(v) });
        return r ? journaliser({ ...p, dossier: { ...d, ...r } }, `Prix modifié — ${code} : prix → ${v} FCFA`, new Date(t)) : p;
      },
    });
  // 5 murs dessinés, puis 60 prix saisis dans le bordereau (une séance, 1 s d'intervalle)
  let h = historiqueInitial({ ...base, murs: [], portes: [], fenetres: [], pieces: [], mobilier: [] });
  for (let i = 0; i < 5; i++) {
    const p = presentDe(h);
    h = reducteurHistorique(h, { type: "appliquer", projet: ajouterMur(p, { x: i * 3, y: 0 }, { x: i * 3 + 2.5, y: 0 }), historique: true });
  }
  ok(h.etapes.length === 6 && presentDe(h).murs.length === 5, "5 murs dessinés : 5 étapes de dessin");
  const t0 = Date.parse("2026-12-30T10:00:00Z");
  codes.forEach((c, i) => (h = saisirPrix(h, c, 5000 + i, "seance-1", t0 + i * 1000)));
  ok(h.etapes.length === 6, "les 60 prix n'ajoutent aucune étape à l'historique du plan");
  const g = groupesPrix(h.prix);
  ok(g.length === 1 && g[0].libelle === "Bordereau : 60 prix modifiés", `une seule étape « ${g[0]?.libelle} »`);
  ok((presentDe(h).journal ?? []).filter((e) => e.action.startsWith("Prix modifié")).length === 60, "journal : 60 changements de prix notés un par un (date et heure)");
  // Ctrl+Z dans le plan : les 5 murs s'annulent un par un, les prix restent
  for (let k = 4; k >= 0; k--) {
    h = reducteurHistorique(h, { type: "annuler" });
    if (presentDe(h).murs.length !== k) break;
  }
  ok(presentDe(h).murs.length === 0 && h.index === 0, "Ctrl+Z ×5 : les 5 murs annulés un par un");
  ok(codes.every((c, i) => prixDe(h)[c] === 5000 + i), "les 60 prix sont toujours là après les annulations du plan");
  ok((presentDe(h).journal ?? []).filter((e) => e.action.startsWith("Prix modifié")).length === 60, "le journal n'est pas effacé par les annulations du plan");
  for (let k = 0; k < 5; k++) h = reducteurHistorique(h, { type: "retablir" });
  ok(presentDe(h).murs.length === 5 && prixDe(h)[codes[59]] === 5059, "Ctrl+Y : les 5 murs reviennent, les prix ne bougent pas");
  // bouton du bordereau : annule la dernière modification de prix, sans toucher au plan
  h = reducteurHistorique(h, { type: "annulerPrix", t: t0 + 100000 });
  ok(prixDe(h)[codes[59]] === undefined && prixDe(h)[codes[58]] === 5058 && presentDe(h).murs.length === 5 && h.etapes.length === 6, "« Annuler la dernière modification de prix » : le dernier prix revient, le plan ne bouge pas");
  ok((presentDe(h).journal ?? []).some((e) => e.action.startsWith("Modification de prix annulée")), "l'annulation d'un prix est notée au journal");
  ok(groupesPrix(h.prix)[0].libelle === "Bordereau : 59 prix modifiés", "l'étape du bordereau passe à 59 prix");
  // séances : 30 s sans saisie, ou sortie du bordereau, commencent une nouvelle étape
  h = saisirPrix(h, codes[0], 7000, "seance-1", t0 + 59000 + 31000);
  h = saisirPrix(h, codes[1], 7001, "seance-2", t0 + 59000 + 32000);
  h = saisirPrix(h, codes[2], 7002, "seance-2", t0 + 59000 + 33000);
  const g2 = groupesPrix(h.prix);
  ok(g2.length === 3 && g2[1].libelle === "Bordereau : 1 prix modifié" && g2[2].libelle === "Bordereau : 2 prix modifiés", "nouvelle étape après 30 s d'intervalle ou en quittant le bordereau");
  // 400 saisies de prix puis 200 actions de dessin : les 150 dernières étapes de dessin sont gardées
  for (let i = 0; i < 400; i++) h = saisirPrix(h, codes[i % 60], 9000 + i, `s${Math.floor(i / 7)}`, t0 + 200000 + i * 40000);
  for (let i = 0; i < 200; i++) {
    const p = presentDe(h);
    h = reducteurHistorique(h, { type: "appliquer", projet: ajouterMur(p, { x: 0, y: 10 + i * 0.5 }, { x: 2, y: 10 + i * 0.5 }), historique: true });
  }
  ok(h.etapes.length === LIMITE_HISTORIQUE && presentDe(h).murs.length === 205, `${LIMITE_HISTORIQUE} étapes de dessin gardées, aucune prise par le bordereau`);
  const avant = presentDe(h).murs.length;
  for (let i = 0; i < 149; i++) h = reducteurHistorique(h, { type: "annuler" });
  ok(presentDe(h).murs.length === avant - 149 && prixDe(h)[codes[399 % 60]] === 9399, "149 annulations de dessin possibles, prix intacts");
}

// ============================================================================
console.log("\n— Fiche de suivi, versions, journal, révisions");
// ============================================================================
{
  ok(indiceSuivant("A") === "B" && indiceSuivant("Z") === "AA" && indiceSuivant("AZ") === "BA", "indices A → B … Z → AA");
  ok(PIECES_DOSSIER[0].id === "suivi", "la fiche de suivi est la première pièce du dossier");
  let p: Projet = journaliser(base, "Plan généré par l'IA", new Date("2026-12-01T09:15:00Z"));
  p = { ...p, dossier: { ...DossierSchema.parse(p.dossier ?? {}), auteur: "Atelier essai" } };
  p = creerVersion(p, { description: "Esquisse remise au client", date: new Date("2026-12-02T10:00:00Z") });
  const d1 = DossierSchema.parse(p.dossier);
  ok(d1.indice === "B" && d1.versions.length === 1 && d1.versions[0].indice === "A", "« Créer une nouvelle version » fige A et passe à l'indice B");
  ok(d1.versions[0].verification && d1.versions[0].instantane && d1.versions[0].prix && d1.versions[0].auteur === "Atelier essai", "la version figée garde vérification, instantané, prix et auteur");
  ok(modificationsCourantes(p).length === 0, "aucune modification juste après la version");
  // modification : un mur extérieur déplacé de 20 cm
  const mur = p.murs.find((m) => m.niveauId === p.niveaux[0].id)!;
  p = deplacerMur(p, mur.id, { x: 0, y: 0.2 });
  const mods = modificationsCourantes(p);
  ok(mods.length > 0 && mods.some((m) => m.id === mur.id), `${mods.length} modification(s) repérée(s) depuis l'indice A`);
  p = creerVersion(p, { description: "Façade nord reculée de 20 cm", date: new Date("2026-12-20T16:30:00Z") });
  const d2 = DossierSchema.parse(p.dossier);
  ok(d2.indice === "C" && d2.versions.map((x) => x.indice).join("") === "AB", "deuxième version figée : A, B, indice en cours C");
  ok((p.journal ?? []).length === 3 && p.journal!.every((e) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(e.date)), "journal daté à la minute (3 actions)");
  // une modification après B pour les repères
  const mur2 = p.murs.find((m) => m.niveauId === p.niveaux[0].id && m.id !== mur.id)!;
  p = deplacerMur(p, mur2.id, { x: 0.1, y: 0 });
  p = { ...p, dossier: { ...p.dossier!, visas: { architecte: { nom: "A. Architecte", qualite: "Architecte DPLG", date: "2026-12-21" }, ingenieur: { nom: "", qualite: "", date: "" }, client: { nom: "M. Client", qualite: "", date: "" } } } };

  const d = genererDossier(p, { date: "30/12/2026" });
  const fiche = d.planches.find((x) => x.id === "suivi");
  ok(fiche && d.planches.indexOf(fiche) === 1, `fiche de suivi en tête du dossier, juste après l'index (${fiche?.numero})`);
  const t = textes(fiche!).join(" | ");
  ok(/Historique des versions/.test(t) && /Esquisse remise au client/.test(t) && /Façade nord reculée de 20 cm/.test(t) && /C \(en cours\)/.test(t), "historique : versions A et B, indice C en cours");
  ok(/02\/12\/2026 10:00/.test(t) && /20\/12\/2026 16:30/.test(t), "date et heure de chaque version");
  ok(/Atelier essai/.test(t), "auteur de chaque version");
  ok(/(Aucun problème détecté|erreur\(s\))/.test(t), "résultat résumé de la vérification par version");
  ok(/Prix du devis/.test(t) && /exemple/.test(t), "dates de mise à jour des prix");
  ok(/ARCHITECTE/.test(t) && /INGÉNIEUR/.test(t) && /CLIENT/.test(t) && /Signature :/.test(t) && /Qualité :/.test(t) && /A\. Architecte/.test(t) && /21\/12\/2026/.test(t), "zones « Validé par » : nom, qualité, date, signature (architecte, ingénieur, client)");
  ok(/Journal des actions importantes/.test(t) && /Plan généré par l'IA/.test(t), "journal des actions sur la fiche");
  ok(verifierPlanche(fiche!).length === 0, "fiche de suivi sans chevauchement");
  ok(d.planches.every((x) => textes(x).includes("C")), "l'indice en cours (C) figure dans chaque cartouche");
  ok(d.planches.every((x) => textes(x).some((s) => s.includes("30/12/2026"))), "la date figure dans chaque cartouche");
  // repères de révision (triangle par défaut, nuage au choix)
  const rouges = (x: (typeof d.planches)[number]) => x.prims.filter((q) => q.t === "pl" && q.c === "textes" && (q as { col?: string }).col === "#b3261e").length;
  const niv = d.planches.filter((x) => x.id.startsWith("niveau-"));
  ok(niv.some((x) => rouges(x) > 0), `repères de révision (triangle) sur ${niv.filter((x) => rouges(x) > 0).length} plans de niveau`);
  ok(niv.every((x) => verifierPlanche(x).length === 0), "plans de niveau toujours sans chevauchement avec les repères");
  const dn = genererDossier({ ...p, dossier: { ...p.dossier!, marqueRevision: "nuage" } }, { date: "30/12/2026" });
  const nuage = dn.planches.find((x) => x.id.startsWith("niveau-") && rouges(x) > 0);
  const pts = nuage?.prims.find((q) => q.t === "pl" && (q as { col?: string }).col === "#b3261e") as { pts: number[] } | undefined;
  ok(pts && pts.pts.length / 2 >= 40, "repère en nuage (festons) au choix");
  const sansVersion = genererDossier(base, { date: "30/12/2026" });
  ok(sansVersion.planches.filter((x) => x.id.startsWith("niveau-")).every((x) => rouges(x) === 0), "aucun repère de révision sans version figée");
  ok(d.contexte.devis.indice === "C", "le devis porte l'indice en cours");
  // ancien projet sans suivi : lu sans erreur
  const ancien = verifierProjet({ ...brut, dossier: { indice: "A" } });
  ok(ancien.ok && DossierSchema.parse(ancien.projet.dossier).versions.length === 0 && DossierSchema.parse(ancien.projet.dossier).devisValiditeMois === 3, "un ancien projet s'ouvre sans versions, validité 3 mois par défaut");
  ok(etatPrix([], "2026-12-30").alertes.length === 0, "aucune alerte sans prix utilisé");
}

console.log(echecs ? `\n${echecs} test(s) en échec` : "\nTous les tests de suivi (normes, prix, versions) passent");
process.exit(echecs ? 1 : 0);
