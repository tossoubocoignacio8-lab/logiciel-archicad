"use client";
/**
 * Bibliotheque.tsx — LE PANNEAU « BIBLIOTHÈQUE »
 * ==============================================
 *
 * Montre tout le catalogue (dossier catalogue/) : mobilier, décoration, types de murs,
 * portes, fenêtres, sols, revêtements muraux et matériaux.
 *   - onglets par genre, puceaux par catégorie, recherche (sans tenir compte des accents) ;
 *   - une vignette dessinée en SVG pour chaque élément (aucune image à télécharger) ;
 *   - on GLISSE une vignette sur le plan pour la poser,
 *     ou on CLIQUE dessus puis sur le plan (pratique sur écran tactile).
 * Pour les murs, portes et fenêtres, un clic choisit aussi le type utilisé par l'outil correspondant.
 */

import { memo, useMemo, useState } from "react";
import {
  BIBLIOTHEQUES,
  couchesDuMur,
  formeMobilier,
  MATERIAUX,
  melanger,
  objetCatalogue,
  rechercher,
  REVETEMENTS_MURAUX,
  SOLS,
  typeFenetre,
  typeMur,
  typePorte,
  type Genre,
} from "@/lib/catalogue";
import { MIME_CATALOGUE } from "./Plan2D";

type Props = {
  genre: Genre;
  onGenre: (g: Genre) => void;
  /** Élément actuellement « en main » ou choisi pour un outil */
  actifs: string[];
  desactive?: boolean;
  onChoisir: (genre: Genre, id: string) => void;
};

export default function Bibliotheque({ genre, onGenre, actifs, desactive, onChoisir }: Props) {
  const [texte, setTexte] = useState("");
  const [categorie, setCategorie] = useState<string | null>(null);

  const biblio = BIBLIOTHEQUES.find((b) => b.genre === genre) ?? BIBLIOTHEQUES[0];
  // Une recherche porte sur TOUS les genres ; sinon on montre le genre choisi
  const resultats = useMemo(() => {
    if (texte.trim()) return BIBLIOTHEQUES.flatMap((b) => rechercher(b.elements, texte).map((e) => ({ ...e, genre: b.genre })));
    return biblio.elements.filter((e) => !categorie || e.categorie === categorie).map((e) => ({ ...e, genre: biblio.genre }));
  }, [texte, biblio, categorie]);
  const categories = useMemo(() => [...new Set(biblio.elements.map((e) => e.categorie))], [biblio]);

  return (
    <div className="bibliotheque" data-testid="bibliotheque">
      <input
        className="recherche"
        type="search"
        placeholder="Rechercher (ex. lit 160, carrelage, persiennes…)"
        value={texte}
        onChange={(e) => setTexte(e.target.value)}
        aria-label="Rechercher dans la bibliothèque"
      />
      {!texte.trim() && (
        <>
          <div className="biblio-genres" role="tablist">
            {BIBLIOTHEQUES.map((b) => (
              <button
                key={b.genre}
                type="button"
                role="tab"
                aria-selected={b.genre === genre}
                className={b.genre === genre ? "actif" : ""}
                onClick={() => {
                  onGenre(b.genre);
                  setCategorie(null);
                }}
              >
                {b.nom}
              </button>
            ))}
          </div>
          {categories.length > 1 && (
            <div className="biblio-cats">
              <button type="button" className={categorie === null ? "actif" : ""} onClick={() => setCategorie(null)}>
                Tout
              </button>
              {categories.map((c) => (
                <button key={c} type="button" className={categorie === c ? "actif" : ""} onClick={() => setCategorie(c)}>
                  {c}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <div className="biblio-grille">
        {resultats.map((e) => (
          <div
            key={e.id}
            className={`vignette${actifs.includes(e.id) ? " actif" : ""}`}
            draggable={!desactive}
            role="button"
            tabIndex={0}
            title={`${e.nom} — ${e.categorie}`}
            data-catalogue={e.id}
            onDragStart={(ev) => {
              ev.dataTransfer.setData(MIME_CATALOGUE, e.id);
              ev.dataTransfer.setData("text/plain", e.id);
              ev.dataTransfer.effectAllowed = "copy";
            }}
            onClick={() => !desactive && onChoisir(e.genre, e.id)}
            onKeyDown={(ev) => (ev.key === "Enter" || ev.key === " ") && !desactive && onChoisir(e.genre, e.id)}
          >
            <Vignette genre={e.genre} id={e.id} />
            <span>{e.nom}</span>
          </div>
        ))}
        {!resultats.length && <p className="biblio-aide">Aucun élément ne correspond à « {texte} ».</p>}
      </div>
      <p className="biblio-aide">
        {desactive
          ? "Projet validé : la bibliothèque est en lecture seule."
          : "Glissez un élément sur le plan, ou cliquez-le puis cliquez sur le plan."}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Vignettes SVG (64 × 52)
// ---------------------------------------------------------------------------

const L = 64;
const H = 52;
const fonce = (c: string, t = 0.35) => melanger(c, "#000000", t);

const Vignette = memo(function Vignette({ genre, id }: { genre: Genre; id: string }) {
  let contenu: React.ReactNode = null;
  if (genre === "mobilier" || genre === "decoration") contenu = <VMeuble id={id} />;
  else if (genre === "murs") contenu = <VMur id={id} />;
  else if (genre === "portes") contenu = <VPorte id={id} />;
  else if (genre === "fenetres") contenu = <VFenetre id={id} />;
  else contenu = <VSurface genre={genre} id={id} />;
  return (
    <svg viewBox={`0 0 ${L} ${H}`} aria-hidden>
      {contenu}
    </svg>
  );
});

/** Meuble vu de dessus : ses solides, du plus bas au plus haut */
function VMeuble({ id }: { id: string }) {
  const o = objetCatalogue(id)!;
  const m = { id: "v", niveauId: "v", catalogueId: id, x: 0, y: 0, rotation: 0 };
  const { solides } = formeMobilier(m);
  const ech = Math.min((L - 10) / o.largeur, (H - 10) / o.profondeur);
  const tri = [...solides].sort((a, b) => a.z + (a.t === "b" ? a.dz : a.h) - (b.z + (b.t === "b" ? b.dz : b.h)));
  return (
    <g transform={`translate(${L / 2} ${H / 2}) scale(${ech} ${-ech})`}>
      {tri.map((s, i) =>
        s.t === "b" ? (
          <rect
            key={i}
            x={s.cx - s.dx / 2}
            y={s.cy - s.dy / 2}
            width={s.dx}
            height={s.dy}
            fill={s.couleur}
            fillOpacity={s.opacite}
            stroke={fonce(s.couleur)}
            strokeWidth={1 / ech}
          />
        ) : (
          <circle key={i} cx={s.cx} cy={s.cy} r={s.r} fill={s.couleur} fillOpacity={s.opacite} stroke={fonce(s.couleur)} strokeWidth={1 / ech} />
        ),
      )}
    </g>
  );
}

/** Coupe d'un mur : une bande par couche */
function VMur({ id }: { id: string }) {
  const t = typeMur(id)!;
  const couches = couchesDuMur({ typeId: id, epaisseur: t.couches.reduce((s, c) => s + c.epaisseur, 0), materiau: "beton" });
  const total = couches.reduce((s, c) => s + c.epaisseur, 0);
  const hTotal = Math.min(40, Math.max(12, total * 110));
  let y = (H - hTotal) / 2;
  return (
    <g>
      {couches.map((c, i) => {
        const h = (c.epaisseur / total) * hTotal;
        const r = (
          <g key={i}>
            <rect x={4} y={y} width={L - 8} height={h} fill={c.couleur} stroke={fonce(c.couleur, 0.4)} strokeWidth={0.6} />
            {c.fonction === "isolant" &&
              Array.from({ length: 9 }, (_, k) => (
                <path key={k} d={`M ${8 + k * 6} ${y + h} l 3 ${-h} l 3 ${h}`} fill="none" stroke={fonce(c.couleur, 0.5)} strokeWidth={0.6} />
              ))}
          </g>
        );
        y += h;
        return r;
      })}
    </g>
  );
}

/** Porte vue de face (élévation simplifiée) */
function VPorte({ id }: { id: string }) {
  const t = typePorte(id)!;
  const ech = Math.min((L - 12) / t.largeur, (H - 6) / t.hauteur);
  const w = t.largeur * ech;
  const h = t.hauteur * ech;
  const x = (L - w) / 2;
  const y = H - 3 - h;
  const cadre = fonce(t.couleur, 0.45);
  const lignes: React.ReactNode[] = [];
  if (t.fonctionnement === "double-battant" || t.fonctionnement === "pliant") {
    const n = t.fonctionnement === "pliant" ? 4 : 2;
    for (let k = 1; k < n; k++) lignes.push(<line key={k} x1={x + (w * k) / n} y1={y} x2={x + (w * k) / n} y2={y + h} stroke={cadre} strokeWidth={0.8} />);
  }
  if (t.fonctionnement === "sectionnelle" || t.fonctionnement === "basculante") {
    const n = t.fonctionnement === "sectionnelle" ? 5 : 1;
    for (let k = 1; k <= n; k++) lignes.push(<line key={`s${k}`} x1={x} y1={y + (h * k) / (n + 1)} x2={x + w} y2={y + (h * k) / (n + 1)} stroke={cadre} strokeWidth={0.8} />);
  }
  const vitre = t.vitrage > 0 && <rect x={x + w * 0.18} y={y + h * 0.1} width={w * 0.64} height={h * Math.min(0.8, t.vitrage)} fill="#bfe0f5" stroke={cadre} strokeWidth={0.6} />;
  const coulisse = t.fonctionnement === "coulissant" || t.fonctionnement === "galandage";
  return (
    <g>
      <line x1={2} y1={H - 3} x2={L - 2} y2={H - 3} stroke="#7a7a7a" strokeWidth={0.8} />
      <rect x={x} y={y} width={w} height={h} fill={t.couleur} stroke={cadre} strokeWidth={1} />
      {vitre}
      {lignes}
      {coulisse && <path d={`M ${x + w * 0.25} ${y + h * 0.5} h ${w * 0.5} m -3 -2.5 l 3 2.5 l -3 2.5`} fill="none" stroke={cadre} strokeWidth={0.9} />}
      {(t.fonctionnement === "battant" || t.fonctionnement === "double-battant") && <circle cx={x + w * 0.85} cy={y + h * 0.52} r={1.2} fill={cadre} />}
    </g>
  );
}

/** Fenêtre vue de face, avec ses volets ou sa grille */
function VFenetre({ id }: { id: string }) {
  const t = typeFenetre(id)!;
  const ech = Math.min((L - (t.protection === "volets" ? 26 : 10)) / t.largeur, (H - 8) / t.hauteur);
  const w = t.largeur * ech;
  const h = t.hauteur * ech;
  const x = (L - w) / 2;
  const y = (H - h) / 2;
  const cadre = fonce(t.couleur, 0.3);
  const lignes: React.ReactNode[] = [];
  for (let k = 1; k < t.vantaux; k++) lignes.push(<line key={k} x1={x + (w * k) / t.vantaux} y1={y} x2={x + (w * k) / t.vantaux} y2={y + h} stroke={cadre} strokeWidth={1.2} />);
  if (t.fonctionnement === "nacos") for (let k = 1; k < 8; k++) lignes.push(<line key={`n${k}`} x1={x} y1={y + (h * k) / 8} x2={x + w} y2={y + (h * k) / 8} stroke={cadre} strokeWidth={0.8} />);
  if (t.fonctionnement === "soufflet") lignes.push(<path key="sf" d={`M ${x} ${y + h} L ${x + w / 2} ${y} L ${x + w} ${y + h}`} fill="none" stroke={cadre} strokeWidth={0.6} strokeDasharray="2 1.5" />);
  if (t.fonctionnement === "oscillo-battant") lignes.push(<path key="ob" d={`M ${x} ${y + h} L ${x + w / 2} ${y} L ${x + w} ${y + h} M ${x + w} ${y} L ${x} ${y + h / 2} L ${x + w} ${y + h}`} fill="none" stroke={cadre} strokeWidth={0.5} strokeDasharray="2 1.5" />);
  const volet = (vx: number) => (
    <g>
      <rect x={vx} y={y} width={w / 2} height={h} fill="#5f8f6a" stroke="#3d5f45" strokeWidth={0.6} />
      {Array.from({ length: 6 }, (_, k) => (
        <line key={k} x1={vx} y1={y + (h * (k + 1)) / 7} x2={vx + w / 2} y2={y + (h * (k + 1)) / 7} stroke="#3d5f45" strokeWidth={0.5} />
      ))}
    </g>
  );
  return (
    <g>
      {t.protection === "volets" && volet(x - w / 2)}
      {t.protection === "volets" && volet(x + w)}
      <rect x={x} y={y} width={w} height={h} fill="#cfe7f7" stroke={cadre} strokeWidth={1.6} />
      {lignes}
      {t.protection === "volet-roulant" && <rect x={x - 1} y={y - 4} width={w + 2} height={4} fill="#9aa3ab" stroke="#6b737a" strokeWidth={0.5} />}
      {t.protection === "grille" &&
        (() => {
          const n = Math.max(3, Math.round(w / 6));
          return Array.from({ length: n }, (_, k) => (
            <line key={k} x1={x + (w * (k + 1)) / (n + 1)} y1={y} x2={x + (w * (k + 1)) / (n + 1)} y2={y + h} stroke="#2b2b2b" strokeWidth={1} />
          ));
        })()}
    </g>
  );
}

/** Échantillon de sol, de revêtement mural ou de matériau */
function VSurface({ genre, id }: { genre: Genre; id: string }) {
  const el = genre === "sols" ? SOLS.find((s) => s.id === id) : genre === "revetements" ? REVETEMENTS_MURAUX.find((r) => r.id === id) : MATERIAUX.find((m) => m.id === id);
  if (!el) return null;
  const c = el.couleur;
  const trait = fonce(c, 0.28);
  const motif = el.motif;
  const format = "format" in el && el.format ? el.format : [0.45, 0.45];
  const lignes: React.ReactNode[] = [];
  if (motif === "carreaux" || motif === "dalles" || motif === "blocs") {
    const pas = motif === "blocs" ? [26, 11] : [Math.max(6, Math.min(26, format[0] * 30)), Math.max(6, Math.min(26, format[1] * 30))];
    for (let yy = 0, r = 0; yy < H; yy += pas[1], r++) {
      lignes.push(<line key={`h${yy}`} x1={0} y1={yy} x2={L} y2={yy} stroke={trait} strokeWidth={0.7} />);
      const dec = motif === "blocs" && r % 2 ? pas[0] / 2 : 0;
      for (let xx = dec; xx < L; xx += pas[0]) lignes.push(<line key={`v${xx}-${yy}`} x1={xx} y1={yy} x2={xx} y2={yy + pas[1]} stroke={trait} strokeWidth={0.7} />);
    }
  } else if (motif === "briques" || motif === "tuiles") {
    for (let yy = 0, r = 0; yy < H; yy += 6.5, r++) {
      lignes.push(<line key={`h${yy}`} x1={0} y1={yy} x2={L} y2={yy} stroke={trait} strokeWidth={0.7} />);
      for (let xx = r % 2 ? 7 : 0; xx < L; xx += 14) lignes.push(<line key={`v${xx}-${yy}`} x1={xx} y1={yy} x2={xx} y2={yy + 6.5} stroke={trait} strokeWidth={0.7} />);
    }
  } else if (motif === "lames" || motif === "bois") {
    for (let yy = 0, r = 0; yy < H; yy += 7, r++) {
      lignes.push(<line key={`h${yy}`} x1={0} y1={yy} x2={L} y2={yy} stroke={trait} strokeWidth={0.7} />);
      lignes.push(<line key={`v${yy}`} x1={(r * 23) % L} y1={yy} x2={(r * 23) % L} y2={yy + 7} stroke={trait} strokeWidth={0.7} />);
    }
  } else if (motif === "pierre") {
    lignes.push(<path key="p" d="M0 14 L18 12 L30 18 L46 13 L64 16 M0 32 L14 30 L28 35 L40 30 L64 33 M18 12 L14 30 M46 13 L40 30 M28 35 L26 52 M52 33 L55 52" fill="none" stroke={trait} strokeWidth={0.9} />);
  } else if (motif === "terrazzo") {
    for (let k = 0; k < 26; k++) lignes.push(<circle key={k} cx={(k * 37) % L} cy={(k * 23) % H} r={0.8 + (k % 3) * 0.5} fill={k % 2 ? trait : melanger(c, "#ffffff", 0.5)} />);
  } else if (motif === "tole") {
    for (let xx = 4; xx < L; xx += 8) lignes.push(<line key={xx} x1={xx} y1={0} x2={xx} y2={H} stroke={trait} strokeWidth={1.4} />);
  } else if (motif === "isolant") {
    for (let xx = 0; xx < L; xx += 8) lignes.push(<path key={xx} d={`M ${xx} ${H} l 4 ${-H} l 4 ${H}`} fill="none" stroke={trait} strokeWidth={0.7} />);
  } else if (motif === "motifs") {
    for (let k = 0; k < 12; k++) lignes.push(<circle key={k} cx={8 + (k % 4) * 16} cy={9 + Math.floor(k / 4) * 17} r={3} fill="none" stroke={trait} strokeWidth={0.8} />);
  }
  return (
    <g>
      <rect x={0} y={0} width={L} height={H} fill={c} />
      {lignes}
    </g>
  );
}
