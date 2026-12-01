// main.js
// -------
// Ce fichier fait tout le travail de la page web :
//   1. il prépare une scène 3D (avec la bibliothèque three.js) ;
//   2. il lit le fichier public/modeles/piece.ifc (avec la bibliothèque web-ifc) ;
//   3. il transforme chaque élément IFC (mur, porte...) en objet 3D ;
//   4. quand on clique sur un élément, il affiche ses propriétés.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { IfcAPI } from "web-ifc";

// -----------------------------------------------------------------------------
// Adresses des fichiers utilisés.
// BASE_URL vaut "/" en général : ces adresses fonctionnent en local et sur Vercel.
// -----------------------------------------------------------------------------
const BASE = import.meta.env.BASE_URL;
const ADRESSE_MODELE = `${BASE}modeles/piece.ifc`;
const DOSSIER_WASM = `${BASE}wasm/`; // contient web-ifc.wasm (copié par scripts/copier-wasm.js)

// Raccourcis vers les éléments de la page HTML
const zoneScene = document.getElementById("scene");
const statut = document.getElementById("statut");
const panneau = document.getElementById("proprietes");
const contenuPanneau = document.getElementById("contenu-proprietes");

// =============================================================================
// 1. LA SCÈNE 3D
// =============================================================================

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xeef1f4);

// La caméra : c'est "l'œil" qui regarde la scène
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(8, 7, 9);

// Le moteur de rendu : il dessine la scène dans la page
const rendu = new THREE.WebGLRenderer({ antialias: true });
rendu.setPixelRatio(window.devicePixelRatio);
rendu.setSize(window.innerWidth, window.innerHeight);
zoneScene.appendChild(rendu.domElement);

// Les contrôles : tourner (clic gauche), zoomer (molette), déplacer (clic droit)
const controles = new OrbitControls(camera, rendu.domElement);
controles.enableDamping = true; // mouvement plus doux

// Les lumières
scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 2.0));
const soleil = new THREE.DirectionalLight(0xffffff, 1.5);
soleil.position.set(10, 15, 8);
scene.add(soleil);

// Une grille au sol (1 case = 1 mètre)
const grille = new THREE.GridHelper(30, 30, 0xb0b8c0, 0xd5dbe0);
grille.position.y = -0.21; // juste sous la dalle
scene.add(grille);

// Quand la fenêtre change de taille, on adapte l'affichage
window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  rendu.setSize(window.innerWidth, window.innerHeight);
});

// La boucle d'animation : redessine la scène environ 60 fois par seconde
function animer() {
  requestAnimationFrame(animer);
  controles.update();
  rendu.render(scene, camera);
}
animer();

// Couleurs choisies pour chaque type d'élément (vous pouvez les changer !)
// Format : 0xRRVVBB (rouge, vert, bleu en hexadécimal)
const COULEURS = {
  IFCWALL: { couleur: 0xe8dcc8, opacite: 1 },   // murs : beige
  IFCSLAB: { couleur: 0x9aa3ad, opacite: 1 },   // dalle : gris
  IFCDOOR: { couleur: 0x8b5a2b, opacite: 1 },   // porte : bois
  IFCWINDOW: { couleur: 0x7fb8e6, opacite: 0.6 }, // fenêtre : bleu vitré, transparent
};

// =============================================================================
// 2. LECTURE DU FICHIER IFC AVEC WEB-IFC
// =============================================================================

const ifc = new IfcAPI();
let idModele = null; // numéro du modèle ouvert dans web-ifc

// Groupe qui contient tous les objets 3D du modèle
const groupeModele = new THREE.Group();
scene.add(groupeModele);

async function chargerModele() {
  // On indique où se trouve le fichier .wasm, puis on démarre web-ifc
  ifc.SetWasmPath(DOSSIER_WASM, true);
  await ifc.Init(undefined, true); // true = un seul processus (plus simple, marche partout)

  // On télécharge le fichier IFC
  const reponse = await fetch(ADRESSE_MODELE);
  if (!reponse.ok) throw new Error(`Fichier introuvable : ${ADRESSE_MODELE}`);
  const donnees = new Uint8Array(await reponse.arrayBuffer());

  // On l'ouvre dans web-ifc
  idModele = ifc.OpenModel(donnees);

  // web-ifc nous donne la géométrie de chaque élément, un par un
  ifc.StreamAllMeshes(idModele, (maillage) => {
    const idElement = maillage.expressID; // numéro unique de l'élément dans le fichier IFC
    const geometries = maillage.geometries;
    // Le type de l'élément (IFCWALL, IFCDOOR...), pour choisir sa couleur
    const typeElement = ifc.GetNameFromTypeCode(ifc.GetLineType(idModele, idElement));

    for (let i = 0; i < geometries.size(); i++) {
      const morceau = geometries.get(i);
      const geometrieIfc = ifc.GetGeometry(idModele, morceau.geometryExpressID);

      // Les points (sommets) et les triangles de la forme
      const sommets = ifc.GetVertexArray(geometrieIfc.GetVertexData(), geometrieIfc.GetVertexDataSize());
      const indices = ifc.GetIndexArray(geometrieIfc.GetIndexData(), geometrieIfc.GetIndexDataSize());

      // Chaque sommet = 6 nombres : position (x, y, z) puis normale (nx, ny, nz)
      const positions = new Float32Array(sommets.length / 2);
      const normales = new Float32Array(sommets.length / 2);
      for (let j = 0; j < sommets.length; j += 6) {
        positions.set(sommets.subarray(j, j + 3), j / 2);
        normales.set(sommets.subarray(j + 3, j + 6), j / 2);
      }

      const geometrie = new THREE.BufferGeometry();
      geometrie.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geometrie.setAttribute("normal", new THREE.BufferAttribute(normales, 3));
      geometrie.setIndex(new THREE.BufferAttribute(indices, 1));

      // La couleur : celle du tableau COULEURS, sinon celle du fichier IFC
      const c = morceau.color;
      const choix = COULEURS[typeElement.toUpperCase()] ?? { couleur: new THREE.Color(c.x, c.y, c.z), opacite: c.w };
      const materiau = new THREE.MeshLambertMaterial({
        color: choix.couleur,
        transparent: choix.opacite < 1,
        opacity: choix.opacite,
        side: THREE.DoubleSide,
      });

      const objet = new THREE.Mesh(geometrie, materiau);
      // La position de l'élément dans l'espace
      objet.applyMatrix4(new THREE.Matrix4().fromArray(morceau.flatTransformation));
      // On retient le numéro IFC pour le retrouver quand on clique dessus
      objet.userData.idElement = idElement;
      groupeModele.add(objet);

      geometrieIfc.delete(); // libère la mémoire
    }
  });

  cadrerCamera();
  const nb = new Set(groupeModele.children.map((o) => o.userData.idElement)).size;
  statut.textContent = `Modèle chargé : ${nb} éléments`;
}

// Place la caméra pour voir tout le modèle
function cadrerCamera() {
  const boite = new THREE.Box3().setFromObject(groupeModele);
  const centre = boite.getCenter(new THREE.Vector3());
  const taille = boite.getSize(new THREE.Vector3()).length();
  controles.target.copy(centre);
  camera.position.copy(centre).add(new THREE.Vector3(0.9, 0.8, 1.0).multiplyScalar(taille));
  controles.update();
}

// =============================================================================
// 3. CLIC SUR UN ÉLÉMENT : SURBRILLANCE + PROPRIÉTÉS
// =============================================================================

const lanceurDeRayon = new THREE.Raycaster();
const souris = new THREE.Vector2();
let selection = []; // objets 3D actuellement en surbrillance

// On distingue un vrai "clic" d'un glisser (pour tourner autour du modèle)
let departClic = null;
rendu.domElement.addEventListener("pointerdown", (e) => (departClic = { x: e.clientX, y: e.clientY }));
rendu.domElement.addEventListener("pointerup", (e) => {
  if (!departClic || e.button !== 0) return;
  const distance = Math.hypot(e.clientX - departClic.x, e.clientY - departClic.y);
  if (distance < 5) cliquer(e);
});

async function cliquer(evenement) {
  // Position de la souris, convertie entre -1 et 1
  const cadre = rendu.domElement.getBoundingClientRect();
  souris.x = ((evenement.clientX - cadre.left) / cadre.width) * 2 - 1;
  souris.y = -((evenement.clientY - cadre.top) / cadre.height) * 2 + 1;

  // On "lance un rayon" depuis la caméra et on regarde ce qu'il touche
  lanceurDeRayon.setFromCamera(souris, camera);
  const touches = lanceurDeRayon.intersectObjects(groupeModele.children, false);

  enleverSurbrillance();
  if (touches.length === 0) {
    panneau.hidden = true;
    return;
  }

  const idElement = touches[0].object.userData.idElement;
  mettreEnSurbrillance(idElement);
  await afficherProprietes(idElement);
}

function mettreEnSurbrillance(idElement) {
  selection = groupeModele.children.filter((o) => o.userData.idElement === idElement);
  for (const objet of selection) objet.material.emissive.setHex(0x2d6cdf);
}

function enleverSurbrillance() {
  for (const objet of selection) objet.material.emissive.setHex(0x000000);
  selection = [];
}

// Transforme une valeur IFC en texte lisible
function texte(valeur) {
  if (valeur === null || valeur === undefined) return "—";
  if (typeof valeur === "object" && "value" in valeur) valeur = valeur.value;
  if (typeof valeur === "number") return Number.isInteger(valeur) ? String(valeur) : valeur.toFixed(2);
  if (valeur === true || valeur === "T") return "Oui";
  if (valeur === false || valeur === "F") return "Non";
  return String(valeur);
}

// Crée un petit tableau HTML à partir d'une liste [nom, valeur]
function tableau(lignes) {
  const table = document.createElement("table");
  for (const [nom, valeur] of lignes) {
    const tr = table.insertRow();
    tr.insertCell().textContent = nom;
    tr.insertCell().textContent = texte(valeur);
  }
  return table;
}

async function afficherProprietes(idElement) {
  // Les informations de base de l'élément
  const element = await ifc.properties.getItemProperties(idModele, idElement);
  const type = ifc.GetNameFromTypeCode(ifc.GetLineType(idModele, idElement));

  contenuPanneau.innerHTML = "";
  const titre = document.createElement("h2");
  titre.textContent = texte(element.Name);
  contenuPanneau.appendChild(titre);

  const infos = [
    ["Type IFC", type],
    ["Identifiant (GlobalId)", element.GlobalId],
    ["Numéro dans le fichier", idElement],
  ];
  if (element.OverallWidth) infos.push(["Largeur (m)", element.OverallWidth]);
  if (element.OverallHeight) infos.push(["Hauteur (m)", element.OverallHeight]);
  contenuPanneau.appendChild(tableau(infos));

  // Les "jeux de propriétés" (Psets) attachés à l'élément
  const psets = await ifc.properties.getPropertySets(idModele, idElement, true);
  for (const pset of psets) {
    if (!pset.HasProperties) continue;
    const sousTitre = document.createElement("h3");
    sousTitre.textContent = texte(pset.Name);
    contenuPanneau.appendChild(sousTitre);
    const lignes = pset.HasProperties.map((p) => [texte(p.Name), p.NominalValue]);
    contenuPanneau.appendChild(tableau(lignes));
  }

  panneau.hidden = false;
}

document.getElementById("fermer").addEventListener("click", () => {
  panneau.hidden = true;
  enleverSurbrillance();
});

// =============================================================================
// 4. C'EST PARTI !
// =============================================================================

chargerModele().catch((erreur) => {
  console.error(erreur);
  statut.textContent = "Erreur : " + erreur.message;
  statut.style.color = "#c62828";
});
