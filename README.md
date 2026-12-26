# Deriv Intelligence

Application personnelle d'analyse des indices synthétiques Deriv. Interface française, mobile-first, sans compte utilisateur et sans exécution automatique d'ordres.

## Fonctionnalités présentes
- Tableau de bord et navigation mobile/ordinateur.
- Connexion au WebSocket public Deriv en lecture seule, sans App ID ni authentification.
- Lecture du catalogue `active_symbols` et abonnement aux ticks des 20 indices ciblés.
- Diagnostic visible du catalogue lorsque des indices ciblés ne sont pas reconnus, avec les noms et codes synthétiques apparentés renvoyés par Deriv.
- Affichage du nombre de ticks reçus par marché et du nombre d'indices reconnus/en direct pendant la session.
- Affichage des cours uniquement à réception de données réelles, avec mini-courbe des derniers ticks par indice.
- Demande à la demande de 300 bougies M1 sur l'indice sélectionné.
- Cinq détecteurs techniques initiaux : EMA pullback, RSI reversal, Bollinger re-entry, Donchian breakout et momentum expansion.
- RSI neutre à 50 lorsque la fenêtre ne présente aucun gain ni aucune perte, pour éviter un faux état de surachat sur un marché plat.
- Contrôles de fraîcheur, cohérence OHLC, clôture des bougies, chronologie, trous de données et déviation du prix.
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

Cliquer sur « Connecter au flux public » pour établir la connexion. Le flux public Deriv ne nécessite aucun App ID, token, mot de passe ou identifiant de trading. Aucun ordre n'est envoyé.

## Statut important
Les résultats du moteur sont exclusivement des **candidats non validés** (`CANDIDATE_ONLY`, `NOT_BACKTESTED`). Ils ne constituent pas des signaux de trading prêts à exécuter. Les performances ne sont jamais inventées.

Avant toute activation de vrais signaux, il reste à construire et valider :
1. Tests unitaires et tests de non-régression des indicateurs et stratégies.
2. Collecteur fiable de bougies historiques et stockage durable.
3. Backtests chronologiques sans fuite de données, validation hors échantillon et walk-forward.
4. Mesures par indice, période et régime : expectancy, profit factor, drawdown, stabilité et taille d'échantillon.
5. Persistance de l'historique, rapports, notifications et surveillance du flux.
6. Validation effective des 20 symboles Deriv et mesure de la stabilité des abonnements simultanés.

Le noyau d'analyse et ses garde-fous sont décrits dans [src/lib/engine/README.md](src/lib/engine/README.md).
