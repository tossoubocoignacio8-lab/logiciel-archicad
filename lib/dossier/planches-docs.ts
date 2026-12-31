/**
 * planches-docs.ts — INDEX, PERSPECTIVES, TABLEAUX, MÉTRÉ, DEVIS ET NOTICE
 */

import { bilanImplantation, surParcelle } from "../parcelle/controles";
import { parcellePlan } from "../parcelle/geometrie";
import { MENTION_DEFAUT_IMPLANTATION, REGLES_IMPLANTATION, regles, valeurRegle } from "../regles";
import { EP, fcfa, fmt, largeurTexte } from "./dessin";
import { NOMS_CATEGORIES, texteEchelle, type Categorie, type Format } from "./planche";
import { NOMS_LOTS, ORDRE_LOTS } from "./metre";
import { blocTexte, couperTexte, pageSimple, type Brouillon, type Contexte } from "./contexte";
import { inventaireNormes, MENTION_NOTE_DE_CALCUL, MENTION_REFERENCES, NIVEAUX_CONFORMITE } from "../normes";
import { dateFr } from "../prix";
import { modificationsCourantes, resumeVerification } from "../suivi";

// ============================================================================
// Page de garde et index
// ============================================================================

export function plancheIndex(ctx: Contexte, liste: { numero: string; titre: string; echelle: number | null; format: Format; categorie: Categorie }[]): Brouillon {
  const p = pageSimple(ctx, { id: "index", titre: "Page de garde et index du dossier", categorie: "garde", indicatif: false });
  const { f, zone } = p;
  const a = ctx.a;
  const gauche = zone.w * 0.42;
  // bloc titre
  f.rectP(zone.x, zone.y, gauche - 6, 62, "cadre", EP.fort, { fond: "#1f2a36" });
  f.texteP(zone.x + 8, zone.y + 16, "DOSSIER DE PLANS", 4.2, { gras: true, col: "#ffffff" });
  let titre = ctx.infos.projet.toUpperCase();
  let h = 7;
  while (h > 3.5 && largeurTexte(titre, h, true) > gauche - 22) h -= 0.3;
  while (titre.length > 4 && largeurTexte(titre, h, true) > gauche - 22) titre = titre.slice(0, -2) + "…";
  f.texteP(zone.x + 8, zone.y + 32, titre, h, { gras: true, col: "#ffffff" });
  f.texteP(zone.x + 8, zone.y + 44, `Maître d'ouvrage : ${ctx.infos.maitreOuvrage}`, 2.8, { col: "#d7dee5" });
  f.texteP(zone.x + 8, zone.y + 51, `Adresse : ${ctx.infos.adresse}`, 2.8, { col: "#d7dee5" });
  f.texteP(zone.x + 8, zone.y + 58, `Date : ${ctx.infos.date} · indice ${ctx.infos.indice}`, 2.4, { col: "#d7dee5" });
  // perspective extérieure si disponible
  let y = zone.y + 70;
  const img = ctx.images?.exterieures[0];
  const hi = Math.min(90, zone.h - 140);
  if (img && hi > 30) {
    f.prims.push({ t: "img", x: zone.x, y, w: gauche - 6, h: hi, data: img, c: "images" });
    f.rectP(zone.x, y, gauche - 6, hi, "cadre", EP.fin);
    y += hi + 8;
  }
  const S = ctx.metre.surfaces;
  const lignes = [
    ["Caractéristiques", ""],
    ["Surface habitable", `${fmt(S.sh)} m²`],
    ["Surface de plancher", `${fmt(S.sdp)} m²`],
    ["Emprise au sol", `${fmt(S.emprise)} m²`],
    ["Pièces principales", String(a.nbPiecesPrincipales)],
    ["Niveaux", a.niveaux.map((n) => n.nom).join(", ")],
    ["Toiture", ctx.toit.type === "terrasse" ? "toiture-terrasse" : `${ctx.toit.type.replace("-", " ")} en ${ctx.toit.materiau === "tole" ? "tôle bac acier" : "dalle"}`],
    ["Estimation (indicative)", `${fcfa(ctx.devis.totalGeneral)} FCFA`],
  ];
  y += f.tableauP(zone.x, y, [52, gauche - 58], lignes, { h: 2.3 }) + 6;
  blocTexte(f, zone.x, y, gauche - 8, "Toutes les planches sont produites automatiquement à partir du modèle de bâtiment validé. Les plans techniques (fondations, structure, réseaux, assainissement) et les quantités sont INDICATIFS et doivent être vérifiés par un architecte et un ingénieur qualifiés avant toute exécution.", 2.2, { col: "#5f6b76" });
  // index
  const x0 = zone.x + gauche + 4;
  const w = zone.w - gauche - 4;
  f.texteP(x0, zone.y + 6, "INDEX DES PLANCHES", 4, { gras: true });
  const rows: string[][] = [["N°", "Titre", "Échelle", "Format"], ["00", "Page de garde et index du dossier", "—", ctx.format]];
  let cat: Categorie | null = null;
  for (const l of liste) {
    if (l.categorie !== cat) {
      cat = l.categorie;
      rows.push(["", NOMS_CATEGORIES[cat].toUpperCase(), "", ""]);
    }
    rows.push([l.numero, l.titre, texteEchelle(l.echelle), l.format]);
  }
  const hl = Math.min(2.4, Math.max(1.7, (zone.h - 20) / (rows.length * 2.1 + 2)));
  f.tableauP(x0, zone.y + 11, [16, w - 16 - 26 - 18, 26, 18], rows, { h: hl, alignement: ["g", "g", "c", "c"] });
  p.brouillon.tableaux.push({ nom: "Index des planches", lignes: rows });
  return p.brouillon;
}

// ============================================================================
// Perspectives
// ============================================================================

export function planchePerspectives(ctx: Contexte): Brouillon {
  const p = pageSimple(ctx, { id: "perspectives", titre: "Perspectives 3D", categorie: "documents", indicatif: false });
  const { f, zone } = p;
  const ims = ctx.images;
  const cases: { titre: string; data?: string }[] = [];
  const titresExt = ims?.exterieuresTitres ?? ["Vue extérieure depuis la rue", "Vue extérieure arrière", "Vue extérieure latérale"];
  for (let i = 0; i < 3; i++) cases.push({ titre: titresExt[i] ?? `Vue extérieure ${i + 1}`, data: ims?.exterieures[i] });
  const inter = ims?.interieures ?? [];
  for (let i = 0; i < Math.max(2, Math.min(3, inter.length)); i++) cases.push({ titre: inter[i]?.titre ?? (i === 0 ? "Vue intérieure : séjour" : "Vue intérieure : cuisine"), data: inter[i]?.data });
  const cols = 3, rows = Math.ceil(cases.length / cols);
  const gw = (zone.w - (cols - 1) * 6) / cols, gh = (zone.h - (rows - 1) * 8 - rows * 6) / rows;
  cases.forEach((c, i) => {
    const x = zone.x + (i % cols) * (gw + 6), y = zone.y + Math.floor(i / cols) * (gh + 14);
    if (c.data) f.prims.push({ t: "img", x, y, w: gw, h: gh, data: c.data, c: "images" });
    else {
      f.rectP(x, y, gw, gh, "images", EP.fin, { fond: "#f1f3f5", st: "tirets" });
      blocTexte(f, x + 6, y + gh / 2 - 6, gw - 12, "Perspective rendue depuis la vue 3D lors de la génération dans le navigateur.", 2.2, { col: "#7a858f" });
    }
    f.rectP(x, y, gw, gh, "cadre", EP.fin);
    f.texteP(x, y + gh + 5, c.titre, 2.6, { gras: true });
  });
  if (!ims || !ims.exterieures.length) p.brouillon.remarques.push("Perspectives non capturées (génération hors navigateur ou 3D indisponible).");
  return p.brouillon;
}

// ============================================================================
// Tableaux paginés
// ============================================================================

/** Répartit un long tableau sur une ou plusieurs planches (deux colonnes si le tableau est étroit) */
function pagesTableau(ctx: Contexte, o: { id: string; titre: string; indicatif: boolean; largeurs: number[]; lignes: string[][]; alignement?: ("g" | "c" | "d")[]; avant?: string; apres?: string; gras?: (l: string[]) => boolean; nomCsv: string }): Brouillon[] {
  const pages: Brouillon[] = [];
  const entete = o.lignes[0];
  const corps = o.lignes.slice(1);
  const h = 2.0;
  const H = h * 2.1;
  let i = 0;
  let n = 0;
  while (i < corps.length || n === 0) {
    n++;
    const pg = pageSimple(ctx, { id: n === 1 ? o.id : `${o.id}-${n}`, titre: n === 1 ? o.titre : `${o.titre} (suite ${n})`, categorie: "documents", indicatif: o.indicatif });
    const { f, zone } = pg;
    let y0 = zone.y + 2;
    if (o.avant && n === 1) y0 += blocTexte(f, zone.x, y0, zone.w, o.avant, 2.2, { gras: true, col: "#b3261e" }) + 2;
    const W = o.largeurs.reduce((s, v) => s + v, 0);
    const colonnes = W * 2 + 8 <= zone.w ? 2 : 1;
    const reserveBas = o.apres ? 16 : 0;
    const parCol = Math.max(5, Math.floor((zone.y + zone.h - y0 - reserveBas) / H) - 1);
    for (let c = 0; c < colonnes && i < corps.length; c++) {
      const morceau = corps.slice(i, i + parCol);
      i += morceau.length;
      const x = zone.x + c * (W + 8);
      const rows = [entete, ...morceau];
      f.tableauP(x, y0, o.largeurs, rows, { h, alignement: o.alignement });
      // lignes en gras (chapitres, sous-totaux)
      rows.forEach((r, k) => {
        if (k > 0 && o.gras?.(r)) f.rectP(x, y0 + k * H, W, H, "cartouche", 0, { fond: "#eef1f4" });
      });
    }
    if (o.apres && i >= corps.length) blocTexte(f, zone.x, zone.y + zone.h - reserveBas + 2, zone.w, o.apres, 2.0, { col: "#5f6b76" });
    if (n === 1) pg.brouillon.tableaux.push({ nom: o.nomCsv, lignes: o.lignes });
    pages.push(pg.brouillon);
    if (!corps.length) break;
  }
  // les fonds grisés doivent être sous le texte : on les remonte en tête
  for (const b of pages) {
    const fonds = b.f.prims.filter((p) => p.t === "pl" && p.ep === 0 && p.fond === "#eef1f4");
    b.f.prims = [...fonds, ...b.f.prims.filter((p) => !fonds.includes(p))];
  }
  return pages;
}

export function plancheSurfaces(ctx: Contexte): Brouillon {
  const S = ctx.metre.surfaces;
  const p = pageSimple(ctx, { id: "surfaces", titre: "Tableau des surfaces", categorie: "documents", indicatif: false });
  const { f, zone } = p;
  const lignes: string[][] = [["Niveau / pièce", "Surface habitable (m²)", "Surface de plancher (m²)"]];
  for (const n of S.parNiveau) {
    lignes.push([n.niveau.toUpperCase(), "", ""]);
    for (const pc of n.pieces) lignes.push([`   ${pc.nom}`, pc.sh ? fmt(pc.sh) : "— (non habitable)", fmt(pc.sdp)]);
    lignes.push(["   Murs intérieurs et cloisons", "—", fmt(n.murs)]);
    lignes.push([`Sous-total ${n.niveau}`, fmt(n.sh), fmt(n.sdp)]);
  }
  lignes.push(["TOTAL", fmt(S.sh), fmt(S.sdp)]);
  const ht = f.tableauP(zone.x, zone.y + 2, [90, 50, 50], lignes, { titre: "Surfaces par pièce et par niveau", h: 2.2, alignement: ["g", "d", "d"], totalGras: true });
  p.brouillon.tableaux.push({ nom: "Surfaces", lignes });
  const x = zone.x + 200;
  const autres = [
    ["Indicateur", "Valeur"],
    ["Emprise au sol", `${fmt(S.emprise)} m²`],
    ["Surface du terrain", `${fmt(surfaceTerrain(ctx), 0)} m²`],
    ["Coefficient d'emprise au sol", `${fmt((S.emprise / surfaceTerrain(ctx)) * 100, 1)} %`],
    ["Pièces principales", String(ctx.a.nbPiecesPrincipales)],
    ["Occupants prévus", String(ctx.a.occupants)],
  ];
  if (zone.w > 290) f.tableauP(x, zone.y + 2, [60, 40], autres, { titre: "Indicateurs", h: 2.2 });
  blocTexte(
    f,
    zone.w > 290 ? x : zone.x,
    zone.w > 290 ? zone.y + 50 : zone.y + ht + 8,
    zone.w > 290 ? zone.w - 200 : zone.w,
    "Surface habitable : surface des pièces mesurée entre les faces intérieures des murs, hors escaliers, garage et terrasse (les parties de moins de 1,80 m de hauteur ne sont pas déduites : voir planche « Normes, hypothèses et limites »). Surface de plancher : surface close et couverte mesurée au nu intérieur des façades, murs intérieurs compris. Les valeurs sont calculées à partir du modèle et arrondies au centimètre carré près ; elles doivent être confirmées par un relevé.",
    2.1,
  );
  return p.brouillon;
}

export function plancheMetre(ctx: Contexte): Brouillon[] {
  const lignes: string[][] = [["Chapitre / ouvrage", "Unité", "Quantité", "Détail du calcul"]];
  let chap = "";
  for (const l of ctx.metre.lignes) {
    if (l.chapitre !== chap) {
      chap = l.chapitre;
      lignes.push([chap.toUpperCase(), "", "", ""]);
    }
    lignes.push([l.designation, l.unite, fmt(l.quantite, l.unite === "u" ? 0 : 2), l.detail]);
  }
  const M = ctx.metre;
  return pagesTableau(ctx, {
    id: "metre",
    titre: "Métré quantitatif",
    indicatif: true,
    largeurs: [110, 16, 22, 120],
    lignes,
    alignement: ["g", "c", "d", "g"],
    gras: (r) => r[1] === "" && r[2] === "",
    avant: `Quantités calculées à partir du modèle (longueurs à l'axe des murs). Maçonnerie : ${fmt(M.murs.net)} m² nets de murs (${fmt(M.murs.brut)} m² bruts − ${fmt(M.murs.ouvertures)} m² d'ouvertures − ${fmt(M.murs.beton)} m² de béton armé), soit environ ${M.murs.blocs} ${M.murs.nomBloc}. Béton armé : ${fmt(M.beton.total, 2)} m³. Acier : ≈ ${fcfa(M.acier)} kg.`,
    apres: "Ratios courants (blocs, aciers, pertes) à confirmer par l'entreprise. Le métré ne remplace pas un métré d'exécution établi sur plans d'exécution.",
    nomCsv: "Métré",
  });
}

export function plancheDevis(ctx: Contexte): Brouillon[] {
  const D = ctx.devis;
  const E = D.prix;
  const lignes: string[][] = [["Désignation", "Unité", "Quantité", "P.U. (FCFA)", "Montant (FCFA)", "Source du prix · date"]];
  const sourceCourte = (l: (typeof D.lignes)[number]) => {
    let s = `${l.exemple ? "Exemple non vérifié" : l.source}${l.ville ? ` (${l.ville})` : ""}`;
    const d = l.datePrix ? dateFr(l.datePrix) : "date inconnue";
    while (s.length > 4 && largeurTexte(`${s} · ${d}`, 2.0) > 54) s = s.slice(0, -2).trimEnd() + "…";
    return `${s} · ${d}`;
  };
  for (const lot of ORDRE_LOTS) {
    const ls = D.lignes.filter((l) => l.lot === lot);
    if (!ls.length) continue;
    lignes.push([`LOT ${NOMS_LOTS[lot].toUpperCase()}`, "", "", "", "", ""]);
    for (const l of ls) lignes.push([l.designation, l.unite, fmt(l.quantite, l.unite === "u" ? 0 : 2), `${fcfa(l.prixUnitaire)}${l.modifie ? " *" : ""}`, fcfa(l.montant), sourceCourte(l)]);
    lignes.push([`Sous-total ${NOMS_LOTS[lot]}`, "", "", "", fcfa(D.sousTotaux.find((s) => s.lot === lot)?.montant ?? 0), ""]);
  }
  lignes.push(["TOTAL DES LOTS (hors taxes)", "", "", "", fcfa(D.total), ""]);
  lignes.push(["Imprévus (10 %)", "", "", "", fcfa(D.imprevus), ""]);
  lignes.push(["TOTAL GÉNÉRAL ESTIMÉ (hors taxes)", "", "", "", fcfa(D.totalGeneral), ""]);
  const recap = D.sousTotaux.map((s) => `${s.nom} : ${fcfa(s.montant)}`).join(" · ");
  const periode = E.debut ? (E.debut === E.fin ? `Prix relevés le ${dateFr(E.debut)}` : `Prix relevés entre le ${dateFr(E.debut)} et le ${dateFr(E.fin)}`) : "Dates de relevé des prix inconnues";
  const entete = `Devis du ${dateFr(D.date)}, indice ${D.indice}, valable ${D.validiteMois} mois (jusqu'au ${dateFr(D.finValidite)}). ${periode}. Sources : ${E.sources.join(" ; ") || "—"}.`;
  const alertes = E.alertes.length ? ` ALERTE : ${E.alertes.join(" ")}` : "";
  return pagesTableau(ctx, {
    id: "devis",
    titre: "Devis estimatif",
    indicatif: true,
    largeurs: [104, 13, 19, 24, 28, 60],
    lignes,
    alignement: ["g", "c", "d", "d", "d", "g"],
    gras: (r) => /^(LOT |Sous-total|TOTAL|Imprévus)/.test(r[0]),
    avant: entete + alertes + " * = prix modifié pour ce projet (page « Bordereau des prix » de l'onglet Dossier).",
    apres: `Récapitulatif par lot (FCFA) — ${recap}. Estimation indicative hors taxes, hors honoraires, hors branchements des concessionnaires et hors aménagements extérieurs.`,
    nomCsv: "Devis",
  });
}

// ============================================================================
// Notice descriptive
// ============================================================================

export function plancheNotice(ctx: Contexte): Brouillon[] {
  const pages: Brouillon[] = [];
  const lignes: { t: string; titre: boolean }[] = [];
  const h = 2.4;
  let pg = pageSimple(ctx, { id: "notice", titre: "Notice descriptive", categorie: "documents", indicatif: false });
  const cols = pg.zone.w > 300 ? 2 : 1;
  const wc = (pg.zone.w - (cols - 1) * 10) / cols;
  for (const brut of ctx.notice.split("\n")) {
    const titre = /^#+\s/.test(brut);
    const t = brut.replace(/^#+\s*/, "");
    if (!t.trim()) {
      lignes.push({ t: "", titre: false });
      continue;
    }
    for (const l of couperTexte(t, wc, titre ? h * 1.15 : h)) lignes.push({ t: l, titre });
  }
  let col = 0, y = pg.zone.y + 2, n = 1;
  for (const l of lignes) {
    const il = l.titre ? h * 2.2 : h * 1.5;
    if (y + il > pg.zone.y + pg.zone.h) {
      col++;
      y = pg.zone.y + 2;
      if (col >= cols) {
        pages.push(pg.brouillon);
        n++;
        pg = pageSimple(ctx, { id: `notice-${n}`, titre: `Notice descriptive (suite ${n})`, categorie: "documents", indicatif: false });
        col = 0;
      }
    }
    if (!l.t && y === pg.zone.y + 2) continue;
    const x = pg.zone.x + col * (wc + 10);
    pg.f.texteP(x, y + (l.titre ? h * 1.6 : h), l.t, l.titre ? h * 1.15 : h, { gras: l.titre });
    y += il;
  }
  pages.push(pg.brouillon);
  pages[0].tableaux.push({ nom: "Notice descriptive", lignes: ctx.notice.split("\n").map((l) => [l]) });
  return pages;
}

// ============================================================================
// Normes, hypothèses et limites (V1.7)
// ============================================================================

/** Planche « Normes, hypothèses et limites » : hypothèses du projet, règles appliquées avec leurs sources, mention finale */
export function plancheNormes(ctx: Contexte): Brouillon[] {
  const { a, st, toit } = ctx;
  const T = a.terrain as typeof a.terrain & { ville?: string; pays?: string };
  const sondage = pageSimple(ctx, { id: "normes", titre: "Normes, hypothèses et limites", categorie: "documents", indicatif: true });
  const W = Math.min(390, sondage.zone.w);
  const largeurs = [0.15, 0.4, 0.3, 0.15].map((k) => Math.floor(W * k));
  const h = 2.0;
  const lignes: string[][] = [["Domaine / règle", "Valeur ou formule appliquée", "Référence (dont la règle s'inspire)", "Conformité"]];
  const ajouter = (cells: string[]) => {
    // texte coupé à la largeur de chaque colonne : une règle peut occuper plusieurs lignes du tableau
    const morceaux = cells.map((c, i) => couperTexte(c, largeurs[i] - 3, h));
    const n = Math.max(...morceaux.map((m) => m.length));
    for (let k = 0; k < n; k++) lignes.push(morceaux.map((m) => m[k] ?? ""));
  };
  // hypothèses du projet
  lignes.push(["HYPOTHÈSES DU PROJET", "", "", ""]);
  const etude = a.projet.etudeSol;
  ajouter(["Sol", `${etude?.typeSol ? `type « ${etude.typeSol} », ` : ""}contrainte admissible retenue ${fmt(st.sigma / 100, 2)} bar (${st.sourceSigma}) ; fond de fouille à ${fmt(st.profondeur)} m sous le terrain naturel${etude?.nappe ? ` ; nappe à ${fmt(etude.nappe)} m` : ""}`, "Étude de sol du projet si saisie", etude?.contrainteAdmissible ? "Donnée du projet" : NOMS_CONFORMITE.indicative]);
  for (const hyp of st.hypotheses.filter((x) => !/^(Contrainte admissible|Fond de fouille)/.test(x))) ajouter(["Charges et structure", hyp, "Voir règles ci-dessous", NOMS_CONFORMITE.simplifiee]);
  ajouter(["Matériaux", `béton ${st.beton} ; ${ctx.metre.murs.nomBloc || "maçonnerie de blocs"} ; ${libelleToitureCourt(toit)}`, "Choix du projet", "Donnée du projet"]);
  ajouter(["Zone", [T.ville, T.pays].filter(Boolean).join(", ") || "non renseignée (onglet Dossier → Terrain)", "—", "—"]);
  ajouter(["Altimétrie", `±0,00 = sol fini du rez-de-chaussée ; terrain naturel à ${fmt(a.alti.tn)} m ; HSP ${fmt(a.alti.hsp)} m`, "Règles « Niveaux » du projet", NOMS_CONFORMITE.indicative]);
  // V1.8 : règles d'implantation utilisées et leur provenance (projet sur une parcelle)
  if (surParcelle(a.projet)) {
    lignes.push(["RÈGLES D'IMPLANTATION (PARCELLE)", "", "", ""]);
    const R = regles(a.projet);
    for (const r of REGLES_IMPLANTATION) {
      const saisie = a.projet.regles?.[r.cle] !== undefined;
      const v = valeurRegle(R, r.cle);
      const valeur = r.unite === "" ? (v >= 0.5 ? "oui" : "non") : `${fmt(v, r.unite === "%" ? 0 : 2)} ${r.unite}`;
      ajouter([r.nom, valeur, saisie ? "Saisie par l'utilisateur (règles de la commune ou du lotissement)" : `Valeur par défaut — ${MENTION_DEFAUT_IMPLANTATION.replace(/^Valeurs par défaut — /, "")}`, saisie ? "Donnée du projet" : NOMS_CONFORMITE.indicative]);
    }
    const bi = bilanImplantation(a.projet);
    if (bi) ajouter(["Contrôles d'implantation", `${bi.problemes.filter((p) => p.gravite === "erreur").length} erreur(s), ${bi.problemes.filter((p) => p.gravite === "avertissement").length} avertissement(s) ; CES ${fmt(bi.ces, 1)} % ; parcelle ${fmt(bi.parcelle.surface, 0)} m²`, "Rapport de vérification du projet", T.implantationVerifiee ? "Parcelle vérifiée par un géomètre" : "Parcelle non vérifiée par un géomètre"]);
  }
  // règles appliquées
  let domaine = "";
  for (const r of inventaireNormes(a.projet)) {
    if (r.domaine !== domaine) {
      domaine = r.domaine;
      lignes.push([domaine.toUpperCase(), "", "", ""]);
    }
    ajouter([r.regle, r.valeur + (r.limite ? ` — limite : ${r.limite}` : ""), r.references.join(" ; "), NOMS_CONFORMITE[r.conformite]]);
  }
  return pagesTableau(ctx, {
    id: "normes",
    titre: "Normes, hypothèses et limites",
    indicatif: true,
    largeurs,
    lignes,
    alignement: ["g", "g", "g", "g"],
    gras: (r) => r[1] === "" && r[2] === "" && r[3] === "" && r[0] === r[0].toUpperCase() && r[0].length > 2,
    avant: `${MENTION_REFERENCES} Ossature annonce ici uniquement les règles que le logiciel applique réellement. « Appliquée » : règle appliquée telle quelle ; « Simplifiée » : appliquée de façon simplifiée ; « Valeur par défaut indicative » : à confirmer. ${MENTION_NOTE_DE_CALCUL}`,
    apres: MENTION_NOTE_DE_CALCUL,
    nomCsv: "Normes et hypothèses",
  });
}

const NOMS_CONFORMITE = NIVEAUX_CONFORMITE;
/** Surface du terrain : celle de la vraie parcelle (V1.8), sinon le rectangle saisi */
const surfaceTerrain = (ctx: Contexte) => (surParcelle(ctx.a.projet) ? parcellePlan(ctx.a.projet).surface : ctx.a.terrain.largeur * ctx.a.terrain.profondeur);
function libelleToitureCourt(t: Contexte["toit"]): string {
  return t.type === "terrasse" ? "toiture-terrasse en béton armé" : `toiture ${t.type.replace("-", " ")}, pente ${Math.round(t.pente * 100)} %`;
}

// ============================================================================
// Fiche de suivi (V1.7) : versions, vérifications, prix, visas, journal
// ============================================================================

/** Fiche de suivi, en tête du dossier : historique des indices, vérification, dates des prix, visas et journal */
export function plancheSuivi(ctx: Contexte): Brouillon {
  const { a, devis } = ctx;
  const d = a.reglages;
  const pg = pageSimple(ctx, { id: "suivi", titre: "Fiche de suivi du projet", categorie: "documents", indicatif: false });
  const { f, zone } = pg;
  let y = zone.y + 2;
  f.texteP(zone.x, y + 4, `${ctx.infos.projet} — indice en cours ${d.indice || "A"}, dossier du ${ctx.infos.date}`, 3.2, { gras: true });
  y += 9;
  // projet créé à partir d'un plan importé (V1.11)
  const o = a.projet.origine;
  if (o) {
    const genre = o.source === "dxf" ? "DXF" : o.source === "pdf" ? "PDF" : "image";
    y += blocTexte(f, zone.x, y, Math.min(zone.w, 390), `Projet créé à partir du plan « ${o.fichier} » (${genre}) importé le ${dateFr(o.date.slice(0, 10))}${o.detail ? ` : ${o.detail}` : ""}.`, 2.2) + 3;
  }
  // 1. historique des versions (versions figées + version en cours)
  const enCours = resumeVerification(a.projet);
  const periode = (debut: string, fin: string) => (debut ? (debut === fin ? dateFr(debut) : `${dateFr(debut)} → ${dateFr(fin)}`) : "—");
  const lignes: string[][] = [["Indice", "Date", "Description", "Auteur", "Vérification", "Prix relevés"]];
  const W = Math.min(zone.w, 390);
  const lg = [0.07, 0.11, 0.36, 0.14, 0.17, 0.15].map((k) => Math.floor(W * k));
  const ligne = (cells: string[]) => {
    const m = cells.map((c, i) => couperTexte(c, lg[i] - 3, 2.1));
    const n = Math.max(...m.map((x) => x.length));
    for (let k = 0; k < n; k++) lignes.push(m.map((x) => x[k] ?? ""));
  };
  const dateHeure = (iso: string) => (iso.length >= 10 ? `${dateFr(iso.slice(0, 10))}${iso.length >= 16 ? " " + iso.slice(11, 16) : ""}` : iso);
  for (const v of d.versions) ligne([v.indice, dateHeure(v.date), v.description, v.auteur || "—", v.verification?.resume ?? "—", v.prix ? periode(v.prix.debut, v.prix.fin) + (v.prix.exemples ? ` (${v.prix.exemples} d'exemple)` : "") : "—"]);
  ligne([`${d.indice || "A"} (en cours)`, ctx.infos.date, d.versions.length ? `Modifications depuis l'indice ${d.versions.at(-1)!.indice} : ${modificationsCourantes(a.projet).length} élément(s), repérés sur les plans` : "Première version du dossier", d.auteur || "—", enCours.resume, periode(devis.prix.debut, devis.prix.fin) + (devis.prix.exemples.length ? ` (${devis.prix.exemples.length} d'exemple)` : "")]);
  const ht = f.tableauP(zone.x, y, lg, lignes, { titre: "Historique des versions", h: 2.1, alignement: ["g", "g", "g", "g", "g", "g"] });
  pg.brouillon.tableaux.push({ nom: "Versions", lignes });
  y += ht + 8;
  // 2. prix
  const E = devis.prix;
  y += blocTexte(f, zone.x, y, W, `Prix du devis : ${E.debut ? `relevés entre le ${dateFr(E.debut)} et le ${dateFr(E.fin)}` : "dates inconnues"}. Sources : ${E.sources.join(" ; ") || "—"}. Devis du ${dateFr(devis.date)}, valable ${devis.validiteMois} mois (jusqu'au ${dateFr(devis.finValidite)}).`, 2.2) + 2;
  if (E.alertes.length) y += blocTexte(f, zone.x, y, W, "ALERTE : " + E.alertes.join(" "), 2.2, { gras: true, col: "#b3261e" }) + 2;
  y += 4;
  // 3. visas (nom, qualité, date, signature)
  const visas: [string, { nom: string; qualite: string; date: string }][] = [["Architecte", d.visas.architecte], ["Ingénieur", d.visas.ingenieur], ["Client (maître d'ouvrage)", d.visas.client]];
  const wv = (W - 2 * 6) / 3, hv = 42;
  f.texteP(zone.x, y, "Validé par", 2.6, { gras: true });
  y += 3;
  visas.forEach(([qui, v], i) => {
    const x = zone.x + i * (wv + 6);
    f.rectP(x, y, wv, hv, "cartouche", EP.fin);
    f.texteP(x + 2, y + 5, qui.toUpperCase(), 2.2, { gras: true });
    const champs: [string, string][] = [["Nom", v.nom], ["Qualité", v.qualite || (i === 2 ? "Maître d'ouvrage" : "")], ["Date", v.date ? dateFr(v.date) : ""]];
    champs.forEach(([k, val], j) => {
      f.texteP(x + 2, y + 11 + j * 6, `${k} :`, 2.0, { col: "#5f6b76" });
      f.texteP(x + 20, y + 11 + j * 6, val || "", 2.0);
      f.ligneP(x + 19, y + 12 + j * 6, x + wv - 3, y + 12 + j * 6, "cartouche", EP.tresFin, "pointilles");
    });
    f.texteP(x + 2, y + 31, "Signature :", 2.0, { col: "#5f6b76" });
  });
  y += hv + 8;
  // 4. journal des actions importantes (les plus récentes)
  const journal = (a.projet.journal ?? []).slice(-Math.max(3, Math.floor((zone.y + zone.h - y - 10) / 4.4) - 1)).reverse();
  if (journal.length && y < zone.y + zone.h - 20) {
    const lj = [["Date et heure", "Action"], ...journal.map((e) => [dateHeure(e.date), e.action.length > 150 ? e.action.slice(0, 148) + "…" : e.action])];
    f.tableauP(zone.x, y, [36, Math.min(W - 36, 300)], lj, { titre: "Journal des actions importantes (les plus récentes)", h: 2.0, alignement: ["g", "g"] });
    pg.brouillon.tableaux.push({ nom: "Journal", lignes: [["Date et heure", "Action"], ...(a.projet.journal ?? []).map((e) => [dateHeure(e.date), e.action])] });
  }
  return pg.brouillon;
}
