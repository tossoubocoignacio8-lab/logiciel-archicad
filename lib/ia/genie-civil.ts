/**
 * ia/genie-civil.ts — L'ASSISTANT GÉNIE CIVIL (côté serveur)
 * ==========================================================
 * Passe par le relais des IA gratuites (route « discussion » de config.ts).
 * L'assistant reçoit : sa consigne d'expert, le résumé du projet, l'étude de sol,
 * les 6 derniers messages (courts) et la question. Il répond en JSON :
 *   { "reponse": "texte en français", "propositions": [ { libelle, action, params } ] }
 */

import "server-only";
import { z } from "zod";
import { ErreurIA } from "./erreurs";
import { appelerAvecRelais, lireJSON, type InfoIA } from "./relais";
import { PropositionSchema, type MessageDiscussion, type Projet } from "../modele/schema";
import { actionsPourIA, AVERTISSEMENT_GC, resumeProjet } from "../genie-civil";

const CONSIGNE = `Tu es un ingénieur génie civil expérimenté, francophone, qui conseille l'utilisateur d'un logiciel d'architecture.
Tu connais : l'interprétation des études de sol (nature du sol, essais SPT, pénétromètre dynamique et statique, pressiomètre Ménard, granulométrie, limites d'Atterberg, nappe phréatique, sols gonflants / latéritiques / argileux) ; le choix et le prédimensionnement des fondations (semelles filantes, semelles isolées, radier, pieux) ; la structure (poteaux, poutres, dalles, chaînages, linteaux) ; le béton armé (dosages, enrobages, sections d'acier courantes) ; la maçonnerie (parpaing, BTC, brique) ; la toiture et la charpente ; l'assainissement (fosse septique, puisard, épandage) et le drainage ; la voirie et les réseaux ; les métrés et devis estimatifs ; le planning de chantier ; les pathologies (fissures, remontées capillaires, tassements) ; les normes (Eurocodes 0 à 8, DTU, pratiques courantes au Bénin et en Afrique de l'Ouest, prix indicatifs en FCFA quand c'est utile).

RÈGLES :
- Réponds en français clair, structuré (titres courts, listes à tirets), avec des valeurs chiffrées et les HYPOTHÈSES utilisées (charges, contrainte du sol, matériaux).
- Utilise les données du PROJET et de l'ÉTUDE DE SOL fournies ; si une donnée manque (ex. contrainte admissible du sol), dis-le et propose une hypothèse prudente.
- Montre les calculs simples (ex. largeur de semelle = charge linéique / contrainte admissible).
- Termine toujours par un rappel court : ce sont des estimations, à faire valider par un laboratoire géotechnique agréé et un ingénieur structure qualifié.
- Tu peux PROPOSER des modifications du plan, mais UNIQUEMENT parmi les actions listées ci-dessous, et seulement si c'est pertinent pour la question (0 à 3 propositions). Elles ne seront appliquées qu'après confirmation de l'utilisateur.
${actionsPourIA()}

FORMAT DE RÉPONSE : uniquement un objet JSON, sans texte autour :
{ "reponse": "<ta réponse, texte simple avec retours à la ligne ; **gras** autorisé ; listes avec « - »>", "propositions": [ { "libelle": "<phrase courte>", "action": "<action>", "params": { ... } } ] }`;

const ReponseSchema = z.object({
  reponse: z.string().min(1).max(30000),
  propositions: z.array(z.unknown()).max(6).default([]),
});

export type ReponseGenieCivil = { reponse: string; propositions: z.infer<typeof PropositionSchema>[]; ia?: InfoIA };

export async function demanderGenieCivil(question: string, projet: Projet, historique: MessageDiscussion[], utilisateur?: string): Promise<ReponseGenieCivil> {
  // économie : seulement les 6 derniers messages, raccourcis, plus le résumé du projet
  const derniers = historique
    .slice(-6)
    .map((m) => `${m.role === "utilisateur" ? "UTILISATEUR" : "ASSISTANT"} : ${m.texte.slice(0, 800)}`)
    .join("\n");
  const message =
    `PROJET ACTUEL :\n${resumeProjet(projet)}\n\n` +
    (derniers ? `DERNIERS ÉCHANGES :\n${derniers}\n\n` : "") +
    `QUESTION DE L'UTILISATEUR :\n${question.trim()}`;
  const valider = (texte: string) => {
    let brut: unknown;
    try {
      brut = lireJSON(texte);
    } catch {
      // réponse en texte simple : on la garde telle quelle (si elle n'est pas vide)
      const t = texte.trim();
      if (t.length < 20) throw new ErreurIA("reponse_invalide", "réponse vide");
      return { reponse: t.slice(0, 30000), propositions: [] as unknown[] };
    }
    const lu = ReponseSchema.safeParse(brut);
    if (!lu.success) throw new ErreurIA("reponse_invalide", "réponse de l'assistant illisible");
    return lu.data;
  };
  const r = await appelerAvecRelais("discussion", CONSIGNE, message, { valider, finAvant: Date.now() + 110_000, utilisateur });
  // on ne garde que les propositions valides (actions connues)
  const propositions = r.resultat.propositions
    .map((p) => PropositionSchema.safeParse(p))
    .filter((x) => x.success)
    .map((x) => ({ ...x.data, etat: "proposee" as const }))
    .slice(0, 3);
  let reponse = r.resultat.reponse;
  if (!/laboratoire|ingénieur structure|bureau d'études/i.test(reponse)) reponse += `\n\n_${AVERTISSEMENT_GC}_`;
  return { reponse, propositions, ia: r.ia };
}
