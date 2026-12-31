"use client";

/**
 * OngletVariantes — V1.10 : « Comparer les variantes »
 * =====================================================
 * À partir du programme de la dernière conception (IA ou texte), le générateur en code propose 3 ou 4 maisons
 * vraiment différentes (compacte, en L, à patio, à étage ou de plain-pied), sur la parcelle si elle existe,
 * SANS nouvel appel à l'IA. Chacune est vérifiée ; les variantes écartées sont listées avec leur raison.
 * Vignettes 2D et 3D côte à côte, tableau de comparaison, points forts et points faibles calculés en code,
 * favori, suppression, régénération, choix (la variante devient le projet en cours, les autres restent),
 * et planche PDF « Comparaison des variantes » pour le client.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { ProjetSchema, type Projet } from "@/lib/modele/schema";
import type { ProgrammeNormalise } from "@/lib/generateur/programme";
import { appreciations, genererVariantesProgressif, indicateurs, mentionPrix, NOMS_FAMILLES, regenererVariante, tableauComparaison, type Famille, type Variante } from "@/lib/variantes";
import { comparaisonVersPDF } from "@/lib/variantes/planche";
import { capturerVignettes3D } from "@/lib/variantes/vignette3d";
import { planSVGExport } from "@/lib/vues/plan-svg";
import { projetDuNiveau } from "@/lib/dossier/analyse";
import { surParcelle } from "@/lib/parcelle/controles";
import { journaliser } from "@/lib/suivi";
import { nomFichier, telecharger } from "@/lib/navigateur";

type Props = {
  projet: Projet;
  /** programme de la dernière conception (sinon celui gardé avec les variantes) */
  programme: ProgrammeNormalise | null;
  lectureSeule: boolean;
  onAppliquer: (p: Projet, libelle: string) => void;
  onMessage: (m: string, erreur?: boolean) => void;
  /** après le choix d'une variante : retour au plan */
  onChoisie: () => void;
};

const dateCourte = (iso: string) => {
  const [d, h] = iso.split("T");
  const [a, m, j] = d.split("-");
  return `${j}/${m}/${a}${h ? ` à ${h.replace(":", " h ")}` : ""}`;
};

/** Plans 2D (un par niveau) d'une variante, en SVG */
function plansVariante(p: Projet): { nom: string; svg: string }[] {
  return p.niveaux
    .filter((n) => n.type !== "terrasse")
    .map((n) => {
      const vue = { ...projetDuNiveau(p, n.id), niveauActif: n.id };
      const { svg } = planSVGExport(vue, { mesures: false });
      return { nom: n.nom, svg };
    });
}

export default function OngletVariantes({ projet, programme, lectureSeule, onAppliquer, onMessage, onChoisie }: Props) {
  const conteneur = projet.variantes;
  const prog = (programme ?? (conteneur?.programme as ProgrammeNormalise | undefined)) || null;
  const liste = useMemo(() => (conteneur?.liste ?? []) as unknown as Variante[], [conteneur]);
  const [progres, setProgres] = useState<{ fait: number; total: number; nom: string } | null>(null);
  const [images, setImages] = useState<Record<string, string>>({});
  const [occupe, setOccupe] = useState<string | null>(null);
  const capture = useRef(false);

  const base = surParcelle(projet) ? { terrain: projet.terrain, regles: projet.regles } : null;
  const nomProjet = (prog?.nom ?? projet.nom).replace(/ — .*$/, "");

  // indicateurs, appréciations et tableau (en code, sans IA)
  const donnees = useMemo(() => {
    const ind = liste.map((v) => ({ v, ind: indicateurs(v.projet) }));
    const app = appreciations(ind.map((x) => ({ famille: x.v.famille, ind: x.ind })));
    const tableau = tableauComparaison(ind.map((x, i) => ({ nom: `${String.fromCharCode(65 + i)}. ${x.v.nom.replace(/^.* — /, "")}`, ind: x.ind })));
    return { ind, app, tableau, mention: ind.length ? mentionPrix(ind.map((x) => x.ind)) : "" };
  }, [liste]);
  const plans = useMemo(() => Object.fromEntries(liste.map((v) => [v.id, plansVariante(v.projet)])), [liste]);

  // vignettes 3D : capturées une fois par variante (hors écran)
  useEffect(() => {
    const manquantes = liste.filter((v) => !images[v.id]);
    if (!manquantes.length || capture.current) return;
    capture.current = true;
    capturerVignettes3D(manquantes.map((v) => ({ id: v.id, projet: v.projet })))
      .then((r) => setImages((x) => ({ ...x, ...r })))
      .catch(() => {})
      .finally(() => {
        capture.current = false;
      });
  }, [liste, images]);

  /** Enregistre la liste dans le projet (avec le programme, pour régénérer sans IA) */
  const enregistrer = (nouvelle: Variante[], libelle: string, extra: Partial<NonNullable<Projet["variantes"]>> = {}, p: Projet = projet) => {
    const c = { ...(p.variantes ?? { liste: [], ecartees: [] }), programme: prog ?? p.variantes?.programme, liste: nouvelle as never, ...extra };
    onAppliquer(journaliser({ ...p, variantes: c }, libelle), libelle);
  };

  const generer = async () => {
    if (!prog || progres) return;
    setProgres({ fait: 0, total: 5, nom: "" });
    try {
      const r = await genererVariantesProgressif(prog, { base, nomProjet }, (fait, total, nom) => setProgres({ fait, total, nom }));
      if (!r.variantes.length) {
        onMessage("Aucune variante sans erreur n'a pu être dessinée pour ce programme.", true);
        return;
      }
      setImages({});
      enregistrer(r.variantes, `Variantes générées (sans IA) : ${r.variantes.map((v) => NOMS_FAMILLES[v.famille]).join(", ")}`, { ecartees: r.ecartees, choisie: undefined, date: new Date().toISOString().slice(0, 16) });
      onMessage(`${r.variantes.length} variantes vérifiées, sans erreur (générées en code, sans appel à l'IA).`);
    } catch (e) {
      onMessage(`Variantes impossibles : ${(e as Error).message}`, true);
    } finally {
      setProgres(null);
    }
  };

  const basculerFavori = (v: Variante) => enregistrer(liste.map((x) => (x.id === v.id ? { ...x, favori: !x.favori } : x)), `${v.favori ? "Favori retiré" : "Variante en favori"} : ${v.nom}`);

  const supprimer = (v: Variante) => {
    if (!confirm(`Supprimer la variante « ${v.nom} » ?`)) return;
    enregistrer(liste.filter((x) => x.id !== v.id), `Variante supprimée : ${v.nom}`, conteneur?.choisie === v.id ? { choisie: undefined } : {});
  };

  const regenerer = async (v: Variante) => {
    if (!prog) return;
    setOccupe(v.id);
    await new Promise((r) => setTimeout(r, 20));
    try {
      const n = regenererVariante(prog, liste, v, { base, nomProjet });
      if (!n) {
        onMessage("Aucune autre disposition sans erreur et différente des variantes gardées.", true);
        return;
      }
      enregistrer(liste.map((x) => (x.id === v.id ? n : x)), `Variante régénérée : ${v.nom} → ${n.nom}`, conteneur?.choisie === v.id ? { choisie: undefined } : {});
      onMessage(`Nouvelle variante : ${n.nom.replace(/^.* — /, "")} (sans IA).`);
    } finally {
      setOccupe(null);
    }
  };

  /** « Choisir cette variante » : elle devient le projet en cours ; les autres restent dans l'onglet */
  const choisir = (v: Variante) => {
    const r = ProjetSchema.safeParse(v.projet);
    if (!r.success) {
      onMessage("Cette variante est abîmée et ne peut pas être ouverte.", true);
      return;
    }
    const c = { ...(conteneur ?? { liste: [], ecartees: [] }), programme: prog ?? conteneur?.programme, choisie: v.id };
    const nouveau: Projet = {
      ...r.data,
      nom: projet.nom && !/^Nouveau projet$/.test(projet.nom) ? projet.nom : r.data.nom,
      statut: "brouillon",
      dossier: projet.dossier ?? r.data.dossier,
      discussion: projet.discussion,
      meublesPerso: projet.meublesPerso,
      etudeSol: projet.etudeSol,
      climat: projet.climat ?? r.data.climat,
      journal: projet.journal,
      variantes: c,
    };
    const libelle = `Variante choisie : ${v.nom.replace(/^.* — /, "")}`;
    onAppliquer(journaliser(nouveau, libelle), libelle);
    onMessage(`${libelle} — elle devient le projet en cours (les autres restent dans l'onglet Variantes).`);
    onChoisie();
  };

  const exporterPDF = () => {
    const pdf = comparaisonVersPDF(liste, projet, { images });
    const copie = new Uint8Array(pdf.length);
    copie.set(pdf);
    telecharger(new Blob([copie.buffer], { type: "application/pdf" }), nomFichier({ ...projet, nom: `${projet.nom} comparaison des variantes` }, "pdf"), "application/pdf");
    onAppliquer(journaliser(projet, "Planche « Comparaison des variantes » exportée (PDF)"), "Export de la comparaison");
  };

  return (
    <div className="onglet-variantes" data-testid="onglet-variantes">
      <div className="variantes-entete">
        <div>
          <h2>Comparer les variantes</h2>
          <p className="aide">
            {prog
              ? `Programme : ${prog.pieces.length} pièces, ${Math.round(prog.cible?.valeur ?? prog.surfaceTotale)} m²${base ? ", sur la parcelle saisie" : ""}. Les variantes sont dessinées par le générateur en code, sans nouvel appel à l'IA, et chacune passe la vérification complète.`
              : "Concevez d'abord un plan dans « L'IA conçoit » (ou par une demande écrite) : son programme sert à produire les variantes."}
          </p>
        </div>
        <div className="variantes-actions">
          <button type="button" className="bouton principal" data-testid="generer-variantes" disabled={!prog || !!progres || lectureSeule} onClick={generer}>
            {liste.length ? "Régénérer toutes les variantes" : "Proposer des variantes"}
          </button>
          <button type="button" className="bouton" data-testid="export-comparaison" disabled={!liste.length} onClick={exporterPDF} title="Planche A3 pour présenter les options à un client">
            Planche PDF « Comparaison des variantes »
          </button>
        </div>
      </div>

      {progres && (
        <div className="variantes-progres" data-testid="variantes-progres" role="status">
          <progress max={progres.total} value={progres.fait} /> {progres.nom ? `Dessin et vérification : ${progres.nom}…` : "Comparaison…"}
        </div>
      )}

      {!liste.length && !progres && prog && <p className="aide" data-testid="variantes-vide">Aucune variante pour l'instant : cliquez sur « Proposer des variantes ».</p>}

      {!!liste.length && (
        <>
          <div className="variantes-grille" style={{ gridTemplateColumns: `repeat(${Math.min(4, liste.length)}, minmax(0, 1fr))` }}>
            {donnees.ind.map(({ v, ind }, i) => {
              const choisie = conteneur?.choisie === v.id;
              return (
                <article key={v.id} className={`carte-variante${v.favori ? " favori" : ""}${choisie ? " choisie" : ""}`} data-testid="carte-variante" data-famille={v.famille}>
                  <header>
                    <strong>
                      {String.fromCharCode(65 + i)}. {v.nom.replace(/^.* — /, "")}
                    </strong>
                    {choisie && <span className="badge-choisie">projet en cours</span>}
                    <button type="button" className={`etoile${v.favori ? " active" : ""}`} data-testid="favori-variante" aria-pressed={v.favori} title={v.favori ? "Retirer des favoris" : "Marquer en favori"} disabled={lectureSeule} onClick={() => basculerFavori(v)}>
                      {v.favori ? "★" : "☆"}
                    </button>
                  </header>
                  <p className="aide">{v.description}</p>
                  <div className="vignettes">
                    <div className="vignette-plans" data-testid="vignette-2d">
                      {plans[v.id]?.map((pl) => (
                        <figure key={pl.nom}>
                          <div dangerouslySetInnerHTML={{ __html: pl.svg }} />
                          {plans[v.id].length > 1 && <figcaption>{pl.nom}</figcaption>}
                        </figure>
                      ))}
                    </div>
                    <div className="vignette-3d" data-testid="vignette-3d">
                      {images[v.id] ? <img src={images[v.id]} alt={`Perspective 3D : ${v.nom}`} /> : <span className="aide">Perspective 3D…</span>}
                    </div>
                  </div>
                  <ul className="points">
                    {donnees.app[i].forts.map((t) => (
                      <li key={t} className="fort" data-testid="point-fort">
                        + {t}
                      </li>
                    ))}
                    {donnees.app[i].faibles.map((t) => (
                      <li key={t} className="faible" data-testid="point-faible">
                        − {t}
                      </li>
                    ))}
                  </ul>
                  <p className="chiffres">
                    {ind.surfaceHabitable.toFixed(1).replace(".", ",")} m² · {Math.round(ind.cout).toLocaleString("fr-FR")} FCFA · confort {ind.confort}/100
                  </p>
                  <footer>
                    <button type="button" className="bouton principal" data-testid="choisir-variante" disabled={lectureSeule} onClick={() => choisir(v)}>
                      {choisie ? "Rouvrir cette variante" : "Choisir cette variante"}
                    </button>
                    <button type="button" className="bouton" data-testid="regenerer-variante" disabled={!prog || lectureSeule || !!occupe} onClick={() => regenerer(v)} title="Une autre disposition de la même famille (sans IA)">
                      {occupe === v.id ? "…" : "Régénérer"}
                    </button>
                    <button type="button" className="bouton" data-testid="supprimer-variante" disabled={lectureSeule} onClick={() => supprimer(v)}>
                      Supprimer
                    </button>
                  </footer>
                  <p className="aide date-variante">Proposée le {dateCourte(v.date)}</p>
                </article>
              );
            })}
          </div>

          <h3>Tableau de comparaison</h3>
          <div className="tableau-defile">
            <table className="tableau-comparaison" data-testid="tableau-comparaison">
              <thead>
                <tr>
                  {donnees.tableau[0].map((c, k) => (
                    <th key={k}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {donnees.tableau.slice(1).map((l) => (
                  <tr key={l[0]}>
                    {l.map((c, k) => (k === 0 ? <th key={k}>{c}</th> : <td key={k}>{c}</td>))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="aide" data-testid="mention-prix">
            {donnees.mention}
          </p>
        </>
      )}

      {!!conteneur?.ecartees?.length && (
        <details className="variantes-ecartees" data-testid="variantes-ecartees">
          <summary>Formes essayées mais écartées ({conteneur.ecartees.length})</summary>
          <ul>
            {conteneur.ecartees.map((e) => (
              <li key={e.famille}>
                <strong>{NOMS_FAMILLES[e.famille as Famille] ?? e.nom}</strong> : {e.raison}.
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
