"use client";
/**
 * RapportVerification.tsx — LE « RAPPORT DE VÉRIFICATION » DU PLAN
 * ================================================================
 * ✓ contrôles réussis, ⚠ points à revoir (cliquer = zoomer dessus sur le plan),
 * corrections faites automatiquement après l'IA, bouton « Corriger automatiquement ».
 */

import { useState } from "react";
import type { Point } from "@/lib/modele/schema";
import type { Probleme, Rapport } from "@/lib/verification";

type Props = {
  rapport: Rapport;
  corrections?: string[]; // corrections faites après la dernière génération IA
  toursIA?: number;
  lectureSeule: boolean;
  onAller: (p: Probleme) => void; // zoom + sélection
  onCorriger: () => void;
};

export default function RapportVerification({ rapport, corrections, toursIA, lectureSeule, onAller, onCorriger }: Props) {
  const [voirCorrections, setVoirCorrections] = useState(false);
  const erreurs = rapport.problemes.filter((p) => p.gravite === "erreur");
  const avertissements = rapport.problemes.filter((p) => p.gravite === "avertissement");
  return (
    <div className="panneau-contenu rapport" data-testid="rapport-verification">
      <h2>Rapport de vérification</h2>
      <p className={`resume-rapport ${rapport.nbErreurs ? "ko" : "ok"}`} data-testid="resume-rapport">
        {rapport.nbErreurs === 0
          ? rapport.nbAvertissements
            ? `✓ Aucune erreur · ${rapport.nbAvertissements} conseil${rapport.nbAvertissements > 1 ? "s" : ""}`
            : "✓ Tous les contrôles sont réussis"
          : `⚠ ${rapport.nbErreurs} erreur${rapport.nbErreurs > 1 ? "s" : ""} à corriger${rapport.nbAvertissements ? ` · ${rapport.nbAvertissements} conseil${rapport.nbAvertissements > 1 ? "s" : ""}` : ""}`}
      </p>
      {corrections && (
        <div className="corrections-ia">
          <button type="button" className="lien" onClick={() => setVoirCorrections((v) => !v)} aria-expanded={voirCorrections}>
            Après l&apos;IA : {corrections.length} correction{corrections.length > 1 ? "s" : ""} automatique{corrections.length > 1 ? "s" : ""}
            {toursIA ? `, ${toursIA} tour${toursIA > 1 ? "s" : ""} de correction par l'IA` : ""} {voirCorrections ? "▴" : "▾"}
          </button>
          {voirCorrections && (
            <ul data-testid="liste-corrections">
              {corrections.length ? corrections.map((c, i) => <li key={i}>{c}</li>) : <li>Aucune : le plan de l&apos;IA était déjà correct.</li>}
            </ul>
          )}
        </div>
      )}
      {[...erreurs, ...avertissements].length > 0 && (
        <ul className="problemes">
          {[...erreurs, ...avertissements].map((p, i) => (
            <li key={i}>
              <button type="button" className={`probleme ${p.gravite}`} onClick={() => onAller(p)} title="Voir sur le plan" data-testid="probleme">
                <span aria-hidden>{p.gravite === "erreur" ? "⚠" : "ℹ"}</span> {p.message}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!lectureSeule && rapport.nbErreurs > 0 && (
        <button type="button" className="bouton principal" onClick={onCorriger} data-testid="corriger-auto">
          Corriger automatiquement
        </button>
      )}
      <h3>Contrôles</h3>
      <ul className="controles">
        {rapport.controles.map((c) => (
          <li key={c.code} className={c.erreurs ? "ko" : c.avertissements ? "moyen" : "ok"}>
            <span aria-hidden>{c.erreurs ? "⚠" : c.avertissements ? "ℹ" : "✓"}</span> {c.libelle}
            {c.erreurs + c.avertissements > 0 && <em> ({c.erreurs + c.avertissements})</em>}
          </li>
        ))}
      </ul>
      <p className="astuce">Les erreurs sont aussi entourées en rouge sur le plan : survolez-les pour lire l&apos;explication.</p>
    </div>
  );
}

/** Point du plan où zoomer pour un problème */
export function pointDuProbleme(p: Probleme): Point | null {
  return p.point ?? null;
}
