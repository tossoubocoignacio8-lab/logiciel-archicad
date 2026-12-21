# Contrôle de santé des IA — mesures en ligne du 21 décembre 2026

Script : `node tests/mesure-temps.mjs <sortie.json> 4` (4 conceptions, 4 retouches, 4 discussions, 6 s d'écart,
sans cache). Détail de chaque requête dans `avant.json` et `apres.json`.

| Temps de réponse moyen | Avant | Après |
|---|---|---|
| Conception | 4,3 s | 3,7 s |
| Retouche | 3,4 s | 3,0 s |
| Discussion génie civil | 2,5 s | 2,5 s |
| **Toutes les requêtes** | **3,4 s** | **3,1 s** |
| Requête la plus lente | 6,1 s | 9,8 s |

- Avant : trois conceptions et une retouche passaient par NVIDIA Nemotron 3 Ultra, qui répondait « surchargé »
  puis répondait avec son modèle de secours en 2,5 à 5,5 s.
- Après : la requête la plus lente (9,8 s) est celle qui a **découvert** que Gemini Flash ne répondait plus
  (8 s perdues une seule fois) ; les 7 requêtes suivantes l'ont **sauté sans attendre** (« trop lent, sauté »).
  La retouche à 7,4 s n'a perdu aucun temps sur une IA en panne : Groq, Gemini Flash-Lite et OpenRouter ont
  refusé tout de suite (limite par minute ou surcharge) et Z.ai a répondu en 2,2 s.
- Les deux séries envoient 12 requêtes en un peu plus d'une minute : les limites par minute de Groq sont
  atteintes dans les deux cas, ce qui pèse sur les moyennes plus qu'un usage normal.
