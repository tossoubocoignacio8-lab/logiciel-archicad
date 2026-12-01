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
 */

import dynamic from "next/dynamic";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { verifierProjet, type Point, type Projet, type Selection } from "@/lib/modele/schema";
import { projetExemple, projetVide, supprimer } from "@/lib/modele/operations";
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

export default function Editeur() {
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

  // --- Actions sur le projet
  const appliquer = useCallback((p: Projet, historique = true) => envoyer({ type: "appliquer", projet: p, historique }), []);
  const debutGeste = useCallback(() => envoyer({ type: "geste" }), []);
  const annuler = useCallback(() => envoyer({ type: "annuler" }), []);
  const retablir = useCallback(() => envoyer({ type: "retablir" }), []);

  // --- Chargement du projet sauvegardé (une fois, au démarrage)
  useEffect(() => {
    const local = chargerProjetLocal();
    if (local) envoyer({ type: "remplacer", projet: local });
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
      } else if ((e.key === "Delete" || e.key === "Backspace") && selection && !lectureSeule) {
        e.preventDefault();
        appliquer(supprimer(projet, selection.famille, selection.id));
        setSelection(null);
      } else if (!ctrl && !e.altKey && mode === "dessin" && !lectureSeule) {
        const o = OUTILS.find((x) => x.touche === e.key.toUpperCase());
        if (o) {
          setOutil(o.id);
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
      appliquer({ ...verif.projet, statut: "brouillon" });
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
      appliquer(verif.projet);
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
    const noms = { murs: "mur", portes: "porte", fenetres: "fenêtre", dalles: "dalle", pieces: "pièce" } as const;
    const piece = selection.famille === "pieces" ? projet.pieces.find((p) => p.id === selection.id) : null;
    return piece ? `pièce « ${piece.nom} »` : `${noms[selection.famille]} (${selection.id})`;
  })();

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

      <div className="corps">
        {/* ===================== Colonne de gauche ===================== */}
        <aside className={`gauche ${mode === "ia" ? "large" : ""}`}>
          {mode === "ia" ? (
            <ConceptionIA etat={etatIA} onEnvoyer={(t) => demanderIA("concevoir", t)} />
          ) : (
            <nav className="outils" aria-label="Outils de dessin">
              {OUTILS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  className={outil === o.id && onglet === "plan" ? "actif" : ""}
                  disabled={lectureSeule}
                  onClick={() => {
                    setOutil(o.id);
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
          )}
        </aside>

        {/* ===================== Zone centrale : les vues ===================== */}
        <main className="centre">
          <nav className="onglets" role="tablist" aria-label="Vues">
            {ONGLETS.map((o) => (
              <button key={o.id} type="button" role="tab" aria-selected={onglet === o.id} className={onglet === o.id ? "actif" : ""} onClick={() => setOnglet(o.id)}>
                {o.nom}
              </button>
            ))}
          </nav>
          <div className="vue">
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
              />
            )}
            {onglet === "3d" && <Vue3D key={cadrage} projet={projet} selection={selection} animation={lectureSeule} onSelection={setSelection} />}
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

        {/* ===================== Colonne de droite ===================== */}
        <aside className="droite">
          <PanneauProprietes
            projet={projet}
            selection={selection}
            lectureSeule={lectureSeule}
            onAppliquer={(p) => appliquer(p)}
            onSelection={setSelection}
            onNouveau={nouveau}
          />
          {mode === "dessin" && !lectureSeule && (
            <DemandeIA etat={etatIA} selectionTexte={selectionTexte} onEnvoyer={(t) => demanderIA("modifier", t)} />
          )}
        </aside>
      </div>

      {/* ===================== Barre du bas ===================== */}
      <footer className="barre-bas">
        <span className="coord">{curseur ? `x ${formatM(curseur.x)} m · y ${formatM(curseur.y)} m` : "—"}</span>
        <label className="bascule">
          <input type="checkbox" checked={aimantation} onChange={(e) => setAimantation(e.target.checked)} />
          <Icone.aimant /> Aimantation (trame 10 cm)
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
