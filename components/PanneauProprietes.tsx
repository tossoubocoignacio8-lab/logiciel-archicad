"use client";
/**
 * PanneauProprietes.tsx — affiche et modifie les propriétés de l'élément sélectionné
 * (ou les informations du projet si rien n'est sélectionné)
 */

import { useEffect, useState } from "react";
import { MATERIAUX, type Famille, type Projet, type Selection } from "@/lib/modele/schema";
import { formatM, longueurMur, surfacePolygone } from "@/lib/modele/geometrie";
import { changerLongueurMur, genererDalle, modifier, recadrerOuvertures, supprimer } from "@/lib/modele/operations";

type Props = {
  projet: Projet;
  selection: Selection;
  lectureSeule: boolean;
  onAppliquer: (p: Projet) => void;
  onSelection: (s: Selection) => void;
  onNouveau: (type: "vide" | "exemple") => void;
};

/**
 * Champ numérique : la valeur n'est appliquée qu'en quittant le champ
 * (ou avec Entrée), pour ne créer qu'une seule étape « Annuler ».
 */
function ChampNombre(props: {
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
  const valider = () => {
    const v = Number(texte.replace(",", "."));
    if (!Number.isFinite(v)) return setTexte(props.valeur.toFixed(2));
    const borne = Math.max(props.min ?? -1e6, Math.min(props.max ?? 1e6, v));
    if (Math.abs(borne - props.valeur) > 1e-6) props.onChange(Math.round(borne * 1000) / 1000);
    setTexte(borne.toFixed(2));
  };
  return (
    <label className="champ">
      <span>{props.label}</span>
      <span className="champ-saisie">
        <input
          type="number"
          inputMode="decimal"
          step={props.pas ?? 0.05}
          min={props.min}
          max={props.max}
          value={texte}
          disabled={props.desactive}
          onChange={(e) => setTexte(e.target.value)}
          onBlur={valider}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
        <em>{props.unite ?? "m"}</em>
      </span>
    </label>
  );
}

function ChampTexte(props: { label: string; valeur: string; desactive?: boolean; onChange: (v: string) => void }) {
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

function ChampMateriau(props: { label: string; valeur: string; desactive?: boolean; onChange: (v: string) => void }) {
  const options = MATERIAUX.includes(props.valeur as (typeof MATERIAUX)[number]) ? MATERIAUX : [props.valeur, ...MATERIAUX];
  return (
    <label className="champ">
      <span>{props.label}</span>
      <select value={props.valeur} disabled={props.desactive} onChange={(e) => props.onChange(e.target.value)}>
        {options.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
    </label>
  );
}

function Info({ label, valeur }: { label: string; valeur: string }) {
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
};

export default function PanneauProprietes({ projet, selection, lectureSeule, onAppliquer, onSelection, onNouveau }: Props) {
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
        <p className="astuce">Astuce : cliquez sur un élément du plan pour modifier ses propriétés.</p>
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

  // ---------- Mur
  if (famille === "murs") {
    const m = projet.murs.find((x) => x.id === id);
    if (!m) return null;
    return (
      <div className="panneau-contenu" data-testid="proprietes">
        <h2>Mur</h2>
        <ChampNombre label="Longueur" valeur={longueurMur(m)} min={0.1} max={200} desactive={ro} onChange={(v) => onAppliquer(changerLongueurMur(projet, id, v))} />
        <ChampNombre label="Épaisseur" valeur={m.epaisseur} min={0.05} max={1.5} pas={0.01} desactive={ro} onChange={(v) => maj("murs", id, { epaisseur: v })} />
        <ChampNombre label="Hauteur" valeur={m.hauteur} min={0.3} max={15} desactive={ro} onChange={(v) => maj("murs", id, { hauteur: v })} />
        <ChampMateriau label="Matériau" valeur={m.materiau} desactive={ro} onChange={(v) => maj("murs", id, { materiau: v })} />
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
    return (
      <div className="panneau-contenu" data-testid="proprietes">
        <h2>{NOMS[famille]}</h2>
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
        <ChampMateriau label="Revêtement de sol" valeur={p.materiauSol} desactive={ro} onChange={(v) => maj("pieces", id, { materiauSol: v })} />
        <div className="infos">
          <Info label="Surface" valeur={`${formatM(surfacePolygone(p.contour), 2)} m²`} />
          <Info label="Périmètre" valeur={`${formatM(perimetre)} m`} />
          <Info label="Sommets" valeur={String(p.contour.length)} />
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
      <div className="infos">
        <Info label="Surface" valeur={`${formatM(surfacePolygone(d.contour), 2)} m²`} />
      </div>
      {effacer}
    </div>
  );
}
