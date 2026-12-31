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
 *
 * V1.3 : filtres par pièce, par style et par largeur (mobilier et décoration),
 * et un onglet « Mes meubles » : meubles « sur mesure » dessinés par l'IA et modèles
 * GLB / OBJ importés. Ils sont gardés dans ce navigateur (localStorage + IndexedDB)
 * et recopiés dans le projet dès qu'on les pose.
 */

const CLE_MES_MEUBLES = "ossature-mes-meubles";

function lireMesMeubles(): MeublePerso[] {
  try {
    const t = localStorage.getItem(CLE_MES_MEUBLES);
    return t ? (JSON.parse(t) as MeublePerso[]) : [];
  } catch {
    return [];
  }
}
function ecrireMesMeubles(liste: MeublePerso[]) {
  try {
    localStorage.setItem(CLE_MES_MEUBLES, JSON.stringify(liste));
  } catch {
    /* stockage plein ou bloqué : tant pis, le meuble reste dans le projet */
  }
}

/** Filtres de largeur proposés (en mètres) */
const LARGEURS: { libelle: string; min: number; max: number }[] = [
  { libelle: "Toutes largeurs", min: 0, max: 99 },
  { libelle: "Moins de 60 cm", min: 0, max: 0.6 },
  { libelle: "60 cm à 1 m", min: 0.6, max: 1.0 },
  { libelle: "1 m à 1,6 m", min: 1.0, max: 1.6 },
  { libelle: "1,6 m à 2,2 m", min: 1.6, max: 2.2 },
  { libelle: "Plus de 2,2 m", min: 2.2, max: 99 },
];

import { memo, useEffect, useMemo, useState } from "react";
import type { MeublePerso } from "@/lib/modele/schema";
import { analyserModele, enregistrerFichierModele, TAILLE_MAX_MODELE } from "@/lib/catalogue/modeles3d";
import {
  BIBLIOTHEQUES,
  enregistrerMeublesPerso,
  piecesDe,
  STYLES,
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
import { couleurLumiere, couleurMateriauEscalier, typeEscalier, typeGardeCorps, typeLuminaire } from "@/lib/catalogue/v2";
import { MIME_CATALOGUE } from "./Plan2D";
import { adapteAuClimat } from "@/lib/catalogue";
import { modeleAnnexe } from "@/lib/climat/annexes";
import type { TypeAnnexe } from "@/lib/modele/schema";

/** V1.9 : filtre « adapté au climat » (pseudo-catégorie) */
const CLIMAT = "__climat__";

type Props = {
  genre: Genre;
  onGenre: (g: Genre) => void;
  /** Élément actuellement « en main » ou choisi pour un outil */
  actifs: string[];
  desactive?: boolean;
  onChoisir: (genre: Genre, id: string) => void;
  /** Meubles sur mesure déjà présents dans le projet */
  meublesProjet?: MeublePerso[];
  onMessage?: (texte: string, erreur?: boolean) => void;
};

const PIECES = [...new Set([...BIBLIOTHEQUES[0].elements, ...BIBLIOTHEQUES[1].elements].flatMap((e) => piecesDe(e)))].sort((a, b) => a.localeCompare(b, "fr"));

export default function Bibliotheque({ genre, onGenre, actifs, desactive, onChoisir, meublesProjet = [], onMessage }: Props) {
  const [texte, setTexte] = useState("");
  const [categorie, setCategorie] = useState<string | null>(null);
  const [piece, setPiece] = useState("");
  const [style, setStyle] = useState("");
  const [largeur, setLargeur] = useState(0);
  const [perso, setPerso] = useState(false); // onglet « Mes meubles »
  const [mesMeubles, setMesMeubles] = useState<MeublePerso[]>([]);

  // « Mes meubles » de ce navigateur, + ceux du projet (ouverts depuis un fichier)
  useEffect(() => {
    const l = lireMesMeubles();
    enregistrerMeublesPerso(l);
    setMesMeubles(l);
  }, []);
  const tousPerso = useMemo(() => {
    const ids = new Set(mesMeubles.map((m) => m.id));
    return [...mesMeubles, ...meublesProjet.filter((m) => !ids.has(m.id))];
  }, [mesMeubles, meublesProjet]);
  const ajouterMeuble = (m: MeublePerso) => {
    enregistrerMeublesPerso([m]);
    const l = [m, ...mesMeubles.filter((x) => x.id !== m.id)].slice(0, 60);
    setMesMeubles(l);
    ecrireMesMeubles(l);
  };
  const retirerMeuble = (id: string) => {
    const l = mesMeubles.filter((x) => x.id !== id);
    setMesMeubles(l);
    ecrireMesMeubles(l);
  };

  const biblio = BIBLIOTHEQUES.find((b) => b.genre === genre) ?? BIBLIOTHEQUES[0];
  const meubles = genre === "mobilier" || genre === "decoration";
  const filtrer = (e: (typeof biblio.elements)[number], g: Genre) => {
    if (g !== "mobilier" && g !== "decoration") return !piece && !style && !largeur;
    if (piece && !piecesDe(e).includes(piece)) return false;
    if (style && !(e.styles ?? []).includes(style)) return false;
    const L = LARGEURS[largeur];
    if (largeur && !(e.largeur !== undefined && e.largeur >= L.min && e.largeur < L.max)) return false;
    return true;
  };
  // Une recherche porte sur TOUS les genres ; sinon on montre le genre choisi
  const resultats = useMemo(() => {
    if (texte.trim()) return BIBLIOTHEQUES.flatMap((b) => rechercher(b.elements, texte).filter((e) => filtrer(e, b.genre)).map((e) => ({ ...e, genre: b.genre })));
    return biblio.elements.filter((e) => (!categorie || e.categorie === categorie || (categorie === CLIMAT && adapteAuClimat(biblio.genre, e))) && filtrer(e, biblio.genre)).map((e) => ({ ...e, genre: biblio.genre }));
  }, [texte, biblio, categorie, piece, style, largeur]); // eslint-disable-line react-hooks/exhaustive-deps
  const categories = useMemo(() => [...new Set(biblio.elements.map((e) => e.categorie))], [biblio]);
  const filtresActifs = !!(piece || style || largeur);

  if (perso) {
    return (
      <div className="bibliotheque" data-testid="bibliotheque">
        <div className="biblio-genres" role="tablist">
          <button type="button" role="tab" aria-selected={false} onClick={() => setPerso(false)}>
            ← Catalogue
          </button>
          <button type="button" role="tab" aria-selected className="actif" data-testid="onglet-mes-meubles">
            Mes meubles
          </button>
        </div>
        <MesMeubles desactive={desactive} onAjouter={ajouterMeuble} onMessage={onMessage} />
        <div className="biblio-grille">
          {tousPerso.map((m) => (
            <div
              key={m.id}
              className={`vignette${actifs.includes(m.id) ? " actif" : ""}`}
              draggable={!desactive}
              role="button"
              tabIndex={0}
              title={`${m.nom} — ${Math.round(m.largeur * 100)} × ${Math.round(m.profondeur * 100)} × ${Math.round(m.hauteur * 100)} cm${m.modele3d ? " (modèle importé)" : ""}`}
              data-catalogue={m.id}
              data-testid="mon-meuble"
              onDragStart={(ev) => {
                ev.dataTransfer.setData(MIME_CATALOGUE, m.id);
                ev.dataTransfer.setData("text/plain", m.id);
                ev.dataTransfer.effectAllowed = "copy";
              }}
              onClick={() => !desactive && onChoisir("mobilier", m.id)}
              onKeyDown={(ev) => (ev.key === "Enter" || ev.key === " ") && !desactive && onChoisir("mobilier", m.id)}
            >
              <Vignette genre="mobilier" id={m.id} />
              <span>{m.nom}</span>
              {mesMeubles.some((x) => x.id === m.id) && (
                <button
                  type="button"
                  className="vignette-retirer"
                  title="Retirer de « Mes meubles » (les meubles déjà posés restent dans le projet)"
                  aria-label={`Retirer ${m.nom}`}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    retirerMeuble(m.id);
                  }}
                >
                  ×
                </button>
              )}
            </div>
          ))}
          {!tousPerso.length && <p className="biblio-aide">Aucun meuble pour l'instant : décrivez-en un ou importez un modèle 3D.</p>}
        </div>
      </div>
    );
  }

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
      {(meubles || texte.trim()) && (
        <div className="biblio-filtres" data-testid="filtres-biblio">
          <select value={piece} onChange={(e) => setPiece(e.target.value)} aria-label="Filtrer par pièce" data-filtre="piece">
            <option value="">Toutes pièces</option>
            {PIECES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select value={style} onChange={(e) => setStyle(e.target.value)} aria-label="Filtrer par style" data-filtre="style">
            <option value="">Tous styles</option>
            {STYLES.map((st) => (
              <option key={st} value={st}>
                {st[0].toUpperCase() + st.slice(1)}
              </option>
            ))}
          </select>
          <select value={largeur} onChange={(e) => setLargeur(Number(e.target.value))} aria-label="Filtrer par largeur" data-filtre="largeur">
            {LARGEURS.map((l, i) => (
              <option key={l.libelle} value={i}>
                {l.libelle}
              </option>
            ))}
          </select>
          {filtresActifs && (
            <button
              type="button"
              className="lien"
              onClick={() => {
                setPiece("");
                setStyle("");
                setLargeur(0);
              }}
            >
              Effacer les filtres
            </button>
          )}
        </div>
      )}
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
            <button type="button" role="tab" aria-selected={false} onClick={() => setPerso(true)} data-testid="ouvrir-mes-meubles">
              Mes meubles
            </button>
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
              {biblio.elements.some((e) => adapteAuClimat(biblio.genre, e)) && biblio.genre !== "annexes" && (
                <button type="button" className={`climat${categorie === CLIMAT ? " actif" : ""}`} onClick={() => setCategorie(CLIMAT)} title="Matériaux et éléments adaptés au climat chaud et humide" data-testid="filtre-climat">
                  ☀ Adapté au climat
                </button>
              )}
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
            {adapteAuClimat(e.genre, e) && e.genre !== "annexes" && (
              <em className="badge-climat" title="Adapté au climat chaud et humide">
                ☀
              </em>
            )}
          </div>
        ))}
        {!resultats.length && <p className="biblio-aide">{texte.trim() ? `Aucun élément ne correspond à « ${texte} ».` : "Aucun élément avec ces filtres."}</p>}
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
// « Meuble sur mesure » (IA) et import de modèles 3D
// ---------------------------------------------------------------------------

function MesMeubles({ desactive, onAjouter, onMessage }: { desactive?: boolean; onAjouter: (m: MeublePerso) => void; onMessage?: (t: string, e?: boolean) => void }) {
  const [description, setDescription] = useState("");
  const [dims, setDims] = useState({ largeur: "", profondeur: "", hauteur: "" });
  const [enCours, setEnCours] = useState(false);
  const [licence, setLicence] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const nombre = (t: string) => {
    const n = parseFloat(t.replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n / 100 : undefined; // saisie en cm
  };

  const generer = async () => {
    setErreur(null);
    setEnCours(true);
    try {
      const r = await fetch("/api/meuble", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description, largeur: nombre(dims.largeur), profondeur: nombre(dims.profondeur), hauteur: nombre(dims.hauteur) }),
      });
      const d = (await r.json()) as { meuble?: MeublePerso; erreur?: string; ia?: { fournisseur: string; modele: string } };
      if (!d.meuble) throw new Error(d.erreur ?? "Réponse inattendue.");
      onAjouter(d.meuble);
      onMessage?.(`« ${d.meuble.nom} » ajouté à Mes meubles : glissez-le sur le plan.${d.ia ? ` (par ${d.ia.fournisseur})` : ""}`);
      setDescription("");
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inconnue.");
    } finally {
      setEnCours(false);
    }
  };

  const importer = async (f: File | undefined) => {
    setErreur(null);
    if (!f) return;
    if (!/\.(glb|gltf|obj)$/i.test(f.name)) return setErreur("Formats acceptés : .glb, .gltf (un seul fichier) ou .obj.");
    if (f.size > TAILLE_MAX_MODELE) return setErreur(`Fichier trop lourd (${(f.size / 1048576).toFixed(1)} Mo) : 5 Mo au maximum. Simplifiez le modèle.`);
    if (!licence) return setErreur("Cochez d'abord la case sur les droits d'utilisation du modèle.");
    setEnCours(true);
    try {
      const octets = await f.arrayBuffer();
      const { taille } = await analyserModele(f.name, octets);
      // Unités inconnues : un modèle de plus de 10 m est sans doute en centimètres
      let [lx, hy, pz] = taille;
      const maxi = Math.max(lx, hy, pz);
      const ech = maxi > 10 ? (maxi > 1000 ? 0.001 : 0.01) : 1;
      lx = Math.min(20, Math.max(0.05, lx * ech));
      hy = Math.min(10, Math.max(0.01, hy * ech));
      pz = Math.min(20, Math.max(0.02, pz * ech));
      const r = (v: number) => Math.round(v * 100) / 100;
      const nom = f.name.replace(/\.[^.]+$/, "").slice(0, 60) || "Modèle importé";
      const id = `perso-import-${Date.now().toString(36)}`;
      await enregistrerFichierModele(id, { nom: f.name, octets });
      onAjouter({
        id,
        nom: nom.length >= 2 ? nom : `Modèle ${nom}`,
        categorie: "Mes meubles",
        largeur: r(lx),
        profondeur: r(pz),
        hauteur: r(hy),
        couleur: "#9a8f80",
        solides: [{ t: "b", c: [0, 0, 0], d: [r(lx), r(pz), r(hy)], col: "principal" }],
        modele3d: id,
      });
      onMessage?.(`Modèle « ${nom} » importé (${Math.round(lx * 100)} × ${Math.round(pz * 100)} × ${Math.round(hy * 100)} cm). Ajustez ses dimensions après l'avoir posé.`);
    } catch (e) {
      setErreur(`Import impossible : ${e instanceof Error ? e.message : "fichier illisible"}.`);
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div className="mes-meubles">
      <details open>
        <summary>Meuble sur mesure (IA)</summary>
        <textarea
          rows={2}
          maxLength={600}
          placeholder="Ex. banc en bois de 1,80 m avec dossier, étagère murale en métal à 4 niveaux…"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={desactive || enCours}
          data-testid="description-meuble"
        />
        <div className="dims-meuble">
          {(["largeur", "profondeur", "hauteur"] as const).map((k) => (
            <label key={k}>
              {k[0].toUpperCase() + k.slice(1)} (cm)
              <input inputMode="decimal" value={dims[k]} onChange={(e) => setDims({ ...dims, [k]: e.target.value })} placeholder="auto" disabled={desactive || enCours} />
            </label>
          ))}
        </div>
        <button type="button" className="primaire" disabled={desactive || enCours || description.trim().length < 3} onClick={generer} data-testid="generer-meuble">
          {enCours ? "Création en cours…" : "Créer le meuble"}
        </button>
      </details>
      <details>
        <summary>Importer un modèle 3D (GLB / OBJ)</summary>
        <p className="biblio-aide">
          5 Mo au maximum. Le fichier reste dans ce navigateur ; dans le plan, les façades et l'IFC il est représenté par sa boîte. Utilisez
          uniquement des modèles dont la licence vous autorise l'usage (vos créations, CC0, CC-BY en citant l'auteur…).
        </p>
        <label className="case">
          <input type="checkbox" checked={licence} onChange={(e) => setLicence(e.target.checked)} data-testid="licence-modele" /> J'ai le droit d'utiliser ce modèle
        </label>
        <input type="file" accept=".glb,.gltf,.obj" disabled={desactive || enCours} onChange={(e) => importer(e.target.files?.[0])} data-testid="import-modele" />
      </details>
      {erreur && (
        <p className="erreur" role="alert">
          {erreur}
        </p>
      )}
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
  else if (genre === "escaliers") contenu = <VEscalier id={id} />;
  else if (genre === "gardecorps") contenu = <VGardeCorps id={id} />;
  else if (genre === "eclairage") contenu = <VLuminaire id={id} />;
  else if (genre === "annexes") contenu = <VAnnexe id={id} />;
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

/** Escalier vu de dessus (marches et flèche de montée) */
function VEscalier({ id }: { id: string }) {
  const t = typeEscalier(id);
  const c = couleurMateriauEscalier(t.materiau);
  const tr = fonce(c, 0.45);
  const m: React.ReactNode[] = [];
  if (t.forme === "helicoidal") {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      m.push(<line key={i} x1={32 + 4 * Math.cos(a)} y1={26 + 4 * Math.sin(a)} x2={32 + 22 * Math.cos(a)} y2={26 + 22 * Math.sin(a)} stroke={tr} strokeWidth={0.8} />);
    }
    return (
      <g>
        <circle cx={32} cy={26} r={22} fill={c} stroke={tr} />
        {m}
        <circle cx={32} cy={26} r={4} fill={tr} />
      </g>
    );
  }
  const volee = (x: number, y: number, w: number, h: number, n: number, vertical: boolean, k: string) => {
    const r: React.ReactNode[] = [<rect key={k} x={x} y={y} width={w} height={h} fill={c} stroke={tr} />];
    for (let i = 1; i < n; i++)
      r.push(vertical ? <line key={k + i} x1={x} y1={y + (h * i) / n} x2={x + w} y2={y + (h * i) / n} stroke={tr} strokeWidth={0.7} /> : <line key={k + i} x1={x + (w * i) / n} y1={y} x2={x + (w * i) / n} y2={y + h} stroke={tr} strokeWidth={0.7} />);
    return r;
  };
  if (t.forme === "demi-tournant" || t.forme === "deux-quarts") m.push(...volee(8, 6, 22, 30, 6, true, "a"), ...volee(34, 6, 22, 30, 6, true, "b"), <rect key="p" x={8} y={36} width={48} height={10} fill={c} stroke={tr} />);
  else if (t.forme === "l-palier" || t.forme === "quart-tournant" || t.forme === "balance") m.push(...volee(6, 18, 36, 14, 7, false, "a"), <rect key="p" x={42} y={18} width={14} height={14} fill={c} stroke={tr} />, ...volee(42, 4, 14, 14, 3, true, "b"));
  else m.push(...volee(4, 18, 56, 16, 10, false, "a"));
  return <g>{m}</g>;
}

/** Garde-corps vu de face (main courante, remplissage) */
function VGardeCorps({ id }: { id: string }) {
  const t = typeGardeCorps(id);
  const c = t.couleur;
  const r: React.ReactNode[] = [<rect key="sol" x={0} y={44} width={L} height={8} fill="#d9d4ca" />];
  if (t.remplissage === "verre") r.push(<rect key="v" x={8} y={14} width={48} height={30} fill="#9fd3f0" fillOpacity={0.55} stroke="#5aa9d6" />);
  else if (t.remplissage === "plein") r.push(<rect key="p" x={8} y={14} width={48} height={30} fill={c} stroke={fonce(c)} />);
  else if (t.remplissage === "claustra") {
    r.push(<rect key="p" x={8} y={14} width={48} height={30} fill={c} stroke={fonce(c)} />);
    for (let x = 12; x < 54; x += 9) for (let y = 18; y < 42; y += 9) r.push(<circle key={`${x}-${y}`} cx={x + 2} cy={y + 2} r={2.6} fill="#ffffff" />);
  } else if (t.remplissage === "mixte") {
    r.push(<rect key="m" x={8} y={30} width={48} height={14} fill="#e8e4dc" stroke="#9a948a" />);
    for (let x = 10; x <= 54; x += 4) r.push(<line key={x} x1={x} y1={14} x2={x} y2={30} stroke={c} strokeWidth={1.2} />);
  } else if (t.remplissage === "cables" || t.remplissage === "lisses") {
    for (let y = 18; y < 44; y += 4) r.push(<line key={y} x1={8} y1={y} x2={56} y2={y} stroke={c} strokeWidth={t.remplissage === "cables" ? 0.6 : 1.4} />);
  } else if (t.remplissage === "barreaux") {
    for (let x = 10; x <= 54; x += 4) r.push(<line key={x} x1={x} y1={14} x2={x} y2={44} stroke={c} strokeWidth={1.2} />);
  }
  if (t.remplissage !== "aucun") r.push(<rect key="g" x={6} y={12} width={3} height={32} fill={fonce(c, 0.1)} />, <rect key="d" x={55} y={12} width={3} height={32} fill={fonce(c, 0.1)} />);
  if (t.mainCourante) r.push(<rect key="mc" x={4} y={10} width={56} height={3.5} rx={1.5} fill={c} />);
  if (t.remplissage === "aucun") r.push(<rect key="mur" x={0} y={0} width={L} height={44} fill="#ece7dd" />, <rect key="mc2" x={4} y={20} width={56} height={3.5} rx={1.5} fill={c} />);
  return <g>{r}</g>;
}

/** Luminaire (halo de la couleur de sa lumière) */
function VLuminaire({ id }: { id: string }) {
  const t = typeLuminaire(id);
  const lum = couleurLumiere(t.temperature);
  return (
    <g>
      <rect x={0} y={0} width={L} height={H} fill={t.exterieur ? "#2d3640" : "#3a3a44"} />
      <circle cx={32} cy={26} r={20} fill={lum} fillOpacity={0.35} />
      <circle cx={32} cy={26} r={12} fill={lum} fillOpacity={0.55} />
      {t.longueur ? <rect x={14} y={23} width={36} height={6} rx={2} fill={t.couleur} stroke="#111" strokeWidth={0.5} /> : <circle cx={32} cy={26} r={6} fill={t.couleur} stroke="#111" strokeWidth={0.5} />}
      <text x={32} y={49} fontSize={6.5} textAnchor="middle" fill="#f4f4f4">{t.puissance} W · {Math.round(t.temperature / 100) * 100} K</text>
    </g>
  );
}

/** Échantillon de sol, de revêtement mural ou de matériau */
/** V1.9 : espace ou équipement extérieur, vu de dessus */
function VAnnexe({ id }: { id: string }) {
  const m = modeleAnnexe(id.replace(/^annexe-/, "") as TypeAnnexe);
  const ech = Math.min((L - 12) / m.largeur, (H - 12) / m.profondeur);
  const w = m.largeur * ech, h = m.profondeur * ech;
  const rond = m.type === "citerne" || m.type === "chateau-eau";
  return (
    <g>
      {rond ? (
        <circle cx={L / 2} cy={H / 2} r={Math.min(w, h) / 2} fill={m.couleur} stroke={fonce(m.couleur, 0.35)} strokeWidth={1.2} />
      ) : (
        <rect x={(L - w) / 2} y={(H - h) / 2} width={w} height={h} fill={m.couleur} stroke={fonce(m.couleur, 0.35)} strokeWidth={1.2} strokeDasharray={m.couvert ? "3 2" : undefined} />
      )}
      {m.type === "panneaux-solaires" && [1, 2, 3].map((i) => <line key={i} x1={(L - w) / 2} x2={(L + w) / 2} y1={(H - h) / 2 + (h * i) / 4} y2={(H - h) / 2 + (h * i) / 4} stroke={fonce(m.couleur, 0.4)} strokeWidth={0.8} />)}
    </g>
  );
}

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
