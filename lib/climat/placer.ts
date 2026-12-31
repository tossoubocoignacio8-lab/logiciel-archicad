/**
 * placer — IMPLANTATION AUTOMATIQUE DES ANNEXES (V1.9)
 * =====================================================
 * Place les annexes demandées autour de la maison, selon l'usage au Bénin :
 *
 *   - VARANGUE : accolée devant le séjour (côté jardin par défaut, ou côté voie si demandé) ;
 *   - CUISINE EXTÉRIEURE, AIRE DE LAVAGE, DOUCHE et WC extérieurs : côté SERVICE (façade de la cuisine, à
 *     l'opposé de la voie de préférence), à 1,5 m de la maison (fumées, eaux de lavage) ;
 *   - GUÉRITE et LOGEMENT DE GARDIEN : côté voie, près de l'entrée de la parcelle (portail) ;
 *   - CITERNE, CHÂTEAU D'EAU, FORAGE, GROUPE ÉLECTROGÈNE, PANNEAUX SOLAIRES : dans la cour arrière.
 *
 * Sur une parcelle, chaque annexe reste dans la parcelle (à 0,5 m des limites au moins ; la guérite peut
 * venir en limite de voie), hors des arbres, puits et constructions gardées, et hors des aménagements
 * (fosse, puisard, allée, stationnement). La maison est toujours axée sur le repère du plan.
 */

import type { Annexe, Point, Projet, TypeAnnexe } from "../modele/schema";
import { regles } from "../regles";
import { niveauRDC } from "../niveaux";
import { genrePiece } from "../verification/verifier";
import { surParcelle } from "../parcelle/controles";
import { clotureSegments, amenagementsPlan } from "../parcelle/exterieurs";
import { contenuDans, coteVoiePlan, distancePolys, existantsPlan, parcellePlan } from "../parcelle/geometrie";
import { contourAnnexe, creerAnnexe, modeleAnnexe, nomAnnexe } from "./annexes";

type Cote = "sud" | "nord" | "est" | "ouest";
const OPPOSE: Record<Cote, Cote> = { sud: "nord", nord: "sud", est: "ouest", ouest: "est" };
const r2 = (v: number) => Math.round(v * 100) / 100;

export type OptionsAnnexes = { varangue?: "jardin" | "voie" };
export type ResultatAnnexes = { projet: Projet; avertissements: string[] };

/** Ordre de placement : les plus contraintes d'abord */
const ORDRE: TypeAnnexe[] = ["varangue", "guerite", "logement-gardien", "cuisine-exterieure", "aire-lavage", "douche-exterieure", "wc-exterieur", "citerne", "chateau-eau", "forage", "groupe-electrogene", "panneaux-solaires"];

export function placerAnnexes(source: Projet, types: TypeAnnexe[], o: OptionsAnnexes = {}): ResultatAnnexes {
  // les annexes déjà placées à la main sont gardées ; on (re)place celles qui manquent
  const garder = (source.annexes ?? []).filter((a) => !a.id.startsWith("auto-"));
  const voulues = [...types].sort((a, b) => ORDRE.indexOf(a) - ORDRE.indexOf(b));
  const av: string[] = [];
  const projet: Projet = { ...source, annexes: [...garder] };
  if (!voulues.length || !projet.murs.length) return { projet: { ...projet, annexes: projet.annexes?.length ? projet.annexes : undefined }, avertissements: av };
  const R = regles(projet).climat;
  const rdc = niveauRDC(projet);
  const murs = projet.murs.filter((m) => m.niveauId === rdc.id);
  const xs = murs.flatMap((m) => [m.debut.x, m.fin.x]), ys = murs.flatMap((m) => [m.debut.y, m.fin.y]);
  const e = Math.max(...murs.map((m) => m.epaisseur)) / 2;
  const A = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; // axes des murs
  const B = { x0: A.x0 - e, x1: A.x1 + e, y0: A.y0 - e, y1: A.y1 + e }; // faces extérieures
  const maison: Point[] = [
    { x: B.x0, y: B.y0 },
    { x: B.x1, y: B.y0 },
    { x: B.x1, y: B.y1 },
    { x: B.x0, y: B.y1 },
  ];

  // côtés extérieurs d'une pièce (le long des murs extérieurs), avec leur étendue
  const cotesDe = (nomOuGenre: (nom: string) => boolean): { cote: Cote; a: number; b: number; piece: string }[] => {
    const res: { cote: Cote; a: number; b: number; piece: string }[] = [];
    for (const p of projet.pieces.filter((x) => x.niveauId === rdc.id && nomOuGenre(x.nom))) {
      const px = p.contour.map((q) => q.x), py = p.contour.map((q) => q.y);
      const b = { x0: Math.min(...px), x1: Math.max(...px), y0: Math.min(...py), y1: Math.max(...py) };
      if (Math.abs(b.y0 - A.y0) < 0.06) res.push({ cote: "sud", a: b.x0, b: b.x1, piece: p.id });
      if (Math.abs(b.y1 - A.y1) < 0.06) res.push({ cote: "nord", a: b.x0, b: b.x1, piece: p.id });
      if (Math.abs(b.x0 - A.x0) < 0.06) res.push({ cote: "ouest", a: b.y0, b: b.y1, piece: p.id });
      if (Math.abs(b.x1 - A.x1) < 0.06) res.push({ cote: "est", a: b.y0, b: b.y1, piece: p.id });
    }
    return res;
  };

  // côté de la voie : parcelle, sinon façade de la porte d'entrée
  const parcelle = surParcelle(projet) ? parcellePlan(projet) : null;
  const porteEntree = projet.portes.find((p) => /porte-entree-pleine/.test(p.typeId ?? "") && murs.some((m) => m.id === p.murId)) ?? projet.portes.find((p) => /porte-entree/.test(p.typeId ?? "") && murs.some((m) => m.id === p.murId));
  const coteMur = (murId: string): Cote | null => {
    const m = murs.find((x) => x.id === murId);
    if (!m) return null;
    if (Math.abs(m.debut.y - m.fin.y) < 1e-6) return Math.abs(m.debut.y - A.y0) < 0.06 ? "sud" : Math.abs(m.debut.y - A.y1) < 0.06 ? "nord" : null;
    return Math.abs(m.debut.x - A.x0) < 0.06 ? "ouest" : Math.abs(m.debut.x - A.x1) < 0.06 ? "est" : null;
  };
  const voie: Cote = parcelle ? coteVoiePlan(parcelle) : (porteEntree && coteMur(porteEntree.murId)) || "sud";
  const arriere = OPPOSE[voie];

  // obstacles sur la parcelle : existants, aménagements (fosse, puisard, allée…)
  // (une varangue, attenante à la maison, peut recouvrir l'allée, la cour ou la terrasse : elle les prolonge)
  const obstacles: Point[][] = [];
  const obstaclesDurs: Point[][] = [];
  if (parcelle) {
    for (const x of existantsPlan(projet)) if (x.obstacle) obstacles.push(x.obstacle), obstaclesDurs.push(x.obstacle);
    for (const a of amenagementsPlan(projet)) {
      obstacles.push(a.poly);
      if (!["allee", "cour", "terrasse", "jardin"].includes(a.type)) obstaclesDurs.push(a.poly);
    }
  }
  const placees: Point[][] = (projet.annexes ?? []).map((a) => contourAnnexe(a));
  const libre = (a: Annexe, attachee: boolean, enLimite = false): boolean => {
    const c = contourAnnexe(a);
    if (attachee ? distancePolys(c, maison) < -1e-3 || interieur(c, B) : distancePolys(c, maison) < 0.8) return false;
    if (placees.some((p) => distancePolys(c, p) < 0.5)) return false;
    if (parcelle) {
      if (!contenuDans(c, parcelle.contour)) return false;
      if (!enLimite && distanceAuContour(c, parcelle.contour) < 0.5) return false;
      if ((a.type === "varangue" ? obstaclesDurs : obstacles).some((p) => distancePolys(c, p) < 0.3)) return false;
    }
    return true;
  };

  /** Annexe le long d'un côté : centre à l'abscisse t (le long du côté), à la distance d de la façade */
  const lelong = (type: TypeAnnexe, cote: Cote, t: number, d: number, dims?: { largeur?: number; profondeur?: number }): Annexe => {
    const m = modeleAnnexe(type);
    const L = dims?.largeur ?? m.largeur, P = dims?.profondeur ?? m.profondeur;
    const id = `auto-${type}-${(projet.annexes ?? []).length + 1}`;
    if (cote === "sud") return creerAnnexe(type, r2(t), r2(B.y0 - d - P / 2), { id, largeur: L, profondeur: P, rotation: 0, cote });
    if (cote === "nord") return creerAnnexe(type, r2(t), r2(B.y1 + d + P / 2), { id, largeur: L, profondeur: P, rotation: 0, cote });
    if (cote === "ouest") return creerAnnexe(type, r2(B.x0 - d - P / 2), r2(t), { id, largeur: L, profondeur: P, rotation: 90, cote });
    return creerAnnexe(type, r2(B.x1 + d + P / 2), r2(t), { id, largeur: L, profondeur: P, rotation: 90, cote });
  };
  const etendue = (cote: Cote) => (cote === "sud" || cote === "nord" ? [B.x0, B.x1] : [B.y0, B.y1]);
  /** Essaie des positions autour de (cote, t, d) : glissements le long du côté, puis plus loin */
  const essayer = (type: TypeAnnexe, cotes: Cote[], t0: (c: Cote) => number, d0: number, attachee = false, dims?: { largeur?: number; profondeur?: number }, enLimite = false): Annexe | null => {
    for (const cote of cotes) {
      const [lo, hi] = etendue(cote);
      for (const dd of attachee ? [0] : [0, 1, 2, 3, 5, 8]) {
        for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4, 6, -6]) {
          const t = Math.min(hi + 4, Math.max(lo - 4, t0(cote) + k * 1.0));
          const a = lelong(type, cote, t, d0 + dd, dims);
          if (attachee) a.attachee = true;
          if (libre(a, attachee, enLimite)) return a;
        }
      }
    }
    return null;
  };
  const ajouter = (a: Annexe | null, type: TypeAnnexe) => {
    if (!a) {
      av.push(`Pas de place pour « ${nomAnnexe({ type })} » autour de la maison : à placer à la main.`);
      return;
    }
    projet.annexes!.push(a);
    placees.push(contourAnnexe(a));
  };

  // séjour et cuisine du rez-de-chaussée
  const sejour = cotesDe((n) => genrePiece(n) === "sejour" && !/reception/i.test(n));
  const accueil = sejour.length ? sejour : cotesDe((n) => /entree|hall|salon/i.test(n.normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
  const cuisine = cotesDe((n) => genrePiece(n) === "cuisine");
  const milieu = (c: { a: number; b: number }) => (c.a + c.b) / 2;
  const centreCote = (cote: Cote) => {
    const [lo, hi] = etendue(cote);
    return (lo + hi) / 2;
  };
  // côté de service : façade de la cuisine à l'opposé de la voie, sinon sur le côté, sinon l'arrière
  const varangueCote = (() => {
    const choix = o.varangue === "voie" ? [voie] : o.varangue === "jardin" ? [arriere, "est", "ouest"] : [];
    // par défaut : devant le séjour, sur sa plus grande façade
    const parLongueur = [...accueil].sort((x, y) => y.b - y.a - (x.b - x.a));
    const s = accueil.find((c) => choix.includes(c.cote)) ?? (o.varangue === "voie" ? null : parLongueur[0]);
    return s ? { cote: s.cote, t: milieu(s), l: s.b - s.a } : { cote: o.varangue === "jardin" ? arriere : voie, t: centreCote(o.varangue === "jardin" ? arriere : voie), l: 4 };
  })();
  const service = (() => {
    const pref = [arriere, ...(["est", "ouest", "nord", "sud"] as Cote[]).filter((c) => c !== voie && c !== arriere), voie];
    const c = [...cuisine].sort((x, y) => pref.indexOf(x.cote) - pref.indexOf(y.cote)).find((x) => !(voulues.includes("varangue") && x.cote === varangueCote.cote)) ?? cuisine[0];
    return c ? { cote: c.cote, t: milieu(c) } : { cote: arriere, t: centreCote(arriere) };
  })();

  let tService = service.t;
  let dernierService: Annexe | null = null;
  for (const type of voulues) {
    if ((projet.annexes ?? []).some((a) => a.type === type)) continue;
    const m = modeleAnnexe(type);
    switch (type) {
      case "varangue": {
        // devant le séjour ; si la place manque (reculs) : moins profonde (2 m, puis 1,8 m), puis une autre façade du séjour
        const cotes: { cote: Cote; t: number; l: number }[] = [varangueCote, ...accueil.filter((c) => c.cote !== varangueCote.cote && (o.varangue !== "voie" || c.cote === voie)).map((c) => ({ cote: c.cote, t: milieu(c), l: c.b - c.a }))];
        let a: Annexe | null = null;
        for (const c of cotes) {
          for (const P of [R.profondeurVarangue, 2, 1.8].filter((x, i, l) => x <= R.profondeurVarangue + 1e-9 && l.indexOf(x) === i)) {
            const L = Math.max(3, Math.min(8, c.l));
            a = essayer(type, [c.cote], () => c.t, 0, true, { largeur: r2(L), profondeur: P });
            if (a) break;
          }
          if (a) break;
        }
        if (a && a.profondeur < R.profondeurVarangue - 1e-9) av.push(`Varangue ramenée à ${String(a.profondeur).replace(".", ",")} m de profondeur (reculs de la parcelle).`);
        ajouter(a, type);
        break;
      }
      case "cuisine-exterieure":
      case "aire-lavage":
      case "douche-exterieure":
      case "wc-exterieur": {
        // en file le long du côté de service, à 1,5 m de la façade
        if (dernierService) tService = (dernierService.cote === "sud" || dernierService.cote === "nord" ? dernierService.x : dernierService.y) + dernierService.largeur / 2 + 0.8 + m.largeur / 2;
        const a = essayer(type, [service.cote, ...(["est", "ouest", arriere] as Cote[]).filter((c) => c !== service.cote && c !== voie)], (c) => (c === service.cote ? tService : centreCote(c)), 1.5);
        ajouter(a, type);
        if (a) dernierService = a;
        break;
      }
      case "guerite":
      case "logement-gardien": {
        if (parcelle) {
          // près du portail, à l'intérieur de la parcelle (la guérite peut toucher la limite de voie)
          const portail = clotureSegments(projet).ouvertures.find((x) => x.type === "portail") ?? clotureSegments(projet).ouvertures[0];
          const centre = portail ? { x: (portail.a.x + portail.b.x) / 2, y: (portail.a.y + portail.b.y) / 2 } : null;
          const a = centre ? pres(type, centre, voie, lelong, libre, type === "guerite") : null;
          ajouter(a ?? essayer(type, [voie, "est", "ouest"], (c) => (c === voie ? etendue(c)[1] - 1 : centreCote(c)), 3), type);
        } else {
          const t = type === "guerite" ? centreCote(voie) + 3 : etendue(voie)[0] + m.largeur / 2;
          ajouter(essayer(type, [voie, "est", "ouest"], (c) => (c === voie ? t : centreCote(c)), type === "guerite" ? 7 : 4), type);
        }
        break;
      }
      default: {
        // équipements : cour arrière, à 2 m (château d'eau et panneaux à 3 m)
        const d = type === "chateau-eau" || type === "panneaux-solaires" ? 3 : 2;
        const [lo] = etendue(arriere);
        const deja = (projet.annexes ?? []).filter((a) => a.cote === arriere && !a.attachee).length;
        ajouter(essayer(type, [arriere, "est", "ouest"], (c) => (c === arriere ? lo + 1.5 + deja * 2.6 : centreCote(c)), d), type);
      }
    }
  }
  return { projet: { ...projet, annexes: projet.annexes!.length ? projet.annexes : undefined }, avertissements: av };
}

/** Annexe près d'un point (portail) : on cherche autour, côté intérieur de la parcelle */
function pres(
  type: TypeAnnexe,
  centre: Point,
  voie: Cote,
  lelong: (type: TypeAnnexe, cote: Cote, t: number, d: number) => Annexe,
  libre: (a: Annexe, attachee: boolean, enLimite?: boolean) => boolean,
  enLimite: boolean,
): Annexe | null {
  const m = modeleAnnexe(type);
  const horizontal = voie === "sud" || voie === "nord";
  for (const r of [1.2, 2, 3, 4, 6]) {
    for (const k of [1, -1, 2, -2, 3, -3]) {
      for (const recul of [0.2, 0.8, 1.5, 3]) {
        const vers = voie === "sud" ? 1 : voie === "nord" ? -1 : voie === "ouest" ? 1 : -1; // vers l'intérieur
        const a = lelong(type, "sud", 0, 0);
        const off = k * (r + m.largeur / 2);
        if (horizontal) {
          a.x = Math.round((centre.x + off) * 100) / 100;
          a.y = Math.round((centre.y + vers * (recul + m.profondeur / 2)) * 100) / 100;
          a.rotation = 0;
        } else {
          a.y = Math.round((centre.y + off) * 100) / 100;
          a.x = Math.round((centre.x + vers * (recul + m.profondeur / 2)) * 100) / 100;
          a.rotation = 90;
        }
        a.cote = voie;
        if (libre(a, false, enLimite)) return a;
      }
    }
  }
  return null;
}

function interieur(c: Point[], B: { x0: number; x1: number; y0: number; y1: number }): boolean {
  const cx = c.reduce((s, p) => s + p.x, 0) / c.length, cy = c.reduce((s, p) => s + p.y, 0) / c.length;
  return cx > B.x0 && cx < B.x1 && cy > B.y0 && cy < B.y1;
}

function distanceAuContour(c: Point[], contour: Point[]): number {
  let d = Infinity;
  for (const p of c)
    for (let i = 0; i < contour.length; i++) {
      const a = contour[i], b = contour[(i + 1) % contour.length];
      const dx = b.x - a.x, dy = b.y - a.y;
      const L2 = dx * dx + dy * dy || 1e-12;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
      d = Math.min(d, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
    }
  return d;
}
