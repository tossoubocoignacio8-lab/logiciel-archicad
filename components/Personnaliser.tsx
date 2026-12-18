"use client";
/**
 * Personnaliser.tsx — LA PAGE « PERSONNALISER MON ESPACE »
 * ========================================================
 *
 * Tous les réglages s'appliquent IMMÉDIATEMENT (variables CSS) et sont gardés dans
 * ce navigateur. L'aperçu à droite montre l'atelier avec le thème en cours.
 * Les calculs (couleurs de texte, contrastes) sont dans lib/espace/themes.ts.
 */

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  CLE_MON_THEME,
  chargerMonTheme,
  controlesLisibilite,
  corrigerLisibilite,
  exporterTheme,
  FORMES,
  lireTheme,
  PAS_GRILLE,
  palettePlan,
  preferencesParDefaut,
  THEMES,
  appliquerTheme,
  type Couleurs,
  type Preferences,
} from "@/lib/espace/themes";
import { useEspace } from "@/lib/espace/useEspace";
import { projetExemple } from "@/lib/modele/operations";
import { boiteEnglobante } from "@/lib/modele/geometrie";
import { dessinerPlan } from "@/lib/vues/plan-svg";
import { telecharger } from "@/lib/navigateur";
import { Icone, Logo } from "./Icones";

const NOMS_COULEURS: { cle: keyof Couleurs; nom: string }[] = [
  { cle: "fond", nom: "Fond" },
  { cle: "panneau", nom: "Panneaux" },
  { cle: "accent", nom: "Accent" },
  { cle: "accent2", nom: "Second accent" },
  { cle: "traits", nom: "Traits du plan" },
  { cle: "grille", nom: "Grille" },
];

/** Groupe de boutons radio */
function Choix<T extends string>(props: { nom: string; valeur: T; options: { v: T; libelle: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="choix" role="radiogroup" aria-label={props.nom}>
      {props.options.map((o) => (
        <label key={o.v}>
          <input type="radio" name={props.nom} checked={props.valeur === o.v} onChange={() => props.onChange(o.v)} />
          {o.libelle}
        </label>
      ))}
    </div>
  );
}

export default function Personnaliser() {
  const [prefs, modifier] = useEspace();
  const [monTheme, setMonTheme] = useState<Preferences | null>(null);
  const [info, setInfo] = useState<{ texte: string; erreur?: boolean } | null>(null);
  const fichier = useRef<HTMLInputElement>(null);

  useEffect(() => setMonTheme(chargerMonTheme()), []);
  useEffect(() => {
    if (!info) return;
    const id = setTimeout(() => setInfo(null), 4000);
    return () => clearTimeout(id);
  }, [info]);

  const controles = useMemo(() => controlesLisibilite(prefs), [prefs]);
  const nbProblemes = controles.filter((c) => c.ratio < c.minimum).length;

  /** Une couleur modifiée : le thème devient « personnalisé » */
  const changerCouleur = (cle: keyof Couleurs, valeur: string) =>
    modifier((p) => ({ ...p, themeId: "perso", nom: "Personnalisé", couleurs: { ...p.couleurs, [cle]: valeur.toUpperCase() } }));

  const enregistrerMonTheme = () => {
    const t = { ...prefs, themeId: "mon-theme", nom: "Mon thème" };
    try {
      localStorage.setItem(CLE_MON_THEME, JSON.stringify(t));
      setMonTheme(t);
      modifier(t);
      setInfo({ texte: "« Mon thème » est enregistré dans ce navigateur." });
    } catch {
      setInfo({ texte: "Impossible d'enregistrer (navigation privée ?). Exportez plutôt le thème.", erreur: true });
    }
  };

  const importer = async (f: File) => {
    const r = lireTheme(await f.text());
    if (!r.ok) return setInfo({ texte: r.erreur, erreur: true });
    modifier(r.prefs);
    setInfo({ texte: `Thème « ${r.prefs.nom} » importé.` });
  };

  return (
    <div className="perso">
      <header className="perso-entete">
        <Link href="/" className="bouton" data-testid="retour-atelier">
          ← Retour à l&apos;atelier
        </Link>
        <Logo />
        <h1>Personnaliser mon espace</h1>
        <Link href="/etat-ia" className="bouton" data-testid="lien-etat-ia">
          État des IA
        </Link>
        {info && (
          <span className={info.erreur ? "alerte" : "succes"} role="status">
            {info.texte}
          </span>
        )}
      </header>

      <div className="perso-corps">
        <div className="perso-reglages">
          {/* ---------- Thèmes ---------- */}
          <section className="carte">
            <h2>Thème</h2>
            <div className="themes">
              {[...THEMES, ...(monTheme ? [{ ...monTheme, description: "Votre thème enregistré." }] : [])].map((t) => (
                <button
                  key={t.themeId}
                  type="button"
                  className={`theme-choix${prefs.themeId === t.themeId ? " actif" : ""}`}
                  onClick={() => (t.themeId === "mon-theme" && monTheme ? modifier(monTheme) : modifier((p) => appliquerTheme(p, t)))}
                  title={t.description}
                  data-theme-id={t.themeId}
                >
                  <span className="nuancier">
                    {[t.couleurs.fond, t.couleurs.panneau, t.couleurs.accent, t.couleurs.accent2, t.couleurs.traits].map((c, i) => (
                      <span key={i} style={{ background: c }} />
                    ))}
                  </span>
                  {t.nom}
                </button>
              ))}
            </div>
            {prefs.themeId === "perso" && <p className="note">Thème personnalisé (couleurs modifiées). Enregistrez-le comme « Mon thème » pour le retrouver.</p>}
          </section>

          {/* ---------- Couleurs ---------- */}
          <section className="carte">
            <h2>Couleurs</h2>
            <div className="grille-couleurs">
              {NOMS_COULEURS.map(({ cle, nom }) => (
                <label key={cle} className="champ">
                  <span>{nom}</span>
                  <span className="champ-saisie">
                    <input type="color" value={prefs.couleurs[cle].toLowerCase()} onChange={(e) => changerCouleur(cle, e.target.value)} data-couleur={cle} />
                    <em>{prefs.couleurs[cle]}</em>
                  </span>
                </label>
              ))}
            </div>
          </section>

          {/* ---------- Formes ---------- */}
          <section className="carte">
            <h2>Formes</h2>
            <Choix
              nom="formes"
              valeur={prefs.formes}
              options={[
                { v: "droit", libelle: "Droit (0 px)" },
                { v: "standard", libelle: "Standard (8 px)" },
                { v: "doux", libelle: "Arrondi doux (14 px)" },
                { v: "pilule", libelle: "Pilule" },
              ]}
              onChange={(v) => modifier({ formes: v, rayon: FORMES[v] })}
            />
            <Choix
              nom="bordures"
              valeur={prefs.bordures}
              options={[
                { v: "fines", libelle: "Bordures fines" },
                { v: "epaisses", libelle: "Bordures épaisses" },
              ]}
              onChange={(v) => modifier({ bordures: v })}
            />
            <Choix
              nom="police"
              valeur={prefs.policeCotes}
              options={[
                { v: "normale", libelle: "Cotes en police normale" },
                { v: "chasse-fixe", libelle: "Cotes en chasse fixe" },
              ]}
              onChange={(v) => modifier({ policeCotes: v })}
            />
          </section>

          {/* ---------- Disposition ---------- */}
          <section className="carte">
            <h2>Disposition</h2>
            <Choix
              nom="outils"
              valeur={prefs.barreOutils}
              options={[
                { v: "gauche", libelle: "Outils à gauche" },
                { v: "haut", libelle: "Outils en haut" },
              ]}
              onChange={(v) => modifier({ barreOutils: v })}
            />
            <Choix
              nom="icones"
              valeur={prefs.tailleIcones}
              options={[
                { v: "petite", libelle: "Petites icônes" },
                { v: "moyenne", libelle: "Icônes moyennes" },
                { v: "grande", libelle: "Grandes icônes" },
              ]}
              onChange={(v) => modifier({ tailleIcones: v })}
            />
            <Choix
              nom="proprietes"
              valeur={prefs.proprietes}
              options={[
                { v: "droite", libelle: "Propriétés à droite" },
                { v: "gauche", libelle: "Propriétés à gauche" },
              ]}
              onChange={(v) => modifier({ proprietes: v })}
            />
            <div className="choix">
              <label>
                <input type="checkbox" checked={prefs.biblioRepliee} onChange={(e) => modifier({ biblioRepliee: e.target.checked })} />
                Bibliothèque repliée
              </label>
              <label>
                <input type="checkbox" checked={prefs.proprietesRepliee} onChange={(e) => modifier({ proprietesRepliee: e.target.checked })} />
                Propriétés repliées
              </label>
            </div>
            <Choix
              nom="densite"
              valeur={prefs.densite}
              options={[
                { v: "compacte", libelle: "Compacte" },
                { v: "normale", libelle: "Normale" },
                { v: "aeree", libelle: "Aérée" },
              ]}
              onChange={(v) => modifier({ densite: v })}
            />
          </section>

          {/* ---------- Lecture et plan ---------- */}
          <section className="carte">
            <h2>Texte et plan</h2>
            <label className="curseur">
              Taille du texte <strong>{prefs.tailleTexte} px</strong>
              <input type="range" min={12} max={18} step={1} value={prefs.tailleTexte} onChange={(e) => modifier({ tailleTexte: Number(e.target.value) })} />
            </label>
            <label className="curseur">
              Épaisseur des traits du plan <strong>× {prefs.epaisseurTraits.toFixed(2)}</strong>
              <input type="range" min={0.5} max={2.5} step={0.25} value={prefs.epaisseurTraits} onChange={(e) => modifier({ epaisseurTraits: Number(e.target.value) })} />
            </label>
            <label className="champ">
              <span>Pas de la grille (et de l&apos;aimantation)</span>
              <select value={prefs.pasGrille} onChange={(e) => modifier({ pasGrille: Number(e.target.value) })} data-testid="pas-grille">
                {PAS_GRILLE.map((p) => (
                  <option key={p} value={p}>
                    {p < 1 ? `${Math.round(p * 100)} cm` : "1 m"}
                  </option>
                ))}
              </select>
            </label>
          </section>

          {/* ---------- Lisibilité ---------- */}
          <section className="carte" data-testid="lisibilite">
            <h2>Lisibilité {nbProblemes ? `— ${nbProblemes} problème${nbProblemes > 1 ? "s" : ""}` : "— tout est lisible"}</h2>
            <ul className="lisibilite">
              {controles.map((c) => (
                <li key={c.nom}>
                  <span>{c.nom}</span>
                  <span className={c.ratio >= c.minimum ? "ok" : "ko"}>
                    {c.ratio.toFixed(1)} : 1 {c.ratio >= c.minimum ? "✓" : `✗ (min. ${c.minimum})`}
                  </span>
                </li>
              ))}
            </ul>
            {nbProblemes > 0 && (
              <button type="button" className="bouton" onClick={() => modifier(corrigerLisibilite(prefs))}>
                Corriger la lisibilité automatiquement
              </button>
            )}
            <p className="note">Contraste mesuré selon la règle WCAG : 4,5 : 1 minimum pour le texte, 3 : 1 pour les traits.</p>
          </section>

          {/* ---------- Enregistrer ---------- */}
          <section className="carte">
            <h2>Enregistrer et partager</h2>
            <div className="actions-colonne">
              <button type="button" className="bouton principal" onClick={enregistrerMonTheme}>
                Enregistrer comme « Mon thème »
              </button>
              <button
                type="button"
                className="bouton"
                onClick={() => {
                  modifier(preferencesParDefaut());
                  setInfo({ texte: "Espace remis par défaut (thème « Calque »)." });
                }}
              >
                Revenir au thème par défaut
              </button>
              <div className="actions-ligne">
                <button type="button" className="bouton" onClick={() => telecharger(exporterTheme(prefs), "theme-ossature.json", "application/json")}>
                  <Icone.telecharger /> Exporter le thème
                </button>
                <button type="button" className="bouton" onClick={() => fichier.current?.click()}>
                  Importer un thème…
                </button>
              </div>
              <input
                ref={fichier}
                type="file"
                accept=".json,application/json"
                hidden
                data-testid="importer-theme"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) importer(f);
                  e.target.value = "";
                }}
              />
            </div>
            <p className="note">Les réglages sont gardés dans ce navigateur. Exportez le thème pour l&apos;utiliser sur un autre ordinateur.</p>
          </section>
        </div>

        {/* ---------- Aperçu en direct ---------- */}
        <div className="apercu">
          <strong>Aperçu en direct</strong>
          <ApercuAtelier prefs={prefs} />
        </div>
      </div>
    </div>
  );
}

/** Un petit atelier factice, dessiné avec les mêmes classes que le vrai */
function ApercuAtelier({ prefs }: { prefs: Preferences }) {
  const projet = useMemo(() => projetExemple(), []);
  const pal = useMemo(() => palettePlan(prefs), [prefs]);
  const svg = useMemo(() => dessinerPlan(projet, 0.24, pal), [projet, pal]);
  const b = boiteEnglobante(projet)!;
  const marge = 1;
  const vb = { x: b.min.x - marge, y: -b.max.y - marge, w: b.max.x - b.min.x + 2 * marge, h: b.max.y - b.min.y + 2 * marge };
  const pas = prefs.pasGrille < 0.25 ? 0.5 : prefs.pasGrille;
  const outils = ["selection", "mur", "porte", "fenetre", "piece"] as const;
  const barre = (horizontale: boolean) => (
    <nav className={`barre-outils${horizontale ? " horizontale" : ""}`}>
      {outils.map((o, i) => (
        <div key={o} className="groupe-outil">
          <button type="button" className={`outil-btn${i === 1 ? " actif" : ""}`} tabIndex={-1}>
            {Icone[o]()}
            {i > 0 && i < 4 && <span className="triangle" />}
          </button>
        </div>
      ))}
    </nav>
  );
  return (
    <div className="apercu-cadre" aria-hidden>
      <div className="app">
        <header className="barre-haut">
          <div className="marque">
            <Logo />
            <div>
              <strong>Ossature</strong>
              <span className="nom-projet">Aperçu</span>
            </div>
          </div>
          <div className="modes">
            <button type="button" className="actif" tabIndex={-1}>
              Je dessine
            </button>
            <button type="button" tabIndex={-1}>
              L&apos;IA conçoit
            </button>
          </div>
          <div className="actions">
            <button type="button" className="bouton principal" tabIndex={-1}>
              <Icone.valider /> Valider
            </button>
          </div>
        </header>
        <div className={`corps${prefs.proprietes === "gauche" ? " proprietes-gauche" : ""}`}>
          {prefs.barreOutils === "gauche" && <aside className="cote-outils">{barre(false)}</aside>}
          {!prefs.biblioRepliee && (
            <aside className="colonne-biblio" style={{ width: 150 }}>
              <div className="bibliotheque">
                <div className="biblio-genres">
                  <button type="button" className="actif" tabIndex={-1}>
                    Mobilier
                  </button>
                  <button type="button" tabIndex={-1}>
                    Sols
                  </button>
                </div>
                <p className="biblio-aide">Glissez un élément sur le plan.</p>
              </div>
            </aside>
          )}
          <main className="centre">
            {prefs.barreOutils === "haut" && barre(true)}
            <nav className="onglets">
              <button type="button" className="actif" tabIndex={-1}>
                Plan 2D
              </button>
              <button type="button" tabIndex={-1}>
                3D
              </button>
            </nav>
            <div className="vue">
              <div className="apercu-plan">
                <svg viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet">
                  <defs>
                    <pattern id="apercu-grille" width={pas} height={pas} patternUnits="userSpaceOnUse" x={0} y={0}>
                      <path d={`M ${pas} 0 L 0 0 0 ${pas}`} fill="none" stroke={pal.grille} strokeWidth={0.02} />
                    </pattern>
                  </defs>
                  <rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill={pal.fond} />
                  <rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} fill="url(#apercu-grille)" />
                  <g dangerouslySetInnerHTML={{ __html: svg }} />
                </svg>
              </div>
            </div>
          </main>
          {!prefs.proprietesRepliee && (
            <aside className="droite" style={{ width: 170 }}>
              <div className="panneau-contenu">
                <h2>Mur</h2>
                <label className="champ">
                  <span>Type de mur</span>
                  <select tabIndex={-1} defaultValue="a">
                    <option value="a">Parpaing 20 enduit</option>
                  </select>
                </label>
                <div className="infos">
                  <div className="info">
                    <span>Longueur</span>
                    <strong>5,00 m</strong>
                  </div>
                </div>
                <p className="alerte">Exemple de message d&apos;alerte.</p>
              </div>
            </aside>
          )}
        </div>
        <footer className="barre-bas">
          <span className="coord">x 2,50 m · y 1,75 m</span>
          <span className="sauvegarde ok">✓ Enregistré</span>
        </footer>
      </div>
    </div>
  );
}
