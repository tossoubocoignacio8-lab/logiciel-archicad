"use client";

/**
 * OngletDossier.tsx — L'ONGLET « DOSSIER » : génération et contrôle du dossier complet de plans
 * ==============================================================================================
 * À gauche : pièces à inclure (cochées par défaut), réglages (cartouche, format, terrain, toiture,
 * assainissement), liste des planches, problèmes détectés, prix, notice et exports.
 * À droite : aperçu de la planche ouverte (zoom, déplacement des étiquettes et des cotes).
 *
 * Tout est calculé EN CODE à partir du modèle validé (aucun appel à l'IA, gratuit et illimité) ;
 * une modification du modèle régénère le dossier. Seule la notice peut être rédigée par l'IA,
 * à la demande, par la route serveur /api/notice.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Point, Projet, ReglagesDossier, Terrain, Toiture } from "@/lib/modele/schema";
import { DossierSchema, ToitureSchema } from "@/lib/modele/schema";
import { genererDossierProgressif, PIECES_DOSSIER, type Dossier } from "@/lib/dossier";
import { NOMS_CATEGORIES, type Categorie, type Planche } from "@/lib/dossier/planche";
import { plancheVersSvg } from "@/lib/dossier/svg";
import { verifierPlanche, type Probleme } from "@/lib/dossier/verification";
import { NOMS_LOTS, ORDRE_LOTS } from "@/lib/dossier/metre";
import { ageMois, bordereau, bordereauCsv, dateFr, dateIso, etatPrix, importerBordereauCsv, SOURCE_EXEMPLE } from "@/lib/prix";
import { creerVersion, journaliser } from "@/lib/suivi";
import { noticeParDefaut } from "@/lib/dossier/notice";
import type { Images } from "@/lib/dossier/contexte";
import { nomFichier, telecharger } from "@/lib/navigateur";
import { COUVERTURES_TOIT, FORMES_TOITURE } from "@/lib/catalogue/v2";
import { controlerPente } from "@/lib/toitures";

/** « maison-t3-dossier.pdf », « maison-t3-A04.dxf »… */
const nomExport = (projet: Projet, suffixe: string, ext: string) => nomFichier(projet, ext).replace(new RegExp(`\\.${ext}$`), `-${suffixe}.${ext}`);

type Props = {
  projet: Projet;
  ligneCoupe: [Point, Point] | null;
  onAppliquer: (p: Projet) => void;
  onMessage: (texte: string, erreur?: boolean) => void;
};

// Le dossier survit au changement d'onglet (pas de recalcul si le modèle n'a pas changé)
let memoire: { sig: string; dossier: Dossier } | null = null;
let memoireImages: { sig: string; images: Images | undefined } | null = null;

/** Signature du modèle : ce qui change le contenu du dossier (les déplacements d'étiquettes sont appliqués à part) */
function signature(projet: Projet, coupe: [Point, Point] | null): string {
  const { discussion: _d, dossier, ...reste } = projet;
  void _d;
  const { decalages: _dec, ...reglages } = dossier ?? ({} as Partial<ReglagesDossier>);
  void _dec;
  return JSON.stringify([reste, reglages, coupe]);
}
/** Signature de la géométrie pour les perspectives 3D (le texte du cartouche ne change pas les images) */
function signature3D(projet: Projet): string {
  return JSON.stringify([projet.murs, projet.portes, projet.fenetres, projet.pieces, projet.mobilier, projet.toiture, projet.niveaux]);
}

const CATEGORIES: Categorie[] = ["architecture", "technique", "finition", "documents"];

export default function OngletDossier({ projet, ligneCoupe, onAppliquer, onMessage }: Props) {
  const sig = useMemo(() => signature(projet, ligneCoupe), [projet, ligneCoupe]);
  const [dossier, setDossier] = useState<Dossier | null>(memoire?.dossier ?? null);
  const [sigDossier, setSigDossier] = useState<string | null>(memoire?.sig ?? null);
  const [progression, setProgression] = useState<{ etape: string; fraction: number } | null>(null);
  const [rang, setRang] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [surbrillance, setSurbrillance] = useState<Set<string>>(new Set());
  const [noticeIA, setNoticeIA] = useState(false);
  const [csv, setCsv] = useState("");
  const enCours = useRef(false);
  const relancer = useRef(false);
  const apercuRef = useRef<HTMLDivElement>(null);

  const reglages: ReglagesDossier = useMemo(() => DossierSchema.parse(projet.dossier ?? {}), [projet.dossier]);
  const exclues = useMemo(() => new Set(reglages.exclues), [reglages.exclues]);
  const valide = projet.statut === "valide";

  const majDossier = useCallback((patch: Partial<ReglagesDossier>) => onAppliquer({ ...projet, dossier: { ...reglages, ...patch } }), [onAppliquer, projet, reglages]);
  // --- bordereau des prix (V1.7)
  const importPrixRef = useRef<HTMLInputElement>(null);
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const listePrix = useMemo(() => bordereau(reglages), [reglages]);
  const etatBordereau = useMemo(() => etatPrix(listePrix, aujourdhui, reglages.alertePrixMois), [listePrix, aujourdhui, reglages.alertePrixMois]);
  // deux cellules validées coup sur coup : la seconde part de la première, même si l'écran n'est pas encore redessiné
  const prixEnAttente = useRef<{ base: unknown; val: ReglagesDossier } | null>(null);
  const majPrix = (code: string, patch: { prix?: string; source?: string; ville?: string; date?: string }) => {
    const r = prixEnAttente.current && prixEnAttente.current.base === projet.dossier ? prixEnAttente.current.val : reglages;
    const p = bordereau(r).find((x) => x.code === code);
    if (!p) return;
    const prix = { ...r.prix };
    const sourcesPrix = { ...r.sourcesPrix };
    if (patch.prix !== undefined) {
      const n = Number(patch.prix.replace(/[\s\u00a0\u202f]/g, "").replace(",", "."));
      if (!Number.isFinite(n) || n < 0) return onMessage("Prix illisible : saisissez un nombre en FCFA.", true);
      prix[code] = n;
    }
    const s = sourcesPrix[code] ?? { source: p.exemple ? "" : p.source, ville: p.ville, date: p.exemple ? "" : p.date };
    if (patch.source !== undefined) s.source = patch.source.slice(0, 160);
    if (patch.ville !== undefined) s.ville = patch.ville.slice(0, 80);
    if (patch.date !== undefined) {
      const d = patch.date.trim() ? dateIso(patch.date) : "";
      if (d === null) return onMessage("Date illisible : utilisez le format JJ/MM/AAAA.", true);
      s.date = d;
    }
    if (patch.source !== undefined || patch.ville !== undefined || patch.date !== undefined || sourcesPrix[code]) sourcesPrix[code] = { ...s };
    if (prix[code] === undefined && sourcesPrix[code]) prix[code] = p.prix; // une source saisie rend le prix « relevé »
    const val = { ...r, prix, sourcesPrix };
    prixEnAttente.current = { base: projet.dossier, val };
    onAppliquer({ ...projet, dossier: val });
  };
  // --- suivi (V1.7)
  const [descVersion, setDescVersion] = useState("");
  const majVisa = (qui: "architecte" | "ingenieur" | "client", patch: Partial<ReglagesDossier["visas"]["client"]>) =>
    onAppliquer(journaliser({ ...projet, dossier: { ...reglages, visas: { ...reglages.visas, [qui]: { ...reglages.visas[qui], ...patch } } } }, `Visa ${qui === "ingenieur" ? "ingénieur" : qui} modifié`));
  const majTerrain = (patch: Partial<Terrain>) => {
    const base = dossier?.contexte.a.terrain;
    onAppliquer({ ...projet, terrain: { ...(projet.terrain ?? base ?? ({} as Terrain)), ...patch } as Terrain });
  };
  const toiture: Toiture = useMemo(() => ToitureSchema.parse(projet.toiture ?? {}), [projet.toiture]);
  const majToiture = (patch: Partial<Toiture>) => onAppliquer({ ...projet, toiture: { ...toiture, ...patch } });

  // --- Génération (par étapes, avec indicateur de progression : fluide sur un petit processeur)
  const generer = useCallback(async () => {
    if (enCours.current) {
      relancer.current = true;
      return;
    }
    if (!projet.murs.length) return;
    enCours.current = true;
    const sigLancee = sig;
    try {
      let images: Images | undefined;
      if (!exclues.has("perspectives")) {
        const s3 = signature3D(projet);
        if (memoireImages?.sig === s3) images = memoireImages.images;
        else {
          setProgression({ etape: "Perspectives 3D", fraction: 0.02 });
          const { capturerPerspectives } = await import("@/lib/dossier/perspectives");
          images = await capturerPerspectives(projet).catch(() => undefined);
          memoireImages = { sig: s3, images };
        }
      }
      const coupesUtilisateur = ligneCoupe ? [{ nom: "C", a: ligneCoupe[0], b: ligneCoupe[1], auto: false }] : [];
      const d = await genererDossierProgressif(projet, {
        images,
        coupesUtilisateur,
        progression: (etape, fraction) => setProgression({ etape, fraction }),
      });
      memoire = { sig: sigLancee, dossier: d };
      setDossier(d);
      setSigDossier(sigLancee);
      setRang((r) => Math.min(r, d.planches.length - 1));
    } catch (e) {
      onMessage(`Génération du dossier impossible : ${(e as Error).message}`, true);
    } finally {
      enCours.current = false;
      setProgression(null);
      if (relancer.current) {
        relancer.current = false;
        setSigDossier(null); // force une nouvelle génération avec le modèle à jour
      }
    }
  }, [projet, sig, exclues, ligneCoupe, onMessage]);

  // Une modification du modèle met tout le dossier à jour (après une courte pause de saisie)
  useEffect(() => {
    if (sigDossier === sig) return;
    const t = setTimeout(() => void generer(), sigDossier === null ? 50 : 700);
    return () => clearTimeout(t);
  }, [sig, sigDossier, generer]);

  const planche: Planche | null = dossier?.planches[rang] ?? null;
  const problemes = dossier?.problemes ?? [];
  const svg = useMemo(() => (planche ? plancheVersSvg(planche, { surbrillance }) : ""), [planche, surbrillance]);

  // --- Déplacement des étiquettes et des cotes dans l'aperçu
  const glisse = useRef<{ id: string; x: number; y: number; els: SVGElement[]; origines: string[]; mmParPx: number } | null>(null);
  const surAppui = (e: React.PointerEvent) => {
    const cible = (e.target as Element).closest("[data-id]") as SVGElement | null;
    const svgEl = apercuRef.current?.querySelector("svg");
    if (!cible || !svgEl || !planche) return;
    const id = cible.getAttribute("data-id")!;
    const els = [...svgEl.querySelectorAll(`[data-id="${CSS.escape(id)}"]`)] as SVGElement[];
    glisse.current = { id, x: e.clientX, y: e.clientY, els, origines: els.map((x) => x.getAttribute("transform") ?? ""), mmParPx: planche.largeur / svgEl.getBoundingClientRect().width };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const surDeplacement = (e: React.PointerEvent) => {
    const g = glisse.current;
    if (!g) return;
    const dx = (e.clientX - g.x) * g.mmParPx, dy = (e.clientY - g.y) * g.mmParPx;
    g.els.forEach((el, i) => el.setAttribute("transform", `translate(${dx.toFixed(2)} ${dy.toFixed(2)}) ${g.origines[i]}`));
  };
  const surRelache = (e: React.PointerEvent) => {
    const g = glisse.current;
    glisse.current = null;
    if (!g || !dossier || !planche) return;
    const dx = (e.clientX - g.x) * g.mmParPx, dy = (e.clientY - g.y) * g.mmParPx;
    if (Math.abs(dx) < 0.2 && Math.abs(dy) < 0.2) return;
    // appliqué tout de suite à la planche affichée, et mémorisé dans le projet pour les régénérations
    for (const p of planche.prims) if (p.t === "txt" && p.id === g.id) { p.x += dx; p.y += dy; }
    const autres = dossier.problemes.filter((x) => x.plancheId !== planche.id);
    const maj: Dossier = { ...dossier, planches: [...dossier.planches], problemes: [...autres, ...verifierPlanche(planche)] };
    memoire = { sig, dossier: maj };
    setDossier(maj);
    const ancien = reglages.decalages[g.id] ?? { dx: 0, dy: 0 };
    majDossier({ decalages: { ...reglages.decalages, [g.id]: { dx: Math.round((ancien.dx + dx) * 100) / 100, dy: Math.round((ancien.dy + dy) * 100) / 100 } } });
  };

  const ouvrirProbleme = (p: Probleme) => {
    const i = dossier?.planches.findIndex((x) => x.id === p.plancheId) ?? -1;
    if (i >= 0) setRang(i);
    setSurbrillance(new Set(p.ids));
  };

  // --- Exports (vérification automatique avant export)
  const confirmer = () => !problemes.length || window.confirm(`${problemes.length} problème(s) détecté(s) par la vérification (textes qui se chevauchent, cotes illisibles…). Exporter quand même ?`);
  const exporterPDF = async (seule: boolean) => {
    if (!dossier || !confirmer()) return;
    const { dossierVersPDF } = await import("@/lib/dossier/export-pdf");
    const pages = seule && planche ? [planche] : dossier.planches;
    const octets = dossierVersPDF(pages, `${projet.nom} — dossier de plans`);
    const copie = new Uint8Array(octets.length);
    copie.set(octets);
    telecharger(new Blob([copie.buffer], { type: "application/pdf" }), nomExport(projet, seule && planche ? planche.numero : "dossier", "pdf"), "application/pdf");
  };
  const exporterDXF = async () => {
    if (!planche) return;
    const { plancheVersDXF } = await import("@/lib/dossier/export-dxf");
    telecharger(plancheVersDXF(planche), nomExport(projet, planche.numero, "dxf"), "application/dxf");
  };
  const exporterTableaux = async (format: "xlsx" | "csv") => {
    if (!dossier) return;
    const t = await import("@/lib/dossier/export-tableaux");
    const tableaux = t.tableauxDuDossier(dossier.planches);
    if (format === "xlsx") {
      const octets = t.tableauxVersXLSX(tableaux);
      const copie = new Uint8Array(octets.length);
      copie.set(octets);
      telecharger(new Blob([copie.buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), nomExport(projet, "tableaux", "xlsx"));
    } else {
      const tab = tableaux.find((x) => x.nom === csv) ?? tableaux[0];
      if (tab) telecharger(t.tableauVersCSV(tab), nomExport(projet, tab.nom.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase(), "csv"), "text/csv;charset=utf-8");
    }
  };
  const exporterIFC = async () => {
    if (!dossier) return;
    const { genererIFC } = await import("@/lib/export/ifc");
    const c = dossier.contexte;
    telecharger(genererIFC(projet, { toit: c.toit, st: c.st, plomb: c.plomb, ass: c.ass, hautMurs: c.a.alti.hautMurs, tn: c.a.alti.tn }), nomExport(projet, "enrichi", "ifc"), "application/x-step");
  };

  // --- Notice rédigée par l'IA (une seule requête, à la demande)
  const rediger = async () => {
    setNoticeIA(true);
    try {
      const { discussion: _d, ...pourIA } = projet;
      void _d;
      const r = await fetch("/api/notice", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projet: pourIA }) });
      const j = (await r.json()) as { notice?: string; erreur?: string; ia?: { fournisseur: string; modele: string } };
      if (!r.ok || !j.notice) throw new Error(j.erreur ?? "réponse vide");
      majDossier({ notice: j.notice });
      onMessage(`Notice rédigée${j.ia ? ` par ${j.ia.fournisseur} (${j.ia.modele})` : ""} : vous pouvez la modifier.`);
    } catch (e) {
      onMessage(`Notice non rédigée : ${(e as Error).message}. Le texte automatique reste disponible.`, true);
    } finally {
      setNoticeIA(false);
    }
  };
  const noticeAuto = useMemo(() => (dossier ? noticeParDefaut(dossier.contexte) : ""), [dossier]);
  const [brouillonNotice, setBrouillonNotice] = useState<string | null>(null);
  const tableauxDispo = useMemo(() => {
    const vus = new Set<string>();
    return (dossier?.planches ?? []).flatMap((p) => p.tableaux.map((t) => t.nom)).filter((n) => (vus.has(n) ? false : (vus.add(n), true)));
  }, [dossier]);

  const terrain = dossier?.contexte.a.terrain;
  const total = dossier?.contexte.devis;

  if (!projet.murs.length) return <div className="vide">Dessinez ou faites concevoir un plan, validez-le, puis générez le dossier.</div>;

  return (
    <div className="dossier" data-testid="onglet-dossier">
      <aside className="dossier-gauche">
        {!valide && (
          <p className="dossier-alerte" role="status">
            Le projet n&apos;est pas encore validé : le dossier est généré à partir du plan en cours.
          </p>
        )}
        <div className="dossier-actions">
          <button type="button" className="bouton principal large" data-testid="generer-dossier" disabled={!!progression} onClick={() => void generer()}>
            {progression ? "Génération…" : dossier ? "Régénérer le dossier" : "Générer le dossier"}
          </button>
          {progression && (
            <div className="dossier-progression" data-testid="progression-dossier">
              <progress max={1} value={progression.fraction} />
              <span>{progression.etape}</span>
            </div>
          )}
          {dossier && !progression && (
            <p className="dossier-resume" data-testid="resume-dossier">
              {dossier.planches.length} planches en {(dossier.dureeMs / 1000).toFixed(1).replace(".", ",")} s
              {total ? ` · estimation ${Math.round(total.totalGeneral).toLocaleString("fr-FR")} FCFA` : ""}
            </p>
          )}
        </div>

        <details data-testid="suivi-projet">
          <summary>Suivi du projet (versions, visas, journal)</summary>
          <p className="dossier-aide">
            Indice en cours : <strong data-testid="indice-courant">{reglages.indice || "A"}</strong>. « Créer une nouvelle version » fige la version actuelle (date, description, auteur,
            vérification, dates des prix) et passe à l&apos;indice suivant ; les modifications faites ensuite sont repérées sur les plans.
          </p>
          <label className="champ">
            <span>Description de la version à figer</span>
            <input type="text" value={descVersion} maxLength={400} data-testid="description-version" placeholder="ex. Esquisse remise au client" onChange={(e) => setDescVersion(e.target.value)} />
          </label>
          <button
            type="button"
            className="bouton"
            data-testid="nouvelle-version"
            onClick={() => {
              const indice = reglages.indice || "A";
              onAppliquer(creerVersion(projet, { description: descVersion || `Version ${indice}` }));
              setDescVersion("");
              onMessage(`Version ${indice} figée : le projet passe à l'indice suivant.`);
            }}
          >
            Créer une nouvelle version
          </button>
          {reglages.versions.length > 0 && (
            <ul className="liste-versions" data-testid="liste-versions">
              {reglages.versions.map((v) => (
                <li key={v.indice + v.date}>
                  <strong>{v.indice}</strong> · {dateFr(v.date.slice(0, 10))} · {v.description}
                  {v.auteur ? ` · ${v.auteur}` : ""} · {v.verification?.resume ?? ""}
                </li>
              ))}
            </ul>
          )}
          <label className="champ">
            <span>Repère de révision sur les plans</span>
            <select value={reglages.marqueRevision} data-testid="marque-revision" onChange={(e) => majDossier({ marqueRevision: e.target.value as "triangle" | "nuage" })}>
              <option value="triangle">Triangle avec l&apos;indice</option>
              <option value="nuage">Nuage de révision</option>
            </select>
          </label>
          <Champ
            libelle="Validité du devis (mois)"
            nombre
            valeur={String(reglages.devisValiditeMois)}
            onValider={(v) => majDossier({ devisValiditeMois: Math.max(1, Math.min(36, Math.round(Number(v.replace(",", ".")) || 3))) })}
          />
          {(["architecte", "ingenieur", "client"] as const).map((qui) => (
            <fieldset key={qui} className="dossier-prix">
              <legend>Validé par : {qui === "architecte" ? "architecte" : qui === "ingenieur" ? "ingénieur" : "client"}</legend>
              <Champ libelle="Nom" valeur={reglages.visas[qui].nom} onValider={(v) => majVisa(qui, { nom: v })} />
              <Champ libelle="Qualité" valeur={reglages.visas[qui].qualite} onValider={(v) => majVisa(qui, { qualite: v })} />
              <Champ libelle="Date (JJ/MM/AAAA)" valeur={reglages.visas[qui].date ? dateFr(reglages.visas[qui].date) : ""} onValider={(v) => majVisa(qui, { date: dateIso(v) ?? "" })} />
            </fieldset>
          ))}
          {(projet.journal?.length ?? 0) > 0 && (
            <>
              <p className="dossier-aide">Journal des actions importantes (les plus récentes) :</p>
              <ul className="liste-versions" data-testid="journal">
                {projet.journal!.slice(-12).reverse().map((e, i) => (
                  <li key={e.date + i}>
                    {dateFr(e.date.slice(0, 10))} {e.date.slice(11, 16)} — {e.action}
                  </li>
                ))}
              </ul>
            </>
          )}
        </details>

        <details open>
          <summary>Pièces du dossier</summary>
          <div className="ligne-boutons">
            <button type="button" className="bouton petit" onClick={() => majDossier({ exclues: [] })}>
              Tout cocher
            </button>
            <button type="button" className="bouton petit" onClick={() => majDossier({ exclues: PIECES_DOSSIER.map((p) => p.id) })}>
              Tout décocher
            </button>
          </div>
          {CATEGORIES.map((cat) => (
            <fieldset key={cat} className="dossier-pieces">
              <legend>{NOMS_CATEGORIES[cat]}</legend>
              {PIECES_DOSSIER.filter((p) => p.categorie === cat).map((p) => (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    data-testid={`piece-${p.id}`}
                    checked={!exclues.has(p.id)}
                    onChange={(e) => majDossier({ exclues: e.target.checked ? reglages.exclues.filter((x) => x !== p.id) : [...reglages.exclues, p.id] })}
                  />
                  {p.titre}
                </label>
              ))}
            </fieldset>
          ))}
        </details>

        <details>
          <summary>Cartouche et mise en page</summary>
          <Champ libelle="Maître d'ouvrage" valeur={reglages.maitreOuvrage} onValider={(v) => majDossier({ maitreOuvrage: v })} />
          <Champ libelle="Adresse du chantier" valeur={reglages.adresseChantier} onValider={(v) => majDossier({ adresseChantier: v })} />
          <Champ libelle="Auteur" valeur={reglages.auteur} onValider={(v) => majDossier({ auteur: v })} />
          <Champ libelle="Indice de révision" valeur={reglages.indice} onValider={(v) => majDossier({ indice: v || "A" })} />
          <label className="champ">
            <span>Format</span>
            <select value={reglages.format} data-testid="format-dossier" onChange={(e) => majDossier({ format: e.target.value as ReglagesDossier["format"] })}>
              <option value="A4">A4</option>
              <option value="A3">A3</option>
              <option value="A1">A1</option>
            </select>
          </label>
          <label className="champ">
            <span>Orientation</span>
            <select value={reglages.orientation} onChange={(e) => majDossier({ orientation: e.target.value as ReglagesDossier["orientation"] })}>
              <option value="auto">Automatique</option>
              <option value="paysage">Paysage</option>
              <option value="portrait">Portrait</option>
            </select>
          </label>
          <p className="dossier-aide">L&apos;échelle (1/20 à 1/500) est choisie automatiquement pour chaque planche ; le format est agrandi si un plan ne tient pas.</p>
        </details>

        <details>
          <summary>Terrain et implantation</summary>
          {terrain && (
            <>
              {!projet.terrain && <p className="dossier-aide">Terrain par défaut autour du bâtiment : saisissez les dimensions réelles du titre foncier.</p>}
              <Champ libelle="Largeur est-ouest (m)" nombre valeur={String(terrain.largeur)} onValider={(v) => majTerrain({ largeur: Number(v.replace(",", ".")) || terrain.largeur })} />
              <Champ libelle="Profondeur nord-sud (m)" nombre valeur={String(terrain.profondeur)} onValider={(v) => majTerrain({ profondeur: Number(v.replace(",", ".")) || terrain.profondeur })} />
              <label className="champ">
                <span>Côté de la rue</span>
                <select value={terrain.voie} onChange={(e) => majTerrain({ voie: e.target.value as Terrain["voie"] })}>
                  <option value="sud">Sud</option>
                  <option value="nord">Nord</option>
                  <option value="est">Est</option>
                  <option value="ouest">Ouest</option>
                </select>
              </label>
              <Champ libelle="Adresse" valeur={terrain.adresse} onValider={(v) => majTerrain({ adresse: v })} />
              <Champ libelle="Ville" valeur={terrain.ville} onValider={(v) => majTerrain({ ville: v })} />
              <Champ libelle="Repères (carrefour, bâtiment connu…)" valeur={terrain.reperes} onValider={(v) => majTerrain({ reperes: v })} />
              <label className="case-dossier">
                <input type="checkbox" checked={terrain.implantationVerifiee} onChange={(e) => majTerrain({ implantationVerifiee: e.target.checked })} />
                Implantation vérifiée par un géomètre
              </label>
            </>
          )}
        </details>

        <details>
          <summary>Toiture, assainissement</summary>
          <label className="champ">
            <span>Toit</span>
            <select value={toiture.type} data-testid="type-toit" onChange={(e) => majToiture({ type: e.target.value as Toiture["type"], materiau: e.target.value === "terrasse" ? "dalle" : toiture.materiau === "dalle" ? "tole-bac" : toiture.materiau })}>
              {FORMES_TOITURE.map((f) => (
                <option key={f.id} value={f.id}>{f.nom}</option>
              ))}
            </select>
          </label>
          <label className="champ">
            <span>Couverture</span>
            <select value={toiture.materiau} onChange={(e) => majToiture({ materiau: e.target.value as Toiture["materiau"] })}>
              {COUVERTURES_TOIT.filter((c) => (toiture.type === "terrasse") === (c.id === "dalle" || c.id === "vegetalisee")).map((c) => (
                <option key={c.id} value={c.id}>{c.nom}</option>
              ))}
            </select>
          </label>
          {toiture.type === "terrasse" && (
            <label className="case-dossier">
              <input type="checkbox" checked={toiture.accessible} onChange={(e) => majToiture({ accessible: e.target.checked, acrotere: e.target.checked ? Math.max(1, toiture.acrotere) : 0.3 })} />
              Toiture-terrasse accessible (acrotère ou garde-corps de 1,00 m)
            </label>
          )}
          {toiture.type !== "terrasse" && <Champ libelle="Débord de toit (m)" nombre valeur={String(toiture.debord)} onValider={(v) => majToiture({ debord: Math.min(2, Math.max(0, Number(v.replace(",", ".")) || 0)) })} />}
          {toiture.type !== "terrasse" && (
            <label className="champ">
              <span>Charpente</span>
              <select value={toiture.charpente} onChange={(e) => majToiture({ charpente: e.target.value as Toiture["charpente"] })}>
                <option value="bois">Bois</option>
                <option value="metal">Métallique</option>
              </select>
            </label>
          )}
          {controlerPente(projet, toiture) && <p className="dossier-aide avertissement">⚠ {controlerPente(projet, toiture)}</p>}
          {toiture.type !== "terrasse" && <Champ libelle="Pente (%)" nombre valeur={String(toiture.pente)} onValider={(v) => majToiture({ pente: Math.min(300, Math.max(1, Number(v.replace(",", ".")) || 20)) })} />}
          <label className="champ">
            <span>Eaux usées</span>
            <select value={reglages.assainissement} onChange={(e) => majDossier({ assainissement: e.target.value as ReglagesDossier["assainissement"] })}>
              <option value="fosse-puisard">Fosse septique + puisard</option>
              <option value="fosse-epandage">Fosse septique + épandage</option>
              <option value="reseau">Raccordement au réseau</option>
            </select>
          </label>
          <Champ libelle="Occupants (vide = 2 par chambre)" nombre valeur={reglages.occupants ? String(reglages.occupants) : ""} onValider={(v) => majDossier({ occupants: v ? Math.max(1, Math.round(Number(v)) || 1) : undefined })} />
          <p className="dossier-aide">Le toit choisi apparaît aussi dans la vue 3D (bouton « Toit »).</p>
        </details>

        {dossier && (
          <section className="dossier-liste" aria-label="Planches">
            <h3>Planches ({dossier.planches.length})</h3>
            <ol data-testid="liste-planches">
              {dossier.planches.map((p, i) => {
                const n = problemes.filter((x) => x.plancheId === p.id).length;
                return (
                  <li key={p.id}>
                    <button type="button" className={i === rang ? "actif" : ""} onClick={() => { setRang(i); setSurbrillance(new Set()); }}>
                      <strong>{p.numero}</strong> {p.titre}
                      <em>
                        {p.echelle ? `1/${p.echelle} · ` : ""}
                        {p.format}
                        {n ? ` · ${n} ⚠` : ""}
                      </em>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {dossier && (
          <details open={problemes.length > 0} data-testid="problemes-dossier">
            <summary>Vérification avant export ({problemes.length ? `${problemes.length} problème(s)` : "aucun problème"})</summary>
            {problemes.length ? (
              <ul className="dossier-problemes">
                {problemes.map((p, i) => (
                  <li key={i}>
                    <button type="button" onClick={() => ouvrirProbleme(p)}>
                      <strong>{p.numero}</strong> {p.message}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="dossier-aide">Aucun texte qui se chevauche, aucune cote illisible, aucune planche vide ni élément hors cadre.</p>
            )}
          </details>
        )}

        <details data-testid="bordereau-prix">
          <summary>Bordereau des prix</summary>
          <p className="dossier-aide">
            Chaque prix porte sa valeur (FCFA, fournitures et pose, hors taxes), son unité, sa source, la ville et la date du relevé. Une modification ne vaut que pour ce projet
            (pour tous les projets : catalogue/prix.json).
          </p>
          {etatBordereau.alertes.map((t) => (
            <p key={t} className="dossier-alerte" data-testid="alerte-prix">
              {t}
            </p>
          ))}
          <div className="ligne-boutons">
            <button type="button" className="bouton petit" data-testid="exporter-bordereau" onClick={() => telecharger(bordereauCsv(listePrix), nomExport(projet, "bordereau-prix", "csv"), "text/csv;charset=utf-8")}>
              Exporter en CSV
            </button>
            <button type="button" className="bouton petit" onClick={() => importPrixRef.current?.click()}>
              Importer un CSV
            </button>
            <input
              ref={importPrixRef}
              type="file"
              accept=".csv,text/csv"
              hidden
              data-testid="importer-bordereau"
              onChange={async (e) => {
                const fichier = e.target.files?.[0];
                e.target.value = "";
                if (!fichier) return;
                const r = importerBordereauCsv(await fichier.text(), reglages);
                onAppliquer(journaliser({ ...projet, dossier: { ...reglages, prix: r.prix, sourcesPrix: r.sourcesPrix } }, `Bordereau des prix importé (${r.lus} prix, fichier ${fichier.name.slice(0, 60)})`));
                onMessage(`${r.lus} prix importés.${r.erreurs.length ? ` ${r.erreurs.length} ligne(s) ignorée(s) : ${r.erreurs.slice(0, 3).join(" ")}` : ""}`, r.erreurs.length > 0 && r.lus === 0);
              }}
            />
            <button
              type="button"
              className="bouton petit"
              onClick={() => onAppliquer(journaliser({ ...projet, dossier: { ...reglages, prix: {}, sourcesPrix: {} } }, "Retour aux prix par défaut du catalogue"))}
            >
              Revenir aux prix par défaut
            </button>
          </div>
          <Champ
            libelle="Alerte si un prix a plus de (mois)"
            nombre
            valeur={String(reglages.alertePrixMois)}
            onValider={(v) => majDossier({ alertePrixMois: Math.max(1, Math.min(60, Math.round(Number(v.replace(",", ".")) || 6))) })}
          />
          <div className="bordereau-defile">
            <table className="bordereau" data-testid="table-bordereau">
              <thead>
                <tr>
                  <th>Désignation</th>
                  <th>Unité</th>
                  <th>Prix (FCFA)</th>
                  <th>Source</th>
                  <th>Ville</th>
                  <th>Date</th>
                </tr>
              </thead>
              {ORDRE_LOTS.map((lot) => (
                <tbody key={lot}>
                  <tr className="bordereau-lot">
                    <td colSpan={6}>{NOMS_LOTS[lot]}</td>
                  </tr>
                  {listePrix
                    .filter((p) => p.lot === lot)
                    .map((p) => (
                      <tr key={p.code} data-code={p.code} className={p.exemple ? "exemple" : p.modifie ? "modifie" : undefined}>
                        <td title={p.code}>{p.designation}</td>
                        <td>{p.unite}</td>
                        <td>
                          <CelluleBordereau valeur={String(p.prix)} nombre onValider={(v) => majPrix(p.code, { prix: v })} etiquette={`Prix de ${p.designation}`} />
                        </td>
                        <td>
                          <CelluleBordereau valeur={p.exemple ? "" : p.source} indication={p.exemple ? SOURCE_EXEMPLE : ""} onValider={(v) => majPrix(p.code, { source: v })} etiquette={`Source de ${p.designation}`} />
                        </td>
                        <td>
                          <CelluleBordereau valeur={p.ville} onValider={(v) => majPrix(p.code, { ville: v })} etiquette={`Ville de ${p.designation}`} />
                        </td>
                        <td className={p.date && ageMois(p.date, aujourdhui) > reglages.alertePrixMois ? "ancien" : undefined}>
                          <CelluleBordereau valeur={p.exemple ? "" : p.date ? dateFr(p.date) : ""} indication={p.exemple ? dateFr(p.date) : "JJ/MM/AAAA"} onValider={(v) => majPrix(p.code, { date: v })} etiquette={`Date du prix de ${p.designation}`} />
                        </td>
                      </tr>
                    ))}
                </tbody>
              ))}
            </table>
          </div>
        </details>

        {dossier && (
          <details>
            <summary>Notice descriptive</summary>
            <p className="dossier-aide">Texte généré automatiquement à partir du modèle. L&apos;IA peut le rédiger (une seule demande), puis vous le modifiez librement.</p>
            <textarea
              className="dossier-notice"
              data-testid="notice-dossier"
              value={brouillonNotice ?? reglages.notice ?? noticeAuto}
              onChange={(e) => setBrouillonNotice(e.target.value)}
              onBlur={() => {
                if (brouillonNotice !== null && brouillonNotice !== (reglages.notice ?? noticeAuto)) majDossier({ notice: brouillonNotice });
                setBrouillonNotice(null);
              }}
              rows={12}
            />
            <div className="ligne-boutons">
              <button type="button" className="bouton petit" data-testid="notice-ia" disabled={noticeIA} onClick={() => void rediger()}>
                {noticeIA ? "Rédaction…" : "Rédiger avec l'IA"}
              </button>
              {reglages.notice !== undefined && (
                <button type="button" className="bouton petit" onClick={() => majDossier({ notice: undefined })}>
                  Texte automatique
                </button>
              )}
            </div>
          </details>
        )}

        {dossier && (
          <details open>
            <summary>Exports</summary>
            <div className="dossier-exports">
              <button type="button" className="bouton" data-testid="export-pdf-dossier" onClick={() => void exporterPDF(false)}>
                PDF du dossier complet
              </button>
              <button type="button" className="bouton" data-testid="export-pdf-planche" onClick={() => void exporterPDF(true)}>
                PDF de la planche {planche?.numero}
              </button>
              <button type="button" className="bouton" data-testid="export-dxf" onClick={() => void exporterDXF()}>
                DXF de la planche {planche?.numero} (calques)
              </button>
              <button type="button" className="bouton" data-testid="export-xlsx" onClick={() => void exporterTableaux("xlsx")}>
                Tableaux (XLSX)
              </button>
              <div className="ligne-boutons">
                <select value={csv} onChange={(e) => setCsv(e.target.value)} aria-label="Tableau à exporter en CSV">
                  {tableauxDispo.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                <button type="button" className="bouton petit" data-testid="export-csv" onClick={() => void exporterTableaux("csv")}>
                  CSV
                </button>
              </div>
              <button type="button" className="bouton" data-testid="export-ifc-enrichi" onClick={() => void exporterIFC()}>
                IFC enrichi (toiture, structure, réseaux)
              </button>
            </div>
          </details>
        )}
      </aside>

      <section className="dossier-apercu">
        {planche ? (
          <>
            <div className="dossier-barre">
              <strong data-testid="titre-planche">
                {planche.numero} — {planche.titre}
              </strong>
              <span>
                {planche.format} {planche.orientation}
                {planche.echelle ? ` · 1/${planche.echelle}` : ""}
              </span>
              <span className="dossier-zoom">
                <button type="button" className="bouton petit" aria-label="Planche précédente" disabled={rang === 0} onClick={() => setRang(rang - 1)}>
                  ◀
                </button>
                <button type="button" className="bouton petit" aria-label="Planche suivante" disabled={!dossier || rang >= dossier.planches.length - 1} onClick={() => setRang(rang + 1)}>
                  ▶
                </button>
                <button type="button" className="bouton petit" aria-label="Dézoomer" onClick={() => setZoom((z) => Math.max(0.5, z / 1.25))}>
                  −
                </button>
                <span>{Math.round(zoom * 100)} %</span>
                <button type="button" className="bouton petit" aria-label="Zoomer" onClick={() => setZoom((z) => Math.min(6, z * 1.25))}>
                  +
                </button>
                <button type="button" className="bouton petit" onClick={() => setZoom(1)}>
                  Ajuster
                </button>
              </span>
            </div>
            {planche.remarques.length > 0 && <p className="dossier-remarques">{planche.remarques.join(" · ")}</p>}
            <div
              className="dossier-feuille"
              ref={apercuRef}
              data-testid="apercu-planche"
              onPointerDown={surAppui}
              onPointerMove={surDeplacement}
              onPointerUp={surRelache}
              onWheel={(e) => {
                if (!e.ctrlKey) return;
                e.preventDefault();
                setZoom((z) => Math.min(6, Math.max(0.5, z * (e.deltaY < 0 ? 1.15 : 1 / 1.15))));
              }}
            >
              <div className="dossier-page" style={{ width: zoom === 1 ? `min(100%, calc((100vh - 265px) * ${(planche.largeur / planche.hauteur).toFixed(4)}))` : `${zoom * 100}%`, aspectRatio: `${planche.largeur} / ${planche.hauteur}` }} dangerouslySetInnerHTML={{ __html: svg }} />
            </div>
            <p className="dossier-aide">Glissez une étiquette ou une cote pour la déplacer (Ctrl + molette pour zoomer). Les déplacements sont gardés lors des régénérations.</p>
          </>
        ) : (
          <div className="vide">{progression ? `${progression.etape}…` : "Cliquez sur « Générer le dossier »."}</div>
        )}
      </section>
    </div>
  );
}

/** Champ texte validé à la sortie (pas de régénération à chaque touche) */
/** Cellule modifiable du bordereau (validée à la sortie du champ ou par Entrée) */
function CelluleBordereau({ valeur, onValider, nombre, indication, etiquette }: { valeur: string; onValider: (v: string) => void; nombre?: boolean; indication?: string; etiquette: string }) {
  const [v, setV] = useState<string | null>(null);
  return (
    <input
      type="text"
      aria-label={etiquette}
      inputMode={nombre ? "decimal" : undefined}
      placeholder={indication}
      value={v ?? valeur}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        if (v !== null && v.trim() !== valeur) onValider(v.trim());
        setV(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

function Champ({ libelle, valeur, onValider, nombre, modifie }: { libelle: string; valeur: string; onValider: (v: string) => void; nombre?: boolean; modifie?: boolean }) {
  const [v, setV] = useState<string | null>(null);
  return (
    <label className={`champ${modifie ? " modifie" : ""}`}>
      <span>{libelle}</span>
      <input
        type="text"
        inputMode={nombre ? "decimal" : undefined}
        value={v ?? valeur}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          if (v !== null && v !== valeur) onValider(v.trim());
          setV(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
      />
    </label>
  );
}
