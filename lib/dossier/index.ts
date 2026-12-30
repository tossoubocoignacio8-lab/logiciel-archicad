/**
 * dossier/index.ts — GÉNÉRATION DU DOSSIER COMPLET DE PLANS
 * =========================================================
 *
 * PRINCIPE : l'IA a produit le programme, l'utilisateur a validé le modèle de bâtiment.
 * Toutes les planches sont ensuite calculées EN CODE à partir de ce modèle unique
 * (aucun appel à l'IA : gratuit et illimité). Une modification du modèle → on régénère, tout suit.
 *
 * La génération est découpée en étapes courtes : la version asynchrone rend la main au navigateur
 * entre deux planches (indicateur de progression, interface fluide même sur un petit processeur).
 */

import type { Projet } from "../modele/schema";
import { analyser, type Analyse } from "./analyse";
import { calculerToiture } from "./toiture";
import { calculerStructure } from "./structure";
import { calculerAssainissement, calculerElectricite, calculerPlomberie } from "./reseaux";
import { calculerDevis, calculerMetre } from "./metre";
import { dateIso } from "../prix";
import { dateDuJour, habiller, type Categorie, type Planche } from "./planche";
import type { Brouillon, Contexte, Images } from "./contexte";
import { coupesAutomatiques, type LigneCoupe } from "./elevation";
import { plancheCoupe, plancheFacade, plancheImplantation, plancheMasse, plancheNiveau, plancheSituation, plancheToiture } from "./planches-archi";
import { plancheAssainissement, plancheElectricite, plancheFondations, plancheMenuiseries, plancheDetails, plancheRevetements, plancheStructure, planchePlomberie } from "./planches-tech";
import { plancheDevis, plancheIndex, plancheMetre, plancheNormes, plancheNotice, plancheSuivi, planchePerspectives, plancheSurfaces } from "./planches-docs";
import { noticeParDefaut } from "./notice";
import { desenchevetrer, verifierDossier, type Probleme } from "./verification";

/** Les pièces du dossier que l'utilisateur peut cocher (toutes cochées par défaut) */
export const PIECES_DOSSIER: { id: string; titre: string; categorie: Categorie }[] = [
  { id: "suivi", titre: "Fiche de suivi (versions, visas, journal)", categorie: "documents" },
  { id: "situation", titre: "Plan de situation", categorie: "architecture" },
  { id: "masse", titre: "Plan de masse", categorie: "architecture" },
  { id: "implantation", titre: "Plan d'implantation", categorie: "architecture" },
  { id: "niveaux-50", titre: "Plans de niveaux cotés au 1/50 (non meublés)", categorie: "architecture" },
  { id: "niveaux-50-meubles", titre: "Plans de niveaux au 1/50 (meublés)", categorie: "architecture" },
  { id: "niveaux-100", titre: "Plans de niveaux au 1/100 (non meublés)", categorie: "architecture" },
  { id: "niveaux-100-meubles", titre: "Plans de niveaux au 1/100 (meublés)", categorie: "architecture" },
  { id: "toiture", titre: "Plan de toiture", categorie: "architecture" },
  { id: "facades", titre: "Façades Nord, Sud, Est et Ouest", categorie: "architecture" },
  { id: "coupes", titre: "Coupes (longitudinale, transversale et tracées)", categorie: "architecture" },
  { id: "fondations", titre: "Plan de fondations", categorie: "technique" },
  { id: "structure", titre: "Plan de structure", categorie: "technique" },
  { id: "electricite", titre: "Plan électrique", categorie: "technique" },
  { id: "plomberie", titre: "Plan de plomberie", categorie: "technique" },
  { id: "assainissement", titre: "Plan d'assainissement", categorie: "technique" },
  { id: "revetements", titre: "Plan des revêtements", categorie: "finition" },
  { id: "menuiseries", titre: "Plan et tableau des menuiseries", categorie: "finition" },
  { id: "details", titre: "Détails constructifs types", categorie: "finition" },
  { id: "perspectives", titre: "Perspectives 3D", categorie: "documents" },
  { id: "surfaces", titre: "Tableau des surfaces", categorie: "documents" },
  { id: "metre", titre: "Métré quantitatif", categorie: "documents" },
  { id: "devis", titre: "Devis estimatif (FCFA)", categorie: "documents" },
  { id: "notice", titre: "Notice descriptive", categorie: "documents" },
  { id: "normes", titre: "Normes, hypothèses et limites", categorie: "documents" },
];

export type OptionsDossier = {
  exclues?: string[]; // pièces décochées (sinon celles du projet)
  images?: Images | null; // perspectives rendues par la vue 3D (navigateur)
  coupesUtilisateur?: LigneCoupe[]; // coupes tracées dans l'éditeur
  progression?: (etape: string, fraction: number) => void;
  date?: string;
};

export type Dossier = {
  planches: Planche[];
  problemes: Probleme[];
  contexte: Contexte;
  date: string;
  dureeMs: number;
};

const PREFIXES: Record<Categorie, string> = { garde: "", architecture: "A", technique: "T", finition: "F", documents: "D" };

/** Calculs communs (analyse, toiture, structure, réseaux, métré, devis) */
export function preparer(projet: Projet, o: OptionsDossier = {}): Contexte {
  const a: Analyse = analyser(projet);
  const toit = calculerToiture(a);
  const st = calculerStructure(a, toit);
  const elec = calculerElectricite(a);
  const plomb = calculerPlomberie(a);
  const ass = calculerAssainissement(a, plomb);
  const metre = calculerMetre(a, st, toit, elec, plomb, ass);
  const date = o.date ?? dateDuJour();
  const devis = calculerDevis(metre, a.reglages.prix, { sources: a.reglages.sourcesPrix, dateIso: dateIso(date) ?? undefined, alerteMois: a.reglages.alertePrixMois, validiteMois: a.reglages.devisValiditeMois, indice: a.reglages.indice || "A" });
  const coupes = [...coupesAutomatiques(a)];
  const utilisateur = [...(o.coupesUtilisateur ?? []), ...a.reglages.coupes.map((c) => ({ ...c, auto: false }))];
  const lettres = "CDEFGH";
  utilisateur.slice(0, 6).forEach((c, i) => coupes.push({ ...c, nom: c.nom && !"AB".includes(c.nom) && c.nom.length <= 2 ? c.nom : lettres[i], auto: false }));
  const r = a.reglages;
  const ctx: Contexte = {
    a,
    toit,
    st,
    elec,
    plomb,
    ass,
    metre,
    devis,
    coupes,
    infos: {
      projet: projet.nom,
      maitreOuvrage: r.maitreOuvrage || "à compléter",
      adresse: r.adresseChantier || [a.terrain.adresse, a.terrain.ville].filter(Boolean).join(", ") || "à compléter",
      auteur: r.auteur || "à compléter",
      indice: r.indice || "A",
      date,
    },
    format: r.format,
    orientation: r.orientation,
    images: o.images ?? null,
    notice: r.notice?.trim() ? r.notice : "",
  };
  if (!ctx.notice) ctx.notice = noticeParDefaut(ctx);
  return ctx;
}

/** Les étapes de génération (une ou plusieurs planches chacune) */
function etapes(ctx: Contexte, exclues: Set<string>): { nom: string; faire: () => Brouillon[] }[] {
  const res: { nom: string; faire: () => Brouillon[] }[] = [];
  const garde = (id: string, nom: string, faire: () => Brouillon[]) => {
    if (!exclues.has(id)) res.push({ nom, faire });
  };
  garde("suivi", "Fiche de suivi", () => [plancheSuivi(ctx)]);
  garde("situation", "Plan de situation", () => [plancheSituation(ctx)]);
  garde("masse", "Plan de masse", () => [plancheMasse(ctx)]);
  garde("implantation", "Plan d'implantation", () => [plancheImplantation(ctx)]);
  for (const n of ctx.a.niveaux) {
    garde("niveaux-50", `Plan ${n.nom} au 1/50`, () => [plancheNiveau(ctx, n.id, 50, false)]);
    garde("niveaux-50-meubles", `Plan ${n.nom} meublé au 1/50`, () => [plancheNiveau(ctx, n.id, 50, true)]);
    garde("niveaux-100", `Plan ${n.nom} au 1/100`, () => [plancheNiveau(ctx, n.id, 100, false)]);
    garde("niveaux-100-meubles", `Plan ${n.nom} meublé au 1/100`, () => [plancheNiveau(ctx, n.id, 100, true)]);
  }
  garde("toiture", "Plan de toiture", () => [plancheToiture(ctx)]);
  for (const o of ["nord", "sud", "est", "ouest"] as const) garde("facades", `Façade ${o}`, () => [plancheFacade(ctx, o)]);
  for (const c of ctx.coupes) garde("coupes", `Coupe ${c.nom}`, () => [plancheCoupe(ctx, c)]);
  garde("fondations", "Plan de fondations", () => [plancheFondations(ctx)]);
  garde("structure", "Plan de structure", () => [plancheStructure(ctx)]);
  // un plan électrique par niveau (luminaires du projet compris)
  garde("electricite", "Plan électrique", () => ctx.a.niveaux.filter((n) => n.id === ctx.a.niveau0.id || ctx.a.projet.pieces.some((p) => p.niveauId === n.id)).map((n) => plancheElectricite(ctx, n.id)));
  garde("plomberie", "Plan de plomberie", () => [planchePlomberie(ctx)]);
  garde("assainissement", "Plan d'assainissement", () => [plancheAssainissement(ctx)]);
  garde("revetements", "Plan des revêtements", () => [plancheRevetements(ctx)]);
  garde("menuiseries", "Menuiseries", () => plancheMenuiseries(ctx));
  garde("details", "Détails constructifs", () => [plancheDetails(ctx)]);
  garde("perspectives", "Perspectives", () => [planchePerspectives(ctx)]);
  garde("surfaces", "Tableau des surfaces", () => [plancheSurfaces(ctx)]);
  garde("metre", "Métré", () => plancheMetre(ctx));
  garde("devis", "Devis estimatif", () => plancheDevis(ctx));
  garde("notice", "Notice descriptive", () => plancheNotice(ctx));
  garde("normes", "Normes, hypothèses et limites", () => plancheNormes(ctx));
  return res;
}

/** Numérotation, page d'index, décalages d'étiquettes, cadre et cartouche */
function finaliser(ctx: Contexte, brouillons: Brouillon[]): Planche[] {
  const compteurs: Record<string, number> = {};
  const numeros = brouillons.map((b) => {
    const p = PREFIXES[b.categorie];
    compteurs[p] = (compteurs[p] ?? 0) + 1;
    return `${p}${String(compteurs[p]).padStart(2, "0")}`;
  });
  const index = plancheIndex(ctx, brouillons.map((b, i) => ({ numero: numeros[i], titre: b.titre, echelle: b.echelle, format: b.format, categorie: b.categorie })));
  const tous = [index, ...brouillons];
  const nums = ["00", ...numeros];
  // les planches techniques et indicatives renvoient à la planche « Normes, hypothèses et limites »
  const iNormes = brouillons.findIndex((b) => b.id === "normes");
  const renvoi = iNormes >= 0 ? numeros[iNormes] : undefined;
  const total = tous.length;
  const dec = ctx.a.reglages.decalages;
  return tous.map((b, i) => {
    // placement automatique des étiquettes qui se chevauchent, puis déplacements de l'utilisateur
    desenchevetrer(b.f.prims);
    for (const p of b.f.prims) {
      if (p.t === "txt" && p.id && dec[p.id]) {
        p.x += dec[p.id].dx;
        p.y += dec[p.id].dy;
      }
    }
    const { f, ...reste } = b;
    const planche: Planche = { ...reste, numero: nums[i], prims: [] };
    habiller(f, planche, ctx.infos, i + 1, total, b.indicatif && b.id !== "normes" && !b.id.startsWith("normes-") ? renvoi : undefined);
    planche.prims = f.prims;
    return planche;
  });
}

/** Génération complète (synchrone : tests, serveur) */
export function genererDossier(projet: Projet, o: OptionsDossier = {}): Dossier {
  const t0 = Date.now();
  const ctx = preparer(projet, o);
  const exclues = new Set(o.exclues ?? ctx.a.reglages.exclues);
  const brouillons: Brouillon[] = [];
  for (const e of etapes(ctx, exclues)) brouillons.push(...e.faire());
  const planches = finaliser(ctx, brouillons);
  return { planches, problemes: verifierDossier(planches), contexte: ctx, date: ctx.infos.date, dureeMs: Date.now() - t0 };
}

/** Génération par étapes (navigateur) : rend la main entre deux planches */
export async function genererDossierProgressif(projet: Projet, o: OptionsDossier = {}): Promise<Dossier> {
  const t0 = Date.now();
  const pause = () => new Promise<void>((r) => setTimeout(r, 0));
  o.progression?.("Analyse du modèle", 0);
  await pause();
  const ctx = preparer(projet, o);
  const exclues = new Set(o.exclues ?? ctx.a.reglages.exclues);
  const liste = etapes(ctx, exclues);
  const brouillons: Brouillon[] = [];
  for (let i = 0; i < liste.length; i++) {
    o.progression?.(liste[i].nom, (i + 1) / (liste.length + 2));
    await pause();
    brouillons.push(...liste[i].faire());
  }
  o.progression?.("Mise en page et vérification", (liste.length + 1) / (liste.length + 2));
  await pause();
  const planches = finaliser(ctx, brouillons);
  const problemes = verifierDossier(planches);
  o.progression?.("Terminé", 1);
  return { planches, problemes, contexte: ctx, date: ctx.infos.date, dureeMs: Date.now() - t0 };
}

export type { Planche, Probleme, Images, LigneCoupe };
