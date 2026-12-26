# Deriv Intelligence

Application personnelle d'analyse des indices synthétiques Deriv. Interface française, mobile-first, sans compte utilisateur et sans exécution automatique d'ordres.

## Fonctionnalités présentes
- Tableau de bord et navigation mobile/ordinateur.
- Connexion WebSocket Deriv en lecture seule avec App ID saisi dans l'interface.
- Lecture du catalogue `active_symbols` et abonnement aux ticks des 20 indices ciblés.
- Affichage des cours uniquement à réception de données réelles.
- Demande à la demande de 300 bougies M1 sur l'indice sélectionné.
- Cinq détecteurs techniques initiaux : EMA pullback, RSI reversal, Bollinger re-entry, Donchian breakout et momentum expansion.
- Contrôles de fraîcheur, cohérence OHLC, chronologie et déviation du prix.
- Niveaux théoriques SL et TP calculés en multiples d'ATR.
- Agrégateur collectif bloqué tant que des métriques hors échantillon suffisantes ne sont pas disponibles.

## Stack
- Next.js 15 / React 19 / TypeScript
- Deriv WebSocket API
- Vercel avec déploiement automatique depuis `main`

## Démarrage
```bash
npm install
npm run dev
```

Saisir un App ID Deriv dans l'interface pour établir la connexion. L'App ID est conservé dans le stockage local du navigateur. Aucun token de compte, mot de passe ou identifiant de trading n'est demandé. Aucun ordre n'est envoyé.

## Statut important
Les résultats du moteur sont exclusivement des **candidats non validés** (`CANDIDATE_ONLY`, `NOT_BACKTESTED`). Ils ne constituent pas des signaux de trading prêts à exécuter. Les performances ne sont jamais inventées.

Avant toute activation de vrais signaux, il reste à construire et valider :
1. Tests unitaires et tests de non-régression des indicateurs et stratégies.
2. Collecteur fiable de bougies historiques et stockage durable.
3. Backtests chronologiques sans fuite de données, validation hors échantillon et walk-forward.
4. Mesures par indice, période et régime : expectancy, profit factor, drawdown, stabilité et taille d'échantillon.
5. Persistance de l'historique, rapports, notifications et surveillance du flux.
6. Validation des 20 symboles Deriv réels et de leur disponibilité depuis le compte / App ID utilisé.

Le noyau d'analyse et ses garde-fous sont décrits dans [src/lib/engine/README.md](src/lib/engine/README.md).
