"use client";
/**
 * PanneauHistorique.tsx — LA LISTE DES ACTIONS (« Mur ajouté », « Porte déplacée »...)
 * Cliquer une ligne ramène le projet à cet état ; on peut revenir en avant
 * tant qu'on n'a rien modifié.
 */

import { useEffect, useMemo, useRef } from "react";
import { libellesHistorique, LIMITE_HISTORIQUE, type Historique } from "@/lib/historique";

export default function PanneauHistorique({ historique, onAller }: { historique: Historique; onAller: (i: number) => void }) {
  const libelles = useMemo(() => libellesHistorique(historique), [historique]);
  const actif = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    actif.current?.scrollIntoView({ block: "nearest" });
  }, [historique.index]);
  return (
    <div className="panneau-contenu historique" data-testid="historique">
      <h2>Historique</h2>
      <p className="astuce">
        Cliquez une ligne pour revenir à cet état (Ctrl+Z / Ctrl+Y). {LIMITE_HISTORIQUE} étapes au plus.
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
    </div>
  );
}
