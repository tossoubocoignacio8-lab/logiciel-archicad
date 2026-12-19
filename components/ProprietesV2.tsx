"use client";
/**
 * ProprietesV2.tsx — propriétés des éléments V2 : escalier (calcul affiché, avertissements),
 * garde-corps, luminaire, rampe ; et usage / pente des dalles extérieures.
 */

import type { ReactNode } from "react";
import type { Dalle, Famille, Projet } from "@/lib/modele/schema";
import { USAGES_DALLE } from "@/lib/modele/schema";
import { modifier } from "@/lib/modele/operations";
import { formatM, surfacePolygone } from "@/lib/modele/geometrie";
import {
  MATERIAUX_ESCALIER,
  nomTemperature,
  REVETEMENTS_MARCHE,
  typeEscalier,
  typeGardeCorps,
  TYPES_ESCALIERS,
  TYPES_GARDE_CORPS,
  TYPES_LUMINAIRES,
  USAGES_GC,
} from "@/lib/catalogue/v2";
import { geoEscalier, controlerGardeCorps, exigencesEscalier } from "@/lib/garde-corps";
import { proprietesLuminaire } from "@/lib/eclairage";
import { calculerRampe } from "@/lib/pentes";
import { ChampCatalogue, ChampNombre, Info } from "./PanneauProprietes";

const cm = (v: number) => `${(v * 100).toFixed(1).replace(".", ",")} cm`;

type Props = {
  projet: Projet;
  famille: Famille;
  id: string;
  ro: boolean;
  onAppliquer: (p: Projet) => void;
  effacer: ReactNode;
};

/** Liste simple (valeur → libellé) */
function Choix<T extends string>(props: { label: string; valeur: T; options: [T, string][]; desactive?: boolean; testId?: string; onChange: (v: T) => void }) {
  return (
    <label className="champ">
      <span>{props.label}</span>
      <select value={props.valeur} disabled={props.desactive} data-testid={props.testId} onChange={(e) => props.onChange(e.target.value as T)}>
        {props.options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

function Avertissements({ liste }: { liste: string[] }) {
  if (!liste.length) return <p className="v2-ok">✓ Conforme aux règles</p>;
  return (
    <ul className="v2-avertissements" data-testid="avertissements-v2">
      {liste.map((a) => (
        <li key={a}>⚠ {a}</li>
      ))}
    </ul>
  );
}

export default function ProprietesV2({ projet, famille, id, ro, onAppliquer, effacer }: Props) {
  const maj = <F extends Famille>(f: F, champs: Partial<Projet[F][number]>) => onAppliquer(modifier(projet, f, id, champs));

  if (famille === "escaliers") {
    const e = projet.escaliers.find((x) => x.id === id);
    if (!e) return null;
    const g = geoEscalier(projet, e);
    const t = typeEscalier(e.catalogueId);
    const sansGC = exigencesEscalier(projet, e).length > 0 && e.gardeCorpsId === "aucun";
    return (
      <div className="panneau-contenu" data-testid="proprietes">
        <h2>Escalier</h2>
        <ChampCatalogue label="Type" valeur={e.catalogueId} elements={TYPES_ESCALIERS.map((x) => ({ id: x.id, nom: x.nom, categorie: x.categorie ?? "Escaliers" }))} desactive={ro} testId="type-escalier" onChange={(v) => maj("escaliers", { catalogueId: v, materiau: typeEscalier(v).materiau })} />
        <Choix label="Matériau" valeur={e.materiau ?? t.materiau} options={MATERIAUX_ESCALIER.map((m) => [m.id as "beton", m.nom])} desactive={ro} onChange={(v) => maj("escaliers", { materiau: v })} />
        <Choix label="Revêtement des marches" valeur={e.revetement ?? "aucun"} options={REVETEMENTS_MARCHE.map((m) => [m.id as "aucun", m.nom])} desactive={ro} onChange={(v) => maj("escaliers", { revetement: v })} />
        <ChampNombre label="Largeur" valeur={e.largeur} min={0.5} max={4} pas={0.05} desactive={ro} onChange={(v) => maj("escaliers", { largeur: v })} />
        <ChampNombre label="Rotation" valeur={e.rotation} min={-360} max={360} pas={90} unite="°" desactive={ro} onChange={(v) => maj("escaliers", { rotation: v })} />
        {g.forme !== "droit" && <Choix label="Sens du virage" valeur={e.sens} options={[["gauche", "À gauche"], ["droite", "À droite"]]} desactive={ro} onChange={(v) => maj("escaliers", { sens: v })} />}
        {g.forme === "helicoidal" && <ChampNombre label="Diamètre" valeur={e.diametre ?? t.diametre ?? 1.6} min={1} max={4} pas={0.1} desactive={ro} onChange={(v) => maj("escaliers", { diametre: v })} />}
        <Choix label="Main courante" valeur={e.mainCourante} options={[["droite", "À droite"], ["gauche", "À gauche"], ["deux", "Des deux côtés"], ["aucune", "Aucune"]]} desactive={ro} onChange={(v) => maj("escaliers", { mainCourante: v })} />
        <ChampCatalogue
          label="Garde-corps (côté vide et trémie)"
          valeur={e.gardeCorpsId ?? ""}
          elements={[...TYPES_GARDE_CORPS.map((x) => ({ id: x.id, nom: x.nom, categorie: x.categorie ?? "Garde-corps" })), { id: "aucun", nom: "Aucun (déconseillé)", categorie: "Autre" }]}
          aucun="Par défaut (barreaudage métal)"
          desactive={ro}
          onChange={(v) => maj("escaliers", { gardeCorpsId: v || undefined })}
        />
        <h3>Calcul automatique</h3>
        <div className="infos" data-testid="calcul-escalier">
          <Info label="Hauteur à monter" valeur={`${formatM(g.hauteur)} m`} />
          <Info label="Contremarches" valeur={`${g.nbContremarches} × ${cm(g.hauteurMarche)}`} />
          <Info label="Giron" valeur={cm(g.giron)} />
          <Info label="Blondel (2H + G)" valeur={cm(g.blondel)} />
          <Info label="Échappée" valeur={`${formatM(g.echappee)} m`} />
          <Info label="Trémie" valeur={g.tremie.length ? `${formatM(g.tremie.reduce((s, p) => s + surfacePolygone(p.contour), 0), 2)} m²` : "aucune"} />
        </div>
        <ChampNombre label="Hauteur de marche imposée (0 = auto)" valeur={e.hauteurMarche ?? 0} min={0} max={0.25} pas={0.005} desactive={ro} onChange={(v) => maj("escaliers", { hauteurMarche: v >= 0.1 ? v : undefined })} />
        <ChampNombre label="Giron imposé (0 = auto)" valeur={e.giron ?? 0} min={0} max={0.4} pas={0.01} desactive={ro} onChange={(v) => maj("escaliers", { giron: v >= 0.18 ? v : undefined })} />
        <Avertissements liste={[...g.avertissements, ...(sansGC ? ["Pas de garde-corps alors que la hauteur de chute dépasse 1 m."] : [])]} />
        {effacer}
      </div>
    );
  }

  if (famille === "gardeCorps") {
    const gc = projet.gardeCorps.find((x) => x.id === id);
    if (!gc) return null;
    const t = typeGardeCorps(gc.catalogueId);
    let L = 0;
    for (let i = 0; i + 1 < gc.points.length; i++) L += Math.hypot(gc.points[i + 1].x - gc.points[i].x, gc.points[i + 1].y - gc.points[i].y);
    return (
      <div className="panneau-contenu" data-testid="proprietes">
        <h2>Garde-corps</h2>
        <ChampCatalogue label="Type" valeur={gc.catalogueId} elements={TYPES_GARDE_CORPS.map((x) => ({ id: x.id, nom: x.nom, categorie: x.categorie ?? "Garde-corps" }))} desactive={ro} testId="type-garde-corps" onChange={(v) => maj("gardeCorps", { catalogueId: v })} />
        <Choix label="Usage" valeur={gc.usage} options={USAGES_GC.map((u) => [u.id as typeof gc.usage, u.nom])} desactive={ro} onChange={(v) => maj("gardeCorps", { usage: v })} />
        <ChampNombre label="Hauteur" valeur={gc.hauteur} min={0.3} max={3} pas={0.05} desactive={ro} onChange={(v) => maj("gardeCorps", { hauteur: v })} />
        <ChampNombre label="Altitude du pied (sur le niveau)" valeur={gc.altitude} min={-5} max={20} pas={0.05} desactive={ro} onChange={(v) => maj("gardeCorps", { altitude: v })} />
        <div className="infos">
          <Info label="Longueur" valeur={`${formatM(L)} m`} />
          <Info label="Remplissage" valeur={t.remplissage + (t.espacement ? ` (${Math.round(t.espacement * 100)} cm)` : "")} />
          <Info label="Main courante" valeur={t.mainCourante ? "oui" : "non"} />
        </div>
        <Avertissements liste={controlerGardeCorps(projet, gc)} />
        {effacer}
      </div>
    );
  }

  if (famille === "luminaires") {
    const l = projet.luminaires.find((x) => x.id === id);
    if (!l) return null;
    const p = proprietesLuminaire(projet, l);
    return (
      <div className="panneau-contenu" data-testid="proprietes">
        <h2>Luminaire</h2>
        <ChampCatalogue label="Type" valeur={l.catalogueId} elements={TYPES_LUMINAIRES.map((x) => ({ id: x.id, nom: x.nom, categorie: x.categorie ?? "Éclairage" }))} desactive={ro} testId="type-luminaire" onChange={(v) => maj("luminaires", { catalogueId: v, puissance: undefined, flux: undefined, temperature: undefined, hauteurPose: undefined })} />
        <ChampNombre label="Puissance" valeur={p.puissance} min={0.5} max={1000} pas={1} unite="W" desactive={ro} onChange={(v) => maj("luminaires", { puissance: v })} />
        <ChampNombre label="Flux lumineux" valeur={p.flux} min={10} max={100000} pas={50} unite="lm" desactive={ro} onChange={(v) => maj("luminaires", { flux: v })} />
        <Choix label="Couleur de lumière" valeur={String(p.temperature <= 3200 ? 2700 : p.temperature <= 4500 ? 4000 : 6000) as "2700"} options={[["2700", "Blanc chaud (2700 K)"], ["4000", "Blanc neutre (4000 K)"], ["6000", "Blanc froid (6000 K)"]]} desactive={ro} onChange={(v) => maj("luminaires", { temperature: Number(v) })} />
        <ChampNombre label="Hauteur de pose" valeur={p.hauteur} min={0} max={15} pas={0.05} desactive={ro} onChange={(v) => maj("luminaires", { hauteurPose: v })} />
        <ChampNombre label="Rotation" valeur={l.rotation} min={-360} max={360} pas={15} unite="°" desactive={ro} onChange={(v) => maj("luminaires", { rotation: v })} />
        <div className="infos">
          <Info label="Lumière" valeur={nomTemperature(p.temperature)} />
          <Info label="Efficacité" valeur={`${Math.round(p.flux / p.puissance)} lm/W`} />
          <Info label="Pose" valeur={p.type.pose + (p.exterieur ? " (extérieur)" : "")} />
        </div>
        {effacer}
      </div>
    );
  }

  if (famille === "rampes") {
    const r = projet.rampes.find((x) => x.id === id);
    if (!r) return null;
    const c = calculerRampe(projet, r);
    return (
      <div className="panneau-contenu" data-testid="proprietes">
        <h2>Rampe</h2>
        <Choix label="Type" valeur={r.type} options={[["pmr", "Rampe d'accès PMR"], ["garage", "Rampe de garage"], ["exterieure", "Rampe extérieure"]]} desactive={ro} onChange={(v) => maj("rampes", { type: v })} />
        <ChampNombre label="Largeur" valeur={r.largeur} min={0.6} max={10} pas={0.05} desactive={ro} onChange={(v) => maj("rampes", { largeur: v })} />
        <ChampNombre label="Altitude au début" valeur={r.zDebut} min={-10} max={10} pas={0.01} desactive={ro} onChange={(v) => maj("rampes", { zDebut: v })} />
        <ChampNombre label="Altitude à la fin" valeur={r.zFin} min={-10} max={10} pas={0.01} desactive={ro} onChange={(v) => maj("rampes", { zFin: v })} />
        <label className="case-dossier">
          <input type="checkbox" checked={r.gardeCorps} disabled={ro} onChange={(e) => maj("rampes", { gardeCorps: e.target.checked })} /> Main courante / garde-corps
        </label>
        <div className="infos" data-testid="calcul-rampe">
          <Info label="Longueur" valeur={`${formatM(c.longueur)} m`} />
          <Info label="Dénivelée" valeur={`${formatM(c.denivele)} m`} />
          <Info label="Pente" valeur={`${c.pente.toFixed(1).replace(".", ",")} % (max ${c.penteMax} %)`} />
          <Info label="Paliers de repos" valeur={String(c.paliers.length)} />
        </div>
        <Avertissements liste={c.avertissements} />
        {effacer}
      </div>
    );
  }
  return null;
}

/** Usage et pente d'écoulement d'une dalle (balcon, terrasse...) */
export function UsageDalle({ dalle, ro, onChange }: { dalle: Dalle; ro: boolean; onChange: (c: Partial<Dalle>) => void }) {
  const noms: Record<(typeof USAGES_DALLE)[number], string> = { plancher: "Plancher", dallage: "Dallage", balcon: "Balcon", loggia: "Loggia", terrasse: "Terrasse", coursive: "Coursive" };
  const ext = dalle.usage && dalle.usage !== "plancher" && dalle.usage !== "dallage";
  return (
    <>
      <Choix label="Usage" valeur={dalle.usage ?? "plancher"} options={USAGES_DALLE.map((u) => [u, noms[u]])} desactive={ro} testId="usage-dalle" onChange={(v) => onChange({ usage: v })} />
      {ext && <ChampNombre label="Pente d'écoulement" valeur={dalle.pente ?? 1.5} min={0} max={20} pas={0.5} unite="%" desactive={ro} onChange={(v) => onChange({ pente: v })} />}
    </>
  );
}
