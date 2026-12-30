# SUIVI — Finalisation complète Trading

Dernière mise à jour : 2026-12-30 (UTC)
Branche de travail : `release/autonomy-complete`
PR de référence : #65 — https://github.com/ahouanlononespoir3-art/Trading/pull/65
Branche principale : `main`
Projet Supabase : `dzpikhxicqzbdkqfuamw`

## Règles de livraison
- Compléter le dépôt existant ; aucune refonte parallèle.
- DERIV et QUANT_1 restent indépendants pour les stratégies, modèles, décisions, historiques et portefeuilles. Seules les données de marché peuvent être partagées.
- Aucune exécution d'ordre réel.
- Ne jamais publier de secret dans Git ou dans les conversations.
- Ne pas fusionner dans `main` et ne pas déployer sur Vercel sans autorisation explicite.
- Une phase n'est terminée qu'après exécution et vérification des contrôles qui la concernent.
- Ne pas marquer un contrôle comme réussi s'il n'a pas été exécuté.

## État des phases

| Phase | État | Résumé |
|---|---|---|
| 1. Audit et assainissement | en cours | Audit initial du dépôt, PR, schéma Supabase, migrations, fonctions, RLS et alertes terminé en partie ; corrections à réaliser après clôture de l'audit. |
| 2. Données et intelligence de marché | à faire | Vérifier et compléter collecte, fraîcheur, régimes, analyses multi-unités et mémoire statistique indépendante. |
| 3. Stratégies et optimisation | à faire | Vérifier génération, walk-forward, validation, coûts d'exécution, promotion/suspension et versionnement. |
| 4. Portefeuilles virtuels | à faire | Vérifier dimensionnement instrument, cycle complet, garde-fous, isolation et conversion FX réelle XOF/EUR/USD. |
| 5. Autonomie et surveillance | à faire | Vérifier schémas, watchdog, planifications, incidents, reprise et idempotence. |
| 6. Telegram | à faire | Intégrer, tester les envois, reprises et anti-doublons ; configuration des secrets externe requise. |
| 7. Interface | à faire | Vérifier routes, signaux, portefeuilles, historique, TradingView, responsive et accessibilité. |
| 8. Sécurité et sauvegardes | à faire | Corriger les permissions/RPC/RLS, vérifier les sauvegardes et effectuer un test de restauration possible. |
| 9. Validation complète | à faire | Tests unitaires, intégration, simultanéité, sécurité, charge, navigateur et mobile. |
| 10. Intelligence adaptative | à faire | Apprentissage statistique indépendant, détection de dérive et adaptation encadrée, sans surapprentissage. |
| 11. Livraison et stabilisation | à faire | Préparer merge squash et déploiement coordonné ; exécution interdite avant autorisation explicite. |

## Phase 1 — audit initial

### Référentiel GitHub
- Dépôt : `ahouanlononespoir3-art/Trading`.
- PR #65 ouverte, non fusionnée, mergeable selon GitHub au moment du contrôle.
- Branche PR : `release/autonomy-complete`.
- HEAD audité : `fbee5b4dd3c18d53a65a805fb4786eceff29c072`.
- Base `main` auditée : `9d838f83541a41cf009be8e7b48f0cd9efa8a233`.
- PR #65 : 33 commits, 22 fichiers modifiés, 425 additions, 36 deletions.
- Changements principaux : interface et portfolios, flux de signaux confirmés, comparaison par marché, TradingView, RPC dérivés, normalisation OHLC, watchdog, suspension de stratégie dégradée.
- Le fichier `SUIVI.md` n'existait pas sur la branche auditée ; ce fichier constitue sa création initiale.
- CI : un run antérieur de la PR a été rapporté vert dans l'historique, mais les tests doivent être re-vérifiés sur le HEAD de travail au cours de la mission.

### Schéma Supabase observé en production (lecture seule)
- RLS activé sur les tables publiques observées : états des moteurs, modèles, événements/recherches/stratégies/observations, candidats, signaux confirmés, propriétaires et portefeuilles virtuels.
- RLS non forcé sur ces tables ; les politiques doivent être examinées table par table.
- Les politiques observées couvrent les tables Deriv de scan par service_role, et les lectures/mises à jour propriétaires sur `virtual_portfolios`, plus lecture propriétaire sur `virtual_positions`.
- Tables réelles confirmées : `virtual_portfolios` et `virtual_positions` (pas `virtual_portfolio_positions`).
- Colonnes réelles de `deriv_scan_runs` : `id,status,started_at,completed_at,tasks_total,tasks_failed,metadata` et métriques de scan.
- Colonnes réelles de `autonomous_research_runs` : `id,engine_id,status,started_at,completed_at,tasks_total,tasks_failed,metadata` et métriques de recherche.
- Colonnes réelles de `autonomous_strategy_observations` : `engine_id,strategy_id,symbol,candidate_at,outcome,result_r,data_quality` et champs de suivi.
- Colonnes réelles de `autonomous_engine_state` : `engine_id,enabled,status,last_started_at,last_completed_at,last_error,settings,updated_at`.
- Les RPC de recherche `get_latest_deriv_candidates(integer)`, `get_latest_quant1_candidates(integer)` et `get_latest_deriv_scan()` sont encore exécutables par anon/authenticated dans la base observée : la migration de restriction de la PR #65 n'est pas encore appliquée en production.
- `get_deriv_market_history` et `get_public_virtual_portfolio` sont également SECURITY DEFINER et publics ; ils exigent une revue spécifique de la portée des données et de leurs contrôles, sans supprimer les lectures nécessaires à l'interface.
- La fonction `get_public_engine_market_performance()` n'apparaît pas dans le catalogue live observé : la migration correspondante de la PR n'est pas encore appliquée.
- Les tables RLS activées sans politique signalées par l'advisor incluent les tables internes de recherche, état, signaux et propriétaires. Vérifier les accès service_role et les accès publics effectifs ; ne pas ajouter de politiques larges par défaut.
- Les tâches Cron observées actives : scan Deriv toutes les 10 min, recherche QUANT_1 toutes les 15 min, discovery et validation toutes les 30 min, moniteur portefeuille chaque minute.
- Le watchdog de la PR n'est pas confirmé dans la liste des fonctions Edge live ; son déploiement n'a pas été effectué par cet audit.

### Alertes Supabase observées
- 5 fonctions SECURITY DEFINER exécutables par anon/authenticated : `get_deriv_market_history`, `get_latest_deriv_candidates`, `get_latest_deriv_scan`, `get_latest_quant1_candidates`, `get_public_virtual_portfolio`.
- Protection contre les mots de passe compromis désactivée dans Auth.
- 10 tables RLS activées sans politiques détectées par l'advisor (les tables internes et de propriétaire doivent être traitées selon leur modèle d'accès).
- 14 index signalés comme inutilisés ; aucune suppression sans preuve d'usage et analyse de coût.
- Les contrôles Supabase sécurité, performance et santé ont répondu « complete » ; cela ne signifie pas absence de findings.

### Risques et incohérences à corriger
1. Le watchdog PR lit les colonnes réelles `tasks_failed`, `metadata`, `status`, `started_at`, `completed_at`, confirmées sur les deux tables ; vérifier néanmoins les statuts réellement produits et la logique des délais.
2. La migration du watchdog suppose les extensions/schémas Cron, Net et Vault ainsi que les secrets Vault `deriv_worker_project_url` et `deriv_worker_secret`. Vérifier leur présence avant application.
3. La documentation opérationnelle indique que l'historique de migrations Supabase n'est pas entièrement reproductible depuis Git. Ne jamais reset/bootstrapper la base live ; reconstruire et comparer l'historique avant toute migration de production.
4. Les migrations de la PR #65 sont en attente de release et ne doivent pas être appliquées en production pendant cette mission sans autorisation de déploiement.
5. Les valeurs de contrats Deriv, point_value, coûts, slippage et modèle de paiement doivent être validées par instrument avant toute affirmation de dimensionnement exact.
6. Les données runtime précédemment observées indiquaient de nombreux cycles partiels et aucun signal confirmé/position au moment des contrôles historiques ; re-vérifier les métriques avant de conclure sur la santé actuelle.
7. Les avertissements publics SECURITY DEFINER nécessitent une revue fonction par fonction. Les RPC de recherche interne doivent être restreints ; les RPC réellement nécessaires au dashboard doivent exposer uniquement des données minimales et contrôlées.
8. Le pipeline CI ne remplace pas les tests d'intégration Supabase, les tests Telegram, les tests visuels navigateur/mobile ou les tests de charge.

## À ME FOURNIR
- Configuration Telegram : le token du bot et l'identifiant du chat/de destination doivent être ajoutés directement dans Supabase Edge Function Secrets (jamais dans Git ni dans cette conversation). Noms de secrets à définir après vérification du code d'envoi.
- Si le projet ne possède pas de sauvegarde/restauration exploitable via le plan Supabase actuel, l'accès au tableau de bord/plan qui permet de configurer les sauvegardes et de réaliser un test de restauration.
- Les paramètres réels du contrat Deriv (stake/payout ou contract size, point value, quote convention, coûts et slippage) doivent être obtenus par lecture des spécifications publiques/API et validés ; toute valeur non vérifiable sera marquée comme hypothèse, jamais inventée.

## Journal des décisions
- Conserver le prototype et la branche de préparation existants.
- Ne pas activer une stratégie sans preuve hors échantillon, paper trading suffisant et modèle d'exécution validé.
- Aucun ordre réel ; simulation exclusivement.
- Aucune migration destructive ni reset Supabase.
- Pas de merge final ni de déploiement Vercel avant autorisation explicite.
