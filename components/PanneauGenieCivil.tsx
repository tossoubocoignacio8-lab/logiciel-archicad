"use client";
/**
 * PanneauGenieCivil.tsx — LA ZONE DE DISCUSSION « GÉNIE CIVIL »
 * =============================================================
 *   - avertissement toujours visible (estimations, pas une étude ni un calcul validé) ;
 *   - formulaire « Étude de sol » (résultats du laboratoire) ;
 *   - questions / réponses avec l'assistant (même fournisseur d'IA, côté serveur) ;
 *   - propositions de modification du plan : appliquées SEULEMENT après confirmation ;
 *   - export d'une réponse en note (.txt ou .pdf) ;
 *   - l'historique de la discussion est enregistré avec le projet.
 */

import { useEffect, useRef, useState } from "react";
import type { EtudeSol, MessageDiscussion, Projet, Proposition } from "@/lib/modele/schema";
import { appliquerProposition, AVERTISSEMENT_GC, decrireProposition } from "@/lib/genie-civil";
import { creerPDF } from "@/lib/export/pdf";
import { telecharger } from "@/lib/navigateur";

type Props = {
  projet: Projet;
  discussion: MessageDiscussion[];
  etudeSol: EtudeSol | undefined;
  lectureSeule: boolean;
  onDiscussion: (d: MessageDiscussion[]) => void;
  onEtudeSol: (e: EtudeSol | undefined) => void;
  onAppliquer: (p: Projet, libelle: string) => void;
};

const SUGGESTIONS = [
  "Quelle fondation pour ma maison ?",
  "Prédimensionne les poteaux, poutres et chaînages.",
  "Fais un métré et un devis estimatif du gros œuvre.",
  "Interprète mon étude de sol.",
];

const CHAMPS_SOL: { cle: keyof EtudeSol; label: string; type?: "nombre"; aide?: string }[] = [
  { cle: "typeSol", label: "Type de sol", aide: "argile, sable, latérite, remblai…" },
  { cle: "contrainteAdmissible", label: "Contrainte admissible (bar)", type: "nombre" },
  { cle: "nappe", label: "Profondeur de la nappe (m)", type: "nombre" },
  { cle: "spt", label: "Essais SPT (N par profondeur)" },
  { cle: "penetrometre", label: "Pénétromètre (résistance de pointe)" },
  { cle: "pressiometre", label: "Pressiomètre (pl, EM)" },
  { cle: "granulometrie", label: "Granulométrie" },
  { cle: "atterberg", label: "Limites d'Atterberg (WL, WP, IP)" },
  { cle: "remarques", label: "Remarques du laboratoire" },
];

/** Mise en forme très simple : paragraphes, listes « - », **gras** */
function Texte({ t }: { t: string }) {
  const lignes = t.split("\n");
  const gras = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((m, i) => (m.startsWith("**") && m.endsWith("**") ? <strong key={i}>{m.slice(2, -2)}</strong> : <span key={i}>{m.replace(/^_|_$/g, "")}</span>));
  return (
    <>
      {lignes.map((l, i) =>
        /^\s*[-•*]\s+/.test(l) ? (
          <div key={i} className="puce">
            • {gras(l.replace(/^\s*[-•*]\s+/, ""))}
          </div>
        ) : /^#{1,4}\s/.test(l) ? (
          <div key={i} className="titre-reponse">
            {gras(l.replace(/^#+\s/, ""))}
          </div>
        ) : l.trim() ? (
          <p key={i}>{gras(l)}</p>
        ) : null,
      )}
    </>
  );
}

const texteBrut = (t: string) => t.replace(/\*\*/g, "").replace(/^#+\s/gm, "").replace(/^_|_$/gm, "");

export default function PanneauGenieCivil({ projet, discussion, etudeSol, lectureSeule, onDiscussion, onEtudeSol, onAppliquer }: Props) {
  const [question, setQuestion] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [solOuvert, setSolOuvert] = useState(false);
  const [secondes, setSecondes] = useState(0);
  const fin = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fin.current?.scrollIntoView({ block: "end" });
  }, [discussion.length, enCours]);
  useEffect(() => {
    if (!enCours) {
      setSecondes(0);
      return;
    }
    const id = setInterval(() => setSecondes((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [enCours]);

  const envoyer = async (q: string) => {
    const texte = q.trim();
    if (texte.length < 2 || enCours) return;
    const avant = [...discussion, { role: "utilisateur" as const, texte, date: new Date().toISOString() }];
    onDiscussion(avant);
    setQuestion("");
    setErreur(null);
    setEnCours(true);
    try {
      const r = await fetch("/api/discussion", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: texte, projet: { ...projet, discussion: [], variantes: undefined, fond: undefined }, historique: discussion.slice(-6) }),
      });
      const d = (await r.json().catch(() => null)) as { reponse?: string; propositions?: Proposition[]; erreur?: string; ia?: { fournisseur: string; modele: string } } | null;
      if (!r.ok || !d?.reponse) throw new Error(d?.erreur ?? `Le serveur a répondu avec une erreur (${r.status}).`);
      onDiscussion([
        ...avant,
        { role: "assistant", texte: d.reponse, date: new Date().toISOString(), propositions: d.propositions ?? [], ia: d.ia ? `${d.ia.fournisseur} (${d.ia.modele})` : undefined },
      ]);
    } catch (e) {
      setErreur(e instanceof TypeError ? "Connexion au serveur impossible." : (e as Error).message);
    } finally {
      setEnCours(false);
    }
  };

  const changerProposition = (i: number, j: number, etat: Proposition["etat"]) => {
    onDiscussion(discussion.map((m, k) => (k === i ? { ...m, propositions: m.propositions?.map((p, l) => (l === j ? { ...p, etat } : p)) } : m)));
  };

  const appliquer = (i: number, j: number, p: Proposition) => {
    const description = decrireProposition(projet, p);
    if (!window.confirm(`Appliquer cette proposition au plan ?\n\n${description}\n\n(Ctrl+Z pour annuler ensuite.)`)) return;
    onAppliquer(appliquerProposition(projet, p), `Génie civil : ${p.libelle}`);
    changerProposition(i, j, "appliquee");
  };

  const exporter = (m: MessageDiscussion, i: number, format: "txt" | "pdf") => {
    const q = discussion[i - 1]?.role === "utilisateur" ? discussion[i - 1].texte : "";
    const date = new Date(m.date).toLocaleString("fr-FR");
    const nom = `note-genie-civil-${new Date(m.date).toISOString().slice(0, 10)}`;
    if (format === "txt") {
      const t = `NOTE GÉNIE CIVIL — ${projet.nom}\n${date}\n\nQuestion : ${q}\n\n${texteBrut(m.texte)}\n\n---\n${AVERTISSEMENT_GC}\n`;
      telecharger(t, `${nom}.txt`, "text/plain;charset=utf-8");
    } else {
      const pdf = creerPDF(
        `Note génie civil — ${projet.nom}`,
        [
          { texte: date, taille: 9 },
          ...(q ? [{ texte: `Question : ${q}`, gras: true, espaceAvant: 10 }] : []),
          { texte: texteBrut(m.texte), espaceAvant: 8 },
          { texte: AVERTISSEMENT_GC, taille: 9, espaceAvant: 14, gras: true },
        ],
        "Ossature — assistant génie civil",
      );
      const copie = new Uint8Array(pdf.length);
      copie.set(pdf);
      telecharger(new Blob([copie.buffer], { type: "application/pdf" }), `${nom}.pdf`, "application/pdf");
    }
  };

  const sol = etudeSol ?? {};
  const solRempli = Object.values(sol).some((v) => v !== undefined && v !== "");

  return (
    <div className="panneau-contenu genie-civil" data-testid="genie-civil">
      <h2>Génie civil</h2>
      <p className="avertissement-gc" role="note" data-testid="avertissement-gc">
        ⚠ {AVERTISSEMENT_GC}
      </p>

      <div className="etude-sol">
        <button type="button" className="lien" onClick={() => setSolOuvert((o) => !o)} aria-expanded={solOuvert} data-testid="ouvrir-etude-sol">
          Étude de sol {solRempli ? "(renseignée)" : "(à remplir)"} {solOuvert ? "▴" : "▾"}
        </button>
        {solOuvert && (
          <div className="formulaire-sol">
            {CHAMPS_SOL.map((c) => (
              <label key={c.cle} className="champ">
                <span>{c.label}</span>
                <input
                  type={c.type === "nombre" ? "number" : "text"}
                  step="any"
                  placeholder={c.aide}
                  value={sol[c.cle] === undefined ? "" : String(sol[c.cle])}
                  disabled={lectureSeule}
                  data-champ-sol={c.cle}
                  onChange={(e) => {
                    const v = e.target.value;
                    const valeur = v === "" ? undefined : c.type === "nombre" ? Number(v) : v;
                    onEtudeSol({ ...sol, [c.cle]: valeur });
                  }}
                />
              </label>
            ))}
            <p className="astuce">Ces résultats sont enregistrés avec le projet et transmis à l&apos;assistant.</p>
          </div>
        )}
      </div>

      <div className="fil-discussion" aria-live="polite">
        {!discussion.length && (
          <div className="accueil-gc">
            <p>Posez une question sur les fondations, la structure, le béton armé, l&apos;assainissement, un métré… L&apos;assistant connaît votre projet (surfaces, murs, matériaux).</p>
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" className="puce-suggestion" onClick={() => envoyer(s)} disabled={enCours}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {discussion.map((m, i) => (
          <div key={i} className={`message-gc ${m.role}`} data-testid={`message-${m.role}`}>
            {m.role === "assistant" ? <Texte t={m.texte} /> : <p>{m.texte}</p>}
            {m.role === "assistant" && m.ia && (
              <p className="source-ia" data-testid="source-ia-gc">
                Réponse par {m.ia}
              </p>
            )}
            {m.role === "assistant" && (
              <>
                {(m.propositions ?? []).map((p, j) => (
                  <div key={j} className={`proposition ${p.etat}`} data-testid="proposition">
                    <span>💡 {p.libelle}</span>
                    {p.etat === "proposee" && !lectureSeule ? (
                      <span className="boutons">
                        <button type="button" className="bouton principal" onClick={() => appliquer(i, j, p)} data-testid="appliquer-proposition">
                          Appliquer au plan
                        </button>
                        <button type="button" className="bouton" onClick={() => changerProposition(i, j, "refusee")}>
                          Ignorer
                        </button>
                      </span>
                    ) : (
                      <em>{p.etat === "appliquee" ? "✓ appliquée" : p.etat === "refusee" ? "ignorée" : ""}</em>
                    )}
                  </div>
                ))}
                <div className="exports-gc">
                  <button type="button" className="lien" onClick={() => exporter(m, i, "txt")}>
                    Note .txt
                  </button>
                  <button type="button" className="lien" onClick={() => exporter(m, i, "pdf")} data-testid="export-pdf">
                    Note .pdf
                  </button>
                </div>
              </>
            )}
          </div>
        ))}
        {enCours && <div className="message-gc assistant attente">L&apos;assistant réfléchit… {secondes > 5 ? `(${secondes} s)` : ""}</div>}
        {erreur && <div className="erreur-ia">{erreur}</div>}
        <div ref={fin} />
      </div>

      <form
        className="saisie-gc"
        onSubmit={(e) => {
          e.preventDefault();
          envoyer(question);
        }}
      >
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Votre question de génie civil…"
          rows={3}
          maxLength={3000}
          data-testid="question-gc"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              envoyer(question);
            }
          }}
        />
        <div className="ligne-boutons">
          {discussion.length > 0 && (
            <button type="button" className="lien" onClick={() => confirm("Effacer toute la discussion ?") && onDiscussion([])}>
              Effacer
            </button>
          )}
          <button type="submit" className="bouton principal" disabled={enCours || question.trim().length < 2} data-testid="envoyer-gc">
            Envoyer
          </button>
        </div>
      </form>
    </div>
  );
}
