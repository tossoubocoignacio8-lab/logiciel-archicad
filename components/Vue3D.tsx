"use client";
/**
 * Vue3D.tsx — LA VUE 3D INTERACTIVE (interface autour du moteur three.js)
 *
 * Le moteur (lib/vues/moteur3d.ts) ne redessine l'image que lorsque quelque chose bouge.
 * Ce composant ajoute les commandes : vues rapides, visite, toit, coupe, rayons X,
 * mobilier, mesure, soleil (heure, jour, latitude), qualité et légende des couleurs.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { Projet, Selection } from "@/lib/modele/schema";
import { Moteur3D, NOMS_QUALITE, type Coupe, type ModeNiveaux, type NomVue, type Qualite } from "@/lib/vues/moteur3d";
import { cleDe, type Coloration } from "@/lib/vues/scene3d";
import { directionSoleil, instantLocal, PORTO_NOVO, positionSoleil } from "@/lib/vues/soleil";
import { ensoleillement, HEURES_TYPES, SAISONS } from "@/lib/climat/ensoleillement";
import { VILLES } from "@/lib/climat";
import { repereDe } from "@/lib/vues/mesures";

export type Reglages3D = { qualite: "auto" | Qualite; coloration: Coloration; latitude: number; longitude: number; fuseau: number };

type Props = {
  projet: Projet;
  selection: Selection;
  animation: boolean; // true = visite animée (caméra qui tourne autour du bâtiment)
  fond?: string; // couleur du fond (suit le thème)
  accent?: string; // couleur de sélection (suit le thème)
  reglages?: Reglages3D;
  onReglages?: (r: Partial<Reglages3D>) => void;
  onSelection: (s: Selection) => void;
  actif?: boolean; // false : vue cachée (onglet Plan affiché) ; la scène n'est remise à jour qu'au retour
};

const REGLAGES_DEFAUT: Reglages3D = { qualite: "auto", coloration: "materiaux", latitude: PORTO_NOVO.latitude, longitude: PORTO_NOVO.longitude, fuseau: PORTO_NOVO.fuseau };

const VUES: { id: NomVue; nom: string; titre: string }[] = [
  { id: "iso", nom: "3D", titre: "Vue 3D isométrique" },
  { id: "dessus", nom: "Dessus", titre: "Vue de dessus" },
  { id: "nord", nom: "N", titre: "Façade nord (haut du plan)" },
  { id: "sud", nom: "S", titre: "Façade sud" },
  { id: "est", nom: "E", titre: "Façade est" },
  { id: "ouest", nom: "O", titre: "Façade ouest" },
  { id: "recentrer", nom: "Recentrer", titre: "Recentrer sur le bâtiment" },
];

const aujourdhui = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const heureTexte = (h: number) => `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
const virgule = (v: number, d = 1) => v.toFixed(d).replace(".", ",");

export default function Vue3D({ projet, selection, animation, fond = "#e9eef3", accent = "#2563eb", reglages, onReglages, onSelection, actif = true }: Props) {
  const R = { ...REGLAGES_DEFAUT, ...reglages };
  const conteneur = useRef<HTMLDivElement>(null);
  const etiquette = useRef<HTMLDivElement>(null);
  const moteur = useRef<Moteur3D | null>(null);
  const rappelSelection = useRef(onSelection);
  rappelSelection.current = onSelection;
  const projetRef = useRef(projet);
  projetRef.current = projet;

  const [pret, setPret] = useState(false);
  const [toit, setToit] = useState(false);
  const [mobilier, setMobilier] = useState(true);
  const [rayonsX, setRayonsX] = useState(false);
  const [coupe, setCoupe] = useState<Coupe>({ actif: false, axe: "horizontale", valeur: 1.2 });
  const [mesure, setMesure] = useState(false);
  // V2 : niveaux et mode Nuit
  const [modeNiveaux, setModeNiveaux] = useState<ModeNiveaux>("tous");
  const [niveauIsole, setNiveauIsole] = useState<string | null>(null);
  const [nuit, setNuit] = useState(false);
  const [distance, setDistance] = useState<{ d: number | null; n: number }>({ d: null, n: 0 });
  const [visite, setVisite] = useState(false);
  const [panneau, setPanneau] = useState<null | "soleil" | "reglages">(null);
  const [legende, setLegende] = useState(false);
  const [jour, setJour] = useState(aujourdhui);
  const [heure, setHeure] = useState(10);
  const [qualite, setQualite] = useState<Qualite>("moyenne");
  const [avis, setAvis] = useState<string | null>(null);
  const [infos, setInfos] = useState({ fps: 0, appels: 0, triangles: 0, carte: "" });

  // --- 1. Création du moteur (une seule fois)
  useEffect(() => {
    const m = new Moteur3D(
      conteneur.current!,
      {
        onSelection: (cle) => {
          if (!cle) return rappelSelection.current(null);
          const i = cle.indexOf(":");
          rappelSelection.current({ famille: cle.slice(0, i) as NonNullable<Selection>["famille"], id: cle.slice(i + 1) });
        },
        onQualiteAuto: (q, raison) => {
          setQualite(q);
          setAvis(`Affichage un peu lent (${raison}) : qualité abaissée à « ${NOMS_QUALITE[q]} ».`);
        },
        onVisite: setVisite,
        onMesure: (d, n) => setDistance({ d, n }),
      },
      { fond, accent, qualite: R.qualite },
    );
    m.etiquetteMesure = etiquette.current;
    moteur.current = m;
    setQualite(m.qualite);
    m.charger(projetRef.current, { coloration: R.coloration, animer: false, cadrer: true });
    setPret(true);
    return () => {
      m.dispose();
      moteur.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- 2. Mise à jour en direct quand le projet change (au plus une reconstruction par image).
  //        Vue cachée : rien n'est recalculé ; au retour sur l'onglet 3D, une seule reconstruction, sans animation.
  const charge = useRef<{ projet: Projet; coloration: string } | null>(null);
  const actifAvant = useRef(actif);
  useEffect(() => {
    if (!charge.current) {
      charge.current = { projet, coloration: R.coloration };
      return;
    }
    if (!actif) return;
    if (charge.current.projet === projet && charge.current.coloration === R.coloration) return;
    const enDirect = charge.current.coloration === R.coloration && actifAvant.current;
    charge.current = { projet, coloration: R.coloration };
    const id = requestAnimationFrame(() => moteur.current?.charger(projet, { coloration: R.coloration, animer: enDirect }));
    return () => cancelAnimationFrame(id);
  }, [projet, R.coloration, actif]);
  useEffect(() => {
    actifAvant.current = actif;
    if (actif) moteur.current?.demander();
  }, [actif]);

  // --- Sélection (sans reconstruire la scène)
  useEffect(() => {
    moteur.current?.setSelection(selection ? cleDe(selection) : null);
  }, [selection, pret]);

  useEffect(() => moteur.current?.setFond(fond, accent), [fond, accent]);

  useEffect(() => {
    const m = moteur.current;
    if (!m) return;
    m.setQualite(R.qualite);
    setQualite(m.qualite);
  }, [R.qualite]);

  useEffect(() => moteur.current?.setAffichage({ toit, mobilier, rayonsX, coupe }), [toit, mobilier, rayonsX, coupe, pret]);
  useEffect(() => moteur.current?.setMesure(mesure), [mesure]);
  useEffect(() => moteur.current?.setNiveaux(modeNiveaux, niveauIsole), [modeNiveaux, niveauIsole, pret]);
  useEffect(() => moteur.current?.setNuit(nuit), [nuit, pret]);

  // --- Soleil : heure, jour, latitude (Porto-Novo par défaut) ; le nord du plan est pris en compte
  const nord = repereDe(projet).nord;
  const soleil = useMemo(
    () => positionSoleil({ date: instantLocal(jour, heure, R.fuseau), latitude: R.latitude, longitude: R.longitude }),
    [jour, heure, R.fuseau, R.latitude, R.longitude],
  );
  useEffect(() => moteur.current?.setSoleil(directionSoleil(soleil, nord)), [soleil, nord, pret]);
  const villeCourante = VILLES.find((v) => Math.abs(v.latitude - R.latitude) < 0.005 && Math.abs(v.longitude - R.longitude) < 0.005);
  const etude = useMemo(() => ensoleillement({ latitude: R.latitude, longitude: R.longitude, fuseau: R.fuseau }, jour), [R.latitude, R.longitude, R.fuseau, jour]);

  // --- Animation de présentation (projet validé)
  useEffect(() => {
    moteur.current?.setRotationAuto(animation && actif);
  }, [animation, actif]);

  // --- Informations de performance (rafraîchies quand le panneau des réglages est ouvert)
  useEffect(() => {
    if (panneau !== "reglages") return;
    const f = () => {
      const s = moteur.current?.stats;
      if (s) setInfos({ fps: s.fps, appels: s.appels, triangles: s.triangles, carte: s.carte });
    };
    f();
    const id = setInterval(f, 800);
    return () => clearInterval(id);
  }, [panneau]);

  useEffect(() => {
    if (!avis) return;
    const id = setTimeout(() => setAvis(null), 5000);
    return () => clearTimeout(id);
  }, [avis]);

  const m = moteur.current;
  const [bMin, bMax] = m?.bornesCoupe(coupe.axe) ?? [0.1, 3];
  const nomSel = selection && m ? m.nomElement(cleDe(selection)) : null;
  const entrees = m?.legende ?? [];
  const niveaux3d = [...projet.niveaux].sort((a, b) => a.altitude - b.altitude).filter((n) => projet.murs.some((x) => x.niveauId === n.id) || projet.dalles.some((x) => x.niveauId === n.id));

  const bouton = (actif: boolean, nom: string, titre: string, action: () => void, testid: string) => (
    <button type="button" className={actif ? "actif" : ""} aria-pressed={actif} title={titre} onClick={action} data-testid={testid}>
      {nom}
    </button>
  );

  return (
    <div className="vue3d" data-testid="vue3d">
      <div ref={conteneur} className="vue3d-toile" />

      {/* Vues rapides et visite */}
      <div className="barre3d barre3d-g" role="toolbar" aria-label="Vues rapides">
        {VUES.map((v) => (
          <button key={v.id} type="button" title={v.titre} onClick={() => m?.vue(v.id)} data-vue={v.id}>
            {v.nom}
          </button>
        ))}
        <span className="sep" />
        {bouton(visite, visite ? "Quitter la visite" : "Visite", "Visite à la première personne (ZQSD ou flèches, souris pour regarder)", () => (visite ? m?.quitterVisite() : m?.entrerVisite()), "visite")}
      </div>

      {/* Outils d'affichage */}
      <div className="barre3d barre3d-d" role="toolbar" aria-label="Affichage 3D">
        {bouton(toit, "Toit", "Afficher le toit et les plafonds", () => setToit(!toit), "outil-toit")}
        {bouton(coupe.actif, "Coupe", "Vue en coupe : faites glisser le plan de coupe", () => setCoupe({ ...coupe, actif: !coupe.actif }), "outil-coupe")}
        {bouton(rayonsX, "Rayons X", "Murs semi-transparents pour voir le mobilier", () => setRayonsX(!rayonsX), "outil-rayons-x")}
        {bouton(mobilier, "Mobilier", "Afficher ou masquer le mobilier", () => setMobilier(!mobilier), "outil-mobilier")}
        {bouton(nuit, nuit ? "Nuit" : "Jour", "Mode Jour / Nuit : la nuit, les luminaires éclairent la scène", () => setNuit(!nuit), "outil-nuit")}
        {bouton(mesure, "Mesurer", "Mesure : cliquez deux points", () => setMesure(!mesure), "outil-mesure")}
        {bouton(panneau === "soleil", "Soleil", "Position du soleil (heure, jour, lieu)", () => setPanneau(panneau === "soleil" ? null : "soleil"), "outil-soleil")}
        {bouton(panneau === "reglages", "Réglages", "Qualité d'affichage et couleurs", () => setPanneau(panneau === "reglages" ? null : "reglages"), "outil-reglages")}
      </div>

      {/* V2 : niveaux (tous, isolé, vue éclatée) */}
      {niveaux3d.length > 1 && (
        <div className="barre3d barre3d-niveaux" role="toolbar" aria-label="Niveaux en 3D" data-testid="niveaux-3d">
          {bouton(modeNiveaux === "tous", "Tous", "Afficher tous les niveaux", () => setModeNiveaux("tous"), "niveaux3d-tous")}
          {bouton(modeNiveaux === "eclate", "Éclater", "Vue éclatée : les niveaux s'écartent", () => setModeNiveaux(modeNiveaux === "eclate" ? "tous" : "eclate"), "niveaux3d-eclate")}
          <select
            value={modeNiveaux === "isole" ? (niveauIsole ?? "") : ""}
            onChange={(e) => {
              if (!e.target.value) return setModeNiveaux("tous");
              setNiveauIsole(e.target.value);
              setModeNiveaux("isole");
            }}
            title="Isoler un niveau"
            data-testid="niveaux3d-isoler"
          >
            <option value="">Isoler un niveau…</option>
            {niveaux3d.map((n) => (
              <option key={n.id} value={n.id}>
                {n.nom}
              </option>
            ))}
          </select>
        </div>
      )}

      {coupe.actif && (
        <div className="panneau3d coupe3d" data-testid="panneau-coupe">
          <label>
            Coupe{" "}
            <select value={coupe.axe} onChange={(e) => {
              const axe = e.target.value as Coupe["axe"];
              const [a, b] = m?.bornesCoupe(axe) ?? [0, 3];
              setCoupe({ actif: true, axe, valeur: axe === "horizontale" ? Math.min(1.2, b) : (a + b) / 2 });
            }}>
              <option value="horizontale">horizontale (hauteur)</option>
              <option value="verticale">verticale (est-ouest)</option>
            </select>
          </label>
          <input
            type="range"
            min={bMin}
            max={bMax}
            step={0.05}
            value={Math.min(bMax, Math.max(bMin, coupe.valeur))}
            onChange={(e) => setCoupe({ ...coupe, valeur: Number(e.target.value) })}
            aria-label="Position du plan de coupe"
            data-testid="curseur-coupe"
          />
          <span>{virgule(coupe.valeur, 2)} m</span>
        </div>
      )}

      {panneau === "soleil" && (
        <div className="panneau3d soleil3d" data-testid="panneau-soleil">
          <strong>Soleil</strong>
          <label>
            Jour <input type="date" value={jour} onChange={(e) => e.target.value && setJour(e.target.value)} data-testid="soleil-jour" />
          </label>
          <label>
            Heure <input type="range" min={5} max={19.5} step={0.25} value={heure} onChange={(e) => setHeure(Number(e.target.value))} data-testid="soleil-heure" />
            <span>{heureTexte(heure)}</span>
          </label>
          {/* V1.9 : étude d'ensoleillement simple — saisons, heures types, ville du Bénin */}
          <div className="boutons-saisons" data-testid="soleil-saisons">
            {SAISONS.map((x) => (
              <button key={x.id} type="button" className={jour.slice(5) === x.jour ? "actif" : ""} onClick={() => setJour(`${jour.slice(0, 4)}-${x.jour}`)} title={x.nom}>
                {x.nom.split(" (")[0]}
              </button>
            ))}
          </div>
          <div className="boutons-saisons" data-testid="soleil-heures">
            {HEURES_TYPES.map((h) => (
              <button key={h} type="button" className={heure === h ? "actif" : ""} onClick={() => setHeure(h)}>
                {heureTexte(h)}
              </button>
            ))}
          </div>
          <label>
            Ville{" "}
            <select
              value={villeCourante?.id ?? ""}
              onChange={(e) => {
                const v = VILLES.find((x) => x.id === e.target.value);
                if (v) onReglages?.({ latitude: v.latitude, longitude: v.longitude, fuseau: v.fuseau });
              }}
              data-testid="soleil-ville"
            >
              {!villeCourante && <option value="">Autre lieu</option>}
              {VILLES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.nom}
                </option>
              ))}
            </select>
          </label>
          <table className="tableau-ensoleillement" data-testid="soleil-facades">
            <thead>
              <tr>
                <th>Façade</th>
                <th>Soleil direct</th>
                <th>dont bas</th>
              </tr>
            </thead>
            <tbody>
              {etude.facades.map((x) => (
                <tr key={x.facade} className={(x.facade === "est" || x.facade === "ouest") && x.heuresBasses > 1 ? "moyen" : ""}>
                  <td>{x.facade[0].toUpperCase() + x.facade.slice(1)}</td>
                  <td>{virgule(x.heures)} h</td>
                  <td>{virgule(x.heuresBasses)} h</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="discret">Soleil à midi : {virgule(etude.hauteurMidi, 0)}° au-dessus de l&apos;horizon. Les soleils bas (moins de 35°) du matin et du soir frappent l&apos;Est et l&apos;Ouest : à protéger.</p>
          <label>
            Latitude{" "}
            <input type="number" step={0.01} min={-66} max={66} value={R.latitude} onChange={(e) => onReglages?.({ latitude: Math.max(-66, Math.min(66, Number(e.target.value) || 0)) })} data-testid="soleil-latitude" />°
          </label>
          <p className="discret" data-testid="soleil-position">
            {soleil.hauteur > 0
              ? `Hauteur ${virgule(soleil.hauteur)}° · azimut ${virgule(soleil.azimut, 0)}° (${pointCardinal(soleil.azimut)})`
              : "Le soleil est sous l'horizon."}
          </p>
          {(R.latitude !== PORTO_NOVO.latitude || R.longitude !== PORTO_NOVO.longitude) && (
            <button type="button" className="lien" onClick={() => onReglages?.({ latitude: PORTO_NOVO.latitude, longitude: PORTO_NOVO.longitude, fuseau: PORTO_NOVO.fuseau })}>
              Revenir à {PORTO_NOVO.nom}
            </button>
          )}
          {R.latitude === PORTO_NOVO.latitude && <p className="discret">Lieu : {PORTO_NOVO.nom}</p>}
        </div>
      )}

      {panneau === "reglages" && (
        <div className="panneau3d reglages3d" data-testid="panneau-reglages">
          <strong>Qualité d&apos;affichage</strong>
          <select value={R.qualite} onChange={(e) => onReglages?.({ qualite: e.target.value as Reglages3D["qualite"] })} data-testid="qualite">
            <option value="auto">Automatique (actuelle : {NOMS_QUALITE[qualite]})</option>
            <option value="basse">Basse : sans ombres, la plus fluide</option>
            <option value="moyenne">Moyenne : ombres douces, reflets</option>
            <option value="haute">Haute : + occlusion ambiante</option>
          </select>
          <strong>Couleurs</strong>
          <div className="choix-ligne">
            <label>
              <input type="radio" name="coloration" checked={R.coloration === "materiaux"} onChange={() => onReglages?.({ coloration: "materiaux" })} /> Matériaux réels
            </label>
            <label>
              <input type="radio" name="coloration" checked={R.coloration === "categories"} onChange={() => onReglages?.({ coloration: "categories" })} data-testid="coloration-categories" /> Par catégorie
            </label>
          </div>
          <p className="discret" data-testid="infos-perf">
            {infos.fps ? `${infos.fps} images/s en mouvement · ` : ""}
            {infos.appels} appels de dessin · {Math.round(infos.triangles / 1000)} k triangles
          </p>
          <p className="discret">Carte graphique : {infos.carte || "—"}</p>
        </div>
      )}

      {/* Légende repliable */}
      {(
        <div className={`legende3d${legende ? " ouverte" : ""}`}>
          <button type="button" onClick={() => setLegende(!legende)} aria-expanded={legende} data-testid="legende-3d">
            Légende {legende ? "▾" : "▸"}
          </button>
          {legende && (
            <ul>
              {entrees.map((e) => (
                <li key={e.nom}>
                  <span className="pastille3d" style={{ background: e.couleur }} /> {e.nom}
                </li>
              ))}
              <li className="discret">{R.coloration === "materiaux" ? "Couleurs des matériaux réels." : "Une couleur par catégorie d'élément."}</li>
            </ul>
          )}
        </div>
      )}

      {/* Bandeau d'information */}
      <div className="info3d" data-testid="info-3d">
        {visite
          ? "Visite : ZQSD (ou WASD) et flèches pour marcher, Maj pour aller plus vite, glisser la souris pour regarder, Échap pour sortir."
          : mesure
            ? distance.d !== null
              ? `Distance : ${virgule(distance.d, 2)} m — cliquez un nouveau point pour recommencer.`
              : distance.n === 1
                ? "Cliquez le second point."
                : "Cliquez le premier point à mesurer."
            : nomSel
              ? nomSel
              : "Glisser : tourner · clic droit ou Maj + glisser : déplacer · molette : zoom vers le curseur · clic : sélectionner"}
      </div>
      <div ref={etiquette} className="etiquette-mesure" data-testid="mesure-3d" style={{ display: "none" }} />
      {avis && (
        <div className="avis3d" role="status" data-testid="avis-qualite">
          {avis}
        </div>
      )}
    </div>
  );
}

function pointCardinal(azimut: number): string {
  const noms = ["nord", "nord-est", "est", "sud-est", "sud", "sud-ouest", "ouest", "nord-ouest"];
  return noms[Math.round((((azimut % 360) + 360) % 360) / 45) % 8];
}
