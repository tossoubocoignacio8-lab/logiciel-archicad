/**
 * parcelle/vue3d.ts — LA PARCELLE EN 3D (V1.8)
 * =============================================
 * Sol de la parcelle avec son relief (altitudes aux bornes, plateforme et talus autour de la maison),
 * clôture (muret et partie haute selon le matériau), portail et portillon, aménagements (allée,
 * stationnement, cour, terrasse, jardin, fosse, puisard), éléments existants (arbres, constructions,
 * puits, poteau), voie et, en option, volumes voisins simplifiés. Les ombres suivent le vrai nord.
 * Repère three.js : x = x du plan, y = altitude, z = −y du plan.
 */

import * as THREE from "three";
import type { Point, Projet } from "../modele/schema";
import { TerrainSchema } from "../modele/schema";
import { intersection } from "../geo/polygones";
import { altitudeFinie } from "../vues/scene3d-v2";
import { amenagementsPlan, clotureSegments, troncons, typeCloture } from "./exterieurs";
import { existantsPlan, parcellePlan } from "./geometrie";

const materiaux = new Map<string, THREE.MeshStandardMaterial>();
function mat(couleur: string, opacite = 1, rugosite = 0.95): THREE.MeshStandardMaterial {
  const cle = `${couleur}|${opacite}|${rugosite}`;
  let m = materiaux.get(cle);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: couleur, roughness: rugosite, transparent: opacite < 1, opacity: opacite, side: THREE.DoubleSide });
    materiaux.set(cle, m);
  }
  return m;
}

function maille(geo: THREE.BufferGeometry, m: THREE.Material, ombre = true, nom = ""): THREE.Mesh {
  const x = new THREE.Mesh(geo, m);
  x.castShadow = ombre;
  x.receiveShadow = true;
  x.raycast = () => {};
  x.userData.parcelle = nom || true;
  return x;
}

/** Dalle mince qui suit le terrain (polygone du plan, posé à l'altitude de son centre) */
function dalle(poly: Point[], z: number, ep: number): THREE.BufferGeometry {
  const forme = new THREE.Shape(poly.map((p) => new THREE.Vector2(p.x, p.y)));
  const g = new THREE.ExtrudeGeometry(forme, { depth: ep, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, z, 0);
  return g;
}

/** Panneau vertical entre a et b (pied à za, zb), de h0 à h1 au-dessus du pied, d'épaisseur ep */
function panneau(a: Point, b: Point, za: number, zb: number, h0: number, h1: number, ep: number): THREE.BufferGeometry {
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1e-3;
  const g = new THREE.BoxGeometry(L, h1 - h0, ep);
  g.translate(L / 2, (h1 + h0) / 2, 0);
  // pente : cisaillement le long de la longueur
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + za + ((zb - za) * pos.getX(i)) / L);
  g.rotateY(Math.atan2(b.y - a.y, b.x - a.x));
  g.translate(a.x, 0, -a.y);
  g.computeVertexNormals();
  return g;
}

/** Groupe 3D de la parcelle (null si le projet n'est pas sur une parcelle) */
export function parcelle3D(projet: Projet): THREE.Group | null {
  const t = TerrainSchema.parse(projet.terrain ?? {});
  if (!t.bornes || t.bornes.length < 3) return null;
  const pp = parcellePlan(projet);
  const z = altitudeFinie(projet);
  const g = new THREE.Group();
  g.userData.parcelle = true;

  // --- sol de la parcelle : trame de 1 m découpée par le contour (relief compris)
  const pos: number[] = [];
  const col: number[] = [];
  const herbe = new THREE.Color("#b5c79a"), terre = new THREE.Color("#c9b48d");
  const { min, max } = pp.boite;
  const pas = Math.max(0.75, Math.min(2, Math.max(max.x - min.x, max.y - min.y) / 40));
  for (let x = min.x; x < max.x - 1e-6; x += pas)
    for (let y = min.y; y < max.y - 1e-6; y += pas) {
      const cell = [{ x, y }, { x: Math.min(x + pas, max.x), y }, { x: Math.min(x + pas, max.x), y: Math.min(y + pas, max.y) }, { x, y: Math.min(y + pas, max.y) }];
      for (const morceau of intersection([pp.contour], [cell])) {
        const c = morceau.contour;
        if (c.length < 3) continue;
        const tri = THREE.ShapeUtils.triangulateShape(c.map((p) => new THREE.Vector2(p.x, p.y)), []);
        for (const [i, j, k] of tri)
          for (const q of [c[i], c[j], c[k]]) {
            const zz = z(q.x, q.y);
            pos.push(q.x, zz - 0.02, -q.y);
            const cc = zz < -0.05 && Math.abs(zz + 0.15) < 0.02 ? terre : herbe;
            col.push(cc.r, cc.g, cc.b);
          }
      }
    }
  const sol = new THREE.BufferGeometry();
  sol.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  sol.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  sol.computeVertexNormals();
  g.add(maille(sol, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }), false, "sol"));

  // --- voie(s)
  for (const l of pp.limites.filter((x) => x.type === "voie")) {
    const u = { x: (l.b.x - l.a.x) / l.longueur, y: (l.b.y - l.a.y) / l.longueur };
    const a = { x: l.a.x - u.x * 4, y: l.a.y - u.y * 4 }, b = { x: l.b.x + u.x * 4, y: l.b.y + u.y * 4 };
    const w = l.largeurVoie;
    const q = [a, b, { x: b.x + l.normale.x * w, y: b.y + l.normale.y * w }, { x: a.x + l.normale.x * w, y: a.y + l.normale.y * w }];
    const zv = Math.min(z(l.a.x, l.a.y), z(l.b.x, l.b.y)) - 0.12;
    g.add(maille(dalle(q, zv, 0.08), mat("#7d8084", 1, 0.9), false, "voie"));
    // volumes voisins en face (option)
    if (t.voisins3D) {
      const n = l.normale;
      for (let s = 4; s < l.longueur; s += 12) {
        const c = { x: l.a.x + u.x * s + n.x * (w + 7), y: l.a.y + u.y * s + n.y * (w + 7) };
        g.add(maille(boiteAxee(c, 9, 8, Math.atan2(u.y, u.x), zv, 3.2 + ((s * 7) % 3)), mat("#e7e3dc"), true, "voisin"));
      }
    }
  }
  // volumes voisins derrière les limites mitoyennes (option)
  if (t.voisins3D)
    for (const l of pp.limites.filter((x) => x.type === "mitoyen")) {
      const u = { x: (l.b.x - l.a.x) / l.longueur, y: (l.b.y - l.a.y) / l.longueur };
      for (let s = 5; s < l.longueur - 2; s += 13) {
        const c = { x: l.a.x + u.x * s + l.normale.x * 6, y: l.a.y + u.y * s + l.normale.y * 6 };
        g.add(maille(boiteAxee(c, 9, 8, Math.atan2(u.y, u.x), z(l.a.x, l.a.y) - 0.1, 3 + ((s * 3) % 4)), mat("#ebe7e0"), true, "voisin"));
      }
    }

  // --- aménagements
  for (const a of amenagementsPlan(projet)) {
    if (a.type === "portail" || a.type === "portillon") continue;
    const zc = z(a.p.x, a.p.y);
    const ep = a.type === "terrasse" ? 0.15 : a.type === "jardin" ? 0.02 : a.type === "fosse" || a.type === "puisard" ? 0.1 : 0.05;
    for (const q of a.type === "allee" ? troncons(a) : [a.poly]) g.add(maille(dalle(q, zc - 0.02, ep), mat(a.couleur), false, a.type));
  }

  // --- clôture, portail et portillon
  const cl = clotureSegments(projet);
  const tc = typeCloture(t.clotureMateriau);
  const H = t.clotureHauteur;
  const muret = tc.id === "parpaing-enduit" ? H : Math.min(H, tc.id === "grillage" ? 0.4 : 0.8);
  for (const m of cl.morceaux) {
    const za = z(m.a.x, m.a.y) - 0.05, zb = z(m.b.x, m.b.y) - 0.05;
    g.add(maille(panneau(m.a, m.b, za, zb, 0, muret, Math.max(0.15, tc.epaisseur)), mat(tc.id === "parpaing-enduit" ? "#e6dfd2" : "#d9d2c5"), true, "cloture"));
    if (muret < H) g.add(maille(panneau(m.a, m.b, za, zb, muret, H, 0.04), mat(tc.id === "grillage" ? "#6d7a72" : "#cbbfa8", tc.id === "grillage" ? 0.45 : 0.75), true, "cloture"));
    // chaperon
    if (tc.id !== "grillage") g.add(maille(panneau(m.a, m.b, za, zb, H, H + 0.05, Math.max(0.15, tc.epaisseur) + 0.04), mat("#cfc6b6"), true, "cloture"));
  }
  for (const o of cl.ouvertures) {
    const za = z(o.a.x, o.a.y) - 0.05, zb = z(o.b.x, o.b.y) - 0.05;
    const h = o.type === "portail" ? Math.max(1.6, H - 0.1) : Math.max(1.6, H - 0.2);
    g.add(maille(panneau(o.a, o.b, za, zb, 0.05, h, 0.06), mat("#4a5560", 0.92, 0.5), true, o.type));
    // piliers
    for (const p of [o.a, o.b]) g.add(maille(boiteAxee(p, 0.3, 0.3, 0, z(p.x, p.y) - 0.05, H + 0.15), mat("#d8d0c2"), true, "pilier"));
  }

  // --- existants
  for (const e of existantsPlan(projet)) {
    const ze = z(e.p.x, e.p.y);
    if (e.type === "arbre") {
      const r = e.rayon;
      const tronc = new THREE.CylinderGeometry(0.12 + r * 0.03, 0.18 + r * 0.04, Math.max(1.5, r * 0.9), 8);
      tronc.translate(e.p.x, ze + Math.max(1.5, r * 0.9) / 2, -e.p.y);
      g.add(maille(tronc, mat("#6b4f35"), true, "arbre"));
      const cime = new THREE.IcosahedronGeometry(r, 1);
      cime.scale(1, 0.8, 1);
      cime.translate(e.p.x, ze + Math.max(1.5, r * 0.9) + r * 0.7, -e.p.y);
      g.add(maille(cime, mat(e.garder ? "#5f8f45" : "#8fae78", e.garder ? 1 : 0.6), true, "arbre"));
    } else if (e.type === "construction") {
      g.add(maille(boiteAxee(e.p, e.largeur, e.profondeur, pp.anglePlan(e.rotation) * (Math.PI / 180), ze - 0.05, e.hauteur), mat("#c9c1b4", e.garder ? 1 : 0.5), true, "construction"));
    } else if (e.type === "puits") {
      const c = new THREE.CylinderGeometry(0.8, 0.8, 0.8, 16, 1, true);
      c.translate(e.p.x, ze + 0.4, -e.p.y);
      g.add(maille(c, mat("#bdb4a5"), true, "puits"));
    } else if (e.type === "poteau") {
      const c = new THREE.CylinderGeometry(0.1, 0.15, 9, 8);
      c.translate(e.p.x, ze + 4.5, -e.p.y);
      g.add(maille(c, mat("#8a8378"), true, "poteau"));
    } else if (e.type === "eau" || e.type === "electricite") {
      g.add(maille(boiteAxee(e.p, 0.5, 0.3, 0, ze, e.type === "electricite" ? 1.2 : 0.4), mat(e.type === "eau" ? "#2f6f9f" : "#d4a017"), true, e.type));
    } else if (e.type === "servitude") {
      g.add(maille(dalle(e.poly, ze - 0.02, 0.03), mat("#e8d48a", 0.8), false, "servitude"));
    }
  }

  // bornes (petits plots rouges)
  for (const b of pp.bornes) g.add(maille(boiteAxee(b.p, 0.15, 0.15, 0, z(b.p.x, b.p.y) - 0.05, 0.25), mat("#c0392b"), false, "borne"));
  return g;
}

/** Boîte posée au sol (centre c du plan, angle en radians) */
function boiteAxee(c: Point, L: number, P: number, angle: number, z0: number, h: number): THREE.BufferGeometry {
  const b = new THREE.BoxGeometry(L, h, P);
  b.translate(0, h / 2, 0);
  b.rotateY(angle);
  b.translate(c.x, z0, -c.y);
  return b;
}
