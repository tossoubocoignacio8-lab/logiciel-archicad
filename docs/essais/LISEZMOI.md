# Essais réels en ligne

Conceptions lancées sur https://logiciel-archicad.vercel.app avec les vraies clés, par le script
`tests/essai-en-ligne.cjs` (`node tests/essai-en-ligne.cjs <dossier>`).

## 18 décembre 2026 — « maison de plain-pied de 120 m², 3 chambres, salon ouvert sur la cuisine, 2 salles d'eau »

| | 1er essai | 2e essai (après correction) |
|---|---|---|
| IA qui a répondu | Groq gpt-oss-120b | Groq gpt-oss-120b |
| Temps total (navigateur) | 11,5 s | 10,6 s |
| Appels à l'IA | 4 (2 DeepSeek en fin de vie, Kimi muet 8 s, Groq) | 2 (Kimi muet 8 s, Groq) |
| Vérification | 0 erreur, 1 conseil | 0 erreur, 3 conseils |
| Corrections automatiques | 0 | 0 |
| Meubles non posés (faute de place) | canapé 3 places, 2 armoires | 1 table de chevet |
| Cuisine ouverte | **non** : cloison et porte entre séjour et cuisine | oui : une pièce « Séjour-cuisine » de 60,7 m² |

- `2026-12-18-maison-120m2-v1-cuisine-fermee.png` : 1er essai (défaut corrigé depuis).
- `2026-12-18-maison-120m2-plan2d.png` et `-atelier.png` : 2e essai.
- `2026-12-18-maison-120m2-resultat.json` : réponse détaillée du 2e essai (journal du relais, rapport).
