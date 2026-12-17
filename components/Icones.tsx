/**
 * Icones.tsx — petites icônes dessinées à la main (SVG), sans bibliothèque externe
 */

const base = {
  width: 20,
  height: 20,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

export const Icone = {
  selection: () => (
    <svg {...base}>
      <path d="M5 3l13 8-6 1.5L9 19z" />
    </svg>
  ),
  deplacer: () => (
    <svg {...base}>
      <path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" />
    </svg>
  ),
  mur: () => (
    <svg {...base}>
      <rect x="3" y="9" width="18" height="6" fill="currentColor" fillOpacity=".25" />
      <path d="M3 9h18v6H3z" />
    </svg>
  ),
  porte: () => (
    <svg {...base}>
      <path d="M3 20h5M16 20h5M8 20V8" />
      <path d="M8 8a12 12 0 0 1 12 12" strokeDasharray="2 2" />
    </svg>
  ),
  fenetre: () => (
    <svg {...base}>
      <path d="M2 10h20v4H2z" />
      <path d="M2 12h20" />
    </svg>
  ),
  piece: () => (
    <svg {...base}>
      <path d="M4 5h11l5 5v9H4z" fill="currentColor" fillOpacity=".15" />
    </svg>
  ),
  coupe: () => (
    <svg {...base}>
      <path d="M3 12h18" strokeDasharray="5 2 1 2" />
      <path d="M5 12V6M19 12V6M5 6l-2 2M19 6l2 2" />
    </svg>
  ),
  supprimer: () => (
    <svg {...base}>
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
    </svg>
  ),
  annuler: () => (
    <svg {...base}>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
    </svg>
  ),
  retablir: () => (
    <svg {...base}>
      <path d="M15 14l5-5-5-5" />
      <path d="M20 9H10a6 6 0 0 0 0 12h3" />
    </svg>
  ),
  telecharger: () => (
    <svg {...base}>
      <path d="M12 3v12M7 10l5 5 5-5M4 20h16" />
    </svg>
  ),
  valider: () => (
    <svg {...base}>
      <path d="M4 12l5 5L20 6" />
    </svg>
  ),
  aimant: () => (
    <svg {...base}>
      <path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z" />
    </svg>
  ),
  bibliotheque: () => (
    <svg {...base}>
      <path d="M4 4h4v16H4zM10 4h4v16h-4zM16 5l3.5-1 3 15-3.5 1z" />
    </svg>
  ),
  reglages: () => (
    <svg {...base}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" />
    </svg>
  ),
  /** Flèche « replier » (vers la gauche) ou « ouvrir » (vers la droite) */
  replier: ({ sens = "replier" }: { sens?: "replier" | "ouvrir" } = {}) => (
    <svg {...base} width={16} height={16}>
      <path d={sens === "replier" ? "M14 6l-6 6 6 6" : "M10 6l6 6-6 6"} />
    </svg>
  ),
  ia: () => (
    <svg {...base}>
      <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" />
      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
    </svg>
  ),
};

/** Le logo d'Ossature : une ossature de maison en perspective */
export function Logo() {
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden>
      <rect className="logo-fond" x="1" y="1" width="30" height="30" rx="8" fill="#2563eb" />
      <path className="logo-trait" d="M7 15l9-7 9 7v10H7z" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinejoin="round" />
      <path className="logo-trait" d="M7 15h18M12 25V15M20 25V15" stroke="#ffffff" strokeWidth="1.5" strokeOpacity=".75" />
    </svg>
  );
}
