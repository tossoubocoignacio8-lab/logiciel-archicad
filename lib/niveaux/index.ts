/**
 * niveaux/index.ts — LE SYSTÈME DE NIVEAUX (sous-sol, vide sanitaire, RDC, R+1… R+5, terrasse)
 * ===========================================================================================
 *
 * Référence ±0,00 = sol fini du rez-de-chaussée. Pour chaque niveau :
 *   altitude du niveau suivant = altitude + hauteur d'étage + épaisseur de dalle (2,80 + 0,16 = 2,96 m par défaut).
 *
 * Toutes les fonctions renvoient un NOUVEAU projet (annuler / rétablir).
 * `vueNiveau` donne un projet réduit à un seul niveau : les outils existants (plan 2D, vérification
 * d'un étage...) fonctionnent ainsi sans changement ; `fusionnerNiveau` remet les modifications en place.
 */

import type { Niveau, Point, Projet, TypeNiveau } from "../modele/schema";
import { regles } from "../regles";
import { union, rectangleSegment, simplifier, type Poly } from "../geo/polygones";

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Hauteurs d'un niveau (valeurs par défaut des règles si absentes) */
export function infosNiveau(n: Niveau, projet?: Pick<Projet, "regles"> | null) {
  const R = regles(projet).niveaux;
  const hauteurEtage = n.hauteurEtage ?? (n.type === "vide-sanitaire" ? R.hauteurVideSanitaire : n.hauteur ?? R.hauteurEtage);
  const epaisseurDalle = n.epaisseurDalle ?? R.epaisseurDalle;
  const fauxPlafond = n.fauxPlafond ?? R.fauxPlafond;
  return { hauteurEtage, epaisseurDalle, fauxPlafond, hsp: r3(hauteurEtage - fauxPlafond), pas: r3(hauteurEtage + epaisseurDalle), haut: r3(n.altitude + hauteurEtage) };
}

/** Niveaux triés du plus bas au plus haut */
export const niveauxTries = (p: Pick<Projet, "niveaux">) => [...p.niveaux].sort((a, b) => a.altitude - b.altitude);

/** Le rez-de-chaussée (type « rdc », sinon le niveau le plus proche de ±0,00) */
export function niveauRDC(p: Pick<Projet, "niveaux">): Niveau {
  return p.niveaux.find((n) => n.type === "rdc") ?? [...p.niveaux].sort((a, b) => Math.abs(a.altitude) - Math.abs(b.altitude))[0];
}

/** Le niveau actif du plan 2D */
export function niveauActif(p: Pick<Projet, "niveaux" | "niveauActif">): Niveau {
  return p.niveaux.find((n) => n.id === p.niveauActif) ?? niveauRDC(p);
}

export function niveauAuDessus(p: Pick<Projet, "niveaux">, id: string): Niveau | null {
  const l = niveauxTries(p);
  const i = l.findIndex((n) => n.id === id);
  return i >= 0 && i + 1 < l.length ? l[i + 1] : null;
}
export function niveauEnDessous(p: Pick<Projet, "niveaux">, id: string): Niveau | null {
  const l = niveauxTries(p);
  const i = l.findIndex((n) => n.id === id);
  return i > 0 ? l[i - 1] : null;
}

/** Type déduit (si absent) : rdc à ±0, étage au-dessus, sous-sol en dessous */
export function typeNiveau(p: Pick<Projet, "niveaux">, n: Niveau): TypeNiveau {
  if (n.type) return n.type;
  const rdc = niveauRDC(p);
  if (n.id === rdc.id) return "rdc";
  return n.altitude > rdc.altitude ? "etage" : "sous-sol";
}

/** Nom habituel d'un niveau : Rez-de-chaussée, R+1, R+2…, Sous-sol, Vide sanitaire, Terrasse */
export function nomNiveau(type: TypeNiveau, rang: number): string {
  if (type === "rdc") return "Rez-de-chaussée";
  if (type === "etage") return `R+${rang}`;
  if (type === "sous-sol") return rang > 1 ? `Sous-sol ${rang}` : "Sous-sol";
  if (type === "vide-sanitaire") return "Vide sanitaire";
  return "Terrasse";
}

/** Libellé court d'une altitude : « ±0,00 », « +2,96 », « −2,66 » */
export function texteAltitude(z: number): string {
  if (Math.abs(z) < 0.005) return "±0,00";
  return `${z > 0 ? "+" : "−"}${Math.abs(z).toFixed(2).replace(".", ",")}`;
}

/**
 * Recalcule les altitudes à partir du RDC (qui reste à ±0,00 ou à son altitude) :
 * chaque niveau au-dessus = niveau précédent + hauteur d'étage + dalle ; en dessous, l'inverse.
 * Les murs qui avaient la hauteur d'étage la suivent. La hauteur sous plafond est recalculée.
 */
export function recalculerNiveaux(projet: Projet): Projet {
  const l = niveauxTries(projet);
  if (!l.length) return projet;
  const rdc = niveauRDC(projet);
  const i0 = l.findIndex((n) => n.id === rdc.id);
  const alt = new Map<string, number>([[rdc.id, rdc.altitude]]);
  for (let i = i0 + 1; i < l.length; i++) {
    const prec = l[i - 1];
    alt.set(l[i].id, r3(alt.get(prec.id)! + infosNiveau(prec, projet).pas));
  }
  for (let i = i0 - 1; i >= 0; i--) {
    alt.set(l[i].id, r3(alt.get(l[i + 1].id)! - infosNiveau(l[i], projet).pas));
  }
  const niveaux = projet.niveaux.map((n) => {
    const inf = infosNiveau(n, projet);
    return { ...n, altitude: alt.get(n.id) ?? n.altitude, hauteur: inf.hsp, hauteurEtage: inf.hauteurEtage, epaisseurDalle: inf.epaisseurDalle };
  });
  return { ...projet, niveaux };
}

/** Modifie un niveau (nom, hauteurs...) et recalcule les altitudes ; les murs à hauteur d'étage suivent */
export function modifierNiveau(projet: Projet, id: string, patch: Partial<Niveau>): Projet {
  const avant = projet.niveaux.find((n) => n.id === id);
  if (!avant) return projet;
  const hAvant = infosNiveau(avant, projet).hauteurEtage;
  let p: Projet = { ...projet, niveaux: projet.niveaux.map((n) => (n.id === id ? { ...n, ...patch } : n)) };
  p = recalculerNiveaux(p);
  const hApres = infosNiveau(p.niveaux.find((n) => n.id === id)!, p).hauteurEtage;
  if (Math.abs(hApres - hAvant) > 1e-6) {
    p = {
      ...p,
      murs: p.murs.map((m) => (m.niveauId === id && Math.abs(m.hauteur - hAvant) < 0.011 ? { ...m, hauteur: hApres } : m)),
    };
  }
  return p;
}

let compteur = 0;
const idNiveau = (p: Projet) => {
  let id: string;
  do id = `niv-${Date.now().toString(36).slice(-4)}${(compteur++).toString(36)}`;
  while (p.niveaux.some((n) => n.id === id));
  return id;
};

/** Nomme les niveaux de façon habituelle (R+1, R+2…) sans toucher aux noms personnalisés */
function renommer(p: Projet): Projet {
  const l = niveauxTries(p);
  const rdc = niveauRDC(p);
  const i0 = l.findIndex((n) => n.id === rdc.id);
  const auto = /^(rez-de-chauss[ée]e|r\+\d+|sous-sol( \d+)?|vide sanitaire|terrasse|niveau \d+)$/i;
  return {
    ...p,
    niveaux: p.niveaux.map((n) => {
      if (!auto.test(n.nom.trim())) return n;
      const i = l.findIndex((x) => x.id === n.id);
      const t = typeNiveau(p, n);
      return { ...n, nom: nomNiveau(t, t === "etage" ? i - i0 : t === "sous-sol" ? i0 - i : 0) };
    }),
  };
}

/** Contour extérieur (emprise) d'un niveau : murs + pièces + planchers (hors balcons et terrasses) */
export function empreinteNiveau(projet: Projet, niveauId: string): Poly[] {
  const morceaux: Point[][] = [];
  for (const m of projet.murs) if (m.niveauId === niveauId) morceaux.push(rectangleSegment(m.debut, m.fin, m.epaisseur));
  for (const pc of projet.pieces) if (pc.niveauId === niveauId) morceaux.push(pc.contour);
  for (const d of projet.dalles) if (d.niveauId === niveauId && (!d.usage || d.usage === "plancher" || d.usage === "dallage")) morceaux.push(d.contour);
  if (!morceaux.length) return [];
  // on bouche les trous (cours intérieures exceptées : un trou > 6 m² est gardé)
  return union(morceaux).map((p) => ({ contour: simplifier(p.contour, 0.005), trous: p.trous.filter((t) => Math.abs(aireSigne(t)) > 6) }));
}
const aireSigne = (pts: Point[]) => pts.reduce((s, a, i) => s + a.x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * a.y, 0) / 2;

/** Ajoute un niveau au-dessus ou en dessous d'un niveau de référence (vide, avec un plancher) */
export function ajouterNiveau(projet: Projet, position: "dessus" | "dessous", refId?: string, type?: TypeNiveau): { projet: Projet; id: string } {
  const l = niveauxTries(projet);
  const ref = l.find((n) => n.id === refId) ?? (position === "dessus" ? l[l.length - 1] : l[0]);
  const R = regles(projet).niveaux;
  const id = idNiveau(projet);
  const t: TypeNiveau = type ?? (position === "dessus" ? (ref.type === "sous-sol" ? "rdc" : "etage") : "sous-sol");
  const hauteurEtage = t === "vide-sanitaire" ? R.hauteurVideSanitaire : t === "sous-sol" ? R.hauteurSousSol : t === "terrasse" ? 2.4 : R.hauteurEtage;
  const refInf = infosNiveau(ref, projet);
  const altitude = position === "dessus" ? ref.altitude + refInf.pas : ref.altitude - (hauteurEtage + R.epaisseurDalle);
  const n: Niveau = { id, nom: "Niveau", type: t, altitude: r3(altitude), hauteur: hauteurEtage, hauteurEtage, epaisseurDalle: R.epaisseurDalle };
  let p: Projet = { ...projet, niveaux: [...projet.niveaux, n] };
  // plancher : l'emprise du niveau de référence (au-dessus) — en dessous, la même emprise
  const emp = empreinteNiveau(projet, ref.id);
  if (emp.length && t !== "terrasse") {
    const dalles = emp.map((e, i) => ({ id: `dalle-${id}-${i + 1}`, niveauId: id, contour: e.contour, epaisseur: position === "dessus" ? refInf.epaisseurDalle : 0.15, materiau: "beton", usage: position === "dessus" ? ("plancher" as const) : ("dallage" as const) }));
    p = { ...p, dalles: [...p.dalles, ...dalles] };
  }
  p = renommer(recalculerNiveaux(p));
  return { projet: { ...p, niveauActif: id }, id };
}

/** Duplique un niveau (murs, ouvertures, pièces, dalles, meubles, luminaires, garde-corps) et le place au-dessus du dernier */
export function dupliquerNiveau(projet: Projet, id: string): { projet: Projet; id: string } {
  const src = projet.niveaux.find((n) => n.id === id);
  if (!src) return { projet, id };
  const l = niveauxTries(projet);
  const haut = l[l.length - 1];
  const nid = idNiveau(projet);
  const suffixe = `-${nid.slice(4)}`;
  const t: TypeNiveau = typeNiveau(projet, src) === "rdc" ? "etage" : typeNiveau(projet, src);
  const n: Niveau = { ...src, id: nid, nom: "Niveau", type: t === "terrasse" ? "etage" : t, altitude: haut.altitude + infosNiveau(haut, projet).pas };
  const murIds = new Map<string, string>();
  const murs = projet.murs.filter((m) => m.niveauId === id).map((m) => {
    const nouvel = m.id + suffixe;
    murIds.set(m.id, nouvel);
    return { ...m, id: nouvel, niveauId: nid };
  });
  const copie = <T extends { id: string; niveauId: string }>(liste: T[]) => liste.filter((e) => e.niveauId === id).map((e) => ({ ...e, id: e.id + suffixe, niveauId: nid }));
  const ouv = <T extends { id: string; murId: string }>(liste: T[]) => liste.filter((o) => murIds.has(o.murId)).map((o) => ({ ...o, id: o.id + suffixe, murId: murIds.get(o.murId)! }));
  // au rez-de-chaussée, la porte d'entrée devient une porte-fenêtre à l'étage ? Non : on garde tout, l'utilisateur adapte.
  const dalles = copie(projet.dalles).map((d) => (d.usage === "dallage" || !d.usage ? { ...d, usage: "plancher" as const, epaisseur: infosNiveau(haut, projet).epaisseurDalle } : d));
  let p: Projet = {
    ...projet,
    niveaux: [...projet.niveaux, n],
    murs: [...projet.murs, ...murs],
    portes: [...projet.portes, ...ouv(projet.portes)],
    fenetres: [...projet.fenetres, ...ouv(projet.fenetres)],
    dalles: [...projet.dalles, ...dalles],
    pieces: [...projet.pieces, ...copie(projet.pieces)],
    mobilier: [...projet.mobilier, ...copie(projet.mobilier)],
    luminaires: [...projet.luminaires, ...copie(projet.luminaires)],
    gardeCorps: [...projet.gardeCorps, ...copie(projet.gardeCorps)],
    cotes: [...projet.cotes, ...copie(projet.cotes)],
    textes: [...projet.textes, ...copie(projet.textes)],
  };
  p = renommer(recalculerNiveaux(p));
  return { projet: { ...p, niveauActif: nid }, id: nid };
}

/** Supprime un niveau et tout ce qu'il contient (au moins un niveau reste) */
export function supprimerNiveau(projet: Projet, id: string): Projet {
  if (projet.niveaux.length <= 1) return projet;
  const murs = new Set(projet.murs.filter((m) => m.niveauId === id).map((m) => m.id));
  const garde = <T extends { niveauId: string }>(l: T[]) => l.filter((e) => e.niveauId !== id);
  let p: Projet = {
    ...projet,
    niveaux: projet.niveaux.filter((n) => n.id !== id),
    murs: garde(projet.murs),
    portes: projet.portes.filter((o) => !murs.has(o.murId)),
    fenetres: projet.fenetres.filter((o) => !murs.has(o.murId)),
    dalles: garde(projet.dalles),
    pieces: garde(projet.pieces),
    mobilier: garde(projet.mobilier),
    cotes: garde(projet.cotes),
    textes: garde(projet.textes),
    escaliers: garde(projet.escaliers),
    gardeCorps: garde(projet.gardeCorps),
    luminaires: garde(projet.luminaires),
    rampes: garde(projet.rampes),
  };
  if (p.niveauActif === id) p = { ...p, niveauActif: niveauRDC(p).id };
  return renommer(recalculerNiveaux(p));
}

/** Projet réduit à un niveau (les autres niveaux restent dans la liste, sans leurs éléments) */
export function vueNiveau(projet: Projet, id: string): Projet {
  const garde = <T extends { niveauId: string }>(l: T[]) => l.filter((e) => e.niveauId === id);
  const murs = garde(projet.murs);
  const ids = new Set(murs.map((m) => m.id));
  return {
    ...projet,
    niveauActif: id,
    murs,
    portes: projet.portes.filter((o) => ids.has(o.murId)),
    fenetres: projet.fenetres.filter((o) => ids.has(o.murId)),
    dalles: garde(projet.dalles),
    pieces: garde(projet.pieces),
    mobilier: garde(projet.mobilier),
    cotes: garde(projet.cotes),
    textes: garde(projet.textes),
    escaliers: garde(projet.escaliers),
    gardeCorps: garde(projet.gardeCorps),
    luminaires: garde(projet.luminaires),
    rampes: garde(projet.rampes),
  };
}

/**
 * Remet dans le projet complet les éléments d'un niveau modifiés dans sa vue réduite.
 * Les nouveaux éléments créés dans la vue reçoivent le niveau `id`.
 */
export function fusionnerNiveau(complet: Projet, id: string, modifie: Projet): Projet {
  if (complet.niveaux.length <= 1 && !complet.niveaux.some((n) => n.id !== id)) return { ...modifie, niveauActif: complet.niveauActif ?? modifie.niveauActif };
  const autres = <T extends { niveauId: string }>(l: T[]) => l.filter((e) => e.niveauId !== id);
  const ici = <T extends { niveauId: string }>(l: T[]) => l.map((e) => ({ ...e, niveauId: id }));
  const mursAutres = autres(complet.murs);
  const idsAutres = new Set(mursAutres.map((m) => m.id));
  return {
    ...modifie,
    niveaux: modifie.niveaux,
    niveauActif: id,
    murs: [...mursAutres, ...ici(modifie.murs)],
    portes: [...complet.portes.filter((o) => idsAutres.has(o.murId)), ...modifie.portes],
    fenetres: [...complet.fenetres.filter((o) => idsAutres.has(o.murId)), ...modifie.fenetres],
    dalles: [...autres(complet.dalles), ...ici(modifie.dalles)],
    pieces: [...autres(complet.pieces), ...ici(modifie.pieces)],
    mobilier: [...autres(complet.mobilier), ...ici(modifie.mobilier)],
    cotes: [...autres(complet.cotes), ...ici(modifie.cotes)],
    textes: [...autres(complet.textes), ...ici(modifie.textes)],
    escaliers: [...autres(complet.escaliers), ...ici(modifie.escaliers)],
    gardeCorps: [...autres(complet.gardeCorps), ...ici(modifie.gardeCorps)],
    luminaires: [...autres(complet.luminaires), ...ici(modifie.luminaires)],
    rampes: [...autres(complet.rampes), ...ici(modifie.rampes)],
  };
}

/** Altitude du sol d'un niveau (0 si inconnu) */
export function altitudeNiveau(projet: Pick<Projet, "niveaux">, id: string): number {
  return projet.niveaux.find((n) => n.id === id)?.altitude ?? 0;
}

/** Complète les niveaux d'un ancien projet (V1 : un seul niveau, sans hauteur d'étage) */
export function migrerNiveaux(projet: Projet): Projet {
  const rdc = niveauRDC(projet);
  const niveaux = projet.niveaux.map((n) => {
    const he = n.hauteurEtage ?? (n.type === "vide-sanitaire" ? undefined : Math.max(n.hauteur, ...projet.murs.filter((m) => m.niveauId === n.id).map((m) => m.hauteur), 0) || n.hauteur);
    return { ...n, type: n.type ?? (n.id === rdc.id ? ("rdc" as const) : n.altitude > rdc.altitude ? ("etage" as const) : ("sous-sol" as const)), hauteurEtage: he };
  });
  return { ...projet, niveaux };
}
