/**
 * Éclairage : propriétés effectives des luminaires et placement automatique.
 *
 * Placement automatique (IA et bouton « Placer l'éclairage ») :
 * - au moins un point lumineux par pièce (deux dans les grandes pièces), du type adapté à la pièce ;
 * - un éclairage sous les meubles hauts de la cuisine ;
 * - une applique à chaque porte donnant sur l'extérieur (entrée), une applique par façade ;
 * - des bornes de jardin le long de l'allée côté rue et un éclairage de portail ;
 * - une guirlande ou des appliques sur les balcons et terrasses ;
 * - un balisage des marches pour les escaliers.
 */
import type { Luminaire, Mur, Piece, Point, Projet } from "../modele/schema";
import { centrePolygone, coteExterieur, directionMur, longueurMur, pointDansPolygone, pointSurMur, surfacePolygone } from "../modele/geometrie";
import { typeLuminaire, type TypeLuminaire } from "../catalogue/v2";
import { infosNiveau, niveauRDC } from "../niveaux";
import { regles } from "../regles";
import { boiteBatiment, terrainComplet } from "../pentes";
import { geoEscalier } from "../garde-corps";

const r2 = (v: number) => Math.round(v * 100) / 100;

/** Propriétés effectives (valeurs du luminaire, sinon celles du catalogue) */
export function proprietesLuminaire(projet: Projet, l: Luminaire): { type: TypeLuminaire; puissance: number; flux: number; temperature: number; hauteur: number; portee: number; exterieur: boolean } {
  const t = typeLuminaire(l.catalogueId);
  const n = projet.niveaux.find((x) => x.id === l.niveauId);
  const hsp = n ? infosNiveau(n, projet).hsp : 2.5;
  // posé au plafond : à la hauteur sous plafond du niveau (moins quelques centimètres)
  const auPlafond = t.pose === "plafond" || t.pose === "encastre";
  const hauteur = l.hauteurPose ?? (auPlafond ? r2(hsp - 0.03) : t.pose === "suspendu" && !t.exterieur ? Math.min(t.hauteur, hsp - 0.5) : t.hauteur);
  return { type: t, puissance: l.puissance ?? t.puissance, flux: l.flux ?? t.flux, temperature: l.temperature ?? t.temperature, hauteur, portee: t.portee, exterieur: !!t.exterieur };
}

/** Rubrique d'une pièce (d'après son nom) */
function genrePiece(nom: string): "sejour" | "cuisine" | "chambre" | "eau" | "circulation" | "autre" {
  const n = nom.toLowerCase();
  if (/s[ée]jour|salon|living|salle à manger|repas/.test(n)) return "sejour";
  if (/cuisine/.test(n)) return "cuisine";
  if (/chambre|suite/.test(n)) return "chambre";
  if (/bain|douche|eau|wc|toilette|sanitaire|buanderie/.test(n)) return "eau";
  if (/couloir|d[ée]gagement|hall|entr[ée]e|palier|circulation|escalier/.test(n)) return "circulation";
  return "autre";
}

/** Point intérieur à un polygone (centre si possible, sinon le point de grille le plus central) */
function pointInterieur(contour: Point[]): Point {
  const c = centrePolygone(contour);
  if (pointDansPolygone(c, contour)) return c;
  const xs = contour.map((p) => p.x), ys = contour.map((p) => p.y);
  let best = contour[0], db = Infinity;
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.25)
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += 0.25) {
      const q = { x, y };
      if (!pointDansPolygone(q, contour)) continue;
      const d = Math.hypot(q.x - c.x, q.y - c.y);
      if (d < db) (db = d), (best = q);
    }
  return best;
}

const dansPiece = (p: Point, pc: Piece) => pointDansPolygone(p, pc.contour);

/** Places automatiquement l'éclairage manquant ; renvoie le projet et le nombre de luminaires ajoutés */
export function placerEclairage(projet: Projet, options: { exterieur?: boolean; jardin?: boolean } = {}): { projet: Projet; ajoutes: number } {
  const R = regles(projet).eclairage;
  const ajout: Luminaire[] = [];
  const existants = projet.luminaires ?? [];
  const ids = new Set(existants.map((l) => l.id));
  let k = existants.length;
  const nouvelId = () => {
    let id = `lum${++k}`;
    while (ids.has(id)) id = `lum${++k}`;
    ids.add(id);
    return id;
  };
  const poser = (niveauId: string, catalogueId: string, p: Point, rotation = 0) => ajout.push({ id: nouvelId(), niveauId, catalogueId, x: r2(p.x), y: r2(p.y), rotation: Math.round(rotation) });

  // 1. pièces : au moins un point lumineux, du type adapté
  for (const pc of projet.pieces) {
    const deja = existants.filter((l) => l.niveauId === pc.niveauId && dansPiece({ x: l.x, y: l.y }, pc) && !typeLuminaire(l.catalogueId).exterieur).length;
    if (deja >= R.pointsMinParPiece) continue;
    const g = genrePiece(pc.nom);
    const s = surfacePolygone(pc.contour);
    const c = pointInterieur(pc.contour);
    const xs = pc.contour.map((p) => p.x), ys = pc.contour.map((p) => p.y);
    const long = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
    if (g === "sejour") {
      poser(pc.niveauId, "lum-suspension", c);
      if (s > 20) {
        // plafonniers complémentaires de part et d'autre
        const d = (long ? Math.max(...xs) - Math.min(...xs) : Math.max(...ys) - Math.min(...ys)) / 4;
        for (const sg of [-1, 1]) {
          const q = long ? { x: c.x + sg * d, y: c.y } : { x: c.x, y: c.y + sg * d };
          if (dansPiece(q, pc)) poser(pc.niveauId, "spot-encastre", q);
        }
      }
    } else if (g === "cuisine") {
      poser(pc.niveauId, "reglette-led", c, long ? 0 : 90);
      // éclairage sous meubles hauts : près du meuble de cuisine s'il y en a un
      const meuble = projet.mobilier.find((m) => m.niveauId === pc.niveauId && /cuisine|evier|plan/.test(m.catalogueId) && dansPiece({ x: m.x, y: m.y }, pc));
      if (meuble) poser(pc.niveauId, "eclairage-sous-meuble", { x: meuble.x, y: meuble.y }, meuble.rotation);
    } else if (g === "chambre") {
      poser(pc.niveauId, "plafonnier-led", c);
    } else if (g === "eau") {
      poser(pc.niveauId, s < 3 ? "spot-encastre" : "plafonnier-led", c);
    } else if (g === "circulation") {
      // spots tous les 2,5 m le long de la plus grande dimension
      const L = long ? Math.max(...xs) - Math.min(...xs) : Math.max(...ys) - Math.min(...ys);
      const n = Math.max(1, Math.round(L / 2.5));
      let poses = 0;
      for (let i = 0; i < n; i++) {
        const f = (i + 0.5) / n;
        const q = long ? { x: Math.min(...xs) + f * L, y: c.y } : { x: c.x, y: Math.min(...ys) + f * L };
        if (dansPiece(q, pc)) (poser(pc.niveauId, "spot-encastre", q), poses++);
      }
      if (!poses) poser(pc.niveauId, "spot-encastre", c);
    } else {
      poser(pc.niveauId, "plafonnier-led", c);
      if (s > 25) {
        const d = (long ? Math.max(...xs) - Math.min(...xs) : Math.max(...ys) - Math.min(...ys)) / 4;
        const q = long ? { x: c.x + d, y: c.y } : { x: c.x, y: c.y + d };
        if (dansPiece(q, pc)) poser(pc.niveauId, "plafonnier-led", q);
      }
    }
  }

  // 2. escaliers : balisage des marches (une marche sur quatre)
  for (const e of projet.escaliers ?? []) {
    if (existants.some((l) => l.niveauId === e.niveauId && l.catalogueId === "eclairage-marches")) continue;
    const g = geoEscalier(projet, e);
    g.marches.forEach((m, i) => {
      if (i % 4 !== 1) return;
      const c = m.pts.reduce((s, q) => ({ x: s.x + q.x / m.pts.length, y: s.y + q.y / m.pts.length }), { x: 0, y: 0 });
      poser(e.niveauId, "eclairage-marches", c);
    });
  }

  if (options.exterieur !== false) {
    const rdc = niveauRDC(projet);
    const murs = projet.murs.filter((m) => m.niveauId === rdc.id);
    const vueRdc = { ...projet, pieces: projet.pieces.filter((p) => p.niveauId === rdc.id) };
    const exterieur = (m: Mur) => {
      const cote = coteExterieur(vueRdc, m);
      const u = directionMur(m);
      const s = cote === "gauche" ? 1 : -1;
      return { x: -u.y * s, y: u.x * s };
    };
    const extDeja = existants.some((l) => typeLuminaire(l.catalogueId).exterieur);
    if (!extDeja) {
      // 3. entrée : applique à côté de chaque porte extérieure
      const mursFacade = new Set<string>();
      for (const po of projet.portes) {
        const m = murs.find((x) => x.id === po.murId);
        if (!m) continue;
        const vr = vueRdc;
        const cote = coteExterieur(vr, m);
        const autre = cote === "gauche" ? "droite" : "gauche";
        // porte extérieure : une face sans pièce
        const u = directionMur(m);
        const s = cote === "gauche" ? 1 : -1;
        const c = pointSurMur(m, po.position);
        const q = { x: c.x - u.y * (m.epaisseur / 2 + 0.06) * s, y: c.y + u.x * (m.epaisseur / 2 + 0.06) * s };
        if (vr.pieces.some((p) => pointDansPolygone(q, p.contour))) continue;
        void autre;
        const d = po.largeur / 2 + 0.3;
        const pos = pointSurMur(m, Math.min(longueurMur(m) - 0.2, po.position + d));
        const n = exterieur(m);
        poser(rdc.id, "applique-exterieure", { x: pos.x + n.x * (m.epaisseur / 2 + 0.05), y: pos.y + n.y * (m.epaisseur / 2 + 0.05) }, (Math.atan2(n.y, n.x) * 180) / Math.PI);
        mursFacade.add(m.id);
      }
      // 4. façades : une applique au milieu du plus long mur extérieur de chaque orientation
      const parOrientation = new Map<string, Mur>();
      for (const m of murs) {
        const n = exterieur(m);
        const c = pointSurMur(m, longueurMur(m) / 2);
        const q = { x: c.x + n.x * (m.epaisseur / 2 + 0.1), y: c.y + n.y * (m.epaisseur / 2 + 0.1) };
        if (vueRdc.pieces.some((p) => pointDansPolygone(q, p.contour))) continue;
        const o = Math.abs(n.x) > Math.abs(n.y) ? (n.x > 0 ? "est" : "ouest") : n.y > 0 ? "nord" : "sud";
        const prec = parOrientation.get(o);
        if (!prec || longueurMur(m) > longueurMur(prec)) parOrientation.set(o, m);
      }
      for (const m of parOrientation.values()) {
        if (mursFacade.has(m.id)) continue;
        const n = exterieur(m);
        const c = pointSurMur(m, longueurMur(m) / 2);
        poser(rdc.id, "hublot-etanche", { x: c.x + n.x * (m.epaisseur / 2 + 0.05), y: c.y + n.y * (m.epaisseur / 2 + 0.05) }, (Math.atan2(n.y, n.x) * 180) / Math.PI);
      }
      // 5. jardin : bornes le long de l'allée côté rue et éclairage du portail
      if (options.jardin !== false) {
        const b = boiteBatiment(projet);
        if (b) {
          const t = terrainComplet(projet, b);
          const cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2;
          const limite = { sud: t.origine.y, nord: t.origine.y + t.profondeur, ouest: t.origine.x, est: t.origine.x + t.largeur }[t.voie];
          const facade = { sud: b.min.y, nord: b.max.y, ouest: b.min.x, est: b.max.x }[t.voie];
          const vertical = t.voie === "sud" || t.voie === "nord";
          const n = Math.max(1, Math.floor(Math.abs(facade - limite) / 2.5));
          for (let i = 1; i <= n; i++) {
            const v = facade + ((limite - facade) * i) / (n + 1);
            for (const sg of [-1, 1]) poser(rdc.id, "borne-jardin", vertical ? { x: cx + sg * 0.9, y: v } : { x: v, y: cy + sg * 0.9 });
          }
          const portail = vertical ? { x: t.origine.x + (t.acces ?? t.largeur / 2) - t.largeurAcces / 2 - 0.3, y: limite } : { x: limite, y: t.origine.y + (t.acces ?? t.profondeur / 2) - t.largeurAcces / 2 - 0.3 };
          poser(rdc.id, "eclairage-portail", portail);
        }
      }
    }
    // 6. balcons et terrasses en étage : une applique côté mur
    for (const d of projet.dalles) {
      if (!d.usage || d.usage === "plancher" || d.usage === "dallage") continue;
      if (existants.some((l) => l.niveauId === d.niveauId && pointDansPolygone({ x: l.x, y: l.y }, d.contour))) continue;
      const c = pointInterieur(d.contour);
      poser(d.niveauId, d.usage === "terrasse" ? "guirlande-terrasse" : "applique-exterieure", c);
    }
  }
  return { projet: { ...projet, luminaires: [...existants, ...ajout] }, ajoutes: ajout.length };
}

/** Puissance totale installée (W) et nombre de points par niveau (pour le plan électrique et le métré) */
export function bilanEclairage(projet: Projet): { puissance: number; points: number; parNiveau: Record<string, number> } {
  let puissance = 0;
  const parNiveau: Record<string, number> = {};
  for (const l of projet.luminaires ?? []) {
    puissance += proprietesLuminaire(projet, l).puissance;
    parNiveau[l.niveauId] = (parNiveau[l.niveauId] ?? 0) + 1;
  }
  return { puissance: Math.round(puissance), points: (projet.luminaires ?? []).length, parNiveau };
}
