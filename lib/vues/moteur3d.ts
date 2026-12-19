/**
 * moteur3d.ts — LE MOTEUR DE LA VUE 3D (three.js, dans le navigateur)
 *
 * Principes pour rester fluide sur un portable modeste (Core i3, carte graphique intégrée) :
 *  - RENDU À LA DEMANDE : on ne redessine que si quelque chose bouge (caméra, transition,
 *    visite, animation). Une scène immobile ne coûte rien ;
 *  - trois niveaux de QUALITÉ (Basse, Moyenne, Haute) choisis automatiquement d'après la carte
 *    graphique, et abaissés tout seuls si l'image passe sous 30 images par seconde ;
 *  - géométries fusionnées et meubles instanciés (voir scene3d.ts).
 *
 * Repère three.js : X = est, Y = HAUT, Z = sud (z = -y du plan).
 */

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { Projet } from "@/lib/modele/schema";
import { centrePolygone, surfacePolygone } from "@/lib/modele/geometrie";
import { melanger } from "@/lib/catalogue";
import { lumieresReelles } from "./scene3d-v2";
import { construireScene, contourElement, elementTouche, libererScene, teinterElement, type Coloration, type Scene3D } from "./scene3d";

export type Qualite = "basse" | "moyenne" | "haute";
export type NomVue = "iso" | "dessus" | "nord" | "sud" | "est" | "ouest" | "recentrer";
export type Coupe = { actif: boolean; axe: "horizontale" | "verticale"; valeur: number };
export type ModeNiveaux = "tous" | "isole" | "eclate";
/** Écart ajouté entre deux niveaux dans la vue éclatée (m) */
const ECART_ECLATE = 3;

/** Halo radial (texture partagée) pour simuler la lumière sans calcul d'éclairage */
let textureHalo: THREE.CanvasTexture | null = null;
function halo(): THREE.CanvasTexture {
  if (textureHalo) return textureHalo;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.55)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  textureHalo = new THREE.CanvasTexture(c);
  return textureHalo;
}

export const NIVEAUX: Qualite[] = ["basse", "moyenne", "haute"];
export const NOMS_QUALITE: Record<Qualite, string> = { basse: "Basse", moyenne: "Moyenne", haute: "Haute" };

/** Qualité proposée d'après la carte graphique (nom donné par le navigateur) */
export function detecterQualite(gl: WebGLRenderingContext | WebGL2RenderingContext | null): { qualite: Qualite; carte: string } {
  if (!gl) return { qualite: "basse", carte: "inconnue" };
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const carte = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  const coeurs = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4;
  const tactile = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(carte)) return { qualite: "basse", carte };
  if (tactile) return { qualite: "basse", carte };
  if (/nvidia|geforce|quadro|radeon rx|radeon pro|apple m\d|apple gpu/i.test(carte) && coeurs >= 6) return { qualite: "haute", carte };
  if (/intel|uhd|iris|hd graphics|mali|adreno|powervr|radeon/i.test(carte)) return { qualite: coeurs <= 2 ? "basse" : "moyenne", carte };
  return { qualite: "moyenne", carte };
}

/** Luminance (0 à 1) d'une couleur #RRGGBB */
export function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** Couleur des arêtes : foncées sur un thème clair, claires sur un thème sombre */
export function couleurAretes(fond: string): { couleur: string; opacite: number } {
  return luminance(fond) > 0.35 ? { couleur: "#1b2430", opacite: 0.5 } : { couleur: "#e6edf5", opacite: 0.45 };
}

const facile = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

type Rappels = {
  onSelection: (cle: string | null) => void;
  onQualiteAuto?: (q: Qualite, raison: string) => void;
  onVisite?: (actif: boolean) => void;
  onMesure?: (distance: number | null, points: number) => void;
};

export type Stats = { fps: number; qualite: Qualite; appels: number; triangles: number; rendus: number; carte: string; elements: number };

export class Moteur3D {
  readonly rendu: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controles: OrbitControls;
  private el: HTMLElement;
  private rappels: Rappels;
  private hemi: THREE.HemisphereLight;
  private soleil: THREE.DirectionalLight;
  private sol: THREE.Mesh;
  private env: THREE.Texture | null = null;
  private composer: EffectComposer | null = null;
  private construite: Scene3D | null = null;
  private dernierProjet: Projet | null = null;
  private coloration: Coloration = "materiaux";
  private clesConnues: Set<string> | null = null;
  private raf = 0;
  private continu = false; // rotation automatique (projet validé)
  private transition: { de: THREE.Vector3; a: THREE.Vector3; cibleDe: THREE.Vector3; cibleA: THREE.Vector3; debut: number; duree: number } | null = null;
  private apparition: { debut: number; objets: THREE.Object3D[] } | null = null;
  private animCoupe: { de: number; a: number; debut: number } | null = null;
  // état d'affichage
  qualite: Qualite = "moyenne";
  auto = true;
  carte = "";
  private fond = "#e9eef3";
  private accent = "#2563eb";
  private toitVisible = false;
  private mobilierVisible = true;
  private rayonsX = false;
  private coupe: Coupe = { actif: false, axe: "horizontale", valeur: 1.2 };
  private plan = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.2);
  private soleilDir = new THREE.Vector3(0.4, 0.8, 0.3);
  private soleilHaut = true;
  // sélection et survol
  private selection: string | null = null;
  private survol: string | null = null;
  private contour: THREE.Group | null = null;
  // mesure
  private mesureActive = false;
  private pointsMesure: THREE.Vector3[] = [];
  private objetsMesure = new THREE.Group();
  etiquetteMesure: HTMLElement | null = null;
  // visite
  private visite: null | { yaw: number; pitch: number; touches: Set<string>; avant: { pos: THREE.Vector3; cible: THREE.Vector3 }; dernier: number } = null;
  // mesure des images par seconde
  private chaine = { debut: 0, images: 0 };
  private lentes = 0;
  fps = 0;
  rendus = 0;
  private libere = false;
  // V2 : niveaux (tous, isolé, vue éclatée animée) et mode Nuit
  private modeNiveaux: { mode: ModeNiveaux; niveauId: string | null } = { mode: "tous", niveauId: null };
  private eclat = { k: 0, de: 0, a: 0, debut: 0, anime: false };
  private nuit = false;
  private nuitObjets: THREE.Object3D[] = [];
  private fondJour: THREE.Texture | THREE.Color | null = null;
  /** lumières réelles utilisées la nuit (les autres sont simulées par des halos) */
  nbLumieresReelles = 0;

  constructor(el: HTMLElement, rappels: Rappels, o: { fond: string; accent: string; qualite: Qualite | "auto" }) {
    this.el = el;
    this.rappels = rappels;
    this.rendu = new THREE.WebGLRenderer({ antialias: true, powerPreference: "default", preserveDrawingBuffer: true });
    this.rendu.toneMapping = THREE.NeutralToneMapping;
    this.rendu.toneMappingExposure = 1.15;
    this.rendu.shadowMap.enabled = true;
    this.rendu.shadowMap.type = THREE.PCFShadowMap;
    this.rendu.localClippingEnabled = true;
    this.rendu.setSize(el.clientWidth || 1, el.clientHeight || 1);
    el.appendChild(this.rendu.domElement);
    this.rendu.domElement.style.touchAction = "none";
    const d = detecterQualite(this.rendu.getContext());
    this.carte = d.carte;
    this.auto = o.qualite === "auto";
    this.qualite = o.qualite === "auto" ? d.qualite : o.qualite;

    this.camera = new THREE.PerspectiveCamera(45, (el.clientWidth || 1) / (el.clientHeight || 1), 0.1, 800);
    this.camera.position.set(15, 12, 15);

    // Lumière : ciel doux + soleil directionnel (ombres douces)
    this.hemi = new THREE.HemisphereLight("#eef4ff", "#b8ad9c", 1.0);
    this.scene.add(this.hemi);
    this.soleil = new THREE.DirectionalLight("#fff3df", 2.4);
    this.soleil.shadow.bias = -0.0004;
    this.soleil.shadow.normalBias = 0.03;
    this.soleil.shadow.radius = 3;
    this.scene.add(this.soleil, this.soleil.target);

    // Sol extérieur discret
    this.sol = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.MeshStandardMaterial({ color: "#dfe4da", roughness: 1 }));
    this.sol.rotation.x = -Math.PI / 2;
    this.sol.position.y = -0.21;
    this.sol.receiveShadow = true;
    this.sol.raycast = () => {};
    this.scene.add(this.sol);
    this.scene.add(this.objetsMesure);

    // Caméra fluide : inertie, zoom vers le curseur
    this.controles = new OrbitControls(this.camera, this.rendu.domElement);
    this.controles.enableDamping = true;
    this.controles.dampingFactor = 0.12;
    this.controles.zoomToCursor = true;
    this.controles.screenSpacePanning = true;
    this.controles.maxPolarAngle = Math.PI / 2 - 0.02; // on ne passe pas sous le sol
    this.controles.minDistance = 1.5;
    this.controles.maxDistance = 300;
    this.controles.addEventListener("change", () => this.demander());

    this.setFond(o.fond, o.accent);
    this.appliquerQualite(this.qualite);
    this.ecouter();
    (window as unknown as { __ossature3d?: unknown }).__ossature3d = this;
  }

  // ==========================================================================
  // Construction et mise à jour
  // ==========================================================================

  /** (Re)construit le bâtiment. `animer` : les éléments nouveaux apparaissent en douceur */
  charger(projet: Projet, o: { coloration: Coloration; animer: boolean; cadrer?: boolean }) {
    this.dernierProjet = projet;
    const recoloration = o.coloration !== this.coloration;
    this.coloration = o.coloration;
    const ancien = this.construite;
    // éléments nouveaux depuis la dernière construction
    const cles = new Set<string>();
    for (const m of projet.murs) cles.add(`murs:${m.id}`);
    for (const p of projet.portes) cles.add(`portes:${p.id}`);
    for (const f of projet.fenetres) cles.add(`fenetres:${f.id}`);
    for (const d of projet.dalles) cles.add(`dalles:${d.id}`);
    for (const p of projet.pieces) cles.add(`pieces:${p.id}`);
    for (const m of projet.mobilier) cles.add(`mobilier:${m.id}`);
    const nouveaux = new Set<string>();
    if (o.animer && this.clesConnues && !recoloration) for (const c of cles) if (!this.clesConnues.has(c)) nouveaux.add(c);
    if (nouveaux.size > 400) nouveaux.clear();
    this.clesConnues = cles;

    const a = couleurAretes(this.fond);
    const s = construireScene(projet, {
      coloration: o.coloration,
      nouveaux,
      couleurAretes: a.couleur,
      opaciteAretes: a.opacite,
      modeleCharge: () => this.dernierProjet && this.charger(this.dernierProjet, { coloration: this.coloration, animer: false }),
    });
    if (ancien) libererScene(ancien);
    this.construite = s;
    this.scene.add(s.groupe);
    this.contour = null;
    s.toit.visible = this.toitVisible;
    this.appliquerAffichage();
    if (this.selection && !s.elements.has(this.selection)) this.selection = null;
    if (this.survol && !s.elements.has(this.survol)) this.survol = null;
    this.majTeintes(null);
    this.ajusterOmbres();
    this.appliquerNiveaux();
    if (this.nuit) this.appliquerNuit();
    // nouveau bâtiment (fichier ouvert, conception de l'IA) : on recadre
    const tailleA = ancien?.boite.getSize(new THREE.Vector3()), tailleB = s.boite.getSize(new THREE.Vector3());
    const change = !!ancien && !!tailleA && (Math.abs(tailleA.x - tailleB.x) > 3 || Math.abs(tailleA.z - tailleB.z) > 3 || Math.abs(tailleA.y - tailleB.y) > 2 || ancien.boite.getCenter(new THREE.Vector3()).distanceTo(s.boite.getCenter(new THREE.Vector3())) > 4);
    if (o.cadrer || change) this.cadrer();
    const objets = s.simples.filter((m) => m.userData.apparition);
    if (objets.length) {
      objets.forEach((m) => (m.scale.y = 0.02));
      this.apparition = { debut: performance.now(), objets };
    }
    this.demander();
  }

  get stats(): Stats {
    return {
      fps: Math.round(this.fps),
      qualite: this.qualite,
      appels: this.rendu.info.render.calls,
      triangles: this.rendu.info.render.triangles,
      rendus: this.rendus,
      carte: this.carte,
      elements: this.construite?.stats.elements ?? 0,
    };
  }

  get legende() {
    return this.construite?.legende ?? [];
  }

  /** Nom lisible d'un élément (panneau d'information) */
  nomElement(cle: string) {
    return this.construite?.elements.get(cle)?.nom ?? null;
  }

  setFond(fond: string, accent: string) {
    this.fond = fond;
    this.accent = accent;
    const clair = luminance(fond) > 0.35;
    // ciel : léger dégradé vertical selon le thème
    const c = document.createElement("canvas");
    c.width = 2;
    c.height = 256;
    const ctx = c.getContext("2d")!;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, clair ? melanger(fond, "#8fb8e0", 0.45) : melanger(fond, "#2a4a72", 0.45));
    g.addColorStop(0.75, clair ? melanger(fond, "#ffffff", 0.35) : melanger(fond, "#ffffff", 0.06));
    g.addColorStop(1, clair ? melanger(fond, "#ffffff", 0.4) : melanger(fond, "#ffffff", 0.08));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 2, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    (this.scene.background as THREE.Texture | null)?.dispose?.();
    this.scene.background = t;
    (this.sol.material as THREE.MeshStandardMaterial).color.set(clair ? melanger(fond, "#a7b39a", 0.35) : melanger(fond, "#4a5446", 0.55));
    const a = couleurAretes(fond);
    this.construite?.groupe.traverse((x) => {
      if (x.userData.aretes) {
        const m = (x as THREE.LineSegments).material as THREE.LineBasicMaterial;
        m.color.set(a.couleur);
        m.opacity = x.userData.cat === "mobilier" ? a.opacite * 0.7 : a.opacite;
      }
    });
    if (this.selection) this.majTeintes(null);
    this.demander();
  }

  // ==========================================================================
  // Qualité
  // ==========================================================================

  setQualite(q: Qualite | "auto") {
    if (q === "auto") {
      this.auto = true;
      q = detecterQualite(this.rendu.getContext()).qualite;
    } else this.auto = false;
    this.lentes = 0;
    this.appliquerQualite(q);
  }

  private appliquerQualite(q: Qualite) {
    this.qualite = q;
    const dpr = window.devicePixelRatio || 1;
    // résolution adaptée à l'écran (plafonnée pour épargner les petites cartes graphiques)
    this.rendu.setPixelRatio(q === "basse" ? Math.min(dpr, 1) : q === "moyenne" ? Math.min(dpr, 1.25) : Math.min(dpr, 2));
    this.soleil.castShadow = q !== "basse" && this.soleilHaut;
    const taille = q === "haute" ? 2048 : 1024;
    if (this.soleil.shadow.mapSize.x !== taille) {
      this.soleil.shadow.mapSize.set(taille, taille);
      this.soleil.shadow.map?.dispose();
      this.soleil.shadow.map = null;
    }
    // reflets doux (environnement) en Moyenne et Haute seulement
    if (q !== "basse" && !this.env) {
      const pmrem = new THREE.PMREMGenerator(this.rendu);
      this.env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    }
    this.scene.environment = q === "basse" ? null : this.env;
    this.scene.environmentIntensity = 0.25;
    this.hemi.intensity = q === "basse" ? 1.45 : 0.7;
    // occlusion ambiante légère en Haute seulement
    this.composer?.dispose();
    this.composer = null;
    if (q === "haute") {
      const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
      const cible = new THREE.WebGLRenderTarget(w, h, { samples: 4, type: THREE.HalfFloatType });
      const comp = new EffectComposer(this.rendu, cible);
      comp.addPass(new RenderPass(this.scene, this.camera));
      const ao = new GTAOPass(this.scene, this.camera, w, h);
      ao.blendIntensity = 0.6;
      ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1, thickness: 1, scale: 1, samples: 8 });
      comp.addPass(ao);
      comp.addPass(new OutputPass());
      comp.setPixelRatio(this.rendu.getPixelRatio());
      comp.setSize(w, h);
      this.composer = comp;
    }
    this.redimensionner();
  }

  /** Mesure des images par seconde pendant que ça bouge ; baisse automatique sous 30 i/s */
  private compterImage(t: number) {
    if (!this.chaine.debut) this.chaine = { debut: t, images: 0 };
    this.chaine.images++;
    const duree = t - this.chaine.debut;
    if (duree >= 1000) {
      this.fps = (this.chaine.images * 1000) / duree;
      this.chaine = { debut: t, images: 0 };
      if (this.auto && this.fps < 30) {
        this.lentes++;
        const i = NIVEAUX.indexOf(this.qualite);
        if (this.lentes >= 2 && i > 0) {
          this.lentes = 0;
          this.appliquerQualite(NIVEAUX[i - 1]);
          this.rappels.onQualiteAuto?.(this.qualite, `${Math.round(this.fps)} images/s`);
        }
      } else this.lentes = 0;
    }
  }

  /** Mesure (pour les tests) : fait tourner la caméra pendant `ms` et renvoie les images par seconde */
  mesurerFps(ms = 3000): Promise<number> {
    return new Promise((ok) => {
      const debut = performance.now();
      let images = 0;
      const angle0 = Math.atan2(this.camera.position.z - this.controles.target.z, this.camera.position.x - this.controles.target.x);
      const r = Math.hypot(this.camera.position.z - this.controles.target.z, this.camera.position.x - this.controles.target.x);
      const tour = () => {
        const t = performance.now();
        const a = angle0 + ((t - debut) / 1000) * 0.8;
        this.camera.position.set(this.controles.target.x + r * Math.cos(a), this.camera.position.y, this.controles.target.z + r * Math.sin(a));
        this.camera.lookAt(this.controles.target);
        this.rendre();
        images++;
        if (t - debut < ms) requestAnimationFrame(tour);
        else ok((images * 1000) / (t - debut));
      };
      requestAnimationFrame(tour);
    });
  }

  // ==========================================================================
  // Soleil
  // ==========================================================================

  /** Direction du soleil dans le repère du plan (x est, y nord, z haut) */
  setSoleil(dir: { x: number; y: number; z: number }) {
    this.soleilDir.set(dir.x, dir.z, -dir.y).normalize();
    this.soleilHaut = dir.z > 0.01;
    const bas = Math.max(0, Math.min(1, dir.z / 0.25)); // le soleil faiblit près de l'horizon
    this.soleil.intensity = this.soleilHaut ? 0.7 + 2.3 * bas : 0;
    this.soleil.color.set(bas < 0.6 ? "#ffd7a8" : "#fff3df");
    this.hemi.intensity = (this.qualite === "basse" ? 1.45 : 0.7) * (this.soleilHaut ? 1 : 0.6);
    this.soleil.castShadow = this.qualite !== "basse" && this.soleilHaut;
    this.ajusterOmbres();
    this.demander();
  }

  /** Cadre des ombres ajusté au bâtiment (ombres nettes sans gaspiller la texture d'ombre) */
  private ajusterOmbres() {
    const b = this.construite?.boite ?? new THREE.Box3(new THREE.Vector3(0, 0, -8), new THREE.Vector3(10, 3, 0));
    const centre = b.getCenter(new THREE.Vector3());
    const r = b.getSize(new THREE.Vector3()).length() / 2 + 3;
    this.soleil.target.position.copy(centre);
    this.soleil.position.copy(centre).addScaledVector(this.soleilDir, r + 20);
    const cam = this.soleil.shadow.camera;
    cam.left = -r;
    cam.right = r;
    cam.top = r;
    cam.bottom = -r;
    cam.near = 1;
    cam.far = 2 * r + 40;
    cam.updateProjectionMatrix();
    this.soleil.target.updateMatrixWorld();
  }

  // ==========================================================================
  // Outils d'affichage
  // ==========================================================================

  setAffichage(o: { toit?: boolean; mobilier?: boolean; rayonsX?: boolean; coupe?: Coupe }) {
    if (o.toit !== undefined) this.toitVisible = o.toit;
    if (o.mobilier !== undefined) this.mobilierVisible = o.mobilier;
    if (o.rayonsX !== undefined) this.rayonsX = o.rayonsX;
    if (o.coupe) {
      const avant = this.coupe;
      this.coupe = o.coupe;
      // à l'activation, le plan de coupe descend du haut du bâtiment (animation)
      if (o.coupe.actif && (!avant.actif || avant.axe !== o.coupe.axe)) {
        const [mn, mx] = this.bornesCoupe(o.coupe.axe);
        this.animCoupe = { de: o.coupe.axe === "horizontale" ? mx : mn, a: o.coupe.valeur, debut: performance.now() };
      }
    }
    this.appliquerAffichage();
    this.demander();
  }

  /** Bornes du curseur de coupe (en mètres) */
  bornesCoupe(axe: Coupe["axe"]): [number, number] {
    const b = this.construite?.boite;
    if (!b) return axe === "horizontale" ? [0.1, 3] : [0, 10];
    return axe === "horizontale" ? [0.1, Math.round((b.max.y + 0.2) * 10) / 10] : [Math.floor(b.min.x * 10) / 10, Math.ceil(b.max.x * 10) / 10];
  }

  private majPlanCoupe(v: number) {
    if (this.coupe.axe === "horizontale") this.plan.set(new THREE.Vector3(0, -1, 0), v); // garde ce qui est sous v
    else this.plan.set(new THREE.Vector3(-1, 0, 0), v); // garde ce qui est à l'ouest de v
  }

  private appliquerAffichage() {
    const s = this.construite;
    if (!s) return;
    s.toit.visible = this.toitVisible;
    if (!this.animCoupe) this.majPlanCoupe(this.coupe.valeur);
    const plans = this.coupe.actif ? [this.plan] : [];
    const murs = new Set(["porteur", "cloison", "menuiserie", "dalle", "toit"]);
    s.groupe.traverse((x) => {
      const cat = x.userData.cat as string | undefined;
      if (!cat) return;
      if (cat === "mobilier" && !x.parent?.userData.cat) x.visible = this.mobilierVisible;
      const m = (x as THREE.Mesh).material as THREE.Material | undefined;
      if (!m) return;
      m.clippingPlanes = plans;
      if (x.userData.aretes) return;
      const base = (m.userData.opaciteBase as number | undefined) ?? 1;
      const transparent = (this.rayonsX && murs.has(cat)) || base < 1;
      const opacite = this.rayonsX && murs.has(cat) ? (cat === "dalle" ? 0.45 : 0.16) : base;
      if (m.transparent !== transparent) {
        m.transparent = transparent;
        m.needsUpdate = true;
      }
      m.opacity = opacite;
      m.depthWrite = !transparent;
      (x as THREE.Mesh).castShadow = !(this.rayonsX && murs.has(cat)) && cat !== "vitrage" && cat !== "sol";
    });
    if (this.contour) this.contour.traverse((x) => ((x as THREE.LineSegments).material as THREE.Material | undefined) && (((x as THREE.LineSegments).material as THREE.Material).clippingPlanes = plans));
  }

  // ==========================================================================
  // Caméra : cadrage, vues rapides avec transition
  // ==========================================================================

  // ==========================================================================
  // V2 : niveaux (tous / isolé / éclaté) et mode Jour / Nuit
  // ==========================================================================

  /** Liste des niveaux construits (pour l'interface) */
  get niveaux() {
    return (this.construite?.niveaux ?? []).map((n) => ({ id: n.id, nom: n.nom, altitude: n.altitude }));
  }

  setNiveaux(mode: ModeNiveaux, niveauId: string | null = null) {
    const avant = this.modeNiveaux.mode;
    this.modeNiveaux = { mode, niveauId };
    const cible = mode === "eclate" ? 1 : 0;
    if ((avant === "eclate") !== (mode === "eclate") || this.eclat.a !== cible) {
      this.eclat = { k: this.eclat.k, de: this.eclat.k, a: cible, debut: performance.now(), anime: true };
      if (this.construite && this.construite.niveaux.length > 1 && !this.visite) this.vue("recentrer");
    }
    this.appliquerNiveaux();
    this.demander();
  }

  private appliquerNiveaux() {
    const s = this.construite;
    if (!s) return;
    const { mode, niveauId } = this.modeNiveaux;
    const visible = (id: string) => mode !== "isole" || !niveauId || id === niveauId || !s.niveaux.some((n) => n.id === niveauId);
    for (const n of s.niveaux) {
      n.groupe.visible = visible(n.id);
      n.toit.visible = visible(n.id);
    }
    for (const c of s.toit.children) if (c.userData.niveauId) c.visible = visible(c.userData.niveauId as string);
    this.placerNiveaux();
  }

  /** Décale chaque niveau vers le haut selon l'avancement de la vue éclatée */
  private placerNiveaux() {
    const s = this.construite;
    if (!s) return;
    const rang = new Map(s.niveaux.map((n, i) => [n.id, i]));
    const dy = (id: string | undefined) => (id && rang.has(id) ? rang.get(id)! * ECART_ECLATE * this.eclat.k : 0);
    for (const n of s.niveaux) n.groupe.position.y = dy(n.id);
    for (const c of s.toit.children) c.position.y = dy(c.userData.niveauId as string | undefined);
  }

  get estNuit() {
    return this.nuit;
  }

  setNuit(actif: boolean) {
    if (actif === this.nuit) return;
    this.nuit = actif;
    if (actif) {
      this.fondJour = this.scene.background as THREE.Texture | THREE.Color | null;
      this.appliquerNuit();
    } else {
      this.viderNuit();
      this.hemi.color.set("#eef4ff");
      this.scene.background = this.fondJour;
      this.setFond(this.fond, this.accent);
      this.appliquerQualite(this.qualite);
      this.setSoleil({ x: this.soleilDir.x, y: -this.soleilDir.z, z: this.soleilDir.y });
    }
    this.demander();
  }

  private viderNuit() {
    for (const o of this.nuitObjets) {
      o.parent?.remove(o);
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      ((Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) as THREE.Material[]).forEach((x) => x.dispose());
    }
    this.nuitObjets = [];
    this.nbLumieresReelles = 0;
    this.construite?.groupe.traverse((x) => {
      const mt = (x as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (mt?.userData?.lumineux) mt.emissiveIntensity = 0;
    });
  }

  /** Nuit : ciel sombre, soleil éteint, luminaires allumés (quelques lumières réelles, le reste en halos) */
  private appliquerNuit() {
    const s = this.construite;
    this.viderNuit();
    this.scene.background = new THREE.Color("#0b1222");
    this.scene.environment = null;
    this.soleil.intensity = 0;
    this.soleil.castShadow = false;
    this.hemi.intensity = this.qualite === "basse" ? 0.55 : 0.4; // clair de lune
    this.hemi.color.set("#7f93c9");
    (this.sol.material as THREE.MeshStandardMaterial).color.set("#2b3326");
    if (!s) return;
    s.groupe.traverse((x) => {
      const mt = (x as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (mt?.userData?.lumineux) mt.emissiveIntensity = 2.2;
    });
    const projet = this.dernierProjet;
    const max = projet ? lumieresReelles(projet, this.qualite) : 2;
    // les lumières réelles vont aux points les plus puissants (niveau isolé en priorité)
    const iso = this.modeNiveaux.mode === "isole" ? this.modeNiveaux.niveauId : null;
    const tries = [...s.lumieres].sort((a, b) => Number(b.niveauId === iso) - Number(a.niveauId === iso) || b.flux - a.flux);
    const reelles = new Set(tries.slice(0, max).map((l) => l.cle));
    this.nbLumieresReelles = Math.min(max, tries.length);
    for (const n of s.niveaux) {
      const ici = s.lumieres.filter((l) => l.niveauId === n.id);
      if (!ici.length) continue;
      // halos : un seul objet Points par niveau (un appel de dessin)
      const pos = new Float32Array(ici.length * 3), col = new Float32Array(ici.length * 3);
      const c = new THREE.Color();
      ici.forEach((l, i) => {
        pos.set([l.pos.x, l.pos.y + 0.08, l.pos.z], i * 3);
        c.set(l.couleur);
        col.set([c.r, c.g, c.b], i * 3);
      });
      const gp = new THREE.BufferGeometry();
      gp.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      gp.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const pts = new THREE.Points(gp, new THREE.PointsMaterial({ size: 0.9, map: halo(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
      pts.raycast = () => {};
      n.groupe.add(pts);
      this.nuitObjets.push(pts);
      // flaques de lumière au sol pour les points simulés (un seul maillage par niveau)
      const simules = ici.filter((l) => !reelles.has(l.cle));
      if (simules.length) {
        const pv: number[] = [], cv: number[] = [], uv: number[] = [];
        for (const l of simules) {
          const r = Math.min(3.2, l.portee * 0.55);
          const y = n.altitude + 0.04;
          c.set(l.couleur).multiplyScalar(Math.min(0.75, 0.25 + l.flux / 4000));
          const q = [[-r, -r, 0, 0], [r, -r, 1, 0], [r, r, 1, 1], [-r, r, 0, 1]];
          for (const k of [0, 1, 2, 0, 2, 3]) {
            pv.push(l.pos.x + q[k][0], y, l.pos.z + q[k][1]);
            uv.push(q[k][2], q[k][3]);
            cv.push(c.r, c.g, c.b);
          }
        }
        const gf = new THREE.BufferGeometry();
        gf.setAttribute("position", new THREE.Float32BufferAttribute(pv, 3));
        gf.setAttribute("color", new THREE.Float32BufferAttribute(cv, 3));
        gf.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
        const flaques = new THREE.Mesh(gf, new THREE.MeshBasicMaterial({ map: halo(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        flaques.raycast = () => {};
        flaques.renderOrder = 3;
        n.groupe.add(flaques);
        this.nuitObjets.push(flaques);
      }
      // lumières réelles (sans ombre portée : reste fluide)
      for (const l of ici.filter((x) => reelles.has(x.cle))) {
        const pl = new THREE.PointLight(l.couleur, (l.flux / (4 * Math.PI)) * 0.9, l.portee * 1.5, 1.6);
        pl.position.copy(l.pos);
        n.groupe.add(pl);
        this.nuitObjets.push(pl);
      }
    }
  }

  private centreEtTaille() {
    const b = (this.construite?.boite ?? new THREE.Box3(new THREE.Vector3(0, 0, -8), new THREE.Vector3(10, 2.7, 0))).clone();
    // vue éclatée : les niveaux montent, la boîte aussi
    const n = this.construite?.niveaux.length ?? 1;
    if (this.eclat.a > 0 && n > 1) b.max.y += (n - 1) * ECART_ECLATE;
    const c = b.getCenter(new THREE.Vector3());
    const t = b.getSize(new THREE.Vector3());
    // bâtiment à étages : on vise plus haut et on recule assez pour tout voir (sphère englobante)
    const haut = t.y > 4;
    const rayon = t.length() / 2;
    const distance = rayon / Math.sin(((this.camera.fov / 2) * Math.PI) / 180);
    return { c: new THREE.Vector3(c.x, haut ? c.y * 0.8 : Math.min(1.2, c.y), c.z), taille: Math.max(t.x, t.z, 4), distance: haut ? distance : 0 };
  }

  cadrer(recul = 1) {
    const { c, taille, distance } = this.centreEtTaille();
    this.controles.target.copy(c);
    if (distance) this.camera.position.copy(c).addScaledVector(new THREE.Vector3(0.62, 0.5, 0.76).normalize(), distance * recul);
    else this.camera.position.set(c.x + taille * 0.85 * recul, taille * 0.72 * recul + 2, c.z + taille * 1.05 * recul);
    this.controles.update();
    this.demander();
  }

  vue(nom: NomVue) {
    if (this.visite) this.quitterVisite();
    const { c, taille, distance } = this.centreEtTaille();
    const D = Math.max(taille * 1.45 + 4, distance);
    let dir: THREE.Vector3;
    if (nom === "recentrer") {
      dir = this.camera.position.clone().sub(this.controles.target).normalize();
      if (dir.y < 0.1) dir.y = 0.3;
      dir.normalize();
    } else {
      const dirs: Record<Exclude<NomVue, "recentrer">, [number, number, number]> = {
        iso: [0.62, 0.55, 0.76],
        dessus: [0, 1, 0.001],
        nord: [0, 0.22, -1], // vue depuis le nord : on regarde la façade nord
        sud: [0, 0.22, 1],
        est: [1, 0.22, 0],
        ouest: [-1, 0.22, 0],
      };
      dir = new THREE.Vector3(...dirs[nom]).normalize();
    }
    const fin = c.clone().addScaledVector(dir, nom === "dessus" ? D * 1.1 : D);
    this.transition = { de: this.camera.position.clone(), a: fin, cibleDe: this.controles.target.clone(), cibleA: c, debut: performance.now(), duree: 650 };
    this.demander();
  }

  setRotationAuto(actif: boolean) {
    this.controles.autoRotate = actif;
    this.controles.autoRotateSpeed = 1.6;
    this.continu = actif;
    if (actif) this.cadrer(1.25);
    this.demander();
  }

  // ==========================================================================
  // Visite à la première personne
  // ==========================================================================

  entrerVisite() {
    if (this.visite || !this.dernierProjet) return;
    const p = this.dernierProjet;
    // départ : au centre de la plus grande pièce, sinon au centre du bâtiment
    const grande = [...p.pieces].sort((a, b) => surfacePolygone(b.contour) - surfacePolygone(a.contour))[0];
    const { c } = this.centreEtTaille();
    const depart = grande ? centrePolygone(grande.contour) : { x: c.x, y: -c.z };
    this.visite = { yaw: 0, pitch: -0.05, touches: new Set(), avant: { pos: this.camera.position.clone(), cible: this.controles.target.clone() }, dernier: performance.now() };
    this.transition = null;
    this.controles.enabled = false;
    this.camera.fov = 70;
    this.camera.near = 0.05;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(depart.x, 1.6, -depart.y);
    this.orienterVisite();
    this.rendu.domElement.focus?.();
    this.rappels.onVisite?.(true);
    this.demander();
  }

  quitterVisite() {
    const v = this.visite;
    if (!v) return;
    this.visite = null;
    this.camera.fov = 45;
    this.camera.near = 0.1;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(v.avant.pos);
    this.controles.target.copy(v.avant.cible);
    this.controles.enabled = true;
    this.controles.update();
    this.rappels.onVisite?.(false);
    this.demander();
  }

  get enVisite() {
    return Boolean(this.visite);
  }

  private orienterVisite() {
    if (!this.visite) return;
    this.camera.rotation.set(this.visite.pitch, this.visite.yaw, 0, "YXZ");
  }

  /** Avance dans la visite ; renvoie vrai tant qu'une touche est enfoncée */
  private avancerVisite(t: number): boolean {
    const v = this.visite!;
    const dt = Math.min(0.05, (t - v.dernier) / 1000);
    v.dernier = t;
    const k = v.touches;
    if (!k.size) return false;
    let av = 0, cote = 0, tour = 0;
    if (k.has("z") || k.has("w") || k.has("arrowup")) av += 1;
    if (k.has("s") || k.has("arrowdown")) av -= 1;
    if (k.has("q") || k.has("a")) cote -= 1;
    if (k.has("d")) cote += 1;
    if (k.has("arrowleft")) tour += 1;
    if (k.has("arrowright")) tour -= 1;
    v.yaw += tour * 1.6 * dt;
    const vitesse = (k.has("shift") ? 3 : 1.4) * dt;
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    const rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
    const dx = (fx * av + rx * cote) * vitesse;
    const dz = (fz * av + rz * cote) * vitesse;
    // glissement le long des murs : on essaie chaque axe séparément
    const p = this.camera.position;
    if (this.libre(p.x + dx, p.z)) p.x += dx;
    if (this.libre(p.x, p.z + dz)) p.z += dz;
    this.orienterVisite();
    return true;
  }

  /** Vrai si l'on peut se tenir en (x, z) sans traverser un mur (corps de 22 cm de rayon) */
  libre(x: number, z: number): boolean {
    for (const o of this.construite?.obstacles ?? []) {
      const abx = o.b.x - o.a.x, abz = o.b.z - o.a.z;
      const l2 = abx * abx + abz * abz || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - o.a.x) * abx + (z - o.a.z) * abz) / l2));
      const d = Math.hypot(x - (o.a.x + abx * t), z - (o.a.z + abz * t));
      if (d < o.demi + 0.22) return false;
    }
    return true;
  }

  // ==========================================================================
  // Sélection, survol, mesure
  // ==========================================================================

  setSelection(cle: string | null) {
    if (cle === this.selection) return;
    const avant = this.selection;
    this.selection = cle;
    this.majTeintes(avant);
    this.demander();
  }

  private majTeintes(avant: string | null) {
    const s = this.construite;
    if (!s) return;
    const accent = new THREE.Color(this.accent);
    const blanc = new THREE.Color("#ffffff");
    for (const c of new Set([avant, this.survol, this.selection, ...(this.ancienSurvol ? [this.ancienSurvol] : [])])) {
      if (!c) continue;
      if (c === this.selection) teinterElement(s, c, accent, 0.42);
      else if (c === this.survol) teinterElement(s, c, blanc, 0.3);
      else teinterElement(s, c, blanc, 0);
    }
    this.ancienSurvol = null;
    if (this.contour) {
      this.contour.traverse((x) => (x as THREE.LineSegments).geometry?.dispose());
      this.contour.removeFromParent();
      this.contour = null;
    }
    if (this.selection) {
      this.contour = contourElement(s, this.selection, this.accent);
      if (this.contour) {
        s.groupe.add(this.contour);
        this.appliquerAffichage();
      }
    }
  }
  private ancienSurvol: string | null = null;

  private rayon = new THREE.Raycaster();
  private toucher(e: { clientX: number; clientY: number }): { cle: string | null; point: THREE.Vector3 | null } {
    const s = this.construite;
    if (!s) return { cle: null, point: null };
    const r = this.rendu.domElement.getBoundingClientRect();
    const souris = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.rayon.setFromCamera(souris, this.camera);
    const murs = new Set(["porteur", "cloison", "menuiserie", "vitrage", "dalle"]);
    const cibles: THREE.Object3D[] = [];
    s.groupe.traverse((x) => {
      if (!(x as THREE.Mesh).isMesh || !x.userData.cat) return;
      let visible = true;
      for (let p: THREE.Object3D | null = x; p; p = p.parent) if (!p.visible) visible = false;
      if (!visible) return;
      if (this.rayonsX && murs.has(x.userData.cat)) return; // rayons X : on vise le mobilier à travers les murs
      cibles.push(x);
    });
    const touches = this.rayon.intersectObjects(cibles, false).filter((i) => !this.coupe.actif || this.plan.distanceToPoint(i.point) >= 0);
    const t = touches[0];
    return t ? { cle: elementTouche(s, t), point: t.point.clone() } : { cle: null, point: null };
  }

  setMesure(actif: boolean) {
    this.mesureActive = actif;
    this.pointsMesure = [];
    this.viderMesure();
    this.rappels.onMesure?.(null, 0);
    this.rendu.domElement.style.cursor = actif ? "crosshair" : "";
    this.demander();
  }

  private viderMesure() {
    for (const o of [...this.objetsMesure.children]) {
      o.removeFromParent();
      (o as THREE.Mesh).geometry?.dispose();
      ((o as THREE.Mesh).material as THREE.Material)?.dispose();
    }
    if (this.etiquetteMesure) this.etiquetteMesure.style.display = "none";
  }

  private pointMesure(p: THREE.Vector3) {
    if (this.pointsMesure.length >= 2) {
      this.pointsMesure = [];
      this.viderMesure();
    }
    this.pointsMesure.push(p);
    const boule = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: this.accent, depthTest: false }));
    boule.position.copy(p);
    boule.renderOrder = 20;
    this.objetsMesure.add(boule);
    if (this.pointsMesure.length === 2) {
      const [a, b] = this.pointsMesure;
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: this.accent, depthTest: false }));
      l.renderOrder = 20;
      this.objetsMesure.add(l);
      this.rappels.onMesure?.(a.distanceTo(b), 2);
    } else this.rappels.onMesure?.(null, 1);
    this.demander();
  }

  /** Place l'étiquette de la mesure à l'écran (au milieu du segment) */
  private placerEtiquette() {
    const e = this.etiquetteMesure;
    if (!e) return;
    if (this.pointsMesure.length !== 2) {
      e.style.display = "none";
      return;
    }
    const [a, b] = this.pointsMesure;
    const m = a.clone().add(b).multiplyScalar(0.5).project(this.camera);
    if (m.z > 1) {
      e.style.display = "none";
      return;
    }
    e.style.display = "block";
    e.style.left = `${((m.x + 1) / 2) * this.el.clientWidth}px`;
    e.style.top = `${((1 - m.y) / 2) * this.el.clientHeight}px`;
    e.textContent = `${a.distanceTo(b).toFixed(2).replace(".", ",")} m`;
  }

  // ==========================================================================
  // Rendu à la demande
  // ==========================================================================

  demander() {
    if (!this.raf && !this.libere) this.raf = requestAnimationFrame((t) => this.boucle(t));
  }

  private boucle(t: number) {
    this.raf = 0;
    let encore = this.continu;
    if (this.transition) {
      const x = Math.min(1, (t - this.transition.debut) / this.transition.duree);
      const k = facile(x);
      this.camera.position.lerpVectors(this.transition.de, this.transition.a, k);
      this.controles.target.lerpVectors(this.transition.cibleDe, this.transition.cibleA, k);
      this.camera.lookAt(this.controles.target);
      if (x >= 1) this.transition = null;
      encore = true;
    }
    if (this.visite) encore = this.avancerVisite(t) || encore;
    else if (!this.transition && this.controles.update()) encore = true;
    if (this.apparition) {
      const x = Math.min(1, (t - this.apparition.debut) / 450);
      const k = 1 - (1 - x) ** 3;
      for (const o of this.apparition.objets) o.scale.y = 0.02 + 0.98 * k;
      encore = true;
      if (x >= 1) {
        this.apparition = null;
        // une fois apparus, on refusionne tout (moins d'appels de dessin)
        if (this.dernierProjet) this.charger(this.dernierProjet, { coloration: this.coloration, animer: false });
      }
    }
    if (this.eclat.anime) {
      const x = Math.min(1, (t - this.eclat.debut) / 700);
      this.eclat.k = this.eclat.de + (this.eclat.a - this.eclat.de) * facile(x);
      this.placerNiveaux();
      encore = true;
      if (x >= 1) this.eclat.anime = false;
    }
    if (this.animCoupe) {
      const x = Math.min(1, (t - this.animCoupe.debut) / 900);
      this.majPlanCoupe(this.animCoupe.de + (this.animCoupe.a - this.animCoupe.de) * facile(x));
      encore = true;
      if (x >= 1) {
        this.animCoupe = null;
        this.majPlanCoupe(this.coupe.valeur);
      }
    }
    this.rendre();
    if (encore) {
      this.compterImage(t);
      this.demander();
    } else this.chaine = { debut: 0, images: 0 };
  }

  rendre() {
    if (this.composer) this.composer.render();
    else this.rendu.render(this.scene, this.camera);
    this.rendus++;
    this.placerEtiquette();
  }

  private redimensionner() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.rendu.setSize(w, h);
    this.composer?.setPixelRatio(this.rendu.getPixelRatio());
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.demander();
  }

  // ==========================================================================
  // Événements
  // ==========================================================================

  private nettoyages: (() => void)[] = [];

  private ecouter() {
    const c = this.rendu.domElement;
    c.tabIndex = 0;
    const obs = new ResizeObserver(() => this.redimensionner());
    obs.observe(this.el);
    this.nettoyages.push(() => obs.disconnect());

    let depart = { x: 0, y: 0 };
    let regard: { x: number; y: number } | null = null;
    const appui = (e: PointerEvent) => {
      depart = { x: e.clientX, y: e.clientY };
      if (this.visite) {
        regard = { x: e.clientX, y: e.clientY };
        c.setPointerCapture?.(e.pointerId);
      }
    };
    const relache = (e: PointerEvent) => {
      regard = null;
      if (Math.hypot(e.clientX - depart.x, e.clientY - depart.y) > 4) return; // c'était une rotation
      const t = this.toucher(e);
      if (this.mesureActive) {
        if (t.point) this.pointMesure(t.point);
        return;
      }
      this.rappels.onSelection(t.cle);
    };
    let enAttente: PointerEvent | null = null;
    const bouge = (e: PointerEvent) => {
      if (this.visite && regard) {
        this.visite.yaw -= (e.clientX - regard.x) * 0.004;
        this.visite.pitch = Math.max(-1.3, Math.min(1.3, this.visite.pitch - (e.clientY - regard.y) * 0.004));
        regard = { x: e.clientX, y: e.clientY };
        this.orienterVisite();
        this.demander();
        return;
      }
      if (e.buttons || this.mesureActive) return;
      // survol : au plus une recherche par image
      if (!enAttente) {
        requestAnimationFrame(() => {
          const ev = enAttente;
          enAttente = null;
          if (!ev || this.libere) return;
          const { cle } = this.toucher(ev);
          if (cle !== this.survol) {
            this.ancienSurvol = this.survol;
            this.survol = cle;
            this.majTeintesSurvol();
            c.style.cursor = cle ? "pointer" : "";
          }
        });
      }
      enAttente = e;
    };
    const sortie = () => {
      if (this.survol) {
        this.ancienSurvol = this.survol;
        this.survol = null;
        this.majTeintesSurvol();
      }
    };
    c.addEventListener("pointerdown", appui);
    c.addEventListener("pointerup", relache);
    c.addEventListener("pointermove", bouge);
    c.addEventListener("pointerleave", sortie);

    // Clavier de la visite (en phase de capture : passe avant les raccourcis de l'éditeur)
    const TOUCHES = new Set(["z", "q", "s", "d", "w", "a", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"]);
    const bas = (e: KeyboardEvent) => {
      if (!this.visite) return;
      if ((e.target as HTMLElement)?.closest?.("input, textarea, select")) return;
      const k = e.key.toLowerCase();
      if (k === "escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.quitterVisite();
        return;
      }
      if (!TOUCHES.has(k) || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!this.visite.touches.size) this.visite.dernier = performance.now();
      this.visite.touches.add(k);
      this.demander();
    };
    const haut = (e: KeyboardEvent) => {
      if (!this.visite) return;
      this.visite.touches.delete(e.key.toLowerCase());
      if (e.key === "Shift") this.visite.touches.delete("shift");
    };
    const perte = () => this.visite?.touches.clear();
    window.addEventListener("keydown", bas, true);
    window.addEventListener("keyup", haut, true);
    window.addEventListener("blur", perte);
    this.nettoyages.push(() => {
      c.removeEventListener("pointerdown", appui);
      c.removeEventListener("pointerup", relache);
      c.removeEventListener("pointermove", bouge);
      c.removeEventListener("pointerleave", sortie);
      window.removeEventListener("keydown", bas, true);
      window.removeEventListener("keyup", haut, true);
      window.removeEventListener("blur", perte);
    });
  }

  private majTeintesSurvol() {
    const s = this.construite;
    if (!s) return;
    const blanc = new THREE.Color("#ffffff");
    if (this.ancienSurvol && this.ancienSurvol !== this.selection) teinterElement(s, this.ancienSurvol, blanc, 0);
    if (this.survol && this.survol !== this.selection) teinterElement(s, this.survol, blanc, 0.3);
    this.ancienSurvol = null;
    this.demander();
  }

  dispose() {
    this.libere = true;
    cancelAnimationFrame(this.raf);
    this.nettoyages.forEach((f) => f());
    this.controles.dispose();
    if (this.construite) libererScene(this.construite);
    this.viderMesure();
    this.composer?.dispose();
    this.env?.dispose();
    (this.scene.background as THREE.Texture | null)?.dispose?.();
    this.rendu.dispose();
    this.rendu.domElement.remove();
    const w = window as unknown as { __ossature3d?: unknown };
    if (w.__ossature3d === this) delete w.__ossature3d;
  }
}
