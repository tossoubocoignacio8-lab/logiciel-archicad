"use client";
/**
 * Vue3D.tsx — LA VUE 3D INTERACTIVE (three.js)
 *
 * La scène est reconstruite à partir du modèle à chaque changement.
 * Pour rester léger sur un petit ordinateur, l'image n'est redessinée
 * que lorsque quelque chose bouge (pas de boucle permanente),
 * sauf pendant l'animation de visite (projet validé).
 *
 * Repère three.js : X = est, Y = HAUT, Z = sud (donc z = -y du plan).
 */

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Projet, Selection } from "@/lib/modele/schema";
import { boiteEnglobante, directionMur, morceauxDeMur, ouverturesDuMur, pointSurMur } from "@/lib/modele/geometrie";
import { couleurMateriau } from "@/lib/vues/couleurs";

type Props = {
  projet: Projet;
  selection: Selection;
  animation: boolean; // true = visite animée (caméra qui tourne autour du bâtiment)
  onSelection: (s: Selection) => void;
};

export default function Vue3D({ projet, selection, animation, onSelection }: Props) {
  const conteneur = useRef<HTMLDivElement>(null);
  // Les objets three.js survivent entre deux affichages React
  const moteur = useRef<{
    rendu: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controles: OrbitControls;
    groupe: THREE.Group;
    dessiner: () => void;
  } | null>(null);
  const premiereFois = useRef(true);
  const rappelSelection = useRef(onSelection);
  rappelSelection.current = onSelection;

  // --- 1. Création de la scène (une seule fois)
  useEffect(() => {
    const el = conteneur.current!;
    const rendu = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    rendu.setPixelRatio(Math.min(window.devicePixelRatio, 1.5)); // limite la charge sur les petits processeurs
    rendu.setSize(el.clientWidth, el.clientHeight);
    el.appendChild(rendu.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#e9eef3");
    const camera = new THREE.PerspectiveCamera(45, el.clientWidth / el.clientHeight, 0.3, 600);
    camera.position.set(15, 12, 15);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa5b1, 2.2));
    const soleil = new THREE.DirectionalLight(0xffffff, 1.6);
    soleil.position.set(20, 30, 12);
    scene.add(soleil);

    // Sol (grande surface claire) + grille de 1 m
    const sol = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: "#dfe6dc" }));
    sol.rotation.x = -Math.PI / 2;
    sol.position.y = -0.21;
    scene.add(sol);
    const grille = new THREE.GridHelper(60, 60, 0xd2d9cf, 0xd8dfd5);
    grille.position.y = -0.2;
    scene.add(grille);

    const groupe = new THREE.Group();
    scene.add(groupe);

    const controles = new OrbitControls(camera, rendu.domElement);
    controles.maxPolarAngle = Math.PI / 2 - 0.02; // on ne passe pas sous le sol
    const dessiner = () => rendu.render(scene, camera);
    controles.addEventListener("change", dessiner);

    moteur.current = { rendu, scene, camera, controles, groupe, dessiner };

    // Adaptation à la taille de la zone
    const obs = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      rendu.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      dessiner();
    });
    obs.observe(el);

    // Clic sur un élément → sélection
    let depart = { x: 0, y: 0 };
    const auAppui = (e: PointerEvent) => (depart = { x: e.clientX, y: e.clientY });
    const auRelache = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - depart.x, e.clientY - depart.y) > 4) return; // c'était une rotation
      const r = rendu.domElement.getBoundingClientRect();
      const souris = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const rayon = new THREE.Raycaster();
      rayon.setFromCamera(souris, camera);
      const touche = rayon.intersectObjects(groupe.children, false)[0];
      rappelSelection.current(touche ? (touche.object.userData.selection as Selection) : null);
    };
    rendu.domElement.addEventListener("pointerdown", auAppui);
    rendu.domElement.addEventListener("pointerup", auRelache);

    return () => {
      obs.disconnect();
      controles.dispose();
      rendu.domElement.removeEventListener("pointerdown", auAppui);
      rendu.domElement.removeEventListener("pointerup", auRelache);
      viderGroupe(groupe);
      rendu.dispose();
      el.removeChild(rendu.domElement);
      moteur.current = null;
    };
  }, []);

  // --- 2. Reconstruction du bâtiment quand le projet ou la sélection change
  useEffect(() => {
    const m = moteur.current;
    if (!m) return;
    viderGroupe(m.groupe);
    construireBatiment(projet, selection, m.groupe);

    // Premier affichage : on cadre la caméra sur le bâtiment
    if (premiereFois.current) {
      premiereFois.current = false;
      cadrer(projet, m.camera, m.controles);
    }
    m.dessiner();
  }, [projet, selection]);

  // --- 3. Animation de visite (projet validé)
  useEffect(() => {
    const m = moteur.current;
    if (!m || !animation) return;
    cadrer(projet, m.camera, m.controles, 1.25);
    m.controles.autoRotate = true;
    m.controles.autoRotateSpeed = 1.6;
    let id = 0;
    const boucle = () => {
      m.controles.update();
      m.dessiner();
      id = requestAnimationFrame(boucle);
    };
    boucle();
    return () => {
      cancelAnimationFrame(id);
      m.controles.autoRotate = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animation]);

  return <div ref={conteneur} className="vue3d" data-testid="vue3d" />;
}

/** Place la caméra pour voir tout le bâtiment */
function cadrer(projet: Projet, camera: THREE.PerspectiveCamera, controles: OrbitControls, recul = 1) {
  const b = boiteEnglobante(projet) ?? { min: { x: 0, y: 0 }, max: { x: 10, y: 8 } };
  const cx = (b.min.x + b.max.x) / 2;
  const cz = -(b.min.y + b.max.y) / 2;
  const taille = Math.max(b.max.x - b.min.x, b.max.y - b.min.y, 4);
  controles.target.set(cx, 1.2, cz);
  camera.position.set(cx + taille * 0.9 * recul, taille * 0.75 * recul + 2, cz + taille * 1.1 * recul);
  controles.update();
}

/** Libère la mémoire des objets 3D */
function viderGroupe(groupe: THREE.Group) {
  for (const objet of [...groupe.children]) {
    groupe.remove(objet);
    if (objet instanceof THREE.Mesh) {
      objet.geometry.dispose();
      (objet.material as THREE.Material).dispose();
    }
  }
}

/** Crée les objets 3D (murs, portes, fenêtres, dalles, sols des pièces) */
function construireBatiment(projet: Projet, selection: Selection, groupe: THREE.Group) {
  const estSelectionne = (famille: string, id: string) => selection?.famille === famille && selection.id === id;
  const materiau = (couleur: string, choisi: boolean, opacite = 1) =>
    new THREE.MeshLambertMaterial({
      color: choisi ? "#4f93e6" : couleur,
      transparent: opacite < 1,
      opacity: opacite,
      emissive: choisi ? new THREE.Color("#163f73") : new THREE.Color("#000000"),
    });

  /** Boîte orientée le long d'un mur : de d1 à d2 (le long), de z1 à z2 (hauteur) */
  const boite = (murId: string, d1: number, d2: number, z1: number, z2: number, epaisseur: number, mat: THREE.Material) => {
    const mur = projet.murs.find((m) => m.id === murId)!;
    const u = directionMur(mur);
    const centre = pointSurMur(mur, (d1 + d2) / 2);
    const g = new THREE.BoxGeometry(Math.max(d2 - d1, 0.001), Math.max(z2 - z1, 0.001), epaisseur);
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(centre.x, (z1 + z2) / 2, -centre.y);
    mesh.rotation.y = Math.atan2(u.y, u.x); // tourne la boîte dans l'axe du mur
    return mesh;
  };

  for (const mur of projet.murs) {
    const choisi = estSelectionne("murs", mur.id);
    for (const m of morceauxDeMur(projet, mur)) {
      const mesh = boite(mur.id, m.debut, m.fin, m.bas, m.haut, mur.epaisseur, materiau(couleurMateriau(mur.materiau), choisi));
      mesh.userData.selection = { famille: "murs", id: mur.id };
      groupe.add(mesh);
    }
    for (const o of ouverturesDuMur(projet, mur.id)) {
      const famille = o.type === "porte" ? "portes" : "fenetres";
      const choisi2 = estSelectionne(famille, o.id);
      const d1 = o.position - o.largeur / 2;
      const d2 = o.position + o.largeur / 2;
      if (o.type === "porte") {
        const mesh = boite(mur.id, d1, d2, o.allege, o.allege + o.hauteur, 0.05, materiau(couleurMateriau(o.materiau), choisi2));
        mesh.userData.selection = { famille, id: o.id };
        groupe.add(mesh);
      } else {
        // cadre + vitre transparente
        const cadre = materiau(couleurMateriau(o.materiau), choisi2);
        const ep = 0.07;
        const parties = [
          boite(mur.id, d1, d2, o.allege, o.allege + ep, ep, cadre),
          boite(mur.id, d1, d2, o.allege + o.hauteur - ep, o.allege + o.hauteur, ep, cadre.clone()),
          boite(mur.id, d1, d1 + ep, o.allege, o.allege + o.hauteur, ep, cadre.clone()),
          boite(mur.id, d2 - ep, d2, o.allege, o.allege + o.hauteur, ep, cadre.clone()),
          boite(mur.id, d1 + ep, d2 - ep, o.allege + ep, o.allege + o.hauteur - ep, 0.02, materiau("#8fc3ea", choisi2, 0.45)),
        ];
        for (const p of parties) {
          p.userData.selection = { famille, id: o.id };
          groupe.add(p);
        }
      }
    }
  }

  // Dalles : polygone extrudé vers le bas
  for (const d of projet.dalles) {
    const forme = new THREE.Shape(d.contour.map((p) => new THREE.Vector2(p.x, p.y)));
    const g = new THREE.ExtrudeGeometry(forme, { depth: d.epaisseur, bevelEnabled: false });
    g.rotateX(-Math.PI / 2); // le plan (x, y) devient horizontal ; y du plan → -z
    g.translate(0, -d.epaisseur, 0);
    const mesh = new THREE.Mesh(g, materiau(couleurMateriau(d.materiau), estSelectionne("dalles", d.id)));
    mesh.userData.selection = { famille: "dalles", id: d.id };
    groupe.add(mesh);
  }

  // Sols des pièces : une fine surface colorée selon le revêtement
  for (const p of projet.pieces) {
    const forme = new THREE.Shape(p.contour.map((q) => new THREE.Vector2(q.x, q.y)));
    const g = new THREE.ShapeGeometry(forme);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0.02, 0); // légèrement au-dessus de la dalle
    const mesh = new THREE.Mesh(g, materiau(couleurMateriau(p.materiauSol), estSelectionne("pieces", p.id)));
    (mesh.material as THREE.Material).side = THREE.DoubleSide;
    mesh.userData.selection = { famille: "pieces", id: p.id };
    groupe.add(mesh);
  }
}
