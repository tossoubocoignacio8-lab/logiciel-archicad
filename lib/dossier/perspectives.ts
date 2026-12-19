/**
 * perspectives.ts — PERSPECTIVES 3D DU DOSSIER (navigateur uniquement)
 * ====================================================================
 * Rend le modèle hors écran avec le moteur 3D de l'application (mêmes matériaux, soleil et arêtes
 * que l'onglet 3D), puis capture des images JPEG :
 *   - 3 vues extérieures (angles sud-est, sud-ouest, nord-est), toit visible ;
 *   - 2 vues intérieures (séjour, cuisine) à hauteur d'œil, si ces pièces existent.
 * Les meubles proposés automatiquement pour le plan meublé sont aussi placés dans la 3D.
 */

import type { Projet } from "../modele/schema";
import { analyser, typeLocal } from "./analyse";
import type { Images } from "./contexte";

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function capturerPerspectives(projet: Projet, o: { largeur?: number; hauteur?: number } = {}): Promise<Images | undefined> {
  if (typeof document === "undefined") return undefined;
  const W = o.largeur ?? 1200, H = o.hauteur ?? 780;
  const a = analyser(projet);
  // le modèle tel qu'il est dessiné dans le dossier : toit réglé et meubles du plan meublé
  const modele: Projet = { ...a.meuble, toiture: projet.toiture ?? a.toiture, terrain: projet.terrain, dossier: projet.dossier };
  const el = document.createElement("div");
  el.style.cssText = `position:fixed;left:-${W + 50}px;top:0;width:${W}px;height:${H}px;pointer-events:none;`;
  document.body.appendChild(el);
  const { Moteur3D } = await import("../vues/moteur3d");
  const THREE = await import("three");
  const fenetre = window as unknown as { __ossature3d?: unknown };
  const avant = fenetre.__ossature3d; // le moteur de l'onglet 3D reste la référence (tests, outils)
  const m = new Moteur3D(el, { onSelection: () => {} }, { fond: "#dfe9f3", accent: "#2563eb", qualite: "haute" });
  try {
    m.charger(modele, { coloration: "materiaux", animer: false, cadrer: true });
    m.setRotationAuto(false);
    // laisse le temps aux modèles 3D des meubles de se charger
    await attendre(600);
    const { min, max } = a.boite;
    const c = new THREE.Vector3((min.x + max.x) / 2, 1.2, -(min.y + max.y) / 2);
    const taille = Math.max(max.x - min.x, max.y - min.y, 4);
    const capture = (pos: InstanceType<typeof THREE.Vector3>, cible: InstanceType<typeof THREE.Vector3>, fov: number) => {
      m.camera.fov = fov;
      m.camera.position.copy(pos);
      m.controles.target.copy(cible);
      m.camera.updateProjectionMatrix();
      m.controles.update();
      m.rendre();
      return m.rendu.domElement.toDataURL("image/jpeg", 0.86);
    };
    // extérieur : toit visible, plafonds masqués par le toit
    m.setAffichage({ toit: true, mobilier: true, rayonsX: false });
    const D = taille * 1.25 + 4;
    const angles: { titre: string; dx: number; dz: number }[] = [
      { titre: "Vue depuis le sud-est", dx: 0.75, dz: 0.95 },
      { titre: "Vue depuis le sud-ouest", dx: -0.85, dz: 0.8 },
      { titre: "Vue depuis le nord-est", dx: 0.8, dz: -0.85 },
    ];
    const exterieures: string[] = [];
    for (const an of angles) {
      const dir = new THREE.Vector3(an.dx, 0.42, an.dz).normalize();
      exterieures.push(capture(c.clone().addScaledVector(dir, D), c, 40));
      await attendre(0);
    }
    // intérieur : séjour et cuisine, depuis un angle de la pièce vers l'angle opposé
    const interieures: { titre: string; data: string }[] = [];
    for (const type of ["sejour", "cuisine"] as const) {
      const p = a.pieces.find((x) => typeLocal(x.piece.nom) === type);
      if (!p) continue;
      const xs = p.piece.contour.map((q) => q.x), ys = p.piece.contour.map((q) => q.y);
      const x0 = Math.min(...xs) + 0.35, x1 = Math.max(...xs) - 0.35, y0 = Math.min(...ys) + 0.35, y1 = Math.max(...ys) - 0.35;
      const oeil = new THREE.Vector3(x0, 1.6, -y0);
      const cible = new THREE.Vector3(x1, 1.0, -y1);
      interieures.push({ titre: type === "sejour" ? "Séjour" : "Cuisine", data: capture(oeil, cible, 70) });
      await attendre(0);
    }
    return { exterieures, interieures, exterieuresTitres: angles.map((x) => x.titre) };
  } catch {
    return undefined;
  } finally {
    m.dispose();
    el.remove();
    fenetre.__ossature3d = avant;
  }
}
