/**
 * verification/niveaux.ts — contrôles V2 : multi-niveaux, escaliers, garde-corps, pentes, éclairage.
 *
 * - continuité structurelle : murs porteurs et poteaux portés par le niveau du dessous
 *   (avertissement en cas de porte-à-faux) ;
 * - pièces d'eau superposées de préférence ;
 * - escaliers : marches, Blondel, échappée, trémie libre de murs, chaque étage desservi ;
 * - garde-corps exigés partout où la chute dépasse 1 m ;
 * - pentes : toiture selon la couverture, rampes, terrasses ;
 * - au moins un point lumineux par pièce (si l'éclairage a été placé).
 */
import type { Mur, Point, Projet } from "../modele/schema";
import { centrePolygone, longueurMur, pointDansPolygone, pointSurMur, projeterSurMur } from "../modele/geometrie";
import { niveauEnDessous, niveauRDC, niveauxTries, niveauActif } from "../niveaux";
import { regles } from "../regles";
import { geoEscalier, oublisGardeCorps, controlerGardeCorps } from "../garde-corps";
import { controlerPente } from "../toitures";
import { calculerRampe } from "../pentes";
import { intersection, aireTotale, pointDansPoly } from "../geo/polygones";
import { typeLuminaire } from "../catalogue/v2";
import type { Probleme } from "./verifier";

const cm = (v: number) => `${Math.round(v * 100)} cm`;
const PIECE_EAU = /bain|douche|eau|wc|toilette|sanitaire|cuisine|buanderie/i;

/** Murs considérés porteurs : épaisseur ≥ 15 cm (murs extérieurs et refends) */
const porteur = (m: Mur) => m.epaisseur >= 0.15 - 1e-6;

/**
 * Pièces par lesquelles on arrive à un niveau (escalier qui y monte, ou qui en part) :
 * point de départ du contrôle « toutes les pièces accessibles » des étages et sous-sols.
 */
export function departsNiveau(projet: Projet, niveauId: string): string[] {
  const res = new Set<string>();
  const pieces = projet.pieces.filter((p) => p.niveauId === niveauId);
  const dans = (q: Point) => pieces.filter((p) => pointDansPolygone(q, p.contour)).forEach((p) => res.add(p.id));
  for (const e of projet.escaliers ?? []) {
    const g = geoEscalier(projet, e);
    if (e.niveauId === niveauId) {
      dans(g.ligneFoulee[0] ?? { x: e.x, y: e.y });
      dans({ x: e.x, y: e.y });
    }
    if (g.niveauHautId === niveauId) {
      const f = g.ligneFoulee;
      const a = f[f.length - 1], b = f[f.length - 2] ?? f[0];
      const L = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      dans({ x: a.x + ((a.x - b.x) / L) * 0.3, y: a.y + ((a.y - b.y) / L) * 0.3 });
      for (const t of g.tremie) dans(centrePolygone(t.contour));
    }
  }
  return [...res];
}

/** Contrôles qui concernent plusieurs niveaux et les éléments V2 */
export function verifierV2(projet: Projet): Probleme[] {
  const pb: Probleme[] = [];
  const R = regles(projet);
  const niveaux = niveauxTries(projet);
  const rdc = niveauRDC(projet);

  // --- escaliers
  for (const e of projet.escaliers ?? []) {
    const g = geoEscalier(projet, e);
    const ref = [{ famille: "escaliers" as const, id: e.id }];
    const p = g.ligneFoulee[Math.floor(g.ligneFoulee.length / 2)] ?? { x: e.x, y: e.y };
    for (const a of g.avertissements) pb.push({ code: "escaliers", gravite: "avertissement", message: `Escalier « ${e.id} » : ${a}`, elements: ref, point: p });
    if (g.niveauHautId && g.echappee < R.escaliers.echappeeMin - 0.005)
      pb.push({ code: "escaliers", gravite: "erreur", message: `Escalier « ${e.id} » : échappée de ${cm(g.echappee)}, inférieure à ${cm(R.escaliers.echappeeMin)}.`, elements: ref, point: p });
    // mur du niveau du dessus qui traverse la trémie
    if (g.niveauHautId)
      for (const m of projet.murs.filter((x) => x.niveauId === g.niveauHautId)) {
        const L = longueurMur(m);
        const n = Math.max(2, Math.ceil(L / 0.1));
        let dedans = 0;
        for (let i = 1; i < n; i++) if (g.tremie.some((t) => pointDansPoly(pointSurMur(m, (i * L) / n), t))) dedans++;
        if (dedans * (L / n) > 0.2)
          pb.push({ code: "escaliers", gravite: "erreur", message: `Le mur « ${m.id} » passe au-dessus de la trémie de l'escalier « ${e.id} ».`, elements: [...ref, { famille: "murs", id: m.id }], point: p });
      }
    // escalier qui traverse un mur de son niveau
    for (const m of projet.murs.filter((x) => x.niveauId === e.niveauId)) {
      const L = longueurMur(m);
      const n = Math.max(2, Math.ceil(L / 0.1));
      let dedans = 0;
      for (let i = 1; i < n; i++) {
        const q = pointSurMur(m, (i * L) / n);
        if (g.marches.some((mm) => pointDansPolygone(q, mm.pts))) dedans++;
      }
      if (dedans * (L / n) > 0.15)
        pb.push({ code: "escaliers", gravite: "erreur", message: `L'escalier « ${e.id} » traverse le mur « ${m.id} ».`, elements: [...ref, { famille: "murs", id: m.id }], point: p });
    }
  }
  // chaque niveau habitable au-dessus (ou en dessous) du RDC est desservi par un escalier
  for (const n of niveaux) {
    if (n.id === rdc.id) continue;
    const pieces = projet.pieces.filter((p) => p.niveauId === n.id);
    const mursN = projet.murs.filter((m) => m.niveauId === n.id);
    if (!pieces.length && !mursN.length) continue;
    if (n.type === "vide-sanitaire") continue;
    const bas = niveauEnDessous(projet, n.id);
    const desservi = (projet.escaliers ?? []).some((e) => {
      const g = geoEscalier(projet, e);
      return g.niveauHautId === n.id || (e.niveauId === n.id && n.altitude < rdc.altitude);
    });
    if (!desservi)
      pb.push({ code: "escaliers", gravite: "erreur", message: `Aucun escalier ne mène au niveau « ${n.nom} »${bas ? ` depuis « ${bas.nom} »` : ""}.`, elements: [], point: pieces[0] ? centrePolygone(pieces[0].contour) : undefined });
  }

  // --- continuité structurelle et pièces d'eau
  const tol = R.structure.toleranceAlignement;
  for (const n of niveaux) {
    const bas = niveauEnDessous(projet, n.id);
    if (!bas || n.altitude <= rdc.altitude - 1e-6) continue;
    const mursBas = projet.murs.filter((m) => m.niveauId === bas.id);
    if (!mursBas.length) continue;
    const porteursBas = mursBas.filter(porteur);
    const supportes = (q: Point) => porteursBas.some((m) => projeterSurMur(m, q).ecart <= m.epaisseur / 2 + tol);
    for (const m of projet.murs.filter((x) => x.niveauId === n.id && porteur(x))) {
      const L = longueurMur(m);
      const k = Math.max(2, Math.ceil(L / 0.1));
      let libre = 0, pire: Point | null = null;
      for (let i = 0; i <= k; i++) {
        const q = pointSurMur(m, (i * L) / k);
        if (!supportes(q)) {
          libre += L / k;
          pire ??= q;
        }
      }
      if (libre > R.structure.porteAFauxMax + 1e-6)
        pb.push({
          code: "structure",
          gravite: "avertissement",
          message: `Mur porteur « ${m.id} » (${n.nom}) : ${cm(libre)} sans mur porteur en dessous (porte-à-faux, poutre à prévoir).`,
          elements: [{ famille: "murs", id: m.id }],
          point: pire ?? undefined,
        });
    }
    // poteaux (objets « poteau » du catalogue) alignés
    const poteaux = (id: string) => projet.mobilier.filter((x) => x.niveauId === id && /poteau/.test(x.catalogueId));
    const pBas = poteaux(bas.id);
    for (const po of poteaux(n.id)) {
      const ok = pBas.some((q) => Math.hypot(q.x - po.x, q.y - po.y) <= tol + 1e-6) || supportes({ x: po.x, y: po.y });
      if (!ok)
        pb.push({ code: "structure", gravite: "avertissement", message: `Poteau « ${po.id} » (${n.nom}) non aligné avec un poteau ou un mur porteur du niveau inférieur.`, elements: [{ famille: "mobilier", id: po.id }], point: { x: po.x, y: po.y } });
    }
    // pièces d'eau superposées
    const eauBas = projet.pieces.filter((p) => p.niveauId === bas.id && PIECE_EAU.test(p.nom));
    for (const p of projet.pieces.filter((x) => x.niveauId === n.id && PIECE_EAU.test(x.nom))) {
      const recouvre = eauBas.length && aireTotale(intersection([p.contour], eauBas.map((b) => b.contour))) > 0.5;
      if (!recouvre)
        pb.push({ code: "pieces-eau", gravite: "avertissement", message: `« ${p.nom} » (${n.nom}) n'est pas au-dessus d'une pièce d'eau : descentes d'eaux usées plus longues.`, elements: [{ famille: "pieces", id: p.id }], point: centrePolygone(p.contour) });
    }
  }

  // --- garde-corps
  for (const o of oublisGardeCorps(projet)) {
    const [a, b] = o.segments[0];
    const ref = o.exigence.escalierId ? [{ famille: "escaliers" as const, id: o.exigence.escalierId }] : o.exigence.elementId && projet.dalles.some((d) => d.id === o.exigence.elementId) ? [{ famille: "dalles" as const, id: o.exigence.elementId }] : [];
    pb.push({
      code: "garde-corps",
      gravite: "erreur",
      message: `${o.exigence.source} : garde-corps manquant sur ${o.longueur.toFixed(2).replace(".", ",")} m (chute de ${o.exigence.chute.toFixed(2).replace(".", ",")} m).`,
      elements: ref,
      point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    });
  }
  for (const g of projet.gardeCorps ?? [])
    for (const a of controlerGardeCorps(projet, g)) pb.push({ code: "garde-corps", gravite: "avertissement", message: `Garde-corps « ${g.id} » : ${a}`, elements: [{ famille: "gardeCorps", id: g.id }], point: g.points[0] });

  // --- pentes
  if (projet.toiture) {
    const a = controlerPente(projet, projet.toiture);
    if (a) pb.push({ code: "pentes", gravite: "avertissement", message: `Toiture : ${a}`, elements: [] });
  }
  for (const z of projet.toitures ?? []) {
    const { id: _i, nom, zone: _z, ...t } = z;
    void _i;
    void _z;
    const a = controlerPente(projet, t);
    if (a) pb.push({ code: "pentes", gravite: "avertissement", message: `Toiture « ${nom} » : ${a}`, elements: [] });
  }
  for (const r of projet.rampes ?? []) {
    const c = calculerRampe(projet, r);
    for (const a of c.avertissements) pb.push({ code: "pentes", gravite: a.startsWith("Pente") ? "erreur" : "avertissement", message: `Rampe « ${r.id} » : ${a}`, elements: [{ famille: "rampes", id: r.id }], point: { x: (r.debut.x + r.fin.x) / 2, y: (r.debut.y + r.fin.y) / 2 } });
  }
  for (const d of projet.dalles) {
    if (!d.usage || d.usage === "plancher" || d.usage === "dallage" || d.pente === undefined) continue;
    if (d.pente < R.toitures.penteTerrasseMin - 1e-6)
      pb.push({ code: "pentes", gravite: "avertissement", message: `Dalle « ${d.id} » (${d.usage}) : pente d'écoulement de ${d.pente} %, au moins ${R.toitures.penteTerrasseMin} % conseillé.`, elements: [{ famille: "dalles", id: d.id }], point: centrePolygone(d.contour) });
  }

  // --- éclairage : au moins un point lumineux par pièce (dès que l'éclairage a été placé)
  if ((projet.luminaires ?? []).length) {
    for (const p of projet.pieces) {
      const n = projet.luminaires.filter((l) => l.niveauId === p.niveauId && !typeLuminaire(l.catalogueId).exterieur && pointDansPolygone({ x: l.x, y: l.y }, p.contour)).length;
      if (n < R.eclairage.pointsMinParPiece)
        pb.push({ code: "eclairage", gravite: "avertissement", message: `« ${p.nom} » n'a aucun point lumineux.`, elements: [{ famille: "pieces", id: p.id }], point: centrePolygone(p.contour) });
    }
  }
  void niveauActif;
  return pb;
}
