"use client";

/**
 * ImporterPlan — V1.11 : « Partir d'un plan existant »
 * ===================================================
 * Assistant en plein écran :
 *   1. choix du fichier (DXF, PNG, JPG, PDF ; 20 Mo au plus) ;
 *   2a. DXF : correspondance des calques (murs, portes, fenêtres, cotes, mobilier, noms, ignorer), unité
 *       détectée ou choisie, vérification avec une cote connue ;
 *   2b. image / PDF : page du PDF, redressement de la perspective (4 coins + dimensions réelles), calage de
 *       l'échelle (2 points + distance), puis lecture automatique, lecture par l'IA (avec accord) ou décalque ;
 *   3. vérification : chaque mur, ouverture, nom de pièce et meuble proposé est surligné ; l'utilisateur le garde,
 *      le corrige (épaisseur, largeur, type, nom, extrémités glissées) ou l'écarte, puis crée le projet.
 * Tout se passe dans le navigateur ; seule la lecture par l'IA envoie l'image (réduite) au serveur, après accord.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { Fond, Projet } from "@/lib/modele/schema";
import { lireDXF, type DessinDXF, type Pt } from "@/lib/import/dxf";
import { NOMS_ROLES, ROLES, UNITES, controleCote, cotesDuFichier, decalageVersOrigine, decalerProposition, detecterUnite, devinerRoles, propositionDXF, svgFond, type Role } from "@/lib/import/analyse-dxf";
import { echelonnerProposition, pointSurMurPropose, resumeProposition, type Proposition } from "@/lib/import/murs";
import { analyserImage, echelleDeuxPoints, redresser } from "@/lib/import/image";
import { propositionDepuisLecture, type LectureIA } from "@/lib/import/lecture-ia";
import { creerProjetImport, type ResultatImport } from "@/lib/import/projet";
import { PX_FOND, PX_IA, canvasEnGris, canvasEnJPEG, genreDe, grisEnCanvas, imageVersCanvas, pdfVersCanvas, verifierTaille } from "@/lib/import/fichier";

type Etape = "fichier" | "calques" | "calage" | "verification";
type Selection = { genre: "mur" | "ouverture" | "etiquette" | "meuble"; id: string } | null;
type FondBrut = Omit<Fond, "fichier" | "source" | "date">;

const nf = (v: number, d = 2) => v.toFixed(d).replace(".", ",");
const lireNombre = (s: string) => {
  const v = parseFloat(s.replace(",", ".").replace(/[^\d.-]/g, ""));
  return Number.isFinite(v) ? v : NaN;
};
const versBase64 = (t: string) => btoa(unescape(encodeURIComponent(t)));

export default function ImporterPlan(props: { onCreer: (r: ResultatImport) => void; onFermer: () => void }) {
  const [etape, setEtape] = useState<Etape>("fichier");
  const [fichier, setFichier] = useState<File | null>(null);
  const [genre, setGenre] = useState<"dxf" | "image" | "pdf" | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [progression, setProgression] = useState<{ etape: string; part: number } | null>(null);
  // DXF
  const [dessin, setDessin] = useState<DessinDXF | null>(null);
  const [roles, setRoles] = useState<Record<string, Role>>({});
  const [raisons, setRaisons] = useState<Record<string, string>>({});
  const [m, setM] = useState(1);
  const [raisonUnite, setRaisonUnite] = useState("");
  const [coteIdx, setCoteIdx] = useState(0);
  const [coteReelle, setCoteReelle] = useState("");
  // image / PDF
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const [apercu, setApercu] = useState<string>("");
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [outilCalage, setOutilCalage] = useState<"echelle" | "coins" | null>("echelle");
  const [ptsEchelle, setPtsEchelle] = useState<Pt[]>([]);
  const [distance, setDistance] = useState("");
  const [coins, setCoins] = useState<Pt[]>([]);
  const [largeurR, setLargeurR] = useState("");
  const [hauteurR, setHauteurR] = useState("");
  const [k, setK] = useState<number | null>(null);
  const [redressee, setRedressee] = useState(false);
  const [accord, setAccord] = useState(false);
  const [messageIA, setMessageIA] = useState<string | null>(null);
  // vérification
  const [prop, setProp] = useState<Proposition | null>(null);
  const [fond, setFond] = useState<FondBrut | null>(null);
  const [sel, setSel] = useState<Selection>(null);
  const [mesureReelle, setMesureReelle] = useState("");
  const [detail, setDetail] = useState<string | undefined>(undefined);

  // ---------------------------------------------------------------- 1. fichier
  const choisir = async (f: File) => {
    setErreur(null);
    const g = genreDe(f);
    if (!g) return setErreur("Format non pris en charge : DXF, PNG, JPG ou PDF.");
    const t = verifierTaille(f);
    if (t) return setErreur(t);
    setFichier(f);
    setGenre(g);
    try {
      if (g === "dxf") {
        setProgression({ etape: "Lecture du DXF", part: 0.2 });
        await new Promise((r) => setTimeout(r, 0));
        const d = lireDXF(await f.text());
        if (!d.segs.length && !d.arcs.length) throw new Error("Aucun trait lisible dans ce DXF.");
        const u = detecterUnite(d);
        const rs = devinerRoles(d, u.unite.m);
        setDessin(d);
        setM(u.unite.m);
        setRaisonUnite(u.raison);
        setRoles(Object.fromEntries(rs.map((r) => [r.calque, r.role])));
        setRaisons(Object.fromEntries(rs.map((r) => [r.calque, r.raison])));
        setEtape("calques");
      } else {
        setProgression({ etape: g === "pdf" ? "Rendu de la page du PDF" : "Lecture de l'image", part: 0.3 });
        await chargerImage(f, g, 1);
        setEtape("calage");
      }
    } catch (e) {
      setErreur(`Fichier illisible : ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setProgression(null);
    }
  };

  const chargerImage = async (f: File, g: "image" | "pdf", p: number) => {
    let c: HTMLCanvasElement;
    if (g === "pdf") {
      const r = await pdfVersCanvas(f, p);
      c = r.canvas;
      setPages(r.pages);
      setPage(Math.min(p, r.pages));
    } else c = await imageVersCanvas(f);
    setSource(c);
    setApercu(c.toDataURL("image/jpeg", 0.85));
    setPtsEchelle([]);
    setCoins([]);
    setK(null);
    setRedressee(false);
  };

  // ---------------------------------------------------------------- 2a. DXF
  const cotes = useMemo(() => (dessin ? cotesDuFichier(dessin, m) : []), [dessin, m]);
  const controle = useMemo(() => {
    const c = cotes[coteIdx];
    const r = lireNombre(coteReelle);
    return c && r > 0 ? { ...controleCote(c.valeur, r), mesure: c.valeur } : null;
  }, [cotes, coteIdx, coteReelle]);

  const analyserDXF = async () => {
    if (!dessin) return;
    setProgression({ etape: "Paires de lignes parallèles (murs)", part: 0.3 });
    await new Promise((r) => setTimeout(r, 30));
    const p0 = propositionDXF(dessin, { m, roles });
    setProgression({ etape: "Ouvertures et noms des pièces", part: 0.8 });
    await new Promise((r) => setTimeout(r, 0));
    const d = decalageVersOrigine(p0);
    const p = decalerProposition(p0, d);
    const s = svgFond(dessin, m, roles, { decalage: d });
    let f: FondBrut | null = null;
    if (s) {
      const url = "data:image/svg+xml;base64," + versBase64(s.svg);
      if (url.length < 5_900_000) f = { image: url, x: s.x, y: s.y, largeur: s.largeur, hauteur: s.hauteur, opacite: 0.45, visible: true };
      else p.avertissements.push("Dessin d'origine trop lourd pour être gardé en calque de fond.");
    }
    const u = UNITES.find((x) => Math.abs(x.m - m) < 1e-9);
    setDetail(`unité ${u ? u.nom : `1 unité = ${m} m`}${controle ? `, cote de ${nf(controle.mesure)} m vérifiée (écart ${nf(controle.ecart, 1)} %)` : ""}`);
    setProp(p);
    setFond(f);
    setProgression(null);
    setEtape("verification");
  };

  // ---------------------------------------------------------------- 2b. image
  const surApercu = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!source || !outilCalage) return;
    const r = e.currentTarget.getBoundingClientRect();
    const q = { x: ((e.clientX - r.left) / r.width) * source.width, y: ((e.clientY - r.top) / r.height) * source.height };
    if (outilCalage === "echelle") setPtsEchelle((l) => (l.length >= 2 ? [q] : [...l, q]));
    else setCoins((l) => (l.length >= 4 ? [q] : [...l, q]));
  };

  const appliquerEchelle = () => {
    const dist = lireNombre(distance);
    if (ptsEchelle.length !== 2 || !(dist > 0)) return setErreur("Cliquez deux points sur l'image puis saisissez leur distance réelle (en mètres).");
    setErreur(null);
    setK(echelleDeuxPoints(ptsEchelle[0], ptsEchelle[1], dist));
  };

  const appliquerRedressement = async () => {
    const L = lireNombre(largeurR), H = lireNombre(hauteurR);
    if (!source || coins.length !== 4 || !(L > 0) || !(H > 0)) return setErreur("Placez les 4 coins (haut-gauche, haut-droit, bas-droit, bas-gauche) et saisissez la largeur et la hauteur réelles du rectangle.");
    setErreur(null);
    setProgression({ etape: "Redressement de la perspective", part: 0.4 });
    await new Promise((r) => setTimeout(r, 30));
    const marge = 1;
    const kk = Math.min(160, 2200 / (Math.max(L, H) + 2 * marge));
    const r = redresser(canvasEnGris(source), coins, L, H, kk, marge);
    const c = grisEnCanvas(r.image);
    setSource(c);
    setApercu(c.toDataURL("image/jpeg", 0.85));
    setCoins([]);
    setPtsEchelle([]);
    setK(r.pxParM);
    setRedressee(true);
    setOutilCalage("echelle");
    setProgression(null);
  };

  const fondImage = (c: HTMLCanvasElement, kk: number, d: Pt): FondBrut => ({ image: canvasEnJPEG(c, PX_FOND), x: d.x, y: d.y, largeur: c.width / kk, hauteur: c.height / kk, opacite: 0.5, visible: true });

  const analyserAuto = async () => {
    if (!source || !k) return;
    setErreur(null);
    const res = await analyserImage(canvasEnGris(source), { pxParM: k, progres: (e, part) => setProgression({ etape: e, part }) });
    const d = decalageVersOrigine(res.proposition);
    setProp(decalerProposition(res.proposition, d));
    setFond(fondImage(source, k, d));
    setDetail(`lecture automatique, échelle 1 m = ${nf(k, 1)} px${redressee ? ", perspective redressée" : ""}`);
    setProgression(null);
    setEtape("verification");
  };

  const lireIA = async () => {
    if (!source || !k) return;
    setAccord(false);
    setMessageIA(null);
    setProgression({ etape: "Envoi de l'image à l'IA (lecture du plan)", part: 0.3 });
    try {
      const r = await fetch("/api/lecture-plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ accord: true, image: canvasEnJPEG(source, PX_IA, 0.8) }) });
      const d = (await r.json()) as { lecture?: LectureIA; erreur?: string; ia?: { nom?: string; modele?: string } };
      if (!r.ok || !d.lecture) throw new Error(d.erreur ?? `erreur ${r.status}`);
      setProgression({ etape: "Mise à l'échelle de la réponse", part: 0.85 });
      const { proposition, coteIA } = propositionDepuisLecture(d.lecture, { l: source.width, h: source.height, pxParM: k });
      if (coteIA) {
        const ec = (coteIA.mesure / coteIA.valeur - 1) * 100;
        proposition.avertissements.unshift(`Cote lue par l'IA : ${nf(coteIA.valeur)} m, mesurée ${nf(coteIA.mesure)} m avec votre échelle (écart ${nf(ec, 1)} %).`);
      }
      const dd = decalageVersOrigine(proposition);
      setProp(decalerProposition(proposition, dd));
      setFond(fondImage(source, k, dd));
      setDetail(`lecture par l'IA${d.ia?.nom ? ` (${d.ia.nom})` : ""}, échelle 1 m = ${nf(k, 1)} px`);
      setEtape("verification");
    } catch (e) {
      setMessageIA(`L'IA n'est pas disponible pour le moment (${e instanceof Error ? e.message : String(e)}). Le décalque à la main et la lecture automatique restent possibles.`);
    } finally {
      setProgression(null);
    }
  };

  const decalquer = () => {
    if (!source || !k || !fichier) return;
    const vide: Proposition = { murs: [], ouvertures: [], etiquettes: [], meubles: [], avertissements: [] };
    const r = creerProjetImport(vide, { fichier: fichier.name, source: genre === "pdf" ? "pdf" : "image", fond: fondImage(source, k, { x: 0, y: 0 }), detail: "décalque à la main sur le calque de fond" });
    r.avertissements = ["Plan en calque de fond : tracez les murs, portes et fenêtres avec les outils habituels (opacité réglable au-dessus du plan)."];
    props.onCreer(r);
  };

  // ---------------------------------------------------------------- 3. vérification
  const corriger = (f: (p: Proposition) => Proposition) => setProp((p) => (p ? { ...f(p), resume: undefined } : p));
  const basculer = (s: NonNullable<Selection>) =>
    corriger((p) => ({
      ...p,
      murs: p.murs.map((x) => (s.genre === "mur" && x.id === s.id ? { ...x, accepte: !x.accepte } : x)),
      ouvertures: p.ouvertures.map((x) => (s.genre === "ouverture" && x.id === s.id ? { ...x, accepte: !x.accepte } : x)),
      etiquettes: p.etiquettes.map((x) => (s.genre === "etiquette" && x.id === s.id ? { ...x, accepte: !x.accepte } : x)),
      meubles: p.meubles.map((x) => (s.genre === "meuble" && x.id === s.id ? { ...x, accepte: !x.accepte } : x)),
    }));
  const murSel = sel?.genre === "mur" ? prop?.murs.find((x) => x.id === sel.id) : undefined;
  const ouvSel = sel?.genre === "ouverture" ? prop?.ouvertures.find((x) => x.id === sel.id) : undefined;
  const etiSel = sel?.genre === "etiquette" ? prop?.etiquettes.find((x) => x.id === sel.id) : undefined;
  const meuSel = sel?.genre === "meuble" ? prop?.meubles.find((x) => x.id === sel.id) : undefined;

  const mettreAEchelle = () => {
    const v = lireNombre(mesureReelle);
    if (!murSel || !(v > 0)) return;
    const L = Math.hypot(murSel.b.x - murSel.a.x, murSel.b.y - murSel.a.y);
    const f = v / L;
    corriger((p) => echelonnerProposition(p, f));
    setFond((fo) => (fo ? { ...fo, x: fo.x * f, y: fo.y * f, largeur: fo.largeur * f, hauteur: fo.hauteur * f } : fo));
    setDetail((d) => `${d ?? ""}, échelle corrigée sur un mur de ${nf(v)} m (×${nf(f, 3)})`);
    setMesureReelle("");
  };

  const creer = () => {
    if (!prop || !fichier) return;
    const r = creerProjetImport(prop, { fichier: fichier.name, source: genre ?? "image", fond: fond ?? undefined, detail: detail ? `${resumeProposition(prop)} ; ${detail}` : undefined });
    props.onCreer(r);
  };

  // déplacement des extrémités d'un mur (glisser)
  const svgRef = useRef<SVGSVGElement>(null);
  const [glisse, setGlisse] = useState<{ id: string; bout: "a" | "b" } | null>(null);
  useEffect(() => {
    if (!glisse) return;
    const bouger = (e: PointerEvent) => {
      const s = svgRef.current;
      const ctm = s?.getScreenCTM();
      if (!s || !ctm) return;
      const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      const pt = { x: Math.round(q.x * 100) / 100, y: Math.round(-q.y * 100) / 100 };
      corriger((p) => ({ ...p, murs: p.murs.map((w) => (w.id === glisse.id ? { ...w, [glisse.bout]: pt } : w)) }));
    };
    const fin = () => setGlisse(null);
    window.addEventListener("pointermove", bouger);
    window.addEventListener("pointerup", fin);
    return () => {
      window.removeEventListener("pointermove", bouger);
      window.removeEventListener("pointerup", fin);
    };
  }, [glisse]);

  const cadre = useMemo(() => {
    if (!prop) return { x: 0, y: 0, w: 10, h: 10 };
    const xs: number[] = [], ys: number[] = [];
    for (const w of prop.murs) xs.push(w.a.x, w.b.x), ys.push(w.a.y, w.b.y);
    if (fond) xs.push(fond.x, fond.x + fond.largeur), ys.push(fond.y, fond.y + fond.hauteur);
    if (!xs.length) return { x: 0, y: -10, w: 10, h: 10 };
    const x0 = Math.min(...xs) - 0.5, x1 = Math.max(...xs) + 0.5, y0 = Math.min(...ys) - 0.5, y1 = Math.max(...ys) + 0.5;
    return { x: x0, y: -y1, w: x1 - x0, h: y1 - y0 };
  }, [prop, fond]);
  const trait = cadre.w / 600;

  const compte = prop
    ? {
        murs: prop.murs.filter((x) => x.accepte).length,
        portes: prop.ouvertures.filter((x) => x.accepte && x.type === "porte").length,
        fenetres: prop.ouvertures.filter((x) => x.accepte && x.type === "fenetre").length,
        aVerifier: prop.ouvertures.filter((x) => x.accepte && x.aVerifier).length,
        noms: prop.etiquettes.filter((x) => x.accepte).length,
        meubles: prop.meubles.filter((x) => x.accepte).length,
      }
    : null;

  // ---------------------------------------------------------------- rendu
  return (
    <div className="import-voile" role="dialog" aria-modal="true" aria-label="Importer un plan" data-testid="import-plan">
      <div className="import-fenetre">
        <header className="import-entete">
          <h2>Partir d&apos;un plan existant</h2>
          <ol className="import-etapes">
            <li className={etape === "fichier" ? "actif" : ""}>Fichier</li>
            <li className={etape === "calques" || etape === "calage" ? "actif" : ""}>{genre === "dxf" ? "Calques et unité" : "Échelle"}</li>
            <li className={etape === "verification" ? "actif" : ""}>Vérification</li>
          </ol>
          <button type="button" className="bouton" onClick={props.onFermer} data-testid="import-fermer">
            Fermer
          </button>
        </header>

        {progression && (
          <div className="import-progression" data-testid="import-progression" role="status">
            <span>{progression.etape}…</span>
            <progress max={1} value={progression.part} />
          </div>
        )}
        {erreur && (
          <p className="import-erreur" role="alert" data-testid="import-erreur">
            {erreur}
          </p>
        )}

        {etape === "fichier" && (
          <div
            className="import-depot"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) void choisir(f);
            }}
          >
            <p>
              <strong>Importez un plan que vous possédez déjà</strong> pour en faire un projet Ossature modifiable.
            </p>
            <ul>
              <li>
                <strong>DXF</strong> (plan vectoriel issu d&apos;un logiciel de dessin) : murs, portes et fenêtres retrouvés à partir des calques.
              </li>
              <li>
                <strong>PNG, JPG</strong> (scan, photo, croquis) ou <strong>PDF</strong> (une page au choix) : échelle à caler, perspective à redresser.
              </li>
            </ul>
            <label className="bouton principal">
              Choisir un fichier…
              <input type="file" hidden accept=".dxf,.png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf" data-testid="import-fichier" onChange={(e) => e.target.files?.[0] && void choisir(e.target.files[0])} />
            </label>
            <p className="doux">Ou déposez-le ici. 20 Mo au plus. Le fichier reste dans votre navigateur.</p>
          </div>
        )}

        {etape === "calques" && dessin && (
          <div className="import-corps">
            <section>
              <h3>Que contient chaque calque ?</h3>
              <p className="doux">Proposé d&apos;après le nom et le contenu des calques. Les calques « Ignorer » ne sont pas utilisés.</p>
              <table className="import-calques" data-testid="import-calques">
                <thead>
                  <tr>
                    <th>Calque</th>
                    <th>Contenu</th>
                    <th>Rôle</th>
                  </tr>
                </thead>
                <tbody>
                  {dessin.calques.map((c) => (
                    <tr key={c.nom}>
                      <td>
                        <strong>{c.nom}</strong>
                        <div className="doux">{raisons[c.nom]}</div>
                      </td>
                      <td className="doux">
                        {[c.lignes && `${c.lignes} trait(s)`, c.arcs && `${c.arcs} arc(s)`, c.blocs && `${c.blocs} bloc(s)`, c.textes && `${c.textes} texte(s)`, c.cotes && `${c.cotes} cote(s)`].filter(Boolean).join(", ") || "vide"}
                      </td>
                      <td>
                        <select value={roles[c.nom] ?? "ignorer"} data-testid={`import-role-${c.nom}`} onChange={(e) => setRoles((r) => ({ ...r, [c.nom]: e.target.value as Role }))}>
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {NOMS_ROLES[r]}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className="import-cote">
              <h3>Unité du fichier</h3>
              <select value={String(m)} data-testid="import-unite" onChange={(e) => setM(Number(e.target.value))}>
                {UNITES.map((u) => (
                  <option key={u.cle} value={String(u.m)}>
                    {u.nom}
                  </option>
                ))}
                {!UNITES.some((u) => u.m === m) && <option value={String(m)}>1 unité = {m} m</option>}
              </select>
              <p className="doux">{raisonUnite}</p>
              <h3>Vérification avec une cote connue</h3>
              {cotes.length ? (
                <>
                  <label>
                    Cote du fichier{" "}
                    <select value={coteIdx} onChange={(e) => setCoteIdx(Number(e.target.value))} data-testid="import-cote-fichier">
                      {cotes.slice(0, 12).map((c, i) => (
                        <option key={i} value={i}>
                          {nf(c.valeur)} m{c.texte ? ` (« ${c.texte} »)` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Longueur réelle (m){" "}
                    <input value={coteReelle} onChange={(e) => setCoteReelle(e.target.value)} placeholder="ex. 10,85" data-testid="import-cote-reelle" size={8} />
                  </label>
                  {controle && (
                    <p className={controle.ok ? "import-ok" : "import-erreur"} data-testid="import-controle-cote">
                      {controle.ok ? `Échelle juste : écart de ${nf(controle.ecart, 1)} %.` : `Écart de ${nf(controle.ecart, 1)} % : l'unité ne convient pas.`}{" "}
                      {!controle.ok && (
                        <button type="button" className="bouton petit" onClick={() => setM((x) => x * controle.facteur)} data-testid="import-corriger-unite">
                          Corriger l&apos;échelle (×{nf(controle.facteur, 4)})
                        </button>
                      )}
                    </p>
                  )}
                </>
              ) : (
                <p className="doux">Aucune cote dans le fichier : vous pourrez vérifier la longueur d&apos;un mur connu à l&apos;étape suivante.</p>
              )}
              <button type="button" className="bouton principal large" onClick={() => void analyserDXF()} data-testid="import-analyser">
                Retrouver les murs, portes et fenêtres
              </button>
            </section>
          </div>
        )}

        {etape === "calage" && source && (
          <div className="import-corps">
            <section className="import-apercu">
              <div className="import-image" style={{ aspectRatio: `${source.width} / ${source.height}` }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={apercu} alt="Plan importé" />
                <svg viewBox={`0 0 ${source.width} ${source.height}`} onClick={surApercu} data-testid="import-apercu" style={{ cursor: outilCalage ? "crosshair" : "default" }}>
                  {ptsEchelle.map((q, i) => (
                    <circle key={i} cx={q.x} cy={q.y} r={source.width / 160} fill="#e0362c" />
                  ))}
                  {ptsEchelle.length === 2 && <line x1={ptsEchelle[0].x} y1={ptsEchelle[0].y} x2={ptsEchelle[1].x} y2={ptsEchelle[1].y} stroke="#e0362c" strokeWidth={source.width / 400} />}
                  {coins.length > 1 && <polygon points={coins.map((q) => `${q.x},${q.y}`).join(" ")} fill="rgba(37,99,235,.12)" stroke="#2563eb" strokeWidth={source.width / 400} />}
                  {coins.map((q, i) => (
                    <g key={i}>
                      <circle cx={q.x} cy={q.y} r={source.width / 140} fill="#2563eb" />
                      <text x={q.x + source.width / 100} y={q.y - source.width / 100} fontSize={source.width / 45} fill="#2563eb" fontWeight={700}>
                        {i + 1}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
            </section>
            <section className="import-cote">
              {genre === "pdf" && pages > 1 && (
                <label>
                  Page du PDF{" "}
                  <select value={page} data-testid="import-page" onChange={(e) => fichier && void chargerImage(fichier, "pdf", Number(e.target.value))}>
                    {Array.from({ length: pages }, (_, i) => (
                      <option key={i} value={i + 1}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <h3>1. Redresser une photo prise de travers (facultatif)</h3>
              <p className="doux">Placez les 4 coins d&apos;un rectangle connu (le contour de la maison) dans l&apos;ordre : haut-gauche, haut-droit, bas-droit, bas-gauche, puis ses dimensions réelles.</p>
              <button type="button" className={`bouton petit${outilCalage === "coins" ? " principal" : ""}`} onClick={() => setOutilCalage("coins")} data-testid="import-outil-coins">
                Placer les 4 coins ({coins.length}/4)
              </button>
              <div className="import-ligne">
                <input value={largeurR} onChange={(e) => setLargeurR(e.target.value)} placeholder="largeur (m)" size={9} data-testid="import-largeur-reelle" />
                <input value={hauteurR} onChange={(e) => setHauteurR(e.target.value)} placeholder="hauteur (m)" size={9} data-testid="import-hauteur-reelle" />
                <button type="button" className="bouton petit" onClick={() => void appliquerRedressement()} disabled={coins.length !== 4} data-testid="import-redresser">
                  Redresser
                </button>
              </div>
              {redressee && <p className="import-ok">Perspective redressée.</p>}
              <h3>2. Caler l&apos;échelle</h3>
              <p className="doux">Cliquez les deux extrémités d&apos;une cote connue, puis saisissez la distance réelle.</p>
              <button type="button" className={`bouton petit${outilCalage === "echelle" ? " principal" : ""}`} onClick={() => setOutilCalage("echelle")} data-testid="import-outil-echelle">
                Placer 2 points ({ptsEchelle.length}/2)
              </button>
              <div className="import-ligne">
                <input value={distance} onChange={(e) => setDistance(e.target.value)} placeholder="distance (m)" size={9} data-testid="import-distance" />
                <button type="button" className="bouton petit" onClick={appliquerEchelle} disabled={ptsEchelle.length !== 2} data-testid="import-caler">
                  Caler
                </button>
              </div>
              {k && (
                <p className="import-ok" data-testid="import-echelle">
                  Échelle : 1 m = {nf(k, 1)} px ({nf((source.width / k), 1)} × {nf(source.height / k, 1)} m).
                </p>
              )}
              <h3>3. Lire le plan</h3>
              <div className="import-actions">
                <button type="button" className="bouton principal" disabled={!k} onClick={() => void analyserAuto()} data-testid="import-analyser-image">
                  Lecture automatique (sans envoi)
                </button>
                <button type="button" className="bouton" disabled={!k} onClick={() => setAccord(true)} data-testid="import-lire-ia">
                  Lecture assistée par l&apos;IA…
                </button>
                <button type="button" className="bouton" disabled={!k} onClick={decalquer} data-testid="import-decalquer">
                  Décalquer à la main
                </button>
              </div>
              {!k && <p className="doux">Calez d&apos;abord l&apos;échelle.</p>}
              {messageIA && (
                <p className="import-erreur" role="alert" data-testid="import-ia-indisponible">
                  {messageIA}
                </p>
              )}
            </section>
          </div>
        )}

        {etape === "verification" && prop && compte && (
          <div className="import-corps">
            <section className="import-apercu">
              <svg ref={svgRef} className="import-revue" viewBox={`${cadre.x} ${cadre.y} ${cadre.w} ${cadre.h}`} data-testid="import-revue" onClick={() => setSel(null)}>
                {fond && <image href={fond.image} x={fond.x} y={-(fond.y + fond.hauteur)} width={fond.largeur} height={fond.hauteur} opacity={0.45} preserveAspectRatio="none" />}
                {prop.murs.map((w) => (
                  <line
                    key={w.id}
                    data-testid="import-mur"
                    data-accepte={w.accepte ? "oui" : "non"}
                    x1={w.a.x}
                    y1={-w.a.y}
                    x2={w.b.x}
                    y2={-w.b.y}
                    stroke={w.accepte ? (sel?.id === w.id ? "#ff7a00" : "#e0362c") : "#9aa0a6"}
                    strokeOpacity={w.accepte ? 0.6 : 0.35}
                    strokeDasharray={w.accepte ? undefined : `${trait * 6} ${trait * 4}`}
                    strokeWidth={Math.max(w.epaisseur, trait * 3)}
                    style={{ cursor: "pointer" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSel({ genre: "mur", id: w.id });
                    }}
                  />
                ))}
                {prop.ouvertures.map((o) => {
                  const w = prop.murs.find((x) => x.id === o.murId);
                  if (!w) return null;
                  const a = pointSurMurPropose(w, o.position - o.largeur / 2), b = pointSurMurPropose(w, o.position + o.largeur / 2);
                  const coul = !o.accepte ? "#9aa0a6" : o.aVerifier ? "#f59e0b" : o.type === "porte" ? "#16a34a" : "#2563eb";
                  return (
                    <line
                      key={o.id}
                      data-testid="import-ouverture"
                      data-type={o.type}
                      data-accepte={o.accepte ? "oui" : "non"}
                      x1={a.x}
                      y1={-a.y}
                      x2={b.x}
                      y2={-b.y}
                      stroke={sel?.id === o.id ? "#ff7a00" : coul}
                      strokeOpacity={0.85}
                      strokeWidth={Math.max(w.epaisseur + trait * 4, trait * 6)}
                      style={{ cursor: "pointer" }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSel({ genre: "ouverture", id: o.id });
                      }}
                    />
                  );
                })}
                {prop.meubles.map((x) => (
                  <rect key={x.id} data-testid="import-meuble" x={x.x - 0.3} y={-x.y - 0.3} width={0.6} height={0.6} fill={x.accepte ? "rgba(124,58,237,.35)" : "none"} stroke="#7c3aed" strokeWidth={trait * 1.5} onClick={(e) => (e.stopPropagation(), setSel({ genre: "meuble", id: x.id }))} />
                ))}
                {prop.etiquettes.map((t) => (
                  <text
                    key={t.id}
                    data-testid="import-etiquette"
                    x={t.p.x}
                    y={-t.p.y}
                    fontSize={trait * 16}
                    textAnchor="middle"
                    fill={t.accepte ? "#0f766e" : "#9aa0a6"}
                    fontWeight={700}
                    textDecoration={t.accepte ? undefined : "line-through"}
                    style={{ cursor: "pointer" }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSel({ genre: "etiquette", id: t.id });
                    }}
                  >
                    {t.nom}
                  </text>
                ))}
                {murSel &&
                  (["a", "b"] as const).map((bout) => (
                    <circle key={bout} cx={murSel[bout].x} cy={-murSel[bout].y} r={trait * 7} fill="#ff7a00" stroke="#fff" strokeWidth={trait * 1.5} style={{ cursor: "move" }} onPointerDown={(e) => (e.stopPropagation(), setGlisse({ id: murSel.id, bout }))} data-testid={`import-poignee-${bout}`} />
                  ))}
              </svg>
              <p className="doux import-legende">
                <span style={{ color: "#e0362c" }}>■</span> murs <span style={{ color: "#16a34a" }}>■</span> portes <span style={{ color: "#2563eb" }}>■</span> fenêtres <span style={{ color: "#f59e0b" }}>■</span> à vérifier <span style={{ color: "#9aa0a6" }}>■</span> écartés — cliquez un élément pour le corriger ou l&apos;écarter.
              </p>
            </section>
            <section className="import-cote">
              <h3>Résultat proposé</h3>
              <p data-testid="import-resume">
                {compte.murs} mur(s), {compte.portes} porte(s), {compte.fenetres} fenêtre(s){compte.aVerifier ? ` (dont ${compte.aVerifier} à vérifier)` : ""}, {compte.noms} nom(s) de pièce{compte.meubles ? `, ${compte.meubles} meuble(s)` : ""}.
              </p>
              {prop.avertissements.length > 0 && (
                <ul className="import-avertissements">
                  {prop.avertissements.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              )}
              {!sel && <p className="doux">Aucun élément sélectionné.</p>}
              {murSel && (
                <div className="import-edition" data-testid="import-edition">
                  <h4>Mur ({murSel.source})</h4>
                  <p>Longueur : {nf(Math.hypot(murSel.b.x - murSel.a.x, murSel.b.y - murSel.a.y))} m — glissez ses extrémités pour le corriger.</p>
                  <label>
                    Épaisseur (cm){" "}
                    <input type="number" min={5} max={60} value={Math.round(murSel.epaisseur * 100)} data-testid="import-epaisseur" onChange={(e) => corriger((p) => ({ ...p, murs: p.murs.map((w) => (w.id === murSel.id ? { ...w, epaisseur: Math.max(0.05, Number(e.target.value) / 100) } : w)) }))} />
                  </label>
                  <label className="case">
                    <input type="checkbox" checked={murSel.exterieur ?? false} onChange={(e) => corriger((p) => ({ ...p, murs: p.murs.map((w) => (w.id === murSel.id ? { ...w, exterieur: e.target.checked } : w)) }))} /> Mur de façade
                  </label>
                  <div className="import-ligne">
                    <span>Ce mur mesure en vrai</span>
                    <input value={mesureReelle} onChange={(e) => setMesureReelle(e.target.value)} placeholder="m" size={6} data-testid="import-mesure-reelle" />
                    <button type="button" className="bouton petit" onClick={mettreAEchelle} data-testid="import-mettre-echelle">
                      Mettre à l&apos;échelle
                    </button>
                  </div>
                </div>
              )}
              {ouvSel && (
                <div className="import-edition" data-testid="import-edition">
                  <h4>Ouverture ({ouvSel.source})</h4>
                  {ouvSel.aVerifier && <p className="import-attention">À vérifier : {ouvSel.aVerifier}.</p>}
                  <label>
                    Type{" "}
                    <select value={ouvSel.type} data-testid="import-type-ouverture" onChange={(e) => corriger((p) => ({ ...p, ouvertures: p.ouvertures.map((o) => (o.id === ouvSel.id ? { ...o, type: e.target.value as "porte" | "fenetre", aVerifier: undefined, source: "corrigée à la main" } : o)) }))}>
                      <option value="porte">Porte</option>
                      <option value="fenetre">Fenêtre</option>
                    </select>
                  </label>
                  <label>
                    Largeur (cm){" "}
                    <input type="number" min={40} max={400} value={Math.round(ouvSel.largeur * 100)} onChange={(e) => corriger((p) => ({ ...p, ouvertures: p.ouvertures.map((o) => (o.id === ouvSel.id ? { ...o, largeur: Math.max(0.4, Number(e.target.value) / 100) } : o)) }))} />
                  </label>
                </div>
              )}
              {etiSel && (
                <div className="import-edition" data-testid="import-edition">
                  <h4>Nom de pièce</h4>
                  <input value={etiSel.nom} data-testid="import-nom" onChange={(e) => corriger((p) => ({ ...p, etiquettes: p.etiquettes.map((t) => (t.id === etiSel.id ? { ...t, nom: e.target.value.slice(0, 60) } : t)) }))} />
                </div>
              )}
              {meuSel && (
                <div className="import-edition" data-testid="import-edition">
                  <h4>Meuble : {meuSel.catalogueId}</h4>
                  <p className="doux">{meuSel.source}</p>
                </div>
              )}
              {sel && (
                <button type="button" className="bouton" onClick={() => basculer(sel)} data-testid="import-basculer">
                  {[murSel, ouvSel, etiSel, meuSel].find(Boolean)?.accepte ? "Écarter cet élément" : "Garder cet élément"}
                </button>
              )}
              <div className="import-actions">
                <button type="button" className="bouton" onClick={() => setEtape(genre === "dxf" ? "calques" : "calage")}>
                  Retour
                </button>
                <button type="button" className="bouton principal large" onClick={creer} disabled={!compte.murs && !fond} data-testid="import-creer">
                  Créer le projet
                </button>
              </div>
            </section>
          </div>
        )}

        {accord && (
          <div className="import-accord" role="alertdialog" aria-modal="true" aria-label="Accord avant l'envoi à l'IA" data-testid="import-accord">
            <div>
              <h3>Envoyer l&apos;image à une IA ?</h3>
              <p>
                Pour proposer les murs, les portes, les fenêtres et les noms des pièces, l&apos;image du plan (réduite à {PX_IA} px) va passer par un <strong>service externe gratuit</strong> d&apos;intelligence artificielle (Gemini Flash-Lite de Google, ou un autre modèle gratuit en secours).
              </p>
              <p>
                <strong>L&apos;image ne doit contenir aucune information personnelle</strong> : noms, adresses, numéros de téléphone ou de parcelle, signatures. Masquez-les avant l&apos;envoi (ou recadrez le plan).
              </p>
              <p className="doux">Sans votre accord, rien n&apos;est envoyé : la lecture automatique (dans votre navigateur) et le décalque à la main restent disponibles.</p>
              <div className="import-actions">
                <button type="button" className="bouton principal" onClick={() => void lireIA()} data-testid="import-accord-oui">
                  J&apos;accepte, envoyer l&apos;image
                </button>
                <button
                  type="button"
                  className="bouton"
                  onClick={() => {
                    // sans accord : rien n'est envoyé, le plan devient un calque de fond à décalquer
                    setAccord(false);
                    decalquer();
                  }}
                  data-testid="import-accord-non"
                >
                  Non, je décalque à la main
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
