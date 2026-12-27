# Deriv Intelligence — Refonte générale (architecture cible)

> Statut : document de cadrage vivant. Cette branche prépare une reconstruction progressive. Elle ne remplace pas la production et ne déclenche aucun déploiement.

## 1. Décision produit

Deriv Intelligence devient un **poste de recherche et d'analyse multi-marchés**, pas un robot de trading ni une interface de passage d'ordres.

L'application doit permettre de :
1. observer les marchés synthétiques réellement publiés par le catalogue Deriv ;
2. explorer un indice sur plusieurs unités de temps ;
3. comprendre précisément pourquoi une stratégie détecte — ou rejette — une configuration ;
4. comparer les stratégies sur des données historiques sans fuite temporelle ;
5. suivre des candidats en paper tracking et analyser un portefeuille théorique ;
6. connaître la qualité, la fraîcheur et les limites des données qui alimentent chaque résultat.

### Invariants non négociables

- Lecture seule vis-à-vis de Deriv : aucun ordre, aucune transaction, aucun endpoint d'exécution.
- Aucune promesse de gains, aucun taux de réussite inventé, aucune étiquette « fiable » sans protocole mesurable et documenté.
- Un résultat non validé reste clairement un candidat de recherche.
- Aucun marché, symbole, historique, cours ou résultat n'est fabriqué lorsqu'une source est absente.
- La fraîcheur, la provenance et la qualité des données accompagnent les analyses.
- Une même logique métier ne doit pas être réimplémentée différemment dans le navigateur et dans le worker.
- La production actuelle et les données Supabase existantes sont protégées pendant la refonte.

## 2. Audit du prototype actuel

Audit statique du dépôt `main` effectué le 27 décembre 2026. Les constats ci-dessous décrivent le code suivi dans Git ; ils ne prétendent pas remplacer un test visuel complet du site.

### Frontend

- `app/page.tsx` fait environ **83,9 Ko** et regroupe dans un composant client unique l'état global, le WebSocket Deriv, le catalogue, les ticks, les historiques, les analyses, le scan, le journal, les dessins du graphique, les indicateurs et plusieurs vues.
- La navigation est pilotée par un tableau de libellés et un état local, plutôt que par des routes partageables et des frontières fonctionnelles.
- `app/globals.css` fait environ **18,9 Ko** et contient plusieurs couches successives de règles et de surcharges responsives.
- La persistance du journal et des dessins est locale au navigateur ; elle ne constitue pas un historique durable ou synchronisé.
- Le navigateur effectue aussi des lectures directes des RPC Supabase et gère lui-même une partie des traitements.
- Le mode de graphique, les outils de dessin et les vues cohabitent avec le reste de l'application dans le même module.

### Analyse et stratégies

- Le noyau actuel contient cinq détecteurs techniques déterministes : EMA pullback, RSI reversal, Bollinger re-entry, Donchian breakout et momentum expansion.
- Les règles produisent des objets `CANDIDATE_ONLY / NOT_BACKTESTED`, ce qui est une bonne précaution à conserver.
- Les détecteurs et les calculs de niveaux sont encore fortement couplés à des hypothèses communes ; la séparation entre détection, validation du setup, entrée, invalidation, sizing et sortie doit être explicite.
- Les noms de dix « agents IA » présents dans l'interface ne doivent pas être présentés comme des agents réellement autonomes si leur moteur, leurs données et leurs résultats ne sont pas implémentés et testés.
- Le backtest walk-forward est un socle de recherche utile, mais il ne modélise pas encore complètement l'exécution Deriv, les expositions corrélées ou le capital.
- Le module de portefeuille du PR #35 a passé son CI après correction de types, mais il reste isolé et non intégré au Laboratoire. Il sera réévalué dans le nouveau modèle métier, pas considéré comme une fonctionnalité déjà livrée.

### Backend et données

- Le worker Supabase `scheduled-market-scan` est un service distinct qui réalise le scan planifié ; le navigateur possède aussi un mécanisme de scan local. Ces deux chemins peuvent diverger et doivent être unifiés autour d'un même noyau pur.
- Le worker embarque sa propre configuration de marchés et son orchestration dans un fichier unique.
- Le collecteur Python/SQLite/FastAPI est documenté comme prototype déployable, mais pas comme service permanent actuellement garanti en production.
- Le dépôt ne contient qu'une migration SQL visible alors que le projet Supabase a un historique de migrations appliquées plus long. Le schéma réel n'est donc pas encore reproductible à partir de Git seul.
- Il existe des données et des fonctions de production à préserver. Aucun reset, remplacement de schéma ou bootstrap destructif ne doit être tenté pendant cette refonte.

### Qualité et exploitation

- Le CI vérifie le type-check Deno, les tests du moteur, les tests Python et le build Next.js.
- Les tests navigateur de bout en bout, les contrôles d'accessibilité, les budgets de performance mobile et les tests de parcours complets doivent être ajoutés.
- La documentation opérationnelle contient des instantanés datés qui deviennent vite obsolètes ; les données de santé doivent être consultées en direct, et la documentation doit distinguer procédures permanentes et état ponctuel.

## 3. Architecture cible

### 3.1 Frontend — Next.js App Router

Passer d'une page monolithique à des routes fonctionnelles, avec un shell commun et des composants client uniquement là où l'interactivité le nécessite.

Arborescence cible indicative :

```text
app/
  (workspace)/
    layout.tsx
    page.tsx                    # Vue d'ensemble
    markets/page.tsx            # Catalogue, recherche, favoris
    market/[symbol]/page.tsx    # Poste d'analyse d'un indice
    signals/page.tsx            # Candidats live et serveur
    strategies/page.tsx         # Registre et règles
    laboratory/page.tsx         # Backtests et walk-forward
    portfolio/page.tsx          # Exposition théorique et limites
    journal/page.tsx            # Paper tracking
    data/page.tsx               # Santé des flux et historiques
    settings/page.tsx
components/
  shell/
  market/
  chart/
  signals/
  strategies/
  laboratory/
  portfolio/
  journal/
  data-health/
  ui/
features/
  market-data/
  analysis/
  signal-lifecycle/
  backtesting/
  portfolio/
  journal/
lib/
  deriv/
  supabase/
  validation/
  telemetry/
domain/
  market/
  strategy/
  signal/
  backtest/
  portfolio/
```

Règles :
- Les pages lisent les données et composent des features ; elles ne contiennent pas le moteur de marché.
- Les composants graphiques sont isolés du flux WebSocket et reçoivent des séries normalisées.
- Les composants de navigation utilisent des URLs réelles ; un indice, une unité de temps ou une analyse peuvent être partagés par lien.
- Les vues lourdes (graphique, laboratoire) sont chargées à la demande.
- Les formulaires et états de chargement/erreur/vide sont cohérents et accessibles.
- La persistance locale ne sert qu'aux préférences non critiques ; les journaux et résultats durables résident côté serveur.

### 3.2 Design system et navigation

Direction visuelle : terminal d'analyse sobre, professionnel, dense mais lisible. Fond ardoise très sombre, surfaces différenciées, typographie nette, chiffres tabulaires, une couleur d'accent limitée et des couleurs sémantiques réservées aux états. Pas de dégradés décoratifs ni de cartes inutiles.

Navigation principale :
1. Vue d'ensemble
2. Marchés
3. Signaux
4. Stratégies
5. Laboratoire
6. Portefeuille
7. Journal
8. Données
9. Paramètres

Sur ordinateur : barre latérale persistante et barre supérieure contextuelle. Sur mobile : navigation compacte avec accès prioritaire à Vue d'ensemble, Marchés, Signaux et Journal ; les autres espaces restent accessibles dans « Plus ». Aucun tableau large ne doit déborder horizontalement.

### 3.3 Données de marché

Créer un service de données unique côté client :
- connexion WebSocket Deriv publique en lecture seule ;
- résolution du catalogue à partir de `active_symbols`, sans codes supposés ;
- abonnement et désabonnement par marché visible/favori ;
- heartbeat, reconnexion progressive, déduplication et corrélation des requêtes ;
- états explicites : déconnecté, connexion, actif, retardé, incomplet, erreur ;
- cache mémoire borné pour ticks et bougies ;
- annulation des demandes obsolètes lorsque l'utilisateur change d'indice ou d'unité de temps.

Le navigateur est responsable de l'affichage live. Le worker cloud est responsable des scans planifiés et de la persistance. Ils partagent le même noyau de calcul, mais ne dupliquent pas les règles.

### 3.4 Backend et frontières de confiance

- Supabase Postgres : catalogue observé, historiques normalisés, runs de scan, évaluations, candidats, versions de stratégie, expériences de backtest et journaux paper.
- Supabase Edge Functions : tâches planifiées, ingestion contrôlée, calculs batch et endpoints de lecture/écriture autorisés.
- Vercel/Next.js : application web et endpoints applicatifs non privilégiés.
- Le rôle `service_role` reste exclusivement serveur ; il ne doit jamais être exposé au navigateur.
- Les RPC publiques sont minimales, strictement en lecture, bornées et protégées par RLS/grants.
- Les opérations d'écriture sont validées côté serveur et idempotentes.
- Les secrets restent dans les environnements protégés ou Supabase Vault, jamais dans Git, le navigateur ou les logs.

### 3.5 Noyau métier partagé

Créer un noyau TypeScript pur, indépendant de React, Next.js, Supabase et Deno APIs. Il doit être déterministe et testable avec des fixtures.

Responsabilités séparées :
1. validation et normalisation OHLC ;
2. indicateurs ;
3. détection des régimes ;
4. règles de stratégie versionnées ;
5. évaluation et explication des setups ;
6. construction des niveaux théoriques ;
7. cycle de vie et invalidation des candidats ;
8. résolution des résultats historiques ;
9. sélection des expositions du portefeuille ;
10. métriques et rapports.

Le worker et le frontend appellent ces fonctions sans réécrire les règles. Les entrées/sorties sont des contrats versionnés et validés à la frontière.

### 3.6 Registre des stratégies

Chaque stratégie doit avoir une fiche technique explicite :
- identifiant stable et version ;
- marchés et unités compatibles ;
- régime(s) de marché attendus ;
- données minimales nécessaires ;
- conditions d'entrée exactes ;
- conditions d'invalidation ;
- logique SL/TP et horizon ;
- paramètres documentés ;
- raisons de rejet lisibles ;
- tests unitaires et scénarios synthétiques ;
- résultats hors échantillon et suivi forward attachés à la version.

États autorisés :
- **Brouillon** : règle en développement, jamais montrée comme candidate exploitable.
- **Recherche** : tests techniques passés, validation statistique absente.
- **Forward** : résultats suivis sur données nouvelles, sans modification rétroactive des règles.
- **Paper validée** : critères prédéfinis atteints sur données indépendantes et suivi paper.
- **Retirée** : désactivée, version et motif conservés.

Ne pas ajouter de machine learning, d'agents fictifs ou de score de confiance décoratif avant d'avoir un dataset versionné, une cible définie, un protocole anti-fuite et une comparaison avec des baselines simples.

### 3.7 Cycle de vie d'un candidat

Un candidat n'est pas un ordre. Son cycle de vie doit être explicite :

`DETECTED → REVIEWABLE → ACTIVE → TP_HIT | SL_HIT | EXPIRED | INVALIDATED | AMBIGUOUS`

Chaque événement conserve :
- marché, unité, stratégie et version ;
- horodatage du signal, heure de réception et dernière donnée utilisée ;
- prix observé et prix théorique ;
- entrée, SL, TP, horizon et règle d'invalidation ;
- bougies sources et qualité de l'historique ;
- raisons détaillées et statut de validation ;
- méthode et hypothèses de résolution du résultat.

Les signaux identiques sont dédupliqués par clé stable. Un signal expiré ou invalidé ne peut pas redevenir actif silencieusement.

### 3.8 Laboratoire et portefeuille

Le Laboratoire doit séparer :
- exploration historique ;
- validation walk-forward ;
- période indépendante verrouillée ;
- paper tracking prospectif.

Exigences :
- aucun look-ahead ; les indicateurs ne voient que les bougies closes disponibles au moment du signal ;
- fenêtres chronologiques, embargo si nécessaire et censure stricte aux frontières ;
- version du moteur, paramètres et empreinte des données enregistrés ;
- coûts mesurés par contrat et exprimés avec une conversion vérifiable, pas supposés nuls ;
- gaps, glissement, délai, entrées manquées/rejetées et ambiguïtés OHLC explicités ;
- métriques par marché, unité, stratégie, régime, fold et portefeuille ;
- distribution des résultats, expectancy, profit factor, drawdown, nombre d'observations, incertitude et stabilité ;
- aucune conclusion de rentabilité sur quelques trades ou sur des signaux chevauchants.

Le portefeuille théorique doit contrôler au minimum : une exposition par indice, limite globale simultanée, risque par position, risque agrégé, exposition par groupe corrélé et drawdown. Les hypothèses de capital et de taille sont configurables et clairement séparées des résultats en R. Ce portefeuille reste une simulation de recherche, jamais une exécution Deriv.

### 3.9 Historique et journal

Le journal serveur est la source durable. Il distingue :
- candidat généré ;
- candidat suivi automatiquement ;
- observation manuelle ;
- résultat calculé ;
- annotation de l'utilisateur.

Les résultats ambigus ou non vérifiables restent tels quels. Une modification de stratégie ne réécrit jamais l'historique des anciennes versions.

### 3.10 Observabilité et performance

Tableau de santé des données par marché et unité :
- dernière cotation et âge ;
- dernière bougie clôturée ;
- profondeur historique ;
- trous, doublons, retards et barres invalides ;
- dernières exécutions de scan ;
- temps de réponse et erreurs par source.

Budgets à établir :
- rendu initial léger ;
- graphiques et bibliothèques chargés à la demande ;
- pagination et limites serveur ;
- requêtes regroupées et cache contrôlé ;
- aucune récupération de milliers de bougies à chaque rendu ;
- fonctionnement acceptable sur mobile et réseau lent.

## 4. Modèle de données cible

Le schéma exact sera établi après introspection du projet Supabase réel et rapprochement avec les migrations manquantes. Les entités conceptuelles sont :

| Entité | Rôle |
|---|---|
| instruments | Catalogue Deriv observé, code et métadonnées |
| market_ticks | Cotations brutes ou agrégées avec temps source/réception |
| market_candles | OHLC clôturées, granularité et provenance |
| data_quality_events | Gaps, retards, erreurs et anomalies |
| strategy_definitions | Identité et versions immuables des règles |
| scan_runs | Exécutions de scans et métriques de santé |
| strategy_evaluations | Décisions positives et négatives, motifs |
| signal_candidates | Candidats et cycle de vie |
| backtest_experiments | Protocole, données, paramètres et versions |
| backtest_trades | Résultats détaillés par observation |
| portfolio_runs | Politiques d'exposition et résultats agrégés |
| journal_entries | Suivi paper et annotations |

Les tables d'événements sont append-only autant que possible. Les vues de lecture exposent uniquement les colonnes nécessaires. Les index sont déterminés par les requêtes réelles, pas ajoutés par anticipation.

## 5. Stratégie de migration sans perte

1. Geler les modifications de production pendant l'audit.
2. Capturer l'état réel du schéma Supabase, des fonctions, cron, secrets configurés (sans lire ni exporter les valeurs), politiques et volumes de données.
3. Reconstituer la chaîne des migrations déjà appliquées et la vérifier contre le schéma réel.
4. Écrire des migrations incrémentales, non destructives, avec plan de retour arrière.
5. Introduire le nouveau modèle en parallèle de l'ancien, avec lectures comparatives.
6. Migrer les fonctionnalités une par une et comparer les sorties.
7. Conserver l'ancien parcours disponible jusqu'à validation du nouveau.
8. Basculer la production seulement après tests, contrôle des données et autorisation explicite.

**Interdit :** reset Supabase, suppression des tables historiques, écrasement du journal ou remplacement complet du frontend en production sans migration et validation.

## 6. Plan de réalisation

### Phase 0 — cadrage et inventaire (en cours)
- audit statique du dépôt et de la production ;
- inventaire des routes, vues, flux, tables, RPC, fonctions, cron et variables d'environnement ;
- cartographie des dépendances et des doublons ;
- décisions d'architecture et critères d'acceptation.

### Phase 1 — fondations
- contrats métier, schémas de validation et conventions ;
- noyau pur partagé ;
- stratégie de tests et fixtures historiques ;
- politique de migrations et environnements.

### Phase 2 — nouvelle interface
- shell responsive, design tokens et composants UI ;
- routes et navigation ;
- états de chargement, erreur, vide et données périmées ;
- pages Overview, Markets et Market workspace.

### Phase 3 — données
- gestionnaire WebSocket isolé ;
- catalogue dynamique et favoris ;
- historique normalisé et cache ;
- health dashboard ;
- worker unique et partagé.

### Phase 4 — stratégie et signaux
- registre de stratégies versionné ;
- analyse multi-unités et filtres de régime ;
- explications et invalidations ;
- liste de signaux et fiche détaillée ;
- journal serveur.

### Phase 5 — recherche et portefeuille
- backtest reproductible ;
- walk-forward, coûts et censure ;
- simulation d'exposition et capital ;
- rapports de robustesse et suivi prospectif.

### Phase 6 — finition et release
- tests end-to-end, accessibilité, performance et sécurité ;
- migration de données vérifiée ;
- preview Vercel et contrôle manuel ;
- release production uniquement après validation.

## 7. Critères de sortie avant production

- Toutes les routes principales fonctionnent sur mobile et ordinateur.
- Aucun composant UI ne contient le code de connexion Deriv ou la logique de stratégie.
- Une seule implémentation du moteur est utilisée par le navigateur et le worker.
- Chaque analyse affiche sa provenance, sa fraîcheur, son unité et sa version de stratégie.
- Les résultats sont reproductibles avec les mêmes données et paramètres.
- Les signaux sont dédupliqués et leurs transitions d'état sont testées.
- Le Laboratoire gère coûts, gaps, ambiguïtés, censure et expositions sans look-ahead.
- Les données et journaux existants sont préservés.
- CI, E2E, accessibilité et budgets de performance passent.
- Aucune clé privilégiée n'est livrée au navigateur.
- Aucune route ni action d'exécution d'ordre n'existe.
- La version de production est identifiée par un commit et un déploiement vérifiés.

## 8. Décisions déjà prises pour éviter de repartir dans le désordre

- Le produit reste en français et mobile-first.
- Les marchés proviennent du catalogue Deriv réel ; le sélecteur doit permettre de changer d'indice rapidement.
- Les unités de temps de référence restent M1, M15, H1, H4 et D1, mais elles sont sélectionnables et non imposées à une stratégie.
- Les graphiques doivent afficher les niveaux et zones d'analyse, sans confondre dessin manuel et niveau généré par le moteur.
- Les onglets Signaux, Laboratoire, Historique/Journal, Stratégies et Données ont chacun une responsabilité distincte.
- Aucun canal Telegram, aucune source de pronostics externe et aucune fonction bookmaker ne sont nécessaires à ce produit.
- Aucun ordre réel, aucun robot d'exécution et aucun accès de trading ne sont ajoutés.
