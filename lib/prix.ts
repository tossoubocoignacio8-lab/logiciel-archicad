/**
 * prix.ts — BORDEREAU DES PRIX : valeur, unité, source, ville et date de relevé
 * =============================================================================
 *
 * Chaque prix unitaire du devis porte : sa valeur en FCFA, son unité, sa source, la ville et la date du relevé.
 *   - prix du catalogue sans source (catalogue/prix.json) : « Prix d'exemple, non vérifiés », datés de la création
 *     du fichier ;
 *   - prix modifiés pour le projet : projet.dossier.prix[code] (valeur) et projet.dossier.sourcesPrix[code]
 *     (source, ville, date), saisis dans la page « Bordereau des prix » ou importés en CSV.
 * Alertes : prix plus anciens que `alertePrixMois` (6 mois par défaut, réglable) et prix d'exemple encore utilisés.
 */

import prixJSON from "../catalogue/prix.json";
import type { Projet } from "./modele/schema";

export type SourcePrix = { source: string; ville: string; date: string }; // date AAAA-MM-JJ
export type PrixUnitaire = { code: string; lot: string; designation: string; unite: string; prix: number; source: string; ville: string; date: string; exemple: boolean; modifie: boolean };

type ElementJSON = { code: string; lot: string; designation: string; unite: string; prix: number; source?: string; ville?: string; date?: string };
const J = prixJSON as unknown as { elements: ElementJSON[]; sourceParDefaut?: string; villeParDefaut?: string; dateCreation?: string };
export const SOURCE_EXEMPLE = J.sourceParDefaut ?? "Prix d'exemple, non vérifiés";
export const DATE_CREATION_PRIX = J.dateCreation ?? "2026-12-19";

type ReglagesPrix = { prix?: Record<string, number>; sourcesPrix?: Record<string, SourcePrix>; alertePrixMois?: number };

/** Bordereau complet : prix du catalogue complétés par les prix et sources du projet */
export function bordereau(d?: ReglagesPrix | null): PrixUnitaire[] {
  const prix = d?.prix ?? {}, sources = d?.sourcesPrix ?? {};
  return J.elements.map((e) => {
    const s = sources[e.code];
    const modifie = prix[e.code] !== undefined;
    const sourceCatalogue = e.source && e.date ? { source: e.source, ville: e.ville ?? "", date: e.date } : null;
    const src = s ?? sourceCatalogue;
    return {
      code: e.code,
      lot: e.lot,
      designation: e.designation,
      unite: e.unite,
      prix: modifie ? prix[e.code] : e.prix,
      source: src?.source || (modifie ? "Prix modifié (source non renseignée)" : SOURCE_EXEMPLE),
      ville: src?.ville ?? J.villeParDefaut ?? "",
      date: src?.date || (modifie ? "" : DATE_CREATION_PRIX),
      exemple: !src && !modifie,
      modifie,
    };
  });
}

/** « 2026-12-19 » → « 19/12/2026 » ; une date vide reste « date inconnue » */
export function dateFr(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso || "date inconnue";
}
/** « 19/12/2026 » ou « 2026-12-19 » → « 2026-12-19 » (null si illisible) */
export function dateIso(s: string): string | null {
  const t = s.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}
/** Âge en mois (décimal) d'une date de relevé à la date de référence */
export function ageMois(iso: string, refIso: string): number {
  const a = Date.parse(iso + "T00:00:00Z"), b = Date.parse(refIso + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Infinity;
  return (b - a) / (1000 * 3600 * 24 * 30.44);
}

export type EtatPrix = { debut: string; fin: string; sources: string[]; anciens: PrixUnitaire[]; exemples: PrixUnitaire[]; sansDate: PrixUnitaire[]; alertes: string[] };

/** Période des relevés, sources citées et alertes pour les prix réellement utilisés */
export function etatPrix(utilises: PrixUnitaire[], refIso: string, seuilMois = 6): EtatPrix {
  const dates = utilises.map((p) => p.date).filter(Boolean).sort();
  const sources = [...new Set(utilises.map((p) => (p.ville ? `${p.source} (${p.ville})` : p.source)))];
  const anciens = utilises.filter((p) => p.date && ageMois(p.date, refIso) > seuilMois);
  const exemples = utilises.filter((p) => p.exemple);
  const sansDate = utilises.filter((p) => !p.date);
  const alertes: string[] = [];
  if (exemples.length) alertes.push(`${exemples.length} prix d'exemple non vérifiés encore utilisés : à remplacer par des prix relevés (page « Bordereau des prix »).`);
  if (anciens.length) alertes.push(`${anciens.length} prix relevés il y a plus de ${seuilMois} mois : à mettre à jour.`);
  if (sansDate.length) alertes.push(`${sansDate.length} prix modifiés sans date ni source.`);
  return { debut: dates[0] ?? "", fin: dates[dates.length - 1] ?? "", sources, anciens, exemples, sansDate, alertes };
}

// ============================================================================
// CSV (séparateur « ; », comme les autres exports du dossier)
// ============================================================================

export const ENTETE_CSV = ["code", "désignation", "unité", "prix (FCFA)", "source", "ville", "date (AAAA-MM-JJ)"];
const champ = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function bordereauCsv(b: PrixUnitaire[]): string {
  return "\ufeff" + [ENTETE_CSV, ...b.map((p) => [p.code, p.designation, p.unite, String(p.prix), p.source, p.ville, p.date])].map((l) => l.map(champ).join(";")).join("\r\n") + "\r\n";
}

function lignesCsv(texte: string): string[][] {
  const res: string[][] = [];
  let l: string[] = [], c = "", q = false;
  const t = texte.replace(/^\ufeff/, "");
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { c += '"'; i++; }
      else if (ch === '"') q = false;
      else c += ch;
    } else if (ch === '"') q = true;
    else if (ch === ";" || ch === ",") {
      // la virgule n'est un séparateur que si le fichier n'a pas de « ; » (export d'un tableur anglais)
      if (ch === "," && t.includes(";")) c += ch;
      else { l.push(c); c = ""; }
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      l.push(c); c = "";
      if (l.some((x) => x.trim())) res.push(l);
      l = [];
    } else c += ch;
  }
  l.push(c);
  if (l.some((x) => x.trim())) res.push(l);
  return res;
}

/**
 * Import d'un bordereau CSV : met à jour les prix et sources du projet pour les codes connus.
 * Colonnes reconnues par leur titre (code, prix, source, ville, date), dans n'importe quel ordre.
 */
export function importerBordereauCsv(texte: string, d?: ReglagesPrix | null): { prix: Record<string, number>; sourcesPrix: Record<string, SourcePrix>; lus: number; erreurs: string[] } {
  const L = lignesCsv(texte);
  const erreurs: string[] = [];
  const prix = { ...(d?.prix ?? {}) }, sourcesPrix = { ...(d?.sourcesPrix ?? {}) };
  if (!L.length) return { prix, sourcesPrix, lus: 0, erreurs: ["Fichier vide."] };
  const t = L[0].map((x) => x.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
  const col = (re: RegExp) => t.findIndex((x) => re.test(x));
  const iCode = col(/^code/), iPrix = col(/^prix|^p\.?u/), iSource = col(/^source/), iVille = col(/^ville/), iDate = col(/^date/);
  if (iCode < 0 || iPrix < 0) return { prix, sourcesPrix, lus: 0, erreurs: ["Colonnes « code » et « prix » introuvables dans la première ligne."] };
  const connus = new Map(J.elements.map((e) => [e.code, e]));
  let lus = 0;
  L.slice(1).forEach((l, k) => {
    const code = (l[iCode] ?? "").trim();
    if (!code) return;
    const e = connus.get(code);
    if (!e) return erreurs.push(`Ligne ${k + 2} : code « ${code} » inconnu (ignoré).`);
    const v = Number((l[iPrix] ?? "").replace(/[\s\u00a0\u202f]/g, "").replace(",", "."));
    if (!Number.isFinite(v) || v < 0) return erreurs.push(`Ligne ${k + 2} : prix « ${l[iPrix] ?? ""} » illisible (ignoré).`);
    const source = iSource >= 0 ? (l[iSource] ?? "").trim().slice(0, 160) : "";
    const ville = iVille >= 0 ? (l[iVille] ?? "").trim().slice(0, 80) : "";
    const brut = iDate >= 0 ? (l[iDate] ?? "").trim() : "";
    const date = brut ? dateIso(brut) : null;
    if (brut && !date) erreurs.push(`Ligne ${k + 2} : date « ${brut} » illisible (format AAAA-MM-JJ ou JJ/MM/AAAA).`);
    // une ligne d'exemple ré-importée telle quelle ne devient pas un prix « relevé »
    if (source === SOURCE_EXEMPLE && v === e.prix) return;
    if (v === e.prix && !source && !date) {
      delete prix[code];
      delete sourcesPrix[code];
    } else {
      prix[code] = v;
      if (source || date || ville) sourcesPrix[code] = { source: source || "Source non renseignée", ville, date: date ?? "" };
    }
    lus++;
  });
  return { prix, sourcesPrix, lus, erreurs };
}

/** Réglages de prix du projet (raccourci) */
export const reglagesPrix = (projet: Pick<Projet, "dossier">): ReglagesPrix => projet.dossier ?? {};

export type ModifPrix = { prix?: string; source?: string; ville?: string; date?: string };

/** Contrôle une saisie du bordereau (avant tout enregistrement) : message d'erreur ou null */
export function erreurSaisiePrix(patch: ModifPrix): string | null {
  if (patch.prix !== undefined) {
    const n = Number(patch.prix.replace(/[\s\u00a0\u202f]/g, "").replace(",", "."));
    if (!patch.prix.trim() || !Number.isFinite(n) || n < 0) return "Prix illisible : saisissez un nombre en FCFA.";
  }
  if (patch.date !== undefined && patch.date.trim() && dateIso(patch.date) === null) return "Date illisible : utilisez le format JJ/MM/AAAA.";
  return null;
}

/**
 * Applique une saisie du bordereau à des réglages de prix (fonction pure, appelée sur l'état COURANT du projet).
 * Une source, une ville ou une date saisie rend le prix « relevé » (il n'est plus un prix d'exemple).
 */
export function modifierPrix(d: ReglagesPrix | null | undefined, code: string, patch: ModifPrix): { prix: Record<string, number>; sourcesPrix: Record<string, SourcePrix> } | null {
  if (erreurSaisiePrix(patch)) return null;
  const p = bordereau(d).find((x) => x.code === code);
  if (!p) return null;
  const prix = { ...(d?.prix ?? {}) };
  const sourcesPrix = { ...(d?.sourcesPrix ?? {}) };
  if (patch.prix !== undefined) prix[code] = Number(patch.prix.replace(/[\s\u00a0\u202f]/g, "").replace(",", "."));
  const s = { ...(sourcesPrix[code] ?? { source: p.exemple ? "" : p.source, ville: p.ville, date: p.exemple ? "" : p.date }) };
  if (patch.source !== undefined) s.source = patch.source.trim().slice(0, 160);
  if (patch.ville !== undefined) s.ville = patch.ville.trim().slice(0, 80);
  if (patch.date !== undefined) s.date = patch.date.trim() ? (dateIso(patch.date) ?? "") : "";
  if (patch.source !== undefined || patch.ville !== undefined || patch.date !== undefined || sourcesPrix[code]) sourcesPrix[code] = s;
  if (prix[code] === undefined && sourcesPrix[code]) prix[code] = p.prix;
  return { prix, sourcesPrix };
}
