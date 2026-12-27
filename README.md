# Deriv Intelligence

Application personnelle d'analyse des indices synthétiques Deriv. Interface française, mobile-first, sans compte utilisateur et sans exécution automatique d'ordres.

## Fonctionnalités présentes
- Tableau de bord et navigation mobile/ordinateur.
- Connexion au WebSocket public Deriv en lecture seule, sans App ID ni authentification.
- Lecture du catalogue `active_symbols` et abonnement aux ticks des 20 indices ciblés.
- Diagnostic visible du catalogue lorsque des indices ciblés ne sont pas reconnus, avec les noms et codes synthétiques apparentés renvoyés par Deriv.
- Affichage du nombre de ticks reçus par marché et du nombre d'indices reconnus/en direct pendant la session.
- Affichage des cours uniquement à réception de données réelles, avec mini-courbe des derniers ticks par indice.
- Demande à la demande de 300 bougies sur M1, M15, H1, H4 et D1 pour l'indice sélectionné.
- Cinq détecteurs techniques initiaux : EMA pullback, RSI reversal, Bollinger re-entry, Donchian breakout et momentum expansion, évalués sur cinq unités de temps.
- Les correspondances de catalogue ambiguës sont ignorées dans le navigateur comme dans le collecteur, plutôt que de sélectionner arbitrairement un symbole.
- RSI neutre à 50 lorsque la fenêtre ne présente aucun gain ni aucune perte, pour éviter un faux état de surachat sur un marché plat.
- Contrôles de fraîcheur, cohérence OHLC, clôture des bougies, chronologie, trous de données et déviation du prix.
- Niveaux théoriques SL et TP calculés en multiples d'ATR.
- Agrégateur collectif bloqué tant que des métriques hors échantillon suffisantes ne sont pas disponibles.

## Collecteur persistant (prototype local)

Un collecteur Python indépendant du navigateur est disponible dans `collector/`. Il se connecte au WebSocket public Deriv, lit le catalogue réel `active_symbols`, résout les symboles uniquement à partir des noms effectivement renvoyés, s'abonne aux marchés reconnus, archive les ticks dans SQLite et construit les bougies OHLC M1 à partir des ticks (les bougies en cours ne sont pas exposées comme clôturées). Une API FastAPI en lecture seule expose `/health`, `/markets` et `/candles/{symbol}`. Elle n'expose que les bougies M1 entièrement clôturées. Les origines front-end autorisées par défaut incluent les trois alias Vercel de production ; `ALLOWED_ORIGINS` permet de les remplacer explicitement.

Prérequis : Python 3.11+ et une connexion Internet.

```bash
python -m venv .venv
# Windows : .venv\\Scripts\\activate
# Linux/macOS : source .venv/bin/activate
python -m pip install -r collector/requirements.txt
python collector/collector.py
```

Variables facultatives : `DERIV_DB_PATH` (par défaut `data/deriv_ticks.sqlite3`), `DERIV_WS_URL`, `DERIV_APP_PING_SECONDS`, `DERIV_TICK_RETENTION_DAYS` (30 jours par défaut, minimum 7) et `LOG_LEVEL`. Le processus se reconnecte avec un délai progressif, journalise les événements, déduplique les ticks et purge périodiquement les ticks bruts anciens tout en conservant les bougies M1 agrégées. Arrêt propre avec Ctrl+C.

Le service complet peut être lancé en conteneur avec `docker build -t deriv-intelligence-data .` puis `docker run --rm -p 8000:8000 -v deriv-data:/data deriv-intelligence-data`. Le conteneur tourne sous un utilisateur non privilégié, inclut un contrôle de santé HTTP et le volume conserve SQLite lors du remplacement du conteneur. Définir `ALLOWED_ORIGINS` pour autoriser les domaines front-end supplémentaires. Il s'agit d'un service prêt à être hébergé, mais il n'est pas encore déployé ni garanti disponible 24/7 : une plateforme gratuite peut suspendre les processus ou limiter le stockage persistant. Il ne crée aucun ordre. Les correspondances ambiguës du catalogue sont volontairement ignorées plutôt que devinées.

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
1. Étendre les tests unitaires et tests de non-régression aux stratégies et aux scénarios de flux réels.
2. Faire tourner et surveiller le collecteur autonome, puis ajouter la construction/validation des bougies et le stockage durable hébergé.
3. Backtests chronologiques sans fuite de données, validation hors échantillon et walk-forward.
4. Mesures par indice, période et régime : expectancy, profit factor, drawdown, stabilité et taille d'échantillon.
5. Persistance de l'historique, rapports, notifications et surveillance du flux.
6. Validation effective des 20 symboles Deriv et mesure de la stabilité des abonnements simultanés.

Le noyau d'analyse et ses garde-fous sont décrits dans [src/lib/engine/README.md](src/lib/engine/README.md).

## Analyse multi-marchés et stratégies

L'interface permet désormais :
- d'analyser manuellement un marché sur M1, M15, H1, H4 et D1 ;
- de lancer un scan séquentiel de tous les marchés Deriv reconnus et disposant d'un tick frais ;
- d'activer un scan automatique toutes les cinq minutes pendant que la page reste ouverte et connectée ;
- de conserver les résultats partiels si une réponse de l'API manque ou si le délai global est dépassé.

Le scan complet utilise les cinq stratégies présentes dans le moteur. Il ne fabrique pas de symbole : seuls les codes reçus du catalogue Deriv sont utilisés. Les marchés sans cours récent sont ignorés et comptabilisés. Le scan est exécuté en file séquentielle (une demande d'historique à la fois) pour limiter les rafales d'appels.

L'automatisation de cinq minutes décrite ci-dessus est locale au navigateur : elle s'arrête lorsque la page est fermée, que le navigateur suspend l'onglet ou que le flux est déconnecté. **Un worker cloud distinct est également déployé sur Supabase** : le cron `deriv-intelligence-automatic-scan` déclenche `scheduled-market-scan` toutes les dix minutes. Il analyse les marchés résolus sur cinq unités de temps avec les cinq stratégies, enregistre des candidats `CANDIDATE_ONLY` et n'envoie aucun ordre. Les deux mécanismes sont indépendants ; le scan local ne remplace pas le worker cloud, et inversement.

## Historique multi-unités de temps du collecteur

`GET /candles/{symbol}?granularity=60&limit=300`

Granularités autorisées : 60 (M1), 900 (M15), 3600 (H1), 14400 (H4), 86400 (D1). Les unités supérieures sont agrégées à partir des bougies M1 complètes. Les périodes incomplètes et les intervalles avec minutes manquantes sont exclus. La limite de sortie est de 5 000 bougies.

Le collecteur doit être hébergé sur un service persistant pour conserver l'historique entre redémarrages. Il n'est pas automatiquement hébergé par le déploiement Next.js/Vercel.

## Laboratoire de backtest

Le Laboratoire expose un test chronologique exploratoire avec séparation 70/30 sur les bougies complètes chargées dans le graphique. Les résultats sont détaillés par stratégie. Cette première simulation n'est pas un walk-forward répété et ne modélise pas les frais, spreads, glissements, latence ou rejets. Elle ne valide aucune rentabilité.

## Exploitation en production

Le runbook de production, les contrôles de sécurité, les résultats de surveillance et les limites connues sont regroupés dans [docs/production-operations.md](docs/production-operations.md). Le projet Supabase contient encore une partie de son historique de migrations non versionnée dans Git : ne pas reconstruire ou réinitialiser sa base à partir du dépôt avant d'avoir reconstitué et vérifié toutes les migrations.
