/**
 * Garde-corps : où ils sont exigés, s'ils y sont, et pose automatique.
 *
 * Un garde-corps est exigé partout où la hauteur de chute dépasse la valeur des règles (1 m par défaut) :
 * - autour des trémies d'escalier (sauf le côté d'arrivée et les côtés contre un mur) ;
 * - sur les côtés libres d'un escalier, là où les marches sont à plus de 1 m du sol ;
 * - au bord des balcons, loggias, coursives et terrasses en étage (sauf contre un mur) ;
 * - au bord des toitures-terrasses accessibles, sauf si l'acrotère fait au moins 1 m.
 *
 * Les garde-corps d'escalier et de trémie sont calculés à partir de l'escalier (type par défaut, ou
 * celui choisi ; « aucun » les retire et la vérification le signale). Les autres sont des éléments
 * du projet (famille gardeCorps), posés à la main, par l'IA ou par la correction automatique.
 */
import type { Escalier, GardeCorps, Mur, Point, Projet } from "../modele/schema";
import { projeterSurMur } from "../modele/geometrie";
import { geometrieEscalier, type GeoEscalier, type Point3 } from "../escaliers";
import { altitudeNiveau, infosNiveau } from "../niveaux";
import { regles, type Regles } from "../regles";
import { typeGardeCorps } from "../catalogue/v2";
import { calculerToitures } from "../toitures";
import type { Poly } from "../geo/polygones";

export type UsageGC = GardeCorps["usage"];

/** Garde-corps calculé (stocké ou dérivé d'un escalier), points en 3D (z = altitude absolue du pied) */
export type GardeCorpsCalc = {
  id: string;
  niveauId: string;
  catalogueId: string;
  usage: UsageGC;
  hauteur: number;
  points: Point3[];
  auto: boolean; // dérivé d'un escalier
  escalierId?: string;
};

/** Portion de bord où un garde-corps est exigé */
export type Exigence = {
  usage: UsageGC;
  niveauId: string;
  z: number; // altitude absolue du bord
  chute: number; // hauteur de chute (m)
  segments: [Point, Point][];
  source: string; // texte : « Balcon de la chambre 1 », « Trémie de l'escalier »...
  elementId?: string;
  escalierId?: string; // exigence couverte par le garde-corps calculé de l'escalier
};

export type Oubli = { exigence: Exigence; segments: [Point, Point][]; longueur: number };

const PAS = 0.1; // échantillonnage des bords (m)
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const d2 = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

function distSeg(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Vrai si le point est dans l'épaisseur d'un des murs (avec une petite marge) */
const contreMur = (p: Point, murs: Mur[], marge = 0.06) => murs.some((m) => projeterSurMur(m, p).ecart <= m.epaisseur / 2 + marge);

/**
 * Découpe une polyligne en portions continues où `garder(p)` est vrai (échantillonnage tous les 10 cm).
 * Les portions de moins de 30 cm sont ignorées.
 */
export function portions(pts: Point[], garder: (p: Point) => boolean, fermer = false, min = 0.3): [Point, Point][] {
  const res: [Point, Point][] = [];
  const l = fermer ? [...pts, pts[0]] : pts;
  for (let i = 0; i + 1 < l.length; i++) {
    const a = l[i], b = l[i + 1];
    const L = d2(a, b);
    if (L < 1e-6) continue;
    const n = Math.max(1, Math.ceil(L / PAS));
    let debut: number | null = null;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const ok = garder(p);
      if (ok && debut === null) debut = t;
      if ((!ok || k === n) && debut !== null) {
        const fin = ok ? t : (k - 1) / n;
        if ((fin - debut) * L >= min) res.push([{ x: r3(a.x + (b.x - a.x) * debut), y: r3(a.y + (b.y - a.y) * debut) }, { x: r3(a.x + (b.x - a.x) * fin), y: r3(a.y + (b.y - a.y) * fin) }]);
        debut = null;
      }
    }
  }
  return res;
}

/** Altitude du terrain naturel sous le bâtiment (référence des hauteurs de chute en rez-de-chaussée) */
const altitudeTN = (projet: Projet, R: Regles) => projet.terrain?.altitudeTN ?? R.niveaux.altitudeTerrainNaturel;

// cache : la géométrie d'un escalier dépend de lui, des niveaux et des règles
const cacheEsc = new WeakMap<Escalier, { niveaux: unknown; regles: unknown; geo: GeoEscalier }>();
export function geoEscalier(projet: Projet, e: Escalier): GeoEscalier {
  const c = cacheEsc.get(e);
  if (c && c.niveaux === projet.niveaux && c.regles === projet.regles) return c.geo;
  const geo = geometrieEscalier(projet, e);
  cacheEsc.set(e, { niveaux: projet.niveaux, regles: projet.regles, geo });
  return geo;
}

/** Garde-corps dérivés d'un escalier : côtés libres (rampant) et pourtour de la trémie */
export function gardeCorpsEscalier(projet: Projet, e: Escalier): GardeCorpsCalc[] {
  if (e.gardeCorpsId === "aucun") return [];
  const ex = exigencesEscalier(projet, e);
  const R = regles(projet);
  const cat = e.gardeCorpsId ?? (e.exterieur ? "gc-barreaudage-metal" : "gc-barreaudage-metal");
  const res: GardeCorpsCalc[] = [];
  ex.forEach((x, i) => {
    for (const [j, [a, b]] of x.segments.entries()) {
      const pts: Point3[] =
        x.usage === "tremie"
          ? [{ ...a, z: x.z }, { ...b, z: x.z }]
          : [a, b].map((p) => ({ ...p, z: altitudeNiveau(projet, e.niveauId) + zSurBord(geoEscalier(projet, e), p) }));
      res.push({
        id: `${e.id}-gc${i}-${j}`,
        niveauId: x.niveauId,
        catalogueId: cat,
        usage: x.usage,
        hauteur: x.usage === "tremie" ? R.gardeCorps.hauteurMin : R.escaliers.hauteurMainCourante,
        points: pts,
        auto: true,
        escalierId: e.id,
      });
    }
  });
  return res;
}

/** Altitude (relative au niveau de départ) du dessus de marche le long d'un bord, au point p */
function zSurBord(g: GeoEscalier, p: Point): number {
  let best = 0, dmin = Infinity;
  for (const b of g.bords)
    for (let i = 0; i + 1 < b.pts.length; i++) {
      const a = b.pts[i], c = b.pts[i + 1];
      const d = distSeg(p, a, c);
      if (d < dmin) {
        dmin = d;
        const L = d2(a, c);
        const t = L < 1e-9 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * (c.x - a.x) + (p.y - a.y) * (c.y - a.y)) / (L * L)));
        best = a.z + (c.z - a.z) * t;
      }
    }
  return best;
}

/** Exigences liées à un escalier : trémie (niveau du dessus) et côtés libres au-dessus de 1 m */
export function exigencesEscalier(projet: Projet, e: Escalier): Exigence[] {
  const R = regles(projet);
  const g = geoEscalier(projet, e);
  const res: Exigence[] = [];
  const nom = `escalier ${e.id}`;
  const z0 = altitudeNiveau(projet, e.niveauId);
  // côtés libres : là où la marche est à plus de 1 m et pas contre un mur du niveau
  const murs = projet.murs.filter((m) => m.niveauId === e.niveauId);
  for (const b of g.bords) {
    const segs = portions(b.pts, (p) => zSurBord(g, p) > R.gardeCorps.hauteurChuteExigeant - 0.01 && !contreMur(p, murs, 0.1));
    if (segs.length) res.push({ usage: e.exterieur ? "escalier-exterieur" : "escalier-interieur", niveauId: e.niveauId, z: z0, chute: g.hauteur, segments: segs, source: `Côté libre de l'${nom}`, escalierId: e.id });
  }
  // trémie : pourtour, sauf l'arrivée et les côtés contre un mur du niveau du dessus
  if (g.niveauHautId && g.tremie.length) {
    const mursH = projet.murs.filter((m) => m.niveauId === g.niveauHautId);
    const [a1, a2] = g.arrivee;
    const zH = altitudeNiveau(projet, g.niveauHautId);
    for (const t of g.tremie) {
      const segs = portions(t.contour, (p) => distSeg(p, a1, a2) > 0.08 && !contreMur(p, mursH), true);
      if (segs.length) res.push({ usage: "tremie", niveauId: g.niveauHautId, z: zH, chute: g.hauteur, segments: segs, source: `Trémie de l'${nom}`, escalierId: e.id });
    }
  }
  return res;
}

/** Toutes les exigences du projet */
export function exigencesGardeCorps(projet: Projet): Exigence[] {
  const R = regles(projet);
  const res: Exigence[] = [];
  for (const e of projet.escaliers ?? []) res.push(...exigencesEscalier(projet, e));
  const tn = altitudeTN(projet, R);
  // balcons, loggias, coursives, terrasses posées en étage
  for (const d of projet.dalles) {
    if (!d.usage || d.usage === "plancher" || d.usage === "dallage") continue;
    const n = projet.niveaux.find((x) => x.id === d.niveauId);
    if (!n) continue;
    const z = n.altitude;
    const chute = z - tn;
    if (chute <= R.gardeCorps.hauteurChuteExigeant + 1e-6) continue;
    const murs = projet.murs.filter((m) => m.niveauId === n.id);
    const segs = portions(d.contour, (p) => !contreMur(p, murs), true);
    const usage: UsageGC = d.usage === "loggia" ? "loggia" : d.usage === "coursive" ? "coursive" : d.usage === "terrasse" ? "terrasse" : "balcon";
    if (segs.length) res.push({ usage, niveauId: n.id, z, chute, segments: segs, source: `${{ balcon: "Balcon", loggia: "Loggia", coursive: "Coursive", terrasse: "Terrasse" }[usage as "balcon"] ?? "Balcon"} (${d.id})`, elementId: d.id });
  }
  // toitures-terrasses accessibles : bord de la dalle, sauf si l'acrotère suffit ou contre un mur du dessus
  for (const p of toituresAccessibles(projet)) {
    if (p.acrotere >= R.gardeCorps.hauteurAcrotereAccessible - 1e-6) continue;
    const dessus = projet.niveaux.filter((n) => n.altitude > altitudeNiveau(projet, p.niveauId) + 0.1).map((n) => n.id);
    const mursD = projet.murs.filter((m) => dessus.includes(m.niveauId));
    const segs = portions(p.murs.contour, (q) => !contreMur(q, mursD), true);
    const z = p.zArase + p.epaisseur;
    // le garde-corps appartient au niveau « terrasse » posé sur cette dalle, s'il existe
    const nHaut = projet.niveaux.find((n) => Math.abs(n.altitude - z) < 0.35);
    if (segs.length) res.push({ usage: "terrasse", niveauId: nHaut?.id ?? p.niveauId, z, chute: z - tn, segments: segs, source: "Toiture-terrasse accessible", elementId: p.id });
  }
  return res;
}

/** Parties de toiture plates et accessibles (mémorisées par projet) */
const cacheToits = new WeakMap<Projet, { id: string; niveauId: string; murs: Poly; zArase: number; epaisseur: number; acrotere: number }[]>();
function toituresAccessibles(projet: Projet) {
  let c = cacheToits.get(projet);
  if (!c) {
    c = calculerToitures(projet)
      .filter((p) => p.forme === "terrasse" && p.accessible)
      .map((p) => ({ id: p.id, niveauId: p.niveauId, murs: p.murs, zArase: p.zArase, epaisseur: p.epaisseur, acrotere: p.acrotere }));
    cacheToits.set(projet, c);
  }
  return c;
}

/** Garde-corps stockés du projet, en 3D */
export function gardeCorpsStockes(projet: Projet): GardeCorpsCalc[] {
  return (projet.gardeCorps ?? []).map((g) => {
    const z = altitudeNiveau(projet, g.niveauId) + g.altitude;
    return { id: g.id, niveauId: g.niveauId, catalogueId: g.catalogueId, usage: g.usage, hauteur: g.hauteur, points: g.points.map((p) => ({ ...p, z })), auto: false };
  });
}

/** Tous les garde-corps (stockés + dérivés des escaliers) */
export function tousGardeCorps(projet: Projet): GardeCorpsCalc[] {
  return [...gardeCorpsStockes(projet), ...(projet.escaliers ?? []).flatMap((e) => gardeCorpsEscalier(projet, e))];
}

/** Portions d'exigences qui ne sont couvertes par aucun garde-corps (ni mur, ni acrotère suffisant) */
export function oublisGardeCorps(projet: Projet): Oubli[] {
  const gcs = tousGardeCorps(projet);
  const res: Oubli[] = [];
  for (const x of exigencesGardeCorps(projet)) {
    const proches = gcs.filter((g) => (x.escalierId && g.escalierId === x.escalierId) || (!g.auto && Math.abs((g.points[0]?.z ?? 0) - x.z) < 0.8));
    const couvert = (p: Point) => proches.some((g) => g.points.some((a, i) => i + 1 < g.points.length && distSeg(p, a, g.points[i + 1]) <= 0.2));
    const segs = x.segments.flatMap(([a, b]) => portions([a, b], (p) => !couvert(p)));
    const longueur = segs.reduce((s, [a, b]) => s + d2(a, b), 0);
    if (longueur >= 0.3) res.push({ exigence: x, segments: segs, longueur: r3(longueur) });
  }
  return res;
}

/** Contrôle des garde-corps posés : hauteur, espacement des barreaux, lisses escaladables */
export function controlerGardeCorps(projet: Projet, g: Pick<GardeCorps, "catalogueId" | "hauteur" | "usage">): string[] {
  const R = regles(projet).gardeCorps;
  const t = typeGardeCorps(g.catalogueId);
  const av: string[] = [];
  const mural = t.remplissage === "aucun";
  const min = t.remplissage === "plein" && (t.epaisseur ?? 0) >= 0.3 ? R.hauteurMinAvecMurBahutEpais : R.hauteurMin;
  if (!mural && g.hauteur < min - 1e-6) av.push(`Hauteur ${g.hauteur.toFixed(2).replace(".", ",")} m inférieure au minimum de ${min.toFixed(2).replace(".", ",")} m.`);
  if (t.espacement && t.espacement > R.espacementBarreauxMax + 1e-6 && t.remplissage !== "lisses") av.push(`Espacement de ${Math.round(t.espacement * 100)} cm supérieur à ${Math.round(R.espacementBarreauxMax * 100)} cm.`);
  if (t.escaladable && R.enfantsPresents) av.push(`« ${t.nom} » : éléments horizontaux escaladables, déconseillés en présence d'enfants.`);
  if (mural && g.usage !== "escalier-interieur" && g.usage !== "escalier-exterieur" && g.usage !== "rampe") av.push("Une main courante murale seule ne protège pas d'une chute : choisissez un vrai garde-corps.");
  return av;
}

/** Ajoute les garde-corps manquants (balcons, terrasses) ; pour un escalier réglé sur « aucun », remet le type par défaut */
export function poserGardeCorpsManquants(projet: Projet, catalogue = "gc-barreaudage-metal"): { projet: Projet; poses: number } {
  const oublis = oublisGardeCorps(projet);
  if (!oublis.length) return { projet, poses: 0 };
  let escaliers = projet.escaliers;
  const nouveaux: GardeCorps[] = [];
  const R = regles(projet);
  let k = (projet.gardeCorps ?? []).length;
  const ids = new Set((projet.gardeCorps ?? []).map((g) => g.id));
  for (const o of oublis) {
    if (o.exigence.escalierId) {
      escaliers = escaliers.map((e) => (e.id === o.exigence.escalierId && e.gardeCorpsId === "aucun" ? { ...e, gardeCorpsId: undefined } : e));
      continue;
    }
    for (const seg of fusionner(o.segments)) {
      let id = `gc${++k}`;
      while (ids.has(id)) id = `gc${++k}`;
      ids.add(id);
      const n = projet.niveaux.find((x) => x.id === o.exigence.niveauId);
      const alt = n ? r3(o.exigence.z - n.altitude) : 0;
      nouveaux.push({ id, niveauId: o.exigence.niveauId, catalogueId: catalogue, points: seg, hauteur: R.gardeCorps.hauteurMin, usage: o.exigence.usage, altitude: Math.max(-5, Math.min(20, alt)) });
    }
  }
  return { projet: { ...projet, escaliers, gardeCorps: [...(projet.gardeCorps ?? []), ...nouveaux] }, poses: nouveaux.length + (escaliers !== projet.escaliers ? 1 : 0) };
}

/** Enchaîne les segments bout à bout en polylignes */
function fusionner(segs: [Point, Point][]): Point[][] {
  const res: Point[][] = [];
  for (const [a, b] of segs) {
    const l = res.find((x) => d2(x[x.length - 1], a) < 0.02);
    if (l) {
      const p = l[l.length - 2];
      const q = l[l.length - 1];
      // alignés : on prolonge au lieu d'ajouter un sommet
      if (p && Math.abs((q.x - p.x) * (b.y - q.y) - (q.y - p.y) * (b.x - q.x)) < 1e-4) l[l.length - 1] = b;
      else l.push(b);
    } else res.push([a, b]);
  }
  // referme les boucles coupées au premier point
  for (let i = 0; i < res.length; i++)
    for (let j = 0; j < res.length; j++)
      if (i !== j && res[i].length && res[j].length && d2(res[i][res[i].length - 1], res[j][0]) < 0.02) {
        res[i] = [...res[i], ...res[j].slice(1)];
        res[j] = [];
      }
  return res.filter((l) => l.length >= 2);
}

/** Hauteur sous plafond du niveau (utile aux mains courantes murales) */
export const hspNiveau = (projet: Projet, id: string) => {
  const n = projet.niveaux.find((x) => x.id === id);
  return n ? infosNiveau(n, projet).hsp : 2.5;
};
