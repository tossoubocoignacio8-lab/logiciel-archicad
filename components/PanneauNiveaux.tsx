"use client";
/**
 * PanneauNiveaux.tsx — niveaux du projet (sous-sol, RDC, R+1… terrasse), terrain naturel,
 * règles modifiables, et actions automatiques (garde-corps manquants, éclairage).
 * Exporte aussi le sélecteur de niveau toujours visible au-dessus du plan 2D.
 */

import { useMemo } from "react";
import type { Niveau, Projet, TypeNiveau } from "@/lib/modele/schema";
import { TYPES_NIVEAU } from "@/lib/modele/schema";
import { ajouterNiveau, dupliquerNiveau, infosNiveau, modifierNiveau, niveauActif, niveauxTries, supprimerNiveau, texteAltitude } from "@/lib/niveaux";
import { MENTION_DEFAUT_CLIMAT, REGLES_MODIFIABLES, REGLES_DEFAUT, regles, valeurRegle } from "@/lib/regles";
import { directionTexte, VILLE_DEFAUT, VILLES } from "@/lib/climat";
import { nomAnnexe } from "@/lib/climat/annexes";
import { altitudesPourPente, terrassement, terrainComplet } from "@/lib/pentes";
import { oublisGardeCorps, poserGardeCorpsManquants } from "@/lib/garde-corps";
import { bilanEclairage, placerEclairage } from "@/lib/eclairage";
import { ChampNombre, ChampTexte, Info } from "./PanneauProprietes";

const NOMS_TYPES: Record<TypeNiveau, string> = { "sous-sol": "Sous-sol", "vide-sanitaire": "Vide sanitaire", rdc: "Rez-de-chaussée", etage: "Étage", terrasse: "Terrasse" };
const m2 = (v: number) => v.toFixed(2).replace(".", ",");

type Props = {
  projet: Projet;
  ro: boolean;
  onAppliquer: (p: Projet, libelle?: string) => void;
  onMessage: (t: string, erreur?: boolean) => void;
};

/** Sélecteur de niveau (au-dessus du plan) : niveau actif, ajout, duplication, calque fantôme */
export function SelecteurNiveau({ projet, ro, onAppliquer, fantome, onFantome }: Omit<Props, "onMessage"> & { fantome: boolean; onFantome: (v: boolean) => void }) {
  const actif = niveauActif(projet);
  const liste = [...niveauxTries(projet)].reverse();
  const activer = (id: string) => onAppliquer({ ...projet, niveauActif: id }, "Changement de niveau");
  return (
    <div className="selecteur-niveau" data-testid="selecteur-niveau">
      <label>
        <span>Niveau</span>
        <select value={actif.id} onChange={(e) => activer(e.target.value)} data-testid="niveau-actif">
          {liste.map((n) => (
            <option key={n.id} value={n.id}>
              {n.nom} ({texteAltitude(n.altitude)})
            </option>
          ))}
        </select>
      </label>
      {!ro && (
        <>
          <button type="button" className="bouton petit" title="Ajouter un niveau au-dessus" data-testid="niveau-dessus" onClick={() => { const r = ajouterNiveau(projet, "dessus", actif.id); onAppliquer({ ...r.projet, niveauActif: r.id }, "Niveau ajouté au-dessus"); }}>
            + Au-dessus
          </button>
          <button type="button" className="bouton petit" title="Ajouter un niveau en dessous" onClick={() => { const r = ajouterNiveau(projet, "dessous", actif.id); onAppliquer({ ...r.projet, niveauActif: r.id }, "Niveau ajouté en dessous"); }}>
            + En dessous
          </button>
          <button type="button" className="bouton petit" title="Dupliquer ce niveau (murs, pièces, menuiseries) au-dessus du dernier" data-testid="niveau-dupliquer" onClick={() => { const r = dupliquerNiveau(projet, actif.id); onAppliquer({ ...r.projet, niveauActif: r.id }, "Niveau dupliqué"); }}>
            Dupliquer
          </button>
        </>
      )}
      <label className="case-fantome" title="Afficher le niveau inférieur en transparence">
        <input type="checkbox" checked={fantome} onChange={(e) => onFantome(e.target.checked)} /> Niveau inférieur
      </label>
    </div>
  );
}

export default function PanneauNiveaux({ projet, ro, onAppliquer, onMessage }: Props) {
  const liste = [...niveauxTries(projet)].reverse();
  const actif = niveauActif(projet);
  const R = regles(projet);
  const t = terrainComplet(projet);
  const terr = useMemo(() => terrassement(projet), [projet]);
  const oublis = useMemo(() => oublisGardeCorps(projet), [projet]);
  const eclairage = bilanEclairage(projet);
  const majNiveau = (id: string, patch: Partial<Niveau>) => onAppliquer(modifierNiveau(projet, id, patch), "Niveau modifié");
  const majTerrain = (patch: Partial<NonNullable<Projet["terrain"]>>) => onAppliquer({ ...projet, terrain: { ...t, ...patch } }, "Terrain modifié");
  const a = t.altitudes;

  return (
    <div className="panneau-contenu" data-testid="panneau-niveaux">
      <h2>Niveaux</h2>
      <p className="astuce">Référence ±0,00 = sol fini du rez-de-chaussée. Les altitudes se recalculent quand on change une hauteur d&apos;étage ou une dalle.</p>
      <ol className="liste-niveaux">
        {liste.map((n) => {
          const inf = infosNiveau(n, projet);
          return (
            <li key={n.id} className={n.id === actif.id ? "actif" : ""} data-niveau={n.id}>
              <div className="entete-niveau">
                <button type="button" className="lien" onClick={() => onAppliquer({ ...projet, niveauActif: n.id }, "Changement de niveau")}>
                  <strong>{n.nom}</strong> <em>{texteAltitude(n.altitude)}</em>
                </button>
                {!ro && projet.niveaux.length > 1 && (
                  <button type="button" className="bouton petit danger" title="Supprimer ce niveau et ses éléments" onClick={() => confirm(`Supprimer « ${n.nom} » et tout son contenu ?`) && onAppliquer(supprimerNiveau(projet, n.id), "Niveau supprimé")}>
                    ✕
                  </button>
                )}
              </div>
              {n.id === actif.id && (
                <div className="details-niveau">
                  <ChampTexte label="Nom" valeur={n.nom} desactive={ro} onChange={(nom) => majNiveau(n.id, { nom })} />
                  <label className="champ">
                    <span>Type</span>
                    <select value={n.type ?? "etage"} disabled={ro} onChange={(e) => majNiveau(n.id, { type: e.target.value as TypeNiveau })}>
                      {TYPES_NIVEAU.map((ty) => (
                        <option key={ty} value={ty}>
                          {NOMS_TYPES[ty]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <ChampNombre label="Hauteur d'étage (sol à sol − dalle)" valeur={inf.hauteurEtage} min={0.3} max={10} pas={0.05} desactive={ro} onChange={(v) => majNiveau(n.id, { hauteurEtage: v })} />
                  <ChampNombre label="Épaisseur de dalle" valeur={inf.epaisseurDalle} min={0.05} max={1} pas={0.01} desactive={ro} onChange={(v) => majNiveau(n.id, { epaisseurDalle: v })} />
                  <ChampNombre label="Faux plafond" valeur={inf.fauxPlafond} min={0} max={1.5} pas={0.05} desactive={ro} onChange={(v) => majNiveau(n.id, { fauxPlafond: v })} />
                  <div className="infos">
                    <Info label="Altitude" valeur={texteAltitude(n.altitude)} />
                    <Info label="Hauteur sous plafond" valeur={`${m2(inf.hsp)} m`} />
                    <Info label="Niveau suivant à" valeur={texteAltitude(n.altitude + inf.pas)} />
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {!ro && (
        <div className="actions-ligne">
          <button type="button" className="bouton" onClick={() => { const r = ajouterNiveau(projet, "dessus", liste[0]?.id); onAppliquer({ ...r.projet, niveauActif: r.id }, "Niveau ajouté"); }}>
            + Étage au-dessus
          </button>
          <button type="button" className="bouton" onClick={() => { const r = ajouterNiveau(projet, "dessus", liste[0]?.id, "terrasse"); onAppliquer({ ...r.projet, niveauActif: r.id }, "Terrasse ajoutée"); }}>
            + Terrasse
          </button>
          <button type="button" className="bouton" onClick={() => { const r = ajouterNiveau(projet, "dessous", liste[liste.length - 1]?.id, "sous-sol"); onAppliquer({ ...r.projet, niveauActif: r.id }, "Sous-sol ajouté"); }}>
            + Sous-sol
          </button>
        </div>
      )}

      <h3>Sécurité et équipements</h3>
      <div className="infos">
        <Info label="Garde-corps manquants" valeur={oublis.length ? `${oublis.length} (${m2(oublis.reduce((s, o) => s + o.longueur, 0))} m)` : "aucun"} />
        <Info label="Points lumineux" valeur={`${eclairage.points} (${eclairage.puissance} W)`} />
      </div>
      {!ro && (
        <div className="actions-colonne">
          <button type="button" className="bouton" data-testid="poser-garde-corps" disabled={!oublis.length} onClick={() => { const r = poserGardeCorpsManquants(projet); onAppliquer(r.projet, "Garde-corps posés"); onMessage(`${r.poses} garde-corps posé(s).`); }}>
            Poser les garde-corps manquants
          </button>
          <button type="button" className="bouton" data-testid="placer-eclairage" onClick={() => { const r = placerEclairage(projet); onAppliquer(r.projet, "Éclairage placé"); onMessage(r.ajoutes ? `${r.ajoutes} luminaire(s) placé(s).` : "Chaque pièce a déjà son éclairage."); }}>
            Placer l&apos;éclairage automatiquement
          </button>
        </div>
      )}

      <h3>Terrain</h3>
      <ChampNombre label="Altitude du terrain naturel" valeur={t.altitudeTN ?? R.niveaux.altitudeTerrainNaturel} min={-30} max={30} pas={0.05} desactive={ro} onChange={(v) => majTerrain({ altitudeTN: v })} />
      <label className="case-dossier">
        <input type="checkbox" checked={!!a} disabled={ro} data-testid="terrain-pente" onChange={(e) => majTerrain({ altitudes: e.target.checked ? altitudesPourPente(t, 8, t.voie === "nord" ? "nord" : "sud", 0) : undefined })} />
        Terrain en pente (altitudes aux angles de la parcelle)
      </label>
      {a && (
        <>
          <div className="grille-2">
            <ChampNombre label="Angle nord-ouest" valeur={a.no} min={-30} max={30} pas={0.05} desactive={ro} onChange={(v) => majTerrain({ altitudes: { ...a, no: v } })} />
            <ChampNombre label="Angle nord-est" valeur={a.ne} min={-30} max={30} pas={0.05} desactive={ro} onChange={(v) => majTerrain({ altitudes: { ...a, ne: v } })} />
            <ChampNombre label="Angle sud-ouest" valeur={a.so} min={-30} max={30} pas={0.05} desactive={ro} onChange={(v) => majTerrain({ altitudes: { ...a, so: v } })} />
            <ChampNombre label="Angle sud-est" valeur={a.se} min={-30} max={30} pas={0.05} desactive={ro} onChange={(v) => majTerrain({ altitudes: { ...a, se: v } })} />
          </div>
          <label className="case-dossier">
            <input type="checkbox" checked={!!t.soutenement} disabled={ro} onChange={(e) => majTerrain({ soutenement: e.target.checked })} /> Murs de soutènement (au lieu de talus)
          </label>
          <div className="infos" data-testid="terrassement">
            <Info label="Pente du terrain" valeur={`${terr.penteTerrain.toFixed(1).replace(".", ",")} %`} />
            <Info label="Plateforme" valeur={texteAltitude(terr.zPlateforme)} />
            <Info label="Déblai" valeur={`${m2(terr.deblai)} m³`} />
            <Info label="Remblai" valeur={`${m2(terr.remblai)} m³`} />
            {terr.soutenements.length > 0 && <Info label="Soutènements" valeur={`${terr.soutenements.length} (h max ${m2(Math.max(...terr.soutenements.map((s) => s.hauteur)))} m)`} />}
          </div>
        </>
      )}

      {/* V1.9 : climat du projet (ville, vents dominants) */}
      <details className="regles" data-testid="climat-projet">
        <summary>Climat (chaud et humide)</summary>
        <label className="champ">
          <span>Ville</span>
          <select
            value={projet.climat?.ville ?? VILLE_DEFAUT.id}
            disabled={ro}
            onChange={(e) => onAppliquer({ ...projet, climat: { ville: e.target.value, trottoir: projet.climat?.trottoir ?? true } }, "Ville du projet")}
            data-testid="climat-ville"
          >
            {VILLES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.nom} — {v.climat}
              </option>
            ))}
          </select>
        </label>
        <label className="champ">
          <span>Vents dominants venant du</span>
          <select
            value={String(Math.round(valeurRegle(R, "climat.ventsDominants") / 45) * 45 % 360)}
            disabled={ro}
            onChange={(e) => {
              const regl = { ...(projet.regles ?? {}) };
              const x = Number(e.target.value);
              if (x === valeurRegle(REGLES_DEFAUT, "climat.ventsDominants")) delete regl["climat.ventsDominants"];
              else regl["climat.ventsDominants"] = x;
              onAppliquer({ ...projet, regles: regl }, "Vents dominants");
            }}
            data-testid="climat-vents"
          >
            {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
              <option key={a} value={a}>
                {directionTexte(a)}
                {a === valeurRegle(REGLES_DEFAUT, "climat.ventsDominants") ? " (par défaut, à vérifier)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="case-dossier">
          <input type="checkbox" checked={projet.climat?.trottoir ?? true} disabled={ro} onChange={(e) => onAppliquer({ ...projet, climat: { ville: projet.climat?.ville ?? VILLE_DEFAUT.id, trottoir: e.target.checked } }, "Trottoir périphérique")} /> Trottoir périphérique en pente
        </label>
        <p className="astuce">{MENTION_DEFAUT_CLIMAT}. Les autres valeurs (débords, surélévation, descentes) sont dans les règles ci-dessous.</p>
        {(projet.annexes?.length ?? 0) > 0 && (
          <div data-testid="liste-annexes">
            <strong>Espaces et équipements extérieurs</strong>
            <ul className="liste-annexes">
              {projet.annexes!.map((a) => (
                <li key={a.id}>
                  {nomAnnexe(a)} · {a.largeur.toFixed(1).replace(".", ",")} × {a.profondeur.toFixed(1).replace(".", ",")} m
                  {!ro && (
                    <button type="button" className="lien" title="Supprimer" onClick={() => onAppliquer({ ...projet, annexes: projet.annexes!.filter((x) => x.id !== a.id) }, `${nomAnnexe(a)} supprimé(e)`)}>
                      ✕
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p className="astuce">Ajoutez-en depuis la bibliothèque (onglet « Extérieurs ») ; glissez-les sur le plan pour les déplacer.</p>
          </div>
        )}
      </details>

      <details className="regles">
        <summary>Règles (valeurs par défaut modifiables)</summary>
        <p className="astuce">Valeurs usuelles à adapter aux règles locales. Elles servent au calcul des escaliers, aux vérifications et au générateur.</p>
        {REGLES_MODIFIABLES.map((r) => {
          const v = valeurRegle(R, r.cle);
          const defaut = valeurRegle(REGLES_DEFAUT, r.cle);
          return (
            <ChampNombre
              key={r.cle}
              label={`${r.nom}${Math.abs(v - defaut) > 1e-9 ? " (modifié)" : ""}`}
              valeur={v}
              pas={r.unite === "%" ? 0.5 : 0.01}
              unite={r.unite}
              desactive={ro}
              onChange={(x) => {
                const regl = { ...(projet.regles ?? {}) };
                if (Math.abs(x - defaut) < 1e-9) delete regl[r.cle];
                else regl[r.cle] = x;
                onAppliquer({ ...projet, regles: regl }, "Règle modifiée");
              }}
            />
          );
        })}
        {!ro && projet.regles && Object.keys(projet.regles).length > 0 && (
          <button type="button" className="bouton petit" onClick={() => onAppliquer({ ...projet, regles: undefined }, "Règles par défaut")}>
            Revenir aux valeurs par défaut
          </button>
        )}
      </details>
    </div>
  );
}
