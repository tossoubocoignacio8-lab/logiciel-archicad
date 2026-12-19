/**
 * analyse.ts — LECTURE DU MODÈLE POUR LE DOSSIER DE PLANS
 * =======================================================
 *
 * Toutes les planches partent de la même analyse du modèle de bâtiment :
 *   - type de chaque pièce (reconnu d'après son nom), surfaces utiles et surfaces à l'axe ;
 *   - murs extérieurs, murs porteurs, hauteurs ;
 *   - repères des menuiseries (PO1, FE1…) regroupées par type et dimensions ;
 *   - terrain (parcelle) et toiture complétés par des valeurs par défaut ;
 *   - une copie MEUBLÉE du projet (meubles par défaut si le plan n'en a pas) pour les plans meublés,
 *     la plomberie et l'électricité (on y repère les appareils sanitaires et la cuisine).
 *
 * Aucun appel à l'IA : tout est calculé ici, à partir du modèle.
 */

import type { Mur, Niveau, Piece, Point, Projet, ReglagesDossier, Terrain, Toiture } from "../modele/schema";
import { DossierSchema, TerrainSchema, ToitureSchema } from "../modele/schema";
import { longueurMur, ouverturesDuMur, pieceDuCote, pointDansPolygone, surfacePolygone } from "../modele/geometrie";
import { cotesPieces, emprise } from "../vues/mesures";
import { couchesDuMur, trouverMateriau, typeFenetre, typeMur, typePorte } from "../catalogue";
import { meubler } from "../generateur/meubler";
import { meublesParDefaut, typeDePiece, type TypePiece } from "../generateur/programme";

export type TypeLocal = TypePiece | "degagement" | "garage" | "terrasse" | "autre";

const sansAccent = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Type d'une pièce d'après son nom (« Chambre 2 » → chambre, « Dégagement » → degagement) */
export function typeLocal(nom: string): TypeLocal {
  const n = sansAccent(nom);
  if (/degagement|couloir|circulation|palier/.test(n)) return "degagement";
  if (/garage|parking|abri voiture/.test(n)) return "garage";
  if (/terrasse|veranda|balcon|loggia|auvent/.test(n)) return "terrasse";
  return typeDePiece(nom) ?? "autre";
}

/** Pièces principales (au sens de l'assainissement et du logement) */
export const PIECES_PRINCIPALES: TypeLocal[] = ["sejour", "sejour-cuisine", "chambre", "bureau"];
/** Pièces non comptées dans la surface habitable */
const NON_HABITABLES: TypeLocal[] = ["garage", "terrasse"];

export type InfoPiece = {
  piece: Piece;
  type: TypeLocal;
  surfaceAxe: number; // polygone à l'axe des murs
  surfaceUtile: number; // entre les faces des murs
  longueur: number; // dimension intérieure est-ouest
  largeur: number; // dimension intérieure nord-sud
  habitable: boolean;
  hauteur: number; // hauteur sous plafond
};

export type Menuiserie = {
  id: string;
  repere: string; // PO1, FE2…
  genre: "porte" | "fenetre";
  nom: string; // type du catalogue
  largeur: number;
  hauteur: number;
  allege: number;
  materiau: string;
  murId: string;
  exterieure: boolean;
  pieces: string[]; // pièces desservies
};

export type GroupeMenuiserie = Omit<Menuiserie, "id" | "murId" | "pieces"> & { quantite: number; pieces: string[]; ids: string[] };

export type Altimetrie = {
  tn: number; // terrain naturel (sous le ±0,00 = sol fini)
  sol: number; // 0
  hsp: number; // hauteur sous plafond
  hautMurs: number; // arase des murs (haut du chaînage)
  dallage: number; // épaisseur du dallage
};

export type Analyse = {
  projet: Projet;
  meuble: Projet; // copie meublée (si besoin)
  meublesAjoutes: boolean;
  niveaux: Niveau[];
  niveau0: Niveau;
  boite: { min: Point; max: Point };
  pieces: InfoPiece[];
  exterieurs: Set<string>; // murs extérieurs
  porteurs: Set<string>; // murs porteurs (extérieurs + refends épais)
  menuiseries: Menuiserie[];
  groupes: GroupeMenuiserie[];
  terrain: Terrain & { origine: Point; reference: { nom: string; x: number; y: number } };
  terrainSaisi: boolean;
  toiture: Toiture;
  toitureSaisie: boolean;
  reglages: ReglagesDossier;
  alti: Altimetrie;
  nbPiecesPrincipales: number;
  occupants: number;
};

/** Le mur est-il porteur ? (type du catalogue, sinon épaisseur ≥ 15 cm) */
export function murPorteur(m: Mur, exterieur: boolean): boolean {
  if (exterieur) return true;
  const t = typeMur(m.typeId);
  if (t) return t.ifc.porteur && m.epaisseur >= 0.14;
  return m.epaisseur >= 0.15;
}

/** Épaisseur de la couche porteuse (structure) d'un mur */
export function epaisseurStructure(m: Mur): number {
  const c = couchesDuMur(m).find((x) => x.fonction === "structure");
  return c?.epaisseur ?? m.epaisseur;
}

/** Matériau porteur d'un mur (parpaing, BTC, brique…) */
export function materiauStructure(m: Mur): string {
  return couchesDuMur(m).find((x) => x.fonction === "structure")?.materiau ?? m.materiau;
}

/** Nom lisible d'un matériau */
export const nomMateriau = (id: string) => trouverMateriau(id)?.nom ?? id;

/** Copie du projet réduite à un niveau */
export function projetDuNiveau(projet: Projet, niveauId: string): Projet {
  const murs = projet.murs.filter((m) => m.niveauId === niveauId);
  const ids = new Set(murs.map((m) => m.id));
  return {
    ...projet,
    murs,
    portes: projet.portes.filter((o) => ids.has(o.murId)),
    fenetres: projet.fenetres.filter((o) => ids.has(o.murId)),
    dalles: projet.dalles.filter((d) => d.niveauId === niveauId),
    pieces: projet.pieces.filter((p) => p.niveauId === niveauId),
    mobilier: projet.mobilier.filter((m) => m.niveauId === niveauId),
    cotes: projet.cotes.filter((c) => c.niveauId === niveauId),
    textes: projet.textes.filter((t) => t.niveauId === niveauId),
  };
}

/** Ajoute des meubles par défaut aux pièces vides (plans meublés, sanitaires de la plomberie) */
function meublerSiBesoin(projet: Projet): { projet: Projet; ajoutes: boolean } {
  const occupees = new Set<string>();
  for (const m of projet.mobilier) {
    const p = projet.pieces.find((pc) => pc.niveauId === m.niveauId && pointDansPolygone({ x: m.x, y: m.y }, pc.contour));
    if (p) occupees.add(p.id);
  }
  const rangs = new Map<string, number>();
  const demandes = projet.pieces
    .filter((p) => !occupees.has(p.id))
    .map((piece) => {
      const t = typeDePiece(piece.nom);
      if (!t) return null;
      const r = rangs.get(t) ?? 0;
      rangs.set(t, r + 1);
      return { piece, type: t, meubles: meublesParDefaut(t, r) };
    })
    .filter((d): d is NonNullable<typeof d> => Boolean(d && d.meubles.length));
  if (!demandes.length) return { projet, ajoutes: false };
  try {
    return { projet: meubler(projet, demandes).projet, ajoutes: true };
  } catch {
    return { projet, ajoutes: false };
  }
}

/** Analyse complète du projet (appelée une fois par génération du dossier) */
export function analyser(projet: Projet): Analyse {
  const niveaux = [...projet.niveaux].sort((a, b) => a.altitude - b.altitude);
  const niveau0 = niveaux[0];
  const boite = emprise(projet) ?? { min: { x: 0, y: 0 }, max: { x: 10, y: 8 } };

  const exterieurs = new Set<string>();
  const porteurs = new Set<string>();
  for (const m of projet.murs) {
    const ext = !projet.pieces.length || !pieceDuCote(projet, m, "gauche") || !pieceDuCote(projet, m, "droite");
    if (ext) exterieurs.add(m.id);
    if (murPorteur(m, ext)) porteurs.add(m.id);
  }

  // pièces : surfaces utiles (entre faces de murs) par niveau
  const pieces: InfoPiece[] = [];
  for (const n of niveaux) {
    const pn = projetDuNiveau(projet, n.id);
    const cp = new Map(cotesPieces(pn).map((c) => [c.pieceId, c]));
    for (const piece of pn.pieces) {
      const c = cp.get(piece.id);
      const type = typeLocal(piece.nom);
      const axe = surfacePolygone(piece.contour);
      // pièce non rectangulaire : on retire une bande de demi-mur le long du contour (approximation)
      let utile = c?.surface ?? axe;
      if (c && !c.rectangle) {
        let per = 0;
        for (let i = 0; i < piece.contour.length; i++) {
          const a = piece.contour[i], b = piece.contour[(i + 1) % piece.contour.length];
          per += Math.hypot(b.x - a.x, b.y - a.y);
        }
        utile = Math.max(axe * 0.7, axe - per * 0.06);
      }
      pieces.push({
        piece,
        type,
        surfaceAxe: axe,
        surfaceUtile: Math.round(utile * 100) / 100,
        longueur: c?.longueur ?? 0,
        largeur: c?.largeur ?? 0,
        habitable: !NON_HABITABLES.includes(type),
        hauteur: n.hauteur,
      });
    }
  }

  // menuiseries : repères par groupe (même type, mêmes dimensions, même matériau)
  const menuiseries: Menuiserie[] = [];
  for (const mur of projet.murs) {
    for (const o of ouverturesDuMur(projet, mur.id)) {
      const t = o.type === "porte" ? typePorte(o.typeId) : typeFenetre(o.typeId);
      const g = pieceDuCote(projet, mur, "gauche");
      const d = pieceDuCote(projet, mur, "droite");
      menuiseries.push({
        id: o.id,
        repere: "",
        genre: o.type,
        nom: t?.nom ?? (o.type === "porte" ? "Porte" : "Fenêtre"),
        largeur: o.largeur,
        hauteur: o.hauteur,
        allege: o.allege,
        materiau: nomMateriau(o.materiau),
        murId: mur.id,
        exterieure: exterieurs.has(mur.id),
        pieces: [g?.nom, d?.nom].filter((x): x is string => Boolean(x)),
      });
    }
  }
  const groupes: GroupeMenuiserie[] = [];
  const cle = (m: Menuiserie) => `${m.genre}|${m.nom}|${m.largeur.toFixed(2)}|${m.hauteur.toFixed(2)}|${m.allege.toFixed(2)}|${m.materiau}`;
  // ordre : portes extérieures, portes intérieures, fenêtres (les plus grandes d'abord)
  const tri = [...menuiseries].sort(
    (a, b) => Number(b.genre === "porte") - Number(a.genre === "porte") || Number(b.exterieure) - Number(a.exterieure) || b.largeur * b.hauteur - a.largeur * a.hauteur,
  );
  const parCle = new Map<string, GroupeMenuiserie>();
  let np = 0, nf = 0;
  for (const m of tri) {
    let g = parCle.get(cle(m));
    if (!g) {
      const repere = m.genre === "porte" ? `PO${++np}` : `FE${++nf}`;
      g = { repere, genre: m.genre, nom: m.nom, largeur: m.largeur, hauteur: m.hauteur, allege: m.allege, materiau: m.materiau, exterieure: m.exterieure, quantite: 0, pieces: [], ids: [] };
      parCle.set(cle(m), g);
      groupes.push(g);
    }
    g.quantite++;
    g.ids.push(m.id);
    for (const p of m.pieces) if (!g.pieces.includes(p)) g.pieces.push(p);
    m.repere = g.repere;
  }

  // terrain : valeurs saisies, sinon une parcelle qui entoure le bâtiment
  const w = boite.max.x - boite.min.x, h = boite.max.y - boite.min.y;
  const base = TerrainSchema.parse(projet.terrain ?? {});
  if (!projet.terrain) {
    base.largeur = Math.max(15, Math.ceil(w + 8));
    base.profondeur = Math.max(20, Math.ceil(h + 12));
  }
  let origine = base.origine;
  if (!origine) {
    // bâtiment centré, avec un recul d'environ 5 m côté rue (moins si la parcelle est petite)
    const L = base.largeur, P = base.profondeur;
    const libreX = L - w, libreY = P - h;
    const recul = (libre: number) => Math.max(Math.min(5, libre * 0.6), libre / 2 > 0 ? Math.min(libre / 2, 1.5) : 0);
    let ox = boite.min.x - libreX / 2, oy = boite.min.y - libreY / 2;
    if (base.voie === "sud") oy = boite.min.y - recul(libreY);
    if (base.voie === "nord") oy = boite.max.y + recul(libreY) - P;
    if (base.voie === "ouest") ox = boite.min.x - recul(libreX);
    if (base.voie === "est") ox = boite.max.x + recul(libreX) - L;
    origine = { x: Math.round(ox * 100) / 100, y: Math.round(oy * 100) / 100 };
  }
  const reference = base.reference ?? { nom: "B1", x: origine.x, y: origine.y };
  const terrain = { ...base, origine, reference };

  const toiture = ToitureSchema.parse(projet.toiture ?? {});
  const reglages = DossierSchema.parse(projet.dossier ?? {});

  const hsp = Math.min(...niveaux.map((n) => n.hauteur));
  const hautMurs = Math.max(2.4, ...projet.murs.filter((m) => m.niveauId === niveau0.id).map((m) => m.hauteur));
  const dallage = projet.dalles.find((d) => d.niveauId === niveau0.id)?.epaisseur ?? 0.1;
  const nbPP = pieces.filter((p) => PIECES_PRINCIPALES.includes(p.type)).length;
  const chambres = pieces.filter((p) => p.type === "chambre").length;
  const occupants = reglages.occupants ?? Math.max(2, chambres * 2 + (chambres ? 0 : 1));

  const m = meublerSiBesoin(projet);
  return {
    projet,
    meuble: m.projet,
    meublesAjoutes: m.ajoutes,
    niveaux,
    niveau0,
    boite,
    pieces,
    exterieurs,
    porteurs,
    menuiseries,
    groupes,
    terrain,
    terrainSaisi: Boolean(projet.terrain),
    toiture,
    toitureSaisie: Boolean(projet.toiture),
    reglages,
    alti: { tn: -0.2, sol: 0, hsp, hautMurs, dallage },
    nbPiecesPrincipales: nbPP,
    occupants,
  };
}

/** Longueur totale d'une liste de murs */
export const longueurTotale = (murs: Mur[]) => murs.reduce((s, m) => s + longueurMur(m), 0);

/** Appareils sanitaires et de cuisine repérés dans le mobilier */
export type Appareil = { id: string; genre: "wc" | "lavabo" | "douche" | "baignoire" | "evier" | "lave-linge" | "cuisson" | "refrigerateur"; p: Point; niveauId: string };
export function appareils(projet: Projet): Appareil[] {
  const res: Appareil[] = [];
  for (const m of projet.mobilier) {
    const id = m.catalogueId;
    const genre: Appareil["genre"] | null = /wc|toilette/.test(id)
      ? "wc"
      : /lavabo|vasque/.test(id)
        ? "lavabo"
        : /douche/.test(id)
          ? "douche"
          : /baignoire/.test(id)
            ? "baignoire"
            : /evier/.test(id)
              ? "evier"
              : /lave-linge/.test(id)
                ? "lave-linge"
                : /plaques|cuisiniere|four/.test(id)
                  ? "cuisson"
                  : /refrigerateur|frigo/.test(id)
                    ? "refrigerateur"
                    : null;
    if (genre) res.push({ id: m.id, genre, p: { x: m.x, y: m.y }, niveauId: m.niveauId });
  }
  return res;
}
