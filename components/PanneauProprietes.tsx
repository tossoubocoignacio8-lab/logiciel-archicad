"use client";
/**
 * PanneauProprietes.tsx — affiche et modifie les propriétés de l'élément sélectionné
 * (ou les informations du projet si rien n'est sélectionné)
 */

import { useEffect, useState } from "react";
import { PROTECTIONS, type Famille, type Projet, type Protection, type Selection } from "@/lib/modele/schema";
import { coteExterieur, formatM, longueurMur, pieceDuCote, surfacePolygone } from "@/lib/modele/geometrie";
import {
  angleNormal,
  appliquerRevetementMur,
  appliquerTypeMur,
  appliquerTypeOuverture,
  changerLongueurMur,
  dupliquer,
  genererDalle,
  inverserMur,
  modifier,
  recadrerOuvertures,
  supprimer,
  tourner,
} from "@/lib/modele/operations";
import {
  couchesDuMur,
  dimensionsMobilier,
  MATERIAUX,
  objetCatalogue,
  REVETEMENTS_MURAUX,
  revetementMural,
  SOLS,
  trouverMateriau,
  trouverSol,
  typeFenetre,
  typeMur,
  typePorte,
  TYPES_FENETRES,
  TYPES_MURS,
  TYPES_PORTES,
} from "@/lib/catalogue";

import ProprietesV2, { UsageDalle } from "./ProprietesV2";

type Props = {
  projet: Projet;
  selection: Selection;
  lectureSeule: boolean;
  onAppliquer: (p: Projet) => void;
  onSelection: (s: Selection) => void;
  onNouveau: (type: "vide" | "exemple") => void;
  /** Ouvre la bibliothèque sur un genre (ex. « mobilier ») */
  onOuvrirBibliotheque?: (genre: "mobilier" | "sols" | "revetements") => void;
};

/**
 * Champ numérique : la valeur n'est appliquée qu'en quittant le champ
 * (ou avec Entrée), pour ne créer qu'une seule étape « Annuler ».
 */
export function ChampNombre(props: {
  label: string;
  valeur: number;
  min?: number;
  max?: number;
  pas?: number;
  unite?: string;
  desactive?: boolean;
  onChange: (v: number) => void;
}) {
  const [texte, setTexte] = useState(props.valeur.toFixed(2));
  useEffect(() => setTexte(props.valeur.toFixed(2)), [props.valeur]);
  const appliquer = (v: number) => {
    const borne = Math.max(props.min ?? -1e6, Math.min(props.max ?? 1e6, v));
    if (Math.abs(borne - props.valeur) > 1e-6) props.onChange(Math.round(borne * 1000) / 1000);
    setTexte(borne.toFixed(2));
  };
  const valider = () => {
    // champ texte (et non « number ») : la virgule décimale est gardée quelle que soit la langue du navigateur
    // (« 0,2 » donnait « 02 » = 2 m) ; un champ vide ou illisible ne change rien
    const brut = texte.trim().replace(/\s/g, "").replace(",", ".");
    const v = brut === "" ? NaN : Number(brut);
    if (!Number.isFinite(v)) return setTexte(props.valeur.toFixed(2));
    appliquer(v);
  };
  return (
    <label className="champ">
      <span>{props.label}</span>
      <span className="champ-saisie">
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={texte}
          disabled={props.desactive}
          onChange={(e) => setTexte(e.target.value)}
          onBlur={valider}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            // flèches haut / bas : comme un champ numérique
            else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              appliquer(props.valeur + (e.key === "ArrowUp" ? 1 : -1) * (props.pas ?? 0.05));
            }
          }}
        />
        <em>{props.unite ?? "m"}</em>
      </span>
    </label>
  );
}

export function ChampTexte(props: { label: string; valeur: string; desactive?: boolean; onChange: (v: string) => void }) {
  const [texte, setTexte] = useState(props.valeur);
  useEffect(() => setTexte(props.valeur), [props.valeur]);
  return (
    <label className="champ">
      <span>{props.label}</span>
      <input
        type="text"
        value={texte}
        maxLength={60}
        disabled={props.desactive}
        onChange={(e) => setTexte(e.target.value)}
        onBlur={() => texte.trim() && texte !== props.valeur && props.onChange(texte.trim())}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
    </label>
  );
}

/** Liste déroulante groupée par catégorie, pour choisir un élément du catalogue */
export function ChampCatalogue(props: {
  label: string;
  valeur: string;
  elements: { id: string; nom: string; categorie: string }[];
  desactive?: boolean;
  aucun?: string; // libellé de l'option « aucun » (valeur "")
  personnalise?: string; // libellé si la valeur n'est pas dans le catalogue
  testId?: string;
  onChange: (v: string) => void;
}) {
  const categories = [...new Set(props.elements.map((e) => e.categorie))];
  const connu = props.valeur === "" || props.elements.some((e) => e.id === props.valeur);
  return (
    <label className="champ">
      <span>{props.label}</span>
      <select value={props.valeur} disabled={props.desactive} onChange={(e) => props.onChange(e.target.value)} data-testid={props.testId}>
        {props.aucun !== undefined && <option value="">{props.aucun}</option>}
        {!connu && <option value={props.valeur}>{props.personnalise ?? props.valeur}</option>}
        {categories.map((c) => (
          <optgroup key={c} label={c}>
            {props.elements
              .filter((e) => e.categorie === c)
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nom}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

function ChampMateriau(props: { label: string; valeur: string; desactive?: boolean; onChange: (v: string) => void }) {
  const id = trouverMateriau(props.valeur)?.id ?? props.valeur;
  return <ChampCatalogue label={props.label} valeur={id} elements={MATERIAUX} desactive={props.desactive} onChange={props.onChange} />;
}

export function Info({ label, valeur }: { label: string; valeur: string }) {
  return (
    <div className="info">
      <span>{label}</span>
      <strong>{valeur}</strong>
    </div>
  );
}

const NOMS: Record<Famille, string> = {
  murs: "Mur",
  portes: "Porte",
  fenetres: "Fenêtre",
  dalles: "Dalle",
  pieces: "Pièce",
  mobilier: "Meuble",
  cotes: "Cote",
  textes: "Texte",
  escaliers: "Escalier",
  gardeCorps: "Garde-corps",
  luminaires: "Luminaire",
  rampes: "Rampe",
};

const NOMS_PROTECTION: Record<Protection, string> = {
  aucune: "Aucune",
  volets: "Volets battants",
  "volet-roulant": "Volet roulant",
  grille: "Grille de défense",
};

/** Choix du revêtement d'une face de mur (+ couleur pour les peintures) */
function FaceMur(props: {
  titre: string;
  valeur: { id: string; couleur?: string } | null | undefined;
  desactive: boolean;
  testId: string;
  onChange: (id: string | null, couleur?: string) => void;
}) {
  const rev = revetementMural(props.valeur?.id);
  return (
    <div className="face-mur">
      <ChampCatalogue
        label={props.titre}
        valeur={props.valeur?.id ?? ""}
        elements={REVETEMENTS_MURAUX}
        aucun="Aucun (matériau du mur)"
        desactive={props.desactive}
        testId={props.testId}
        onChange={(v) => props.onChange(v || null)}
      />
      {rev?.couleurModifiable && (
        <label className="champ">
          <span>Couleur</span>
          <input
            type="color"
            value={props.valeur?.couleur ?? rev.couleur}
            disabled={props.desactive}
            onChange={(e) => props.onChange(rev.id, e.target.value)}
          />
        </label>
      )}
    </div>
  );
}

export default function PanneauProprietes({ projet, selection, lectureSeule, onAppliquer, onSelection, onNouveau, onOuvrirBibliotheque }: Props) {
  const ro = lectureSeule;
  const maj = <F extends Famille>(famille: F, id: string, champs: Partial<Projet[F][number]>) =>
    onAppliquer(recadrerOuvertures(modifier(projet, famille, id, champs)));

  // ---------- Rien n'est sélectionné : informations du projet
  if (!selection) {
    const surface = projet.pieces.reduce((s, p) => s + surfacePolygone(p.contour), 0);
    return (
      <div className="panneau-contenu" data-testid="proprietes">
        <h2>Projet</h2>
        <ChampTexte label="Nom du projet" valeur={projet.nom} desactive={ro} onChange={(nom) => onAppliquer({ ...projet, nom })} />
        <div className="infos">
          <Info label="Murs" valeur={String(projet.murs.length)} />
          <Info label="Portes" valeur={String(projet.portes.length)} />
          <Info label="Fenêtres" valeur={String(projet.fenetres.length)} />
          <Info label="Pièces" valeur={String(projet.pieces.length)} />
          <Info label="Meubles et objets" valeur={String(projet.mobilier.length)} />
          <Info label="Surface des pièces" valeur={`${formatM(surface, 1)} m²`} />
          <Info label="Statut" valeur={projet.statut === "valide" ? "Validé" : "En cours"} />
        </div>
        {!ro && (
          <div className="actions-colonne">
            <button type="button" className="bouton" onClick={() => onAppliquer(genererDalle(projet))} disabled={!projet.murs.length}>
              Créer la dalle de sol sous les murs
            </button>
            <button type="button" className="bouton" onClick={() => onNouveau("exemple")}>
              Recharger la pièce d&apos;exemple
            </button>
            <button type="button" className="bouton danger" onClick={() => onNouveau("vide")}>
              Nouveau projet vide
            </button>
          </div>
        )}
        <p className="astuce">
          Astuce : cliquez sur un élément du plan pour modifier ses propriétés, ou glissez un élément de la Bibliothèque sur le plan.
        </p>
      </div>
    );
  }

  const { famille, id } = selection;
  const effacer = !ro && (
    <button
      type="button"
      className="bouton danger"
      onClick={() => {
        onAppliquer(supprimer(projet, famille, id));
        onSelection(null);
      }}
    >
      Supprimer {NOMS[famille].toLowerCase()}
    </button>
  );

  // ---------- Escalier, garde-corps, luminaire, rampe (V2)
  if (famille === "escaliers" || famille === "gardeCorps" || famille === "luminaires" || famille === "rampes") {
    return <ProprietesV2 projet={projet} famille={famille} id={id} ro={ro} onAppliquer={onAppliquer} effacer={effacer} />;
  }

  // ---------- Cote
  if (famille === "cotes") {
    const c = projet.cotes.find((x) => x.id === id);
    if (!c) return null;
    return (
      <div className="panneau-contenu" data-testid="proprietes">
        <h2>Cote</h2>
        <div className="infos">
          <Info label="Longueur" valeur={`${formatM(Math.hypot(c.fin.x - c.debut.x, c.fin.y - c.debut.y))} m`} />
        </div>
        <ChampNombre label="Décalage de la ligne (m)" valeur={c.decalage} min={-5} max={5} pas={0.05} desactive={ro} onChange={(v) => maj("cotes", id, { decalage: v })} />
        {effacer}
      </div>
    );
  }

  // ---------- Texte libre
  if (famille === "textes") {
    const t = projet.textes.find((x) => x.id === id);
    if (!t) return null;
    return (
      <div className="panneau-contenu" data-testid="proprietes">
        <h2>Texte</h2>
        <ChampTexte label="Texte" valeur={t.texte} desactive={ro} onChange={(v) => v.trim() && maj("textes", id, { texte: v })} />
        <ChampNombre label="Taille des lettres (m)" valeur={t.taille} min={0.05} max={3} pas={0.05} desactive={ro} onChange={(v) => maj("textes", id, { taille: v })} />
        {effacer}
      </div>
    );
  }

  // ---------- Mur
  if (famille === "murs") {
    const m = projet.murs.find((x) => x.id === id);
    if (!m) return null;
    const type = typeMur(m.typeId);
    const couches = couchesDuMur(m);
    const ext = coteExterieur(projet, m);
    const nomFace = (cote: "gauche" | "droite") => {
      const piece = pieceDuCote(projet, m, cote);
      return piece ? `Face côté « ${piece.nom} »` : cote === ext ? "Face extérieure" : `Face ${cote}`;
    };
    // Les couches sont listées de la face droite vers la face gauche
    const faceDroite = nomFace("droite");
    return (
      <div className="panneau-contenu" data-testid="proprietes">
        <h2>Mur</h2>
        <ChampCatalogue
          label="Type de mur"
          valeur={m.typeId ?? ""}
          elements={TYPES_MURS}
          aucun={m.typeId ? undefined : "Mur personnalisé (sans type)"}
          desactive={ro}
          testId="type-mur"
          onChange={(v) => v && onAppliquer(appliquerTypeMur(projet, id, v))}
        />
        <h3>Composition ({formatM(m.epaisseur * 100, 0)} cm)</h3>
        <ul className="couches" title={`De la ${faceDroite.toLowerCase()} vers l'autre face`}>
          {couches.map((c, i) => (
            <li key={i}>
              <span className="pastille" style={{ background: c.couleur }} />
              {c.nom}
              <em>{formatM(c.epaisseur * 100, 1)} cm</em>
            </li>
          ))}
        </ul>
        {type && <p className="note">{type.description ?? (type.ifc.porteur ? "Mur porteur." : "Cloison non porteuse.")}</p>}
        <ChampNombre label="Longueur" valeur={longueurMur(m)} min={0.1} max={200} desactive={ro} onChange={(v) => onAppliquer(changerLongueurMur(projet, id, v))} />
        <div className="ligne-champs">
          <ChampNombre label="Épaisseur" valeur={m.epaisseur} min={0.05} max={1.5} pas={0.01} desactive={ro} onChange={(v) => maj("murs", id, { epaisseur: v })} />
          <ChampNombre label="Hauteur" valeur={m.hauteur} min={0.3} max={15} desactive={ro} onChange={(v) => maj("murs", id, { hauteur: v })} />
        </div>
        {!m.typeId && <ChampMateriau label="Matériau" valeur={m.materiau} desactive={ro} onChange={(v) => maj("murs", id, { materiau: v })} />}
        <h3>Revêtements</h3>
        <FaceMur
          titre={nomFace("gauche")}
          valeur={m.revetementGauche}
          desactive={ro}
          testId="revetement-gauche"
          onChange={(r, c) => onAppliquer(appliquerRevetementMur(projet, id, "gauche", r, c))}
        />
        <FaceMur
          titre={faceDroite}
          valeur={m.revetementDroite}
          desactive={ro}
          testId="revetement-droite"
          onChange={(r, c) => onAppliquer(appliquerRevetementMur(projet, id, "droite", r, c))}
        />
        {!ro && (
          <button type="button" className="bouton" onClick={() => onAppliquer(inverserMur(projet, id))} title="Échange les deux faces du mur (couches et revêtements)">
            Inverser les faces du mur
          </button>
        )}
        <div className="infos">
          <Info label="Début" valeur={`${formatM(m.debut.x)} ; ${formatM(m.debut.y)}`} />
          <Info label="Fin" valeur={`${formatM(m.fin.x)} ; ${formatM(m.fin.y)}`} />
          <Info label="Ouvertures" valeur={String([...projet.portes, ...projet.fenetres].filter((o) => o.murId === id).length)} />
        </div>
        {effacer}
      </div>
    );
  }

  // ---------- Porte / fenêtre
  if (famille === "portes" || famille === "fenetres") {
    const o = projet[famille].find((x) => x.id === id);
    const mur = o && projet.murs.find((x) => x.id === o.murId);
    if (!o || !mur) return null;
    const L = longueurMur(mur);
    const fenetre = famille === "fenetres" ? projet.fenetres.find((x) => x.id === id) : undefined;
    const typeF = typeFenetre(fenetre?.typeId);
    const protection = fenetre?.protection ?? typeF?.protection ?? "aucune";
    const cat = famille === "portes" ? typePorte(o.typeId) : typeF;
    return (
      <div className="panneau-contenu" data-testid="proprietes">
        <h2>{NOMS[famille]}</h2>
        <ChampCatalogue
          label={famille === "portes" ? "Type de porte" : "Type de fenêtre"}
          valeur={o.typeId ?? ""}
          elements={famille === "portes" ? TYPES_PORTES : TYPES_FENETRES}
          aucun={o.typeId ? undefined : "Personnalisé (sans type)"}
          desactive={ro}
          testId={famille === "portes" ? "type-porte" : "type-fenetre"}
          onChange={(v) => v && onAppliquer(appliquerTypeOuverture(projet, famille, id, v))}
        />
        {cat?.description && <p className="note">{cat.description}</p>}
        {famille === "fenetres" && typeF?.fonctionnement !== "toit" && (
          <label className="champ">
            <span>Protection (côté extérieur)</span>
            <select
              value={protection}
              disabled={ro}
              data-testid="protection"
              onChange={(e) => maj("fenetres", id, { protection: e.target.value as Protection })}
            >
              {PROTECTIONS.map((p) => (
                <option key={p} value={p}>
                  {NOMS_PROTECTION[p]}
                </option>
              ))}
            </select>
          </label>
        )}
        <ChampNombre label="Largeur" valeur={o.largeur} min={0.3} max={Math.max(0.3, L - 0.1)} desactive={ro} onChange={(v) => maj(famille, id, { largeur: v })} />
        <ChampNombre label="Hauteur" valeur={o.hauteur} min={0.3} max={mur.hauteur - o.allege} desactive={ro} onChange={(v) => maj(famille, id, { hauteur: v })} />
        <ChampNombre label="Allège (hauteur du bas)" valeur={o.allege} min={0} max={Math.max(0, mur.hauteur - 0.3)} desactive={ro} onChange={(v) => maj(famille, id, { allege: v })} />
        <ChampNombre label="Position sur le mur" valeur={o.position} min={o.largeur / 2} max={L - o.largeur / 2} desactive={ro} onChange={(v) => maj(famille, id, { position: v })} />
        <ChampMateriau label="Matériau" valeur={o.materiau} desactive={ro} onChange={(v) => maj(famille, id, { materiau: v })} />
        <div className="infos">
          <Info label="Mur" valeur={`${formatM(L)} m de long`} />
        </div>
        {effacer}
      </div>
    );
  }

  // ---------- Pièce
  if (famille === "pieces") {
    const p = projet.pieces.find((x) => x.id === id);
    if (!p) return null;
    const perimetre = p.contour.reduce((s, a, i) => {
      const b = p.contour[(i + 1) % p.contour.length];
      return s + Math.hypot(b.x - a.x, b.y - a.y);
    }, 0);
    return (
      <div className="panneau-contenu" data-testid="proprietes">
        <h2>Pièce</h2>
        <ChampTexte label="Nom" valeur={p.nom} desactive={ro} onChange={(v) => maj("pieces", id, { nom: v })} />
        <ChampCatalogue
          label="Revêtement de sol"
          valeur={trouverSol(p.materiauSol)?.id ?? p.materiauSol}
          elements={SOLS}
          desactive={ro}
          testId="sol-piece"
          onChange={(v) => maj("pieces", id, { materiauSol: v })}
        />
        <div className="infos">
          <Info label="Surface" valeur={`${formatM(surfacePolygone(p.contour), 2)} m²`} />
          <Info label="Périmètre" valeur={`${formatM(perimetre)} m`} />
          <Info label="Sommets" valeur={String(p.contour.length)} />
          <Info label="Meubles dans la pièce" valeur={String(nbMeublesDans(projet, p.contour))} />
        </div>
        {!ro && onOuvrirBibliotheque && (
          <div className="actions-ligne">
            <button type="button" className="bouton petit" onClick={() => onOuvrirBibliotheque("mobilier")}>
              Meubler…
            </button>
            <button type="button" className="bouton petit" onClick={() => onOuvrirBibliotheque("sols")}>
              Autres sols…
            </button>
          </div>
        )}
        {effacer}
      </div>
    );
  }

  // ---------- Meuble / objet de décoration
  if (famille === "mobilier") {
    const m = projet.mobilier.find((x) => x.id === id);
    if (!m) return null;
    const o = objetCatalogue(m.catalogueId);
    const d = dimensionsMobilier(m);
    const appliquer = (p: Projet) => onAppliquer(p);
    return (
      <div className="panneau-contenu" data-testid="proprietes">
        <h2>{o?.nom ?? "Meuble"}</h2>
        {o && <p className="note">{o.categorie}{o.description ? ` — ${o.description}` : ""}</p>}
        <div className="ligne-champs">
          <ChampNombre label="Largeur" valeur={d.largeur} min={0.05} max={10} desactive={ro} onChange={(v) => maj("mobilier", id, { largeur: v })} />
          <ChampNombre label="Profondeur" valeur={d.profondeur} min={0.02} max={10} desactive={ro} onChange={(v) => maj("mobilier", id, { profondeur: v })} />
          <ChampNombre label="Hauteur" valeur={d.hauteur} min={0.01} max={6} desactive={ro} onChange={(v) => maj("mobilier", id, { hauteur: v })} />
          <ChampNombre label="Altitude" valeur={d.altitude} min={0} max={6} desactive={ro} onChange={(v) => maj("mobilier", id, { altitude: v })} />
        </div>
        <ChampNombre
          label="Rotation"
          valeur={m.rotation}
          min={-360}
          max={360}
          pas={1}
          unite="°"
          desactive={ro}
          onChange={(v) => maj("mobilier", id, { rotation: angleNormal(v) })}
        />
        {!ro && (
          <div className="actions-ligne">
            <button type="button" className="bouton petit" onClick={() => appliquer(tourner(projet, id, 15))} title="Tourner de 15° (touche T)">
              ↺ 15°
            </button>
            <button type="button" className="bouton petit" onClick={() => appliquer(tourner(projet, id, -15))} title="Tourner de -15° (Maj+T)">
              ↻ 15°
            </button>
            <button type="button" className="bouton petit" onClick={() => appliquer(tourner(projet, id, 90))} title="Tourner d'un quart de tour">
              ↺ 90°
            </button>
          </div>
        )}
        <label className="champ">
          <span>Couleur principale</span>
          <span className="champ-saisie">
            <input
              type="color"
              value={m.couleur ?? o?.couleurs.principal ?? "#b0b0b0"}
              disabled={ro}
              onChange={(e) => maj("mobilier", id, { couleur: e.target.value })}
            />
            {m.couleur && !ro && (
              <button type="button" className="bouton petit" onClick={() => maj("mobilier", id, { couleur: undefined })}>
                Couleur d&apos;origine
              </button>
            )}
          </span>
        </label>
        {!ro && (
          <div className="actions-colonne">
            <button
              type="button"
              className="bouton"
              onClick={() => {
                const r = dupliquer(projet, "mobilier", id);
                onAppliquer(r.projet);
                if (r.id) onSelection({ famille: "mobilier", id: r.id });
              }}
              title="Ctrl+D"
            >
              Dupliquer
            </button>
          </div>
        )}
        <div className="infos">
          <Info label="Position" valeur={`${formatM(m.x)} ; ${formatM(m.y)}`} />
          {o && <Info label="Classe IFC" valeur={o.ifc.classe} />}
        </div>
        {effacer}
      </div>
    );
  }

  // ---------- Dalle
  const d = projet.dalles.find((x) => x.id === id);
  if (!d) return null;
  return (
    <div className="panneau-contenu" data-testid="proprietes">
      <h2>Dalle</h2>
      <ChampNombre label="Épaisseur" valeur={d.epaisseur} min={0.05} max={2} pas={0.01} desactive={ro} onChange={(v) => maj("dalles", id, { epaisseur: v })} />
      <ChampMateriau label="Matériau" valeur={d.materiau} desactive={ro} onChange={(v) => maj("dalles", id, { materiau: v })} />
      <UsageDalle dalle={d} ro={ro} onChange={(c) => maj("dalles", id, c)} />
      <div className="infos">
        <Info label="Surface" valeur={`${formatM(surfacePolygone(d.contour), 2)} m²`} />
      </div>
      {effacer}
    </div>
  );
}

/** Nombre de meubles dont le centre est dans un contour */
function nbMeublesDans(projet: Projet, contour: { x: number; y: number }[]) {
  let n = 0;
  for (const m of projet.mobilier) {
    let dedans = false;
    for (let i = 0, j = contour.length - 1; i < contour.length; j = i++) {
      const a = contour[i];
      const b = contour[j];
      if (a.y > m.y !== b.y > m.y && m.x < ((b.x - a.x) * (m.y - a.y)) / (b.y - a.y) + a.x) dedans = !dedans;
    }
    if (dedans) n++;
  }
  return n;
}
