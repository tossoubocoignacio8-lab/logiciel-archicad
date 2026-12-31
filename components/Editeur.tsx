"use client";
/**
 * Editeur.tsx — L'APPLICATION (assemble tous les morceaux)
 * =========================================================
 *
 * Il garde en mémoire :
 *   - le projet (la source de vérité) + l'historique pour annuler / rétablir ;
 *   - l'élément sélectionné, l'outil actif, l'onglet affiché, le mode de travail ;
 *   - l'état du moteur IA.
 * Il sauvegarde automatiquement le projet dans le navigateur (localStorage).
 * L'apparence (thème, disposition des panneaux...) vient de « Personnaliser mon espace ».
 */

import { journaliser } from "@/lib/suivi";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { verifierProjet, type EtudeSol, type Famille, type MessageDiscussion, type Point, type Projet, type Selection } from "@/lib/modele/schema";
import { coller, copier, dupliquer, migrerProjet, projetExemple, projetVide, supprimer, tourner, type PressePapiers } from "@/lib/modele/operations";
import { historiqueInitial, presentDe, reducteurHistorique } from "@/lib/historique";
import { corrigerPlan, verifierPlan, type Probleme, type Rapport } from "@/lib/verification";
import PanneauNiveaux, { SelecteurNiveau } from "./PanneauNiveaux";
import { fusionnerNiveau, niveauActif, vueNiveau } from "@/lib/niveaux";
import { DEFAUTS, enregistrerMeublesPerso, objetCatalogue, typeFenetre, typeMur, typePorte, type Genre } from "@/lib/catalogue";
import { palettePlan } from "@/lib/espace/themes";
import { useEspace } from "@/lib/espace/useEspace";
import { formatM } from "@/lib/modele/geometrie";
import { genererIFC } from "@/lib/export/ifc";
import { planSVGExport } from "@/lib/vues/plan-svg";
import { chargerCoupeLocale, chargerProjetLocal, nomFichier, sauverCoupeLocale, sauverProjetLocal, vueDuLien, svgVersJPEG, svgVersPNG, telecharger, type VueEditeur } from "@/lib/navigateur";
import { creerPDFImage } from "@/lib/export/pdf";
import { coordonneesAffichees, repereDe } from "@/lib/vues/mesures";
import Plan2D, { type MarquePlan, type Outil } from "./Plan2D";
import BarreOutils, { OUTILS, type CleVariante } from "./BarreOutils";
import RapportVerification from "./RapportVerification";
import PanneauHistorique from "./PanneauHistorique";
import PanneauGenieCivil from "./PanneauGenieCivil";
import PanneauProprietes from "./PanneauProprietes";
import Bibliotheque from "./Bibliotheque";
import { ConceptionIA, DemandeIA, type EtatIA } from "./PanneauIA";
import { genererPlan, NB_VARIANTES } from "@/lib/generateur/generer";
import PanneauParcelle from "./PanneauParcelle";
import { concevoirSurParcelle, resumeParcelle, type Solution } from "@/lib/parcelle/implanter";
import { surParcelle } from "@/lib/parcelle/controles";
import type { ProgrammeNormalise } from "@/lib/generateur/programme";
import { VueCoupe, VueFacades } from "./VuesElevation";
import { Icone, Logo } from "./Icones";
import type { ResultatImport } from "@/lib/import/projet";

// assistant d'import (V1.11) : chargé à la demande (lecture DXF, images, PDF)
const ImporterPlan = dynamic(() => import("./ImporterPlan"), { ssr: false });

// La 3D (three.js) est chargée seulement quand on ouvre l'onglet 3D : la page démarre plus vite
const Vue3D = dynamic(() => import("./Vue3D"), {
  ssr: false,
  loading: () => <div className="vide">Chargement de la 3D…</div>,
});
// Le dossier de plans (générateur, aperçu, exports) est chargé à l'ouverture de l'onglet « Dossier »
const OngletVariantes = dynamic(() => import("./OngletVariantes"), { ssr: false, loading: () => <div className="chargement-vue">Chargement des variantes…</div> });
const OngletDossier = dynamic(() => import("./OngletDossier"), {
  ssr: false,
  loading: () => <div className="vide">Chargement du dossier…</div>,
});

type Onglet = VueEditeur;
type Mode = "dessin" | "parcelle" | "ia";

type OngletDroit = "proprietes" | "niveaux" | "verification" | "historique" | "genie";
type InfosIA = { corrections: string[]; tours: number };
type InfoSource = { fournisseur: string; modele: string; id: string } | null;
/** Variantes d'un programme : générées dans le navigateur, sans nouvel appel à l'IA */
type Variantes = { programme: ProgrammeNormalise; variante: number; nb: number };

/** « par NVIDIA (DeepSeek) » — mention discrète de l'IA qui a répondu */
const texteSource = (ia: InfoSource, cache?: boolean) => (ia ? `par ${ia.fournisseur} (${ia.modele})${cache ? ", réponse en cache" : ""}` : null);
/** Remplace l'heure de Paris du serveur par l'heure locale du navigateur */
function heureLocale(message: string, retourVers?: string): string {
  if (!retourVers) return message;
  const h = new Date(retourVers).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return message.replace(/vers \d{1,2}:\d{2} \(heure de Paris\)/, `vers ${h} (heure locale)`);
}

const ONGLETS: { id: Onglet; nom: string }[] = [
  { id: "plan", nom: "Plan 2D" },
  { id: "3d", nom: "3D" },
  { id: "facades", nom: "Façades" },
  { id: "coupe", nom: "Coupe" },
  { id: "dossier", nom: "Dossier" },
  { id: "variantes", nom: "Variantes" },
];

const NOMS_FAMILLES: Record<Famille, string> = {
  murs: "mur",
  portes: "porte",
  fenetres: "fenêtre",
  dalles: "dalle",
  pieces: "pièce",
  mobilier: "meuble",
  cotes: "cote",
  textes: "texte",
  escaliers: "escalier",
  gardeCorps: "garde-corps",
  luminaires: "luminaire",
  rampes: "rampe",
};

export default function Editeur() {
  const [prefs, modifierPrefs] = useEspace();
  const couleursPlan = useMemo(() => palettePlan(prefs), [prefs]);
  const [genreBiblio, setGenreBiblio] = useState<Genre>("mobilier");
  const [aPoser, setAPoser] = useState<string | null>(null); // élément de la bibliothèque « en main »
  const [typesOutils, setTypesOutils] = useState<Record<CleVariante, string>>({
    mur: DEFAUTS.mur,
    porte: DEFAUTS.porte,
    fenetre: DEFAUTS.fenetre,
    mobilier: "lit-140",
  });
  const [toast, setToast] = useState<{ texte: string; erreur: boolean } | null>(null);
  const [h, envoyer] = useReducer(reducteurHistorique, null, () => historiqueInitial(projetExemple()));
  // La discussion et l'étude de sol ne sont pas touchées par Annuler / Rétablir
  const [discussion, setDiscussion] = useState<MessageDiscussion[]>([]);
  const [etudeSol, setEtudeSol] = useState<EtudeSol | undefined>(undefined);
  // le plan (étape courante de l'historique) + les prix du bordereau et le journal, gardés hors historique
  const present = presentDe(h);
  // Meubles sur mesure du projet : connus du catalogue avant tout affichage
  enregistrerMeublesPerso(present.meublesPerso);
  const projet = useMemo(() => ({ ...present, discussion, etudeSol }), [present, discussion, etudeSol]);
  const [ongletDroit, setOngletDroit] = useState<OngletDroit>("proprietes");
  const [infosIA, setInfosIA] = useState<InfosIA | null>(null);
  const [variantes, setVariantes] = useState<Variantes | null>(null);
  const [tropPetite, setTropPetite] = useState<{ message: string; programme: ProgrammeNormalise; solutions: Solution[] } | null>(null);
  const [focus, setFocus] = useState<{ point: Point; n: number } | null>(null);
  const pressePapiers = useRef<PressePapiers | null>(null);
  const [charge, setCharge] = useState(false);
  const [selection, setSelection] = useState<Selection>(null);
  const [outil, setOutil] = useState<Outil>("selection");
  const [onglet, setOnglet] = useState<Onglet>("plan");
  const [vu3d, setVu3d] = useState(false); // la 3D a déjà été ouverte : on la garde (retour instantané)
  const [mode, setMode] = useState<Mode>("dessin");
  const [aimantation, setAimantation] = useState(true);
  const [ligneCoupe, setLigneCoupe] = useState<[Point, Point] | null>(null);
  const [curseur, setCurseur] = useState<Point | null>(null);
  const [sauvegarde, setSauvegarde] = useState<"ok" | "erreur" | "attente">("ok");
  const [verification, setVerification] = useState(false); // bandeau « plan proposé par l'IA »
  const [cadrage, setCadrage] = useState(0); // change → les vues se recadrent
  const [etatIA, setEtatIA] = useState<EtatIA>({
    enCours: false,
    erreur: null,
    message: null,
    configure: null,
    fournisseur: "",
  });
  const [menuExport, setMenuExport] = useState(false);
  const [importOuvert, setImportOuvert] = useState(false);
  const fichierRef = useRef<HTMLInputElement>(null);

  const lectureSeule = projet.statut === "valide";

  // --- Petit message temporaire en haut du plan
  const message = useCallback((texte: string, erreur = false) => setToast({ texte, erreur }), []);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), toast.erreur ? 4500 : 2600);
    return () => clearTimeout(id);
  }, [toast]);

  // --- Choix d'un élément dans la bibliothèque
  const choisirCatalogue = (genre: Genre, id: string) => {
    setMode("dessin");
    setOnglet("plan");
    if (genre === "murs" || genre === "portes" || genre === "fenetres") {
      const cle = genre === "murs" ? "mur" : genre === "portes" ? "porte" : "fenetre";
      setTypesOutils((t) => ({ ...t, [cle]: id }));
      setOutil(cle);
      setAPoser(null);
      const nom = (genre === "murs" ? typeMur(id) : genre === "portes" ? typePorte(id) : typeFenetre(id))?.nom;
      message(genre === "murs" ? `Outil Mur : ${nom}. Cliquez sur le plan pour dessiner.` : `${nom} : cliquez sur un mur pour la poser.`);
      return;
    }
    if (aPoser === id) {
      setAPoser(null);
      return;
    }
    setAPoser(id);
    setOutil("selection");
    message("Cliquez sur le plan pour poser l'élément (ou glissez-le directement).");
  };

  // --- Actions sur le projet
  const appliquer = useCallback((p: Projet, historique = true, libelle?: string) => envoyer({ type: "appliquer", projet: p, historique, libelle }), []);
  /** Modification appliquée à l'état courant du projet (saisies rapides, calculs en arrière-plan) */
  const modifier = useCallback((f: (p: Projet) => Projet, libelle?: string) => envoyer({ type: "modifier", f, libelle }), []);
  /** Bordereau des prix : hors de l'historique du plan (Ctrl+Z dans le plan ne touche pas les prix) */
  const modifierBordereau = useCallback((f: (p: Projet) => Projet, libelle: string, session: string) => envoyer({ type: "bordereau", f, libelle, session, t: Date.now() }), []);
  const annulerPrix = useCallback(() => envoyer({ type: "annulerPrix", t: Date.now() }), []);
  /** Action importante : enregistrée dans l'historique et dans le journal du projet (date et heure) */
  const appliquerJournal = useCallback(
    (p: Projet, libelle: string) => appliquer(journaliser({ ...p, journal: p.journal ?? completRef.current.journal }, libelle), true, libelle),
    [appliquer],
  );
  const debutGeste = useCallback(() => envoyer({ type: "geste" }), []);
  // --- Niveau actif : le plan 2D travaille sur une vue réduite à ce niveau, fusionnée au retour
  const [fantome, setFantome] = useState(true);
  const idNiveau = niveauActif(projet).id;
  const multi = projet.niveaux.length > 1;
  const projetVue = useMemo(() => (multi ? vueNiveau(projet, idNiveau) : projet), [projet, idNiveau, multi]);
  const completRef = useRef(projet);
  completRef.current = projet;
  const appliquerVue = useCallback(
    (p: Projet, historique = true) => appliquer(multi ? fusionnerNiveau(completRef.current, idNiveau, p) : p, historique),
    [appliquer, multi, idNiveau],
  );
  const remplacer = (p0: Projet, libelle: string) => {
    // journal des actions importantes (V1.7) : un projet régénéré garde le journal du projet en cours
    const p = journaliser({ ...p0, journal: p0.journal ?? completRef.current.journal }, libelle);
    envoyer({ type: "remplacer", projet: p, libelle });
    setDiscussion(p.discussion ?? []);
    setEtudeSol(p.etudeSol);
  };
  const annuler = useCallback(() => envoyer({ type: "annuler" }), []);
  const retablir = useCallback(() => envoyer({ type: "retablir" }), []);

  // --- Chargement du projet sauvegardé (une fois, au démarrage)
  useEffect(() => {
    const local = chargerProjetLocal();
    if (local) {
      const p = migrerProjet(local);
      envoyer({
        type: "remplacer",
        projet: p,
        libelle: "Ouverture du projet enregistré",
      });
      setDiscussion(p.discussion ?? []);
      setEtudeSol(p.etudeSol);
    }
    setLigneCoupe(chargerCoupeLocale());
    setOnglet(vueDuLien());
    setCharge(true);
    setCadrage((c) => c + 1);
    // État du moteur IA (configuré ou non)
    fetch("/api/ia")
      .then((r) => r.json())
      .then((d: { configure: boolean; fournisseur: string }) =>
        setEtatIA((e) => ({
          ...e,
          configure: d.configure,
          fournisseur: d.fournisseur,
        })),
      )
      .catch(() => setEtatIA((e) => ({ ...e, configure: null })));
  }, []);

  // --- Sauvegarde automatique (0,4 s après le dernier changement)
  useEffect(() => {
    if (!charge) return;
    setSauvegarde("attente");
    const id = setTimeout(() => setSauvegarde(sauverProjetLocal(projet) ? "ok" : "erreur"), 400);
    return () => clearTimeout(id);
  }, [projet, charge]);
  // page rechargée ou fermée avant les 0,4 s : on sauvegarde tout de suite le DERNIER état (sinon le dernier geste est perdu)
  const aSauver = useRef<Projet | null>(null);
  aSauver.current = charge ? projet : null;
  useEffect(() => {
    const maintenant = () => {
      // une saisie en cours (champ du bordereau, etc.) est validée par la perte du focus avant la sauvegarde
      (document.activeElement as HTMLElement | null)?.blur?.();
      if (aSauver.current) sauverProjetLocal(aSauver.current);
    };
    window.addEventListener("pagehide", maintenant);
    window.addEventListener("beforeunload", maintenant);
    return () => {
      window.removeEventListener("pagehide", maintenant);
      window.removeEventListener("beforeunload", maintenant);
    };
  }, []);

  useEffect(() => {
    if (charge) sauverCoupeLocale(ligneCoupe);
  }, [ligneCoupe, charge]);
  // la 3D, une fois ouverte, reste chargée (cachée) : retour instantané depuis le plan
  useEffect(() => {
    if (onglet === "3d") setVu3d(true);
  }, [onglet]);

  // --- Vérification en direct (0,3 s après le dernier changement, pour rester léger)
  const [rapport, setRapport] = useState<Rapport | null>(null);
  useEffect(() => {
    const id = setTimeout(() => setRapport(verifierPlan(present, { surfaces: "avertissement" })), 300);
    return () => clearTimeout(id);
  }, [present]);
  const marques: MarquePlan[] = useMemo(
    () => (mode === "dessin" && !lectureSeule && prefs && rapport ? rapport.problemes.filter((p) => p.gravite === "erreur") : []),
    [rapport, mode, lectureSeule, prefs],
  );
  const allerAuProbleme = (p: Probleme) => {
    setOnglet("plan");
    setMode("dessin");
    if (p.point) setFocus({ point: p.point, n: Date.now() });
    const el = p.elements[0];
    if (el) setSelection(el);
  };

  // --- Si l'élément sélectionné a disparu (annuler, suppression...), on désélectionne
  useEffect(() => {
    if (selection && !(projet[selection.famille] as { id: string }[]).some((e) => e.id === selection.id)) {
      setSelection(null);
    }
  }, [projet, selection]);

  // --- Raccourcis clavier
  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, textarea, select")) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (ctrl && k === "z" && !e.shiftKey) {
        e.preventDefault();
        annuler();
      } else if (ctrl && (k === "y" || (k === "z" && e.shiftKey))) {
        e.preventDefault();
        retablir();
      } else if (ctrl && (k === "c" || k === "x") && selection) {
        e.preventDefault();
        pressePapiers.current = copier(projet, selection.famille, selection.id);
        if (k === "x" && !lectureSeule) {
          appliquer(supprimer(projet, selection.famille, selection.id), true, `${NOMS_FAMILLES[selection.famille]} coupé(e)`);
          setSelection(null);
        } else message("Copié. Ctrl+V pour coller.");
      } else if (ctrl && k === "v" && pressePapiers.current && !lectureSeule) {
        e.preventDefault();
        const r = coller(projet, pressePapiers.current);
        if (!r.id) return message("Impossible de coller ici (pas de place dans le mur).", true);
        appliquer(r.projet, true, `${NOMS_FAMILLES[pressePapiers.current.famille]} collé(e)`);
        setSelection({ famille: pressePapiers.current.famille, id: r.id });
        pressePapiers.current = copier(r.projet, pressePapiers.current.famille, r.id); // collages suivants : encore décalés
      } else if (ctrl && k === "d" && selection && !lectureSeule) {
        e.preventDefault();
        const r = dupliquer(projet, selection.famille, selection.id);
        if (!r.id) return message("Impossible de dupliquer cet élément ici.", true);
        appliquer(r.projet, true, `${NOMS_FAMILLES[selection.famille]} dupliqué(e)`);
        setSelection({ famille: selection.famille, id: r.id });
      } else if (!ctrl && k === "o" && selection?.famille === "mobilier" && !lectureSeule) {
        e.preventDefault();
        appliquer(tourner(projet, selection.id, e.shiftKey ? -15 : 15));
      } else if ((e.key === "Delete" || e.key === "Backspace") && selection && !lectureSeule) {
        e.preventDefault();
        appliquer(supprimer(projet, selection.famille, selection.id));
        setSelection(null);
      } else if (!ctrl && !e.altKey && !e.shiftKey && mode === "dessin" && !lectureSeule) {
        const o = OUTILS.find((x) => x.touche.toLowerCase() === k);
        if (o) {
          choisirOutil(o.id);
        }
      }
    };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  });

  const choisirOutil = (o: Outil) => {
    setOutil(o);
    setAPoser(null);
    setOnglet("plan");
  };

  // --- Appel du moteur IA (route serveur /api/ia)
  const demanderIA = async (modeIA: "concevoir" | "modifier", texte: string) => {
    setEtatIA((e) => ({ ...e, enCours: true, erreur: null, message: null }));
    setTropPetite(null);
    try {
      const reponse = await fetch("/api/ia", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: modeIA,
          demande: texte,
          projet: modeIA === "modifier" ? { ...projet, variantes: undefined, fond: undefined } : undefined, // les variantes et le calque de fond restent ici
          selection: modeIA === "modifier" ? selection : undefined,
          parcelle: modeIA === "concevoir" && surParcelle(present) ? { terrain: present.terrain, regles: present.regles } : undefined,
        }),
      });
      const donnees = (await reponse.json().catch(() => null)) as {
        projet?: unknown;
        message?: string;
        erreur?: string;
        detail?: string;
        code?: string;
        retourVers?: string;
        ia?: InfoSource;
        depuisCache?: boolean;
        programme?: ProgrammeNormalise;
        variante?: number;
        nbVariantes?: number;
        donnees?: { programme: ProgrammeNormalise; solutions: Solution[] };
      } | null;
      if (!reponse.ok || !donnees?.projet) {
        if (donnees?.code === "parcelle_trop_petite" && donnees.donnees) {
          setTropPetite({ message: donnees.erreur ?? "Parcelle trop petite.", programme: donnees.donnees.programme, solutions: donnees.donnees.solutions ?? [] });
          setEtatIA((e) => ({ ...e, enCours: false, erreur: null, message: null }));
          return;
        }
        if (donnees?.erreur) {
          const m = heureLocale(donnees.erreur, donnees.retourVers);
          throw new Error(donnees.detail && donnees.code !== "tous_epuises" ? `${m} (détail : ${donnees.detail})` : m);
        }
        if (reponse.status === 504) throw new Error("Le serveur a mis trop de temps à répondre. Réessayez avec une demande plus simple.");
        throw new Error(`Le serveur a répondu avec une erreur (${reponse.status}). Réessayez dans un instant.`);
      }
      // Double vérification côté navigateur, par sécurité
      const verif = verifierProjet(donnees.projet);
      if (!verif.ok) throw new Error("Le plan reçu est invalide. Reformulez votre demande et réessayez.");
      // V1.10 : le programme est gardé avec le projet (variantes à comparer, sans IA, même après rechargement)
      const avecProgramme = donnees.programme && modeIA === "concevoir" ? { variantes: { programme: donnees.programme, liste: [], ecartees: [], date: new Date().toISOString().slice(0, 16) } } : modeIA === "modifier" && present.variantes ? { variantes: present.variantes } : {};
      appliquerJournal({ ...migrerProjet(verif.projet), statut: "brouillon", ...avecProgramme }, modeIA === "concevoir" ? "Plan généré par l'IA" : "Plan modifié par l'IA");
      const v = (donnees as { verification?: InfosIA }).verification;
      setInfosIA(v ? { corrections: v.corrections ?? [], tours: v.tours ?? 0 } : null);
      setVariantes(donnees.programme ? { programme: donnees.programme, variante: donnees.variante ?? 0, nb: donnees.nbVariantes ?? 3 } : null);
      setOngletDroit("verification");
      if (prefs.proprietesRepliee) modifierPrefs({ proprietesRepliee: false });
      setSelection(null);
      setVerification(true);
      setMode("dessin");
      setOutil("selection");
      if (modeIA === "concevoir") {
        setOnglet("plan");
        setLigneCoupe(null);
        setCadrage((c) => c + 1);
      }
      setEtatIA((e) => ({
        ...e,
        enCours: false,
        message: heureLocale(donnees.message ?? "Plan mis à jour.", donnees.retourVers),
        source: texteSource(donnees.ia ?? null, donnees.depuisCache) ?? (donnees.programme ? "dessiné sans IA" : null),
      }));
    } catch (err) {
      const msg = err instanceof TypeError ? "Connexion au serveur impossible. Vérifiez votre connexion internet." : (err as Error).message;
      setEtatIA((e) => ({ ...e, enCours: false, erreur: msg }));
    }
  };

  // --- Surface demandée : bascule « au total » ↔ « par niveau » (plan régénéré ici, sans IA)
  const basculerSurface = () => {
    const c = present.cibleSurface;
    if (!c) return;
    const parNiveau = !c.parNiveau;
    if (variantes) {
      try {
        const programme = { ...variantes.programme, cible: { valeur: c.valeur, parNiveau } };
        const r = generer(programme, variantes.variante);
        appliquerJournal({ ...r.projet, nom: programme.nom, statut: "brouillon" }, parNiveau ? "Surface par niveau" : "Surface au total");
        setInfosIA({ corrections: r.corrections, tours: 0 });
        setVariantes({ ...variantes, programme });
        setCadrage((x) => x + 1);
        message(`Plan régénéré (sans IA) : ${c.valeur} m² ${parNiveau ? "par niveau" : "au total"}.`);
      } catch (e) {
        message(`Impossible de régénérer : ${(e as Error).message}`, true);
      }
    } else {
      // plan sans programme (dessiné ou ouvert) : seule l'interprétation du rapport change
      appliquer({ ...present, cibleSurface: { ...c, parNiveau } }, true, "Interprétation de la surface");
    }
  };

  /** Génère un plan (sans IA) : sur la parcelle si elle est saisie, sinon comme avant */
  const generer = (programme: ProgrammeNormalise, variante: number, terrain?: Projet["terrain"]) =>
    surParcelle(present) || terrain ? concevoirSurParcelle(programme, { terrain: terrain ?? present.terrain, regles: present.regles }, variante) : genererPlan(programme, variante);

  /** Parcelle trop petite : la solution choisie est appliquée (programme réduit, niveau ajouté, construction en limite) */
  const appliquerSolution = (s: Solution) => {
    if (!tropPetite) return;
    try {
      const programme = s.programme ?? tropPetite.programme;
      const r = generer(programme, 0, s.terrain ?? undefined);
      appliquerJournal({ ...r.projet, nom: programme.nom, statut: "brouillon" }, `Solution : ${s.libelle}`);
      setInfosIA({ corrections: r.corrections, tours: 0 });
      setVariantes({ programme, variante: 0, nb: NB_VARIANTES });
      setTropPetite(null);
      setVerification(true);
      setMode("dessin");
      setOnglet("plan");
      setOngletDroit("verification");
      setCadrage((c) => c + 1);
      message(`Plan dessiné et implanté (sans IA) : ${s.libelle}.`);
    } catch (e) {
      message(`Solution impossible : ${(e as Error).message}`, true);
    }
  };

  // --- « Autre variante » : même programme, autre disposition, générée ici sans IA
  const autreVariante = () => {
    if (!variantes) return;
    const suivante = (variantes.variante + 1) % variantes.nb;
    try {
      const r = generer(variantes.programme, suivante);
      appliquerJournal({ ...r.projet, nom: variantes.programme.nom, statut: "brouillon" }, `Variante ${suivante + 1}/${variantes.nb}`);
      setInfosIA({ corrections: r.corrections, tours: 0 });
      setVariantes({ ...variantes, variante: suivante });
      setSelection(null);
      setOngletDroit("verification");
      setCadrage((c) => c + 1);
      message(`Variante ${suivante + 1}/${variantes.nb} générée (sans IA).`);
    } catch (e) {
      message(`Variante impossible : ${(e as Error).message}`, true);
    }
  };

  // --- Exports
  const exporter = async (format: "ifc" | "svg" | "png" | "pdf" | "json") => {
    setMenuExport(false);
    // cotes, échelle et nord : selon la case du menu ; cotes détaillées et des pièces : selon le menu Affichage
    const options = { mesures: prefs.exportMesures, familles: prefs.affichage.cotes };
    if (format === "ifc") telecharger(genererIFC(projet), nomFichier(projet, "ifc"), "application/x-step");
    if (format === "json") telecharger(JSON.stringify(projet, null, 2), nomFichier(projet, "json"), "application/json");
    if (format === "svg") telecharger(planSVGExport(projet, options).svg, nomFichier(projet, "svg"), "image/svg+xml");
    if (format === "pdf") {
      const { svg, largeur, hauteur } = planSVGExport(projet, options);
      try {
        const img = await svgVersJPEG(svg, largeur, hauteur);
        const pdf = creerPDFImage(projet.nom, img.octets, img.largeur, img.hauteur, `Ossature — plan du ${new Date().toLocaleDateString("fr-FR")}`);
        const copie = new Uint8Array(pdf.length);
        copie.set(pdf);
        telecharger(new Blob([copie.buffer], { type: "application/pdf" }), nomFichier(projet, "pdf"), "application/pdf");
      } catch {
        alert("La création du PDF a échoué. Essayez l'export SVG.");
      }
    }
    if (format === "png") {
      const { svg, largeur, hauteur } = planSVGExport(projet, options);
      try {
        telecharger(await svgVersPNG(svg, largeur, hauteur), nomFichier(projet, "png"));
      } catch {
        alert("La conversion en PNG a échoué. Essayez l'export SVG.");
      }
    }
  };

  const ouvrirJSON = async (fichier: File) => {
    try {
      const verif = verifierProjet(JSON.parse(await fichier.text()));
      if (!verif.ok) return alert(`Fichier invalide :\n- ${verif.erreurs.slice(0, 5).join("\n- ")}`);
      remplacer(migrerProjet(verif.projet), "Sauvegarde ouverte");
      setSelection(null);
      setCadrage((c) => c + 1);
    } catch {
      alert("Ce fichier n'est pas un projet Ossature (JSON) lisible.");
    }
  };

  /** V1.11 : projet créé à partir d'un plan importé (DXF, image, PDF) */
  const creerDepuisImport = (r: ResultatImport) => {
    setImportOuvert(false);
    appliquer({ ...r.projet, discussion, etudeSol }, true, `Import du plan « ${r.projet.origine?.fichier ?? "importé"} »`);
    setSelection(null);
    setLigneCoupe(null);
    setVerification(false);
    setOnglet("plan");
    setCadrage((c) => c + 1);
    message(`Projet créé à partir du plan importé : ${r.resume}.${r.avertissements.length ? " " + r.avertissements[0] : ""}`);
  };

  const nouveau = (type: "vide" | "exemple") => {
    if (
      !confirm(
        type === "vide"
          ? "Effacer le plan actuel et repartir de zéro ? (Ctrl+Z pour revenir)"
          : "Remplacer le plan actuel par la pièce d'exemple ? (Ctrl+Z pour revenir)",
      )
    )
      return;
    appliquer(
      {
        ...(type === "vide" ? projetVide() : projetExemple()),
        discussion,
        etudeSol,
      },
      true,
      type === "vide" ? "Nouveau projet vide" : "Pièce d'exemple rechargée",
    );
    setSelection(null);
    setLigneCoupe(null);
    setVerification(false);
    setCadrage((c) => c + 1);
  };

  const valider = () => {
    appliquerJournal({ ...projet, statut: "valide" }, `Plan validé (${rapport ? `${rapport.nbErreurs} erreur(s), ${rapport.nbAvertissements} avertissement(s)` : "vérification en cours"})`);
    setSelection(null);
    setVerification(false);
    setOnglet("3d");
  };

  const selectionTexte = (() => {
    if (!selection) return null;
    const piece = selection.famille === "pieces" ? projet.pieces.find((p) => p.id === selection.id) : null;
    if (piece) return `pièce « ${piece.nom} »`;
    const meuble = selection.famille === "mobilier" ? projet.mobilier.find((m) => m.id === selection.id) : null;
    if (meuble) return `${objetCatalogue(meuble.catalogueId)?.nom ?? "meuble"} (${meuble.id})`;
    return `${NOMS_FAMILLES[selection.famille]} (${selection.id})`;
  })();

  /** La barre d'outils compacte (colonne à gauche ou ligne en haut) */
  const barreOutils = (horizontale: boolean) => (
    <BarreOutils
      outil={onglet === "plan" && !aPoser ? outil : null}
      variantes={typesOutils}
      horizontale={horizontale}
      desactive={lectureSeule}
      onOutil={choisirOutil}
      onVariante={(cle, id) => setTypesOutils((t) => ({ ...t, [cle]: id }))}
      onBibliotheque={() => {
        setGenreBiblio(outil === "mur" ? "murs" : outil === "porte" ? "portes" : outil === "fenetre" ? "fenetres" : "mobilier");
        if (prefs.biblioRepliee) modifierPrefs({ biblioRepliee: false });
      }}
    />
  );

  // Vue du plan (onglet « Plan 2D »)
  const vuePlan = (
    <div className="plan-niveaux">
      {projetVue.niveaux.length > 0 && (
        <SelecteurNiveau projet={projet} ro={lectureSeule} onAppliquer={(p, l) => { appliquer(p, true, l); setSelection(null); }} fantome={fantome} onFantome={setFantome} />
      )}
    <Plan2D
                  key={cadrage}
                  projet={projetVue}
                  complet={projet}
                  fantome={fantome}
                  selection={selection}
                  outil={outil}
                  aimantation={aimantation}
                  lectureSeule={lectureSeule}
                  ligneCoupe={ligneCoupe}
                  onSelection={setSelection}
                  onAppliquer={appliquerVue}
                  onDebutGeste={debutGeste}
                  onLigneCoupe={(l) => {
                    setLigneCoupe(l);
                    if (l) setOnglet("coupe");
                  }}
                  onCurseur={setCurseur}
                  couleurs={couleursPlan}
                  pasGrille={prefs.pasGrille}
                  typeMurOutil={typesOutils.mur}
                  typePorteOutil={typesOutils.porte}
                  typeFenetreOutil={typesOutils.fenetre}
                  aPoser={aPoser}
                  onPose={() => setAPoser(null)}
                  onMessage={message}
                  meubleOutil={typesOutils.mobilier}
                  marques={marques}
                  focus={focus}
                  affichage={prefs.affichage}
                  onAffichage={(a) => modifierPrefs((p) => ({ ...p, affichage: { ...p.affichage, ...a } }))}
                  modeParcelle={mode === "parcelle"}
                  onAppliquerComplet={appliquer}
                />
    </div>
  );
  const vue3d = (actif: boolean) => (
    <Vue3D
      key={cadrage}
      projet={projet}
      selection={selection}
      actif={actif}
      animation={lectureSeule && actif}
      onSelection={setSelection}
      fond={prefs.couleurs.fond}
      accent={prefs.couleurs.accent}
      reglages={prefs.vue3d}
      onReglages={(r) => modifierPrefs((p) => ({ ...p, vue3d: { ...p.vue3d, ...r } }))}
    />
  );

  return (
    <div className="app">
      {/* ===================== Barre du haut ===================== */}
      <header className="barre-haut">
        <div className="marque">
          <Logo />
          <div>
            <strong>Ossature</strong>
            <span className="nom-projet" title={projet.nom}>
              {projet.nom}
            </span>
          </div>
        </div>

        <div className="modes" role="tablist" aria-label="Mode de travail">
          <button type="button" role="tab" aria-selected={mode === "dessin"} className={mode === "dessin" ? "actif" : ""} onClick={() => setMode("dessin")}>
            Je dessine
          </button>
          <button type="button" role="tab" aria-selected={mode === "parcelle"} className={mode === "parcelle" ? "actif" : ""} data-testid="mode-parcelle" onClick={() => { setMode("parcelle"); setOnglet((o) => (o === "dossier" || o === "variantes" ? "plan" : o)); }}>
            Ma parcelle
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "ia"}
            className={mode === "ia" ? "actif" : ""}
            onClick={() => setMode("ia")}
            disabled={lectureSeule}
          >
            <Icone.ia /> L&apos;IA conçoit
          </button>
        </div>

        <div className="actions">
          <button type="button" className="icone" onClick={annuler} disabled={h.index === 0} title="Annuler (Ctrl+Z)" aria-label="Annuler">
            <Icone.annuler />
          </button>
          <button type="button" className="icone" onClick={retablir} disabled={h.index >= h.etapes.length - 1} title="Rétablir (Ctrl+Y)" aria-label="Rétablir">
            <Icone.retablir />
          </button>
          <button type="button" className="bouton" onClick={() => setImportOuvert(true)} data-testid="bouton-importer-plan" title="Partir d'un plan existant : DXF, image (scan, photo, croquis) ou PDF">
            Importer un plan
          </button>
          <div className="menu">
            <button type="button" className="bouton" onClick={() => setMenuExport((m) => !m)} aria-expanded={menuExport}>
              <Icone.telecharger /> Exporter
            </button>
            {menuExport && (
              <div className="menu-liste" role="menu" onMouseLeave={() => setMenuExport(false)}>
                <button type="button" role="menuitem" onClick={() => exporter("ifc")}>
                  Maquette IFC <em>.ifc</em>
                </button>
                <button type="button" role="menuitem" onClick={() => exporter("png")}>
                  Plan 2D en image <em>.png</em>
                </button>
                <button type="button" role="menuitem" onClick={() => exporter("svg")}>
                  Plan 2D vectoriel <em>.svg</em>
                </button>
                <button type="button" role="menuitem" onClick={() => exporter("pdf")}>
                  Plan 2D à imprimer <em>.pdf</em>
                </button>
                <label className="case export-mesures">
                  <input type="checkbox" checked={prefs.exportMesures} data-testid="export-mesures" onChange={(e) => modifierPrefs({ exportMesures: e.target.checked })} /> Inclure les cotes, l&apos;échelle et le nord
                </label>
                <hr />
                <button type="button" role="menuitem" onClick={() => exporter("json")}>
                  Sauvegarde du projet <em>.json</em>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuExport(false);
                    fichierRef.current?.click();
                  }}
                >
                  Ouvrir une sauvegarde… <em>.json</em>
                </button>
              </div>
            )}
            <input
              ref={fichierRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) ouvrirJSON(f);
                e.target.value = "";
              }}
            />
          </div>
          <Link
            href="/personnaliser"
            className="icone"
            title="Personnaliser mon espace (thème, couleurs, disposition)"
            aria-label="Personnaliser mon espace"
            data-testid="lien-personnaliser"
          >
            <Icone.reglages />
          </Link>
          {lectureSeule ? (
            <>
              <button type="button" className="bouton" onClick={() => appliquer({ ...projet, statut: "brouillon" })}>
                Reprendre la modification
              </button>
              <button type="button" className="bouton principal" data-testid="bouton-generer-dossier" onClick={() => setOnglet("dossier")} title="Produire le dossier complet de plans à partir du modèle validé (sans IA)">
                Générer le dossier
              </button>
            </>
          ) : (
            <button type="button" className="bouton principal" onClick={valider} disabled={!projet.murs.length}>
              <Icone.valider /> Valider le projet
            </button>
          )}
        </div>
      </header>

      {/* ===================== Bandeaux d'information ===================== */}
      {lectureSeule && (
        <div className="bandeau valide" role="status">
          Projet validé — lecture seule. La caméra fait le tour du bâtiment (base de la future visite 3D).
        </div>
      )}
      {verification && !lectureSeule && (
        <div className="bandeau verification" role="status" data-testid="bandeau-verification">
          <span>
            <strong>Mode vérification :</strong> plan proposé par l&apos;IA, contrôlé automatiquement
            {rapport ? ` (${rapport.nbErreurs ? `${rapport.nbErreurs} erreur(s) restante(s)` : "aucune erreur"})` : ""}. Consultez le rapport à droite, puis
            modifiez à la main ou redemandez à l&apos;IA.
          </span>
          <span className="bandeau-actions">
            {variantes && (
              <button type="button" className="bouton" data-testid="autre-variante" onClick={autreVariante} title="Même programme, autre disposition (sans nouvel appel à l'IA)">
                Autre variante ({((variantes.variante + 1) % variantes.nb) + 1}/{variantes.nb})
              </button>
            )}
            {variantes && (
              <button type="button" className="bouton" data-testid="comparer-variantes" onClick={() => setOnglet("variantes")} title="3 ou 4 maisons vraiment différentes (compacte, en L, à patio, à étage…), comparées côte à côte, sans nouvel appel à l'IA">
                Comparer les variantes
              </button>
            )}
            <button
              type="button"
              className="bouton"
              onClick={() => {
                annuler();
                setVerification(false);
                setVariantes(null);
              }}
            >
              Refuser la proposition
            </button>
            <button
              type="button"
              className="bouton principal"
              onClick={() => {
                setVerification(false);
                setVariantes(null);
              }}
            >
              J&apos;ai vérifié
            </button>
          </span>
        </div>
      )}

      <div className={`corps${prefs.proprietes === "gauche" ? " proprietes-gauche" : ""}`}>
        {/* ===================== Outils (à gauche, si choisi) ===================== */}
        {mode === "dessin" && onglet !== "dossier" && onglet !== "variantes" && prefs.barreOutils === "gauche" && <aside className="cote-outils">{barreOutils(false)}</aside>}

        {/* ===================== Bibliothèque (ou conception par l'IA) ===================== */}
        {/* l'onglet « Dossier » prend toute la largeur (sa propre liste à gauche) */}
        {onglet === "dossier" || onglet === "variantes" ? null : mode === "parcelle" ? (
          <aside className="colonne-biblio large colonne-parcelle">
            <PanneauParcelle
              projet={projet}
              ro={lectureSeule}
              onAppliquer={(p, l) => appliquer(p, true, l)}
              onMessage={message}
              onConcevoir={() => {
                setMode("ia");
                message("Décrivez la maison : elle sera conçue et implantée sur votre parcelle.");
              }}
            />
          </aside>
        ) : mode === "ia" ? (
          <aside className="colonne-biblio large">
            {tropPetite && (
              <div className="parcelle-trop-petite" role="alert" data-testid="parcelle-trop-petite">
                <strong>Parcelle trop petite pour ce programme</strong>
                <p>{tropPetite.message}</p>
                {tropPetite.solutions.length > 0 ? (
                  <>
                    <p>Solutions possibles (vérifiées) :</p>
                    <ul>
                      {tropPetite.solutions.map((s, i) => (
                        <li key={i}>
                          <button type="button" className="bouton" data-solution={s.type} onClick={() => appliquerSolution(s)}>
                            {s.libelle}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p>Aucune solution automatique : réduisez nettement le programme ou vérifiez les règles d&apos;implantation dans « Ma parcelle ».</p>
                )}
              </div>
            )}
            {surParcelle(projet) && !tropPetite && (
              <p className="aide encart-parcelle" data-testid="encart-parcelle">
                La maison sera conçue et implantée sur votre parcelle : {resumeParcelle(projet)}
              </p>
            )}
            <ConceptionIA etat={etatIA} onEnvoyer={(t) => demanderIA("concevoir", t)} />
          </aside>
        ) : prefs.biblioRepliee ? (
          <aside className="colonne-biblio replie">
            <button
              type="button"
              className="bouton-replier"
              onClick={() => modifierPrefs({ biblioRepliee: false })}
              title="Ouvrir la bibliothèque"
              aria-label="Ouvrir la bibliothèque"
            >
              <Icone.bibliotheque />
            </button>
            <button type="button" className="etiquette-verticale" onClick={() => modifierPrefs({ biblioRepliee: false })}>
              Bibliothèque
            </button>
          </aside>
        ) : (
          <aside className="colonne-biblio">
            <div className="entete-panneau">
              <h2>Bibliothèque</h2>
              <button
                type="button"
                className="bouton-replier"
                onClick={() => modifierPrefs({ biblioRepliee: true })}
                title="Replier la bibliothèque"
                aria-label="Replier la bibliothèque"
              >
                <Icone.replier />
              </button>
            </div>
            <Bibliotheque
              genre={genreBiblio}
              onGenre={setGenreBiblio}
              actifs={[
                aPoser ?? "",
                ...(outil === "mur" ? [typesOutils.mur] : outil === "porte" ? [typesOutils.porte] : outil === "fenetre" ? [typesOutils.fenetre] : []),
              ]}
              desactive={lectureSeule}
              onChoisir={choisirCatalogue}
              meublesProjet={present.meublesPerso}
              onMessage={message}
            />
          </aside>
        )}

        {/* ===================== Zone centrale : les vues ===================== */}
        <main className="centre">
          {mode === "dessin" && onglet !== "dossier" && onglet !== "variantes" && prefs.barreOutils === "haut" && barreOutils(true)}
          <nav className="onglets" role="tablist" aria-label="Vues">
            {ONGLETS.map((o) => (
              <button
                key={o.id}
                type="button"
                role="tab"
                aria-selected={onglet === o.id}
                className={onglet === o.id ? "actif" : ""}
                onClick={() => setOnglet(o.id)}
              >
                {o.nom}
              </button>
            ))}
          </nav>
          <div className="vue">
            {toast && (
              <div className={`toast${toast.erreur ? " erreur" : ""}`} role="status" data-testid="toast">
                {toast.texte}
              </div>
            )}
            {onglet === "plan" && vuePlan}
            {onglet === "plan" && projet.fond && (
              <div className="controle-fond" data-testid="controle-fond">
                <label className="case" title={`Plan d'origine : ${projet.fond.fichier}`}>
                  <input type="checkbox" checked={projet.fond.visible} data-testid="fond-visible" onChange={(e) => modifier((p) => (p.fond ? { ...p, fond: { ...p.fond, visible: e.target.checked } } : p), e.target.checked ? "Calque de fond affiché" : "Calque de fond masqué")} /> Plan d&apos;origine
                </label>
                <input type="range" min={5} max={100} step={5} value={Math.round(projet.fond.opacite * 100)} aria-label="Opacité du plan d'origine" data-testid="fond-opacite" onChange={(e) => modifier((p) => (p.fond ? { ...p, fond: { ...p.fond, opacite: Number(e.target.value) / 100 } } : p), "Opacité du calque de fond")} />
                <button type="button" className="bouton petit" data-testid="fond-retirer" onClick={() => confirm("Retirer le plan d'origine du calque de fond ? (Ctrl+Z pour revenir)") && appliquer({ ...projet, fond: undefined }, true, "Calque de fond retiré")}>
                  Retirer
                </button>
              </div>
            )}
            {/* la 3D reste montée (cachée) après sa première ouverture : retour Plan ↔ 3D sans rechargement */}
            {(onglet === "3d" || vu3d) && (
              <div className="calque-3d" hidden={onglet !== "3d"}>
                {vue3d(onglet === "3d")}
              </div>
            )}
            {onglet === "facades" && <VueFacades projet={projet} />}
            {onglet === "variantes" && (
              <OngletVariantes
                projet={projet}
                programme={variantes?.programme ?? null}
                lectureSeule={lectureSeule}
                onAppliquer={(p, l) => appliquer(p, true, l)}
                onMessage={message}
                onChoisie={() => {
                  setVariantes(null);
                  setSelection(null);
                  setOnglet("plan");
                  setCadrage((c) => c + 1);
                }}
              />
            )}
            {onglet === "dossier" && <OngletDossier
                projet={projet}
                ligneCoupe={ligneCoupe}
                onAppliquer={appliquer}
                onModifier={modifier}
                onModifierBordereau={modifierBordereau}
                onAnnulerPrix={annulerPrix}
                dernierePrix={h.prix?.length ? h.prix[h.prix.length - 1].libelle : null}
                onMessage={message}
              />}
            {onglet === "coupe" && (
              <VueCoupe
                projet={projet}
                ligne={ligneCoupe}
                onTracer={() => {
                  setMode("dessin");
                  setOutil("ligne-coupe");
                  setOnglet("plan");
                }}
              />
            )}
          </div>
        </main>

        {/* ===================== Propriétés ===================== */}
        {onglet === "dossier" || onglet === "variantes" ? null : prefs.proprietesRepliee ? (
          <aside className="droite replie">
            <button
              type="button"
              className="bouton-replier"
              onClick={() => modifierPrefs({ proprietesRepliee: false })}
              title="Ouvrir les propriétés"
              aria-label="Ouvrir les propriétés"
            >
              <Icone.replier sens="ouvrir" />
            </button>
            <button type="button" className="etiquette-verticale" onClick={() => modifierPrefs({ proprietesRepliee: false })}>
              Propriétés
            </button>
          </aside>
        ) : (
          <aside className={`droite${ongletDroit === "genie" ? " large" : ""}`}>
            <div className="entete-panneau onglets-droite">
              {/* les onglets seuls dans la liste d'onglets (le bouton « Replier » n'est pas un onglet) */}
              <div role="tablist" aria-label="Panneaux" style={{ display: "contents" }}>
              {(
                [
                  ["proprietes", "Propriétés", Icone.proprietes],
                  ["niveaux", "Niveaux", Icone.niveaux],
                  ["verification", "Vérification", Icone.verification],
                  ["historique", "Historique", Icone.historique],
                  ["genie", "Génie civil", Icone.discussion],
                ] as const
              ).map(([id, nom, Ic]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={ongletDroit === id}
                  className={ongletDroit === id ? "actif" : ""}
                  onClick={() => setOngletDroit(id)}
                  title={nom}
                  data-onglet-droit={id}
                >
                  <Ic />
                  {id === "verification" && rapport && rapport.nbErreurs > 0 && <span className="pastille">{rapport.nbErreurs}</span>}
                  <span className="nom-onglet">{nom}</span>
                </button>
              ))}
              </div>
              <button
                type="button"
                className="bouton-replier"
                onClick={() => modifierPrefs({ proprietesRepliee: true })}
                title="Replier les propriétés"
                aria-label="Replier les propriétés"
              >
                <Icone.replier />
              </button>
            </div>
            {ongletDroit === "proprietes" && (
              <>
                <PanneauProprietes
                  projet={projet}
                  selection={selection}
                  lectureSeule={lectureSeule}
                  onAppliquer={(p) => appliquer(p)}
                  onSelection={setSelection}
                  onNouveau={nouveau}
                  onOuvrirBibliotheque={(g) => {
                    setGenreBiblio(g);
                    if (prefs.biblioRepliee) modifierPrefs({ biblioRepliee: false });
                  }}
                />
                {mode === "dessin" && !lectureSeule && <DemandeIA etat={etatIA} selectionTexte={selectionTexte} onEnvoyer={(t) => demanderIA("modifier", t)} />}
              </>
            )}
            {ongletDroit === "niveaux" && <PanneauNiveaux projet={projet} ro={lectureSeule} onAppliquer={(p, l) => appliquer(p, true, l)} onMessage={message} />}
            {ongletDroit === "verification" && rapport && (
              <>
                <RapportVerification
                  rapport={rapport}
                  corrections={infosIA?.corrections}
                  toursIA={infosIA?.tours}
                  lectureSeule={lectureSeule}
                  onBasculerSurface={basculerSurface}
                  onAller={allerAuProbleme}
                  onCorriger={() => {
                    const r = corrigerPlan(present, {
                      surfaces: "avertissement",
                    });
                    if (!r.corrections.length) return message("Aucune correction automatique possible : corrigez à la main ou demandez à l'IA.", true);
                    appliquerJournal(r.projet, "Corrections automatiques");
                    setInfosIA({ corrections: r.corrections, tours: 0 });
                    message(`${r.corrections.length} correction(s) appliquée(s).`);
                  }}
                />
                {mode === "dessin" && !lectureSeule && <DemandeIA etat={etatIA} selectionTexte={selectionTexte} onEnvoyer={(t) => demanderIA("modifier", t)} />}
              </>
            )}
            {ongletDroit === "historique" && <PanneauHistorique historique={h} onAller={(i) => envoyer({ type: "aller", index: i })} />}
            {ongletDroit === "genie" && (
              <PanneauGenieCivil
                projet={projet}
                discussion={discussion}
                etudeSol={etudeSol}
                lectureSeule={lectureSeule}
                onDiscussion={setDiscussion}
                onEtudeSol={setEtudeSol}
                onAppliquer={(p, libelle) => appliquerJournal(p, libelle)}
              />
            )}
          </aside>
        )}
      </div>

      {/* ===================== Barre du bas ===================== */}
      <footer className="barre-bas">
        <span className="coord" data-testid="coordonnees" title="Coordonnées du curseur par rapport à l'origine (menu Affichage du plan)">
          {curseur ? (() => {
            const c = coordonneesAffichees(curseur, repereDe(projet));
            return `X ${formatM(c.x)} m · Y ${formatM(c.y)} m`;
          })() : "X — · Y —"}
        </span>
        <label className="bascule">
          <input type="checkbox" checked={aimantation} onChange={(e) => setAimantation(e.target.checked)} />
          <Icone.aimant /> Aimantation (trame {formatM(prefs.pasGrille * 100, 0)} cm)
        </label>
        <span className={`sauvegarde ${sauvegarde}`} data-testid="sauvegarde">
          {sauvegarde === "ok"
            ? "✓ Enregistré dans ce navigateur"
            : sauvegarde === "attente"
              ? "Enregistrement…"
              : "⚠ Sauvegarde impossible (navigation privée ?)"}
        </span>
        <a className="ia-etat" href="/etat-ia" title="État des IA gratuites (fournisseurs, consommation du jour)">
          IA : {etatIA.configure === null ? "…" : etatIA.configure ? "prête" : "non configurée"}
        </a>
      </footer>
      {importOuvert && <ImporterPlan onCreer={creerDepuisImport} onFermer={() => setImportOuvert(false)} />}
    </div>
  );
}
