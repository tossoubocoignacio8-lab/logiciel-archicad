/**
 * planches-docs.ts — INDEX, PERSPECTIVES, TABLEAUX, MÉTRÉ, DEVIS ET NOTICE
 */

import { EP, fcfa, fmt, largeurTexte } from "./dessin";
import { NOMS_CATEGORIES, texteEchelle, type Categorie, type Format } from "./planche";
import { NOMS_LOTS, ORDRE_LOTS } from "./metre";
import { blocTexte, couperTexte, pageSimple, type Brouillon, type Contexte } from "./contexte";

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
    ["Surface du terrain", `${fmt(ctx.a.terrain.largeur * ctx.a.terrain.profondeur, 0)} m²`],
    ["Coefficient d'emprise au sol", `${fmt((S.emprise / (ctx.a.terrain.largeur * ctx.a.terrain.profondeur)) * 100, 1)} %`],
    ["Pièces principales", String(ctx.a.nbPiecesPrincipales)],
    ["Occupants prévus", String(ctx.a.occupants)],
  ];
  if (zone.w > 290) f.tableauP(x, zone.y + 2, [60, 40], autres, { titre: "Indicateurs", h: 2.2 });
  blocTexte(
    f,
    zone.w > 290 ? x : zone.x,
    zone.w > 290 ? zone.y + 50 : zone.y + ht + 8,
    zone.w > 290 ? zone.w - 200 : zone.w,
    "Surface habitable : surface de plancher des pièces de vie mesurée entre les faces intérieures des murs (hors garage, terrasse, parties de moins de 1,80 m de hauteur). Surface de plancher : surface close et couverte mesurée au nu intérieur des façades, murs intérieurs compris. Les valeurs sont calculées à partir du modèle et arrondies au centimètre carré près ; elles doivent être confirmées par un relevé.",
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
  const lignes: string[][] = [["Désignation", "Unité", "Quantité", "P.U. (FCFA)", "Montant (FCFA)"]];
  for (const lot of ORDRE_LOTS) {
    const ls = D.lignes.filter((l) => l.lot === lot);
    if (!ls.length) continue;
    lignes.push([`LOT ${NOMS_LOTS[lot].toUpperCase()}`, "", "", "", ""]);
    for (const l of ls) lignes.push([l.designation, l.unite, fmt(l.quantite, l.unite === "u" ? 0 : 2), `${fcfa(l.prixUnitaire)}${l.modifie ? " *" : ""}`, fcfa(l.montant)]);
    lignes.push([`Sous-total ${NOMS_LOTS[lot]}`, "", "", "", fcfa(D.sousTotaux.find((s) => s.lot === lot)?.montant ?? 0)]);
  }
  lignes.push(["TOTAL DES LOTS (hors taxes)", "", "", "", fcfa(D.total)]);
  lignes.push(["Imprévus (10 %)", "", "", "", fcfa(D.imprevus)]);
  lignes.push(["TOTAL GÉNÉRAL ESTIMÉ (hors taxes)", "", "", "", fcfa(D.totalGeneral)]);
  const recap = D.sousTotaux.map((s) => `${s.nom} : ${fcfa(s.montant)}`).join(" · ");
  return pagesTableau(ctx, {
    id: "devis",
    titre: "Devis estimatif",
    indicatif: true,
    largeurs: [118, 14, 20, 26, 30],
    lignes,
    alignement: ["g", "c", "d", "d", "d"],
    gras: (r) => /^(LOT |Sous-total|TOTAL|Imprévus)/.test(r[0]),
    avant: "PRIX UNITAIRES PAR DÉFAUT, PRUDENTS, À METTRE À JOUR avec les prix du marché local (fichier catalogue/prix.json ou onglet Dossier → Prix). * = prix modifié pour ce projet.",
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
