"use client";
/**
 * Plan2D.tsx — L'ÉDITEUR DE PLAN 2D (vue de dessus)
 * ==================================================
 *
 * Affiche le plan (dessiné par lib/vues/plan-svg.ts) et gère la souris :
 *   - molette : zoom ; glisser dans le vide (ou clic droit / molette enfoncée) : déplacer la vue ;
 *   - les outils : sélection, déplacement, mur, porte, fenêtre, pièce, coupe, suppression ;
 *   - l'aimantation : sur la trame (10 cm par défaut, réglable), sur les extrémités des murs, et à l'horizontale/verticale ;
 *   - le glisser-déposer depuis la Bibliothèque (meubles, portes, types de murs, sols...) ;
 *   - le mobilier : sélection, déplacement, poignée de rotation (pas de 15°, libre avec Maj) ;
 *   - les mesures (V1.5) : règles graduées en haut et à gauche, guides tirés depuis les règles
 *     (avec aimantation), origine déplaçable (axes X rouge et Y vert), cotes automatiques,
 *     longueur et angle du mur en cours, saisie au clavier d'une longueur exacte, échelle et nord.
 *
 * Ce composant ne garde pas le projet : il le reçoit (props) et demande
 * les changements à l'éditeur principal (onAppliquer).
 */

import { niveauActif, niveauRDC } from "@/lib/niveaux";
import { contourAnnexe, nomAnnexe } from "@/lib/climat/annexes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Famille, Guide, ModeCote, Point, Projet, Selection } from "@/lib/modele/schema";
import { coterPlan, FAMILLES_COTES, reglagesCotes, type FamilleCote } from "@/lib/cotation";
import { cotesEnSvg } from "@/lib/cotation/rendu";
import { pointsCote } from "@/lib/cotation/manuelles";
import { COTES_ECRAN_DEFAUT } from "@/lib/espace/themes";
import {
  arrondi,
  boiteEnglobante,
  directionMur,
  distance,
  formatM,
  longueurMur,
  pointDansPolygone,
  pointSurMur,
  projeterSurMur,
  surfacePolygone,
} from "@/lib/modele/geometrie";
import {
  ajouterCote,
  ajouterCoteMode,
  ajouterMur,
  ajouterOuverture,
  ajouterPiece,
  ajouterTexte,
  couperCote,
  couperMur,
  deplacer,
  deposer,
  modifier,
  recadrerOuvertures,
  supprimer,
} from "@/lib/modele/operations";
import { dessinerPlan, PALETTE_PAPIER, type PalettePlan } from "@/lib/vues/plan-svg";
import { empreintesV2, estFamilleV2, toucherV2 } from "@/lib/vues/plan-v2";
import { coordonneesAffichees, dessinerMesures, graduations, longueurEchelle, repereDe } from "@/lib/vues/mesures";
import { AFFICHAGE_DEFAUT } from "@/lib/espace/themes";
import { dessinerDistances2D, dessinerParcelle2D } from "@/lib/parcelle/vue2d";
import { surParcelle } from "@/lib/parcelle/controles";
import { empriseBatiment, translaterProjet } from "@/lib/parcelle/batiment";
import { amenagementsPlan } from "@/lib/parcelle/exterieurs";
import { existantsPlan, parcellePlan } from "@/lib/parcelle/geometrie";
import { dimensionsMobilier, empreinteMobilier, localVersPlan, typeFenetre, typePorte } from "@/lib/catalogue";

/** Type MIME utilisé pour glisser un élément de la bibliothèque vers le plan */
export const MIME_CATALOGUE = "application/x-ossature-catalogue";

/** Couleurs du plan (suivent le thème choisi) */
export type CouleursPlan = PalettePlan & { grille: string; grilleForte: string; accent: string };
export const COULEURS_PLAN_DEFAUT: CouleursPlan = { ...PALETTE_PAPIER, grille: "#e4e8ec", grilleForte: "#d3d9df", accent: "#1c6dd0" };

export type Outil =
  | "selection"
  | "deplacer"
  | "mur"
  | "porte"
  | "fenetre"
  | "piece"
  | "mobilier"
  | "cotation"
  | "texte"
  | "main"
  | "zoom"
  | "ligne-coupe"
  | "couper"
  | "gomme";

/** Ce que le menu « Affichage » montre ou masque */
export type Affichage = typeof AFFICHAGE_DEFAUT;
/** Épaisseur des règles (px) */
export const REGLE = 22;

/** Problème signalé par le vérificateur, dessiné en rouge (erreur) ou orange (avertissement) */
export type MarquePlan = { gravite: "erreur" | "avertissement"; message: string; elements: { famille: Famille; id: string }[]; point?: Point };

type Props = {
  projet: Projet;
  /** Projet complet (tous les niveaux) : trémies, garde-corps calculés, calque fantôme */
  complet?: Projet;
  /** Afficher le niveau inférieur en transparence */
  fantome?: boolean;
  selection: Selection;
  outil: Outil;
  aimantation: boolean;
  lectureSeule: boolean;
  ligneCoupe: [Point, Point] | null;
  onSelection: (s: Selection) => void;
  /** historique=false : changement « en continu » (pendant un glisser) */
  onAppliquer: (p: Projet, historique?: boolean) => void;
  onDebutGeste: () => void;
  onLigneCoupe: (l: [Point, Point] | null) => void;
  onCurseur: (p: Point | null) => void;
  /** Couleurs du thème */
  couleurs?: CouleursPlan;
  /** Pas de la trame d'aimantation (m) */
  pasGrille?: number;
  /** Types choisis pour les outils Mur / Porte / Fenêtre */
  typeMurOutil?: string;
  typePorteOutil?: string;
  typeFenetreOutil?: string;
  /** Élément de la bibliothèque « en main » : un clic sur le plan le pose */
  aPoser?: string | null;
  onPose?: () => void;
  /** Petit message à afficher (réussite ou erreur) */
  onMessage?: (texte: string, erreur?: boolean) => void;
  /** Meuble posé par l'outil Mobilier */
  meubleOutil?: string;
  /** Problèmes à montrer sur le plan (vérification en direct) */
  marques?: MarquePlan[];
  /** Demande de zoom sur un point (clic dans le rapport de vérification) ; `n` change à chaque demande */
  focus?: { point: Point; n: number } | null;
  /** Menu « Affichage » : règles, repère, grille, cotes, guides */
  affichage?: Affichage;
  onAffichage?: (a: Partial<Affichage>) => void;
  /** V1.8 « Ma parcelle » : glisser la maison entière, les aménagements et les existants ; distances en direct */
  modeParcelle?: boolean;
  /** modifications du projet complet (tous niveaux) : maison entière, parcelle */
  onAppliquerComplet?: (p: Projet, historique?: boolean) => void;
};

/** Vue : centre (en mètres) et zoom (pixels par mètre) */
type Vue = { cx: number; cy: number; zoom: number };

/** Ce qui est en train d'être glissé à la souris */
type Glisser =
  | { type: "vue"; x: number; y: number; vue: Vue }
  | { type: "corps"; famille: Famille; id: string; depart: Point; original: Projet; bouge: boolean }
  | { type: "extremite"; murId: string; bout: "debut" | "fin"; original: Projet; bouge: boolean }
  | { type: "sommet"; famille: "pieces" | "dalles"; id: string; index: number; original: Projet; bouge: boolean }
  | { type: "ouverture"; famille: "portes" | "fenetres"; id: string; original: Projet; bouge: boolean }
  | { type: "rotation"; id: string; original: Projet; bouge: boolean }
  | { type: "gomme"; effaces: number }
  | { type: "guide"; id: string | null; axe: "x" | "y"; original: Projet }
  | { type: "maison"; depart: Point; original: Projet; bouge: boolean }
  | { type: "exterieur"; liste: "amenagements" | "existants"; id: string; depart: Point; original: Projet; bouge: boolean }
  | { type: "annexe"; id: string; depart: Point; original: Projet; bouge: boolean };

const memePoint = (a: Point, b: Point) => Math.abs(a.x - b.x) < 0.02 && Math.abs(a.y - b.y) < 0.02;

/**
 * Déplace un point « partagé » : toutes les extrémités de murs et tous les
 * sommets de pièces/dalles situés au même endroit suivent le mouvement.
 * C'est ce qui garde le bâtiment fermé quand on étire un mur.
 */
function deplacerPointsCommuns(projet: Projet, anciens: Point[], nouveaux: Point[]): Projet {
  const remplace = (p: Point) => {
    const i = anciens.findIndex((a) => memePoint(a, p));
    return i >= 0 ? nouveaux[i] : p;
  };
  return recadrerOuvertures({
    ...projet,
    murs: projet.murs.map((m) => ({ ...m, debut: remplace(m.debut), fin: remplace(m.fin) })),
    pieces: projet.pieces.map((p) => ({ ...p, contour: p.contour.map(remplace) })),
    dalles: projet.dalles.map((d) => ({ ...d, contour: d.contour.map(remplace) })),
  });
}

export default function Plan2D(props: Props) {
  const { projet, selection, outil, aimantation, lectureSeule, ligneCoupe } = props;
  const C = props.couleurs ?? COULEURS_PLAN_DEFAUT;
  const TRAME = props.pasGrille ?? 0.1; // pas de l'aimantation (mètres)
  const aPoser = lectureSeule ? null : props.aPoser ?? null;
  const [survolDepot, setSurvolDepot] = useState(false);
  const conteneur = useRef<HTMLDivElement>(null);
  const [taille, setTaille] = useState({ w: 800, h: 600 });
  const [vue, setVue] = useState<Vue>({ cx: 2.5, cy: 2, zoom: 60 });
  const [souris, setSouris] = useState<Point | null>(null); // position aimantée
  const [debutMur, setDebutMur] = useState<Point | null>(null);
  const [pointsPiece, setPointsPiece] = useState<Point[]>([]);
  const [debutCoupe, setDebutCoupe] = useState<Point | null>(null);
  // outil Cotation (Q) : mode et points déjà cliqués
  const [modeCote, setModeCote] = useState<ModeCote>("alignee");
  const [ptsCote, setPtsCote] = useState<Point[]>([]);
  const debutCote = ptsCote.at(-1) ?? null;
  const setDebutCote = (p: Point | null) => setPtsCote(p ? [p] : []);
  const [espace, setEspace] = useState(false); // barre d'espace maintenue : outil Main temporaire
  const glisser = useRef<Glisser | null>(null);
  const vueInitialisee = useRef(false);
  const A: Affichage = props.affichage ?? AFFICHAGE_DEFAUT;
  const repere = repereDe(projet);
  const [saisie, setSaisie] = useState(""); // longueur tapée au clavier pendant le dessin d'un mur
  const [placerOrigine, setPlacerOrigine] = useState(false);
  const [menuAffichage, setMenuAffichage] = useState(false);
  const [guideFantome, setGuideFantome] = useState<{ axe: "x" | "y"; valeur: number } | null>(null);
  /** Position de la souris (brute, en mètres) pour les repères des règles */
  const [sourisBrute, setSourisBrute] = useState<Point | null>(null);

  // --- Taille du conteneur (s'adapte à la fenêtre)
  useEffect(() => {
    const el = conteneur.current;
    if (!el) return;
    const obs = new ResizeObserver(([e]) => setTaille({ w: e.contentRect.width, h: e.contentRect.height }));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  /** Cadre la vue sur tout le projet */
  const cadrer = useCallback(() => {
    let b = boiteEnglobante(projet);
    // V1.8 : sur une parcelle, la vue englobe la parcelle et la voie
    const tout = props.complet ?? projet;
    if (surParcelle(tout)) {
      const pp = parcellePlan(tout);
      const marge = Math.max(0, ...pp.limites.filter((l) => l.type === "voie").map((l) => l.largeurVoie)) + 1;
      const bb = { min: { x: pp.boite.min.x - marge, y: pp.boite.min.y - marge }, max: { x: pp.boite.max.x + marge, y: pp.boite.max.y + marge } };
      b = b ? { min: { x: Math.min(b.min.x, bb.min.x), y: Math.min(b.min.y, bb.min.y) }, max: { x: Math.max(b.max.x, bb.max.x), y: Math.max(b.max.y, bb.max.y) } } : bb;
    }
    if (!b) return setVue({ cx: 5, cy: 4, zoom: 50 });
    const l = Math.max(b.max.x - b.min.x, 2) + 3;
    const h = Math.max(b.max.y - b.min.y, 2) + 3;
    const zoom = Math.max(10, Math.min(200, Math.min(taille.w / l, taille.h / h)));
    setVue({ cx: (b.min.x + b.max.x) / 2, cy: (b.min.y + b.max.y) / 2, zoom });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projet, taille, props.complet]);

  // Cadrage automatique au premier affichage
  useEffect(() => {
    if (!vueInitialisee.current && taille.w > 100) {
      vueInitialisee.current = true;
      cadrer();
    }
  }, [taille, cadrer]);

  // Un changement d'outil annule le dessin en cours
  useEffect(() => {
    setDebutMur(null);
    setPointsPiece([]);
    setDebutCoupe(null);
    setDebutCote(null);
    setSaisie("");
  }, [outil]);

  // Zoom demandé de l'extérieur (rapport de vérification)
  useEffect(() => {
    if (props.focus) setVue((v) => ({ cx: props.focus!.point.x, cy: props.focus!.point.y, zoom: Math.max(v.zoom, 90) }));
  }, [props.focus]);

  // Barre d'espace maintenue : on déplace la vue avec la souris (comme l'outil Main)
  useEffect(() => {
    const bas = (e: KeyboardEvent) => {
      if (e.code !== "Space" || (e.target as HTMLElement)?.closest?.("input, textarea, select, button")) return;
      e.preventDefault();
      setEspace(true);
    };
    const haut = (e: KeyboardEvent) => {
      if (e.code === "Space") setEspace(false);
    };
    window.addEventListener("keydown", bas);
    window.addEventListener("keyup", haut);
    return () => {
      window.removeEventListener("keydown", bas);
      window.removeEventListener("keyup", haut);
    };
  }, []);

  // --- Conversions écran ↔ plan
  const versPlan = useCallback(
    (clientX: number, clientY: number): Point => {
      const r = conteneur.current!.getBoundingClientRect();
      return {
        x: (clientX - r.left - taille.w / 2) / vue.zoom + vue.cx,
        y: -(clientY - r.top - taille.h / 2) / vue.zoom + vue.cy,
      };
    },
    [taille, vue],
  );

  /** Aimantation d'un point (avec un point de référence pour l'horizontale/verticale) */
  const aimanter = useCallback(
    (p: Point, ref?: Point | null): Point => {
      if (!aimantation) return { x: arrondi(p.x), y: arrondi(p.y) };
      const tolerance = 12 / vue.zoom;
      // 1. extrémités de murs et sommets de pièces proches
      let meilleur: Point | null = null;
      let dMin = tolerance;
      for (const m of projet.murs) {
        for (const q of [m.debut, m.fin]) {
          const d = distance(p, q);
          if (d < dMin) [meilleur, dMin] = [q, d];
        }
      }
      for (const pc of projet.pieces) {
        for (const q of pc.contour) {
          const d = distance(p, q);
          if (d < dMin) [meilleur, dMin] = [q, d];
        }
      }
      if (meilleur) return { ...meilleur };
      // 2. horizontale / verticale par rapport au point de départ
      let x = Math.round(p.x / TRAME) * TRAME;
      let y = Math.round(p.y / TRAME) * TRAME;
      if (ref) {
        if (Math.abs(p.y - ref.y) < tolerance * 1.5) y = ref.y;
        if (Math.abs(p.x - ref.x) < tolerance * 1.5) x = ref.x;
      }
      // 3. guides (lignes de repère) : priorité sur la trame
      if (A.guides) {
        let dx = tolerance, dy = tolerance;
        for (const g of repere.guides) {
          if (g.axe === "x" && Math.abs(p.x - g.valeur) < dx) [x, dx] = [g.valeur, Math.abs(p.x - g.valeur)];
          if (g.axe === "y" && Math.abs(p.y - g.valeur) < dy) [y, dy] = [g.valeur, Math.abs(p.y - g.valeur)];
        }
      }
      return { x: arrondi(x), y: arrondi(y) };
    },
    [aimantation, projet, vue.zoom, TRAME, A.guides, repere.guides], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Quel élément se trouve sous la souris ? (ouvertures > murs > pièces > dalles) */
  const toucher = useCallback(
    (q: Point): Selection => {
      const tol = 8 / vue.zoom;
      const murs = new Map(projet.murs.map((m) => [m.id, m]));
      for (const famille of ["portes", "fenetres"] as const) {
        for (const o of projet[famille]) {
          const mur = murs.get(o.murId);
          if (!mur) continue;
          const { t, ecart } = projeterSurMur(mur, q);
          if (ecart <= mur.epaisseur / 2 + tol && Math.abs(t - o.position) <= o.largeur / 2) {
            return { famille, id: o.id };
          }
        }
      }
      for (const t of projet.textes) {
        const l = t.texte.length * t.taille * 0.55;
        if (q.x >= t.position.x - tol && q.x <= t.position.x + l + tol && q.y >= t.position.y - tol && q.y <= t.position.y + t.taille + tol) return { famille: "textes", id: t.id };
      }
      for (const c of projet.cotes) {
        const pts = pointsCote(projet, c);
        if (pts.length === 1 ? distance(q, pts[0]) <= tol * 3 : c.mode && c.mode !== "alignee" ? pts.some((a, i) => i > 0 && distanceSegment(q, pts[i - 1], a) <= tol * 3) : distanceSegment(q, ...ligneCote({ ...c, debut: pts[0], fin: pts[1] })) <= tol * 1.2)
          return { famille: "cotes", id: c.id };
      }
      // V2 : luminaires, garde-corps, escaliers, rampes
      const v2 = toucherV2(projet, q, tol);
      if (v2) return v2;
      for (const m of projet.murs) {
        if (projeterSurMur(m, q).ecart <= m.epaisseur / 2 + tol) return { famille: "murs", id: m.id };
      }
      // le meuble le plus récent (dessiné au-dessus) d'abord
      for (let i = projet.mobilier.length - 1; i >= 0; i--) {
        const m = projet.mobilier[i];
        if (pointDansPolygone(q, empreinteMobilier(m))) return { famille: "mobilier", id: m.id };
      }
      const pieces = projet.pieces
        .filter((p) => pointDansPolygone(q, p.contour))
        .sort((a, b) => surfacePolygone(a.contour) - surfacePolygone(b.contour));
      if (pieces[0]) return { famille: "pieces", id: pieces[0].id };
      const dalle = projet.dalles.find((d) => pointDansPolygone(q, d.contour));
      if (dalle) return { famille: "dalles", id: dalle.id };
      return null;
    },
    [projet, vue.zoom],
  );

  /** Le mur le plus proche (pour poser une porte / fenêtre) */
  const murProche = useCallback(
    (q: Point) => {
      let res: { murId: string; t: number } | null = null;
      let dMin = 0.4 + 10 / vue.zoom;
      for (const m of projet.murs) {
        const { t, ecart } = projeterSurMur(m, q);
        if (ecart < dMin) [res, dMin] = [{ murId: m.id, t }, ecart];
      }
      return res;
    },
    [projet, vue.zoom],
  );

  /** Poignée (extrémité de mur / sommet de pièce) sous la souris, pour l'élément sélectionné */
  const poignee = useCallback(
    (q: Point): Glisser | null => {
      if (!selection || outil !== "selection") return null;
      const tol = 9 / vue.zoom;
      if (selection.famille === "murs") {
        const m = projet.murs.find((x) => x.id === selection.id);
        if (!m) return null;
        if (distance(q, m.debut) < tol) return { type: "extremite", murId: m.id, bout: "debut", original: projet, bouge: false };
        if (distance(q, m.fin) < tol) return { type: "extremite", murId: m.id, bout: "fin", original: projet, bouge: false };
      }
      if (selection.famille === "mobilier") {
        const m = projet.mobilier.find((x) => x.id === selection.id);
        if (m && distance(q, poigneeRotation(m)) < tol * 1.3) return { type: "rotation", id: m.id, original: projet, bouge: false };
      }
      if (selection.famille === "pieces" || selection.famille === "dalles") {
        const el = projet[selection.famille].find((x) => x.id === selection.id);
        const i = el?.contour.findIndex((p) => distance(q, p) < tol) ?? -1;
        if (el && i >= 0) return { type: "sommet", famille: selection.famille, id: el.id, index: i, original: projet, bouge: false };
      }
      return null;
    },
    [selection, outil, projet, vue.zoom], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Position de la poignée de rotation d'un meuble (derrière son dos) */
  function poigneeRotation(m: Projet["mobilier"][number]): Point {
    return localVersPlan(m, 0, dimensionsMobilier(m).profondeur / 2 + 18 / vue.zoom);
  }

  /** Change le repère du projet (origine, nord, guides) */
  const changerRepere = (modif: Partial<typeof repere>, base: Projet = projet, historique = true) => props.onAppliquer({ ...base, repere: { ...repereDe(base), ...modif } }, historique);

  /** Guide sous la souris (à 5 px près) */
  const guideSous = (q: Point): Guide | null => {
    if (!A.guides) return null;
    const tol = 5 / vue.zoom;
    return repere.guides.find((g) => Math.abs((g.axe === "x" ? q.x : q.y) - g.valeur) < tol) ?? null;
  };

  /** Tire un guide depuis une règle (ou déplace un guide existant) : suivi de la souris sur toute la page */
  const tirerGuide = (axe: "x" | "y", id: string | null, e: React.PointerEvent | PointerEvent) => {
    const original = projet;
    glisser.current = { type: "guide", id, axe, original };
    const valeurDe = (ev: PointerEvent | React.PointerEvent) => {
      const q = versPlan(ev.clientX, ev.clientY);
      const v = axe === "x" ? q.x : q.y;
      return aimantation ? arrondi(Math.round(v / TRAME) * TRAME) : arrondi(v, 0.001);
    };
    setGuideFantome({ axe, valeur: valeurDe(e) });
    const bouge = (ev: PointerEvent) => setGuideFantome({ axe, valeur: valeurDe(ev) });
    const fin = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", bouge);
      window.removeEventListener("pointerup", fin);
      glisser.current = null;
      setGuideFantome(null);
      const r = conteneur.current!.getBoundingClientRect();
      const x = ev.clientX - r.left, y = ev.clientY - r.top;
      // relâché sur une règle ou hors du plan : le guide est supprimé (ou pas créé)
      const dehors = x < 0 || y < 0 || x > r.width || y > r.height || (A.regles && (x < REGLE || y < REGLE));
      const autres = repereDe(original).guides.filter((g) => g.id !== id);
      if (dehors) {
        if (id) changerRepere({ guides: autres }, original);
        return;
      }
      const valeur = valeurDe(ev);
      const nouvelId = id ?? `guide-${Date.now().toString(36)}`;
      changerRepere({ guides: [...autres, { id: nouvelId, axe, valeur }] }, original);
      if (!A.guides) props.onAffichage?.({ guides: true });
      props.onMessage?.(`Guide ${axe === "x" ? "vertical" : "horizontal"} à ${formatM(valeur - (axe === "x" ? repere.origine.x : repere.origine.y))} m. Glissez-le sur une règle pour le supprimer.`);
    };
    window.addEventListener("pointermove", bouge);
    window.addEventListener("pointerup", fin);
  };

  /** Pose un mur d'une longueur exacte (saisie au clavier), dans la direction de la souris */
  const murSaisi = (texte: string) => {
    const L = Number(texte.replace(",", "."));
    if (!debutMur || !Number.isFinite(L) || L < 0.05 || L > 200) {
      props.onMessage?.("Longueur invalide : tapez par exemple 4.50 puis Entrée.", true);
      return;
    }
    const vers = souris && distance(souris, debutMur) > 1e-3 ? souris : { x: debutMur.x + 1, y: debutMur.y };
    const d = distance(debutMur, vers);
    const fin = { x: arrondi(debutMur.x + ((vers.x - debutMur.x) / d) * L, 0.001), y: arrondi(debutMur.y + ((vers.y - debutMur.y) / d) * L, 0.001) };
    const nouveau = ajouterMur(projet, debutMur, fin, props.typeMurOutil);
    props.onAppliquer(nouveau);
    props.onSelection({ famille: "murs", id: nouveau.murs.at(-1)!.id });
    props.onMessage?.(`Mur de ${formatM(L)} m posé.`);
    setDebutMur(fin);
  };

  /** Pose un élément du catalogue à un endroit du plan (glisser-déposer ou clic) */
  const poserCatalogue = (catalogueId: string, p: Point) => {
    const r = deposer(projet, catalogueId, p, 0.15 + 10 / vue.zoom);
    if ("erreur" in r) {
      props.onMessage?.(r.erreur, true);
      return false;
    }
    props.onAppliquer(r.projet);
    props.onSelection(r.selection);
    props.onMessage?.(r.message);
    return true;
  };

  // ---------------------------------------------------------------------------
  // Souris
  // ---------------------------------------------------------------------------

  const auClic = (e: React.PointerEvent) => {
    const brut = versPlan(e.clientX, e.clientY);
    // Bouton du milieu ou droit : déplacer la vue
    if (e.button === 1 || e.button === 2) {
      if (e.button === 2 && (debutMur || pointsPiece.length)) return; // le clic droit termine le dessin (voir onContextMenu)
      glisser.current = { type: "vue", x: e.clientX, y: e.clientY, vue };
      (e.target as Element).setPointerCapture?.(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);

    // Outil Main (ou Espace maintenu) : déplacer la vue
    if (espace || outil === "main") {
      glisser.current = { type: "vue", x: e.clientX, y: e.clientY, vue };
      return;
    }
    // Outil Zoom : clic = zoom avant centré, Alt+clic = zoom arrière
    if (outil === "zoom") {
      const f = e.altKey ? 1 / 1.6 : 1.6;
      setVue((v) => ({ cx: brut.x, cy: brut.y, zoom: Math.max(8, Math.min(400, v.zoom * f)) }));
      return;
    }

    if (placerOrigine) {
      const o = aimanter(brut);
      changerRepere({ origine: o });
      setPlacerOrigine(false);
      props.onMessage?.(`Origine placée en (${formatM(o.x)} ; ${formatM(o.y)}) m du centre de l'espace de travail.`);
      return;
    }

    if (aPoser) {
      const pt = aimantation ? { x: Math.round(brut.x / TRAME) * TRAME, y: Math.round(brut.y / TRAME) * TRAME } : brut;
      if (poserCatalogue(aPoser, pt) && !e.shiftKey) props.onPose?.();
      return;
    }

    const outilActif: Outil = lectureSeule ? "selection" : outil;

    // V1.8 « Ma parcelle » : on glisse un aménagement, un existant ou la maison entière
    if (props.modeParcelle && !lectureSeule && (outilActif === "selection" || outilActif === "deplacer")) {
      const tout = props.complet ?? projet;
      if (surParcelle(tout)) {
        const am = amenagementsPlan(tout).reverse().find((a) => pointDansPolygone(brut, a.poly) || Math.hypot(a.p.x - brut.x, a.p.y - brut.y) < px(8));
        const ex = am ? null : existantsPlan(tout).find((x) => pointDansPolygone(brut, x.poly) || Math.hypot(x.p.x - brut.x, x.p.y - brut.y) < Math.max(0.5, px(8)));
        if (am || ex) {
          glisser.current = { type: "exterieur", liste: am ? "amenagements" : "existants", id: (am ?? ex)!.id, depart: brut, original: tout, bouge: false };
          props.onMessage?.(`${am ? am.nom : ex!.nom || "Élément existant"} : glissez pour le déplacer.`);
          return;
        }
        if (empriseBatiment(tout).some((q) => pointDansPolygone(brut, q))) {
          glisser.current = { type: "maison", depart: brut, original: tout, bouge: false };
          return;
        }
      }
    }

    if (outilActif === "selection" || outilActif === "deplacer") {
      const p = lectureSeule ? null : poignee(brut);
      if (p) {
        glisser.current = p;
        return;
      }
      const touche = toucher(brut);
      // V1.9 : une annexe (varangue, citerne…) se glisse avec la souris, au rez-de-chaussée
      const tout = props.complet ?? projet;
      if (!lectureSeule && (!touche || touche.famille === "pieces" || touche.famille === "dalles") && tout.annexes?.length && niveauActif(projet).id === niveauRDC(tout).id) {
        const an = [...tout.annexes].reverse().find((a) => pointDansPolygone(brut, contourAnnexe(a)));
        if (an && !(touche?.famille === "pieces")) {
          props.onSelection(null);
          glisser.current = { type: "annexe", id: an.id, depart: brut, original: tout, bouge: false };
          props.onMessage?.(`${nomAnnexe(an)} : glissez pour la déplacer (supprimer : panneau Niveaux › Climat).`);
          return;
        }
      }
      const guide = lectureSeule ? null : guideSous(brut);
      if (guide && (!touche || touche.famille === "pieces" || touche.famille === "dalles")) {
        tirerGuide(guide.axe, guide.id, e);
        return;
      }
      if (touche) {
        props.onSelection(touche);
        if (!lectureSeule) {
          glisser.current =
            touche.famille === "portes" || touche.famille === "fenetres"
              ? { type: "ouverture", famille: touche.famille, id: touche.id, original: projet, bouge: false }
              : { type: "corps", famille: touche.famille, id: touche.id, depart: brut, original: projet, bouge: false };
        }
      } else {
        if (outilActif === "selection") props.onSelection(null);
        glisser.current = { type: "vue", x: e.clientX, y: e.clientY, vue };
      }
      return;
    }

    const p = aimanter(brut, outil === "mur" ? debutMur : outil === "piece" ? pointsPiece.at(-1) : outil === "cotation" ? debutCote : debutCoupe);

    if (outil === "mur") {
      if (!debutMur) return setDebutMur(p);
      if (distance(debutMur, p) < 0.05) return;
      const nouveau = ajouterMur(projet, debutMur, p, props.typeMurOutil);
      props.onAppliquer(nouveau);
      props.onSelection({ famille: "murs", id: nouveau.murs.at(-1)!.id });
      setDebutMur(p); // on enchaîne le mur suivant
      return;
    }

    if (outil === "porte" || outil === "fenetre") {
      const proche = murProche(brut);
      if (!proche) return;
      const mur = projet.murs.find((m) => m.id === proche.murId)!;
      const famille = outil === "porte" ? "portes" : "fenetres";
      const t = aimantation ? Math.round(proche.t / TRAME) * TRAME : proche.t;
      const nouveau = ajouterOuverture(projet, famille, mur, t, famille === "portes" ? props.typePorteOutil : props.typeFenetreOutil);
      if (nouveau !== projet) {
        props.onAppliquer(nouveau);
        props.onSelection({ famille, id: nouveau[famille].at(-1)!.id });
      }
      return;
    }

    if (outil === "piece") {
      if (pointsPiece.length >= 3 && distance(p, pointsPiece[0]) < 12 / vue.zoom + 0.01) return fermerPiece();
      if (pointsPiece.length && distance(p, pointsPiece.at(-1)!) < 0.05) return;
      setPointsPiece([...pointsPiece, p]);
      return;
    }

    if (outil === "mobilier") {
      if (props.meubleOutil) poserCatalogue(props.meubleOutil, aimantation ? { x: Math.round(brut.x / TRAME) * TRAME, y: Math.round(brut.y / TRAME) * TRAME } : brut);
      return;
    }

    if (outil === "cotation") {
      const besoin = POINTS_MODE[modeCote];
      // chaîne et cumulée : un clic sur le dernier point (ou Entrée) termine la cote
      if (debutCote && distance(debutCote, p) < 0.05) {
        if (besoin === Infinity && ptsCote.length >= 2) poserCote(ptsCote);
        return;
      }
      const pts = [...ptsCote, p];
      if (pts.length >= besoin) return poserCote(pts);
      setPtsCote(pts);
      return;
    }

    if (outil === "texte") {
      const texte = window.prompt("Texte à poser sur le plan :", "");
      if (texte && texte.trim()) {
        const nouveau = ajouterTexte(projet, p, texte.trim(), Math.round(Math.max(0.15, Math.min(0.6, 16 / vue.zoom)) * 100) / 100);
        props.onAppliquer(nouveau);
        props.onSelection({ famille: "textes", id: nouveau.textes.at(-1)!.id });
      }
      return;
    }

    if (outil === "couper") {
      const touche = toucher(brut);
      if (touche?.famille === "cotes") {
        props.onAppliquer(couperCote(projet, touche.id, brut));
        return;
      }
      const proche = murProche(brut);
      if (!proche) return props.onMessage?.("Cliquez sur un mur (ou une cote) pour le couper en deux.", true);
      const mur = projet.murs.find((m) => m.id === proche.murId)!;
      const t = aimantation ? Math.round(proche.t / TRAME) * TRAME : proche.t;
      const r = couperMur(projet, mur.id, t);
      if (!r) return props.onMessage?.("Trop près de l'extrémité du mur pour le couper ici.", true);
      props.onAppliquer(r.projet);
      props.onSelection({ famille: "murs", id: r.ids[1] });
      props.onMessage?.(`Mur coupé en deux (${formatM(t)} m + ${formatM(longueurMur(mur) - t)} m).`);
      return;
    }

    if (outil === "ligne-coupe") {
      if (!debutCoupe) return setDebutCoupe(p);
      if (distance(debutCoupe, p) > 0.3) props.onLigneCoupe([debutCoupe, p]);
      setDebutCoupe(null);
      return;
    }

    if (outil === "gomme") {
      // clic : efface l'élément touché ; glisser : efface tout ce qu'on touche (une seule étape d'historique)
      glisser.current = { type: "gomme", effaces: 0 };
      effacerSous(brut);
    }
  };

  /** Gomme : supprime l'élément sous la souris (le premier en créant une étape d'historique) */
  const effacerSous = (q: Point) => {
    const g = glisser.current;
    if (!g || g.type !== "gomme") return;
    const touche = toucher(q);
    if (!touche) return;
    props.onAppliquer(supprimer(projet, touche.famille, touche.id), g.effaces === 0);
    g.effaces++;
    props.onSelection(null);
  };

  const fermerPiece = () => {
    if (pointsPiece.length >= 3) {
      const nouveau = ajouterPiece(projet, pointsPiece);
      props.onAppliquer(nouveau);
      props.onSelection({ famille: "pieces", id: nouveau.pieces.at(-1)!.id });
    }
    setPointsPiece([]);
  };

  const auMouvement = (e: React.PointerEvent) => {
    const brut = versPlan(e.clientX, e.clientY);
    const g = glisser.current;
    const ref = outil === "mur" ? debutMur : outil === "piece" ? pointsPiece.at(-1) : outil === "cotation" ? debutCote : debutCoupe;
    const p = aimanter(brut, ref);
    setSourisBrute(brut);
    // outils de dessin : position aimantée ; sinon : position exacte de la souris
    const affiche = ["selection", "deplacer", "gomme", "main", "zoom", "couper", "mobilier"].includes(outil) || aPoser ? brut : p;
    setSouris(affiche);
    props.onCurseur(affiche);
    if (!g) return;

    if (g.type === "gomme") {
      effacerSous(brut);
      return;
    }
    if (g.type === "guide") return; // suivi par tirerGuide

    if (g.type === "vue") {
      setVue({
        ...g.vue,
        cx: g.vue.cx - (e.clientX - g.x) / g.vue.zoom,
        cy: g.vue.cy + (e.clientY - g.y) / g.vue.zoom,
      });
      return;
    }

    // Premier mouvement d'un glisser : on mémorise l'état pour « Annuler »
    if (!g.bouge) {
      g.bouge = true;
      props.onDebutGeste();
    }

    if (g.type === "annexe") {
      let dx = brut.x - g.depart.x;
      let dy = brut.y - g.depart.y;
      if (aimantation) {
        dx = Math.round(dx / 0.05) * 0.05;
        dy = Math.round(dy / 0.05) * 0.05;
      }
      const appliquerTout = props.onAppliquerComplet ?? props.onAppliquer;
      appliquerTout({ ...g.original, annexes: (g.original.annexes ?? []).map((a) => (a.id === g.id ? { ...a, id: a.id.replace(/^auto-/, "annexe-"), x: arrondi(a.x + dx), y: arrondi(a.y + dy) } : a)) }, false);
      return;
    }
    if (g.type === "maison" || g.type === "exterieur") {
      let dx = brut.x - g.depart.x;
      let dy = brut.y - g.depart.y;
      if (aimantation) {
        dx = Math.round(dx / 0.05) * 0.05;
        dy = Math.round(dy / 0.05) * 0.05;
      }
      const appliquerTout = props.onAppliquerComplet ?? props.onAppliquer;
      if (g.type === "maison") appliquerTout(translaterProjet(g.original, arrondi(dx), arrondi(dy)), false);
      else {
        const t = g.original.terrain!;
        const pp = parcellePlan(g.original);
        const liste = (t[g.liste] as { id: string; x: number; y: number; x2?: number; y2?: number; points?: Point[] }[]).map((el) => {
          if (el.id !== g.id) return el;
          const bouge = (q: Point) => {
            const pl = pp.versPlan(q);
            return pp.versGeo({ x: pl.x + dx, y: pl.y + dy });
          };
          const c = bouge(el);
          const res: typeof el & { auto?: boolean } = { ...el, x: c.x, y: c.y, ...(g.liste === "amenagements" ? { auto: false } : {}) };
          if (el.points) res.points = el.points.map(bouge);
          if (el.x2 !== undefined && el.y2 !== undefined) {
            const c2 = bouge({ x: el.x2, y: el.y2 });
            res.x2 = c2.x;
            res.y2 = c2.y;
          }
          return res;
        });
        appliquerTout({ ...g.original, terrain: { ...t, [g.liste]: liste } }, false);
      }
      return;
    }

    if (g.type === "corps") {
      let dx = brut.x - g.depart.x;
      let dy = brut.y - g.depart.y;
      if (aimantation) {
        dx = Math.round(dx / TRAME) * TRAME;
        dy = Math.round(dy / TRAME) * TRAME;
      }
      const o = g.original;
      if (g.famille === "murs") {
        const m = o.murs.find((x) => x.id === g.id);
        if (!m) return;
        const bouge = (q: Point) => ({ x: arrondi(q.x + dx), y: arrondi(q.y + dy) });
        props.onAppliquer(deplacerPointsCommuns(o, [m.debut, m.fin], [bouge(m.debut), bouge(m.fin)]), false);
      } else if (g.famille === "mobilier") {
        const m = o.mobilier.find((x) => x.id === g.id);
        if (!m) return;
        props.onAppliquer(modifier(o, "mobilier", g.id, { x: arrondi(m.x + dx), y: arrondi(m.y + dy) }), false);
      } else if (g.famille === "cotes" || g.famille === "textes" || estFamilleV2(g.famille)) {
        props.onAppliquer(deplacer(o, g.famille, g.id, dx, dy), false);
      } else if (g.famille === "pieces" || g.famille === "dalles") {
        const el = o[g.famille].find((x) => x.id === g.id);
        if (!el) return;
        props.onAppliquer(
          modifier(o, g.famille, g.id, { contour: el.contour.map((q) => ({ x: arrondi(q.x + dx), y: arrondi(q.y + dy) })) }),
          false,
        );
      }
    } else if (g.type === "extremite") {
      const m = g.original.murs.find((x) => x.id === g.murId);
      if (!m) return;
      const autre = g.bout === "debut" ? m.fin : m.debut;
      const cible = aimanter(brut, autre);
      if (distance(cible, autre) < 0.1) return;
      props.onAppliquer(deplacerPointsCommuns(g.original, [m[g.bout]], [cible]), false);
    } else if (g.type === "rotation") {
      const m = g.original.mobilier.find((x) => x.id === g.id);
      if (!m) return;
      // à 0°, le dos du meuble est au nord (+Y) : l'angle se mesure depuis le nord
      let a = (Math.atan2(brut.y - m.y, brut.x - m.x) * 180) / Math.PI - 90;
      if (aimantation && !e.shiftKey) a = Math.round(a / 15) * 15;
      a = Math.round((((a % 360) + 360) % 360) * 10) / 10;
      props.onAppliquer(modifier(g.original, "mobilier", g.id, { rotation: a }), false);
    } else if (g.type === "sommet") {
      const el = g.original[g.famille].find((x) => x.id === g.id);
      if (!el) return;
      const contour = el.contour.map((q, i) => (i === g.index ? p : q));
      props.onAppliquer(modifier(g.original, g.famille, g.id, { contour }), false);
    } else if (g.type === "ouverture") {
      const o = g.original[g.famille].find((x) => x.id === g.id);
      const mur = o && g.original.murs.find((m) => m.id === o.murId);
      if (!o || !mur) return;
      let t = projeterSurMur(mur, brut).t;
      if (aimantation) t = Math.round(t / TRAME) * TRAME;
      const L = longueurMur(mur);
      t = Math.max(o.largeur / 2, Math.min(L - o.largeur / 2, t));
      props.onAppliquer(modifier(g.original, g.famille, g.id, { position: arrondi(t) }), false);
    }
  };

  const auRelachement = () => {
    if (glisser.current?.type === "guide") return; // terminé par tirerGuide
    glisser.current = null;
  };

  // Zoom à la molette, centré sur la souris
  const auZoom = (e: React.WheelEvent) => {
    const avant = versPlan(e.clientX, e.clientY);
    const zoom = Math.max(8, Math.min(400, vue.zoom * Math.exp(-e.deltaY * 0.0015)));
    const r = conteneur.current!.getBoundingClientRect();
    setVue({
      zoom,
      cx: avant.x - (e.clientX - r.left - taille.w / 2) / zoom,
      cy: avant.y + (e.clientY - r.top - taille.h / 2) / zoom,
    });
  };

  // Le navigateur ne doit pas faire défiler la page quand on zoome
  useEffect(() => {
    const el = conteneur.current;
    if (!el) return;
    const bloque = (e: WheelEvent) => e.preventDefault();
    el.addEventListener("wheel", bloque, { passive: false });
    return () => el.removeEventListener("wheel", bloque);
  }, []);

  // Clavier pendant le dessin d'un mur : on tape une longueur (« 4.50 ») puis Entrée.
  // Écouté en phase de capture pour passer avant les raccourcis de l'éditeur (Retour arrière, lettres).
  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, textarea, select")) return;
      if (outil !== "mur" || !debutMur || lectureSeule || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key) || ((e.key === "." || e.key === ",") && !/[.,]/.test(saisie))) {
        setSaisie((t) => (t + e.key).slice(0, 8));
      } else if (e.key === "Backspace" && saisie) {
        setSaisie((t) => t.slice(0, -1));
      } else if (e.key === "Enter" && saisie) {
        murSaisi(saisie);
        setSaisie("");
      } else if (e.key === "Escape" && saisie) {
        setSaisie("");
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", touche, { capture: true });
    return () => window.removeEventListener("keydown", touche, { capture: true });
  });

  /** Pose la cote du mode choisi avec les points cliqués */
  function poserCote(pts: Point[]) {
    const nouveau = modeCote === "alignee" && pts.length === 2 ? ajouterCote(projet, pts[0], pts[1]) : ajouterCoteMode(projet, modeCote, pts);
    props.onAppliquer(nouveau);
    props.onSelection({ famille: "cotes", id: nouveau.cotes.at(-1)!.id });
    setPtsCote([]);
  }

  // Clavier : Échap annule, Entrée ferme une pièce (ou termine une cote en chaîne)
  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, textarea, select")) return;
      if (e.key === "Escape") {
        if (aPoser) props.onPose?.();
        setPlacerOrigine(false);
        setMenuAffichage(false);
        setDebutMur(null);
        setPointsPiece([]);
        setDebutCoupe(null);
        setDebutCote(null);
      }
      if (e.key === "Enter" && outil === "piece") fermerPiece();
      if (e.key === "Enter" && outil === "cotation" && POINTS_MODE[modeCote] === Infinity && ptsCote.length >= 2) poserCote(ptsCote);
    };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  });

  // ---------------------------------------------------------------------------
  // Dessin
  // ---------------------------------------------------------------------------

  const echelleTexte = Math.min(0.6, Math.max(0.18, 13 / vue.zoom));
  const tailleTexteArrondie = Math.round(echelleTexte * 50) / 50;
  // familles de cotes affichées (menu Affichage) ; le plan ne redessine pas ce que le moteur de cotation écrit
  const AC = { ...COTES_ECRAN_DEFAUT, ...(A.cotes ?? {}) };
  const cleCotes = FAMILLES_COTES.map((f) => (AC[f.id] ? "1" : "0")).join("");
  const dessin = useMemo(
    () =>
      dessinerPlan(projet, tailleTexteArrondie, C, {
        complet: props.complet,
        fantome: props.fantome,
        cotation: { surfaces: AC.surfaces, escaliers: AC.escaliers, pentes: AC.pentes, manuelles: AC.manuelles },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projet, tailleTexteArrondie, C, props.complet, props.fantome, cleCotes],
  );
  // V1.8 : calques de la parcelle (sous le bâtiment) et des distances aux limites (au-dessus)
  const toutProjet = props.complet ?? projet;
  const calqueParcelle = useMemo(
    () => (surParcelle(toutProjet) ? dessinerParcelle2D(toutProjet, tailleTexteArrondie, { texte: C.texte, fond: C.fond, traits: C.traits, accent: C.accent }) : ""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [toutProjet.terrain, toutProjet.regles, tailleTexteArrondie, C],
  );
  const calqueDistances = useMemo(
    () => (props.modeParcelle && surParcelle(toutProjet) ? dessinerDistances2D(toutProjet, tailleTexteArrondie, { texte: C.texte, fond: C.fond, traits: C.traits, accent: C.accent }) : ""),
    [toutProjet, props.modeParcelle, tailleTexteArrondie, C],
  );
  const cotation = useMemo(() => {
    if (!cleCotes.includes("1")) return null;
    const mm = tailleTexteArrondie / 2.2; // 1 mm « papier » à l'écran : le texte des cotes fait 2 mm
    return coterPlan(projet, {
      mmEnM: mm,
      reglages: reglagesCotes(props.complet ?? projet),
      familles: AC,
      complet: props.complet ?? projet,
      nomsPieces: { h: 2.2 },
      symbolesEscaliers: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projet, tailleTexteArrondie, props.complet, cleCotes]);
  const mesures = useMemo(
    () => (cotation ? cotesEnSvg(cotation, { trait: C.texteDoux, texte: C.texte, fond: C.fond, axes: "#b0413e", police: C.policeCotes }, (tailleTexteArrondie / 2.2) * 0.13) : ""),
    [cotation, C, tailleTexteArrondie],
  );

  const px = (v: number) => v / vue.zoom; // convertit des pixels écran en mètres
  const viewBox = `${vue.cx - taille.w / 2 / vue.zoom} ${-vue.cy - taille.h / 2 / vue.zoom} ${taille.w / vue.zoom} ${taille.h / vue.zoom}`;
  const accent = C.accent;

  // Contour de l'élément sélectionné (ou survolé)
  const contourElement = (s: Selection, couleur: string) => {
    if (!s) return null;
    if (s.famille === "murs") {
      const m = projet.murs.find((x) => x.id === s.id);
      if (!m) return null;
      const u = directionMur(m);
      const e = m.epaisseur / 2;
      const nx = -u.y * e;
      const ny = u.x * e;
      const a = { x: m.debut.x - u.x * e, y: m.debut.y - u.y * e };
      const b = { x: m.fin.x + u.x * e, y: m.fin.y + u.y * e };
      const pts = [
        [a.x + nx, a.y + ny],
        [b.x + nx, b.y + ny],
        [b.x - nx, b.y - ny],
        [a.x - nx, a.y - ny],
      ];
      return <polygon points={pts.map(([x, y]) => `${x},${-y}`).join(" ")} fill={couleur} fillOpacity={0.18} stroke={couleur} strokeWidth={px(2)} />;
    }
    if (s.famille === "portes" || s.famille === "fenetres") {
      const o = projet[s.famille].find((x) => x.id === s.id);
      const m = o && projet.murs.find((x) => x.id === o.murId);
      if (!o || !m) return null;
      const u = directionMur(m);
      const e = m.epaisseur / 2 + px(4);
      const a = pointSurMur(m, o.position - o.largeur / 2);
      const b = pointSurMur(m, o.position + o.largeur / 2);
      const pts = [
        [a.x - u.y * e, a.y + u.x * e],
        [b.x - u.y * e, b.y + u.x * e],
        [b.x + u.y * e, b.y - u.x * e],
        [a.x + u.y * e, a.y - u.x * e],
      ];
      return <polygon points={pts.map(([x, y]) => `${x},${-y}`).join(" ")} fill={couleur} fillOpacity={0.25} stroke={couleur} strokeWidth={px(2)} />;
    }
    if (s.famille === "mobilier") {
      const m = projet.mobilier.find((x) => x.id === s.id);
      if (!m) return null;
      return <polygon points={empreinteMobilier(m).map((p) => `${p.x},${-p.y}`).join(" ")} fill={couleur} fillOpacity={0.12} stroke={couleur} strokeWidth={px(2)} />;
    }
    if (s.famille === "cotes") {
      const c = projet.cotes.find((x) => x.id === s.id);
      if (!c) return null;
      const pts = pointsCote(projet, c);
      if (pts.length === 1) return <circle cx={pts[0].x} cy={-pts[0].y} r={px(10)} fill={couleur} fillOpacity={0.2} stroke={couleur} strokeWidth={px(2)} />;
      if (c.mode && c.mode !== "alignee") return <polyline points={pts.map((p) => `${p.x},${-p.y}`).join(" ")} fill="none" stroke={couleur} strokeOpacity={0.6} strokeWidth={px(7)} strokeLinecap="round" />;
      const [a, b] = ligneCote({ ...c, debut: pts[0], fin: pts[1] });
      return <line x1={a.x} y1={-a.y} x2={b.x} y2={-b.y} stroke={couleur} strokeOpacity={0.6} strokeWidth={px(7)} strokeLinecap="round" />;
    }
    if (s.famille === "textes") {
      const t = projet.textes.find((x) => x.id === s.id);
      if (!t) return null;
      const l = t.texte.length * t.taille * 0.55;
      return <rect x={t.position.x - px(3)} y={-t.position.y - t.taille - px(3)} width={l + px(6)} height={t.taille + px(8)} fill={couleur} fillOpacity={0.12} stroke={couleur} strokeWidth={px(1.5)} />;
    }
    if (s.famille !== "dalles" && s.famille !== "pieces") {
      if (!estFamilleV2(s.famille)) return null;
      return (
        <g>
          {empreintesV2(projet, s.famille, s.id).map((pts, i) => (
            <polygon key={i} points={pts.map((p) => `${p.x},${-p.y}`).join(" ")} fill={couleur} fillOpacity={0.15} stroke={couleur} strokeWidth={px(2)} />
          ))}
        </g>
      );
    }
    const el = (projet[s.famille] as { id: string; contour: Point[] }[]).find((x) => x.id === s.id);
    if (!el) return null;
    return (
      <polygon
        points={el.contour.map((p) => `${p.x},${-p.y}`).join(" ")}
        fill={couleur}
        fillOpacity={0.08}
        stroke={couleur}
        strokeWidth={px(2)}
        strokeDasharray={`${px(6)} ${px(4)}`}
      />
    );
  };

  // Cote (longueur) affichée le long d'un segment
  const cote = (a: Point, b: Point, couleur = accent) => {
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return (
      <g>
        <rect x={m.x - px(30)} y={-m.y - px(20)} width={px(60)} height={px(18)} rx={px(4)} fill={C.fond} stroke={couleur} strokeWidth={px(1)} />
        <text x={m.x} y={-m.y - px(7)} fontSize={px(12)} textAnchor="middle" fill={couleur} fontWeight={600} fontFamily={C.policeCotes}>
          {formatM(distance(a, b))} m
        </text>
      </g>
    );
  };

  const survol = souris && !aPoser && (outil === "selection" || outil === "gomme" || outil === "deplacer") && !glisser.current ? toucher(souris) : null;
  const apercuCouper = outil === "couper" && souris ? murProche(souris) : null;
  const meubleSel = selection?.famille === "mobilier" ? projet.mobilier.find((m) => m.id === selection.id) : undefined;
  const apercuOuverture = (outil === "porte" || outil === "fenetre") && souris ? murProche(souris) : null;
  const murSel = selection?.famille === "murs" ? projet.murs.find((m) => m.id === selection.id) : undefined;
  const elementSommets =
    selection && (selection.famille === "pieces" || selection.famille === "dalles")
      ? projet[selection.famille].find((x) => x.id === selection.id)
      : undefined;

  const curseur = placerOrigine ? "crosshair" : aPoser || outil === "mobilier"
    ? "copy"
    : espace || outil === "main"
      ? glisser.current?.type === "vue" ? "grabbing" : "grab"
      : outil === "deplacer"
        ? "move"
        : outil === "selection"
          ? "default"
          : outil === "zoom"
            ? "zoom-in"
            : outil === "gomme"
              ? "cell"
              : outil === "texte"
                ? "text"
                : "crosshair";

  // Grille à deux niveaux : traits fins tous les 10 cm, traits marqués tous les mètres (5 m de loin) ;
  // les traits fins s'estompent quand on dézoome
  const pasFin = 0.1;
  const opaciteFine = Math.max(0, Math.min(1, (pasFin * vue.zoom - 5) / 9));
  const pasFort = vue.zoom < 14 ? 5 : 1;
  const opaciteForte = Math.max(0.35, Math.min(1, (pasFort * vue.zoom - 6) / 20));
  // étendue visible (mètres) : pour les axes, guides et règles
  const vueX0 = vue.cx - taille.w / 2 / vue.zoom, vueX1 = vue.cx + taille.w / 2 / vue.zoom;
  const vueY0 = vue.cy - taille.h / 2 / vue.zoom, vueY1 = vue.cy + taille.h / 2 / vue.zoom;

  return (
    <div
      ref={conteneur}
      className={`plan2d${survolDepot ? " depot" : ""}`}
      style={{ cursor: lectureSeule ? "default" : curseur }}
      onDragOver={(e) => {
        if (lectureSeule || !e.dataTransfer.types.includes(MIME_CATALOGUE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        if (!survolDepot) setSurvolDepot(true);
        setSouris(versPlan(e.clientX, e.clientY));
      }}
      onDragLeave={() => setSurvolDepot(false)}
      onDrop={(e) => {
        setSurvolDepot(false);
        const id = e.dataTransfer.getData(MIME_CATALOGUE);
        if (!id || lectureSeule) return;
        e.preventDefault();
        const brut = versPlan(e.clientX, e.clientY);
        poserCatalogue(id, aimantation ? { x: Math.round(brut.x / TRAME) * TRAME, y: Math.round(brut.y / TRAME) * TRAME } : brut);
      }}
      onPointerDown={auClic}
      onPointerMove={auMouvement}
      onPointerUp={auRelachement}
      onPointerLeave={() => {
        setSouris(null);
        props.onCurseur(null);
      }}
      onWheel={auZoom}
      onDoubleClick={() => {
        if (outil === "mur") setDebutMur(null);
        if (outil === "piece") fermerPiece();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (outil === "mur") setDebutMur(null);
        if (outil === "piece") fermerPiece();
      }}
      data-testid="plan2d"
    >
      <svg width={taille.w} height={taille.h} viewBox={viewBox} style={{ display: "block" }}>
        <defs>
          <marker id="fl-dist" viewBox="-5 -5 10 10" markerWidth="6" markerHeight="6" orient="auto-start-reverse" refX="2" refY="0">
            <path d="M -4 -3 L 2 0 L -4 3" fill="none" stroke="context-stroke" strokeWidth="1.2" />
          </marker>
          <pattern id="grille-fine" width={pasFin} height={pasFin} patternUnits="userSpaceOnUse">
            <path d={`M ${pasFin} 0 L 0 0 0 ${pasFin}`} fill="none" stroke={C.grille} strokeOpacity={opaciteFine} strokeWidth={px(1)} />
          </pattern>
          <pattern id="grille" width={pasFort} height={pasFort} patternUnits="userSpaceOnUse">
            {opaciteFine > 0.02 && <rect width={pasFort} height={pasFort} fill="url(#grille-fine)" />}
            <path d={`M ${pasFort} 0 L 0 0 0 ${pasFort}`} fill="none" stroke={C.grilleForte} strokeOpacity={opaciteForte} strokeWidth={px(1.2)} />
          </pattern>
        </defs>
        <rect x={vue.cx - taille.w / vue.zoom} y={-vue.cy - taille.h / vue.zoom} width={(2 * taille.w) / vue.zoom} height={(2 * taille.h) / vue.zoom} fill={C.fond} />
        {A.grille && <rect data-testid="grille" x={vue.cx - taille.w / vue.zoom} y={-vue.cy - taille.h / vue.zoom} width={(2 * taille.w) / vue.zoom} height={(2 * taille.h) / vue.zoom} fill="url(#grille)" />}
        {/* repère : axe X en rouge, axe Y en vert, cercle à l'origine */}
        {A.repere && (
          <g data-testid="repere-origine" pointerEvents="none">
            <line x1={vueX0} y1={-repere.origine.y} x2={vueX1} y2={-repere.origine.y} stroke="#d93a3a" strokeOpacity={0.45} strokeWidth={px(1)} />
            <line x1={repere.origine.x} y1={-vueY0} x2={repere.origine.x} y2={-vueY1} stroke="#2e9e4f" strokeOpacity={0.45} strokeWidth={px(1)} />
            <line x1={repere.origine.x} y1={-repere.origine.y} x2={repere.origine.x + px(48)} y2={-repere.origine.y} stroke="#d93a3a" strokeWidth={px(2.5)} />
            <path d={`M ${repere.origine.x + px(56)} ${-repere.origine.y} l ${px(-10)} ${px(-5)} l 0 ${px(10)} z`} fill="#d93a3a" />
            <line x1={repere.origine.x} y1={-repere.origine.y} x2={repere.origine.x} y2={-repere.origine.y - px(48)} stroke="#2e9e4f" strokeWidth={px(2.5)} />
            <path d={`M ${repere.origine.x} ${-repere.origine.y - px(56)} l ${px(-5)} ${px(10)} l ${px(10)} 0 z`} fill="#2e9e4f" />
            <circle cx={repere.origine.x} cy={-repere.origine.y} r={px(5)} fill={C.fond} stroke={C.texte} strokeWidth={px(1.5)} />
            <text x={repere.origine.x + px(58)} y={-repere.origine.y + px(14)} fontSize={px(11)} fill="#d93a3a" fontWeight={700}>X</text>
            <text x={repere.origine.x + px(7)} y={-repere.origine.y - px(52)} fontSize={px(11)} fill="#2e9e4f" fontWeight={700}>Y</text>
          </g>
        )}

        {/* V1.11 : le plan d'origine importé (image ou DXF), en calque de fond pour décalquer */}
        {(() => {
          const f = (props.complet ?? projet).fond;
          if (!f || !f.visible || (f.niveauId && f.niveauId !== niveauActif(projet).id)) return null;
          return <image data-testid="calque-fond" href={f.image} x={f.x} y={-(f.y + f.hauteur)} width={f.largeur} height={f.hauteur} opacity={f.opacite} preserveAspectRatio="none" style={{ pointerEvents: "none" }} />;
        })()}
        {/* V1.8 : la parcelle (voie, limites, zone constructible, existants, aménagements, clôture, bornes) */}
        {calqueParcelle && <g data-testid="calque-parcelle" dangerouslySetInnerHTML={{ __html: calqueParcelle }} />}
        {/* le plan lui-même */}
        <g dangerouslySetInnerHTML={{ __html: dessin }} />
        {calqueDistances && <g data-testid="distances-limites" dangerouslySetInnerHTML={{ __html: calqueDistances }} />}
        {/* cotes automatiques (menu Affichage) */}
        {mesures && <g data-testid="cotes-auto" pointerEvents="none" dangerouslySetInnerHTML={{ __html: mesures }} />}

        {/* guides (lignes de repère tirées depuis les règles) */}
        {A.guides &&
          [...repere.guides.filter((g) => !(glisser.current?.type === "guide" && glisser.current.id === g.id)), ...(guideFantome ? [{ id: "fantome", ...guideFantome }] : [])].map((g) =>
            g.axe === "x" ? (
              <line key={g.id} data-guide={g.axe} x1={g.valeur} y1={-vueY0} x2={g.valeur} y2={-vueY1} stroke={COULEUR_GUIDE} strokeWidth={px(1)} strokeDasharray={`${px(6)} ${px(3)}`} />
            ) : (
              <line key={g.id} data-guide={g.axe} x1={vueX0} y1={-g.valeur} x2={vueX1} y2={-g.valeur} stroke={COULEUR_GUIDE} strokeWidth={px(1)} strokeDasharray={`${px(6)} ${px(3)}`} />
            ),
          )}

        {/* survol et sélection */}
        {/* problèmes signalés par le vérificateur (survoler pour lire l'explication) */}
        {(props.marques ?? []).map((mq, i) => (
          <g key={`mq-${i}`} className={`marque-${mq.gravite}`} data-marque={mq.gravite}>
            <title>{(mq.gravite === "erreur" ? "⚠ " : "ℹ ") + mq.message}</title>
            {mq.elements.slice(0, 1).map((el) => (
              <g key={el.id}>{contourElement(el, mq.gravite === "erreur" ? "#dc2626" : "#d97706")}</g>
            ))}
            {mq.point && !mq.elements.length && <circle cx={mq.point.x} cy={-mq.point.y} r={px(10)} fill="#dc2626" fillOpacity={0.25} stroke="#dc2626" strokeWidth={px(2)} />}
          </g>
        ))}

        {survol && !(selection && survol.id === selection.id) && contourElement(survol, outil === "gomme" ? "#d23c3c" : "#7aa7de")}
        {contourElement(selection, accent)}
        {murSel && cote(murSel.debut, murSel.fin)}
        {murSel &&
          !lectureSeule &&
          outil === "selection" &&
          [murSel.debut, murSel.fin].map((p, i) => (
            <circle key={i} cx={p.x} cy={-p.y} r={px(6)} fill={C.fond} stroke={accent} strokeWidth={px(2)} />
          ))}
        {meubleSel &&
          !lectureSeule &&
          outil === "selection" &&
          (() => {
            const h = poigneeRotation(meubleSel);
            const dos = localVersPlan(meubleSel, 0, dimensionsMobilier(meubleSel).profondeur / 2);
            return (
              <g data-poignee="rotation">
                <line x1={dos.x} y1={-dos.y} x2={h.x} y2={-h.y} stroke={accent} strokeWidth={px(1.5)} />
                <circle cx={h.x} cy={-h.y} r={px(7)} fill={C.fond} stroke={accent} strokeWidth={px(2)} />
                <path
                  d={`M ${h.x - px(3.5)} ${-h.y - px(1)} A ${px(3.5)} ${px(3.5)} 0 1 1 ${h.x + px(1)} ${-h.y + px(3.4)}`}
                  fill="none"
                  stroke={accent}
                  strokeWidth={px(1.5)}
                />
              </g>
            );
          })()}
        {elementSommets &&
          !lectureSeule &&
          outil === "selection" &&
          elementSommets.contour.map((p, i) => (
            <rect key={i} x={p.x - px(5)} y={-p.y - px(5)} width={px(10)} height={px(10)} fill={C.fond} stroke={accent} strokeWidth={px(2)} />
          ))}

        {/* aperçu : mur en cours */}
        {outil === "mur" && debutMur && souris && (
          <g data-testid="mur-en-cours">
            <line x1={debutMur.x} y1={-debutMur.y} x2={souris.x} y2={-souris.y} stroke={accent} strokeOpacity={0.45} strokeWidth={0.2} strokeLinecap="square" />
            <line x1={debutMur.x} y1={-debutMur.y} x2={souris.x} y2={-souris.y} stroke={accent} strokeWidth={px(1.5)} strokeDasharray={`${px(5)} ${px(4)}`} />
            {(() => {
              // longueur et angle (0° = vers l'est, sens inverse des aiguilles d'une montre) près du curseur
              const L = distance(debutMur, souris);
              const a = ((Math.atan2(souris.y - debutMur.y, souris.x - debutMur.x) * 180) / Math.PI + 360) % 360;
              const texte = saisie ? `Longueur : ${saisie.replace(".", ",")} m ⏎` : `${formatM(L)} m · ${formatM(a, 1)}°`;
              const l = px(texte.length * 7.2 + 16);
              return (
                <g data-testid="mesure-mur">
                  <rect x={souris.x + px(14)} y={-souris.y + px(12)} width={l} height={px(22)} rx={px(5)} fill={saisie ? accent : C.fond} stroke={accent} strokeWidth={px(1)} />
                  <text x={souris.x + px(22)} y={-souris.y + px(27)} fontSize={px(12.5)} fill={saisie ? "#ffffff" : accent} fontWeight={600} fontFamily={C.policeCotes}>
                    {texte}
                  </text>
                </g>
              );
            })()}
          </g>
        )}

        {/* aperçu : cote en cours */}
        {outil === "cotation" && debutCote && souris && (
          <g>
            {ptsCote.length > 1 && <polyline points={ptsCote.map((p) => `${p.x},${-p.y}`).join(" ")} fill="none" stroke={accent} strokeWidth={px(1.5)} strokeDasharray={`${px(5)} ${px(4)}`} />}
            <line x1={debutCote.x} y1={-debutCote.y} x2={souris.x} y2={-souris.y} stroke={accent} strokeWidth={px(1.5)} strokeDasharray={`${px(5)} ${px(4)}`} />
            {modeCote === "rayon" || modeCote === "diametre" ? (
              <circle cx={ptsCote[0].x} cy={-ptsCote[0].y} r={distance(ptsCote[0], souris)} fill="none" stroke={accent} strokeWidth={px(1)} strokeDasharray={`${px(4)} ${px(4)}`} />
            ) : modeCote === "angulaire" ? null : (
              cote(debutCote, souris)
            )}
          </g>
        )}

        {/* aperçu : endroit où l'outil Couper va couper */}
        {apercuCouper &&
          (() => {
            const m = projet.murs.find((x) => x.id === apercuCouper.murId)!;
            const t = aimantation ? Math.round(apercuCouper.t / TRAME) * TRAME : apercuCouper.t;
            const u = directionMur(m);
            const c = pointSurMur(m, Math.max(0, Math.min(longueurMur(m), t)));
            const e = m.epaisseur / 2 + px(8);
            return <line x1={c.x - u.y * e} y1={-(c.y + u.x * e)} x2={c.x + u.y * e} y2={-(c.y - u.x * e)} stroke="#dc2626" strokeWidth={px(2.5)} strokeDasharray={`${px(4)} ${px(2)}`} />;
          })()}

        {/* aperçu : pièce en cours */}
        {outil === "piece" && pointsPiece.length > 0 && (
          <g>
            <polygon
              points={[...pointsPiece, ...(souris ? [souris] : [])].map((p) => `${p.x},${-p.y}`).join(" ")}
              fill={accent}
              fillOpacity={0.1}
              stroke={accent}
              strokeWidth={px(1.5)}
              strokeDasharray={`${px(5)} ${px(4)}`}
            />
            {pointsPiece.map((p, i) => (
              <circle key={i} cx={p.x} cy={-p.y} r={px(i === 0 ? 7 : 4)} fill={i === 0 ? C.fond : accent} stroke={accent} strokeWidth={px(2)} />
            ))}
          </g>
        )}

        {/* aperçu : porte / fenêtre sur le mur le plus proche */}
        {apercuOuverture &&
          (() => {
            const m = projet.murs.find((x) => x.id === apercuOuverture.murId)!;
            const larg = outil === "porte" ? typePorte(props.typePorteOutil)?.largeur ?? 0.9 : typeFenetre(props.typeFenetreOutil)?.largeur ?? 1.2;
            const t = Math.max(larg / 2, Math.min(longueurMur(m) - larg / 2, apercuOuverture.t));
            const a = pointSurMur(m, t - larg / 2);
            const b = pointSurMur(m, t + larg / 2);
            return <line x1={a.x} y1={-a.y} x2={b.x} y2={-b.y} stroke="#e08a00" strokeWidth={m.epaisseur + px(4)} strokeOpacity={0.7} />;
          })()}

        {/* ligne de coupe (enregistrée ou en cours) */}
        {(() => {
          const ligne: [Point, Point] | null = debutCoupe && souris ? [debutCoupe, souris] : ligneCoupe;
          if (!ligne) return null;
          const [a, b] = ligne;
          const l = distance(a, b) || 1;
          const g = { x: -(b.y - a.y) / l, y: (b.x - a.x) / l }; // sens du regard
          const f = px(22);
          const fleche = (p: Point, nom: string) => (
            <g>
              <line x1={p.x} y1={-p.y} x2={p.x + g.x * f} y2={-(p.y + g.y * f)} stroke="#c2410c" strokeWidth={px(2.5)} />
              <circle cx={p.x + g.x * f} cy={-(p.y + g.y * f)} r={px(4)} fill="#c2410c" />
              <text x={p.x - g.x * px(12)} y={-(p.y - g.y * px(12)) + px(5)} fontSize={px(14)} fontWeight={700} fill="#c2410c" textAnchor="middle">
                {nom}
              </text>
            </g>
          );
          return (
            <g>
              <line x1={a.x} y1={-a.y} x2={b.x} y2={-b.y} stroke="#c2410c" strokeWidth={px(2)} strokeDasharray={`${px(12)} ${px(4)} ${px(3)} ${px(4)}`} />
              {fleche(a, "A")}
              {fleche(b, "A'")}
            </g>
          );
        })()}

        {/* repère d'aimantation */}
        {souris && !lectureSeule && ["mur", "piece", "ligne-coupe", "cotation", "texte"].includes(outil) && (
          <g>
            <circle cx={souris.x} cy={-souris.y} r={px(4)} fill="none" stroke="#e08a00" strokeWidth={px(2)} />
            <line x1={souris.x - px(10)} y1={-souris.y} x2={souris.x + px(10)} y2={-souris.y} stroke="#e08a00" strokeWidth={px(1)} />
            <line x1={souris.x} y1={-souris.y - px(10)} x2={souris.x} y2={-souris.y + px(10)} stroke="#e08a00" strokeWidth={px(1)} />
          </g>
        )}
      </svg>

      {A.regles && (
        <Regles
          taille={taille}
          vue={vue}
          origine={repere.origine}
          souris={sourisBrute}
          couleurs={C}
          onTirer={(axe, e) => {
            if (lectureSeule) return;
            e.stopPropagation();
            e.preventDefault();
            tirerGuide(axe, null, e);
          }}
        />
      )}

      {outil === "cotation" && !lectureSeule && (
        <div className="modes-cotation" role="radiogroup" aria-label="Type de cote" data-testid="modes-cotation" onPointerDown={(e) => e.stopPropagation()} style={A.regles ? { top: REGLE + 8 } : undefined}>
          {MODES_COTATION.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={modeCote === m.id}
              className={`bouton petit${modeCote === m.id ? " actif" : ""}`}
              data-mode={m.id}
              title={m.aide}
              onClick={() => {
                setModeCote(m.id);
                setPtsCote([]);
              }}
            >
              {m.nom}
            </button>
          ))}
        </div>
      )}

      <div className="plan2d-affichage" onPointerDown={(e) => e.stopPropagation()} style={A.regles ? { top: REGLE + 8, left: REGLE + 8 } : undefined}>
        <button type="button" className="bouton petit" aria-expanded={menuAffichage} data-testid="menu-affichage" onClick={() => setMenuAffichage((m) => !m)}>
          Affichage ▾
        </button>
        {menuAffichage && (
          <div className="menu-liste affichage-liste" role="menu" data-testid="liste-affichage">
            {(
              [
                ["regles", "Règles graduées"],
                ["repere", "Repère (origine et axes)"],
                ["grille", "Grille"],
                ["guides", "Guides"],
              ] as ["regles" | "repere" | "grille" | "guides", string][]
            ).map(([cle, nom]) => (
              <label key={cle} className="case" data-affichage={cle}>
                <input type="checkbox" checked={A[cle]} onChange={(e) => props.onAffichage?.({ [cle]: e.target.checked })} /> {nom}
              </label>
            ))}
            <div className="affichage-titre">Cotations</div>
            {FAMILLES_COTES.map((f) => (
              <label key={f.id} className="case" data-affichage={`cotes-${f.id}`}>
                <input type="checkbox" checked={AC[f.id as FamilleCote]} onChange={(e) => props.onAffichage?.({ cotes: { ...AC, [f.id]: e.target.checked } })} /> {f.nom}
              </label>
            ))}
            <hr />
            <div className="affichage-repere">
              Origine : ({formatM(repere.origine.x)} ; {formatM(repere.origine.y)}) m
              <div className="ligne-boutons">
                <button
                  type="button"
                  className="bouton petit"
                  disabled={lectureSeule}
                  data-testid="placer-origine"
                  onClick={() => {
                    setPlacerOrigine(true);
                    setMenuAffichage(false);
                    props.onMessage?.("Cliquez sur le plan pour placer l'origine (0 ; 0), par exemple sur un angle du terrain. Échap pour annuler.");
                  }}
                >
                  Déplacer l&apos;origine…
                </button>
                <button type="button" className="bouton petit" disabled={lectureSeule || (!repere.origine.x && !repere.origine.y)} data-testid="origine-centre" onClick={() => changerRepere({ origine: { x: 0, y: 0 } })}>
                  Revenir au centre
                </button>
              </div>
            </div>
            <label className="affichage-nord">
              Nord (° vers l&apos;est)
              <input
                type="number"
                step={5}
                min={-180}
                max={180}
                value={repere.nord}
                disabled={lectureSeule}
                data-testid="angle-nord"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) changerRepere({ nord: Math.max(-180, Math.min(180, v)) });
                }}
              />
            </label>
            {repere.guides.length > 0 && (
              <button type="button" className="bouton petit" disabled={lectureSeule} onClick={() => changerRepere({ guides: [] })}>
                Effacer les {repere.guides.length} guide(s)
              </button>
            )}
          </div>
        )}
      </div>

      <div className="plan2d-commandes">
        <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => setVue((v) => ({ ...v, zoom: Math.min(400, v.zoom * 1.25) }))} title="Zoom avant">
          +
        </button>
        <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => setVue((v) => ({ ...v, zoom: Math.max(8, v.zoom / 1.25) }))} title="Zoom arrière">
          −
        </button>
        <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={cadrer} title="Voir tout le projet">
          ⤢
        </button>
      </div>
      {/* échelle graphique et nord, en bas à gauche */}
      <div className="plan2d-echelle" style={A.regles ? { left: REGLE + 10 } : undefined} data-testid="echelle">
        <div className="plan2d-nord" title={`Nord${repere.nord ? ` (tourné de ${repere.nord}°)` : ""}`} style={{ transform: `rotate(${repere.nord}deg)` }}>
          <svg width="28" height="38" viewBox="-14 -20 28 38">
            <path d="M 0 -16 L 7 6 L 0 2 L -7 6 Z" fill={C.traits} />
            <text x="0" y="17" fontSize="10" fontWeight="700" textAnchor="middle" fill={C.traits}>
              N
            </text>
          </svg>
        </div>
        {(() => {
          const L = longueurEchelle(vue.zoom);
          const w = L * vue.zoom;
          return (
            <svg width={w + 30} height={30} aria-label={`Échelle : ${formatM(L, L < 1 ? 1 : 0)} m`}>
              <rect x={1} y={6} width={w / 2} height={6} fill={C.traits} />
              <rect x={1 + w / 2} y={6} width={w / 2} height={6} fill={C.fond} stroke={C.traits} strokeWidth={1} />
              <rect x={1} y={6} width={w} height={6} fill="none" stroke={C.traits} strokeWidth={1} />
              <text x={1} y={25} fontSize={10} fill={C.texte}>0</text>
              <text x={1 + w} y={25} fontSize={10} fill={C.texte} textAnchor="middle" data-testid="echelle-longueur">
                {L >= 1 ? `${L} m` : `${Math.round(L * 100)} cm`}
              </text>
            </svg>
          );
        })()}
      </div>
      {placerOrigine ? (
        <div className="plan2d-aide">Cliquez sur le plan pour placer l&apos;origine (0 ; 0). Échap pour annuler.</div>
      ) : (
        aide(outil, lectureSeule, Boolean(debutMur), pointsPiece.length, Boolean(debutCoupe || debutCote), Boolean(aPoser), meubleSel !== undefined)
      )}
    </div>
  );
}

/** Petit texte d'aide affiché en bas du plan, selon l'outil */
function aide(outil: Outil, lectureSeule: boolean, murEnCours: boolean, nbPoints: number, coupeEnCours: boolean, enMain: boolean, meuble: boolean) {
  let t = "";
  if (enMain && !lectureSeule) t = "Cliquez sur le plan pour poser l'élément choisi (Maj+clic pour en poser plusieurs, Échap pour arrêter).";
  else if (meuble && outil === "selection" && !lectureSeule)
    t = "Glissez le meuble pour le déplacer, tirez la poignée ronde pour le tourner (Maj : rotation libre). O : tourner de 15°, Ctrl+D : dupliquer.";
  else if (lectureSeule) t = "Projet validé : lecture seule. Cliquez sur un élément pour voir ses propriétés.";
  else if (outil === "selection") t = "Cliquez sur un élément pour le sélectionner. Glissez-le pour le déplacer, ou tirez ses poignées.";
  else if (outil === "deplacer") t = "Glissez un mur, une pièce, un meuble, une porte ou une fenêtre pour le déplacer.";
  else if (outil === "mur")
    t = murEnCours
      ? "Cliquez pour finir ce mur et enchaîner le suivant, ou tapez sa longueur (ex. 4.50) puis Entrée. Double-clic, clic droit ou Échap pour arrêter."
      : "Cliquez pour placer le début du mur.";
  else if (outil === "porte" || outil === "fenetre") t = `Cliquez sur un mur pour y poser une ${outil === "porte" ? "porte" : "fenêtre"}.`;
  else if (outil === "piece") t = nbPoints ? "Cliquez les coins suivants. Cliquez sur le premier point (ou double-clic / Entrée) pour fermer la pièce." : "Cliquez les coins de la pièce, un par un.";
  else if (outil === "ligne-coupe") t = coupeEnCours ? "Cliquez le point d'arrivée de la ligne de coupe." : "Cliquez deux points pour tracer la ligne de coupe (on regarde du côté des flèches).";
  else if (outil === "gomme") t = "Cliquez sur un élément pour l'effacer, ou glissez pour effacer tout ce que vous touchez (Ctrl+Z pour annuler).";
  else if (outil === "couper") t = "Couper : cliquez sur un mur (ou une cote) à l'endroit où le couper en deux.";
  else if (outil === "cotation") t = coupeEnCours ? "Cliquez le point suivant de la cote (Échap pour annuler)." : "Choisissez le type de cote en haut du plan, puis cliquez les points (ils s'attachent aux murs et ouvertures).";
  else if (outil === "texte") t = "Cliquez sur le plan pour y écrire un texte.";
  else if (outil === "mobilier") t = "Cliquez sur le plan pour poser le meuble choisi (appui long sur l'outil Mobilier pour changer de meuble).";
  else if (outil === "main") t = "Glissez pour déplacer la vue (astuce : maintenez Espace avec n'importe quel outil).";
  else if (outil === "zoom") t = "Cliquez pour zoomer, Alt+clic pour dézoomer. La molette zoome aussi.";
  return <div className="plan2d-aide">{t}</div>;
}

/** Les deux extrémités de la ligne d'une cote (décalée de son axe) */
/** Outil Cotation (Q) : modes, nombre de points à cliquer (Infinity : terminer par Entrée ou en recliquant le dernier point) */
export const MODES_COTATION: { id: ModeCote; nom: string; aide: string }[] = [
  { id: "horizontale", nom: "Linéaire H", aide: "Cliquez deux points : la cote mesure l'écart horizontal." },
  { id: "verticale", nom: "Linéaire V", aide: "Cliquez deux points : la cote mesure l'écart vertical." },
  { id: "alignee", nom: "Alignée", aide: "Cliquez deux points : la cote est parallèle aux deux points." },
  { id: "chaine", nom: "En chaîne", aide: "Cliquez les points les uns après les autres, puis Entrée (ou recliquez le dernier point)." },
  { id: "cumulee", nom: "Cumulée", aide: "Cliquez l'origine puis les points : distances cumulées depuis l'origine. Entrée pour terminer." },
  { id: "angulaire", nom: "Angulaire", aide: "Cliquez le sommet de l'angle, puis un point sur chacun des deux côtés." },
  { id: "rayon", nom: "Rayon", aide: "Cliquez le centre de l'arc (ou du noyau d'escalier), puis un point de l'arc." },
  { id: "diametre", nom: "Diamètre", aide: "Cliquez le centre du cercle, puis un point du cercle." },
  { id: "niveau", nom: "Niveau", aide: "Cliquez l'endroit du repère de niveau (altitude du sol fini du niveau)." },
  { id: "surface", nom: "Surface", aide: "Cliquez dans une pièce : étiquette de sa surface." },
];
const POINTS_MODE: Record<ModeCote, number> = { horizontale: 2, verticale: 2, alignee: 2, chaine: Infinity, cumulee: Infinity, angulaire: 3, rayon: 2, diametre: 2, niveau: 1, surface: 1 };

function ligneCote(c: { debut: Point; fin: Point; decalage: number }): [Point, Point] {
  const L = distance(c.debut, c.fin) || 1;
  const nx = (-(c.fin.y - c.debut.y) / L) * c.decalage;
  const ny = ((c.fin.x - c.debut.x) / L) * c.decalage;
  return [
    { x: c.debut.x + nx, y: c.debut.y + ny },
    { x: c.fin.x + nx, y: c.fin.y + ny },
  ];
}

function distanceSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1e-12;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Couleur des guides (cyan, lisible sur fond clair comme sur fond sombre) */
const COULEUR_GUIDE = "#0891b2";

/**
 * Règles graduées en haut et à gauche (en pixels écran), graduées par rapport à l'origine.
 * La position de la souris y est marquée par un trait de couleur d'accent.
 * Glisser depuis une règle crée un guide (haut : guide horizontal ; gauche : guide vertical).
 */
function Regles(props: {
  taille: { w: number; h: number };
  vue: Vue;
  origine: Point;
  souris: Point | null;
  couleurs: CouleursPlan;
  onTirer: (axe: "x" | "y", e: React.PointerEvent) => void;
}) {
  const { taille, vue, origine, souris, couleurs: C } = props;
  const R = REGLE;
  const ecranX = (x: number) => (x - vue.cx) * vue.zoom + taille.w / 2;
  const ecranY = (y: number) => -(y - vue.cy) * vue.zoom + taille.h / 2;
  // valeurs affichées = coordonnées par rapport à l'origine
  const gx = graduations(vue.cx - taille.w / 2 / vue.zoom - origine.x, vue.cx + taille.w / 2 / vue.zoom - origine.x, vue.zoom);
  const gy = graduations(vue.cy - taille.h / 2 / vue.zoom - origine.y, vue.cy + taille.h / 2 / vue.zoom - origine.y, vue.zoom);
  const long = { majeur: R - 4, moyen: 8, mineur: 4 } as const;
  const fondRegle = C.fond === "#ffffff" ? "#f3f4f6" : melangerHex(C.fond, C.texte, 0.06);
  const trait = melangerHex(C.texte, C.fond, 0.35);
  const sx = souris ? ecranX(souris.x) : null;
  const sy = souris ? ecranY(souris.y) : null;
  const c = souris ? coordonneesAffichees(souris, { origine }) : null;
  return (
    <>
      <svg className="plan2d-regle haut" width={taille.w} height={R} data-testid="regle-haut" onPointerDown={(e) => props.onTirer("y", e)}>
        <title>Règle (m) — glissez vers le plan pour créer un guide horizontal</title>
        <rect width={taille.w} height={R} fill={fondRegle} />
        <line x1={0} y1={R - 0.5} x2={taille.w} y2={R - 0.5} stroke={trait} />
        {gx.map((g) => {
          const x = Math.round(ecranX(g.valeur + origine.x)) + 0.5;
          if (x < R) return null;
          return (
            <g key={g.valeur}>
              <line x1={x} y1={R} x2={x} y2={R - long[g.niveau]} stroke={trait} />
              {g.etiquette && (
                <text x={x + 3} y={10} fontSize={10} fill={C.texte} fontFamily={C.policeCotes} data-graduation={g.valeur}>
                  {g.etiquette}
                </text>
              )}
            </g>
          );
        })}
        {sx !== null && sx > R && <line x1={sx} y1={0} x2={sx} y2={R} stroke={C.accent} strokeWidth={2} data-testid="repere-souris-x" />}
      </svg>
      <svg className="plan2d-regle gauche" width={R} height={taille.h} data-testid="regle-gauche" onPointerDown={(e) => props.onTirer("x", e)}>
        <title>Règle (m) — glissez vers le plan pour créer un guide vertical</title>
        <rect width={R} height={taille.h} fill={fondRegle} />
        <line x1={R - 0.5} y1={0} x2={R - 0.5} y2={taille.h} stroke={trait} />
        {gy.map((g) => {
          const y = Math.round(ecranY(g.valeur + origine.y)) + 0.5;
          if (y < R) return null;
          return (
            <g key={g.valeur}>
              <line x1={R} y1={y} x2={R - long[g.niveau]} y2={y} stroke={trait} />
              {g.etiquette && (
                <text x={10} y={y - 3} fontSize={10} fill={C.texte} fontFamily={C.policeCotes} transform={`rotate(-90 10 ${y - 3})`} data-graduation={g.valeur}>
                  {g.etiquette}
                </text>
              )}
            </g>
          );
        })}
        {sy !== null && sy > R && <line x1={0} y1={sy} x2={R} y2={sy} stroke={C.accent} strokeWidth={2} data-testid="repere-souris-y" />}
      </svg>
      <div className="plan2d-regle-coin" style={{ width: R, height: R, background: fondRegle }} title={c ? `x ${formatM(c.x)} m · y ${formatM(c.y)} m` : "Unités : mètres"}>
        m
      </div>
    </>
  );
}

/** Mélange deux couleurs #RRGGBB */
function melangerHex(a: string, b: string, t: number): string {
  const v = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  const r = [1, 3, 5].map((i) => Math.round(v(a, i) * (1 - t) + v(b, i) * t).toString(16).padStart(2, "0"));
  return `#${r.join("")}`;
}
