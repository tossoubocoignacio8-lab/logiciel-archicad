/**
 * modeles3d.ts — LES MODÈLES 3D IMPORTÉS (GLB / OBJ) DES « MES MEUBLES »
 * =======================================================================
 *
 * Un fichier importé reste dans CE navigateur (base IndexedDB « ossature-modeles ») :
 * il n'est jamais envoyé au serveur. Le projet ne garde que sa clé (champ « modele3d »).
 *   - Dans le plan 2D, les façades et l'export IFC, le meuble est une simple boîte
 *     aux dimensions du modèle.
 *   - Dans la vue 3D, le modèle est chargé à la demande (chargeurs three.js importés
 *     seulement à ce moment-là, pour ne pas alourdir la page).
 * Sur un autre ordinateur, le fichier n'existe pas : la boîte s'affiche à la place.
 */

import type * as THREE from "three";

/** Taille maximale d'un fichier importé (les petits processeurs n'aiment pas les gros modèles) */
export const TAILLE_MAX_MODELE = 5 * 1024 * 1024;

const BASE = "ossature-modeles";
const TABLE = "fichiers";

function ouvrir(): Promise<IDBDatabase> {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(TABLE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}

/** Enregistre un fichier importé sous une clé */
export async function enregistrerFichierModele(cle: string, donnees: { nom: string; octets: ArrayBuffer }) {
  const db = await ouvrir();
  await new Promise<void>((ok, ko) => {
    const t = db.transaction(TABLE, "readwrite");
    t.objectStore(TABLE).put(donnees, cle);
    t.oncomplete = () => ok();
    t.onerror = () => ko(t.error);
  });
  db.close();
}

async function lireFichierModele(cle: string): Promise<{ nom: string; octets: ArrayBuffer } | undefined> {
  const db = await ouvrir();
  const r = await new Promise<{ nom: string; octets: ArrayBuffer } | undefined>((ok, ko) => {
    const q = db.transaction(TABLE).objectStore(TABLE).get(cle);
    q.onsuccess = () => ok(q.result);
    q.onerror = () => ko(q.error);
  });
  db.close();
  return r;
}

/**
 * Lit un fichier GLB/GLTF ou OBJ et le ramène à une boîte de 1 × 1 × 1 :
 * centré en X/Z, posé sur Y = 0. Renvoie les géométries (repère three.js, Y en haut)
 * et les proportions d'origine (pour proposer des dimensions).
 */
export async function analyserModele(nom: string, octets: ArrayBuffer): Promise<{ geometries: THREE.BufferGeometry[]; taille: [number, number, number] }> {
  const T = await import("three");
  let racine: THREE.Object3D;
  if (/\.obj$/i.test(nom)) {
    const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js");
    racine = new OBJLoader().parse(new TextDecoder().decode(octets));
  } else {
    const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
    const gltf = await new GLTFLoader().parseAsync(octets, "");
    racine = gltf.scene;
  }
  racine.updateMatrixWorld(true);
  const geometries: THREE.BufferGeometry[] = [];
  racine.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const g = mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);
    // seule la position compte (couleur unie, pas de texture : plus léger)
    for (const a of Object.keys(g.attributes)) if (a !== "position" && a !== "normal") g.deleteAttribute(a);
    geometries.push(g);
  });
  if (!geometries.length) throw new Error("Le fichier ne contient aucun objet 3D.");
  const boite = new T.Box3();
  for (const g of geometries) {
    g.computeBoundingBox();
    boite.union(g.boundingBox!);
  }
  const taille = boite.getSize(new T.Vector3());
  const centre = boite.getCenter(new T.Vector3());
  // fichier corrompu (« v 1e400 NaN … ») : coordonnées infinies ou illisibles → refusé (sinon meuble de « NaN » m)
  if (![taille.x, taille.y, taille.z, centre.x, centre.y, centre.z].every(Number.isFinite) || Math.max(taille.x, taille.y, taille.z) <= 0)
    throw new Error("Le fichier ne contient pas de coordonnées 3D valides.");
  const sx = taille.x || 1, sy = taille.y || 1, sz = taille.z || 1;
  for (const g of geometries) {
    g.translate(-centre.x, -boite.min.y, -centre.z);
    g.scale(1 / sx, 1 / sy, 1 / sz);
    if (!g.attributes.normal) g.computeVertexNormals();
  }
  return { geometries, taille: [taille.x, taille.y, taille.z] };
}

// Modèles déjà chargés (clé → géométries unitaires), et chargements en cours
const CACHE = new Map<string, THREE.BufferGeometry[] | null>();
const EN_COURS = new Map<string, Promise<void>>();

/** Géométries unitaires d'un modèle importé, si elles sont déjà chargées */
export function modeleCharge(cle: string): THREE.BufferGeometry[] | null | undefined {
  return CACHE.get(cle);
}

/** Lance le chargement d'un modèle ; `quandPret` est appelé une fois chargé */
export function chargerModele(cle: string, quandPret: () => void) {
  if (CACHE.has(cle)) return;
  if (!EN_COURS.has(cle)) {
    EN_COURS.set(
      cle,
      lireFichierModele(cle)
        .then(async (f) => {
          CACHE.set(cle, f ? (await analyserModele(f.nom, f.octets)).geometries : null);
        })
        .catch(() => {
          CACHE.set(cle, null); // fichier absent ou illisible : on garde la boîte
        }),
    );
  }
  EN_COURS.get(cle)!.then(quandPret);
}
