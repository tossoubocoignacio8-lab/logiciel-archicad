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
import { directionTexte, TEXTE_VENTILATION } from "@/lib/climat";

type Props = {
  rapport: Rapport;
  corrections?: string[]; // corrections faites après la dernière génération IA
  toursIA?: number;
  lectureSeule: boolean;
  onAller: (p: Probleme) => void; // zoom + sélection
  onCorriger: () => void;
  onBasculerSurface?: () => void; // surface demandée : « au total » ↔ « par niveau »
};

const f1 = (v: number) => v.toFixed(1).replace(".", ",");

export default function RapportVerification({ rapport, corrections, toursIA, lectureSeule, onAller, onCorriger, onBasculerSurface }: Props) {
  const S = rapport.surfaces;
  const K = rapport.climat;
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
      {S && S.habitable > 0 && (
        <div className="bilan-surfaces" data-testid="bilan-surfaces">
          <h3>Surfaces</h3>
          {S.cible && (
            <p className="interpretation" data-testid="interpretation-surface">
              Surface demandée : <strong>{S.cible.interpretation}</strong>.
              {S.niveaux.length > 1 && onBasculerSurface && !lectureSeule && (
                <button type="button" className="lien" onClick={onBasculerSurface} data-testid="basculer-surface" title="Régénère le plan avec l'autre interprétation (sans IA)">
                  {S.cible.parNiveau ? "Comprendre « au total »" : "Comprendre « par niveau »"}
                </button>
              )}
            </p>
          )}
          <table className="tableau-surfaces">
            <tbody>
              {S.niveaux.length > 1 &&
                S.niveaux.map((n) => (
                  <tr key={n.id}>
                    <td>{n.nom}</td>
                    <td>{f1(n.habitable)} m²</td>
                  </tr>
                ))}
              <tr className="total">
                <td>Surface habitable{S.niveaux.length > 1 ? " totale" : ""}</td>
                <td data-testid="surface-habitable">{f1(S.habitable)} m²</td>
              </tr>
              {S.cible && (
                <tr className={S.cible.dansTolerance ? "ok" : "ko"}>
                  <td>Écart à la demande ({f1(S.cible.attendu)} m²)</td>
                  <td data-testid="ecart-surface">
                    {S.cible.ecart > 0 ? "+" : ""}
                    {f1(S.cible.ecart)} % {S.cible.dansTolerance ? "✓" : "⚠"}
                  </td>
                </tr>
              )}
              <tr className={S.partCirculations <= S.circulationsMax ? "ok" : "moyen"}>
                <td>Circulations (couloirs, paliers)</td>
                <td data-testid="part-circulations">
                  {f1(S.circulations)} m² · {f1(S.partCirculations)} %
                </td>
              </tr>
            </tbody>
          </table>
          <p className="astuce">Mesurée entre les faces des murs, sans les escaliers. Tolérance : −{S.cible?.toleranceMoins ?? 5} % à +{S.cible?.tolerancePlus ?? 10} %.</p>
        </div>
      )}
      {K && (
        <div className="bilan-climat" data-testid="bilan-climat">
          <h3>Confort climatique</h3>
          <p className={`score-climat ${K.score >= 70 ? "ok" : K.score >= 50 ? "moyen" : "ko"}`}>
            <strong data-testid="score-climat">{K.score}</strong>/100 · {K.appreciation}
            <span className="astuce"> — {K.ville.nom}, climat chaud et humide, vents dominants du {directionTexte(K.ventsDominants)} (à vérifier)</span>
          </p>
          <table className="tableau-surfaces">
            <tbody>
              {K.parties.map((p) => (
                <tr key={p.nom} className={p.points >= p.max * 0.75 ? "ok" : p.points >= p.max * 0.5 ? "moyen" : "ko"} title={p.explication}>
                  <td>{p.nom}</td>
                  <td>
                    {Math.round(p.points)}/{p.max}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="explications-climat">
            {K.parties.map((p) => (
              <li key={p.nom}>
                <strong>{p.nom} :</strong> {p.explication}
              </li>
            ))}
          </ul>
          {K.ventilation.length > 0 && (
            <>
              <h4>Ventilation traversante</h4>
              <table className="tableau-surfaces" data-testid="ventilation-pieces">
                <tbody>
                  {K.ventilation.map((v) => (
                    <tr key={v.piece.id} className={v.traversante ? "ok" : "ko"}>
                      <td>{v.piece.nom}</td>
                      <td title={TEXTE_VENTILATION[v.niveau]}>{v.traversante ? "oui" : "non"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {K.conseils.length > 0 && (
            <>
              <h4>Conseils d&apos;amélioration</h4>
              <ul data-testid="conseils-climat">
                {K.conseils.slice(0, 8).map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </>
          )}
        </div>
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
