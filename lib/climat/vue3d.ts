/**
 * vue3d — ANNEXES EN 3D (V1.9) : varangue (dallage, poteaux, couverture), cuisine extérieure, aire de lavage,
 * cabines (douche, WC), logement de gardien, guérite, citerne, château d'eau, forage, groupe, panneaux solaires.
 * Repère three.js : x = x du plan, y = altitude, z = −y du plan. Formes simples, sans sélection.
 */

import * as THREE from "three";
import type { Annexe, Projet } from "../modele/schema";
import { regles } from "../regles";
import { modeleAnnexe } from "./annexes";

const MAT = new Map<string, THREE.MeshStandardMaterial>();
function mat(couleur: string, rugosite = 0.9, metal = 0): THREE.MeshStandardMaterial {
  const k = `${couleur}|${rugosite}|${metal}`;
  let m = MAT.get(k);
  if (!m) MAT.set(k, (m = new THREE.MeshStandardMaterial({ color: couleur, roughness: rugosite, metalness: metal })));
  return m;
}
function maille(geo: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh {
  const x = new THREE.Mesh(geo, m);
  x.castShadow = x.receiveShadow = true;
  x.raycast = () => {};
  x.userData.annexe = true;
  return x;
}

/** Point du plan à partir de coordonnées locales de l'annexe (u le long de la largeur, v de la profondeur) */
function local(a: Annexe, u: number, v: number) {
  const t = ((a.rotation ?? 0) * Math.PI) / 180;
  return { x: a.x + u * Math.cos(t) - v * Math.sin(t), y: a.y + u * Math.sin(t) + v * Math.cos(t) };
}
/** Boîte axée sur l'annexe : centre local (u, v), dimensions L × P, de z0 à z0 + h */
function boite(a: Annexe, u: number, v: number, L: number, P: number, z0: number, h: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(Math.max(L, 0.01), Math.max(h, 0.01), Math.max(P, 0.01));
  g.rotateY(((a.rotation ?? 0) * Math.PI) / 180);
  const c = local(a, u, v);
  g.translate(c.x, z0 + h / 2, -c.y);
  return g;
}
function cylindre(a: Annexe, u: number, v: number, r: number, z0: number, h: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, h, 24);
  const c = local(a, u, v);
  g.translate(c.x, z0 + h / 2, -c.y);
  return g;
}

export function annexes3D(projet: Projet): THREE.Group | null {
  if (!projet.annexes?.length) return null;
  const g = new THREE.Group();
  g.name = "annexes";
  const tn = projet.terrain?.altitudeTN ?? regles(projet).niveaux.altitudeTerrainNaturel;
  const beton = mat("#cfc6b4"), enduit = mat("#efe6d6"), tole = mat("#8f969c", 0.5, 0.4), bois = mat("#8a5a30", 0.8);
  for (const a of projet.annexes) {
    const m = modeleAnnexe(a.type);
    const H = a.hauteur ?? m.hauteur;
    const L = a.largeur, P = a.profondeur;
    const coul = mat(m.couleur);
    const poteaux = (h: number, z0: number) => {
      const k = Math.max(1, Math.round(L / 3));
      for (let i = 0; i <= k; i++) for (const v of [-P / 2 + 0.1, P / 2 - 0.1]) g.add(maille(boite(a, -L / 2 + 0.1 + ((L - 0.2) * i) / k, v, 0.2, 0.2, z0, h), enduit));
    };
    const couverture = (z: number) => g.add(maille(boite(a, 0, 0, L + 0.6, P + 0.6, z, 0.08), tole));
    switch (a.type) {
      case "varangue":
        g.add(maille(boite(a, 0, 0, L, P, tn, -tn + 0.0001), beton));
        poteaux(H, 0);
        couverture(H);
        break;
      case "cuisine-exterieure":
        g.add(maille(boite(a, 0, 0, L, P, tn, 0.15), beton));
        // muret sur trois côtés, paillasse
        g.add(maille(boite(a, 0, P / 2 - 0.08, L, 0.15, tn + 0.15, 1.0), enduit));
        g.add(maille(boite(a, -L / 2 + 0.08, 0, 0.15, P, tn + 0.15, 1.0), enduit));
        g.add(maille(boite(a, L / 2 - 0.08, 0, 0.15, P, tn + 0.15, 1.0), enduit));
        g.add(maille(boite(a, 0, P / 2 - 0.45, L - 0.4, 0.6, tn + 0.15, 0.85), coul));
        poteaux(H, tn + 0.15);
        couverture(tn + 0.15 + H);
        break;
      case "aire-lavage":
        g.add(maille(boite(a, 0, 0, L, P, tn, 0.1), beton));
        g.add(maille(boite(a, -L / 2 + 0.6, 0, 1.0, 0.6, tn + 0.1, 0.8), coul)); // bac
        for (const u of [-L / 2 + 0.1, L / 2 - 0.1]) g.add(maille(boite(a, u, P / 2 - 0.2, 0.08, 0.08, tn + 0.1, 1.8), bois));
        g.add(maille(boite(a, 0, P / 2 - 0.2, L - 0.2, 0.02, tn + 1.85, 0.02), bois)); // fil à linge
        break;
      case "citerne":
        g.add(maille(cylindre(a, 0, 0, Math.min(L, P) / 2 - 0.05, tn, H), coul));
        break;
      case "chateau-eau": {
        const hp = Math.max(2, H - 2);
        for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.add(maille(boite(a, (u * L) / 2.8, (v * P) / 2.8, 0.18, 0.18, tn, hp), beton));
        g.add(maille(boite(a, 0, 0, L * 0.85, P * 0.85, tn + hp, 0.15), beton));
        g.add(maille(cylindre(a, 0, 0, Math.min(L, P) / 2 - 0.15, tn + hp + 0.15, H - hp - 0.15), coul));
        break;
      }
      case "patio": {
        // V1.10 : cour intérieure — dallage au niveau du terrain, bande plantée au centre, un arbuste
        g.add(maille(boite(a, 0, 0, L, P, tn, 0.06), beton));
        g.add(maille(boite(a, 0, 0, Math.max(0.6, L - 1.6), Math.max(0.6, P - 1.6), tn + 0.06, 0.04), mat("#7fa45a", 0.95)));
        g.add(maille(cylindre(a, 0, 0, 0.08, tn + 0.1, 1.2), bois));
        const feuillage = new THREE.SphereGeometry(Math.min(1.1, Math.min(L, P) / 3), 16, 12);
        const c = local(a, 0, 0);
        feuillage.translate(c.x, tn + 1.8, -c.y);
        g.add(maille(feuillage, mat("#4f7d3a", 0.9)));
        break;
      }
      case "forage":
        g.add(maille(boite(a, 0, 0, L, P, tn, 0.15), beton));
        g.add(maille(cylindre(a, 0, 0, 0.12, tn + 0.15, 0.45), coul));
        break;
      case "panneaux-solaires": {
        // panneaux inclinés de 15° environ, sur deux rangées de pieds
        for (const u of [-L / 2 + 0.2, L / 2 - 0.2]) {
          g.add(maille(boite(a, u, -P / 2 + 0.2, 0.06, 0.06, tn, 0.7), tole));
          g.add(maille(boite(a, u, P / 2 - 0.2, 0.06, 0.06, tn, 1.2), tole));
        }
        const pan = new THREE.BoxGeometry(L, 0.04, P / Math.cos(0.26));
        pan.rotateX(-0.26);
        pan.rotateY(((a.rotation ?? 0) * Math.PI) / 180);
        const c = local(a, 0, 0);
        pan.translate(c.x, tn + 0.95, -c.y);
        g.add(maille(pan, mat(m.couleur, 0.3, 0.5)));
        break;
      }
      default: {
        // cabines, logement de gardien, guérite, abri du groupe : volume maçonné couvert
        g.add(maille(boite(a, 0, 0, L, P, tn, 0.2), beton));
        g.add(maille(boite(a, 0, 0, L, P, tn + 0.2, H - 0.2), coul));
        // porte (côté de la voie ou de la maison) : simple panneau sombre
        g.add(maille(boite(a, 0, -P / 2 - 0.01, Math.min(0.9, L * 0.5), 0.04, tn + 0.2, Math.min(2.0, H - 0.4)), bois));
        if (m.couvert) couverture(tn + H);
      }
    }
  }
  return g;
}
