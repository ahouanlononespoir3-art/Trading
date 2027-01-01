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
| 1. Audit et assainissement | en cours | Audit direct du dépôt, PR #65, migrations, fonctions Edge, schémas Supabase, accès RPC et CI ; constats datés consignés dans la section « Audit phase 1 » ci-dessous. | Audit final de toutes les routes et migrations ; CI green vérifiée sur le code de validation bornée (run GitHub Actions 52738485329, commit 81777ef1) : 161/161 tests moteur, 16/16 tests Python, Deno type-check et build Next.js ; build Vercel Preview READY sur le commit bc72eb3 après restauration du composant PortfolioAuth manquant ; 159 tests moteur/backup réussis dans le build preview ; validation SQL des migrations en transactions rollback. Vérification SQL live en lecture seule : colonnes de l'état moteur, de l'historique paper, des stratégies et des portefeuilles concordent avec les nouvelles routines. Les RPC de recherche interne sont encore exécutables par anon/authenticated sur l'environnement live avant migration ; le durcissement est prêt dans la branche mais non appliqué. Migration RLS 17400 reconstruite proprement après détection d’un fichier SQL corrompu ; historique portefeuille étendu à CLOSED_OTHER. |
| 2. Données et intelligence de marché | en cours | Normalisation OHLC ; contrôle de fraîcheur ; rejet des timestamps futurs ; détection de régime ; champs de régime dans les candidats et observations ; tick Deriv frais avant création des candidats ; QUANT récupère son tick après les historiques. Les deux workers alignent l'état moteur sur le seuil de dégradation de 10 % du watchdog. Le worker QUANT de la branche traite les segments WLD discontinus comme des données insuffisantes à ignorer pour l'analyse, et non comme des erreurs fatales. | CI du HEAD c04bc532 : 163/163 tests moteur, 16/16 tests Python, type-check Deno et build Next.js réussis (run 52746812146). L'environnement live reste sur les anciennes versions : le run QUANT de 12:00 UTC avait 15/90 tâches en échec sur les cinq séries WLD ; le scan DERIV 105/500 sur 21 séries historiques invalides. Vérifier la disparition de ces dégradations après livraison autorisée. Tests d'intégration live de la branche encore à faire. |
| 3. Stratégies et optimisation | en cours | Laboratoire autonome de 30 variantes (EMA, RSI, breakout) ; découverte, validation, 3 fenêtres walk-forward, holdout et holdout stressé ; création de stratégies uniquement après réussite ; scanners DERIV/QUANT branchés sur les variantes ; passage en paper puis activation uniquement après preuve prospective ; suspension automatique des stratégies dégradées. | Exécution CI des nouveaux tests ; observation prospective réelle ; seuils d'activation impossibles à valider tant que 30 trades/14 jours et le modèle d'exécution ne sont pas établis. |
| 4. Portefeuilles et risques | en cours | Portefeuilles séparés ; dimensionnement automatique ; plafonds d'exposition/drawdown ; protections de positions ; conversion XOF/EUR/USD ; ajustement du risque par performance propre à la stratégie, au marché et au régime. Le moniteur virtuel enregistre désormais le prix réellement observé lors d'un gap défavorable au SL, au lieu de plafonner artificiellement la perte au niveau du stop ; les TP restent plafonnés au TP. | Test dédié du gap SL ajouté ; CI du HEAD c04bc532 : 163/163 tests moteur, 16/16 tests Python, Deno et build Next.js réussis. Vérifier les migrations et le cycle complet signal→position→TP/SL sur la base de préproduction ; les unités de quantité restent normalisées et ne prétendent pas reproduire un contrat Deriv réel. |
| 5. Autonomie et surveillance | en cours | Watchdog planifié ; contrôle des cycles incomplets/périmés ; leases/heartbeats ; récupération par cycles planifiés ; état dégradé et journal d'incidents. | Audit Supabase live : les cron actuels couvrent scan DERIV, recherche QUANT, discovery/validation et moniteur de portefeuille ; watchdog 5 min, dispatcher Telegram et backup quotidien ne sont pas encore planifiés car leurs migrations ne sont pas appliquées. Validation réelle du watchdog, des reprises et des limites de concurrence après déploiement. Audit logs live : les cron actifs retournent HTTP 200, mais l'ancienne fonction validation v10 a subi un CPU Time exceeded le 30/12 à 11:00 UTC. La branche réduit le lot à 2 stratégies actives + 1 en revue par moteur, filtre les candidats sur les seules clés retenues, et borne les lectures observations/paper ; la correction est passée au type-check Deno et à la CI complète (161/161 tests moteur, 16/16 Python, build Next.js) ; l'absence de CPU Time exceeded devra être confirmée par observation live après release. |
| 6. Telegram | en cours | Outbox transactionnelle ; déduplication ; verrouillage atomique ; reprises bornées ; dispatcher ; résumés quotidiens ; alertes de signaux, positions et incidents. | Les fonctions dispatcher/backup/restore ne sont pas encore déployées ; aucun cron Telegram/backup actif. Vérification Storage live : aucun bucket trading-backups n'existe encore ; la migration 17300 le crée en privé et planifie la sauvegarde quotidienne. Les secrets bot/chat et restauration sont absents ; tests de livraison réels impossibles avant configuration. |
| 7. Interface | en cours | Interface sombre adaptée ; navigation Accueil et Signaux séparée ; signaux confirmés dans leur propre onglet ; portefeuilles et historique complet ; TradingView ; comparaison paper par moteur/stratégie/version/marché/unité de temps/régime ; indicateur de santé moteur authentifié et actualisé périodiquement. | Preview Vercel reconstruit sur le head actuel 7dcafbba (dpl_Fya1YZQDcU2aywnCCYL1AhDe6dzb, READY). Vérifications HTTP réelles : /, /quant et /tradingview répondent 200 ; /api/engine-health renvoie 401 sans session (comportement attendu). Le rendu serveur inclut les deux espaces et les garde-fous sans ordre réel. Contrôle visuel interactif mobile/tablette/ordinateur et tests de parcours authentifiés encore à effectuer. Le premier build preview a révélé l'import manquant PortfolioAuth, restauré depuis main puis rebuild validé. |
| 8. Sécurité et sauvegardes | en cours | RLS owner-scoped ; RPC de portefeuille et comparaison en invoker ; accès public limité aux champs sûrs des signaux confirmés ; données OHLC exposées via helper borné ; RPC internes révoqués ; sauvegarde applicative gzip/SHA-256 dans bucket privé ; dry-run et restauration fusionnée idempotente. La validation des manifestes refuse désormais les sauvegardes expirées et les dates de création futures ; tests négatifs ajoutés. | Appliquer et auditer les migrations sur une base isolée ; configurer le secret de restauration ; vérifier les sauvegardes natives Supabase/PITR, Auth et restauration complète ; activer la protection contre mots de passe compromis ; CI à relancer sur les deux derniers commits de correctif (aucun run retourné pour ces SHA). |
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
6. Si une simulation financière strictement équivalente à Deriv est souhaitée, préciser le type de contrat à modéliser (CFD/MT5, Multipliers ou options Rise/Fall) ; à défaut, le simulateur reste en unités normalisées et aucune équivalence monétaire Deriv n’est revendiquée.\n7. Fournir à nouveau le cahier des charges intégral des 11 phases (PDF/DOCX/MD/TXT) : aucune pièce jointe correspondante n'est accessible dans la conversation ni retrouvée dans la bibliothèque ; la portée exacte ne peut pas être certifiée sans ce document.

## Prochaine action technique
Terminer l'audit des migrations et fonctions, vérifier la cohérence des fonctions Edge et du runtime live, puis exécuter les tests d'intégration externes. Ne pas merger et ne pas déployer en production avant l'autorisation explicite. Les nouveaux tests de recherche binaire OHLC, sauvegarde/restauration, correction du segment OHLC post-gap et les contrôles de navigation/état moteur sont validés par la CI 52746516239 (162/162 tests moteur, 16/16 Python, Deno et build Next.js).


## Audit phase 1 — contrôle direct du dépôt et de l'environnement (2026-12-30)

### Référentiel et état Git
- PR #65 est ouverte, non fusionnée, mergeable, base `main`, branche `release/autonomy-complete`.
- HEAD audité : `57d6bf128436a91e564a641a1e0e314614de0961`.
- La PR contient 60+ fichiers de changements : application Next.js, routes d'authentification et portefeuille, moteur, fonctions Edge, migrations, tests et documentation.
- Le workflow CI du commit HEAD a été retrouvé et son job `test-and-build` est terminé avec `success` (run 52738874446). Les étapes Deno, tests moteur, tests collecteur Python et build Next.js ont toutes été exécutées avec succès.
- Aucun merge sur `main`, aucun déploiement Vercel production et aucune migration live n'ont été effectués pendant cet audit.

### Observations live supplémentaires — 2026-12-30
- Les logs Edge Function live confirment que `autonomous-strategy-validation` v10 a dépassé la limite CPU à 11:30 et 12:00 UTC (CPU time 3 290–3 309 ms). La branche contient le traitement borné (2 stratégies actives + 1 en revue, candidats limités, lectures paginées) ; seule une observation après déploiement autorisé pourra confirmer la correction.
- Le bucket Storage `trading-backups` est toujours absent sur le projet live ; les fonctions de backup/restore et leur planification restent uniquement dans la branche. Les deux portefeuilles live existent séparément, en USD, capital initial 1 000 chacun, PnL réalisé nul ; aucune position n'est enregistrée dans le résultat disponible.
- Le dernier déploiement Vercel Preview visible pour la branche correspond au commit ancien `7dcafbba`, pas au HEAD actuel `c04bc532`. Aucun nouveau preview n'a été créé pendant cette passe ; le contrôle visuel du HEAD actuel reste non effectué.

- À 12:00 UTC, le dernier scan DERIV a terminé en état partial (105/500 tâches affectées, 21 séries marquées invalides) ; le dernier cycle QUANT a terminé partial (15/90 tâches affectées, les 15 sur des séries WLD discontinues). Les deux états moteur live sont degraded. Les workers corrigés sont présents dans la branche, mais pas encore déployés sur Supabase.
- Les cinq cron actuellement actifs ont envoyé leurs requêtes sans erreur SQL cron dans les dernières 24 heures ; cela ne prouve pas que les réponses HTTP des Edge Functions étaient réussies. Les jobs watchdog, Telegram et backup ne sont pas encore planifiés sur le projet live.

### Contrôles de sécurité / Supabase réellement consultés
- Projet Supabase `deriv-intelligence` (`dzpikhxicqzbdkqfuamw`) : statut `ACTIVE_HEALTHY`.
- L'historique live des migrations s'arrête à `20261229205354`; les migrations de release datées du 30 décembre ne sont donc pas appliquées.
- Les fonctions Edge live sont au nombre de cinq : `scheduled-market-scan`, `autonomous-strategy-validation`, `quant-autonomous-research`, `virtual-portfolio-monitor` et `autonomous-strategy-discovery`. Le watchdog, les fonctions Telegram et les fonctions backup/restore de la branche ne sont pas encore déployés.
- L'audit sécurité Supabase live signale les anciens RPC SECURITY DEFINER publics de recherche/portefeuille et la protection des mots de passe compromis désactivée. Les migrations de release préparent la révocation des RPC internes, le passage des RPC portefeuille/historique en invoker et la restriction par propriétaire ; ces correctifs ne sont pas encore effectifs sur la base live.
- Dix tables RLS sans policy sont signalées en INFO. Leur accès direct reste révoqué pour les rôles publics dans la conception de la release ; il faut conserver cette vérification après application des migrations.
- L'audit performance remonte 14 index non utilisés (niveau INFO). Aucun index n'a été supprimé : les mesures d'utilisation sur un environnement encore peu sollicité ne justifient pas une suppression automatique.
- L'audit santé Supabase ne remonte aucun finding.

### Vérifications du code et écarts à suivre
- Une incohérence a été corrigée après audit : le worker DERIV et le worker QUANT marquaient auparavant le moteur dégradé dès qu'une tâche isolée échouait, alors que le run et le watchdog utilisent un seuil de 10 %. Un helper commun `getMarketScanHealth` et quatre cas de test (0 %, 8 %, 10 %, 0/0 tâches) alignent maintenant les états. CI du commit `d5c12a5961123b3762a2d27f258261206033d7d4` : 162 tests moteur réussis, 16 tests Python réussis, vérification Deno réussie, build Next.js réussi.

- Les routes portefeuille et conversion FX utilisent les cookies HttpOnly, rafraîchissent la session Supabase, limitent les moteurs à DERIV/QUANT_1 et les devises à XOF/EUR/USD ; la conversion USD/EUR est obtenue à la demande auprès de Frankfurter, avec parité XOF/EUR 655,957.
- Les Edge Functions configurées avec `verify_jwt=false` doivent toutes conserver une authentification interne stricte par secret worker, sauf restauration qui exige son secret de confirmation distinct. Cette propriété doit être couverte par les tests de sécurité et vérifiée après déploiement.
- Le watchdog, Telegram et backup/restore ont été lus directement. Le restore refuse toute requête sans `TRADING_RESTORE_CONFIRMATION_SECRET`, vérifie le manifeste et le SHA-256, et propose un dry-run avant fusion idempotente.
- La migration de sécurité 17400 révoque l'accès direct aux tables privées, limite les signaux publics aux signaux confirmés non expirés et rend les RPC de portefeuille/historique invoker ; la migration 12400 révoque les RPC internes de recherche. La migration 17600 expose l'état moteur uniquement à l'utilisateur authentifié propriétaire.
- Aucun défaut de code additionnel n'a été confirmé assez précisément pendant cette passe pour justifier une modification fonctionnelle risquée. Les points d'environnement live ci-dessus restent des écarts de release, pas des correctifs à appliquer hors fenêtre autorisée.

### Traçabilité de la source de vérité
- Le fichier source intégral du cahier des charges en 11 phases annoncé dans la demande n'a pas été retrouvé parmi les fichiers de conversation ni dans les documents de bibliothèque accessibles lors de cette passe. Le suivi existant et la documentation `docs/deriv-quant-autonomy-release.md` servent de référentiel de travail provisoire, sans prétendre remplacer le cahier des charges original.


### Contrôle complémentaire sauvegarde/restauration — 2026-12-30
- Revue du validateur de manifeste : il acceptait auparavant un manifeste dont la date de rétention était déjà dépassée, tant que le format et le SHA-256 étaient valides. Le restore pouvait donc tenter de restaurer une sauvegarde expirée si son objet Storage et son manifeste secondaire subsistaient.
- Correction dans `supabase/functions/_shared/backup.ts` : un manifeste est maintenant refusé si sa date de création est située à plus de cinq minutes dans le futur, si sa rétention est expirée ou si la rétention ne dépasse pas la date de création.
- Tests négatifs ajoutés dans `tests/backup.test.ts` pour les deux cas.
- Commits de correction : `4e2d9554d58c2f359173111eac6838f6d5d66375` et `99d7ca48a559fc96612a471b4fef8f465c2e0995`.
- Vérification GitHub Actions : aucun workflow run n'est retourné pour ces deux SHA ; ne pas compter ces nouveaux tests comme exécutés tant qu'une CI correspondante n'a pas réussi.


## Audit direct de reprise — 2027-01-01 (lecture réelle des services)

### Référentiel GitHub / CI
- PR #65 relue directement : ouverte, non fusionnée, mergeable, base `main`, head `release/autonomy-complete`, HEAD observé `12888f211c6e133f00919fdde50e189e73b18a24`, 336 commits et 82 fichiers modifiés.
- CI GitHub Actions sur ce HEAD : run `52756460195`, workflow `CI`, état `completed`, conclusion `success`. Cela valide uniquement les étapes effectivement incluses dans ce workflow ; ce n'est pas une preuve de fonctionnement live ni des intégrations externes.
- Lecture des fichiers de branche : le pipeline type-check les 11 fonctions Edge déclarées et exécute `npm test`, les tests Python du collecteur et `next build`. Le clone Git distant depuis l'environnement d'exécution n'a pas pu être réalisé (résolution DNS GitHub indisponible) ; aucun test local supplémentaire n'est donc déclaré.

### Supabase live — projet `dzpikhxicqzbdkqfuamw`
- Projet `ACTIVE_HEALTHY`, PostgreSQL 17.12.0.012.
- Historique de migrations appliquées observé : dernier élément `20261229205354`. Les migrations de la branche datées du 30/12, jusqu'à `20261230178000`, ne sont pas appliquées sur cette base.
- Schéma live : 16 tables publiques listées. `deriv_market_candles` contient environ 596 419 lignes ; dernier candle observé à 2027-01-01 12:00 UTC. 695 scans sont enregistrés, mais le dernier scan marqué completed date du 2026-12-29 02:11 UTC.
- État des moteurs au contrôle 2027-01-01 12:06 UTC : DERIV `degraded`, erreur « 55 tâches en échec » ; QUANT_1 `degraded`, erreur « 15 tâches en échec ». Les deux restent activés, mais `live_orders=false`, `paper_required=true`, `automatic_promotion=false`.
- Cinq fonctions Edge seulement sont déployées/actives : `scheduled-market-scan` v11, `quant-autonomous-research` v9, `autonomous-strategy-discovery` v2, `autonomous-strategy-validation` v10 et `virtual-portfolio-monitor` v3. Watchdog, dispatcher Telegram, résumé Telegram, laboratoire de variantes et backup/restore ne sont pas déployés sur le projet live.
- Cinq cron jobs actifs observés : scan DERIV toutes les 10 min, moniteur portefeuille chaque minute, recherche QUANT toutes les 15 min, discovery toutes les 30 min et validation toutes les 30 min. Aucun cron watchdog, Telegram ou sauvegarde n'est actif.
- Sécurité live : l'advisor Supabase signale 10 tables avec RLS activé mais sans politique ; 5 RPC SECURITY DEFINER accessibles à anon et authenticated ; la protection Auth contre les mots de passe compromis est désactivée. Les RPC concernés incluent notamment les helpers de scan/candidats, l'historique OHLC et le RPC portefeuille. La migration de durcissement présente dans la branche n'a pas été appliquée : il s'agit d'un bloqueur de sécurité réel, pas d'un simple avertissement de documentation.
- Le relevé de politiques confirme l'absence de politiques sur `autonomous_engine_state`, `autonomous_model_versions`, `autonomous_research_events`, `autonomous_research_runs`, `autonomous_strategies`, `autonomous_strategy_observations`, `autonomous_strategy_paper_trades`, `engine_confirmed_signals`, `quant1_research_candidates` et `virtual_portfolio_owners`. RLS activé sans politique bloque les accès ordinaires, mais les RPC SECURITY DEFINER exposés doivent être corrigés explicitement.
- Aucune migration ni modification de schéma n'a été appliquée pendant ce contrôle ; seules des lectures et les advisors ont été exécutés.

### Vercel live
- Projet `deriv-intelligence-trading` identifié. Dernier déploiement observé : Preview READY `dpl_Fya1YZQDcU2aywnCCYL1AhDe6dzb`, commit `7dcafbba3a0a98fa33bb1e7174f366f9342cea25`, branche `release/autonomy-complete`.
- Le HEAD de PR observé est `12888f211c6e133f00919fdde50e189e73b18a24`, différent du commit du dernier Preview ; le Preview READY ne prouve donc pas que le HEAD actuel est déployé/testé.
- Dernier déploiement production listé : `dpl_9muy39N1VNVyRAGUJCPYURQRS6xW`, READY, commit main `f7179069d59b7eee4398a73a6a2bbb81214cf585`. Aucun déploiement de production n'a été déclenché pendant cette mission.
- La protection SSO Vercel est activée pour les déploiements sauf domaines personnalisés ; le comportement d'accès public doit être vérifié avec le mode de protection réellement attendu.

### Décisions de reprise
- Les phases 1, 5, 6, 8 et 9 restent non terminées : les écarts live ci-dessus sont mesurés et bloquants.
- Ne pas appliquer les migrations, déployer les fonctions Edge ou modifier les secrets pendant la phase de préparation : ces actions changeraient l'environnement live avant l'autorisation de livraison.
- Ne pas activer l'auto-promotion, ne pas activer d'ordres réels et ne pas contourner les seuils de validation paper.
- Les tests de bout en bout sur la base live, l'envoi Telegram réel, la restauration, la charge, le contrôle visuel mobile et la validation authentifiée TradingView ne sont pas exécutés et ne doivent pas être déclarés réussis.
- Les éléments externes manquants sont listés dans « À ME FOURNIR » ; les identifiants/secrets doivent être ajoutés directement aux paramètres sécurisés de Supabase, jamais communiqués dans le chat.

## Prochaine action exacte
Auditer les 11 migrations de la branche non appliquées depuis `20261230120000` jusqu'à `20261230178000` (ordre, dépendances, idempotence et cohérence avec le schéma live), puis confronter chaque fonction Edge de la branche à son code déployé et à ses logs ; maintenir strictement l'interdiction de migration live, merge et déploiement production avant autorisation.


### Complément de diagnostic runtime — 2027-01-01 12:10 UTC
- Les réponses `pg_net` des dernières 24 h comptent 432 réponses HTTP 200 et 12 réponses 546. Les 546 portent explicitement `WORKER_RESOURCE_LIMIT` / « Function failed due to not having enough compute resources ». Il s'agit d'échecs réels du runtime, malgré les réponses 200 d'autres appels planifiés.
- Le dernier échantillon QUANT (12:00 UTC) est `partial`, 25 marchés traités sur 30, 15/90 tâches en échec. Les cinq erreurs visibles sont les marchés WLD (WLDUSD, WLDXAU, WLDAUD, WLDEUR, WLDGBP) fermés jusqu'au 2027-01-04 ; les appels d'historique ont réussi 75/75. Le cycle de 11:45 UTC a réussi 90/90 tâches. Il faut distinguer une fermeture annoncée par Deriv d'une panne de données et ne pas dégrader un moteur sur cette seule cause.
- Le relevé des logs Edge via la source initialement interrogée ne retourne aucune ligne, donc les 12 erreurs 546 sont prouvées par les réponses `net._http_response`, mais pas attribuées de façon certaine à une fonction dans ce relevé. Ne pas affirmer que toutes concernent la validation sans corrélation de l'exécution ID.
- La fonction live `autonomous-strategy-validation` est toujours v10. Son code déployé traite encore des candidats et séries OHLC avec une logique plus ancienne ; le pipeline CI vert sur la branche ne met pas à jour cette fonction live.
- La réponse HTTP 200 des jobs pg_net ne constitue pas à elle seule une preuve de succès métier : les états de recherche et les tables d'état moteur restent la source de vérification.



### Vérification des logs Edge et limites de calcul — 2027-01-01
- Le relevé détaillé des logs runtime confirme l'activité effective du moniteur de portefeuille à 12:07 UTC : démarrage de la fonction v3, lecture des positions ouvertes, appel RPC d'allocation et vérification du secret worker. Cela prouve l'exécution de ce worker à cet instant, mais pas le succès des autres fonctions.
- Les 12 réponses 546 répertoriées dans `net._http_response` portent `WORKER_RESOURCE_LIMIT`. Le code HTTP 200 observé sur les requêtes internes de portefeuille ne doit pas être confondu avec la réussite des cycles de recherche ou de validation.
- L'exécution QUANT à 11:45 UTC est complète (90/90), celle de 12:00 UTC partielle (15 tâches sur 90) avec les cinq marchés WLD fermés ; les deux états coexistent dans les journaux et confirment que le diagnostic doit être fait par cycle et par motif, pas seulement par statut global.
- La dernière mise à jour documentaire de cette passe a créé le commit `00f0d2f1b4a9f12e25986d54d2a3ce280d54272d` sur la branche de préparation. Aucun run CI n'est retourné pour ce commit au moment du contrôle ; la réussite CI `52756460195` concerne le HEAD précédent et ne couvre pas les deux ajouts documentaires.

## Prochaine action exacte (reprise)
Relire intégralement et statiquement les migrations `20261230120000` à `20261230178000` ainsi que leurs dépendances avec les migrations live, puis vérifier les sources des fonctions Edge de la branche contre les versions déployées ; ensuite corriger les problèmes de code uniquement sur `release/autonomy-complete`, relancer CI sur le HEAD final, et ne jamais appliquer de migration, fusionner ou déployer en production avant autorisation explicite.
