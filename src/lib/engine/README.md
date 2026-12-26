# Moteur d'analyse Deriv Intelligence

Ce dossier contient un premier noyau TypeScript déterministe. Il ne passe aucun ordre et ne doit pas être présenté comme une stratégie rentable.

## Inclus
- Indicateurs EMA, RSI, ATR, Bollinger et Donchian.
- Cinq détecteurs de configurations techniques indépendants.
- Contrôles d'historique minimal, OHLC, chronologie, fraîcheur des ticks et déviation du prix.
- Calcul de niveaux théoriques avec risque basé sur 1,5 ATR et objectifs à 1R, 2R et 3R.
- Agrégation collective bloquée tant que des métriques hors échantillon récentes et suffisamment échantillonnées ne sont pas fournies; au moins deux stratégies indépendantes doivent être alignées, et les candidats expirés ou aux niveaux incohérents sont rejetés.

## Limites actuelles
- Les sorties sont toujours marquées `CANDIDATE_ONLY` et `NOT_BACKTESTED`.
- Aucune donnée de performance n'est préremplie.
- Les seuils sont des garde-fous techniques initiaux, pas des paramètres optimisés.
- Le moteur attend des bougies OHLC fiables. Les ticks seuls ne suffisent pas.
- Les tests déterministes du noyau (indicateurs, fraîcheur des données et garde-fous collectifs) sont exécutés par `npm test` et automatiquement avant `npm run build`. Ils ne remplacent pas les backtests chronologiques ni les validations statistiques.
- Il faut encore construire le collecteur d'historique, les backtests chronologiques et le stockage durable avant d'autoriser des signaux réels.
- Le moteur collectif exige désormais au moins deux stratégies indépendantes avec validations récentes, métriques finies et candidats encore valides; une seule stratégie ne peut pas produire un candidat collectif.

## Protocole avant promotion
1. Vérifier les données et les conversions de temps.
2. Exécuter des backtests sans fuite de données.
3. Séparer chronologiquement entraînement, validation et test final.
4. Effectuer du walk-forward sur plusieurs périodes et régimes.
5. Exiger un échantillon hors échantillon significatif et mesurer profit factor, expectancy, drawdown et stabilité.
6. Revalider régulièrement; retirer automatiquement une stratégie dont les résultats deviennent obsolètes ou se dégradent.
