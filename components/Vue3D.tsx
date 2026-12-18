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

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Mur, Projet, Selection } from "@/lib/modele/schema";
import { boiteEnglobante, coteExterieur, directionMur, morceauxDeMur, ouverturesDuMur, pointSurMur } from "@/lib/modele/geometrie";
import { couleurMateriau } from "@/lib/vues/couleurs";
import { chargerModele, modeleCharge } from "@/lib/catalogue/modeles3d";
import {
  couleurFace,
  dimensionsMobilier,
  formeMobilier,
  localVersPlan,
  melanger,
  objetCatalogue,
  trouverSol,
  typeFenetre,
  typePorte,
} from "@/lib/catalogue";

type Props = {
  projet: Projet;
  selection: Selection;
  animation: boolean; // true = visite animée (caméra qui tourne autour du bâtiment)
  fond?: string; // couleur du ciel (suit le thème)
  onSelection: (s: Selection) => void;
};

export default function Vue3D({ projet, selection, animation, fond = "#e9eef3", onSelection }: Props) {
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
  const [modeles, setModeles] = useState(0); // change quand un modèle 3D importé finit de charger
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
    construireBatiment(projet, selection, m.groupe, () => setModeles((n) => n + 1));

    // Premier affichage : on cadre la caméra sur le bâtiment
    if (premiereFois.current) {
      premiereFois.current = false;
      cadrer(projet, m.camera, m.controles);
    }
    m.dessiner();
  }, [projet, selection, modeles]);

  // --- Couleur du fond (thème)
  useEffect(() => {
    const m = moteur.current;
    if (!m) return;
    m.scene.background = new THREE.Color(fond);
    m.dessiner();
  }, [fond]);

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
      const mats = Array.isArray(objet.material) ? objet.material : [objet.material];
      mats.forEach((m: THREE.Material) => m.dispose()); // les textures de sol, partagées, sont gardées
    }
  }
}

/** Texture de sol (carreaux, lames...) dessinée sur un petit canevas : légère, sans fichier externe */
const texturesSol = new Map<string, THREE.CanvasTexture>();
function textureSol(id: string): THREE.CanvasTexture | null {
  const sol = trouverSol(id);
  if (!sol || sol.motif === "uni" || typeof document === "undefined") return null;
  const deja = texturesSol.get(sol.id);
  if (deja) return deja;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = sol.couleur;
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = melanger(sol.couleur, "#000000", 0.3);
  ctx.fillStyle = melanger(sol.couleur, "#000000", 0.3);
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
  // carreaux : 1 carreau par motif ; lames : le motif contient 2 rangées
  t.repeat.set(sol.motif === "lames" ? 1 / fy : 1 / fx, sol.motif === "lames" ? 1 / (2 * fx) : 1 / fy);
  t.colorSpace = THREE.SRGBColorSpace;
  texturesSol.set(sol.id, t);
  return t;
}

/** Crée les objets 3D (murs, portes, fenêtres, dalles, sols des pièces, mobilier) */
function construireBatiment(projet: Projet, selection: Selection, groupe: THREE.Group, modeleCharge3D: () => void) {
  const estSelectionne = (famille: string, id: string) => selection?.famille === famille && selection.id === id;
  const materiau = (couleur: string, choisi: boolean, opacite = 1) =>
    new THREE.MeshLambertMaterial({
      color: choisi ? "#4f93e6" : couleur,
      transparent: opacite < 1,
      opacity: opacite,
      emissive: choisi ? new THREE.Color("#163f73") : new THREE.Color("#000000"),
    });

  /**
   * Boîte orientée le long d'un mur : de d1 à d2 (le long), de z1 à z2 (hauteur),
   * d'épaisseur `epaisseur`, décalée de `decalage` vers la gauche du mur.
   */
  const boite = (
    mur: Mur,
    d1: number,
    d2: number,
    z1: number,
    z2: number,
    epaisseur: number,
    mat: THREE.Material | THREE.Material[],
    decalage = 0,
  ) => {
    const u = directionMur(mur);
    const centre = pointSurMur(mur, (d1 + d2) / 2);
    const g = new THREE.BoxGeometry(Math.max(d2 - d1, 0.001), Math.max(z2 - z1, 0.001), Math.max(epaisseur, 0.001));
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(centre.x - u.y * decalage, (z1 + z2) / 2, -(centre.y + u.x * decalage));
    mesh.rotation.y = Math.atan2(u.y, u.x); // tourne la boîte dans l'axe du mur
    return mesh;
  };
  const ajouter = (mesh: THREE.Mesh, sel: Selection) => {
    mesh.userData.selection = sel;
    groupe.add(mesh);
  };

  for (const mur of projet.murs) {
    const choisi = estSelectionne("murs", mur.id);
    const sel: Selection = { famille: "murs", id: mur.id };
    // Faces de la boîte : [+x, -x, +y, -y, +z (face droite), -z (face gauche)]
    const tranche = materiau(couleurMateriau(mur.materiau), choisi);
    const mats = [tranche, tranche, tranche, tranche, materiau(couleurFace(mur, "droite"), choisi), materiau(couleurFace(mur, "gauche"), choisi)];
    for (const m of morceauxDeMur(projet, mur)) {
      ajouter(boite(mur, m.debut, m.fin, m.bas, m.haut, mur.epaisseur, mats), sel);
    }
    const sExt = coteExterieur(projet, mur) === "gauche" ? 1 : -1;
    const e2 = mur.epaisseur / 2;
    for (const o of ouverturesDuMur(projet, mur.id)) {
      const famille = o.type === "porte" ? "portes" : "fenetres";
      const s2: Selection = { famille, id: o.id };
      const choisi2 = estSelectionne(famille, o.id);
      const d1 = o.position - o.largeur / 2;
      const d2 = o.position + o.largeur / 2;
      const z1 = o.allege;
      const z2 = o.allege + o.hauteur;
      if (o.type === "porte") {
        const t = typePorte(o.typeId);
        const f = t?.fonctionnement ?? "battant";
        const couleur = t?.couleur ?? couleurMateriau(o.materiau);
        const panneau = materiau(couleur, choisi2);
        const vitrage = t?.vitrage ?? 0;
        const vantaux = f === "double-battant" ? [[d1, o.position - 0.005], [o.position + 0.005, d2]] : f === "pliant" ? [0, 1, 2, 3].map((k) => [d1 + (k * o.largeur) / 4 + 0.004, d1 + ((k + 1) * o.largeur) / 4 - 0.004]) : [[d1, d2]];
        for (const [a, b] of vantaux) {
          if (vitrage > 0) {
            const zv = z2 - o.hauteur * vitrage;
            ajouter(boite(mur, a, b, z1, zv, 0.05, panneau), s2);
            ajouter(boite(mur, a, b, zv, z2, 0.05, panneau), s2); // cadre (masqué par la vitre)
            ajouter(boite(mur, a + 0.06, b - 0.06, zv + 0.04, z2 - 0.06, 0.06, materiau("#8fc3ea", choisi2, 0.5)), s2);
          } else ajouter(boite(mur, a, b, z1, z2, 0.05, panneau), s2);
        }
        if (f === "sectionnelle") {
          for (let k = 1; k < 5; k++) {
            const z = z1 + (k * o.hauteur) / 5;
            ajouter(boite(mur, d1, d2, z - 0.01, z + 0.01, 0.07, materiau(melanger(couleur, "#000000", 0.25), choisi2)), s2);
          }
        }
      } else {
        const t = typeFenetre(o.typeId);
        const f = t?.fonctionnement ?? "battant";
        const couleur = t?.couleur ?? couleurMateriau(o.materiau);
        const cadre = materiau(couleur, choisi2);
        const ep = 0.07;
        const verre = materiau("#8fc3ea", choisi2, 0.45);
        const parties = [
          boite(mur, d1, d2, z1, z1 + ep, ep, cadre),
          boite(mur, d1, d2, z2 - ep, z2, ep, cadre),
          boite(mur, d1, d1 + ep, z1, z2, ep, cadre),
          boite(mur, d2 - ep, d2, z1, z2, ep, cadre),
        ];
        const n = t?.vantaux ?? 2;
        for (let k = 1; k < n; k++) {
          const x = d1 + (k * o.largeur) / n;
          parties.push(boite(mur, x - ep / 2, x + ep / 2, z1, z2, ep, cadre));
        }
        if (f === "nacos") {
          for (let z = z1 + ep + 0.05; z < z2 - ep; z += 0.1) parties.push(boite(mur, d1 + ep, d2 - ep, z - 0.035, z + 0.035, 0.012, verre));
        } else parties.push(boite(mur, d1 + ep, d2 - ep, z1 + ep, z2 - ep, 0.02, verre));
        // Protections, côté extérieur
        const protection = o.protection ?? t?.protection ?? "aucune";
        const dec = sExt * (e2 + 0.03);
        const bois = materiau("#7d8f6b", choisi2);
        if (protection === "volets") {
          parties.push(boite(mur, d1 - o.largeur / 2, d1, z1, z2, 0.03, bois, dec), boite(mur, d2, d2 + o.largeur / 2, z1, z2, 0.03, bois, dec));
        } else if (protection === "volet-roulant") {
          parties.push(boite(mur, d1, d2, z2 - 0.02, Math.min(mur.hauteur, z2 + 0.2), 0.2, materiau("#d8dcdf", choisi2), sExt * (e2 + 0.1)));
        } else if (protection === "grille") {
          const fer = materiau("#2f3439", choisi2);
          for (let x = d1 + 0.1; x < d2 - 0.05; x += 0.12) parties.push(boite(mur, x - 0.008, x + 0.008, z1, z2, 0.016, fer, dec));
          parties.push(boite(mur, d1, d2, z1 + 0.1, z1 + 0.12, 0.016, fer, dec), boite(mur, d1, d2, z2 - 0.12, z2 - 0.1, 0.016, fer, dec));
        }
        for (const p of parties) ajouter(p, s2);
      }
    }
  }

  // Dalles : polygone extrudé vers le bas
  for (const d of projet.dalles) {
    const forme = new THREE.Shape(d.contour.map((p) => new THREE.Vector2(p.x, p.y)));
    const g = new THREE.ExtrudeGeometry(forme, { depth: d.epaisseur, bevelEnabled: false });
    g.rotateX(-Math.PI / 2); // le plan (x, y) devient horizontal ; y du plan → -z
    g.translate(0, -d.epaisseur, 0);
    ajouter(new THREE.Mesh(g, materiau(couleurMateriau(d.materiau), estSelectionne("dalles", d.id))), { famille: "dalles", id: d.id });
  }

  // Sols des pièces : une fine surface avec la texture du revêtement
  for (const p of projet.pieces) {
    const forme = new THREE.Shape(p.contour.map((q) => new THREE.Vector2(q.x, q.y)));
    const g = new THREE.ShapeGeometry(forme);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0.02, 0); // légèrement au-dessus de la dalle
    const choisi = estSelectionne("pieces", p.id);
    const mat = materiau(couleurMateriau(p.materiauSol), choisi);
    const tex = choisi ? null : textureSol(p.materiauSol);
    if (tex) {
      mat.map = tex;
      mat.color.set("#ffffff");
    }
    mat.side = THREE.DoubleSide;
    ajouter(new THREE.Mesh(g, mat), { famille: "pieces", id: p.id });
  }

  // Mobilier : des boîtes et des cylindres assemblés (formes du catalogue)
  for (const m of projet.mobilier) {
    const choisi = estSelectionne("mobilier", m.id);
    const sel: Selection = { famille: "mobilier", id: m.id };
    const { solides } = formeMobilier(m);
    const alt = dimensionsMobilier(m).altitude;
    const angle = (m.rotation * Math.PI) / 180;
    // Meuble importé (GLB/OBJ) : son modèle, s'il est chargé dans ce navigateur
    const cle = projet.meublesPerso.find((p) => p.id === m.catalogueId)?.modele3d;
    if (cle) {
      const geos = modeleCharge(cle);
      if (geos === undefined) chargerModele(cle, modeleCharge3D);
      if (geos) {
        const d = dimensionsMobilier(m);
        const couleur = objetCatalogue(m.catalogueId)?.couleurs.principal ?? "#9a7b5a";
        for (const g of geos) {
          const mesh = new THREE.Mesh(g.clone(), materiau(couleur, choisi));
          mesh.scale.set(d.largeur, d.hauteur, d.profondeur);
          mesh.rotation.y = angle;
          mesh.position.set(m.x, alt, -m.y);
          ajouter(mesh, sel);
        }
        continue;
      }
    }
    for (const s of solides) {
      const centre = localVersPlan(m, s.cx, s.cy);
      const mat = materiau(s.couleur, choisi, s.opacite);
      let mesh: THREE.Mesh;
      if (s.t === "b") {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.max(s.dx, 0.002), Math.max(s.dz, 0.002), Math.max(s.dy, 0.002)), mat);
        mesh.position.set(centre.x, alt + s.z + s.dz / 2, -centre.y);
      } else {
        mesh = new THREE.Mesh(new THREE.CylinderGeometry(s.r, s.r, Math.max(s.h, 0.002), s.r > 0.3 ? 24 : 14), mat);
        mesh.position.set(centre.x, alt + s.z + s.h / 2, -centre.y);
      }
      mesh.rotation.y = angle;
      ajouter(mesh, sel);
    }
  }
}
