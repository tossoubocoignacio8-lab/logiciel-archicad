/**
 * adapter — ADAPTATION AUTOMATIQUE D'UN PLAN AU CLIMAT CHAUD ET HUMIDE (V1.9)
 * ============================================================================
 * Appliquée par les générateurs à la fin de la conception (après rotation, et de nouveau après
 * l'implantation sur une parcelle, car l'orientation réelle change) :
 *
 *   1. toiture : débord porté à la valeur « climat.debordToiture » (80 cm par défaut) ; sous une tôle,
 *      faux plafond, isolation et ventilation des combles ;
 *   2. façades Est et Ouest : baies ramenées à « climat.largeurMaxBaieEstOuest » (1,20 m), fenêtres
 *      protégées par un brise-soleil ; à l'étage, auvents au-dessus des fenêtres Nord et Sud des niveaux
 *      couverts par un autre niveau (le débord de toiture ne les protège pas) ;
 *   3. ventilation traversante : pour chaque pièce principale qui n'en a pas, fenêtre ajoutée sur une
 *      autre façade (opposée de préférence, hors Est-Ouest si possible) ; à défaut, porte à imposte
 *      ventilée vers le dégagement, et claustra au bout du dégagement ;
 *   4. trottoir périphérique (pente d'évacuation des eaux autour de la maison).
 *
 * Rien n'est supprimé : les fenêtres gardent leur position, on n'ajoute une fenêtre que là où elle ne
 * touche ni un angle, ni une autre ouverture, ni un meuble haut.
 */

import type { Mur, Ouverture, Piece, Projet } from "../modele/schema";
import { directionMur } from "../modele/geometrie";
import { regles } from "../regles";
import { TYPES_FENETRES, typeFenetre, typePorte } from "../catalogue";
import { dimensionsMobilier } from "../catalogue";
import { intersecter, intervallesLibres, polysSeCoupent, portionsVers, zonesFenetre } from "../verification/outils";
import { genrePiece, infosMeubles, liaisonsPieces } from "../verification/verifier";
import { repereDe } from "../vues/mesures";
import { reglagesToiture } from "../toitures";
import { azimutReel, ecartAngle, facadeDeAzimut, NOMS_FACADES, ouverturesExterieures, ventilationParPiece, type OuvertureExt } from "./index";

const r2 = (v: number) => Math.round(v * 100) / 100;

export type ResultatAdaptation = { projet: Projet; adaptations: string[] };

/** Les niveaux couverts par un autre niveau (pas protégés par le débord de toiture) */
function niveauxCouverts(projet: Projet): Set<string> {
  const alt = [...projet.niveaux].sort((a, b) => a.altitude - b.altitude);
  const avecMurs = alt.filter((n) => projet.murs.some((m) => m.niveauId === n.id));
  return new Set(avecMurs.slice(0, -1).map((n) => n.id));
}

/** Fenêtres à poser pour ventiler une pièce, par genre */
function typesVentilation(piece: Piece): string[] {
  const g = genrePiece(piece.nom);
  if (g === "sejour") return ["fenetre-battante-2v-120", "fenetre-nacos-80", "fenetre-battante-1v-80"];
  if (g === "cuisine") return ["fenetre-nacos-80", "fenetre-soufflet-60"];
  return ["fenetre-nacos-80", "fenetre-battante-1v-80", "fenetre-soufflet-60"];
}

export function adapterAuClimat(source: Projet): ResultatAdaptation {
  const projet: Projet = structuredClone(source);
  const R = regles(projet);
  const C = R.climat;
  const adaptations: string[] = [];
  const nord = repereDe(projet).nord;

  // ------------------------------------------------------------------ 1. toiture (réglages par défaut rendus explicites)
  if (!projet.toiture && projet.murs.length) projet.toiture = reglagesToiture(projet);
  const toits = [projet.toiture, ...(projet.toitures ?? [])].filter(Boolean) as NonNullable<Projet["toiture"]>[];
  for (const t of toits) {
    if (t.type === "terrasse") continue;
    if (t.debord < C.debordToiture - 1e-6) {
      t.debord = C.debordToiture;
      if (t === projet.toiture) adaptations.push(`Débord de toiture porté à ${Math.round(C.debordToiture * 100)} cm (ombre sur les façades, murs protégés de la pluie).`);
    }
    if (/tole|bac/.test(t.materiau)) {
      if (C.fauxPlafondSousTole >= 1) t.fauxPlafond = true;
      t.isolation ??= C.isolationSousTole >= 1;
      t.ventilationCombles ??= C.ventilationCombles >= 1;
    }
  }
  if (projet.toiture && /tole|bac/.test(projet.toiture.materiau) && projet.toiture.type !== "terrasse")
    adaptations.push("Sous la toiture en tôle : faux plafond, isolation et combles ventilés.");

  // ------------------------------------------------------------------ 2. façades Est et Ouest
  const murs = new Map(projet.murs.map((m) => [m.id, m]));
  const couverts = niveauxCouverts(projet);
  let reduites = 0, brise = 0, auvents = 0;
  for (const e of ouverturesExterieures(projet)) {
    if (e.famille !== "fenetres" || !e.vitree) continue;
    const o = e.o;
    const eo = e.facade === "est" || e.facade === "ouest";
    if (eo && o.largeur > C.largeurMaxBaieEstOuest + 1e-6) {
      const t = remplacant(C.largeurMaxBaieEstOuest);
      if (t) {
        o.typeId = t.id;
        o.largeur = t.largeur;
        o.allege = t.allege;
        o.hauteur = Math.min(t.hauteur, e.mur.hauteur - t.allege - 0.05);
        o.materiau = t.materiau as Ouverture["materiau"];
        reduites++;
      }
    }
    if (eo && o.largeur > 0.65 && !o.pareSoleil) {
      o.pareSoleil = "brise-soleil";
      brise++;
    }
    if (!eo && o.largeur > 0.65 && !o.pareSoleil && couverts.has(e.mur.niveauId)) {
      o.pareSoleil = "auvent";
      auvents++;
    }
  }
  if (reduites) adaptations.push(`${reduites} baie(s) à l'Est ou à l'Ouest ramenée(s) à ${String(C.largeurMaxBaieEstOuest).replace(".", ",")} m (soleil bas du matin et du soir).`);
  if (brise) adaptations.push(`${brise} fenêtre(s) à l'Est ou à l'Ouest protégée(s) par un brise-soleil.`);
  if (auvents) adaptations.push(`${auvents} auvent(s) au-dessus des fenêtres Nord et Sud des niveaux inférieurs.`);

  // ------------------------------------------------------------------ 3. ventilation traversante
  const hauts = () =>
    infosMeubles(projet).filter((i) => {
      const d = dimensionsMobilier(i.m);
      return !i.regle.mural && d.altitude < 1 && d.altitude + d.hauteur > 0.95;
    });
  const azimutsDe = (piece: Piece, ext: OuvertureExt[]) => ext.filter((x) => x.piece.id === piece.id && (x.ventile || x.claustra)).map((x) => x.azimut);
  /** Pose une ouverture dans un mur extérieur de la pièce, sur une façade assez différente des ouvertures existantes */
  const poser = (piece: Piece, types: string[], ecartMin: number, eviterEO: boolean, claustra = false): string | null => {
    const ext = ouverturesExterieures(projet);
    const az = azimutsDe(piece, ext);
    const H = claustra ? [] : hauts();
    const candidats: { mur: Mur; a: number; b: number; az: number; score: number }[] = [];
    for (const mur of projet.murs) {
      if (mur.niveauId !== piece.niveauId) continue;
      const portions = portionsVers(projet, mur, piece, null);
      if (!portions.length) continue;
      const u = directionMur(mur);
      // côté extérieur : celui où la pièce n'est pas
      const milieu = (portions[0][0] + portions[0][1]) / 2;
      const gauche = { x: mur.debut.x + u.x * milieu - u.y * (mur.epaisseur / 2 + 0.1), y: mur.debut.y + u.y * milieu + u.x * (mur.epaisseur / 2 + 0.1) };
      const pieceAGauche = pointDansPiece(gauche, piece);
      const n = pieceAGauche ? { x: u.y, y: -u.x } : { x: -u.y, y: u.x };
      const a = azimutReel(projet, n);
      if (az.some((x) => ecartAngle(x, a) < ecartMin)) continue;
      const fac = facadeDeAzimut(a);
      const eo = fac === "est" || fac === "ouest";
      if (eviterEO && eo) continue;
      for (const [d1, d2] of intersecter(intervallesLibres(projet, mur), portions)) candidats.push({ mur, a: d1, b: d2, az: a, score: (az.length ? Math.min(...az.map((x) => ecartAngle(x, a))) : 180) - (eo ? 60 : 0) + (d2 - d1) });
    }
    candidats.sort((x, y) => y.score - x.score);
    for (const c of candidats) {
      for (const id of types) {
        const t = typeFenetre(id);
        if (!t || c.b - c.a < t.largeur - 1e-6) continue;
        const milieu = (c.a + c.b) / 2;
        for (let k = 0; k <= (c.b - c.a - t.largeur) / 2 + 1e-6; k += 0.1) {
          for (const pos of k ? [milieu - k, milieu + k] : [milieu]) {
            const zones = zonesFenetre(projet, c.mur, { position: pos, largeur: t.largeur });
            if (H.some((h) => zones.some((z) => polysSeCoupent(z, h.poly)))) continue;
            const fac = facadeDeAzimut(c.az);
            const eo = fac === "est" || fac === "ouest";
            const o: Ouverture = {
              id: `fenetre-clim-${projet.fenetres.length + 1}-${Math.round(pos * 100)}`,
              murId: c.mur.id,
              position: r2(pos),
              largeur: t.largeur,
              hauteur: Math.min(t.hauteur, c.mur.hauteur - t.allege - 0.05),
              allege: t.allege,
              materiau: t.materiau as Ouverture["materiau"],
              typeId: t.id,
              ...(eo && !claustra && t.largeur > 0.65 ? { pareSoleil: "brise-soleil" as const } : {}),
            };
            projet.fenetres.push(o);
            return NOMS_FACADES[fac];
          }
        }
      }
    }
    return null;
  };

  for (let tour = 0; tour < 2; tour++) {
    for (const v of ventilationParPiece(projet, R)) {
      if (v.traversante) continue;
      const piece = v.piece;
      // a. fenêtre sur une façade opposée, puis en angle (hors Est-Ouest d'abord)
      const fac = poser(piece, typesVentilation(piece), 135, true) ?? poser(piece, typesVentilation(piece), 135, false) ?? poser(piece, typesVentilation(piece), 60, true) ?? poser(piece, ["fenetre-nacos-80", "fenetre-soufflet-60"], 60, false);
      if (fac) {
        adaptations.push(`Ventilation traversante : fenêtre ajoutée au ${fac} de « ${piece.nom} ».`);
        continue;
      }
      if (tour > 0) continue;
      // b. porte à imposte ventilée vers un dégagement, et claustra au bout du dégagement
      const liaisons = liaisonsPieces(projet);
      for (const l of liaisons) {
        if (!l.porteId || l.b === "exterieur") continue;
        const autreId = l.a === piece.id ? l.b : l.b === piece.id ? l.a : null;
        const autre = autreId && projet.pieces.find((p) => p.id === autreId);
        if (!autre || !["circulation", "sejour"].includes(genrePiece(autre.nom))) continue;
        const porte = projet.portes.find((p) => p.id === l.porteId);
        if (!porte || !murs.get(porte.murId)) continue;
        const azPiece = azimutsDe(piece, ouverturesExterieures(projet));
        const ouvert = () => azimutsDe(autre, ouverturesExterieures(projet)).some((a) => azPiece.every((x) => ecartAngle(x, a) >= 60));
        let ok = ouvert();
        if (!ok && genrePiece(autre.nom) === "circulation") {
          // claustra au bout du dégagement : posé sur une façade différente de celle de la pièce
          const tmp = { ...autre };
          const az0 = azPiece;
          ok = !!poserClaustra(tmp, az0);
        }
        if (!ok) continue;
        const t = typePorte(porte.typeId);
        if (!/imposte/.test(porte.typeId ?? "") && (t?.fonctionnement ?? "battant") === "battant" && !(t?.ifc.exterieur)) {
          porte.typeId = porte.largeur < 0.78 ? "porte-battante-73-imposte" : "porte-battante-83-imposte";
          adaptations.push(`Ventilation traversante : porte à imposte ventilée entre « ${piece.nom} » et « ${autre.nom} »${genrePiece(autre.nom) === "circulation" ? ", claustras au dégagement" : ""}.`);
          break;
        }
      }
    }
  }

  /** Claustra dans un mur extérieur d'un dégagement, sur une façade différente des azimuts donnés */
  function poserClaustra(circ: Piece, azPiece: number[]): boolean {
    const ext = ouverturesExterieures(projet);
    const deja = azimutsDe(circ, ext);
    if (deja.some((a) => azPiece.every((x) => ecartAngle(x, a) >= 60))) return true;
    for (const mur of projet.murs) {
      if (mur.niveauId !== circ.niveauId) continue;
      const portions = portionsVers(projet, mur, circ, null);
      if (!portions.length) continue;
      const u = directionMur(mur);
      const milieu = (portions[0][0] + portions[0][1]) / 2;
      const gauche = { x: mur.debut.x + u.x * milieu - u.y * (mur.epaisseur / 2 + 0.1), y: mur.debut.y + u.y * milieu + u.x * (mur.epaisseur / 2 + 0.1) };
      const n = pointDansPiece(gauche, circ) ? { x: u.y, y: -u.x } : { x: -u.y, y: u.x };
      const a = azimutReel(projet, n);
      if (azPiece.some((x) => ecartAngle(x, a) < 60)) continue;
      for (const [d1, d2] of intersecter(intervallesLibres(projet, mur), portions)) {
        const t = typeFenetre(d2 - d1 >= 1.05 ? "claustra-beton-100" : "claustra-beton-60")!;
        if (d2 - d1 < t.largeur - 1e-6) continue;
        projet.fenetres.push({
          id: `claustra-${projet.fenetres.length + 1}`,
          murId: mur.id,
          position: r2((d1 + d2) / 2),
          largeur: t.largeur,
          hauteur: t.hauteur,
          allege: Math.min(t.allege, mur.hauteur - t.hauteur - 0.1),
          materiau: "beton" as Ouverture["materiau"],
          typeId: t.id,
        });
        return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------------ 4. trottoir
  if (!projet.climat) projet.climat = { ville: "porto-novo", trottoir: true };
  void nord;
  return { projet, adaptations: [...new Set(adaptations)] };
}

/** La plus large fenêtre ouvrante du catalogue qui ne dépasse pas `max` */
function remplacant(max: number) {
  const prefs = ["fenetre-battante-2v-120", "fenetre-coulissante-120", "fenetre-battante-1v-80"];
  return prefs.map((id) => TYPES_FENETRES.find((t) => t.id === id)).find((t) => t && t.largeur <= max + 1e-6) ?? TYPES_FENETRES.filter((t) => t.largeur <= max && t.fonctionnement !== "toit" && t.fonctionnement !== "claustra").sort((a, b) => b.largeur - a.largeur)[0];
}

function pointDansPiece(p: { x: number; y: number }, piece: Piece): boolean {
  const c = piece.contour;
  let dedans = false;
  for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
    const a = c[i], b = c[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) dedans = !dedans;
  }
  return dedans;
}
