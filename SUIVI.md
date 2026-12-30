# SUIVI — DERIV Intelligence & KRONOS QUANT-AI

Dernière mise à jour : 2026-12-30 12:08 UTC

## Règles de livraison
- Dépôt source : \`ahouanlononespoir3-art/Trading\`.
- Branche de préparation : \`release/autonomy-complete\`.
- PR de livraison : #65.
- Ne pas repartir de zéro : enrichir le prototype existant.
- DERIV et QUANT 1 restent indépendants pour les stratégies, modèles, décisions, historiques et portefeuilles. Seules les données de marché peuvent être partagées.
- Aucune opération réelle : toutes les positions sont virtuelles.
- Les positions virtuelles sont dimensionnées par le moteur de risque de chaque moteur, jamais par une mise imposée par l'interface.
- Devises autorisées : XOF, EUR, USD ; tout changement de devise doit appliquer une conversion datée réelle.
- Aucun merge final sur \`main\` ni déploiement Vercel production sans autorisation explicite de l'utilisateur.
- La livraison doit être regroupée en un commit squash sur \`main\`, puis un seul déploiement de production coordonné.

## État des phases

| Phase | État | Réalisations vérifiables | Vérifications / points restants |
|---|---|---|---|
| 1. Audit et assainissement | en cours | Audit du dépôt, PR #65, migrations, fonctions Edge, schémas Supabase, accès RPC et CI. Corrections de cohérence sur les entrées de signaux, déduplication, schémas de migration et sécurité. | Audit final de toutes les routes et migrations ; CI green vérifiée sur le code de validation bornée (run GitHub Actions 52738485329, commit 81777ef1) : 161/161 tests moteur, 16/16 tests Python, Deno type-check et build Next.js ; build Vercel Preview READY sur le commit bc72eb3 après restauration du composant PortfolioAuth manquant ; 159 tests moteur/backup réussis dans le build preview ; validation SQL des migrations en transactions rollback. Vérification SQL live en lecture seule : colonnes de l'état moteur, de l'historique paper, des stratégies et des portefeuilles concordent avec les nouvelles routines. Les RPC de recherche interne sont encore exécutables par anon/authenticated sur l'environnement live avant migration ; le durcissement est prêt dans la branche mais non appliqué. Migration RLS 17400 reconstruite proprement après détection d’un fichier SQL corrompu ; historique portefeuille étendu à CLOSED_OTHER. |
| 2. Données et intelligence de marché | en cours | Normalisation OHLC ; contrôle de fraîcheur ; rejet des timestamps futurs ; détection de régime ; champs de régime dans les candidats et observations ; tick Deriv frais avant création des candidats ; QUANT récupère son tick après les historiques. | Tests d'intégration des flux en direct et surveillance réelle après déploiement. |
| 3. Stratégies et optimisation | en cours | Laboratoire autonome de 30 variantes (EMA, RSI, breakout) ; découverte, validation, 3 fenêtres walk-forward, holdout et holdout stressé ; création de stratégies uniquement après réussite ; scanners DERIV/QUANT branchés sur les variantes ; passage en paper puis activation uniquement après preuve prospective ; suspension automatique des stratégies dégradées. | Exécution CI des nouveaux tests ; observation prospective réelle ; seuils d'activation impossibles à valider tant que 30 trades/14 jours et le modèle d'exécution ne sont pas établis. |
| 4. Portefeuilles et risques | en cours | Portefeuilles séparés ; dimensionnement automatique ; plafonds d'exposition/drawdown ; protections de positions ; conversion XOF/EUR/USD ; ajustement du risque par performance propre à la stratégie, au marché et au régime. | Vérifier les migrations et le cycle complet signal→position→TP/SL ; les unités de quantité sont normalisées et ne prétendent pas reproduire un contrat Deriv réel. |
| 5. Autonomie et surveillance | en cours | Watchdog planifié ; contrôle des cycles incomplets/périmés ; leases/heartbeats ; récupération par cycles planifiés ; état dégradé et journal d'incidents. | Audit Supabase live : les cron actuels couvrent scan DERIV, recherche QUANT, discovery/validation et moniteur de portefeuille ; watchdog 5 min, dispatcher Telegram et backup quotidien ne sont pas encore planifiés car leurs migrations ne sont pas appliquées. Validation réelle du watchdog, des reprises et des limites de concurrence après déploiement. Audit logs live : les cron actifs retournent HTTP 200, mais l'ancienne fonction validation v10 a subi un CPU Time exceeded le 30/12 à 11:00 UTC. La branche réduit le lot à 2 stratégies actives + 1 en revue par moteur, filtre les candidats sur les seules clés retenues, et borne les lectures observations/paper ; la correction est passée au type-check Deno et à la CI complète (161/161 tests moteur, 16/16 Python, build Next.js) ; l'absence de CPU Time exceeded devra être confirmée par observation live après release. |
| 6. Telegram | en cours | Outbox transactionnelle ; déduplication ; verrouillage atomique ; reprises bornées ; dispatcher ; résumés quotidiens ; alertes de signaux, positions et incidents. | Les fonctions dispatcher/backup/restore ne sont pas encore déployées ; aucun cron Telegram/backup actif. Vérification Storage live : aucun bucket trading-backups n'existe encore ; la migration 17300 le crée en privé et planifie la sauvegarde quotidienne. Les secrets bot/chat et restauration sont absents ; tests de livraison réels impossibles avant configuration. |
| 7. Interface | en cours | Interface sombre adaptée ; navigation Accueil et Signaux séparée ; signaux confirmés dans leur propre onglet ; portefeuilles et historique complet ; TradingView ; comparaison paper par moteur/stratégie/version/marché/unité de temps/régime ; indicateur de santé moteur authentifié et actualisé périodiquement. | Preview Vercel reconstruit sur le head actuel 7dcafbba (dpl_Fya1YZQDcU2aywnCCYL1AhDe6dzb, READY). Vérifications HTTP réelles : /, /quant et /tradingview répondent 200 ; /api/engine-health renvoie 401 sans session (comportement attendu). Le rendu serveur inclut les deux espaces et les garde-fous sans ordre réel. Contrôle visuel interactif mobile/tablette/ordinateur et tests de parcours authentifiés encore à effectuer. Le premier build preview a révélé l'import manquant PortfolioAuth, restauré depuis main puis rebuild validé. |
| 8. Sécurité et sauvegardes | en cours | RLS owner-scoped ; RPC de portefeuille et comparaison en invoker ; accès public limité aux champs sûrs des signaux confirmés ; données OHLC exposées via helper borné ; RPC internes révoqués ; sauvegarde applicative gzip/SHA-256 dans bucket privé ; dry-run et restauration fusionnée idempotente. | Appliquer et auditer les migrations sur une base isolée ; configurer le secret de restauration ; vérifier les sauvegardes natives Supabase/PITR, Auth et restauration complète ; activer la protection contre mots de passe compromis. |
| 9. Validation générale | en cours | CI existante : tests moteur, tests collecteur Python, contrôles Deno et build Next.js ; nouveaux tests de stratégie et de sauvegarde ajoutés au pipeline. | CI exécutée avec succès sur le commit 9e5f3b9 (tests moteur + tests sauvegarde/restauration + Deno + Python + build Next.js). Les migrations SQL des versions 12000 à 17800 (RPC, watchdog, FX, incidents/risque/portefeuille, Telegram/outbox, régimes/variantes, sauvegardes, RLS et statut moteur) ont été exécutées en transactions BEGIN/ROLLBACK par blocs séquencés sur le schéma Supabase live : syntaxe et dépendances validées sans persister de changement. Le premier essai isolé de la migration RLS a révélé ses dépendances aux migrations précédentes (snapshots et champs de régime) ; le test séquencé complet a ensuite réussi. Test de sécurité transactionnel après application temporaire des migrations : les RPC internes de candidats/scans ont bien anon=false et authenticated=false ; le RPC portefeuille devient security-invoker, anon=false/authenticated=true ; le statut moteur est propriétaire-authentifié ; le RPC OHLC reste public mais security-invoker ; toutes les séquences publiques sont désormais inaccessibles à anon/authenticated et réservées à service_role. Rollback effectué : aucun changement live persistant. Avant migration réelle, les anciens RPC sensibles restent accessibles à anon, donc le durcissement est un bloqueur de production. Tests d'intégration Supabase, livraison Telegram réelle, validation de l'embed TradingView dans navigateur, charge, sécurité dynamique et rendu mobile encore requis. Les routes Preview publiques ont répondu 200 ; l'endpoint de santé non authentifié a correctement répondu 401. Aucun test non exécuté ne sera déclaré réussi. |
| 10. Intelligence adaptative | en cours | Apprentissage statistique séparé par moteur ; performance paper par symbole et régime ; allocation réduite ou bloquée selon ces preuves ; génération quotidienne de variantes ; suspension des stratégies dégradées. | Vérifier la boucle complète en conditions réelles et confirmer que les performances prospectives soutiennent les adaptations. |
| 11. Livraison et stabilisation | à faire | PR #65 et branche de livraison conservées ; aucune modification de production réalisée. | Après autorisation explicite seulement : squash merge unique sur \`main\`, migrations/fonctions Supabase, déploiement Vercel, tests post-déploiement et surveillance. |

## Décisions techniques importantes
1. Les scanners ne créent plus de candidats de variante depuis une bougie historique seule : ils utilisent un tick Deriv frais.
13. Les rejets OHLC du scan DERIV restent exclus de l'analyse ; un échantillon diagnostique borné (marché, timeframe, raison, nombre de lignes invalides) est consigné sans stocker de données sensibles.
2. Le timestamp du candidat correspond à la frontière de la bougie active ; la résolution commence à la bougie complète suivante et ignore le reliquat de la bougie d'entrée afin d'éviter le biais intrabougie.
3. Une variante ne devient pas active sur la seule base du backtest : elle doit réussir le paper trading prospectif, les seuils de risque, la qualité des données et le stress de coûts.
4. Les statistiques de comparaison publiques proviennent des trades paper résolus et restent isolées par moteur, stratégie, version, marché, timeframe et régime.
5. Le gestionnaire de risque utilise les preuves propres à la stratégie, au symbole et au régime. Les échantillons insuffisants réduisent le risque ; les échantillons mûrs défavorables bloquent l'allocation.
6. Les quantités virtuelles utilisent un point de valeur normalisé pour garantir une perte au stop cohérente avec le budget de risque. Elles ne sont pas présentées comme des contrats Deriv ou des montants de paiement Deriv réels.
12. La conversion de devise met à l’échelle en une transaction les soldes, PnL, budgets de risque, valeurs de point et instantanés historiques d’équité ; elle conserve les prix de marché et niveaux d’entrée/SL/TP dans leurs unités de cotation.
7. Le laboratoire de variantes et les fonctions de sauvegarde utilisent uniquement des données de marché publiques et les données internes du projet ; aucun ordre réel n'est envoyé.
8. La sauvegarde applicative ne remplace pas les sauvegardes natives Supabase : elle n'inclut pas le schéma SQL, les utilisateurs Auth, les secrets Edge ni l'historique OHLC complet. La restauration applicative est une fusion/upsert et ne supprime pas les lignes plus récentes.
9. Le RPC de portefeuille doit être accessible uniquement au propriétaire authentifié ; le flux public ne reçoit que les champs nécessaires des signaux confirmés et non expirés.
10. Le statut moteur exposé à l’interface est filtré par propriétaire et ne révèle jamais le texte brut des erreurs ni les paramètres internes.
11. Les positions et signaux restaurés conservent leurs clés naturelles ; les liens de position sont réparés après restauration pour respecter la clé étrangère.

## Incidents observés sur l'environnement live et corrections préparées
- Le worker DERIV de découverte échouait car l'ancien code interrogeait \`deriv_strategy_candidates.strategy_key\`, colonne inexistante : le code de branche utilise désormais \`strategy\` pour DERIV et \`strategy_key\` pour QUANT 1.
- Le worker de validation de stratégies dépassait la limite CPU en retraitant trop de stratégies/candles : traitement en lots (stratégies actives et en revue), limites par lot, lecture paginée des preuves et recherche binaire des bougies futures dans des séries déjà triées.
- Le scan DERIV comptabilisait les séries trop courtes ou non contiguës comme des échecs moteur. Les skips de qualité restent désormais visibles dans les métadonnées mais ne dégradent pas le moteur à eux seuls ; le seuil d'échec critique est fixé à 10 % des tâches.
- Le watchdog compare désormais les tâches échouées au nombre total de tâches, conserve l'état running pendant un cycle sain et évite de dégrader un moteur pour quelques séries isolées.
- Les logs QUANT live montrent des séries WLD insuffisamment contiguës ; le code de branche traite ce cas comme une absence de données suffisantes, pas comme une exception fatale.
- Ces corrections sont dans la branche de préparation et ne sont pas encore actives sur la base/projet de production.

## Blocages et dépendances externes
- Les migrations de la branche ne sont pas encore appliquées à la base de production ; aucune vérification live des nouvelles tables/fonctions n'est donc possible sans déploiement autorisé. L'audit Supabase a aussi détecté que le schéma live conserve encore l'ancien RPC portefeuille exécutable par anon et les anciens RPC internes ; la migration de durcissement 17400 corrige ces accès, mais la correction ne sera effective en production qu'après livraison autorisée.
- La configuration Supabase Auth « leaked password protection » est désactivée dans l'environnement actuellement audité.
- Le statut de rétention des sauvegardes natives Supabase/PITR et un test de restauration complète ne sont pas vérifiés.
- Le template email OTP Supabase doit être vérifié pour garantir l'envoi d'un code numérique. Le Security Advisor live confirme aussi que la protection des mots de passe compromis reste désactivée ; activation manuelle requise dans Auth Security.
- L'affichage mobile final ne peut pas être certifié sans environnement de préproduction correspondant à cette branche.
- Les spécifications de paiement/contrat propres à chaque indice Deriv ne sont pas encore intégrées ; le portefeuille reste explicitement un simulateur en unités virtuelles normalisées.

## À ME FOURNIR
1. \`TELEGRAM_BOT_TOKEN\` et \`TELEGRAM_CHAT_ID\` : à configurer directement dans **Supabase → Edge Functions → Secrets**. Ne jamais les envoyer dans GitHub ou dans cette conversation.
2. \`TRADING_RESTORE_CONFIRMATION_SECRET\` : secret fort à configurer dans **Supabase → Edge Functions → Secrets** avant d'utiliser \`trading-restore\`.
3. Activer « leaked password protection » dans **Supabase → Authentication → Security and Protection**.
4. Vérifier le plan et la rétention des sauvegardes natives Supabase/PITR, puis prévoir un test de restauration isolé.
5. Vérifier le template email OTP dans **Supabase → Authentication → Email Templates** pour confirmer l'envoi d'un code numérique.
6. Si une simulation financière strictement équivalente à Deriv est souhaitée, préciser le type de contrat à modéliser (CFD/MT5, Multipliers ou options Rise/Fall) ; à défaut, le simulateur reste en unités normalisées et aucune équivalence monétaire Deriv n’est revendiquée.

## Prochaine action technique
Terminer l'audit des migrations et fonctions, vérifier la cohérence des fonctions Edge et du runtime live, puis exécuter les tests d'intégration externes. Ne pas merger et ne pas déployer en production avant l'autorisation explicite. Les nouveaux tests de recherche binaire OHLC, sauvegarde/restauration, correction du segment OHLC post-gap et les contrôles de navigation/état moteur sont validés par la CI 52738485329 (161/161 tests moteur, 16/16 Python, Deno et build Next.js).


## Audit phase 1 — contrôle direct du dépôt et de l'environnement (2026-12-30)

### Référentiel et état Git
- PR #65 est ouverte, non fusionnée, mergeable, base `main`, branche `release/autonomy-complete`.
- HEAD audité : `57d6bf128436a91e564a641a1e0e314614de0961`.
- La PR contient 60+ fichiers de changements : application Next.js, routes d'authentification et portefeuille, moteur, fonctions Edge, migrations, tests et documentation.
- Le workflow CI du commit HEAD a été retrouvé et son job `test-and-build` est terminé avec `success` (run 52738874446). Les étapes Deno, tests moteur, tests collecteur Python et build Next.js ont toutes été exécutées avec succès.
- Aucun merge sur `main`, aucun déploiement Vercel production et aucune migration live n'ont été effectués pendant cet audit.

### Contrôles de sécurité / Supabase réellement consultés
- Projet Supabase `deriv-intelligence` (`dzpikhxicqzbdkqfuamw`) : statut `ACTIVE_HEALTHY`.
- L'historique live des migrations s'arrête à `20261229205354`; les migrations de release datées du 30 décembre ne sont donc pas appliquées.
- Les fonctions Edge live sont au nombre de cinq : `scheduled-market-scan`, `autonomous-strategy-validation`, `quant-autonomous-research`, `virtual-portfolio-monitor` et `autonomous-strategy-discovery`. Le watchdog, les fonctions Telegram et les fonctions backup/restore de la branche ne sont pas encore déployés.
- L'audit sécurité Supabase live signale les anciens RPC SECURITY DEFINER publics de recherche/portefeuille et la protection des mots de passe compromis désactivée. Les migrations de release préparent la révocation des RPC internes, le passage des RPC portefeuille/historique en invoker et la restriction par propriétaire ; ces correctifs ne sont pas encore effectifs sur la base live.
- Dix tables RLS sans policy sont signalées en INFO. Leur accès direct reste révoqué pour les rôles publics dans la conception de la release ; il faut conserver cette vérification après application des migrations.
- L'audit performance remonte 14 index non utilisés (niveau INFO). Aucun index n'a été supprimé : les mesures d'utilisation sur un environnement encore peu sollicité ne justifient pas une suppression automatique.
- L'audit santé Supabase ne remonte aucun finding.

### Vérifications du code et écarts à suivre
- Les routes portefeuille et conversion FX utilisent les cookies HttpOnly, rafraîchissent la session Supabase, limitent les moteurs à DERIV/QUANT_1 et les devises à XOF/EUR/USD ; la conversion USD/EUR est obtenue à la demande auprès de Frankfurter, avec parité XOF/EUR 655,957.
- Les Edge Functions configurées avec `verify_jwt=false` doivent toutes conserver une authentification interne stricte par secret worker, sauf restauration qui exige son secret de confirmation distinct. Cette propriété doit être couverte par les tests de sécurité et vérifiée après déploiement.
- Le watchdog, Telegram et backup/restore ont été lus directement. Le restore refuse toute requête sans `TRADING_RESTORE_CONFIRMATION_SECRET`, vérifie le manifeste et le SHA-256, et propose un dry-run avant fusion idempotente.
- La migration de sécurité 17400 révoque l'accès direct aux tables privées, limite les signaux publics aux signaux confirmés non expirés et rend les RPC de portefeuille/historique invoker ; la migration 12400 révoque les RPC internes de recherche. La migration 17600 expose l'état moteur uniquement à l'utilisateur authentifié propriétaire.
- Aucun défaut de code additionnel n'a été confirmé assez précisément pendant cette passe pour justifier une modification fonctionnelle risquée. Les points d'environnement live ci-dessus restent des écarts de release, pas des correctifs à appliquer hors fenêtre autorisée.

### Traçabilité de la source de vérité
- Le fichier source intégral du cahier des charges en 11 phases annoncé dans la demande n'a pas été retrouvé parmi les fichiers de conversation ni dans les documents de bibliothèque accessibles lors de cette passe. Le suivi existant et la documentation `docs/deriv-quant-autonomy-release.md` servent de référentiel de travail provisoire, sans prétendre remplacer le cahier des charges original.
