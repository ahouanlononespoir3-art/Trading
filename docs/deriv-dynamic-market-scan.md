# DERIV — scan dynamique des indices

Le worker `scheduled-market-scan` utilise le catalogue Deriv `active_symbols` à chaque cycle. Il n'est plus limité à une liste fixe de 20 noms.

Pour préserver les quotas et le temps d'exécution:
- il traite au maximum 20 indices synthétiques actifs par cycle;
- il conserve un curseur `deriv_market_cursor` dans `autonomous_engine_state.settings`;
- le cycle suivant reprend plus loin dans le catalogue, ce qui permet de parcourir les marchés supplémentaires progressivement;
- les timeframes M1, M15, H1, H4 et D1 restent contrôlés;
- les ticks périmés et historiques incomplets/discontinus sont écartés;
- le timestamp de chaque candidat est celui de la dernière bougie entièrement clôturée utilisée pour le calcul; le prix d'entrée reste le dernier tick frais récupéré après les historiques;
- les résultats restent `CANDIDATE_ONLY`.

Le worker ne transforme pas un candidat en signal confirmé et ne crée aucune position par lui-même. La confirmation relève du processus de gouvernance et du seuil de validation indépendant. Aucun ordre réel n'est envoyé.
