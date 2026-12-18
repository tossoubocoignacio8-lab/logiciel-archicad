"use client";
/**
 * PanneauIA.tsx — les zones de saisie pour parler au moteur IA
 *   - <ConceptionIA>  : mode « L'IA conçoit » (grand champ + exemples)
 *   - <DemandeIA>     : bouton « Demander à l'IA » dans le mode « Je dessine »
 */

import { useEffect, useState } from "react";

export type EtatIA = {
  enCours: boolean;
  erreur: string | null;
  message: string | null; // explication renvoyée par l'IA
  configure: boolean | null; // null = on ne sait pas encore
  fournisseur: string;
  source?: string | null; // l'IA qui a produit la dernière réponse (affichée discrètement)
};

const EXEMPLES = [
  "Maison de plain-pied de 120 m², 3 chambres, salon ouvert sur la cuisine, 2 salles d'eau, un cellier.",
  "Petit studio de 30 m² avec une kitchenette, une salle d'eau et une grande baie vitrée au sud.",
  "Maison de 90 m² en L : 2 chambres au nord, séjour-cuisine traversant, une salle de bain et un WC séparé.",
];

/** Compte les secondes pendant que l'IA travaille */
function useChrono(actif: boolean) {
  const [s, setS] = useState(0);
  useEffect(() => {
    if (!actif) return setS(0);
    const debut = Date.now();
    const id = setInterval(() => setS(Math.floor((Date.now() - debut) / 1000)), 500);
    return () => clearInterval(id);
  }, [actif]);
  return s;
}

function Statut({ etat }: { etat: EtatIA }) {
  const secondes = useChrono(etat.enCours);
  return (
    <>
      {etat.configure === false && (
        <p className="alerte">
          Aucune IA n&apos;est configurée sur ce serveur. « L&apos;IA conçoit » dessine quand même le plan à partir de votre texte (sans IA), et le
          mode « Je dessine » fonctionne normalement.
        </p>
      )}
      {etat.enCours && (
        <p className="attente" role="status">
          <span className="rouage" aria-hidden /> L&apos;IA travaille… {secondes} s
          {secondes > 15 && <em> (si une IA est saturée, la suivante prend le relais : cela peut prendre une minute ou deux)</em>}
        </p>
      )}
      {etat.erreur && (
        <p className="alerte" role="alert" data-testid="erreur-ia">
          {etat.erreur}
        </p>
      )}
      {etat.message && !etat.erreur && !etat.enCours && (
        <p className="succes" data-testid="message-ia">
          {etat.message}
          {etat.source && (
            <span className="source-ia" data-testid="source-ia">
              {" "}
              — {etat.source}
            </span>
          )}
        </p>
      )}
    </>
  );
}

export function ConceptionIA({ etat, onEnvoyer }: { etat: EtatIA; onEnvoyer: (texte: string) => void }) {
  const [texte, setTexte] = useState("");
  return (
    <div className="conception-ia" data-testid="conception-ia">
      <h2>L&apos;IA conçoit</h2>
      <p className="astuce">
        Décrivez votre projet en français : surface, nombre de chambres, pièces souhaitées, orientation… L&apos;IA dessine le
        plan complet, puis vous le vérifiez et l&apos;ajustez.
      </p>
      <textarea
        value={texte}
        onChange={(e) => setTexte(e.target.value)}
        rows={7}
        maxLength={2000}
        placeholder="Ex. : maison de plain-pied de 120 m², 3 chambres, salon ouvert sur la cuisine, 2 salles d'eau"
        disabled={etat.enCours}
        aria-label="Description du projet"
      />
      <button
        type="button"
        className="bouton principal large"
        disabled={etat.enCours || texte.trim().length < 3}
        onClick={() => onEnvoyer(texte)}
      >
        {etat.enCours ? "Conception en cours…" : "Concevoir le plan"}
      </button>
      <Statut etat={etat} />
      <div className="exemples">
        <span>Exemples :</span>
        {EXEMPLES.map((ex) => (
          <button type="button" key={ex} className="exemple" disabled={etat.enCours} onClick={() => setTexte(ex)}>
            {ex}
          </button>
        ))}
      </div>
      <p className="note">IA disponibles : {etat.fournisseur || "…"} (relais automatique). Le plan actuel sera remplacé (Ctrl+Z pour revenir en arrière).</p>
    </div>
  );
}

export function DemandeIA({
  etat,
  selectionTexte,
  onEnvoyer,
}: {
  etat: EtatIA;
  selectionTexte: string | null;
  onEnvoyer: (texte: string) => void;
}) {
  const [texte, setTexte] = useState("");
  const envoyer = () => {
    if (texte.trim().length >= 3 && !etat.enCours) onEnvoyer(texte);
  };
  return (
    <div className="demande-ia" data-testid="demande-ia">
      <h3>Demander à l&apos;IA</h3>
      <textarea
        value={texte}
        onChange={(e) => setTexte(e.target.value)}
        rows={3}
        maxLength={2000}
        placeholder="Ex. : ajoute une fenêtre dans la chambre, agrandis le salon de 2 m…"
        disabled={etat.enCours}
        aria-label="Demande à l'IA sur le plan en cours"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) envoyer();
        }}
      />
      {selectionTexte && <p className="note">Élément sélectionné transmis à l&apos;IA : {selectionTexte}</p>}
      <button type="button" className="bouton principal large" disabled={etat.enCours || texte.trim().length < 3} onClick={envoyer}>
        {etat.enCours ? "L'IA modifie le plan…" : "Demander à l'IA"}
      </button>
      <Statut etat={etat} />
    </div>
  );
}
