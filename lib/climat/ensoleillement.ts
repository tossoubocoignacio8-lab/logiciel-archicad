/**
 * ensoleillement — ÉTUDE D'ENSOLEILLEMENT SIMPLE (V1.9)
 * =====================================================
 * Pour un lieu (latitude, longitude, fuseau) et un jour : heures de soleil direct reçues par chaque façade
 * (Nord, Est, Sud, Ouest réels), hauteur du soleil à midi et à 9 h / 16 h. Près de l'équateur, le soleil de
 * midi est presque à la verticale (protégé par le débord de toiture) ; ce sont les soleils bas du matin (Est)
 * et du soir (Ouest) qui chauffent les façades et entrent loin dans les pièces.
 * Pas de masques (arbres, voisins) : ordre de grandeur pour comparer les façades.
 */

import { instantLocal, positionSoleil } from "../vues/soleil";
import type { Facade } from "./index";

export const SAISONS = [
  { id: "equinoxe", nom: "Équinoxe (21 mars)", jour: "03-21" },
  { id: "juin", nom: "Solstice de juin (21 juin)", jour: "06-21" },
  { id: "decembre", nom: "Solstice de décembre (21 décembre)", jour: "12-21" },
] as const;
export const HEURES_TYPES = [8, 10, 12, 14, 16, 17.5];

const NORMALE: Record<Facade, number> = { nord: 0, est: 90, sud: 180, ouest: 270 };

export type EnsoleillementFacade = {
  facade: Facade;
  heures: number; // heures de soleil direct (hauteur > 3°)
  heuresBasses: number; // dont soleil bas (hauteur < 35°) : le plus gênant
  debut?: number;
  fin?: number;
};
export type Ensoleillement = { jour: string; hauteurMidi: number; facades: EnsoleillementFacade[] };

export function ensoleillement(lieu: { latitude: number; longitude: number; fuseau: number }, jour: string): Ensoleillement {
  const pas = 0.25;
  const res: Record<Facade, EnsoleillementFacade> = {
    nord: { facade: "nord", heures: 0, heuresBasses: 0 },
    est: { facade: "est", heures: 0, heuresBasses: 0 },
    sud: { facade: "sud", heures: 0, heuresBasses: 0 },
    ouest: { facade: "ouest", heures: 0, heuresBasses: 0 },
  };
  let hauteurMidi = 0;
  for (let h = 5; h <= 20; h += pas) {
    const s = positionSoleil({ date: instantLocal(jour, h, lieu.fuseau), latitude: lieu.latitude, longitude: lieu.longitude });
    hauteurMidi = Math.max(hauteurMidi, s.hauteur);
    if (s.hauteur <= 3) continue;
    for (const f of Object.keys(NORMALE) as Facade[]) {
      const d = Math.cos(((s.azimut - NORMALE[f]) * Math.PI) / 180);
      if (d <= 0.05) continue;
      const r = res[f];
      r.heures += pas;
      if (s.hauteur < 35) r.heuresBasses += pas;
      r.debut ??= h;
      r.fin = h + pas;
    }
  }
  return { jour, hauteurMidi: Math.round(hauteurMidi * 10) / 10, facades: Object.values(res) };
}
