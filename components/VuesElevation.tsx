"use client";
/**
 * VuesElevation.tsx — FAÇADES et COUPE (dessins SVG générés depuis le modèle)
 */

import { useMemo } from "react";
import type { Point, Projet } from "@/lib/modele/schema";
import { calculerCoupe, calculerFacade, reperesNiveaux, type Elevation, type Orientation } from "@/lib/vues/elevations";

/** Dessine une élévation (liste de rectangles) dans un SVG qui s'adapte à la place */
function DessinElevation({ elevation, titre, niveaux }: { elevation: Elevation; titre: string; niveaux: Projet["niveaux"] }) {
  const { rectangles, xmin, xmax, zmin, zmax } = elevation;
  // taille du texte proportionnelle au dessin, et marge à droite pour les cotes de niveau
  const texte = Math.min(0.45, Math.max(0.16, Math.max(xmax - xmin, zmax - zmin) / 40));
  const marge = 1;
  const margeDroite = 1 + texte * 9; // place pour « +5,92 Terrasse »
  const largeur = xmax - xmin + marge + margeDroite;
  const hauteur = zmax - zmin + 2 * marge;
  const x0 = xmin - marge;
  const y0 = -(zmax + marge);
  const trait = Math.max(largeur, hauteur) / 500; // épaisseur de trait proportionnelle

  return (
    <figure className="elevation">
      <figcaption>{titre}</figcaption>
      <svg viewBox={`${x0} ${y0} ${largeur} ${hauteur}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={titre}>
        <defs>
          <pattern id="hachures" width={0.15} height={0.15} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={0.15} height={0.15} fill="#2f3439" />
            <line x1={0} y1={0} x2={0} y2={0.15} stroke="#6b747c" strokeWidth={0.03} />
          </pattern>
        </defs>
        {/* le sol */}
        <line x1={x0} y1={0} x2={x0 + largeur} y2={0} stroke="#7b8a5e" strokeWidth={trait * 2} />
        <rect x={x0} y={0.2} width={largeur} height={marge} fill="#eef2e6" />
        {rectangles.map((r, i) => (
          <g key={i} opacity={r.opacite ?? 1}>
            <rect
              x={r.x1}
              y={-r.z2}
              width={Math.max(r.x2 - r.x1, 0.001)}
              height={Math.max(r.z2 - r.z1, 0.001)}
              fill={r.hachures ? "url(#hachures)" : r.remplissage}
              stroke={r.contour}
              strokeWidth={trait}
            />
            {r.details?.map(([x1, z1, x2, z2], j) => (
              <line key={j} x1={x1} y1={-z1} x2={x2} y2={-z2} stroke={r.contour} strokeWidth={trait * 0.8} />
            ))}
          </g>
        ))}
        {/* cotes de niveau : sol fini de chaque niveau, puis haut du bâtiment */}
        {reperesNiveaux({ niveaux }, elevation).map(({ z, texte: t, nom }) => (
          <g key={z} data-repere-niveau={t}>
            <line x1={xmax + 0.15} y1={-z} x2={xmax + 0.15 + texte * 1.5} y2={-z} stroke="#c2410c" strokeWidth={trait} />
            <text x={xmax + 0.25 + texte * 1.5} y={-z + texte * 0.35} fontSize={texte} fill="#c2410c">
              {t}
              {nom ? <tspan fontSize={texte * 0.75}> {nom}</tspan> : null}
            </text>
          </g>
        ))}
      </svg>
    </figure>
  );
}

/** Les 4 façades, dans une grille */
export function VueFacades({ projet }: { projet: Projet }) {
  const orientations: { o: Orientation; titre: string }[] = [
    { o: "sud", titre: "Façade sud" },
    { o: "nord", titre: "Façade nord" },
    { o: "est", titre: "Façade est" },
    { o: "ouest", titre: "Façade ouest" },
  ];
  const facades = useMemo(() => orientations.map(({ o, titre }) => ({ titre, e: calculerFacade(projet, o) })), [projet]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!projet.murs.length) return <div className="vide">Aucun mur : dessinez d&apos;abord le plan pour voir les façades.</div>;
  return (
    <div className="grille-facades" data-testid="facades">
      {facades.map(({ titre, e }) => (
        <DessinElevation key={titre} elevation={e} titre={titre} niveaux={projet.niveaux} />
      ))}
    </div>
  );
}

/** La coupe selon la ligne tracée sur le plan */
export function VueCoupe({
  projet,
  ligne,
  onTracer,
}: {
  projet: Projet;
  ligne: [Point, Point] | null;
  onTracer: () => void;
}) {
  const coupe = useMemo(() => (ligne ? calculerCoupe(projet, ligne[0], ligne[1]) : null), [projet, ligne]);
  if (!ligne || !coupe) {
    return (
      <div className="vide">
        <p>Aucune ligne de coupe.</p>
        <button type="button" className="bouton principal" onClick={onTracer}>
          Tracer une coupe sur le plan
        </button>
      </div>
    );
  }
  return (
    <div className="une-elevation" data-testid="coupe">
      <DessinElevation elevation={coupe} titre="Coupe AA'" niveaux={projet.niveaux} />
      <button type="button" className="bouton" onClick={onTracer}>
        Tracer une autre coupe
      </button>
    </div>
  );
}
