/**
 * scene3d.ts — CONSTRUCTION DE LA SCÈNE 3D À PARTIR DU MODÈLE (sans React)
 *
 * Pour rester fluide sur un petit portable (Core i3, carte graphique intégrée) :
 *  - toutes les pièces d'une même catégorie et d'un même matériau sont FUSIONNÉES en une seule
 *    géométrie (quelques appels de dessin pour toute la maison au lieu de plusieurs milliers) ;
 *    la couleur de chaque face est inscrite dans les sommets (vertex colors) ;
 *  - les meubles identiques répétés (chaises, lits...) sont INSTANCIÉS (une géométrie, N positions) ;
 *  - les arêtes (contours nets) sont calculées une fois par lot.
 * Chaque lot garde la plage de triangles de chaque élément : on retrouve l'élément cliqué
 * ou survolé, et on peut l'éclairer sans reconstruire la scène.
 *
 * Repère three.js : X = est, Y = HAUT, Z = sud (z = -y du plan).
 */

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Mur, Projet, Selection } from "@/lib/modele/schema";
import { boiteEnglobante, coteExterieur, directionMur, morceauxDeMur, ouverturesDuMur, pointSurMur } from "@/lib/modele/geometrie";
import { chargerModele, modeleCharge } from "@/lib/catalogue/modeles3d";
import { analyser } from "@/lib/dossier/analyse";
import { calculerToiture, type GeoToiture } from "@/lib/dossier/toiture";

/** Toit calculé à partir des réglages du modèle (null si le calcul échoue) */
function toitDuModele(projet: Projet): GeoToiture | null {
  try {
    return calculerToiture(analyser(projet));
  } catch {
    return null;
  }
}
import {
  couleurFace,
  couleurMateriau,
  dimensionsMobilier,
  formeMobilier,
  melanger,
  objetCatalogue,
  trouverMateriau,
  trouverSol,
  typeFenetre,
  typeMur,
  typePorte,
} from "@/lib/catalogue";

// ============================================================================
// Catégories et couleurs
// ============================================================================

export type Categorie = "porteur" | "cloison" | "dalle" | "sol" | "menuiserie" | "vitrage" | "mobilier" | "toit";
export type Coloration = "materiaux" | "categories";

/** Couleurs « par catégorie » : distinctes, lisibles en clair comme en sombre */
export const COULEURS_CATEGORIES: Record<Categorie, { couleur: string; nom: string }> = {
  porteur: { couleur: "#d9825b", nom: "Murs porteurs" },
  cloison: { couleur: "#9cb7d1", nom: "Cloisons" },
  dalle: { couleur: "#a9a39b", nom: "Dalles" },
  sol: { couleur: "#e4ded3", nom: "Sols des pièces" },
  menuiserie: { couleur: "#3f6fb5", nom: "Portes et menuiseries" },
  vitrage: { couleur: "#8fd0f2", nom: "Vitrages" },
  mobilier: { couleur: "#e9b949", nom: "Mobilier" },
  toit: { couleur: "#7d8794", nom: "Toit et plafonds" },
};

/** Rugosité / aspect métallique d'un matériau (matériaux réalistes mais légers, sans texture) */
export function aspectMateriau(id: string | undefined): { rugosite: number; metal: number } {
  const m = trouverMateriau(id);
  const cle = m?.id ?? id ?? "";
  if (cle === "acier" || cle === "aluminium") return { rugosite: 0.4, metal: 0.55 };
  if (cle.startsWith("tole")) return { rugosite: 0.45, metal: 0.5 };
  if (cle.startsWith("bois")) return { rugosite: 0.68, metal: 0 };
  if (cle === "tuile" || cle === "brique-cuite") return { rugosite: 0.8, metal: 0 };
  if (cle === "verre") return { rugosite: 0.05, metal: 0 };
  const sol = trouverSol(id);
  if (sol) return { rugosite: sol.motif === "carreaux" || sol.motif === "terrazzo" ? 0.32 : sol.motif === "lames" ? 0.6 : 0.75, metal: 0 };
  return { rugosite: 0.88, metal: 0 }; // béton, parpaing enduit, BTC, plâtre...
}

/** Catégorie d'un mur : porteur (ou extérieur) / cloison */
export function categorieMur(mur: Mur): Categorie {
  const t = typeMur(mur.typeId);
  if (t) return t.ifc.porteur || t.ifc.exterieur ? "porteur" : "cloison";
  return mur.epaisseur >= 0.14 ? "porteur" : "cloison";
}

// ============================================================================
// Résultat de la construction
// ============================================================================

/** Plage de triangles (et de sommets) d'un élément dans un lot fusionné */
export type Plage = { cle: string; debutV: number; finV: number };

export type Lot = {
  cle: string; // catégorie|rugosité|métal|...
  cat: Categorie;
  mesh: THREE.Mesh | THREE.InstancedMesh;
  aretes: THREE.LineSegments | null;
  plages: Plage[]; // lot fusionné (triés par debutV)
  instances: string[]; // lot instancié : clé de l'élément pour chaque instance
  couleursOrigine: Float32Array | null; // pour annuler un éclairage de survol
};

export type ElementScene = { cle: string; sel: Selection; cat: Categorie; geos: THREE.BufferGeometry[]; nom: string };

export type Obstacle = { a: { x: number; z: number }; b: { x: number; z: number }; demi: number };

export type Scene3D = {
  groupe: THREE.Group; // tout le bâtiment
  toit: THREE.Group; // toit et plafonds (masquables)
  lots: Lot[];
  simples: THREE.Mesh[]; // objets non fusionnés (modèles importés, éléments qui apparaissent)
  elements: Map<string, ElementScene>;
  obstacles: Obstacle[]; // murs pour la visite (sans traverser les murs)
  boite: THREE.Box3;
  hauteurMax: number;
  legende: { couleur: string; nom: string }[];
  stats: { triangles: number; appels: number; elements: number };
};

export const cleDe = (s: NonNullable<Selection>) => `${s.famille}:${s.id}`;

type Morceau = { geo: THREE.BufferGeometry; cle: string };
type Accumulateur = {
  cat: Categorie;
  rugosite: number;
  metal: number;
  transparent: number; // opacité (1 = opaque)
  texture?: string; // id de sol à motif
  morceaux: Morceau[];
};

const c3 = new THREE.Color();

/** Donne une couleur unique à tous les sommets d'une géométrie (non indexée) */
function peindre(geo: THREE.BufferGeometry, couleur: string): THREE.BufferGeometry {
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  c3.set(couleur);
  for (let i = 0; i < n; i++) col.set([c3.r, c3.g, c3.b], i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}

/** Ne garde que position, normale, uv, couleur (pour pouvoir fusionner) */
function normaliser(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  for (const nom of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color"].includes(nom)) g.deleteAttribute(nom);
  if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  g.clearGroups();
  return g;
}

/** Texture de sol (carreaux, lames...) dessinée sur un petit canevas : légère, sans fichier externe */
const texturesSol = new Map<string, THREE.CanvasTexture>();
export function textureSol(id: string): THREE.CanvasTexture | null {
  const sol = trouverSol(id);
  if (!sol || sol.motif === "uni" || typeof document === "undefined") return null;
  const deja = texturesSol.get(sol.id);
  if (deja) return deja;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 64, 64);
  // le motif est en gris : la couleur du sol vient des sommets (et change avec la coloration)
  ctx.strokeStyle = ctx.fillStyle = "#b3b3b3";
  ctx.lineWidth = 2;
  if (sol.motif === "carreaux" || sol.motif === "dalles") ctx.strokeRect(0, 0, 64, 64);
  else if (sol.motif === "lames") {
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(64, 0); ctx.moveTo(0, 32); ctx.lineTo(64, 32);
    ctx.moveTo(0, 0); ctx.lineTo(0, 32); ctx.moveTo(32, 32); ctx.lineTo(32, 64);
    ctx.stroke();
  } else {
    for (const [x, y, r] of [[8, 10, 2], [40, 20, 1.5], [22, 44, 2.5], [54, 52, 1.5], [30, 6, 1]]) {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  const [fx, fy] = sol.format ?? [0.4, 0.4];
  t.repeat.set(sol.motif === "lames" ? 1 / fy : 1 / fx, sol.motif === "lames" ? 1 / (2 * fx) : 1 / fy);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texturesSol.set(sol.id, t);
  return t;
}

// ============================================================================
// Construction
// ============================================================================

export type OptionsScene = {
  coloration: Coloration;
  /** éléments nouveaux : construits à part pour leur animation d'apparition */
  nouveaux?: Set<string>;
  couleurAretes: string;
  opaciteAretes: number;
  /** rappel quand un modèle 3D importé finit de charger */
  modeleCharge?: () => void;
};

export function construireScene(projet: Projet, o: OptionsScene): Scene3D {
  const lots = new Map<string, Accumulateur>();
  const elements = new Map<string, ElementScene>();
  const obstacles: Obstacle[] = [];
  const legendeMat = new Map<string, string>();
  const parCategorie = o.coloration === "categories";

  const couleurDe = (cat: Categorie, couleurReelle: string) => (parCategorie ? COULEURS_CATEGORIES[cat].couleur : couleurReelle);

  /** Ajoute un morceau de géométrie (déjà placé dans le monde) à l'élément et au lot qui conviennent */
  const ajouter = (geo: THREE.BufferGeometry, cle: string, sel: Selection, cat: Categorie, nom: string, aspect: { rugosite: number; metal: number; opacite?: number; texture?: string }) => {
    const g = normaliser(geo);
    let el = elements.get(cle);
    if (!el) elements.set(cle, (el = { cle, sel, cat, geos: [], nom }));
    el.geos.push(g);
    const r = Math.round(aspect.rugosite * 10) / 10;
    const m = Math.round(aspect.metal * 10) / 10;
    const op = aspect.opacite ?? 1;
    const k = `${cat}|${r}|${m}|${op < 1 ? op.toFixed(2) : 1}|${aspect.texture ?? ""}`;
    let lot = lots.get(k);
    if (!lot) lots.set(k, (lot = { cat, rugosite: r, metal: m, transparent: op, texture: aspect.texture, morceaux: [] }));
    lot.morceaux.push({ geo: g, cle });
  };

  /** Boîte orientée le long d'un mur, couleurs par face : [+x, -x, +y, -y, +z (droite), -z (gauche)] */
  const boiteMur = (mur: Mur, d1: number, d2: number, z1: number, z2: number, ep: number, couleurs: string | string[], decalage = 0) => {
    const u = directionMur(mur);
    const centre = pointSurMur(mur, (d1 + d2) / 2);
    const g = new THREE.BoxGeometry(Math.max(d2 - d1, 0.001), Math.max(z2 - z1, 0.001), Math.max(ep, 0.001));
    // couleur par face (24 sommets, 4 par face)
    const faces = Array.isArray(couleurs) ? couleurs : Array(6).fill(couleurs);
    const col = new Float32Array(24 * 3);
    for (let f = 0; f < 6; f++) {
      c3.set(faces[f]);
      for (let v = 0; v < 4; v++) col.set([c3.r, c3.g, c3.b], (f * 4 + v) * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.rotateY(Math.atan2(u.y, u.x));
    g.translate(centre.x - u.y * decalage, (z1 + z2) / 2, -(centre.y + u.x * decalage));
    return g;
  };

  // --- Murs, portes, fenêtres
  for (const mur of projet.murs) {
    const cat = categorieMur(mur);
    const sel: Selection = { famille: "murs", id: mur.id };
    const cle = cleDe(sel);
    const tranche = couleurDe(cat, couleurMateriau(mur.materiau));
    const fD = couleurDe(cat, couleurFace(mur, "droite"));
    const fG = couleurDe(cat, couleurFace(mur, "gauche"));
    const aspect = aspectMateriau(mur.materiau);
    const nom = `${cat === "porteur" ? "Mur porteur" : "Cloison"} · ${typeMur(mur.typeId)?.nom ?? trouverMateriau(mur.materiau)?.nom ?? mur.materiau}`;
    if (!parCategorie) legendeMat.set(trouverMateriau(mur.materiau)?.nom ?? mur.materiau, couleurMateriau(mur.materiau));
    for (const m of morceauxDeMur(projet, mur)) {
      ajouter(boiteMur(mur, m.debut, m.fin, m.bas, m.haut, mur.epaisseur, [tranche, tranche, tranche, tranche, fD, fG]), cle, sel, cat, nom, aspect);
      // obstacle pour la visite : le morceau gêne s'il est à hauteur du corps
      if (m.bas < 1.7 && m.haut > 0.3) {
        const a = pointSurMur(mur, m.debut), b = pointSurMur(mur, m.fin);
        obstacles.push({ a: { x: a.x, z: -a.y }, b: { x: b.x, z: -b.y }, demi: mur.epaisseur / 2 });
      }
    }
    const sExt = coteExterieur(projet, mur) === "gauche" ? 1 : -1;
    const e2 = mur.epaisseur / 2;
    for (const ov of ouverturesDuMur(projet, mur.id)) {
      const famille = ov.type === "porte" ? "portes" : "fenetres";
      const s2: Selection = { famille, id: ov.id };
      const c2 = cleDe(s2);
      const d1 = ov.position - ov.largeur / 2;
      const d2 = ov.position + ov.largeur / 2;
      const z1 = ov.allege;
      const z2 = ov.allege + ov.hauteur;
      const verre = couleurDe("vitrage", "#9fd3f0");
      const asVerre = { rugosite: 0.05, metal: 0.1, opacite: 0.3 };
      if (ov.type === "porte") {
        const t = typePorte(ov.typeId);
        const nomP = `Porte · ${t?.nom ?? "porte"}`;
        const f = t?.fonctionnement ?? "battant";
        const couleur = couleurDe("menuiserie", t?.couleur ?? couleurMateriau(ov.materiau));
        const as = aspectMateriau(t?.materiau ?? ov.materiau);
        const vitrage = t?.vitrage ?? 0;
        const vantaux =
          f === "double-battant"
            ? [[d1, ov.position - 0.005], [ov.position + 0.005, d2]]
            : f === "pliant"
              ? [0, 1, 2, 3].map((k) => [d1 + (k * ov.largeur) / 4 + 0.004, d1 + ((k + 1) * ov.largeur) / 4 - 0.004])
              : [[d1, d2]];
        for (const [a, b] of vantaux) {
          if (vitrage > 0) {
            const zv = z2 - ov.hauteur * vitrage;
            ajouter(boiteMur(mur, a, b, z1, zv, 0.05, couleur), c2, s2, "menuiserie", nomP, as);
            // cadre autour de la vitre
            ajouter(boiteMur(mur, a, a + 0.06, zv, z2, 0.05, couleur), c2, s2, "menuiserie", nomP, as);
            ajouter(boiteMur(mur, b - 0.06, b, zv, z2, 0.05, couleur), c2, s2, "menuiserie", nomP, as);
            ajouter(boiteMur(mur, a, b, z2 - 0.06, z2, 0.05, couleur), c2, s2, "menuiserie", nomP, as);
            ajouter(boiteMur(mur, a + 0.06, b - 0.06, zv, z2 - 0.06, 0.012, verre), c2, s2, "vitrage", nomP, asVerre);
          } else ajouter(boiteMur(mur, a, b, z1, z2, 0.05, couleur), c2, s2, "menuiserie", nomP, as);
        }
        if (f === "sectionnelle") {
          for (let k = 1; k < 5; k++) {
            const z = z1 + (k * ov.hauteur) / 5;
            ajouter(boiteMur(mur, d1, d2, z - 0.01, z + 0.01, 0.07, melanger(couleur, "#000000", 0.25)), c2, s2, "menuiserie", nomP, as);
          }
        }
      } else {
        const t = typeFenetre(ov.typeId);
        const nomF = `Fenêtre · ${t?.nom ?? "fenêtre"}`;
        const f = t?.fonctionnement ?? "battant";
        const couleur = couleurDe("menuiserie", t?.couleur ?? couleurMateriau(ov.materiau));
        const as = aspectMateriau(ov.materiau);
        const ep = 0.07;
        const cadre = (a: number, b: number, za: number, zb: number) => ajouter(boiteMur(mur, a, b, za, zb, ep, couleur), c2, s2, "menuiserie", nomF, as);
        cadre(d1, d2, z1, z1 + ep);
        cadre(d1, d2, z2 - ep, z2);
        cadre(d1, d1 + ep, z1, z2);
        cadre(d2 - ep, d2, z1, z2);
        const n = t?.vantaux ?? 2;
        for (let k = 1; k < n; k++) {
          const x = d1 + (k * ov.largeur) / n;
          cadre(x - ep / 2, x + ep / 2, z1, z2);
        }
        if (f === "nacos") {
          for (let z = z1 + ep + 0.05; z < z2 - ep; z += 0.1) ajouter(boiteMur(mur, d1 + ep, d2 - ep, z - 0.035, z + 0.035, 0.012, verre), c2, s2, "vitrage", nomF, asVerre);
        } else ajouter(boiteMur(mur, d1 + ep, d2 - ep, z1 + ep, z2 - ep, 0.012, verre), c2, s2, "vitrage", nomF, asVerre);
        // protections, côté extérieur
        const protection = ov.protection ?? t?.protection ?? "aucune";
        const dec = sExt * (e2 + 0.03);
        const bois = couleurDe("menuiserie", "#7d8f6b");
        if (protection === "volets") {
          ajouter(boiteMur(mur, d1 - ov.largeur / 2, d1, z1, z2, 0.03, bois, dec), c2, s2, "menuiserie", nomF, { rugosite: 0.7, metal: 0 });
          ajouter(boiteMur(mur, d2, d2 + ov.largeur / 2, z1, z2, 0.03, bois, dec), c2, s2, "menuiserie", nomF, { rugosite: 0.7, metal: 0 });
        } else if (protection === "volet-roulant") {
          ajouter(boiteMur(mur, d1, d2, z2 - 0.02, Math.min(mur.hauteur, z2 + 0.2), 0.2, couleurDe("menuiserie", "#d8dcdf"), sExt * (e2 + 0.1)), c2, s2, "menuiserie", nomF, { rugosite: 0.5, metal: 0.3 });
        } else if (protection === "grille") {
          const fer = couleurDe("menuiserie", "#2f3439");
          const asFer = { rugosite: 0.45, metal: 0.6 };
          for (let x = d1 + 0.1; x < d2 - 0.05; x += 0.12) ajouter(boiteMur(mur, x - 0.008, x + 0.008, z1, z2, 0.016, fer, dec), c2, s2, "menuiserie", nomF, asFer);
          ajouter(boiteMur(mur, d1, d2, z1 + 0.1, z1 + 0.12, 0.016, fer, dec), c2, s2, "menuiserie", nomF, asFer);
          ajouter(boiteMur(mur, d1, d2, z2 - 0.12, z2 - 0.1, 0.016, fer, dec), c2, s2, "menuiserie", nomF, asFer);
        }
      }
    }
  }

  // --- Dalles : polygone extrudé vers le bas
  for (const d of projet.dalles) {
    const forme = new THREE.Shape(d.contour.map((p) => new THREE.Vector2(p.x, p.y)));
    const g = new THREE.ExtrudeGeometry(forme, { depth: d.epaisseur, bevelEnabled: false });
    g.rotateX(-Math.PI / 2); // le plan (x, y) devient horizontal ; y du plan → -z
    g.translate(0, -d.epaisseur, 0);
    const sel: Selection = { famille: "dalles", id: d.id };
    if (!parCategorie) legendeMat.set(trouverMateriau(d.materiau)?.nom ?? d.materiau, couleurMateriau(d.materiau));
    ajouter(peindre(normaliser(g), couleurDe("dalle", couleurMateriau(d.materiau))), cleDe(sel), sel, "dalle", `Dalle · ${trouverMateriau(d.materiau)?.nom ?? d.materiau}`, aspectMateriau(d.materiau));
  }

  // --- Sols des pièces : une fine surface (motif dessiné en texture, couleur dans les sommets)
  for (const p of projet.pieces) {
    const forme = new THREE.Shape(p.contour.map((q) => new THREE.Vector2(q.x, q.y)));
    const g = new THREE.ShapeGeometry(forme);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0.02, 0); // légèrement au-dessus de la dalle
    const sel: Selection = { famille: "pieces", id: p.id };
    const sol = trouverSol(p.materiauSol);
    if (!parCategorie && sol) legendeMat.set(sol.nom, sol.couleur);
    const texture = textureSol(p.materiauSol) ? trouverSol(p.materiauSol)!.id : undefined;
    ajouter(peindre(normaliser(g), couleurDe("sol", couleurMateriau(p.materiauSol))), cleDe(sel), sel, "sol", `Pièce · ${p.nom}`, { ...aspectMateriau(p.materiauSol), texture });
  }

  // --- Mobilier : solides du catalogue ; les meubles identiques répétés sont instanciés
  const simples: THREE.Mesh[] = [];
  type Proto = { geo: THREE.BufferGeometry; aspect: { rugosite: number; metal: number }; occurrences: { cle: string; sel: Selection; matrice: THREE.Matrix4; nom: string }[] };
  const prototypes = new Map<string, Proto>();
  const matMeuble = (m: { x: number; y: number; rotation: number }) =>
    new THREE.Matrix4().makeTranslation(m.x, 0, -m.y).multiply(new THREE.Matrix4().makeRotationY((m.rotation * Math.PI) / 180));
  for (const m of projet.mobilier) {
    const sel: Selection = { famille: "mobilier", id: m.id };
    const cle = cleDe(sel);
    const objet = objetCatalogue(m.catalogueId);
    const nom = objet?.nom ?? "Objet";
    const d = dimensionsMobilier(m);
    // Meuble importé (GLB/OBJ) : son modèle, s'il est chargé dans ce navigateur
    const modele = projet.meublesPerso.find((p) => p.id === m.catalogueId)?.modele3d;
    if (modele) {
      const geos = modeleCharge(modele);
      if (geos === undefined) chargerModele(modele, o.modeleCharge ?? (() => {}));
      if (geos) {
        const couleur = couleurDe("mobilier", objet?.couleurs.principal ?? "#9a7b5a");
        for (const g0 of geos) {
          const g = normaliser(g0.clone());
          g.scale(d.largeur, d.hauteur, d.profondeur);
          g.applyMatrix4(matMeuble(m));
          g.translate(0, d.altitude, 0);
          peindre(g, couleur);
          ajouter(g, cle, sel, "mobilier", nom, { rugosite: 0.7, metal: 0 });
        }
        continue;
      }
    }
    const { solides } = formeMobilier(m);
    const geosLocales: THREE.BufferGeometry[] = [];
    for (const s of solides) {
      let g: THREE.BufferGeometry;
      if (s.t === "b") {
        g = new THREE.BoxGeometry(Math.max(s.dx, 0.002), Math.max(s.dz, 0.002), Math.max(s.dy, 0.002));
        g.translate(s.cx, d.altitude + s.z + s.dz / 2, -s.cy);
      } else {
        g = new THREE.CylinderGeometry(s.r, s.r, Math.max(s.h, 0.002), s.r > 0.3 ? 24 : 14);
        g.translate(s.cx, d.altitude + s.z + s.h / 2, -s.cy);
      }
      const gn = peindre(normaliser(g), couleurDe("mobilier", s.couleur));
      if (s.opacite < 1) {
        // partie translucide (abat-jour, vitre) : à part, non instanciée
        gn.applyMatrix4(matMeuble(m));
        ajouter(gn, cle, sel, "mobilier", nom, { rugosite: 0.3, metal: 0, opacite: Math.max(0.25, s.opacite) });
      } else geosLocales.push(gn);
    }
    if (!geosLocales.length) continue;
    const signature = `${m.catalogueId}|${d.largeur}|${d.profondeur}|${d.hauteur}|${d.altitude}|${m.couleur ?? ""}|${o.nouveaux?.has(cle) ? cle : ""}`;
    let proto = prototypes.get(signature);
    if (!proto) {
      prototypes.set(signature, (proto = { geo: mergeGeometries(geosLocales)!, aspect: { rugosite: 0.65, metal: 0 }, occurrences: [] }));
    }
    geosLocales.forEach((g) => g.dispose());
    proto.occurrences.push({ cle, sel, matrice: matMeuble(m), nom });
  }

  // --- Toit plat et plafonds (masquables), au sommet des murs
  const boitePlan = boiteEnglobante(projet);
  const hauteurMax = projet.murs.reduce((h, m) => Math.max(h, m.hauteur), 0) || 2.7;
  const toit = new THREE.Group();
  toit.name = "toit";

  // ==========================================================================
  // Fusion des lots
  // ==========================================================================
  const groupe = new THREE.Group();
  const resultat: Lot[] = [];
  const nouveaux = o.nouveaux ?? new Set<string>();
  let triangles = 0;

  const materiauLot = (a: { cat: Categorie; rugosite: number; metal: number; transparent: number; texture?: string }) => {
    const verre = a.cat === "vitrage";
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: a.rugosite,
      metalness: a.metal,
      transparent: a.transparent < 1,
      opacity: a.transparent,
      depthWrite: a.transparent >= 1,
      side: verre || a.cat === "sol" ? THREE.DoubleSide : THREE.FrontSide,
      envMapIntensity: verre ? 1.6 : 1,
    });
    if (a.texture) mat.map = textureSol(a.texture);
    mat.userData.cat = a.cat;
    mat.userData.opaciteBase = a.transparent;
    return mat;
  };

  const aretesDe = (geo: THREE.BufferGeometry, cat: Categorie) => {
    if (cat === "vitrage" || cat === "sol") return null; // pas de contour sur les vitres et sols (bords déjà donnés par les murs)
    const e = new THREE.EdgesGeometry(geo, 30);
    const l = new THREE.LineSegments(
      e,
      new THREE.LineBasicMaterial({ color: o.couleurAretes, transparent: true, opacity: cat === "mobilier" ? o.opaciteAretes * 0.7 : o.opaciteAretes, depthWrite: false }),
    );
    l.userData.aretes = true;
    l.userData.cat = cat;
    l.raycast = () => {}; // les arêtes ne se cliquent pas
    return l;
  };

  for (const [cleLot, a] of lots) {
    // les éléments nouveaux sont dessinés à part (animation d'apparition)
    const stables = a.morceaux.filter((m) => !nouveaux.has(m.cle));
    const animes = a.morceaux.filter((m) => nouveaux.has(m.cle));
    for (const m of animes) {
      const mesh = new THREE.Mesh(m.geo, materiauLot(a));
      mesh.userData.cle = m.cle;
      mesh.userData.apparition = true;
      mesh.userData.cat = a.cat;
      mesh.castShadow = a.cat !== "vitrage" && a.cat !== "sol";
      mesh.receiveShadow = true;
      const ar = aretesDe(m.geo, a.cat);
      if (ar) mesh.add(ar);
      simples.push(mesh);
      groupe.add(mesh);
      triangles += m.geo.attributes.position.count / 3;
    }
    if (!stables.length) continue;
    const geo = mergeGeometries(stables.map((m) => m.geo))!;
    const plages: Plage[] = [];
    let v = 0;
    for (const m of stables) {
      const n = m.geo.attributes.position.count;
      const der = plages[plages.length - 1];
      if (der && der.cle === m.cle && der.finV === v) der.finV = v + n;
      else plages.push({ cle: m.cle, debutV: v, finV: v + n });
      v += n;
    }
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, materiauLot(a));
    mesh.castShadow = a.cat !== "vitrage" && a.cat !== "sol";
    mesh.receiveShadow = true;
    mesh.userData.lot = cleLot;
    mesh.userData.cat = a.cat;
    if (a.cat === "vitrage") mesh.renderOrder = 2;
    const aretes = aretesDe(geo, a.cat);
    if (aretes) mesh.add(aretes);
    groupe.add(mesh);
    triangles += v / 3;
    resultat.push({ cle: cleLot, cat: a.cat, mesh, aretes, plages, instances: [], couleursOrigine: (geo.attributes.color.array as Float32Array).slice() });
  }

  // Meubles : instanciés si répétés (2 fois ou plus), sinon fusionnés avec les autres
  const fusionMeubles: Morceau[] = [];
  for (const [sig, p] of prototypes) {
    if (p.occurrences.length >= 2) {
      const inst = new THREE.InstancedMesh(p.geo, materiauLot({ cat: "mobilier", rugosite: 0.65, metal: 0, transparent: 1 }), p.occurrences.length);
      p.occurrences.forEach((oc, i) => {
        inst.setMatrixAt(i, oc.matrice);
        inst.setColorAt(i, new THREE.Color(1, 1, 1));
        const g = p.geo.clone().applyMatrix4(oc.matrice);
        let el = elements.get(oc.cle);
        if (!el) elements.set(oc.cle, (el = { cle: oc.cle, sel: oc.sel, cat: "mobilier", geos: [], nom: oc.nom }));
        el.geos.push(g);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.userData.cat = "mobilier";
      // arêtes : une copie par instance, fusionnées (petites)
      const eProto = new THREE.EdgesGeometry(p.geo, 30);
      const copies = p.occurrences.map((oc) => eProto.clone().applyMatrix4(oc.matrice));
      const eFus = mergeGeometries(copies);
      copies.forEach((c) => c.dispose());
      eProto.dispose();
      let aretes: THREE.LineSegments | null = null;
      if (eFus) {
        aretes = new THREE.LineSegments(eFus, new THREE.LineBasicMaterial({ color: o.couleurAretes, transparent: true, opacity: o.opaciteAretes * 0.7, depthWrite: false }));
        aretes.userData.aretes = true;
        aretes.userData.cat = "mobilier";
        aretes.raycast = () => {};
        groupe.add(aretes);
      }
      groupe.add(inst);
      triangles += (p.geo.attributes.position.count / 3) * p.occurrences.length;
      resultat.push({ cle: `instances|${sig}`, cat: "mobilier", mesh: inst, aretes, plages: [], instances: p.occurrences.map((x) => x.cle), couleursOrigine: null });
    } else {
      const oc = p.occurrences[0];
      const g = p.geo.applyMatrix4(oc.matrice);
      let el = elements.get(oc.cle);
      if (!el) elements.set(oc.cle, (el = { cle: oc.cle, sel: oc.sel, cat: "mobilier", geos: [], nom: oc.nom }));
      el.geos.push(g);
      fusionMeubles.push({ geo: g, cle: oc.cle });
    }
  }
  if (fusionMeubles.length) {
    const stables = fusionMeubles.filter((m) => !nouveaux.has(m.cle));
    for (const m of fusionMeubles.filter((x) => nouveaux.has(x.cle))) {
      const mesh = new THREE.Mesh(m.geo, materiauLot({ cat: "mobilier", rugosite: 0.65, metal: 0, transparent: 1 }));
      mesh.userData.cle = m.cle;
      mesh.userData.apparition = true;
      mesh.userData.cat = "mobilier";
      mesh.castShadow = mesh.receiveShadow = true;
      const ar = aretesDe(m.geo, "mobilier");
      if (ar) mesh.add(ar);
      simples.push(mesh);
      groupe.add(mesh);
    }
    if (stables.length) {
      const geo = mergeGeometries(stables.map((m) => m.geo))!;
      const plages: Plage[] = [];
      let v = 0;
      for (const m of stables) {
        const n = m.geo.attributes.position.count;
        plages.push({ cle: m.cle, debutV: v, finV: v + n });
        v += n;
      }
      const mesh = new THREE.Mesh(geo, materiauLot({ cat: "mobilier", rugosite: 0.65, metal: 0, transparent: 1 }));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.lot = "mobilier|seuls";
      mesh.userData.cat = "mobilier";
      const aretes = aretesDe(geo, "mobilier");
      if (aretes) mesh.add(aretes);
      groupe.add(mesh);
      triangles += v / 3;
      resultat.push({ cle: "mobilier|seuls", cat: "mobilier", mesh, aretes, plages, instances: [], couleursOrigine: (geo.attributes.color.array as Float32Array).slice() });
    }
  }

  // Toit plat (débord de 30 cm) et plafonds : un seul objet, masquable
  if (boitePlan && projet.murs.length) {
    const geos: THREE.BufferGeometry[] = [];
    const couleurToit = couleurDe("toit", "#c9ccd1");
    const couleurPlafond = couleurDe("toit", "#f2f1ee");
    // Toit du modèle (réglé dans l'onglet Dossier) : terrasse, 1, 2 ou 4 pans ; sinon toit plat simple
    const reel = projet.toiture ? toitDuModele(projet) : null;
    if (reel) {
      const couleurCouverture = reel.materiau === "tole" ? "#8d99a6" : couleurToit;
      if (reel.type === "terrasse") {
        const b = reel.murs;
        const e = 0.2; // épaisseur de l'acrotère
        const dalle = new THREE.BoxGeometry(b.x1 - b.x0, reel.epaisseur, b.y1 - b.y0);
        dalle.translate((b.x0 + b.x1) / 2, reel.zArase + reel.epaisseur / 2, -(b.y0 + b.y1) / 2);
        geos.push(peindre(normaliser(dalle), couleurToit));
        const hA = reel.zHaut - reel.zArase;
        for (const [cx, cy, lx, ly] of [[(b.x0 + b.x1) / 2, b.y0 + e / 2, b.x1 - b.x0, e], [(b.x0 + b.x1) / 2, b.y1 - e / 2, b.x1 - b.x0, e], [b.x0 + e / 2, (b.y0 + b.y1) / 2, e, b.y1 - b.y0], [b.x1 - e / 2, (b.y0 + b.y1) / 2, e, b.y1 - b.y0]]) {
          const g = new THREE.BoxGeometry(lx, hA, ly);
          g.translate(cx, reel.zArase + hA / 2, -cy);
          geos.push(peindre(normaliser(g), couleurDe("porteur", "#e8e4dc")));
        }
      } else {
        for (const pan of reel.pans) {
          if (pan.pts.length < 3) continue;
          const pos: number[] = [];
          for (let i = 1; i + 1 < pan.pts.length; i++) for (const q of [pan.pts[0], pan.pts[i], pan.pts[i + 1]]) pos.push(q.x, q.z + 0.02, -q.y);
          const g = new THREE.BufferGeometry();
          g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
          g.computeVertexNormals();
          geos.push(peindre(normaliser(g), couleurCouverture));
        }
        // pignons (triangles de maçonnerie sous les rives d'un toit à 1 ou 2 pans)
        const b = reel.murs;
        const tri = (pts: [number, number, number][]) => {
          const g = new THREE.BufferGeometry();
          g.setAttribute("position", new THREE.Float32BufferAttribute(pts.flatMap(([x, y, z]) => [x, z, -y]), 3));
          g.computeVertexNormals();
          geos.push(peindre(normaliser(g), couleurDe("porteur", "#e8e4dc")));
        };
        const zs = (x: number, y: number) => Math.max(reel.zArase, reel.hauteur(x, y) - reel.epaisseur);
        if (reel.type !== "4-pans") {
          for (const y of [b.y0, b.y1]) {
            const xs = [b.x0, (b.x0 + b.x1) / 2, b.x1];
            for (let i = 0; i + 1 < xs.length; i++) tri([[xs[i], y, reel.zArase], [xs[i + 1], y, reel.zArase], [xs[i + 1], y, zs(xs[i + 1], y)], [xs[i], y, reel.zArase], [xs[i + 1], y, zs(xs[i + 1], y)], [xs[i], y, zs(xs[i], y)]]);
          }
          for (const x of [b.x0, b.x1]) {
            const ys = [b.y0, (b.y0 + b.y1) / 2, b.y1];
            for (let i = 0; i + 1 < ys.length; i++) tri([[x, ys[i], reel.zArase], [x, ys[i + 1], reel.zArase], [x, ys[i + 1], zs(x, ys[i + 1])], [x, ys[i], reel.zArase], [x, ys[i + 1], zs(x, ys[i + 1])], [x, ys[i], zs(x, ys[i])]]);
          }
        }
      }
    } else {
      const lx = boitePlan.max.x - boitePlan.min.x + 0.6;
      const lz = boitePlan.max.y - boitePlan.min.y + 0.6;
      const t = new THREE.BoxGeometry(lx, 0.18, lz);
      t.translate((boitePlan.min.x + boitePlan.max.x) / 2, hauteurMax + 0.09, -(boitePlan.min.y + boitePlan.max.y) / 2);
      geos.push(peindre(normaliser(t), couleurToit));
    }
    for (const p of projet.pieces) {
      const g = new THREE.ShapeGeometry(new THREE.Shape(p.contour.map((q) => new THREE.Vector2(q.x, q.y))));
      g.rotateX(Math.PI / 2); // face tournée vers le bas
      g.scale(1, 1, -1);
      g.translate(0, hauteurMax - 0.005, 0);
      geos.push(peindre(normaliser(g), couleurPlafond));
    }
    const geo = mergeGeometries(geos)!;
    geos.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.cat = "toit";
    mesh.raycast = () => {};
    const ar = aretesDe(geo, "toit");
    if (ar) mesh.add(ar);
    toit.add(mesh);
    triangles += geo.attributes.position.count / 3;
  }
  groupe.add(toit);

  // Boîte englobante (cadrage, ombres)
  const boite = new THREE.Box3();
  if (boitePlan) {
    boite.min.set(boitePlan.min.x, -0.3, -boitePlan.max.y);
    boite.max.set(boitePlan.max.x, hauteurMax + 0.3, -boitePlan.min.y);
  } else boite.set(new THREE.Vector3(0, 0, -8), new THREE.Vector3(10, 2.7, 0));

  // Légende
  const legende = parCategorie
    ? (Object.keys(COULEURS_CATEGORIES) as Categorie[]).map((c) => COULEURS_CATEGORIES[c])
    : [...legendeMat].slice(0, 10).map(([nom, couleur]) => ({ nom, couleur }));

  let appels = 0;
  groupe.traverse((x) => {
    if ((x as THREE.Mesh).isMesh || (x as THREE.LineSegments).isLineSegments) appels++;
  });

  return { groupe, toit, lots: resultat, simples, elements, obstacles, boite, hauteurMax, legende, stats: { triangles: Math.round(triangles), appels, elements: elements.size } };
}

/** Libère la mémoire d'une scène construite (les textures de sol, partagées, sont gardées) */
export function libererScene(s: Scene3D) {
  const geos = new Set<THREE.BufferGeometry>();
  s.groupe.traverse((x) => {
    const m = x as THREE.Mesh;
    if (m.geometry) geos.add(m.geometry);
    const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
    mats.forEach((mt: THREE.Material) => mt.dispose());
  });
  for (const el of s.elements.values()) el.geos.forEach((g) => geos.add(g));
  geos.forEach((g) => g.dispose());
  s.groupe.removeFromParent();
}

/** Élément touché par un rayon (lot fusionné, instance ou objet simple) */
export function elementTouche(s: Scene3D, i: THREE.Intersection): string | null {
  const obj = i.object as THREE.Mesh;
  if (obj.userData.cle) return obj.userData.cle as string;
  const lot = s.lots.find((l) => l.mesh === obj);
  if (!lot) return null;
  if (lot.instances.length) return i.instanceId !== undefined ? lot.instances[i.instanceId] ?? null : null;
  if (i.faceIndex == null) return null;
  const v = i.faceIndex * 3;
  // recherche dichotomique dans les plages
  let a = 0, b = lot.plages.length - 1;
  while (a <= b) {
    const m = (a + b) >> 1;
    const p = lot.plages[m];
    if (v < p.debutV) b = m - 1;
    else if (v >= p.finV) a = m + 1;
    else return p.cle;
  }
  return null;
}

/**
 * Éclaire (ou rétablit) un élément dans les lots : mélange de sa couleur vers `teinte`.
 * t = 0 rétablit la couleur d'origine.
 */
export function teinterElement(s: Scene3D, cle: string, teinte: THREE.Color, t: number) {
  for (const lot of s.lots) {
    if (lot.instances.length) {
      const inst = lot.mesh as THREE.InstancedMesh;
      lot.instances.forEach((c, i) => {
        if (c !== cle) return;
        inst.setColorAt(i, new THREE.Color(1, 1, 1).lerp(teinte, t).multiplyScalar(1 + t * 0.6));
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      });
      continue;
    }
    if (!lot.couleursOrigine) continue;
    const col = (lot.mesh.geometry as THREE.BufferGeometry).attributes.color as THREE.BufferAttribute;
    const arr = col.array as Float32Array;
    let touche = false;
    for (const p of lot.plages) {
      if (p.cle !== cle) continue;
      touche = true;
      for (let k = p.debutV * 3; k < p.finV * 3; k += 3) {
        arr[k] = lot.couleursOrigine[k] + (teinte.r - lot.couleursOrigine[k]) * t;
        arr[k + 1] = lot.couleursOrigine[k + 1] + (teinte.g - lot.couleursOrigine[k + 1]) * t;
        arr[k + 2] = lot.couleursOrigine[k + 2] + (teinte.b - lot.couleursOrigine[k + 2]) * t;
      }
    }
    if (touche) col.needsUpdate = true;
  }
  for (const m of s.simples) {
    if (m.userData.cle !== cle) continue;
    const mat = m.material as THREE.MeshStandardMaterial;
    mat.emissive.copy(teinte).multiplyScalar(t * 0.5);
  }
}

/** Contour coloré d'un élément (arêtes de toutes ses parties) */
export function contourElement(s: Scene3D, cle: string, couleur: string): THREE.Group | null {
  const el = s.elements.get(cle);
  if (!el) return null;
  const g = new THREE.Group();
  const geos = el.geos.map((x) => new THREE.EdgesGeometry(x, 30));
  const fus = mergeGeometries(geos);
  geos.forEach((x) => x.dispose());
  if (!fus) return null;
  // trait plein visible + trait léger à travers les murs (on voit l'élément même caché)
  const visible = new THREE.LineSegments(fus, new THREE.LineBasicMaterial({ color: couleur, transparent: true, opacity: 1, depthWrite: false }));
  const cache = new THREE.LineSegments(fus, new THREE.LineBasicMaterial({ color: couleur, transparent: true, opacity: 0.3, depthTest: false, depthWrite: false }));
  visible.renderOrder = 10;
  cache.renderOrder = 9;
  visible.raycast = cache.raycast = () => {};
  g.add(visible, cache);
  return g;
}

