/**
 * vignette3d — V1.10 : petite perspective 3D de chaque variante (navigateur uniquement)
 * Rendu hors écran avec le moteur 3D de l'application (mêmes matériaux, toit visible), vue depuis le sud-est.
 * Un seul moteur sert à toutes les variantes (une image JPEG chacune).
 */

import type { Projet } from "../modele/schema";

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function capturerVignettes3D(projets: { id: string; projet: Projet }[], o: { largeur?: number; hauteur?: number } = {}): Promise<Record<string, string>> {
  const res: Record<string, string> = {};
  if (typeof document === "undefined" || !projets.length) return res;
  const W = o.largeur ?? 800, H = o.hauteur ?? 300;
  const el = document.createElement("div");
  el.style.cssText = `position:fixed;left:-${W + 50}px;top:0;width:${W}px;height:${H}px;pointer-events:none;`;
  document.body.appendChild(el);
  const { Moteur3D } = await import("../vues/moteur3d");
  const THREE = await import("three");
  const fenetre = window as unknown as { __ossature3d?: unknown };
  const avant = fenetre.__ossature3d; // le moteur de l'onglet 3D reste la référence (tests, outils)
  const m = new Moteur3D(el, { onSelection: () => {} }, { fond: "#dfe9f3", accent: "#2563eb", qualite: "moyenne" });
  try {
    m.setRotationAuto(false);
    for (const { id, projet } of projets) {
      try {
        m.charger(projet, { coloration: "materiaux", animer: false, cadrer: true });
        m.setAffichage({ toit: true, mobilier: false, rayonsX: false });
        await attendre(60);
        const xs = projet.murs.flatMap((w) => [w.debut.x, w.fin.x]), ys = projet.murs.flatMap((w) => [w.debut.y, w.fin.y]);
        const min = { x: Math.min(...xs), y: Math.min(...ys) }, max = { x: Math.max(...xs), y: Math.max(...ys) };
        const c = new THREE.Vector3((min.x + max.x) / 2, 1.5, -(min.y + max.y) / 2);
        const taille = Math.max(max.x - min.x, max.y - min.y, 4);
        const dir = new THREE.Vector3(0.75, 0.55, 0.95).normalize();
        m.camera.fov = 40;
        m.camera.position.copy(c.clone().addScaledVector(dir, taille * 1.7 + 4));
        m.controles.target.copy(c);
        m.camera.updateProjectionMatrix();
        m.controles.update();
        m.rendre();
        res[id] = m.rendu.domElement.toDataURL("image/jpeg", 0.82);
      } catch {
        // une variante sans image : la vignette affiche un cadre vide
      }
      await attendre(0);
    }
  } finally {
    m.dispose();
    el.remove();
    fenetre.__ossature3d = avant;
  }
  return res;
}
