"use client";
/**
 * PanneauParcelle.tsx — « MA PARCELLE » (V1.8)
 * =============================================
 * Saisie de la parcelle avant la conception : forme (rectangle, côtés et angles, coordonnées des bornes,
 * levé DXF), surface calculée, nord (cercle à glisser ou angle), voies et côtés mitoyens, relief (altitudes
 * aux bornes), éléments existants, règles d'implantation de la commune (avec leur provenance),
 * aménagements extérieurs, puis implantation : variantes sans IA, déplacement et rotation de la maison,
 * contrôles en direct (reculs, emprise au sol, assainissement).
 */

import { useMemo, useRef, useState } from "react";
import type { Borne, Existant, Limite, Projet, Terrain } from "@/lib/modele/schema";
import { ExistantSchema, LimiteSchema, TerrainSchema, TYPES_EXISTANT } from "@/lib/modele/schema";
import { bornesDepuisCotes, bornesRectangle, cotesDepuisBornes, limitesCompletes, parcellePlan, penteParcelle, polygoneCroise, surfaceBornes, zoneConstructible } from "@/lib/parcelle/geometrie";
import { bilanImplantation, surParcelle } from "@/lib/parcelle/controles";
import { contoursDXF, type ContourDXF } from "@/lib/parcelle/dxf";
import { CLOTURES, OBJETS_EXTERIEURS } from "@/lib/parcelle/exterieurs";
import { implanter, NOMS_VARIANTES, preparerParcelle, replacerAmenagements, resumeParcelle, tournerSurParcelle, variantesPossibles, type VarianteImplantation } from "@/lib/parcelle/implanter";
import { empriseBatiment } from "@/lib/parcelle/batiment";
import { MENTION_DEFAUT_IMPLANTATION, REGLES_DEFAUT, REGLES_IMPLANTATION, regles, valeurRegle } from "@/lib/regles";
import { aireAnneau } from "@/lib/geo/polygones";
import { ChampNombre } from "./PanneauProprietes";

const f = (v: number, d = 2) => v.toFixed(d).replace(".", ",");
const NOMS_EXISTANTS: Record<Existant["type"], string> = {
  arbre: "Arbre à garder",
  construction: "Construction existante",
  puits: "Puits",
  poteau: "Poteau électrique",
  eau: "Arrivée d'eau (SONEB…)",
  electricite: "Arrivée d'électricité (SBEE…)",
  servitude: "Servitude de passage",
};

type Props = {
  projet: Projet;
  ro: boolean;
  onAppliquer: (p: Projet, libelle?: string) => void;
  onMessage: (t: string, erreur?: boolean) => void;
  onConcevoir: () => void;
};

/** Lit un nombre saisi (virgule ou point) */
const lire = (s: string) => {
  const v = Number(s.trim().replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(v) ? v : NaN;
};

export default function PanneauParcelle({ projet, ro, onAppliquer, onMessage, onConcevoir }: Props) {
  const t = useMemo(() => TerrainSchema.parse(projet.terrain ?? {}), [projet.terrain]);
  const actif = surParcelle(projet);
  const [ouvert, setOuvert] = useState<Record<string, boolean>>({ forme: true, orientation: true, cotes: true, implantation: true });
  const bascule = (k: string) => setOuvert((o) => ({ ...o, [k]: !o[k] }));

  /** Enregistre la parcelle (rotation et limites complétées) ; la maison et ses aménagements suivent */
  const changer = (t2: Partial<Terrain>, libelle: string) => {
    const nt = preparerParcelle({ ...t, ...t2 } as Terrain);
    onAppliquer({ ...projet, terrain: nt }, libelle);
  };
  const changerBornes = (bornes: Borne[], saisie: Terrain["saisie"], extra: Partial<Terrain> = {}) => {
    if (bornes.length < 3) return onMessage("Il faut au moins 3 bornes.", true);
    if (polygoneCroise(bornes)) return onMessage("Les limites se croisent : vérifiez l'ordre des bornes (dans le sens du contour).", true);
    const n = bornes.length;
    const limites = limitesCompletes({ ...t, limites: t.limites?.length === n ? t.limites : undefined, bornes } as Terrain, n);
    // nouvelle forme : la rotation est recalculée (voie principale en bas du plan)
    const nt = preparerParcelle({ ...t, ...extra, saisie, bornes: bornes.map((b, i) => ({ ...b, nom: b.nom || `B${i + 1}` })), limites, implantation: undefined } as Terrain, false);
    onAppliquer({ ...projet, terrain: nt }, "Parcelle saisie");
    onMessage(`Parcelle enregistrée : ${f(surfaceBornes(bornes))} m², ${n} bornes.`);
  };

  return (
    <div className="panneau-parcelle" data-testid="panneau-parcelle">
      <h2>Ma parcelle</h2>
      <p className="aide">
        Décrivez votre terrain : l&apos;IA conçoit ensuite la maison et le générateur l&apos;implante dans la zone constructible, en respectant les règles d&apos;implantation.
      </p>
      <Section titre="1. Forme et surface" cle="forme" ouvert={ouvert} bascule={bascule}>
        <SaisieForme t={t} ro={ro} onBornes={changerBornes} onMessage={onMessage} />
        {actif && (
          <p className="resultat" data-testid="surface-parcelle">
            Surface : <strong>{f(surfaceBornes(t.bornes!))} m²</strong> — {t.bornes!.length} bornes
          </p>
        )}
      </Section>
      {actif && (
        <>
          <Section titre="2. Orientation (nord)" cle="orientation" ouvert={ouvert} bascule={bascule}>
            <CadranNord valeur={t.nord} ro={ro} onChange={(v) => changer({ nord: v }, "Nord de la parcelle")} />
          </Section>
          <Section titre="3. Côtés : voies et mitoyens" cle="cotes" ouvert={ouvert} bascule={bascule}>
            <Cotes projet={projet} t={t} ro={ro} onChange={(limites) => changer({ limites, implantation: undefined }, "Côtés de la parcelle")} />
          </Section>
          <Section titre="4. Relief (altitudes aux bornes)" cle="relief" ouvert={ouvert} bascule={bascule}>
            <Relief projet={projet} t={t} ro={ro} onChange={(bornes) => changer({ bornes }, "Altitudes aux bornes")} />
          </Section>
          <Section titre="5. Éléments existants" cle="existants" ouvert={ouvert} bascule={bascule}>
            <Existants t={t} ro={ro} onChange={(existants) => changer({ existants }, "Éléments existants")} />
          </Section>
          <Section titre="6. Règles d'implantation" cle="regles" ouvert={ouvert} bascule={bascule}>
            <ReglesImplantation projet={projet} ro={ro} onAppliquer={onAppliquer} />
          </Section>
          <Section titre="7. Aménagements extérieurs" cle="exterieurs" ouvert={ouvert} bascule={bascule}>
            <Exterieurs projet={projet} t={t} ro={ro} onChange={changer} onAppliquer={onAppliquer} onMessage={onMessage} />
          </Section>
          <Section titre="8. Implantation de la maison" cle="implantation" ouvert={ouvert} bascule={bascule}>
            <Implantation projet={projet} t={t} ro={ro} onAppliquer={onAppliquer} onMessage={onMessage} onChange={changer} />
          </Section>
          <div className="parcelle-actions">
            <button type="button" className="bouton principal" data-testid="concevoir-sur-parcelle" disabled={ro} onClick={onConcevoir}>
              Concevoir la maison sur cette parcelle
            </button>
            <p className="aide">{resumeParcelle(projet)}</p>
          </div>
        </>
      )}
    </div>
  );
}

function Section(props: { titre: string; cle: string; ouvert: Record<string, boolean>; bascule: (k: string) => void; children: React.ReactNode }) {
  const o = props.ouvert[props.cle];
  return (
    <section className="parcelle-section" data-section={props.cle}>
      <button type="button" className="parcelle-titre" aria-expanded={!!o} onClick={() => props.bascule(props.cle)}>
        {o ? "▾" : "▸"} {props.titre}
      </button>
      {o && <div className="parcelle-contenu">{props.children}</div>}
    </section>
  );
}

// ============================================================================
// 1. Forme
// ============================================================================

function SaisieForme({ t, ro, onBornes, onMessage }: { t: Terrain; ro: boolean; onBornes: (b: Borne[], s: Terrain["saisie"], extra?: Partial<Terrain>) => void; onMessage: (m: string, e?: boolean) => void }) {
  const [mode, setMode] = useState<Terrain["saisie"]>(t.saisie ?? "rectangle");
  const [L, setL] = useState(f(t.bornes ? Math.max(...t.bornes.map((b) => b.x)) - Math.min(...t.bornes.map((b) => b.x)) : t.largeur));
  const [P, setP] = useState(f(t.bornes ? Math.max(...t.bornes.map((b) => b.y)) - Math.min(...t.bornes.map((b) => b.y)) : t.profondeur));
  const [cotes, setCotes] = useState<{ longueur: string; angle: string }[]>(() =>
    (t.cotesPolygone ?? (t.bornes ? cotesDepuisBornes(t.bornes) : [{ longueur: 20, angle: 90 }, { longueur: 25, angle: 90 }, { longueur: 20, angle: 90 }, { longueur: 25, angle: 90 }])).map((c) => ({ longueur: f(c.longueur), angle: f(c.angle, 1) })),
  );
  const [bornes, setBornes] = useState<{ nom: string; x: string; y: string }[]>(() =>
    (t.bornes ?? bornesRectangle(20, 25)).map((b, i) => ({ nom: b.nom || `B${i + 1}`, x: f(b.x, 3), y: f(b.y, 3) })),
  );
  const [dxf, setDxf] = useState<{ nom: string; contours: ContourDXF[]; choix: number } | null>(null);
  const fichier = useRef<HTMLInputElement>(null);

  const polygone = useMemo(() => {
    const c = cotes.map((x) => ({ longueur: lire(x.longueur), angle: lire(x.angle) }));
    if (c.length < 3 || c.some((x) => !(x.longueur > 0) || !(x.angle > 0 && x.angle < 360))) return null;
    return { cotes: c, ...bornesDepuisCotes(c) };
  }, [cotes]);

  return (
    <div className="saisie-forme">
      <div className="choix-saisie" role="radiogroup" aria-label="Mode de saisie">
        {(
          [
            ["rectangle", "Rectangle"],
            ["polygone", "Côtés et angles"],
            ["bornes", "Coordonnées des bornes"],
            ["dxf", "Levé DXF"],
          ] as const
        ).map(([id, nom]) => (
          <button key={id} type="button" role="radio" aria-checked={mode === id} className={mode === id ? "actif" : ""} data-saisie={id} onClick={() => setMode(id)}>
            {nom}
          </button>
        ))}
      </div>
      {mode === "rectangle" && (
        <div className="grille-2">
          <label className="champ">
            <span>Largeur (façade)</span>
            <span className="champ-saisie">
              <input data-testid="parcelle-largeur" inputMode="decimal" value={L} disabled={ro} onChange={(e) => setL(e.target.value)} />
              <em>m</em>
            </span>
          </label>
          <label className="champ">
            <span>Profondeur</span>
            <span className="champ-saisie">
              <input data-testid="parcelle-profondeur" inputMode="decimal" value={P} disabled={ro} onChange={(e) => setP(e.target.value)} />
              <em>m</em>
            </span>
          </label>
          <p className="aide">Surface : {Number.isFinite(lire(L) * lire(P)) ? f(lire(L) * lire(P)) : "—"} m²</p>
          <button
            type="button"
            className="bouton"
            data-testid="valider-rectangle"
            disabled={ro}
            onClick={() => {
              const l = lire(L), p = lire(P);
              if (!(l >= 4 && p >= 4 && l <= 1000 && p <= 1000)) return onMessage("Largeur et profondeur : entre 4 et 1 000 m.", true);
              onBornes(bornesRectangle(l, p), "rectangle", { largeur: l, profondeur: p });
            }}
          >
            Valider la parcelle
          </button>
        </div>
      )}
      {mode === "polygone" && (
        <div>
          <p className="aide">Partez de la borne B1, côté par côté, dans le sens inverse des aiguilles d&apos;une montre. L&apos;angle est l&apos;angle intérieur à l&apos;arrivée du côté.</p>
          <table className="tableau-saisie">
            <thead>
              <tr>
                <th>Côté</th>
                <th>Longueur (m)</th>
                <th>Angle (°)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {cotes.map((c, i) => (
                <tr key={i}>
                  <td>
                    B{i + 1}–B{((i + 1) % cotes.length) + 1}
                  </td>
                  <td>
                    <input inputMode="decimal" value={c.longueur} disabled={ro} onChange={(e) => setCotes(cotes.map((x, j) => (j === i ? { ...x, longueur: e.target.value } : x)))} />
                  </td>
                  <td>
                    <input inputMode="decimal" value={c.angle} disabled={ro} onChange={(e) => setCotes(cotes.map((x, j) => (j === i ? { ...x, angle: e.target.value } : x)))} />
                  </td>
                  <td>
                    {cotes.length > 3 && (
                      <button type="button" className="bouton petit" title="Supprimer ce côté" onClick={() => setCotes(cotes.filter((_, j) => j !== i))}>
                        ×
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="bouton petit" disabled={ro} onClick={() => setCotes([...cotes, { longueur: "10,00", angle: "90,0" }])}>
            + Côté
          </button>
          {polygone && (
            <p className={`aide${polygone.ecartFermeture > 0.05 || Math.abs(polygone.sommeAngles - polygone.sommeAttendue) > 0.5 ? " alerte" : ""}`} data-testid="fermeture-polygone">
              Somme des angles : {f(polygone.sommeAngles, 1)}° (attendu {f(polygone.sommeAttendue, 0)}°) — écart de fermeture : {f(polygone.ecartFermeture)} m — surface : {f(surfaceBornes(polygone.bornes))} m²
              {polygone.ecartFermeture > 0.05 ? " : le contour ne se referme pas, vérifiez les longueurs et les angles. Le dernier côté sera ajusté." : ""}
            </p>
          )}
          <button
            type="button"
            className="bouton"
            disabled={ro || !polygone}
            onClick={() => polygone && onBornes(polygone.bornes, "polygone", { cotesPolygone: polygone.cotes })}
          >
            Valider la parcelle
          </button>
        </div>
      )}
      {mode === "bornes" && (
        <div>
          <p className="aide">Coordonnées telles qu&apos;elles figurent sur le plan du géomètre (X vers l&apos;est, Y vers le nord du repère), bornes dans l&apos;ordre du contour.</p>
          <table className="tableau-saisie" data-testid="table-bornes">
            <thead>
              <tr>
                <th>Borne</th>
                <th>X (m)</th>
                <th>Y (m)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {bornes.map((b, i) => (
                <tr key={i}>
                  <td>
                    <input value={b.nom} disabled={ro} maxLength={12} onChange={(e) => setBornes(bornes.map((x, j) => (j === i ? { ...x, nom: e.target.value } : x)))} />
                  </td>
                  <td>
                    <input inputMode="decimal" value={b.x} disabled={ro} data-borne-x={i} onChange={(e) => setBornes(bornes.map((x, j) => (j === i ? { ...x, x: e.target.value } : x)))} />
                  </td>
                  <td>
                    <input inputMode="decimal" value={b.y} disabled={ro} data-borne-y={i} onChange={(e) => setBornes(bornes.map((x, j) => (j === i ? { ...x, y: e.target.value } : x)))} />
                  </td>
                  <td>
                    {bornes.length > 3 && (
                      <button type="button" className="bouton petit" title="Supprimer cette borne" onClick={() => setBornes(bornes.filter((_, j) => j !== i))}>
                        ×
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="bouton petit" disabled={ro} onClick={() => setBornes([...bornes, { nom: `B${bornes.length + 1}`, x: bornes.at(-1)?.x ?? "0", y: bornes.at(-1)?.y ?? "0" }])}>
            + Borne
          </button>
          <button
            type="button"
            className="bouton"
            data-testid="valider-bornes"
            disabled={ro}
            onClick={() => {
              const b = bornes.map((x) => ({ nom: x.nom.trim(), x: lire(x.x), y: lire(x.y) }));
              if (b.some((x) => !Number.isFinite(x.x) || !Number.isFinite(x.y))) return onMessage("Coordonnées illisibles : vérifiez les nombres saisis.", true);
              const z = t.bornes?.length === b.length ? t.bornes.map((x) => x.z) : [];
              onBornes(b.map((x, i) => ({ ...x, z: z[i] })), "bornes");
            }}
          >
            Valider la parcelle
          </button>
        </div>
      )}
      {mode === "dxf" && (
        <div>
          <p className="aide">Levé topographique au format DXF (texte). Le contour de la parcelle est reconnu s&apos;il est sur un calque « PARCELLE », « LIMITES », « CADASTRE »… sinon la plus grande polyligne fermée est proposée.</p>
          <input
            ref={fichier}
            type="file"
            accept=".dxf"
            data-testid="import-dxf"
            disabled={ro}
            onChange={async (e) => {
              const fi = e.target.files?.[0];
              if (!fi) return;
              const contours = contoursDXF(await fi.text());
              if (!contours.length) {
                setDxf(null);
                return onMessage("Aucun contour fermé trouvé dans ce fichier DXF.", true);
              }
              setDxf({ nom: fi.name, contours: contours.slice(0, 12), choix: 0 });
            }}
          />
          {dxf && (
            <div className="choix-dxf" data-testid="choix-dxf">
              <p>
                {dxf.contours.length} contour(s) fermé(s) dans « {dxf.nom} ». Contour proposé :
              </p>
              {dxf.contours.map((c, i) => (
                <label key={i} className="option">
                  <input type="radio" name="contour-dxf" checked={dxf.choix === i} onChange={() => setDxf({ ...dxf, choix: i })} /> calque « {c.calque} » — {c.points.length} sommets, {f(c.surface)} m²
                  {c.reconnu ? " (calque reconnu)" : ""}
                </label>
              ))}
              <button
                type="button"
                className="bouton"
                data-testid="confirmer-dxf"
                disabled={ro}
                onClick={() => {
                  const c = dxf.contours[dxf.choix];
                  onBornes(c.points.map((p, i) => ({ nom: `B${i + 1}`, x: p.x, y: p.y, z: p.z })), "dxf");
                  setDxf(null);
                  if (fichier.current) fichier.current.value = "";
                }}
              >
                Confirmer : c&apos;est bien ma parcelle
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 2. Nord : cercle à glisser ou angle en degrés
// ============================================================================

function CadranNord({ valeur, ro, onChange }: { valeur: number; ro: boolean; onChange: (v: number) => void }) {
  const [temp, setTemp] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const v = temp ?? valeur;
  const angleDe = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    let a = (Math.atan2(dx, -dy) * 180) / Math.PI;
    if (!e.shiftKey) a = Math.round(a);
    return Math.round((((a % 360) + 360) % 360) * 10) / 10;
  };
  const rad = (v * Math.PI) / 180;
  return (
    <div className="cadran-nord">
      <svg
        ref={ref}
        width="110"
        height="110"
        viewBox="-55 -55 110 110"
        data-testid="cadran-nord"
        role="slider"
        aria-label="Direction du nord"
        aria-valuenow={v}
        aria-valuemin={0}
        aria-valuemax={360}
        style={{ cursor: ro ? "default" : "grab", touchAction: "none" }}
        onPointerDown={(e) => {
          if (ro) return;
          (e.target as Element).setPointerCapture?.(e.pointerId);
          setTemp(angleDe(e));
        }}
        onPointerMove={(e) => temp !== null && setTemp(angleDe(e))}
        onPointerUp={() => {
          if (temp !== null && Math.abs(temp - valeur) > 0.05) onChange(temp);
          setTemp(null);
        }}
      >
        <circle r="50" fill="var(--fond-panneau, #fff)" stroke="currentColor" strokeOpacity="0.35" />
        {[0, 90, 180, 270].map((a) => (
          <line key={a} x1={0} y1={-50} x2={0} y2={-43} stroke="currentColor" strokeOpacity="0.5" transform={`rotate(${a})`} />
        ))}
        <g transform={`rotate(${v})`}>
          <path d="M 0 -44 L 8 0 L 0 -6 L -8 0 Z" fill="#c0392b" />
          <path d="M 0 44 L 8 0 L 0 6 L -8 0 Z" fill="currentColor" fillOpacity="0.35" />
          <text y="-30" x={10} fontSize="12" fontWeight="700" fill="#c0392b">
            N
          </text>
        </g>
        <text y="4" textAnchor="middle" fontSize="9" fill="currentColor" opacity="0.6">
          haut = Y
        </text>
      </svg>
      <div>
        <ChampNombre label="Nord (° depuis l'axe Y, sens horaire)" valeur={v} min={-360} max={360} pas={1} unite="°" desactive={ro} onChange={(x) => onChange(Math.round(((((x % 360) + 360) % 360)) * 10) / 10)} />
        <p className="aide">
          Glissez la flèche, ou saisissez l&apos;angle entre l&apos;axe Y du plan du géomètre et le nord (0° : le haut du plan est au nord). Les ombres de la 3D et l&apos;orientation des pièces en dépendent.
        </p>
        <p className="aide">
          Est : {f((((v + 90) % 360) + 360) % 360, 0)}° — Sud : {f((v + 180) % 360, 0)}° — Ouest : {f((v + 270) % 360, 0)}°
        </p>
      </div>
    </div>
  );
}

// ============================================================================
// 3. Côtés : voies, mitoyens
// ============================================================================

function Cotes({ projet, t, ro, onChange }: { projet: Projet; t: Terrain; ro: boolean; onChange: (l: Limite[]) => void }) {
  const pp = parcellePlan(projet);
  const limites = limitesCompletes(t, t.bornes!.length);
  const maj = (i: number, m: Partial<Limite>) => onChange(limites.map((l, j) => (j === i ? LimiteSchema.parse({ ...l, ...m }) : l)));
  const voies = limites.filter((l) => l.type === "voie");
  const R = regles(projet).implantation;
  return (
    <div>
      {voies.length >= 2 && (
        <p className="resultat" data-testid="parcelle-angle">
          Parcelle d&apos;angle : {voies.length} voies.
        </p>
      )}
      {!voies.length && <p className="aide alerte">Indiquez au moins un côté sur une voie : l&apos;entrée et l&apos;accès véhicule s&apos;y placent.</p>}
      <table className="tableau-saisie tableau-cotes" data-testid="table-cotes">
        <thead>
          <tr>
            <th>Côté</th>
            <th>Longueur</th>
            <th>Donne sur</th>
            <th>Détail</th>
          </tr>
        </thead>
        <tbody>
          {pp.limites.map((l, i) => (
            <tr key={i} data-cote={i}>
              <td>{l.nom}</td>
              <td>{f(l.longueur)} m</td>
              <td>
                <select value={l.type} disabled={ro} data-type-cote={i} onChange={(e) => maj(i, { type: e.target.value as Limite["type"] })}>
                  <option value="voie">une voie</option>
                  <option value="mitoyen">un voisin (mitoyen)</option>
                  <option value="libre">autre (espace libre)</option>
                </select>
              </td>
              <td>
                {l.type === "voie" && (
                  <span className="details-cote">
                    <input title="Largeur de la voie (m)" inputMode="decimal" defaultValue={f(l.largeurVoie)} disabled={ro} onBlur={(e) => Number.isFinite(lire(e.target.value)) && lire(e.target.value) > 0 && maj(i, { largeurVoie: lire(e.target.value) })} /> m
                    <select value={l.rang} disabled={ro} onChange={(e) => maj(i, { rang: e.target.value as Limite["rang"] })}>
                      <option value="principale">principale</option>
                      <option value="secondaire">secondaire</option>
                    </select>
                  </span>
                )}
                {l.type === "mitoyen" && (
                  <label title={R.constructionEnLimite >= 0.5 ? "Construire sur la limite (recul 0)" : "Le règlement n'autorise pas la construction en limite (règle modifiable)"}>
                    <input type="checkbox" checked={l.enLimite} disabled={ro || R.constructionEnLimite < 0.5} onChange={(e) => maj(i, { enLimite: e.target.checked })} /> construire en limite
                  </label>
                )}
                <em className="recul"> recul {f(l.recul)} m</em>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ============================================================================
// 4. Relief
// ============================================================================

function Relief({ projet, t, ro, onChange }: { projet: Projet; t: Terrain; ro: boolean; onChange: (b: Borne[]) => void }) {
  const pente = penteParcelle(parcellePlan(projet));
  const avecZ = t.bornes!.filter((b) => typeof b.z === "number").length;
  return (
    <div>
      <table className="tableau-saisie">
        <tbody>
          {t.bornes!.map((b, i) => (
            <tr key={i}>
              <td>{b.nom || `B${i + 1}`}</td>
              <td>
                <input
                  inputMode="decimal"
                  placeholder="altitude"
                  data-altitude={i}
                  defaultValue={typeof b.z === "number" ? f(b.z) : ""}
                  disabled={ro}
                  onBlur={(e) => {
                    const v = e.target.value.trim() === "" ? undefined : lire(e.target.value);
                    if (v !== undefined && !Number.isFinite(v)) return;
                    if (v === b.z) return;
                    onChange(t.bornes!.map((x, j) => (j === i ? { ...x, z: v } : x)));
                  }}
                />{" "}
                m
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="aide" data-testid="pente-parcelle">
        {avecZ >= 3 ? `Pente moyenne du terrain : ${f(pente * 100, 1)} % (plan moyen des altitudes) — le terrain en pente de la V2 est repris en 3D, aux coupes et au terrassement.` : "Saisissez l'altitude d'au moins 3 bornes pour un terrain en pente."}
      </p>
    </div>
  );
}

// ============================================================================
// 5. Existants
// ============================================================================

function Existants({ t, ro, onChange }: { t: Terrain; ro: boolean; onChange: (e: Existant[]) => void }) {
  const [type, setType] = useState<Existant["type"]>("arbre");
  const b = t.bornes!;
  const cx = b.reduce((s, q) => s + q.x, 0) / b.length, cy = b.reduce((s, q) => s + q.y, 0) / b.length;
  const maj = (i: number, m: Partial<Existant>) => onChange(t.existants.map((e, j) => (j === i ? ExistantSchema.parse({ ...e, ...m }) : e)));
  return (
    <div>
      <p className="aide">Coordonnées dans le repère du géomètre (comme les bornes). Vous pouvez aussi les glisser sur le plan.</p>
      {t.existants.map((e, i) => (
        <div key={e.id} className="ligne-existant" data-existant-ligne={e.type}>
          <strong>{NOMS_EXISTANTS[e.type]}</strong>
          <span>
            X <input inputMode="decimal" defaultValue={f(e.x)} disabled={ro} onBlur={(ev) => Number.isFinite(lire(ev.target.value)) && maj(i, { x: lire(ev.target.value) })} /> Y{" "}
            <input inputMode="decimal" defaultValue={f(e.y)} disabled={ro} onBlur={(ev) => Number.isFinite(lire(ev.target.value)) && maj(i, { y: lire(ev.target.value) })} />
          </span>
          {e.type === "arbre" && (
            <span>
              rayon <input inputMode="decimal" defaultValue={f(e.rayon)} disabled={ro} onBlur={(ev) => lire(ev.target.value) > 0 && maj(i, { rayon: lire(ev.target.value) })} /> m
            </span>
          )}
          {(e.type === "construction" || e.type === "servitude") && (
            <span>
              {e.type === "construction" ? "dimensions" : "largeur"} <input inputMode="decimal" defaultValue={f(e.largeur)} disabled={ro} onBlur={(ev) => lire(ev.target.value) > 0 && maj(i, { largeur: lire(ev.target.value) })} />
              {e.type === "construction" && (
                <>
                  {" "}× <input inputMode="decimal" defaultValue={f(e.profondeur)} disabled={ro} onBlur={(ev) => lire(ev.target.value) > 0 && maj(i, { profondeur: lire(ev.target.value) })} />
                </>
              )}{" "}
              m
            </span>
          )}
          {e.type === "servitude" && (
            <span>
              jusqu&apos;à X <input inputMode="decimal" defaultValue={f(e.x2 ?? e.x)} disabled={ro} onBlur={(ev) => Number.isFinite(lire(ev.target.value)) && maj(i, { x2: lire(ev.target.value) })} /> Y{" "}
              <input inputMode="decimal" defaultValue={f(e.y2 ?? e.y)} disabled={ro} onBlur={(ev) => Number.isFinite(lire(ev.target.value)) && maj(i, { y2: lire(ev.target.value) })} />
            </span>
          )}
          {(e.type === "arbre" || e.type === "construction") && (
            <label>
              <input type="checkbox" checked={e.garder} disabled={ro} onChange={(ev) => maj(i, { garder: ev.target.checked })} /> à garder
            </label>
          )}
          <button type="button" className="bouton petit" disabled={ro} title="Supprimer" onClick={() => onChange(t.existants.filter((_, j) => j !== i))}>
            ×
          </button>
        </div>
      ))}
      <div className="ajout-existant">
        <select value={type} onChange={(e) => setType(e.target.value as Existant["type"])} data-testid="type-existant">
          {TYPES_EXISTANT.map((x) => (
            <option key={x} value={x}>
              {NOMS_EXISTANTS[x]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="bouton petit"
          data-testid="ajouter-existant"
          disabled={ro}
          onClick={() => {
            const id = `existant-${Date.now().toString(36)}`;
            onChange([...t.existants, ExistantSchema.parse({ id, type, x: Math.round(cx * 100) / 100, y: Math.round(cy * 100) / 100, x2: type === "servitude" ? Math.round(cx * 100) / 100 + 8 : undefined, y2: type === "servitude" ? Math.round(cy * 100) / 100 : undefined, largeur: type === "servitude" ? 3 : 4 })]);
          }}
        >
          + Ajouter
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// 6. Règles d'implantation (valeurs par défaut ou saisies, avec leur provenance)
// ============================================================================

function ReglesImplantation({ projet, ro, onAppliquer }: { projet: Projet; ro: boolean; onAppliquer: (p: Projet, l?: string) => void }) {
  const R = regles(projet);
  const saisies = REGLES_IMPLANTATION.filter((r) => projet.regles?.[r.cle] !== undefined).length;
  return (
    <div data-testid="regles-implantation">
      <p className="mention-defaut">{MENTION_DEFAUT_IMPLANTATION}. Remplacez-les par les règles de votre commune ou de votre lotissement.</p>
      {REGLES_IMPLANTATION.map((r) => {
        const v = valeurRegle(R, r.cle);
        const defaut = valeurRegle(REGLES_DEFAUT, r.cle);
        const saisie = projet.regles?.[r.cle] !== undefined;
        return (
          <div key={r.cle} className="regle-ligne" data-regle={r.cle}>
            <ChampNombre
              label={r.nom}
              valeur={v}
              pas={r.unite === "%" ? 1 : r.unite === "" ? 1 : 0.5}
              unite={r.unite || " "}
              desactive={ro}
              onChange={(x) => {
                const regl = { ...(projet.regles ?? {}) };
                regl[r.cle] = x;
                onAppliquer({ ...projet, regles: regl }, "Règle d'implantation");
              }}
            />
            <em className={saisie ? "provenance saisie" : "provenance"}>{saisie ? "saisie par l'utilisateur" : "valeur par défaut"}</em>
            {saisie && (
              <button
                type="button"
                className="bouton petit"
                title={`Revenir à la valeur par défaut (${f(defaut)})`}
                disabled={ro}
                onClick={() => {
                  const regl = { ...(projet.regles ?? {}) };
                  delete regl[r.cle];
                  onAppliquer({ ...projet, regles: regl }, "Règle d'implantation par défaut");
                }}
              >
                ↺
              </button>
            )}
          </div>
        );
      })}
      <p className="aide">{saisies ? `${saisies} règle(s) saisie(s) par l'utilisateur.` : "Toutes les règles sont des valeurs par défaut."} Elles sont reprises dans la planche « Normes, hypothèses et limites » du dossier.</p>
    </div>
  );
}

// ============================================================================
// 7. Aménagements extérieurs
// ============================================================================

function Exterieurs({
  projet,
  t,
  ro,
  onChange,
  onAppliquer,
  onMessage,
}: {
  projet: Projet;
  t: Terrain;
  ro: boolean;
  onChange: (t: Partial<Terrain>, l: string) => void;
  onAppliquer: (p: Projet, l?: string) => void;
  onMessage: (m: string, e?: boolean) => void;
}) {
  return (
    <div>
      <label className="champ">
        <span>Clôture</span>
        <select value={t.clotureMateriau} disabled={ro} data-testid="materiau-cloture" onChange={(e) => onChange({ clotureMateriau: e.target.value as Terrain["clotureMateriau"] }, "Clôture")}>
          {CLOTURES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nom}
            </option>
          ))}
        </select>
      </label>
      <ChampNombre label="Hauteur de la clôture" valeur={t.clotureHauteur} min={0.5} max={4} pas={0.1} desactive={ro} onChange={(v) => onChange({ clotureHauteur: v }, "Hauteur de la clôture")} />
      <ChampNombre label="Places de stationnement" valeur={t.places} min={0} max={6} pas={1} unite="pl." desactive={ro} onChange={(v) => onChange({ places: Math.round(v) }, "Places de stationnement")} />
      <label className="option">
        <input type="checkbox" checked={t.voisins3D} disabled={ro} onChange={(e) => onChange({ voisins3D: e.target.checked }, "Volumes voisins")} /> Voie et volumes voisins simplifiés en 3D
      </label>
      <button
        type="button"
        className="bouton"
        data-testid="replacer-amenagements"
        disabled={ro || !empriseBatiment(projet).length}
        onClick={() => {
          const r = replacerAmenagements({ ...projet, terrain: { ...t, amenagements: t.amenagements.filter((a) => !a.auto) } });
          onAppliquer(r.projet, "Aménagements replacés");
          onMessage(r.avertissements.length ? r.avertissements.join(" ") : "Portail, portillon, allée, stationnement, fosse, puisard, terrasse et jardin replacés.", r.avertissements.length > 0);
        }}
      >
        Placer les aménagements automatiquement
      </button>
      <AjoutExterieur projet={projet} t={t} ro={ro} onChange={onChange} />
      <p className="aide">Portail, portillon, allée, stationnement, cour, terrasse, jardin, fosse et puisard viennent du catalogue des extérieurs (catalogue/exterieurs.json) et se déplacent à la main sur le plan (onglet Ma parcelle). Un objet déplacé à la main n&apos;est plus replacé automatiquement.</p>
      {t.amenagements.length > 0 && (
        <ul className="liste-amenagements" data-testid="liste-amenagements">
          {t.amenagements.map((a) => (
            <li key={a.id}>
              {a.type === "stationnement" ? `Stationnement (${a.places ?? 1} place${(a.places ?? 1) > 1 ? "s" : ""})` : a.type.charAt(0).toUpperCase() + a.type.slice(1)} {a.auto ? "" : "(placé à la main)"}
              <button type="button" className="bouton petit" disabled={ro} title="Supprimer" onClick={() => onChange({ amenagements: t.amenagements.filter((x) => x.id !== a.id) }, "Aménagement supprimé")}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Ajout à la main d'un objet du catalogue des extérieurs, au centre de la parcelle */
function AjoutExterieur({ projet, t, ro, onChange }: { projet: Projet; t: Terrain; ro: boolean; onChange: (t: Partial<Terrain>, l: string) => void }) {
  const [id, setId] = useState(OBJETS_EXTERIEURS[0]?.id ?? "");
  const ajouter = () => {
    const o = OBJETS_EXTERIEURS.find((x) => x.id === id);
    if (!o) return;
    const pp = parcellePlan(projet);
    const c = pp.contour.reduce((s, q) => ({ x: s.x + q.x / pp.contour.length, y: s.y + q.y / pp.contour.length }), { x: 0, y: 0 });
    const g = pp.versGeo(c);
    const a = { id: `ext-${Date.now().toString(36)}`, type: o.type, catalogueId: o.id, x: g.x, y: g.y, largeur: o.largeur, profondeur: o.profondeur, rotation: 0, auto: false, ...(o.type === "stationnement" ? { places: 1 } : {}), ...(o.type === "fosse" ? { volume: 3 } : {}) };
    onChange({ amenagements: [...t.amenagements, a] }, `Ajout : ${o.nom}`);
  };
  return (
    <div className="ligne-ajout">
      <select value={id} disabled={ro} data-testid="catalogue-exterieurs" onChange={(e) => setId(e.target.value)} aria-label="Objet du catalogue des extérieurs">
        {OBJETS_EXTERIEURS.map((o) => (
          <option key={o.id} value={o.id}>
            {o.nom}
          </option>
        ))}
      </select>
      <button type="button" className="bouton" disabled={ro} data-testid="ajouter-exterieur" onClick={ajouter}>
        Ajouter
      </button>
    </div>
  );
}

// ============================================================================
// 8. Implantation : variantes, rotation, contrôles en direct
// ============================================================================

function Implantation({ projet, t, ro, onAppliquer, onMessage, onChange }: { projet: Projet; t: Terrain; ro: boolean; onAppliquer: (p: Projet, l?: string) => void; onMessage: (m: string, e?: boolean) => void; onChange: (t: Partial<Terrain>, l: string) => void }) {
  const b = bilanImplantation(projet);
  const aMaison = empriseBatiment(projet).length > 0;
  const [variantes, setVariantes] = useState<VarianteImplantation[] | null>(null);
  const zone = b?.zone ? aireAnneau(b.zone.contour) : (zoneConstructible(parcellePlan(projet)) ? aireAnneau(zoneConstructible(parcellePlan(projet))!.contour) : 0);
  const appliquerVariante = (v: VarianteImplantation) => {
    const r = implanter(projet, v);
    if (!r.ok) return onMessage(r.avertissements.join(" "), true);
    onAppliquer(r.projet, `Implantation : ${NOMS_VARIANTES[r.variante]}`);
    onMessage(`Implantation « ${NOMS_VARIANTES[r.variante]} »${r.avertissements.length ? ` — ${r.avertissements.join(" ")}` : "."}`, r.avertissements.length > 0 && !r.ok);
  };
  return (
    <div data-testid="implantation">
      <label className="champ">
        <span>Séjour orienté de préférence vers</span>
        <select value={t.orientationSejour} disabled={ro} data-testid="orientation-sejour" onChange={(e) => onChange({ orientationSejour: e.target.value as Terrain["orientationSejour"] }, "Orientation préférée")}>
          <option value="auto">automatique (nord ou sud, moins de soleil direct)</option>
          <option value="nord">le nord</option>
          <option value="sud">le sud</option>
          <option value="est">l&apos;est</option>
          <option value="ouest">l&apos;ouest</option>
        </select>
      </label>
      <table className="tableau-bilan" data-testid="bilan-implantation">
        <tbody>
          <tr>
            <td>Surface de la parcelle</td>
            <td>{f(b?.parcelle.surface ?? surfaceBornes(t.bornes!))} m²</td>
          </tr>
          <tr>
            <td>Zone constructible</td>
            <td>{f(zone)} m²</td>
          </tr>
          {b && aMaison && (
            <>
              <tr>
                <td>Emprise au sol</td>
                <td>{f(b.emprise)} m²</td>
              </tr>
              <tr className={b.ces > b.cesMax ? "ko" : ""}>
                <td>Coefficient d&apos;emprise au sol</td>
                <td>
                  {f(b.ces, 1)} % (max. {f(b.cesMax, 0)} %)
                </td>
              </tr>
              <tr>
                <td>Espaces libres</td>
                <td>{f(b.espacesLibres)} m²</td>
              </tr>
            </>
          )}
        </tbody>
      </table>
      {b && aMaison && (
        <>
          <h4>Distances aux limites (en direct)</h4>
          <ul className="distances" data-testid="distances-texte">
            {b.distances.map((d) => (
              <li key={d.limite.i} className={d.ok ? "ok" : "ko"}>
                {d.limite.nom} ({d.limite.type === "voie" ? "voie" : d.limite.type === "mitoyen" ? (d.limite.enLimite ? "en limite" : "mitoyen") : "libre"}) : {f(d.distance)} m {d.ok ? "✓" : `✗ (minimum ${f(d.recul)} m)`}
              </li>
            ))}
          </ul>
          {b.problemes.length > 0 ? (
            <ul className="problemes-implantation" data-testid="alertes-implantation">
              {b.problemes.map((p, i) => (
                <li key={i} className={p.gravite}>
                  {p.gravite === "erreur" ? "⚠ " : "• "}
                  {p.message}
                </li>
              ))}
            </ul>
          ) : (
            <p className="resultat ok" data-testid="implantation-ok">
              Implantation conforme aux règles saisies.
            </p>
          )}
          <h4>Variantes d&apos;implantation (sans IA)</h4>
          <div className="variantes-implantation">
            {(variantes ?? (["devant", "centre", "fond"] as VarianteImplantation[])).map((v) => (
              <button key={v} type="button" className={`bouton petit${t.variante === v ? " actif" : ""}`} data-variante-implantation={v} disabled={ro} onClick={() => appliquerVariante(v)}>
                {NOMS_VARIANTES[v]}
              </button>
            ))}
            {!variantes && (
              <button
                type="button"
                className="bouton petit"
                data-testid="chercher-variantes"
                disabled={ro}
                onClick={() => {
                  const vs = variantesPossibles(projet).map((x) => x.variante);
                  setVariantes(vs);
                  onMessage(vs.length ? `${vs.length} variante(s) d'implantation possibles.` : "Aucune implantation possible : la maison ne tient pas dans la zone constructible.", !vs.length);
                }}
              >
                Toutes les variantes possibles…
              </button>
            )}
          </div>
          <h4>Faire pivoter la maison sur la parcelle</h4>
          <div className="rotation-maison">
            {[-90, -5, -1, 1, 5, 90].map((d) => (
              <button key={d} type="button" className="bouton petit" data-rotation={d} disabled={ro} onClick={() => onAppliquer(tournerSurParcelle(projet, d), `Rotation de ${d}°`)}>
                {d > 0 ? `+${d}°` : `${d}°`}
              </button>
            ))}
          </div>
          <p className="aide">Glissez la maison sur le plan pour la déplacer : les distances aux limites et les alertes se mettent à jour en direct.</p>
        </>
      )}
      {!aMaison && <p className="aide">Pas encore de maison : cliquez sur « Concevoir la maison sur cette parcelle », ou dessinez-la puis implantez-la ici.</p>}
      <label className="option verif-geometre">
        <input type="checkbox" checked={t.implantationVerifiee} disabled={ro} data-testid="parcelle-verifiee" onChange={(e) => onChange({ implantationVerifiee: e.target.checked }, "Parcelle vérifiée par un géomètre")} /> Parcelle vérifiée par un géomètre
      </label>
      <p className="aide">Tant que cette case n&apos;est pas cochée, le plan d&apos;implantation du dossier porte la mention « DOCUMENT INDICATIF ».</p>
    </div>
  );
}
