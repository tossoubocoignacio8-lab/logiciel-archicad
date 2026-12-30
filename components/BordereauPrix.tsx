"use client";

/**
 * BordereauPrix.tsx — PAGE « BORDEREAU DES PRIX » DE L'ONGLET DOSSIER (V1.7.1)
 * ============================================================================
 *
 * Chaque cellule garde sa saisie en local et l'enregistre dans le projet :
 *   - tout de suite à la sortie du champ (Tab, Entrée, clic ailleurs) ;
 *   - après une courte pause de frappe (0,6 s), même sans quitter le champ ;
 *   - au démontage (changement d'onglet), si une saisie n'est pas encore enregistrée.
 * L'enregistrement passe par `onModifier`, appliqué à l'état COURANT du projet : il ne dépend ni de
 * l'affichage ni de la régénération du dossier. Le composant est mémorisé (React.memo) : la fin d'une
 * régénération ne le redessine pas et ne réinitialise jamais un champ en cours de saisie.
 * Après chaque enregistrement, la ligne affiche « Enregistré ».
 *
 * V1.7.2 : les modifications de prix sont HORS de l'historique du plan (Ctrl+Z dans le plan ne les touche pas).
 * Elles forment des étapes « Bordereau : N prix modifiés » (une par séance de saisie : sans quitter le
 * bordereau et à moins de 30 s d'intervalle), annulables une par une avec le bouton
 * « Annuler la dernière modification de prix ». Chaque changement est noté au journal, avec la date et l'heure.
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Projet, ReglagesDossier } from "@/lib/modele/schema";
import { DossierSchema } from "@/lib/modele/schema";
import { NOMS_LOTS, ORDRE_LOTS } from "@/lib/dossier/metre";
import { ageMois, bordereau, bordereauCsv, dateFr, erreurSaisiePrix, etatPrix, importerBordereauCsv, modifierPrix, SOURCE_EXEMPLE, type ModifPrix } from "@/lib/prix";
import { journaliser } from "@/lib/suivi";
import { telecharger } from "@/lib/navigateur";

type Props = {
  prix: ReglagesDossier["prix"];
  sourcesPrix: ReglagesDossier["sourcesPrix"];
  alertePrixMois: number;
  nomFichier: string;
  onModifier: (f: (p: Projet) => Projet, libelle: string, session: string) => void;
  onAnnuler: () => void;
  derniere: string | null;
  onMessage: (texte: string, erreur?: boolean) => void;
  /** appelé à chaque frappe : l'onglet Dossier attend la fin de la saisie pour régénérer */
  onSaisie: () => void;
};

/** Réglages du dossier lus sur l'état courant du projet */
const reglagesDe = (p: Projet) => DossierSchema.parse(p.dossier ?? {});

const NOMS_CHAMPS: Record<keyof ModifPrix, string> = { prix: "prix", source: "source", ville: "ville", date: "date" };
const nouvelleSeance = () => Math.random().toString(36).slice(2, 10);

function BordereauPrix({ prix, sourcesPrix, alertePrixMois, nomFichier, onModifier, onAnnuler, derniere, onMessage, onSaisie }: Props) {
  // séance de saisie : se termine quand on quitte le bordereau (clic ou focus ailleurs, changement d'onglet)
  const conteneur = useRef<HTMLDivElement>(null);
  const seance = useRef(nouvelleSeance());
  useEffect(() => {
    const dehors = (e: Event) => {
      if (conteneur.current && e.target instanceof Node && !conteneur.current.contains(e.target)) seance.current = nouvelleSeance();
    };
    document.addEventListener("pointerdown", dehors, true);
    document.addEventListener("focusin", dehors, true);
    return () => {
      document.removeEventListener("pointerdown", dehors, true);
      document.removeEventListener("focusin", dehors, true);
    };
  }, []);
  const importRef = useRef<HTMLInputElement>(null);
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const liste = useMemo(() => bordereau({ prix, sourcesPrix }), [prix, sourcesPrix]);
  const etat = useMemo(() => etatPrix(liste, aujourdhui, alertePrixMois), [liste, aujourdhui, alertePrixMois]);
  // lignes enregistrées récemment (indicateur « Enregistré »)
  const [enregistres, setEnregistres] = useState<Record<string, number>>({});

  const enregistrer = useCallback(
    (code: string, patch: ModifPrix) => {
      const err = erreurSaisiePrix(patch);
      if (err) {
        onMessage(err, true);
        return false;
      }
      const champ = (Object.keys(patch) as (keyof ModifPrix)[])[0];
      // libellé « Désignation : prix 9 000 FCFA → 9 500 FCFA » (calculé sur l'affichage, pour l'étape et le journal)
      const r0 = modifierPrix({ prix, sourcesPrix }, code, patch);
      const avant = bordereau({ prix, sourcesPrix }).find((x) => x.code === code);
      const apres = r0 ? bordereau(r0).find((x) => x.code === code) : avant;
      const val = (x: typeof avant) => (!x ? "" : champ === "prix" ? `${x.prix} FCFA` : champ === "date" ? (x.date && !x.exemple ? dateFr(x.date) : "—") : (champ === "source" && x.exemple ? "" : (x[champ] as string)) || "—");
      if (val(avant) === val(apres) && JSON.stringify(sourcesPrix[code] ?? null) !== "null") return true; // rien n'a changé
      const libelle = `${avant?.designation ?? code} : ${NOMS_CHAMPS[champ]} ${val(avant)} → ${val(apres)}`;
      onModifier(
        (p) => {
          const d = reglagesDe(p);
          const r = modifierPrix(d, code, patch);
          if (!r) return p;
          // traçabilité : chaque changement de prix est noté au journal, avec la date et l'heure
          return journaliser({ ...p, dossier: { ...d, ...r } }, `Prix modifié — ${libelle}`);
        },
        libelle,
        seance.current,
      );
      setEnregistres((e) => ({ ...e, [code]: Date.now() }));
      return true;
    },
    [onModifier, onMessage, prix, sourcesPrix],
  );

  return (
    <div ref={conteneur} className="bordereau-zone">
      <p className="dossier-aide">
        Chaque prix porte sa valeur (FCFA, fournitures et pose, hors taxes), son unité, sa source, la ville et la date du relevé. Chaque saisie est enregistrée
        immédiatement dans ce projet (pour tous les projets : catalogue/prix.json). Ces modifications ne passent pas par l&apos;historique du plan (Ctrl+Z) :
        utilisez « Annuler la dernière modification de prix ».
      </p>
      {etat.alertes.map((t) => (
        <p key={t} className="dossier-alerte" data-testid="alerte-prix">
          {t}
        </p>
      ))}
      <div className="ligne-boutons">
        <button type="button" className="bouton petit" data-testid="exporter-bordereau" onClick={() => telecharger(bordereauCsv(liste), nomFichier, "text/csv;charset=utf-8")}>
          Exporter en CSV
        </button>
        <button type="button" className="bouton petit" onClick={() => importRef.current?.click()}>
          Importer un CSV
        </button>
        <input
          ref={importRef}
          type="file"
          accept=".csv,text/csv"
          hidden
          data-testid="importer-bordereau"
          onChange={async (e) => {
            const fichier = e.target.files?.[0];
            e.target.value = "";
            if (!fichier) return;
            const texte = await fichier.text();
            // lecture du fichier sur l'état courant (les saisies faites pendant la lecture sont gardées)
            let bilan: ReturnType<typeof importerBordereauCsv> | null = null;
            onModifier((p) => {
              const d = reglagesDe(p);
              bilan = importerBordereauCsv(texte, d);
              return journaliser({ ...p, dossier: { ...d, prix: bilan.prix, sourcesPrix: bilan.sourcesPrix } }, `Bordereau des prix importé (${bilan.lus} prix, fichier ${fichier.name.slice(0, 60)})`);
            }, `Import du fichier ${fichier.name.slice(0, 60)}`, seance.current);
            const r = bilan ?? importerBordereauCsv(texte, { prix, sourcesPrix });
            onMessage(`${r.lus} prix importés.${r.erreurs.length ? ` ${r.erreurs.length} ligne(s) ignorée(s) : ${r.erreurs.slice(0, 3).join(" ")}` : ""}`, r.erreurs.length > 0 && r.lus === 0);
          }}
        />
        <button type="button" className="bouton petit" data-testid="annuler-prix" disabled={!derniere} title={derniere ? `Annuler : ${derniere}` : "Aucune modification de prix à annuler"} onClick={onAnnuler}>
          Annuler la dernière modification de prix
        </button>
        <button
          type="button"
          className="bouton petit"
          onClick={() => onModifier((p) => journaliser({ ...p, dossier: { ...reglagesDe(p), prix: {}, sourcesPrix: {} } }, "Retour aux prix par défaut du catalogue"), "Retour aux prix par défaut", seance.current)}
        >
          Revenir aux prix par défaut
        </button>
      </div>
      <label className="champ">
        <span>Alerte si un prix a plus de (mois)</span>
        <Cellule
          valeur={String(alertePrixMois)}
          nombre
          etiquette="Alerte si un prix a plus de (mois)"
          onSaisie={onSaisie}
          onValider={(v) => {
            const n = Math.max(1, Math.min(60, Math.round(Number(v.replace(",", ".")) || 6)));
            onModifier((p) => journaliser({ ...p, dossier: { ...reglagesDe(p), alertePrixMois: n } }, `Seuil d'alerte des prix : ${n} mois`), `Seuil d'alerte : ${n} mois`, seance.current);
            return true;
          }}
        />
      </label>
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
              <th aria-label="État" />
            </tr>
          </thead>
          {ORDRE_LOTS.map((lot) => (
            <tbody key={lot}>
              <tr className="bordereau-lot">
                <td colSpan={7}>{NOMS_LOTS[lot]}</td>
              </tr>
              {liste
                .filter((p) => p.lot === lot)
                .map((p) => (
                  <tr key={p.code} data-code={p.code} className={p.exemple ? "exemple" : p.modifie ? "modifie" : undefined}>
                    <td title={p.code}>{p.designation}</td>
                    <td>{p.unite}</td>
                    <td>
                      <Cellule valeur={String(p.prix)} nombre onSaisie={onSaisie} onValider={(v) => enregistrer(p.code, { prix: v })} etiquette={`Prix de ${p.designation}`} />
                    </td>
                    <td>
                      <Cellule valeur={p.exemple ? "" : p.source} indication={p.exemple ? SOURCE_EXEMPLE : ""} onSaisie={onSaisie} onValider={(v) => enregistrer(p.code, { source: v })} etiquette={`Source de ${p.designation}`} />
                    </td>
                    <td>
                      <Cellule valeur={p.ville} onSaisie={onSaisie} onValider={(v) => enregistrer(p.code, { ville: v })} etiquette={`Ville de ${p.designation}`} />
                    </td>
                    <td className={p.date && ageMois(p.date, aujourdhui) > alertePrixMois ? "ancien" : undefined}>
                      <Cellule
                        valeur={p.exemple ? "" : p.date ? dateFr(p.date) : ""}
                        indication={p.exemple ? dateFr(p.date) : "JJ/MM/AAAA"}
                        onSaisie={onSaisie}
                        onValider={(v) => enregistrer(p.code, { date: v })}
                        etiquette={`Date du prix de ${p.designation}`}
                      />
                    </td>
                    <td className="bordereau-etat">
                      {enregistres[p.code] && (
                        <span className="prix-enregistre" data-testid="prix-enregistre" role="status">
                          ✓ Enregistré
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

export default memo(BordereauPrix);

/**
 * Cellule modifiable : la saisie reste locale tant qu'elle n'est pas enregistrée ; un nouveau `valeur`
 * venu du projet ne remplace jamais un texte en cours de frappe.
 */
function Cellule({
  valeur,
  onValider,
  onSaisie,
  nombre,
  indication,
  etiquette,
}: {
  valeur: string;
  onValider: (v: string) => boolean;
  onSaisie: () => void;
  nombre?: boolean;
  indication?: string;
  etiquette: string;
}) {
  const [brouillon, setBrouillon] = useState<string | null>(null);
  const brouillonRef = useRef<string | null>(null);
  const valeurRef = useRef(valeur);
  valeurRef.current = valeur;
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);
  const validerRef = useRef(onValider);
  validerRef.current = onValider;

  /** enregistre la saisie en cours (si elle diffère de la valeur du projet) */
  const valider = useCallback((finir: boolean) => {
    if (minuterie.current) clearTimeout(minuterie.current);
    minuterie.current = null;
    const v = brouillonRef.current;
    if (v === null) return;
    const ok = v.trim() === valeurRef.current.trim() || validerRef.current(v.trim());
    if (finir || !ok) {
      brouillonRef.current = null;
      setBrouillon(null);
    }
  }, []);
  // changement d'onglet ou fermeture de la page avant la fin de la pause : la saisie est enregistrée
  useEffect(() => () => valider(true), [valider]);

  return (
    <input
      type="text"
      aria-label={etiquette}
      inputMode={nombre ? "decimal" : undefined}
      placeholder={indication}
      value={brouillon ?? valeur}
      onChange={(e) => {
        brouillonRef.current = e.target.value;
        setBrouillon(e.target.value);
        onSaisie();
        if (minuterie.current) clearTimeout(minuterie.current);
        // pause de frappe : enregistrement sans quitter le champ (la saisie locale reste affichée)
        minuterie.current = setTimeout(() => {
          const v = brouillonRef.current;
          if (v === null || erreurSaisiePrix(nombre ? { prix: v } : {}) || (etiquette.startsWith("Date") && erreurSaisiePrix({ date: v }))) return;
          valider(false);
        }, 600);
      }}
      onBlur={() => valider(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          if (minuterie.current) clearTimeout(minuterie.current);
          brouillonRef.current = null;
          setBrouillon(null);
        }
      }}
    />
  );
}
