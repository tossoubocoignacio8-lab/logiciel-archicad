"use client";
/**
 * PanneauHistorique.tsx — LA LISTE DES ACTIONS (« Mur ajouté », « Porte déplacée »...)
 * Cliquer une ligne ramène le projet à cet état ; on peut revenir en avant
 * tant qu'on n'a rien modifié.
 */

import { useEffect, useMemo, useRef } from "react";
import { groupesPrix, libellesHistorique, LIMITE_HISTORIQUE, type Historique } from "@/lib/historique";

export default function PanneauHistorique({ historique, onAller }: { historique: Historique; onAller: (i: number) => void }) {
  const libelles = useMemo(() => libellesHistorique(historique), [historique]);
  const bordereau = useMemo(() => groupesPrix(historique.prix), [historique.prix]);
  const actif = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    actif.current?.scrollIntoView({ block: "nearest" });
  }, [historique.index]);
  return (
    <div className="panneau-contenu historique" data-testid="historique">
      <h2>Historique</h2>
      <p className="astuce">
        Cliquez une ligne pour revenir à cet état (Ctrl+Z / Ctrl+Y). {LIMITE_HISTORIQUE} étapes de dessin au plus.
      </p>
      <ol>
        {libelles.map((l, i) => (
          <li key={i}>
            <button
              type="button"
              ref={i === historique.index ? actif : undefined}
              className={i === historique.index ? "actif" : i > historique.index ? "futur" : ""}
              onClick={() => onAller(i)}
              data-testid="etape-historique"
            >
              <span className="num">{i + 1}</span> {l}
            </button>
          </li>
        ))}
      </ol>
      {bordereau.length > 0 && (
        <>
          <h3>Bordereau des prix</h3>
          <p className="astuce">Hors de l&apos;historique du plan : Ctrl+Z ne les annule pas. Bouton « Annuler la dernière modification de prix » dans l&apos;onglet Dossier.</p>
          <ol className="historique-prix" data-testid="historique-prix">
            {bordereau.map((g, i) => (
              <li key={i} data-testid="etape-bordereau" title={`${g.modifications} saisie(s), ${new Date(g.debut).toLocaleTimeString("fr-FR")} → ${new Date(g.fin).toLocaleTimeString("fr-FR")}`}>
                {g.libelle}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
