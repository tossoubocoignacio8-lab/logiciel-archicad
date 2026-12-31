/**
 * import/projet.ts — DE LA PROPOSITION VALIDÉE AU PROJET OSSATURE (V1.11)
 * ======================================================================
 * Les murs, ouvertures, noms de pièces et meubles gardés par l'utilisateur deviennent un projet normal :
 * murs avec un type du catalogue (épaisseur la plus proche, extérieur ou cloison), portes et fenêtres du
 * catalogue (largeur la plus proche, largeur relevée gardée), pièces retrouvées à partir des axes des murs,
 * dallage sous le bâtiment, puis corrections automatiques et vérification complète, comme un plan dessiné à la
 * main. Le fichier d'origine est noté (origine + journal) et peut rester en calque de fond.
 */

import type { Fond, Mur, Ouverture, Piece, Projet } from "../modele/schema";
import { epaisseurType, materiauStructure, TYPES_MURS, typeFenetre, typePorte } from "../catalogue";
import { projetVide } from "../modele/operations";
import { corrigerPlan } from "../verification/corriger";
import { verifierPlan, type Rapport } from "../verification/verifier";
import { empreinteNiveau } from "../niveaux";
import { journaliser } from "../suivi";
import { dateFr } from "../prix";
import { detecterPieces, dansPolygone, mursExterieurs } from "./pieces";
import type { Proposition, TypeOuverture } from "./murs";

const r2 = (v: number) => Math.round(v * 100) / 100;

const PORTES_INT = ["porte-battante-73", "porte-battante-83", "porte-battante-93", "porte-double-battant-140"];
const PORTES_EXT = ["porte-entree-pleine-90", "porte-entree-pleine-100", "porte-fenetre-2v-140", "porte-garage-sectionnelle-240"];
const FENETRES = ["fenetre-battante-1v-60", "fenetre-battante-1v-80", "fenetre-battante-2v-120", "fenetre-battante-2v-140", "fenetre-coulissante-150-grille", "baie-vitree-240", "baie-vitree-300"];

const plusProche = (ids: string[], largeur: number, lire: (id: string) => { largeur: number } | undefined) =>
  ids.reduce((m, id) => {
    const t = lire(id);
    const tm = lire(m);
    return t && (!tm || Math.abs(t.largeur - largeur) < Math.abs(tm.largeur - largeur)) ? id : m;
  }, ids[0]);

/** Type de mur du catalogue le plus proche de l'épaisseur relevée (murs extérieurs : maçonnés ; intérieurs : cloisons ou murs) */
export function typeMurPour(epaisseur: number, exterieur: boolean): string {
  const candidats = TYPES_MURS.filter((t) => (exterieur ? t.id.startsWith("mur-") : true));
  const pref = (id: string) => (/enduit/.test(id) ? -0.004 : 0) + (/parpaing/.test(id) ? -0.003 : 0); // à égalité : parpaing enduit (le plus courant)
  return candidats.reduce((m, t) => (Math.abs(epaisseurType(t) - epaisseur) + pref(t.id) < Math.abs(epaisseurType(m) - epaisseur) + pref(m.id) ? t : m), candidats[0]).id;
}

/** Nom de pièce lisible depuis un texte du plan (« SÉJOUR 24,5 m² » → « Séjour ») */
export function nomDePiece(t: string): string | null {
  let s = t.replace(/\d+[.,]?\d*\s*(m²|m2|m\b)/gi, "").replace(/\b(s\s*=|surf\.?|sh\s*=|hsp.*)$/i, "").replace(/[_*#]+/g, " ").trim();
  s = s.replace(/\s+\d+[.,]\d+$/, "").replace(/\s+/g, " ").trim(); // surface sans unité (« 12,40 »)
  if (!/[a-zA-ZÀ-ÿ]{2,}/.test(s) || s.length > 40) return null;
  if (/^(n|nord|echelle|échelle|plan|rdc|niveau|cote|coupe|façade|facade)\b/i.test(s) && !/chambre|s[ée]jour/i.test(s)) return null;
  // majuscule au début seulement ; les sigles courts (WC, SDB) restent en capitales
  const mots = s.split(" ").map((m, i) => (/^[A-Z]{2,3}$/.test(m) && /^(WC|SDB|SDE|SAM|DGT|BUR|CH)$/.test(m) ? m : i === 0 ? m.charAt(0).toUpperCase() + m.slice(1).toLowerCase() : m.toLowerCase()));
  return mots.join(" ");
}

function solPour(nom: string): string {
  const n = nom.toLowerCase();
  if (/cuisine|sdb|salle d.eau|salle de bain|douche|wc|toilette|buanderie|cellier/.test(n)) return "sol-carrelage-30x30";
  return "sol-carrelage-45x45";
}

export type ResultatImport = { projet: Projet; rapport: Rapport; avertissements: string[]; corrections: string[]; resume: string };

export type OptionsCreation = {
  nom?: string;
  fichier: string;
  source: "dxf" | "image" | "pdf";
  date?: Date;
  fond?: Omit<Fond, "fichier" | "source" | "date">;
  detail?: string;
  base?: Projet;
};

export function creerProjetImport(prop: Proposition, o: OptionsCreation): ResultatImport {
  const date = o.date ?? new Date();
  const avertissements: string[] = [...prop.avertissements];
  const mursP = prop.murs.filter((m) => m.accepte && Math.hypot(m.b.x - m.a.x, m.b.y - m.a.y) >= 0.2);
  const base = o.base ?? projetVide();
  const niveauId = base.niveaux[0].id;
  // pièces retrouvées par les axes, murs extérieurs
  const axes = mursP.map((m) => ({ id: m.id, a: m.a, b: m.b, epaisseur: m.epaisseur }));
  const trouvees = detecterPieces(axes);
  const ext = mursExterieurs(axes, trouvees);
  const murs: Mur[] = mursP.map((m, i) => {
    const exterieur = m.exterieur ?? ext.has(m.id);
    const typeId = typeMurPour(m.epaisseur, exterieur);
    const t = TYPES_MURS.find((x) => x.id === typeId)!;
    return { id: `mur-${i + 1}`, niveauId, debut: { x: r2(m.a.x), y: r2(m.a.y) }, fin: { x: r2(m.b.x), y: r2(m.b.y) }, epaisseur: r2(Math.max(0.05, m.epaisseur)), hauteur: 2.7, materiau: materiauStructure(t) as Mur["materiau"], typeId };
  });
  const idMur = new Map(mursP.map((m, i) => [m.id, murs[i]]));
  const extMur = new Set(mursP.filter((m) => m.exterieur ?? ext.has(m.id)).map((m) => idMur.get(m.id)!.id));
  // ouvertures
  const portes: Ouverture[] = [];
  const fenetres: Ouverture[] = [];
  let aPreciser = 0;
  for (const op of prop.ouvertures) {
    if (!op.accepte) continue;
    const mur = idMur.get(op.murId);
    if (!mur) continue;
    const L = Math.hypot(mur.fin.x - mur.debut.x, mur.fin.y - mur.debut.y);
    const largeur = Math.min(Math.max(0.4, r2(op.largeur)), L - 0.1);
    if (largeur < 0.4) continue;
    const position = r2(Math.min(Math.max(op.position, largeur / 2 + 0.02), L - largeur / 2 - 0.02));
    const exterieur = extMur.has(mur.id);
    let type: TypeOuverture = op.type;
    if (op.aVerifier) aPreciser++;
    // une rupture « à préciser » : fenêtre sur un mur extérieur, passage (porte) sur une cloison
    if (op.aVerifier && op.source === "rupture du mur") type = exterieur ? "fenetre" : "porte";
    if (type === "porte") {
      const ids = exterieur ? PORTES_EXT : PORTES_INT;
      const typeId = plusProche(ids, largeur, typePorte);
      const t = typePorte(typeId)!;
      portes.push({ id: `porte-${portes.length + 1}`, murId: mur.id, position, largeur, hauteur: Math.min(t.hauteur, 2.6), allege: 0, materiau: t.materiau as Ouverture["materiau"], typeId });
    } else {
      const typeId = plusProche(FENETRES, largeur, typeFenetre);
      const t = typeFenetre(typeId)!;
      const allege = largeur >= 2.3 ? 0 : t.allege;
      fenetres.push({ id: `fenetre-${fenetres.length + 1}`, murId: mur.id, position, largeur, hauteur: Math.min(t.hauteur, 2.6 - allege), allege, materiau: t.materiau as Ouverture["materiau"], typeId });
    }
  }
  if (aPreciser) avertissements.push(`${aPreciser} ouverture(s) sans symbole dans le plan d'origine : fenêtre sur un mur extérieur, passage sur une cloison. À vérifier.`);
  // pièces : noms depuis les textes du plan (ou de l'IA), sinon « Pièce n »
  const etiquettes = prop.etiquettes.filter((e) => e.accepte);
  let n = 0;
  const pieces: Piece[] = trouvees.map((t, i) => {
    const ici = etiquettes.filter((e) => dansPolygone(e.p, t.contour));
    const nom = (ici.length ? ici.map((e) => e.nom).sort((a, b) => b.length - a.length)[0] : null) ?? (t.surface < 3 ? "Dégagement" : `Pièce ${++n}`);
    return { id: `piece-${i + 1}`, niveauId, nom: nom.slice(0, 60), contour: t.contour, materiauSol: solPour(nom) };
  });
  if (!pieces.length && murs.length) avertissements.push("Aucune pièce fermée retrouvée : vérifiez que les murs se rejoignent (angles), ou tracez les pièces avec l'outil Pièce.");
  const sansNom = pieces.filter((p) => /^Pièce \d+$/.test(p.nom)).length;
  if (sansNom) avertissements.push(`${sansNom} pièce(s) sans nom dans le plan d'origine : nommez-les (panneau Propriétés).`);
  // meubles reconnus
  const mobilier = prop.meubles.filter((m) => m.accepte).map((m, i) => ({ id: `meuble-${i + 1}`, niveauId, catalogueId: m.catalogueId, x: r2(m.x), y: r2(m.y), rotation: Math.round(m.rotation) }));

  let projet: Projet = { ...base, nom: o.nom ?? base.nom, murs, portes, fenetres, pieces, mobilier: mobilier as Projet["mobilier"], dalles: [] };
  // dallage sous le bâtiment
  const emp = empreinteNiveau(projet, niveauId)[0];
  if (emp) projet.dalles = [{ id: "dalle-1", niveauId, contour: emp.contour.map((q) => ({ x: r2(q.x), y: r2(q.y) })), epaisseur: 0.2, materiau: "beton" as never, usage: "dallage" }];
  // corrections automatiques (ouvertures trop près d'un angle, recouvrements…), puis vérification complète
  const c = corrigerPlan(projet);
  projet = c.projet;
  const ds = dateFr(date.toISOString().slice(0, 10));
  const detail = o.detail ?? `${murs.length} murs, ${portes.length} portes, ${fenetres.length} fenêtres, ${pieces.length} pièces`;
  projet = { ...projet, origine: { fichier: o.fichier.slice(0, 200), source: o.source, date: date.toISOString().slice(0, 16), detail: detail.slice(0, 400) } };
  if (o.fond) projet.fond = { ...o.fond, fichier: o.fichier.slice(0, 200), source: o.source, date: date.toISOString().slice(0, 16) };
  projet = journaliser(projet, `Projet créé à partir du plan « ${o.fichier.slice(0, 120)} » importé le ${ds} (${o.source === "dxf" ? "DXF" : o.source === "pdf" ? "PDF" : "image"}) : ${detail}`, date);
  const rapport = verifierPlan(projet);
  return { projet, rapport, avertissements, corrections: c.corrections, resume: detail };
}
