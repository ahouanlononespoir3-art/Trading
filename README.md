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

Les principaux contrôles de non-régression, le worker cloud, le stockage de bougies et un premier walk-forward répété sont désormais en place. Cela ne rend pas les stratégies validées ni les candidats exécutables. Les étapes restantes avant toute conclusion de performance sont :
1. Collecter plusieurs mois de données forward couvrant différents régimes, notamment sur H4 et D1.
2. Mesurer les coûts réels du contrat Deriv utilisé (spread, glissement, commission/payout) et les convertir correctement en R ; les hypothèses du Laboratoire sont manuelles et initialisées à zéro.
3. Modéliser délai d'exécution, entrées manquées/rejetées et contraintes propres au contrat.
4. Dédupliquer les signaux en un portefeuille réaliste avec limites de positions simultanées, exposition et allocation du capital.
5. Répliquer les résultats sur une période indépendante laissée intacte et les comparer à un journal de paper trading.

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

Le Laboratoire exécute un walk-forward chronologique répété sur cinq fenêtres de test hors échantillon disjointes, avec historique d'apprentissage expansif et règles de stratégie fixes (aucun ajustement de paramètres sur les fenêtres de test). Il affiche les métriques par fenêtre et agrégées : nombre de décisions, expectancy, profit factor, net R, drawdown, taux net positif et intervalle de Wilson à 95 % lorsque calculable.

Les hypothèses de coûts sont exprimées en R : spread aller-retour, glissement par côté et commission par côté. Elles sont toutes à zéro par défaut ; zéro signifie que le coût n'est pas simulé, et non que l'exécution est gratuite. Elles doivent être renseignées à partir de mesures réelles. Les coûts sont déduits des résultats TP/SL décidés. Un gap défavorable au stop est exécuté au prix d'ouverture de la bougie lorsqu'il est pire que le stop ; un gap favorable au TP est plafonné au TP. Les bougies touchant SL et TP dans la même période restent ambiguës.

Limites importantes : les observations de stratégies différentes peuvent se chevaucher et sont comptées séparément ; il ne s'agit pas d'un portefeuille avec exposition et capital uniques. L'intervalle de Wilson est descriptif et peut être trop optimiste avec des observations corrélées. Le simulateur ne reproduit pas encore la latence, les rejets, les entrées manquées ni toutes les spécificités d'un contrat Deriv. Aucun résultat ne prouve la rentabilité et aucun ordre n'est envoyé.

## Exploitation en production

Le statut vérifié, les résultats du worker et les limites de production sont consignés dans le runbook. La version cloud `scheduled-market-scan` est active sur Supabase (version 8) avec une exécution planifiée toutes les dix minutes. Le dernier scan observé le 27 décembre 2026 à 21:41 UTC a traité 20/20 marchés et 500/500 évaluations, avec zéro tâche échouée et 9 candidats enregistrés. Le stockage contenait 115 138 bougies réparties sur 20 symboles lors de l'audit de 21:45 UTC ; la profondeur réelle par unité de temps et ses limites sont documentées dans le runbook. Ces contrôles valident le fonctionnement du pipeline et la disponibilité des données, pas la performance des stratégies.

Le runbook de production, les contrôles de sécurité, les résultats de surveillance et les limites connues sont regroupés dans [docs/production-operations.md](docs/production-operations.md). Le projet Supabase contient encore une partie de son historique de migrations non versionnée dans Git : ne pas reconstruire ou réinitialiser sa base à partir du dépôt avant d'avoir reconstitué et vérifié toutes les migrations.
