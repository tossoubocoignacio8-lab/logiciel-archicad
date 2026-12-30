"use client";
/**
 * BarreOutils.tsx — LA BARRE D'OUTILS COMPACTE (icônes seules)
 * ============================================================
 *
 * Une colonne fine (ou une ligne, selon « Personnaliser mon espace ») d'icônes :
 *   - au survol : une info-bulle avec le nom de l'outil et son raccourci ;
 *   - un petit triangle en bas à droite = un GROUPE : appui long (ou clic droit)
 *     ouvre ses variantes (ex. Porte → battante, coulissante, double...) ;
 *   - l'outil actif est surligné avec la couleur d'accent du thème.
 */

import { useEffect, useRef, useState } from "react";
import { objetCatalogue, typeFenetre, typeMur, typePorte } from "@/lib/catalogue";
import { Icone } from "./Icones";
import type { Outil } from "./Plan2D";

/** Tous les outils, avec leur raccourci clavier et leur info-bulle (aide) */
export const OUTILS: { id: Outil; nom: string; touche: string; aide?: string }[] = [
  { id: "selection", nom: "Sélection", touche: "V" },
  { id: "deplacer", nom: "Déplacer", touche: "M" },
  { id: "mur", nom: "Mur", touche: "W" },
  { id: "porte", nom: "Porte", touche: "D" },
  { id: "fenetre", nom: "Fenêtre", touche: "F" },
  { id: "piece", nom: "Pièce", touche: "R" },
  { id: "mobilier", nom: "Mobilier", touche: "B" },
  { id: "cotation", nom: "Cotation", touche: "Q" },
  { id: "texte", nom: "Texte", touche: "T" },
  { id: "main", nom: "Main (ou maintenir Espace)", touche: "H" },
  { id: "zoom", nom: "Zoom (Alt+clic : arrière)", touche: "Z" },
  { id: "ligne-coupe", nom: "Ligne de coupe", touche: "S", aide: "Tracer une ligne de coupe" },
  { id: "couper", nom: "Couper", touche: "C", aide: "Couper un mur en deux" },
  { id: "gomme", nom: "Gomme (cliquer ou glisser pour effacer)", touche: "E" },
];
const infoOutil = (id: Outil) => OUTILS.find((o) => o.id === id)!;

/** Variantes proposées dans les groupes (identifiants du catalogue) */
export const VARIANTES = {
  mur: ["mur-parpaing-20-enduit", "mur-parpaing-15-enduit", "mur-btc-enduit", "mur-brique-enduit", "mur-pierre", "cloison-platre-72", "cloison-parpaing-10"],
  porte: ["porte-battante-83", "porte-coulissante-83", "porte-double-battant-140", "porte-galandage-83", "porte-entree-pleine-90", "porte-fenetre-2v-140", "porte-garage-sectionnelle-240"],
  fenetre: ["fenetre-battante-2v-120", "fenetre-battante-2v-140", "fenetre-battante-2v-120-volets", "fenetre-coulissante-120", "fenetre-nacos-80", "fenetre-battante-1v-60", "baie-vitree-240"],
  mobilier: ["lit-140", "lit-90", "canape-3-places", "fauteuil", "table-4-places", "chaise", "armoire-2-portes", "bureau", "plan-travail-240", "wc", "douche-80"],
} as const;
export type CleVariante = keyof typeof VARIANTES;

type Bouton =
  | { genre: "outils"; outils: Outil[] } // groupe d'outils (Sélection / Déplacer...)
  | { genre: "types"; outil: Outil & CleVariante } // outil avec des variantes du catalogue
  | { genre: "simple"; outil: Outil };

const BOUTONS: (Bouton | "separateur")[] = [
  { genre: "outils", outils: ["selection", "deplacer"] },
  "separateur",
  { genre: "types", outil: "mur" },
  { genre: "types", outil: "porte" },
  { genre: "types", outil: "fenetre" },
  { genre: "simple", outil: "piece" },
  { genre: "types", outil: "mobilier" },
  "separateur",
  { genre: "simple", outil: "cotation" },
  { genre: "simple", outil: "texte" },
  { genre: "simple", outil: "ligne-coupe" },
  "separateur",
  { genre: "simple", outil: "couper" },
  { genre: "simple", outil: "gomme" },
  "separateur",
  { genre: "outils", outils: ["main", "zoom"] },
];

const nomVariante = (cle: CleVariante, id: string) =>
  (cle === "mur" ? typeMur(id) : cle === "porte" ? typePorte(id) : cle === "fenetre" ? typeFenetre(id) : objetCatalogue(id))?.nom ?? id;

type Props = {
  outil: Outil | null; // null : aucun outil surligné (ex. élément de la bibliothèque en main)
  variantes: Record<CleVariante, string>;
  horizontale: boolean;
  desactive: boolean;
  onOutil: (o: Outil) => void;
  onVariante: (cle: CleVariante, id: string) => void;
  onBibliotheque: () => void;
};

export default function BarreOutils({ outil, variantes, horizontale, desactive, onOutil, onVariante, onBibliotheque }: Props) {
  const [ouvert, setOuvert] = useState<number | null>(null); // index du groupe dont les variantes sont affichées
  const minuteur = useRef<number | null>(null);
  const appuiLong = useRef(false);
  const racine = useRef<HTMLElement>(null);
  // dernier outil choisi dans chaque groupe d'outils (affiché sur le bouton)
  const [dernier, setDernier] = useState<Record<number, Outil>>({});

  // Fermer le menu des variantes : clic ailleurs ou Échap
  useEffect(() => {
    if (ouvert === null) return;
    const fermer = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !racine.current?.contains(e.target as Node)) setOuvert(null);
    };
    window.addEventListener("pointerdown", fermer);
    window.addEventListener("keydown", fermer);
    return () => {
      window.removeEventListener("pointerdown", fermer);
      window.removeEventListener("keydown", fermer);
    };
  }, [ouvert]);

  const debutAppui = (i: number) => {
    appuiLong.current = false;
    minuteur.current = window.setTimeout(() => {
      appuiLong.current = true;
      setOuvert(i);
    }, 450);
  };
  const finAppui = () => {
    if (minuteur.current) window.clearTimeout(minuteur.current);
    minuteur.current = null;
  };

  return (
    <nav ref={racine} className={`barre-outils${horizontale ? " horizontale" : ""}`} aria-label="Outils de dessin" data-testid="barre-outils">
      {BOUTONS.map((b, i) => {
        if (b === "separateur") return <span key={i} className="separateur" aria-hidden />;
        const outilsDuBouton: Outil[] = b.genre === "outils" ? b.outils : [b.outil];
        const affiche: Outil =
          b.genre === "outils" ? (outil && b.outils.includes(outil) ? outil : dernier[i] ?? b.outils[0]) : b.outil;
        const actif = outil !== null && outilsDuBouton.includes(outil);
        const info = infoOutil(affiche);
        const groupe = b.genre !== "simple";
        const sousTitre = b.genre === "types" ? nomVariante(b.outil, variantes[b.outil]) : null;
        return (
          <div key={i} className="groupe-outil">
            <button
              type="button"
              className={`outil-btn${actif ? " actif" : ""}`}
              disabled={desactive}
              aria-label={`${info.nom} (${info.touche})`}
              aria-pressed={actif}
              aria-haspopup={groupe ? "menu" : undefined}
              data-outil={affiche}
              data-info={`${info.aide ?? info.nom} — ${info.touche}${sousTitre ? `\n${sousTitre}` : ""}${groupe ? "\nAppui long ou clic droit : variantes" : ""}`}
              onPointerDown={() => groupe && debutAppui(i)}
              onPointerUp={finAppui}
              onPointerLeave={finAppui}
              onClick={() => {
                if (appuiLong.current) return; // l'appui long a ouvert le menu
                onOutil(affiche);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (groupe) setOuvert(ouvert === i ? null : i);
              }}
            >
              {Icone[affiche]()}
              {groupe && <span className="triangle" aria-hidden />}
            </button>
            {ouvert === i && (
              <div className="variantes" role="menu">
                {b.genre === "outils" &&
                  b.outils.map((o) => (
                    <button
                      key={o}
                      type="button"
                      role="menuitem"
                      className={o === outil ? "actif" : ""}
                      onClick={() => {
                        setDernier((d) => ({ ...d, [i]: o }));
                        onOutil(o);
                        setOuvert(null);
                      }}
                    >
                      {Icone[o]()} <span>{infoOutil(o).nom}</span> <kbd>{infoOutil(o).touche}</kbd>
                    </button>
                  ))}
                {b.genre === "types" && (
                  <>
                    <div className="variantes-titre">
                      {info.nom} <kbd>{info.touche}</kbd>
                    </div>
                    {VARIANTES[b.outil].map((id) => (
                      <button
                        key={id}
                        type="button"
                        role="menuitem"
                        className={variantes[b.outil] === id ? "actif" : ""}
                        data-variante={id}
                        onClick={() => {
                          onVariante(b.outil, id);
                          onOutil(b.outil);
                          setOuvert(null);
                        }}
                      >
                        <span>{nomVariante(b.outil, id)}</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      role="menuitem"
                      className="lien"
                      onClick={() => {
                        onBibliotheque();
                        setOuvert(null);
                      }}
                    >
                      Plus de choix dans la bibliothèque…
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}
