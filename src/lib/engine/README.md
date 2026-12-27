# Moteur d'analyse Deriv Intelligence

Ce dossier contient un premier noyau TypeScript déterministe. Il ne passe aucun ordre et ne doit pas être présenté comme une stratégie rentable.

## Inclus
- Indicateurs EMA, RSI, ATR, Bollinger et Donchian.
- Cinq détecteurs de configurations techniques indépendants, évalués sur M1, M15, H1, H4 et D1.
- Contrôles stricts de l'historique complet reçu : timestamps entiers, OHLC positifs et cohérents, chronologie, trous de données, fraîcheur des ticks et déviation du prix. Les lignes invalides ne sont pas silencieusement filtrées.
- Les résultats conservent leur unité de temps, et l'identifiant d'un candidat distingue les mêmes stratégies évaluées sur plusieurs unités.
- Calcul des niveaux théoriques sensible à la structure : Stop Loss au-delà du swing récent avec marge ATR, risque minimal de 1,2 ATR et rejet si le stop dépasse 3 ATR; Take Profit guidé par le swing opposé et borné entre 1,8R et 3R. La même règle est appliquée au moteur local et au scanner cloud. La validité couvre les deux bougies complètes qui suivent la bougie d'entrée, plutôt qu'une durée raccourcie par l'heure exacte du tick.
- Agrégation collective bloquée tant que des métriques hors échantillon récentes et suffisamment échantillonnées ne sont pas fournies; au moins deux stratégies indépendantes doivent être alignées, et les candidats expirés ou aux niveaux incohérents sont rejetés.
- Résolution prudente des positions simulées : TP touché, SL touché, encore ouverte, expirée ou ambiguë. Les bougies d'entrée, les trous de données et les bougies traversant l'expiration sont traités sans supposer un ordre intrabougie.
- Journal local idempotent des candidats, sauvegardé dans le navigateur, avec calcul du taux de réussite et du résultat en R uniquement sur les positions TP/SL décidées.
- L'onglet Historique permet de demander manuellement à Deriv les bougies nécessaires pour vérifier les positions encore ouvertes.

## Limites actuelles
- Les sorties sont toujours marquées `CANDIDATE_ONLY` et `NOT_BACKTESTED`.
- Aucune donnée de performance n'est préremplie.
- Les seuils ATR (1,2 à 3 ATR pour le risque, 1,8R à 3R pour la récompense) sont des garde-fous techniques initiaux, pas des paramètres optimisés ni une preuve de rentabilité. Les niveaux sont déterministes, non aléatoires, mais restent des niveaux théoriques.
- Le moteur attend des bougies OHLC fiables. Les ticks seuls ne suffisent pas.
- Les tests déterministes du noyau (indicateurs, intégrité OHLC, timestamps, durée de validité, fraîcheur des données et garde-fous collectifs) sont exécutés par `npm test` et automatiquement avant `npm run build`. Ils ne remplacent pas les backtests chronologiques ni les validations statistiques.
- Le journal actuel est local au navigateur et non synchronisé entre appareils. Il ne constitue pas encore un stockage serveur durable.
- La vérification des positions ouvertes est déclenchée manuellement depuis l'onglet Historique; elle n'est pas un service permanent en arrière-plan.
- Il faut encore construire le collecteur d'historique, les backtests chronologiques et le stockage serveur durable avant d'autoriser des signaux réels.
- Le moteur collectif exige désormais au moins deux stratégies indépendantes avec validations récentes, métriques finies et candidats encore valides; une seule stratégie ne peut pas produire un candidat collectif.

## Protocole avant promotion
1. Vérifier les données et les conversions de temps.
2. Exécuter des backtests sans fuite de données.
3. Séparer chronologiquement entraînement, validation et test final.
4. Effectuer du walk-forward sur plusieurs périodes et régimes.
5. Exiger un échantillon hors échantillon significatif et mesurer profit factor, expectancy, drawdown et stabilité.
6. Revalider régulièrement; retirer automatiquement une stratégie dont les résultats deviennent obsolètes ou se dégradent.
