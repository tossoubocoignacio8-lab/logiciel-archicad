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

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { verifierProjet, type Famille, type Point, type Projet, type Selection } from "@/lib/modele/schema";
import { dupliquer, migrerProjet, projetExemple, projetVide, supprimer, tourner } from "@/lib/modele/operations";
import { DEFAUTS, objetCatalogue, typeFenetre, typeMur, typePorte, type Genre } from "@/lib/catalogue";
import { palettePlan } from "@/lib/espace/themes";
import { useEspace } from "@/lib/espace/useEspace";
import { formatM } from "@/lib/modele/geometrie";
import { genererIFC } from "@/lib/export/ifc";
import { planSVGExport } from "@/lib/vues/plan-svg";
import {
  chargerCoupeLocale,
  chargerProjetLocal,
  nomFichier,
  sauverCoupeLocale,
  sauverProjetLocal,
  svgVersPNG,
  telecharger,
} from "@/lib/navigateur";
import Plan2D, { type Outil } from "./Plan2D";
import PanneauProprietes from "./PanneauProprietes";
import Bibliotheque from "./Bibliotheque";
import { ConceptionIA, DemandeIA, type EtatIA } from "./PanneauIA";
import { VueCoupe, VueFacades } from "./VuesElevation";
import { Icone, Logo } from "./Icones";

// La 3D (three.js) est chargée seulement quand on ouvre l'onglet 3D : la page démarre plus vite
const Vue3D = dynamic(() => import("./Vue3D"), {
  ssr: false,
  loading: () => <div className="vide">Chargement de la 3D…</div>,
});

type Onglet = "plan" | "3d" | "facades" | "coupe";
type Mode = "dessin" | "ia";

// ---------------------------------------------------------------------------
// Historique (annuler / rétablir)
// ---------------------------------------------------------------------------

type Historique = { passe: Projet[]; present: Projet; futur: Projet[] };
type Action =
  | { type: "appliquer"; projet: Projet; historique: boolean }
  | { type: "geste" } // début d'un glisser : on mémorise l'état actuel
  | { type: "annuler" }
  | { type: "retablir" }
  | { type: "remplacer"; projet: Projet }; // chargement : on efface l'historique

const LIMITE = 100; // nombre d'étapes mémorisées

function reducteur(h: Historique, a: Action): Historique {
  switch (a.type) {
    case "appliquer":
      if (a.projet === h.present) return h;
      if (!a.historique) return { ...h, present: a.projet };
      return { passe: [...h.passe, h.present].slice(-LIMITE), present: a.projet, futur: [] };
    case "geste":
      return { passe: [...h.passe, h.present].slice(-LIMITE), present: h.present, futur: [] };
    case "annuler":
      if (!h.passe.length) return h;
      return { passe: h.passe.slice(0, -1), present: h.passe[h.passe.length - 1], futur: [h.present, ...h.futur] };
    case "retablir":
      if (!h.futur.length) return h;
      return { passe: [...h.passe, h.present], present: h.futur[0], futur: h.futur.slice(1) };
    case "remplacer":
      return { passe: [], present: a.projet, futur: [] };
  }
}

const OUTILS: { id: Outil; nom: string; touche: string }[] = [
  { id: "selection", nom: "Sélection", touche: "V" },
  { id: "deplacer", nom: "Déplacer", touche: "D" },
  { id: "mur", nom: "Mur", touche: "M" },
  { id: "porte", nom: "Porte", touche: "P" },
  { id: "fenetre", nom: "Fenêtre", touche: "F" },
  { id: "piece", nom: "Pièce", touche: "R" },
  { id: "coupe", nom: "Coupe", touche: "C" },
  { id: "supprimer", nom: "Supprimer", touche: "X" },
];

const ONGLETS: { id: Onglet; nom: string }[] = [
  { id: "plan", nom: "Plan 2D" },
  { id: "3d", nom: "3D" },
  { id: "facades", nom: "Façades" },
  { id: "coupe", nom: "Coupe" },
];

const NOMS_FAMILLES: Record<Famille, string> = {
  murs: "mur",
  portes: "porte",
  fenetres: "fenêtre",
  dalles: "dalle",
  pieces: "pièce",
  mobilier: "meuble",
};

export default function Editeur() {
  const [prefs, modifierPrefs] = useEspace();
  const couleursPlan = useMemo(() => palettePlan(prefs), [prefs]);
  const [genreBiblio, setGenreBiblio] = useState<Genre>("mobilier");
  const [aPoser, setAPoser] = useState<string | null>(null); // élément de la bibliothèque « en main »
  const [typesOutils, setTypesOutils] = useState({ mur: DEFAUTS.mur as string, porte: DEFAUTS.porte as string, fenetre: DEFAUTS.fenetre as string });
  const [toast, setToast] = useState<{ texte: string; erreur: boolean } | null>(null);
  const [h, envoyer] = useReducer(reducteur, null, () => ({ passe: [], present: projetExemple(), futur: [] }));
  const projet = h.present;
  const [charge, setCharge] = useState(false);
  const [selection, setSelection] = useState<Selection>(null);
  const [outil, setOutil] = useState<Outil>("selection");
  const [onglet, setOnglet] = useState<Onglet>("plan");
  const [mode, setMode] = useState<Mode>("dessin");
  const [aimantation, setAimantation] = useState(true);
  const [ligneCoupe, setLigneCoupe] = useState<[Point, Point] | null>(null);
  const [curseur, setCurseur] = useState<Point | null>(null);
  const [sauvegarde, setSauvegarde] = useState<"ok" | "erreur" | "attente">("ok");
  const [verification, setVerification] = useState(false); // bandeau « plan proposé par l'IA »
  const [cadrage, setCadrage] = useState(0); // change → les vues se recadrent
  const [etatIA, setEtatIA] = useState<EtatIA>({ enCours: false, erreur: null, message: null, configure: null, fournisseur: "" });
  const [menuExport, setMenuExport] = useState(false);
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
  const appliquer = useCallback((p: Projet, historique = true) => envoyer({ type: "appliquer", projet: p, historique }), []);
  const debutGeste = useCallback(() => envoyer({ type: "geste" }), []);
  const annuler = useCallback(() => envoyer({ type: "annuler" }), []);
  const retablir = useCallback(() => envoyer({ type: "retablir" }), []);

  // --- Chargement du projet sauvegardé (une fois, au démarrage)
  useEffect(() => {
    const local = chargerProjetLocal();
    if (local) envoyer({ type: "remplacer", projet: migrerProjet(local) });
    setLigneCoupe(chargerCoupeLocale());
    setCharge(true);
    setCadrage((c) => c + 1);
    // État du moteur IA (configuré ou non)
    fetch("/api/ia")
      .then((r) => r.json())
      .then((d: { configure: boolean; fournisseur: string }) =>
        setEtatIA((e) => ({ ...e, configure: d.configure, fournisseur: d.fournisseur })),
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

  useEffect(() => {
    if (charge) sauverCoupeLocale(ligneCoupe);
  }, [ligneCoupe, charge]);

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
      if (ctrl && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        annuler();
      } else if (ctrl && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
        e.preventDefault();
        retablir();
      } else if (ctrl && e.key.toLowerCase() === "d" && selection?.famille === "mobilier" && !lectureSeule) {
        e.preventDefault();
        const r = dupliquer(projet, "mobilier", selection.id);
        appliquer(r.projet);
        if (r.id) setSelection({ famille: "mobilier", id: r.id });
      } else if (!ctrl && e.key.toLowerCase() === "t" && selection?.famille === "mobilier" && !lectureSeule) {
        e.preventDefault();
        appliquer(tourner(projet, selection.id, e.shiftKey ? -15 : 15));
      } else if ((e.key === "Delete" || e.key === "Backspace") && selection && !lectureSeule) {
        e.preventDefault();
        appliquer(supprimer(projet, selection.famille, selection.id));
        setSelection(null);
      } else if (!ctrl && !e.altKey && mode === "dessin" && !lectureSeule) {
        const o = OUTILS.find((x) => x.touche === e.key.toUpperCase());
        if (o) {
          setOutil(o.id);
          setAPoser(null);
          setOnglet("plan");
        }
      }
    };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  }, [annuler, retablir, appliquer, projet, selection, lectureSeule, mode]);

  // --- Appel du moteur IA (route serveur /api/ia)
  const demanderIA = async (modeIA: "concevoir" | "modifier", texte: string) => {
    setEtatIA((e) => ({ ...e, enCours: true, erreur: null, message: null }));
    try {
      const reponse = await fetch("/api/ia", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: modeIA,
          demande: texte,
          projet: modeIA === "modifier" ? projet : undefined,
          selection: modeIA === "modifier" ? selection : undefined,
        }),
      });
      const donnees = (await reponse.json().catch(() => null)) as { projet?: unknown; message?: string; erreur?: string; detail?: string } | null;
      if (!reponse.ok || !donnees?.projet) {
        if (donnees?.erreur) throw new Error(donnees.detail ? `${donnees.erreur} (détail : ${donnees.detail})` : donnees.erreur);
        if (reponse.status === 504) throw new Error("Le serveur a mis trop de temps à répondre. Réessayez avec une demande plus simple.");
        throw new Error(`Le serveur a répondu avec une erreur (${reponse.status}). Réessayez dans un instant.`);
      }
      // Double vérification côté navigateur, par sécurité
      const verif = verifierProjet(donnees.projet);
      if (!verif.ok) throw new Error("Le plan reçu est invalide. Reformulez votre demande et réessayez.");
      appliquer({ ...migrerProjet(verif.projet), statut: "brouillon" });
      setSelection(null);
      setVerification(true);
      setMode("dessin");
      setOutil("selection");
      if (modeIA === "concevoir") {
        setOnglet("plan");
        setLigneCoupe(null);
        setCadrage((c) => c + 1);
      }
      setEtatIA((e) => ({ ...e, enCours: false, message: donnees.message ?? "Plan mis à jour." }));
    } catch (err) {
      const msg =
        err instanceof TypeError
          ? "Connexion au serveur impossible. Vérifiez votre connexion internet."
          : (err as Error).message;
      setEtatIA((e) => ({ ...e, enCours: false, erreur: msg }));
    }
  };

  // --- Exports
  const exporter = async (format: "ifc" | "svg" | "png" | "json") => {
    setMenuExport(false);
    if (format === "ifc") telecharger(genererIFC(projet), nomFichier(projet, "ifc"), "application/x-step");
    if (format === "json") telecharger(JSON.stringify(projet, null, 2), nomFichier(projet, "json"), "application/json");
    if (format === "svg") telecharger(planSVGExport(projet).svg, nomFichier(projet, "svg"), "image/svg+xml");
    if (format === "png") {
      const { svg, largeur, hauteur } = planSVGExport(projet);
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
      appliquer(migrerProjet(verif.projet));
      setSelection(null);
      setCadrage((c) => c + 1);
    } catch {
      alert("Ce fichier n'est pas un projet Ossature (JSON) lisible.");
    }
  };

  const nouveau = (type: "vide" | "exemple") => {
    if (!confirm(type === "vide" ? "Effacer le plan actuel et repartir de zéro ? (Ctrl+Z pour revenir)" : "Remplacer le plan actuel par la pièce d'exemple ? (Ctrl+Z pour revenir)")) return;
    appliquer(type === "vide" ? projetVide() : projetExemple());
    setSelection(null);
    setLigneCoupe(null);
    setVerification(false);
    setCadrage((c) => c + 1);
  };

  const valider = () => {
    appliquer({ ...projet, statut: "valide" });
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

  /** La barre d'outils de dessin (verticale ou horizontale) */
  const barreOutils = (horizontale: boolean) => (
    <nav className={`outils${horizontale ? " horizontale" : ""}`} aria-label="Outils de dessin">
      {OUTILS.map((o) => (
        <button
          key={o.id}
          type="button"
          className={outil === o.id && onglet === "plan" && !aPoser ? "actif" : ""}
          disabled={lectureSeule}
          onClick={() => {
            setOutil(o.id);
            setAPoser(null);
            setOnglet("plan");
          }}
          title={`${o.nom} (${o.touche})`}
          data-outil={o.id}
        >
          {Icone[o.id]()}
          <span>{o.nom}</span>
        </button>
      ))}
    </nav>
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
          <button type="button" className="icone" onClick={annuler} disabled={!h.passe.length} title="Annuler (Ctrl+Z)" aria-label="Annuler">
            <Icone.annuler />
          </button>
          <button type="button" className="icone" onClick={retablir} disabled={!h.futur.length} title="Rétablir (Ctrl+Y)" aria-label="Rétablir">
            <Icone.retablir />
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
          <Link href="/personnaliser" className="icone" title="Personnaliser mon espace (thème, couleurs, disposition)" aria-label="Personnaliser mon espace" data-testid="lien-personnaliser">
            <Icone.reglages />
          </Link>
          {lectureSeule ? (
            <button type="button" className="bouton" onClick={() => appliquer({ ...projet, statut: "brouillon" })}>
              Reprendre la modification
            </button>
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
            <strong>Mode vérification :</strong> plan proposé par l&apos;IA. Vérifiez-le, puis modifiez à la main (outils à gauche) ou
            redemandez à l&apos;IA (à droite).
          </span>
          <span className="bandeau-actions">
            <button type="button" className="bouton" onClick={() => { annuler(); setVerification(false); }}>
              Refuser la proposition
            </button>
            <button type="button" className="bouton principal" onClick={() => setVerification(false)}>
              J&apos;ai vérifié
            </button>
          </span>
        </div>
      )}

      <div className={`corps${prefs.proprietes === "gauche" ? " proprietes-gauche" : ""}`}>
        {/* ===================== Outils (à gauche, si choisi) ===================== */}
        {mode === "dessin" && prefs.barreOutils === "gauche" && <aside className="cote-outils">{barreOutils(false)}</aside>}

        {/* ===================== Bibliothèque (ou conception par l'IA) ===================== */}
        {mode === "ia" ? (
          <aside className="colonne-biblio large">
            <ConceptionIA etat={etatIA} onEnvoyer={(t) => demanderIA("concevoir", t)} />
          </aside>
        ) : prefs.biblioRepliee ? (
          <aside className="colonne-biblio replie">
            <button type="button" className="bouton-replier" onClick={() => modifierPrefs({ biblioRepliee: false })} title="Ouvrir la bibliothèque" aria-label="Ouvrir la bibliothèque">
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
              <button type="button" className="bouton-replier" onClick={() => modifierPrefs({ biblioRepliee: true })} title="Replier la bibliothèque" aria-label="Replier la bibliothèque">
                <Icone.replier />
              </button>
            </div>
            <Bibliotheque
              genre={genreBiblio}
              onGenre={setGenreBiblio}
              actifs={[aPoser ?? "", ...(outil === "mur" ? [typesOutils.mur] : outil === "porte" ? [typesOutils.porte] : outil === "fenetre" ? [typesOutils.fenetre] : [])]}
              desactive={lectureSeule}
              onChoisir={choisirCatalogue}
            />
          </aside>
        )}

        {/* ===================== Zone centrale : les vues ===================== */}
        <main className="centre">
          {mode === "dessin" && prefs.barreOutils === "haut" && barreOutils(true)}
          <nav className="onglets" role="tablist" aria-label="Vues">
            {ONGLETS.map((o) => (
              <button key={o.id} type="button" role="tab" aria-selected={onglet === o.id} className={onglet === o.id ? "actif" : ""} onClick={() => setOnglet(o.id)}>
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
            {onglet === "plan" && (
              <Plan2D
                key={cadrage}
                projet={projet}
                selection={selection}
                outil={outil}
                aimantation={aimantation}
                lectureSeule={lectureSeule}
                ligneCoupe={ligneCoupe}
                onSelection={setSelection}
                onAppliquer={appliquer}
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
              />
            )}
            {onglet === "3d" && (
              <Vue3D key={cadrage} projet={projet} selection={selection} animation={lectureSeule} onSelection={setSelection} fond={prefs.couleurs.fond} />
            )}
            {onglet === "facades" && <VueFacades projet={projet} />}
            {onglet === "coupe" && (
              <VueCoupe
                projet={projet}
                ligne={ligneCoupe}
                onTracer={() => {
                  setMode("dessin");
                  setOutil("coupe");
                  setOnglet("plan");
                }}
              />
            )}
          </div>
        </main>

        {/* ===================== Propriétés ===================== */}
        {prefs.proprietesRepliee ? (
          <aside className="droite replie">
            <button type="button" className="bouton-replier" onClick={() => modifierPrefs({ proprietesRepliee: false })} title="Ouvrir les propriétés" aria-label="Ouvrir les propriétés">
              <Icone.replier sens="ouvrir" />
            </button>
            <button type="button" className="etiquette-verticale" onClick={() => modifierPrefs({ proprietesRepliee: false })}>
              Propriétés
            </button>
          </aside>
        ) : (
          <aside className="droite">
            <div className="entete-panneau">
              <span />
              <button type="button" className="bouton-replier" onClick={() => modifierPrefs({ proprietesRepliee: true })} title="Replier les propriétés" aria-label="Replier les propriétés">
                <Icone.replier />
              </button>
            </div>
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
            {mode === "dessin" && !lectureSeule && (
              <DemandeIA etat={etatIA} selectionTexte={selectionTexte} onEnvoyer={(t) => demanderIA("modifier", t)} />
            )}
          </aside>
        )}
      </div>

      {/* ===================== Barre du bas ===================== */}
      <footer className="barre-bas">
        <span className="coord">{curseur ? `x ${formatM(curseur.x)} m · y ${formatM(curseur.y)} m` : "—"}</span>
        <label className="bascule">
          <input type="checkbox" checked={aimantation} onChange={(e) => setAimantation(e.target.checked)} />
          <Icone.aimant /> Aimantation (trame {formatM(prefs.pasGrille * 100, 0)} cm)
        </label>
        <span className={`sauvegarde ${sauvegarde}`} data-testid="sauvegarde">
          {sauvegarde === "ok" ? "✓ Enregistré dans ce navigateur" : sauvegarde === "attente" ? "Enregistrement…" : "⚠ Sauvegarde impossible (navigation privée ?)"}
        </span>
        <span className="ia-etat">
          IA : {etatIA.configure === null ? "…" : etatIA.configure ? "prête" : "non configurée"}
        </span>
      </footer>
    </div>
  );
}
