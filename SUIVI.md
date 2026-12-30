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
| 1. Audit et assainissement | en cours | Audit initial du dépôt, PR #65, schéma live, migrations, fonctions, RLS, extensions, Vault et tâches Cron réalisé. Corrections de sécurité et d'authentification engagées ; revue finale et CI encore nécessaires. |
| 2. Données et intelligence de marché | en cours | Normalisation OHLC renforcée : rejet des barres intérieures corrompues, déduplication conflictuelle, segmentation après interruptions >72 h, données continues utilisées pour les indicateurs et le régime. Tests ajoutés ; intégration CI à confirmer. |
| 3. Stratégies et optimisation | en cours | Bibliothèque déterministe de 30 variantes, splits chronologiques, holdout indépendant, stress et paper trading existants audités. Backtests refusent les historiques avec interruptions >72 h. Intégration de génération de variantes dans le pipeline et boucle adaptative restent à compléter. |
| 4. Portefeuilles virtuels | en cours | Ajout d'une conversion FX XOF/EUR/USD datée, atomique et auditée ; snapshots de capital et drawdown ; allocation adaptative par moteur, qualité paper, drawdown et exposition ; anti-doublons par marché. Unités encore normalisées, pas équivalentes aux contrats Deriv. Migrations et tests runtime non exécutés. |
| 5. Autonomie et surveillance | en cours | Watchdog enrichi avec incidents ouverts/résolus et alertes ; nouveau bail renouvelable Deriv avec heartbeat ; claim atomique QUANT évitant le vol d'une tâche longue. À vérifier après migrations et déploiement coordonné. |
| 6. Telegram | en cours | Helper idempotent, journal privé, alertes signaux/positions/stratégies/incidents et bilan quotidien Benin local time ajoutés. Aucun envoi réel testé : secrets Telegram absents. |
| 7. Interface | en cours | Accès privé OTP par cookies HttpOnly pour les portefeuilles, API même origine, sélecteur FX et historique incluant CLOSED_OTHER ajoutés. Vérifications navigateur/mobile et build final en attente. |
| 8. Sécurité et sauvegardes | en cours | RPC portfolio restreint à authenticated + owner check ; RPC de recherche interne révoqués dans migrations de release ; journaux et snapshots privés service_role. RLS sans policy maintenu sur les tables internes (deny-by-default). Protection des mots de passe compromis toujours désactivée en live ; sauvegardes/restauration à vérifier. |
| 9. Validation complète | en cours | Tests ciblés ajoutés pour FX, OHLC, régime et découverte. CI doit encore passer sur le HEAD final ; SQL, intégration Supabase, Telegram, charge et visuel mobile non exécutés. |
| 10. Intelligence adaptative | en cours | Détection des régimes et facteurs adaptatifs de qualité/drawdown dans le gestionnaire de risque. Feedback automatique comparatif, génération/promotion continue et détection avancée de dérive encore incomplets. |
| 11. Livraison et stabilisation | bloqué par autorisation | Pas de merge sur main ni de déploiement Vercel/Supabase production sans autorisation explicite. PR #65 reste la branche de préparation. |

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

## Progression technique additionnelle (2026-12-30)

- Authentification portefeuille : OTP e-mail Supabase avec `create_user:false`, session stockée en cookies HttpOnly/SameSite=Lax, refresh côté serveur, appels RPC depuis routes serveur. L'owner existant live est le même pour DERIV et QUANT_1.
- FX : helper testé pour les six conversions croisées XOF/EUR/USD ; Frankfurter fournit USD/EUR et le XOF utilise la parité fixe 655,957 XOF/EUR. Les taux sont datés, max 7 jours, conversion atomique avec positions et snapshots. Les taux de référence ne représentent pas les spreads bancaires.
- Portefeuille : gestion adaptative par moteur, plafonds configurables dans `autonomous_engine_state.settings.risk`, facteur de qualité paper et réduction progressive avec le drawdown ; aucune allocation tant que le modèle d'exécution n'est pas validé. Quantités exprimées en unités virtuelles normalisées.
- Surveillance : migration de journal d'incidents et fonctions RPC de création/résolution ; lease Deriv à jeton renouvelé par marché ; claim QUANT atomique, récupération seulement après achèvement ou délai de sécurité.
- Telegram : secrets lus uniquement depuis les variables d'environnement Edge Function. Les événements non envoyés faute de configuration sont journalisés en `blocked_config`.
- Supabase live : projet ACTIVE_HEALTHY, PostgreSQL 17.12, extensions pg_cron, pg_net, Vault et pgcrypto présentes. Secrets Vault worker existants : `deriv_worker_project_url`, `deriv_worker_secret`, `deriv_worker_anon_key`. La migration watchdog n'est pas appliquée en live.
- Live owner check : une identité propriétaire unique est associée aux deux moteurs. Les tables internes sans policy RLS sont conservées sans accès direct public ; les données sont servies par RPC contrôlés.
- Migration de travail : les brouillons `20261230150000` et `20261230151000` ont été neutralisés avant release ; la version consolidée est `20261230152000_adaptive_engine_risk_manager_v2.sql`. Elle doit être validée sur une base de test avant toute application live.
- Le verrou Deriv live actuel était une fenêtre fixe de 4 min 45 sans heartbeat. Le nouveau bail à jeton est défini dans `20261230162000_worker_lease_heartbeats.sql`, pas encore appliqué.

## À ME FOURNIR (configuration à effectuer dans Supabase)
- Ajouter les Edge Function Secrets `TELEGRAM_BOT_TOKEN` et `TELEGRAM_CHAT_ID`. Ne jamais les placer dans GitHub ou dans la conversation.
- Activer la protection contre les mots de passe compromis dans Supabase Dashboard → Authentication → Settings → Password Security (le contrôle live la signale désactivée).
- Vérifier le plan et la rétention des sauvegardes Supabase, puis autoriser/organiser un test de restauration sur un environnement isolé si le plan le permet.
- Vérifier que le template e-mail Supabase Auth envoie un code OTP numérique (6 à 8 chiffres), pas uniquement un lien magique.
- Vérifier les variables Vercel Preview/Production `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` ; aucune clé service_role ne doit être exposée au frontend.

## Prochaine action technique (interne)
- Laisser finir la CI sur le dernier HEAD, corriger chaque échec, puis auditer les migrations SQL, la séparation des moteurs, les tests d'intégration et les écrans mobile avant de considérer les phases comme terminées.
