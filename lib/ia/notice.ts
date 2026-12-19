/**
 * notice.ts — RÉDACTION DE LA NOTICE DESCRIPTIVE PAR L'IA (côté serveur uniquement)
 * =================================================================================
 * Une seule requête, à la demande de l'utilisateur. L'IA reçoit le résumé chiffré du modèle
 * (calculé en code : surfaces, structure, toiture, réseaux, finitions) et le met en forme.
 * Le texte revient dans l'onglet Dossier, où l'utilisateur peut le modifier.
 */

import "server-only";
import { ErreurIA } from "./erreurs";
import { appelerAvecRelais, type InfoIA } from "./relais";
import type { Projet } from "../modele/schema";
import { genererDossier, PIECES_DOSSIER } from "../dossier";
import { resumePourNotice } from "../dossier/notice";

const CONSIGNE = `Tu es un architecte francophone qui rédige la NOTICE DESCRIPTIVE d'un dossier de plans de maison individuelle (Afrique de l'Ouest).
À partir des DONNÉES DU PROJET (déjà calculées, ne les modifie pas et n'invente aucun chiffre), rédige une notice claire et professionnelle :
- 8 à 10 parties numérotées, chaque titre sur sa propre ligne commençant par « # » (exemple : « # 1. Présentation du projet ») ;
- sous chaque titre, des phrases courtes ou des lignes commençant par « - » ;
- parties attendues : présentation, implantation et terrain, gros œuvre (fondations, structure, murs), toiture, menuiseries, revêtements et finitions, électricité, plomberie, assainissement, limites du document ;
- termine par la mention : documents indicatifs, à faire valider par un architecte et un ingénieur qualifiés avant toute exécution.
Réponds UNIQUEMENT avec le texte de la notice (pas de JSON, pas de balises Markdown autres que « # » et « - »).`;

export async function redigerNotice(projet: Projet, utilisateur?: string): Promise<{ notice: string; ia: InfoIA }> {
  const ctx = genererDossier(projet, { exclues: PIECES_DOSSIER.map((x) => x.id) }).contexte;
  const message = `DONNÉES DU PROJET « ${projet.nom} » :\n${resumePourNotice(ctx)}`;
  const valider = (texte: string) => {
    const t = texte
      .replace(/^```[a-z]*\n?|```$/gim, "")
      .replace(/\*\*/g, "")
      .replace(/^#{2,}\s*/gm, "# ")
      .trim();
    if (t.length < 300 || !t.includes("#")) throw new ErreurIA("reponse_invalide", "notice trop courte ou sans titres");
    return t.slice(0, 20000);
  };
  const r = await appelerAvecRelais("notice", CONSIGNE, message, { valider, finAvant: Date.now() + 110_000, utilisateur });
  return { notice: r.resultat, ia: r.ia };
}
