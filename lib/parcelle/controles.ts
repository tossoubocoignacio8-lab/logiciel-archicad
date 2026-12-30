/**
 * parcelle/controles.ts — CONTRÔLES D'IMPLANTATION (V1.8)
 * =======================================================
 * Reculs par rapport à la voie et aux limites, emprise au sol (CES), hauteur et nombre de niveaux,
 * distances de l'assainissement (limites, bâtiment, puits), accès pour la vidange, arbres gardés,
 * constructions existantes, servitude, entrée côté voie. Résultat repris dans le rapport de vérification,
 * dans « Ma parcelle » (en direct pendant le déplacement de la maison) et dans le dossier.
 *
 * Les règles sont des valeurs par défaut — à vérifier auprès de la mairie ou du règlement du lotissement.
 */

import type { Point, Projet } from "../modele/schema";
import { regles } from "../regles";
import { calculerToitures } from "../toitures";
import { aireAnneau, type Poly } from "../geo/polygones";
import { aireEmprise, empriseBatiment, hauteurBatiment, nombreNiveaux, porteEntree } from "./batiment";
import { amenagementsPlan } from "./exterieurs";
import { contenuDans, distanceAuSegment, distancePointPoly, distancePolys, existantsPlan, parcellePlan, zoneConstructible, type LimitePlan, type ParcellePlan } from "./geometrie";

const f = (v: number, d = 2) => v.toFixed(d).replace(".", ",");
const r2 = (v: number) => Math.round(v * 100) / 100;

export type ProblemeImplantation = { code: "implantation" | "assainissement"; gravite: "erreur" | "avertissement"; message: string; point?: Point };
export type DistanceLimite = { limite: LimitePlan; distance: number; recul: number; ok: boolean };
export type ControleAssainissement = { type: "fosse" | "puisard"; p: Point; distanceLimites: number; distanceBatiment: number; distancePuits: number | null; distanceVoie: number | null; ok: boolean };
export type BilanImplantation = {
  parcelle: ParcellePlan;
  zone: Poly | null;
  zoneSurface: number;
  emprise: number;
  ces: number; // %
  cesMax: number;
  espacesLibres: number;
  distances: DistanceLimite[];
  dansZone: boolean;
  hauteur: number;
  hauteurMax: number;
  niveaux: number;
  niveauxMax: number;
  entreeVersVoie: boolean | null;
  assainissement: ControleAssainissement[];
  problemes: ProblemeImplantation[];
};

/** Le projet est-il implanté sur une parcelle réelle (saisie dans « Ma parcelle ») ? */
export const surParcelle = (projet: Pick<Projet, "terrain">) => !!projet.terrain?.bornes && projet.terrain.bornes.length >= 3;

const cache = new WeakMap<Projet, BilanImplantation>();

export function bilanImplantation(projet: Projet): BilanImplantation | null {
  if (!surParcelle(projet)) return null;
  const deja = cache.get(projet);
  if (deja) return deja;
  const R = regles(projet).implantation;
  const pp = parcellePlan(projet);
  const zone = zoneConstructible(pp);
  const polys = empriseBatiment(projet);
  const emprise = r2(aireEmprise(polys));
  const pb: ProblemeImplantation[] = [];
  const ces = pp.surface > 0 ? r2((emprise / pp.surface) * 100) : 0;
  // amenagements « en dur » non couverts (terrasse, allée…) : comptés dans les espaces libres
  const espacesLibres = r2(Math.max(0, pp.surface - emprise));

  // --- reculs, limite par limite
  const distances: DistanceLimite[] = pp.limites.map((l) => {
    const d = polys.length ? Math.min(...polys.map((p) => distanceAuSegment(p, l.a, l.b))) : Infinity;
    return { limite: l, distance: r2(d), recul: l.recul, ok: d + 0.01 >= l.recul };
  });
  const dansParcelle = polys.every((p) => contenuDans(p, pp.contour, 0.01));
  const dansZone = !!zone && polys.every((p) => contenuDans(p, zone.contour, 0.02));
  if (polys.length && !dansParcelle) pb.push({ code: "implantation", gravite: "erreur", message: "Le bâtiment dépasse de la parcelle : déplacez-le à l'intérieur des limites." });
  for (const d of distances) {
    if (!polys.length || d.ok) continue;
    const quoi = d.limite.type === "voie" ? `la voie${d.limite.nomVoie ? ` (${d.limite.nomVoie})` : ""}` : `la limite ${d.limite.nom}`;
    pb.push({ code: "implantation", gravite: "erreur", message: `Recul insuffisant par rapport à ${quoi} : ${f(d.distance)} m pour ${f(d.recul)} m demandés.`, point: { x: (d.limite.a.x + d.limite.b.x) / 2, y: (d.limite.a.y + d.limite.b.y) / 2 } });
  }
  if (polys.length && dansParcelle && !dansZone && distances.every((d) => d.ok)) pb.push({ code: "implantation", gravite: "erreur", message: "Le bâtiment sort de la zone constructible." });
  // --- emprise au sol
  if (ces > R.cesMax + 1e-6) pb.push({ code: "implantation", gravite: "erreur", message: `Emprise au sol de ${f(emprise)} m², soit ${f(ces, 1)} % de la parcelle : le maximum est de ${f(R.cesMax, 0)} % (${f((R.cesMax / 100) * pp.surface)} m²).` });
  // --- hauteur et niveaux
  let zToit = 0;
  try {
    zToit = Math.max(0, ...calculerToitures(projet, undefined).map((t) => t.zHaut));
  } catch {
    zToit = 0;
  }
  const hauteur = r2(hauteurBatiment(projet, zToit));
  const niveaux = nombreNiveaux(projet);
  if (polys.length && hauteur > R.hauteurMax + 1e-6) pb.push({ code: "implantation", gravite: "erreur", message: `Hauteur du bâtiment de ${f(hauteur)} m : le maximum est de ${f(R.hauteurMax)} m.` });
  if (polys.length && niveaux > R.niveauxMax) pb.push({ code: "implantation", gravite: "erreur", message: `${niveaux} niveaux : le maximum est de ${R.niveauxMax} (rez-de-chaussée compris).` });

  // --- entrée côté voie
  const voies = pp.limites.filter((l) => l.type === "voie");
  const porte = porteEntree(projet);
  let entreeVersVoie: boolean | null = null;
  if (porte && voies.length) {
    entreeVersVoie = voies.some((v) => porte.normale.x * v.normale.x + porte.normale.y * v.normale.y > 0.7);
    if (!entreeVersVoie) pb.push({ code: "implantation", gravite: "avertissement", message: "La porte d'entrée ne donne pas du côté de la voie.", point: porte.p });
  }

  // --- éléments existants : arbres gardés, constructions conservées, servitude
  const existants = existantsPlan(projet);
  for (const e of existants) {
    if (!polys.length) break;
    const d = Math.min(...polys.map((p) => (e.poly.length >= 3 ? distancePolys(p, e.poly) : distancePointPoly(e.p, p))));
    if (e.type === "arbre" && e.garder && d < R.margeArbre - 0.01) pb.push({ code: "implantation", gravite: "erreur", message: `Le bâtiment empiète sur l'arbre à garder${e.nom ? ` « ${e.nom} »` : ""} (couronne + ${f(R.margeArbre)} m).`, point: e.p });
    if (e.type === "construction" && e.garder && d < R.margeExistant - 0.01) pb.push({ code: "implantation", gravite: "erreur", message: `Le bâtiment est à moins de ${f(R.margeExistant)} m de la construction existante${e.nom ? ` « ${e.nom} »` : ""}.`, point: e.p });
    if (e.type === "servitude" && d < 0.01) pb.push({ code: "implantation", gravite: "erreur", message: "Le bâtiment est construit sur la servitude de passage.", point: e.p });
    if ((e.type === "puits" || e.type === "poteau") && d < 0.3) pb.push({ code: "implantation", gravite: "erreur", message: `Le bâtiment recouvre ${e.type === "puits" ? "le puits" : "le poteau électrique"}.`, point: e.p });
  }

  // --- assainissement
  const puits = existants.filter((e) => e.type === "puits");
  const assainissement: ControleAssainissement[] = [];
  for (const a of amenagementsPlan(projet)) {
    if (a.type !== "fosse" && a.type !== "puisard") continue;
    const fosse = a.type === "fosse";
    const dLim = Math.min(...pp.limites.map((l) => distanceAuSegment(a.poly, l.a, l.b)));
    const dBat = polys.length ? Math.min(...polys.map((p) => distancePolys(a.poly, p))) : Infinity;
    const dPuits = puits.length ? Math.min(...puits.map((q) => distancePointPoly(q.p, a.poly))) : null;
    const dVoie = voies.length ? Math.min(...voies.map((v) => distanceAuSegment(a.poly, v.a, v.b))) : null;
    const minLim = fosse ? R.fosseLimite : R.puisardLimite, minBat = fosse ? R.fosseBatiment : R.puisardBatiment, minPuits = fosse ? R.fossePuits : R.puisardPuits;
    const nom = fosse ? "La fosse septique" : "Le puisard";
    let ok = true;
    if (!contenuDans(a.poly, pp.contour, 0.01)) {
      pb.push({ code: "assainissement", gravite: "erreur", message: `${nom} dépasse de la parcelle.`, point: a.p });
      ok = false;
    } else if (dLim + 0.01 < minLim) {
      pb.push({ code: "assainissement", gravite: "erreur", message: `${nom} est à ${f(dLim)} m d'une limite (minimum ${f(minLim)} m).`, point: a.p });
      ok = false;
    }
    if (dBat + 0.01 < minBat) {
      pb.push({ code: "assainissement", gravite: "erreur", message: `${nom} est à ${f(dBat)} m du bâtiment (minimum ${f(minBat)} m).`, point: a.p });
      ok = false;
    }
    if (dPuits !== null && dPuits + 0.01 < minPuits) {
      pb.push({ code: "assainissement", gravite: "erreur", message: `${nom} est à ${f(dPuits)} m d'un puits (minimum ${f(minPuits)} m).`, point: a.p });
      ok = false;
    }
    if (fosse && dVoie !== null && dVoie > R.vidangeMax + 0.01) {
      pb.push({ code: "assainissement", gravite: "avertissement", message: `La fosse septique est à ${f(dVoie)} m de la voie : vidange difficile (conseillé : ${f(R.vidangeMax)} m au plus).`, point: a.p });
    }
    assainissement.push({ type: a.type, p: a.p, distanceLimites: r2(dLim), distanceBatiment: r2(dBat), distancePuits: dPuits === null ? null : r2(dPuits), distanceVoie: dVoie === null ? null : r2(dVoie), ok });
  }

  const res: BilanImplantation = {
    parcelle: pp,
    zone,
    zoneSurface: zone ? r2(aireAnneau(zone.contour)) : 0,
    emprise,
    ces,
    cesMax: R.cesMax,
    espacesLibres,
    distances,
    dansZone,
    hauteur,
    hauteurMax: R.hauteurMax,
    niveaux,
    niveauxMax: R.niveauxMax,
    entreeVersVoie,
    assainissement,
    problemes: pb,
  };
  cache.set(projet, res);
  return res;
}
