"use client";
/**
 * EtatIA.tsx — la page « État des IA » : quels fournisseurs gratuits sont actifs ou épuisés,
 * lequel a répondu en dernier, et la consommation du jour (requêtes et tokens).
 * Les données viennent de GET /api/etat-ia (aucune clé n'y figure).
 */

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useEspace } from "@/lib/espace/useEspace";
import { Logo } from "./Icones";

type ModeleEtat = {
  cle: string;
  nom: string;
  ids: string[];
  idsIntrouvables: string[];
  requetes: number;
  tokens: number;
  erreurs: number;
  exclusJusqua: number | null;
  raison: string | null;
  limites: { requetesParJour?: number; tokensParJour?: number; tokensParMinute?: number; simultanees?: number };
  quotaReel?: number;
  partBudget?: number;
  sante?: { etat: "disponible" | "sature" | "lent" | "panne"; t: number; ms?: number; source: "requete" | "controle"; detail?: string } | null;
  dansLeRelais?: boolean;
};
type FournisseurEtat = { id: string; nom: string; cle: boolean; remarque?: string; requetesParJour?: number; requetesParMinute?: number; modeles: ModeleEtat[] };
type Etat = {
  stockage: string;
  stockageOk: boolean;
  fournisseurs: FournisseurEtat[];
  derniere: { fournisseur: string; modele: string; id: string; tache: string; t: number } | null;
  erreurs: { t: number; modele: string; id: string; code: string; message: string }[];
  routes: Record<string, string[]>;
  methodeConception: string;
  limiteParJour: Record<string, number>;
  capacite?: Record<string, { estime: number; sansLimite: string[]; detail: { modele: string; reste: number }[] }>;
  seuilBudget?: number;
  journal?: { jour: string; parFournisseur: Record<string, Record<string, number>>; total: number; controles?: Record<string, number> }[];
  sante?: { retestMinutes: number; intervalleMinutes: number; partQuota: number };
};

const NOMS_SANTE = { disponible: "disponible", sature: "saturé", lent: "trop lent", panne: "en panne" } as const;
const COULEURS_SANTE = { disponible: "vert", sature: "orange", lent: "orange", panne: "rouge" } as const;

type ResultatEssai = {
  cle: string;
  modele: string;
  fournisseur: string;
  ok: boolean;
  id?: string;
  ms?: number;
  premierMorceauMs?: number;
  reflexion?: boolean;
  reglages?: string;
  code?: string;
  erreur?: string;
};
type Essai = { enCours: boolean; resultats?: ResultatEssai[]; erreur?: string };

const secondes = (ms?: number) => (ms === undefined || ms < 0 ? "—" : `${(ms / 1000).toFixed(1).replace(".", ",")} s`);

const heure = (t: number | string) => new Date(t).toLocaleString("fr-FR", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
const nombre = (n: number) => n.toLocaleString("fr-FR");
const TACHES: Record<string, string> = { conception: "Conception", retouche: "Retouches", discussion: "Génie civil", meuble: "Meuble sur mesure", notice: "Notice" };

export default function EtatIA() {
  useEspace(); // applique le thème choisi
  const [etat, setEtat] = useState<Etat | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [essais, setEssais] = useState<Record<string, Essai>>({});

  /** Bouton « Tester » : petite requête à chaque modèle du fournisseur (hors relais) */
  const tester = useCallback((fournisseur: string) => {
    setEssais((e) => ({ ...e, [fournisseur]: { enCours: true } }));
    fetch(`/api/etat-ia?essai=${encodeURIComponent(fournisseur)}`)
      .then(async (r) => {
        const d = (await r.json().catch(() => ({}))) as { essais?: ResultatEssai[] | string; erreur?: string };
        if (!r.ok || !Array.isArray(d.essais)) throw new Error(typeof d.essais === "string" ? d.essais : (d.erreur ?? `erreur ${r.status}`));
        setEssais((e) => ({ ...e, [fournisseur]: { enCours: false, resultats: d.essais as ResultatEssai[] } }));
      })
      .catch((err: Error) => setEssais((e) => ({ ...e, [fournisseur]: { enCours: false, erreur: err.message } })));
  }, []);

  const charger = useCallback(() => {
    fetch("/api/etat-ia")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`erreur ${r.status}`))))
      .then((d: Etat) => {
        setEtat(d);
        setErreur(null);
      })
      .catch((e: Error) => setErreur(`Impossible de lire l'état des IA (${e.message}).`));
  }, []);
  useEffect(() => {
    charger();
    const id = setInterval(charger, 30_000);
    return () => clearInterval(id);
  }, [charger]);

  const nomModele = (cle: string) => etat?.fournisseurs.flatMap((f) => f.modeles.map((m) => ({ ...m, f: f.nom }))).find((m) => m.cle === cle);

  return (
    <div className="perso">
      <header className="perso-entete">
        <Link href="/" className="bouton" data-testid="retour-atelier">
          ← Retour à l&apos;atelier
        </Link>
        <Logo />
        <h1>État des IA</h1>
        <button type="button" className="bouton" onClick={charger}>
          Actualiser
        </button>
      </header>
      <div className="etat-ia" data-testid="etat-ia">
        {erreur && <p className="alerte">{erreur}</p>}
        {!etat && !erreur && <p>Chargement…</p>}
        {etat && (
          <>
            <section className="carte">
              <h2>Dernière réponse</h2>
              {etat.derniere ? (
                <p data-testid="derniere-ia">
                  <strong>{etat.derniere.fournisseur}</strong> — {etat.derniere.modele} <code>{etat.derniere.id}</code>, {TACHES[etat.derniere.tache] ?? etat.derniere.tache}, le {heure(etat.derniere.t)}
                </p>
              ) : (
                <p>Aucune réponse depuis le démarrage du serveur (ou depuis minuit).</p>
              )}
              <p className="note">
                Conception : méthode « {etat.methodeConception === "programme" ? "l'IA programme, le code dessine" : "l'IA dessine tout le plan"} ». Compteurs :{" "}
                <span data-testid="stockage-ia">
                  {etat.stockage.includes("Upstash")
                    ? etat.stockageOk
                      ? "Upstash Redis, connecté (gardés et partagés entre les serveurs)"
                      : "Upstash Redis configuré mais injoignable : repli en mémoire pour le moment"
                    : "en mémoire (remis à zéro à chaque redémarrage du serveur)"}
                </span>
                .
              </p>
            </section>

            <section className="carte">
              <h2>Fournisseurs</h2>
              <div className="table-defile">
                <table className="table-etat">
                  <thead>
                    <tr>
                      <th>Fournisseur</th>
                      <th>Modèle</th>
                      <th>État</th>
                      <th>Santé (dernier contrôle)</th>
                      <th>Requêtes du jour</th>
                      <th>Tokens du jour</th>
                      <th>Erreurs</th>
                      <th>Test</th>
                    </tr>
                  </thead>
                  <tbody>
                    {etat.fournisseurs.flatMap((f) =>
                      f.modeles.map((m, i) => {
                        const exclu = m.exclusJusqua && m.exclusJusqua > Date.now();
                        const etiquette = !f.cle ? "clé absente" : exclu ? `épuisé jusqu'à ${heure(m.exclusJusqua!)}` : m.idsIntrouvables.length === m.ids.length ? "modèle introuvable" : "actif";
                        return (
                          <tr key={m.cle} className={!f.cle ? "inactif" : exclu ? "epuise" : "actif"}>
                            {i === 0 && (
                              <td rowSpan={f.modeles.length} title={f.remarque}>
                                <strong>{f.nom}</strong>
                                {f.remarque && <div className="note">{f.remarque}</div>}
                              </td>
                            )}
                            <td>
                              {m.nom}
                              <div className="note">
                                <code>{m.ids.find((x) => !m.idsIntrouvables.includes(x)) ?? m.ids[0]}</code>
                              </div>
                            </td>
                            <td>
                              <span className={`pastille-etat ${!f.cle ? "gris" : exclu ? "orange" : "vert"}`}>{etiquette}</span>
                              {exclu && m.raison && <div className="note">{m.raison}</div>}
                            </td>
                            <td data-testid={`sante-${m.cle}`}>
                              {m.sante ? (
                                <>
                                  <span className={`pastille-etat ${COULEURS_SANTE[m.sante.etat]}`}>{NOMS_SANTE[m.sante.etat]}</span>
                                  <div className="note">
                                    {m.sante.source === "controle" ? "contrôle" : "vraie requête"} à {heure(m.sante.t)}
                                    {m.sante.ms !== undefined ? ` · ${secondes(m.sante.ms)}` : ""}
                                  </div>
                                  {(m.sante.etat === "panne" || m.sante.etat === "lent") && <div className="note">sauté par le relais, retesté en arrière-plan</div>}
                                </>
                              ) : (
                                <span className="note">{m.dansLeRelais === false ? "hors du relais" : "pas encore contrôlé"}</span>
                              )}
                            </td>
                            <td>
                              {nombre(m.requetes)}
                              {(m.limites.requetesParJour ?? f.requetesParJour) ? ` / ${nombre((m.limites.requetesParJour ?? f.requetesParJour)!)}` : ""}
                              {m.quotaReel && <div className="note">quota relevé chez le fournisseur</div>}
                              {!!m.partBudget && etat.seuilBudget !== undefined && m.partBudget > etat.seuilBudget && <div className="note">{m.partBudget} % du quota : en fin de liste pour les retouches et la discussion</div>}
                            </td>
                            <td>
                              {nombre(m.tokens)}
                              {m.limites.tokensParJour ? ` / ${nombre(m.limites.tokensParJour)}` : ""}
                            </td>
                            <td>{m.erreurs}</td>
                            {i === 0 && (
                              <td rowSpan={f.modeles.length}>
                                <button type="button" className="bouton" data-testid={`tester-${f.id}`} disabled={!f.cle || essais[f.id]?.enCours} onClick={() => tester(f.id)}>
                                  {essais[f.id]?.enCours ? "Test…" : "Tester"}
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      }),
                    )}
                  </tbody>
                </table>
              </div>
              {etat.sante && (
                <p className="note" data-testid="explication-sante">
                  Santé : chaque vraie requête met à jour l&apos;état du modèle, et un contrôle automatique (toute petite requête, quelques
                  tokens) teste les modèles du relais toutes les {etat.sante.intervalleMinutes} minutes au plus, sans dépasser{" "}
                  {etat.sante.partQuota} % de leur quota du jour. Un modèle « en panne » ou « trop lent » est sauté sans attendre (essayé
                  seulement si tous les autres échouent) et retesté en arrière-plan au plus une fois toutes les {etat.sante.retestMinutes} minutes.
                </p>
              )}
            </section>

            {Object.keys(essais).length > 0 && (
              <section className="carte" data-testid="resultats-essais">
                <h2>Résultats des tests</h2>
                <p className="note">Petite requête envoyée hors relais (sans cache ni mise de côté). « Premier morceau » : temps avant le début de la réponse.</p>
                <div className="table-defile">
                  <table className="table-etat">
                    <thead>
                      <tr>
                        <th>Fournisseur</th>
                        <th>Modèle utilisé</th>
                        <th>Résultat</th>
                        <th>Premier morceau</th>
                        <th>Temps total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(essais).flatMap(([fid, e]) =>
                        e.enCours
                          ? [
                              <tr key={fid}>
                                <td colSpan={5}>{etat.fournisseurs.find((f) => f.id === fid)?.nom ?? fid} : test en cours…</td>
                              </tr>,
                            ]
                          : e.erreur
                            ? [
                                <tr key={fid} className="epuise">
                                  <td colSpan={5}>
                                    {etat.fournisseurs.find((f) => f.id === fid)?.nom ?? fid} : {e.erreur}
                                  </td>
                                </tr>,
                              ]
                            : (e.resultats ?? []).map((r) => (
                                <tr key={r.cle} className={r.ok ? "actif" : "epuise"} data-testid={`essai-${r.cle}`}>
                                  <td>{r.fournisseur}</td>
                                  <td>
                                    {r.modele}
                                    {r.id && (
                                      <div className="note">
                                        <code>{r.id}</code>
                                      </div>
                                    )}
                                  </td>
                                  <td>
                                    <span className={`pastille-etat ${r.ok ? "vert" : "orange"}`}>{r.ok ? "réponse OK" : (r.code ?? "erreur")}</span>
                                    {r.ok ? (
                                      <div className="note">
                                        {r.reglages}
                                        {r.reflexion ? " — réflexion reçue" : ""}
                                      </div>
                                    ) : (
                                      <div className="note">{r.erreur}</div>
                                    )}
                                  </td>
                                  <td>{secondes(r.premierMorceauMs)}</td>
                                  <td>{secondes(r.ms)}</td>
                                </tr>
                              )),
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {etat.capacite && (
              <section className="carte" data-testid="capacite-ia">
                <h2>Capacité restante aujourd&apos;hui</h2>
                <p>
                  Environ <strong data-testid="capacite-conception">{nombre(etat.capacite.conception.estime)}</strong> conceptions et{" "}
                  <strong data-testid="capacite-messages">{nombre(etat.capacite.discussion.estime + etat.capacite.retouche.estime)}</strong> messages (retouches et génie civil) encore possibles.
                </p>
                <p className="note">
                  Estimation d&apos;après les quotas gratuits connus et les compteurs du jour (une conception ≈ 3 500 tokens, une retouche ≈ 6 000, un message ≈ 2 500). Les fournisseurs
                  partagent leurs quotas entre les tâches : ces chiffres ne s&apos;additionnent pas.
                  {etat.capacite.conception.sansLimite.length + etat.capacite.discussion.sansLimite.length > 0 &&
                    ` En plus, sans limite du jour connue : ${[...new Set([...etat.capacite.conception.sansLimite, ...etat.capacite.discussion.sansLimite])].join(", ")}.`}
                  {etat.seuilBudget !== undefined && ` Au-delà de ${etat.seuilBudget} % de son quota du jour, un modèle passe en fin de liste pour les retouches et la discussion.`}
                </p>
              </section>
            )}

            {etat.journal && (
              <section className="carte" data-testid="journal-ia">
                <h2>Journal des 30 derniers jours</h2>
                {etat.journal.some((l) => l.total || Object.keys(l.parFournisseur).length || Object.keys(l.controles ?? {}).length) ? (
                  <div className="table-defile">
                    <table className="table-etat">
                      <thead>
                        <tr>
                          <th>Jour</th>
                          <th>Total</th>
                          <th>Détail (fournisseur : tâche × requêtes)</th>
                          <th>Contrôles de santé</th>
                        </tr>
                      </thead>
                      <tbody>
                        {etat.journal
                          .filter((l) => l.total || Object.keys(l.parFournisseur).length || Object.keys(l.controles ?? {}).length)
                          .map((l) => (
                            <tr key={l.jour}>
                              <td>{new Date(l.jour).toLocaleDateString("fr-FR")}</td>
                              <td>{nombre(l.total)}</td>
                              <td>
                                {Object.entries(l.parFournisseur)
                                  .map(([fo, t]) => `${fo === "cache" ? "cache" : (etat.fournisseurs.find((x) => x.id === fo)?.nom ?? fo)} : ${Object.entries(t).map(([k, n]) => `${(TACHES[k] ?? k).toLowerCase()} ${n}`).join(", ")}`)
                                  .join(" · ")}
                              </td>
                              <td>
                                {Object.entries(l.controles ?? {})
                                  .map(([fo, n]) => `${etat.fournisseurs.find((x) => x.id === fo)?.nom ?? fo} ${n}`)
                                  .join(" · ") || "—"}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p>Aucune requête enregistrée pour l&apos;instant.</p>
                )}
                <p className="note">Requêtes réellement envoyées à chaque fournisseur, par jour (UTC) et par type de tâche ; « cache » = réponses déjà connues, sans appel. Les contrôles de santé (toutes petites requêtes de test) sont comptés à part.</p>
              </section>
            )}

            <section className="carte">
              <h2>Ordre du relais</h2>
              {Object.entries(etat.routes).map(([tache, liste]) => (
                <p key={tache}>
                  <strong>{TACHES[tache] ?? tache}</strong> (limite {etat.limiteParJour[tache]} par jour et par utilisateur) :{" "}
                  {liste.map((c) => {
                    const m = nomModele(c);
                    return m ? (m.nom.includes(m.f.split(" ").pop()!) ? m.nom : `${m.f} ${m.nom}`) : c;
                  }).join(" → ")}
                </p>
              ))}
            </section>

            <section className="carte">
              <h2>Erreurs récentes</h2>
              {etat.erreurs.length ? (
                <ul className="erreurs-ia">
                  {etat.erreurs.map((e, i) => (
                    <li key={i}>
                      {heure(e.t)} — <strong>{e.modele}</strong> <code>{e.id}</code> : {e.code} <span className="note">{e.message}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Aucune erreur récente.</p>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
