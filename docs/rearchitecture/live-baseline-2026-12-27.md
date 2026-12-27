# Baseline Supabase réel — 27 décembre 2026

> Instantané obtenu par lecture du projet Supabase connecté. Il décrit la base réelle à cette date ; il ne constitue pas une migration et ne doit pas être rejoué comme un script.

## Projet

- Projet : `deriv-intelligence`
- Référence : `dzpikhxicqzbdkqfuamw`
- Région : `eu-west-3` (Paris)
- Statut : `ACTIVE_HEALTHY`
- PostgreSQL : 17.12
- Schémas applicatifs inspectés : `public`

## Tables et volumes observés

| Table | Lignes | RLS |
|---|---:|---|
| `deriv_worker_state` | 1 | Activé |
| `deriv_market_candles` | 116 438 | Activé |
| `deriv_scan_runs` | 39 | Activé |
| `deriv_strategy_candidates` | 933 | Activé |

Les quatre tables exposées dans le schéma public ont une politique d'écriture réservée à `service_role`. Aucune politique d'écriture publique n'a été observée.

### Contraintes et index importants

- Bougies : contrainte unique `(symbol, timeframe, candle_at)`, index de recherche `(symbol, timeframe, candle_at DESC)`.
- Candidats : contrainte unique `(scan_id, symbol, timeframe, strategy, candle_at)`, clé étrangère vers le run de scan avec suppression en cascade.
- Worker : table singleton avec `id = 1`.
- Les tables ont leurs clés primaires.

### Profondeur des bougies

20 symboles sont présents sur les cinq unités de temps. Les comptes par symbole sont très homogènes :

| Unité | Bougies par symbole observées | Profondeur approximative |
|---|---:|---:|
| M1 | 2 148–2 149 | 1,5 jour |
| M15 | 2 009 | 20,9 jours |
| H1 | 1 001 | 41,7 jours |
| H4 | 299 | 49,8 jours |
| D1 | 364 | 364 jours |

Dernières bougies observées dans l'audit : M1 22:39 UTC, M15 22:15 UTC, H1 21:00 UTC, H4 16:00 UTC et D1 26 décembre 00:00 UTC. Les nombres de lignes ne garantissent pas à eux seuls la continuité : la qualité et les trous doivent être vérifiés par série.

**Conséquence produit :** les données D1 sont plus profondes, mais l'historique M1 est encore très court. Aucun classement de stratégie ou conclusion de rentabilité ne doit être fondé sur ces volumes seuls.

## Migrations réellement appliquées

Le projet retourne 11 migrations appliquées :

| Version | Nom |
|---|---|
| 20261227161300 | create_private_market_history_and_scans |
| 20261227161310 | restrict_private_tables_to_service_role |
| 20261227161403 | add_scheduled_worker_control |
| 20261227161432 | enable_scheduled_scan_extensions |
| 20261227161556 | server_worker_storage_and_rls |
| 20261227161605 | atomic_worker_lock |
| 20261227161729 | worker_secret_verification_rpc |
| 20261227161840 | schedule_automatic_market_scans_every_10_minutes |
| 20261227161906 | public_read_api_for_latest_scan_and_candidates |
| 20261227181707 | harden_definer_rpc_search_path |
| 20261227201545 | add_public_market_history_rpc |

Le dépôt Git ne contient actuellement que le fichier de migration correspondant à la dernière ligne. Les dix premières migrations doivent être récupérées/reconstituées et comparées à la structure réelle avant d'envisager une évolution du schéma. Ne jamais lancer un reset ou une reconstruction à partir du seul historique Git actuel.

## Fonctions et API de lecture

Les RPC publiques observées sont :
- `get_latest_deriv_scan()` ;
- `get_latest_deriv_candidates(row_limit)`, limitée à 200 lignes et au dernier scan ;
- `get_deriv_market_history(market_symbol, market_timeframe, row_limit)`, limitée aux cinq unités et à 5 000 lignes, avec retour chronologique.

Ces fonctions sont `SECURITY DEFINER`, définissent un `search_path` vide et sont intentionnellement lisibles par les rôles `anon` et `authenticated`. L'advisor Supabase signale trois avertissements pour l'exécution publique de fonctions SECURITY DEFINER. Ce n'est pas une autorisation de les laisser sans revue : la refonte doit vérifier leur surface de données, préférer `SECURITY INVOKER` lorsque possible et ne retirer aucun droit avant d'avoir migré les appels du frontend.

## Worker planifié

- Edge Function : `scheduled-market-scan`
- Version observée : 8
- Statut : ACTIVE
- Vérification JWT : désactivée sur la fonction, qui vérifie son propre secret serveur via le mécanisme Vault/RPC.
- Cron : `deriv-intelligence-automatic-scan`
- Fréquence : toutes les 10 minutes
- Cron actif : oui
- Les huit dernières invocations consultées ont le statut `succeeded`.

Dernier run applicatif observé :
- démarré : 22:40:01 UTC ;
- terminé : 22:41:13 UTC ;
- état : completed ;
- marchés : 20/20 ;
- évaluations : 500/500 ;
- requêtes historiques : 100/100 ;
- requêtes de ticks : 20/20 ;
- tâches échouées : 0 ;
- candidats enregistrés : 5 ;
- 20 lignes de bordure D1 ignorées selon les métadonnées du worker.

Les candidats restent `CANDIDATE_ONLY`. Un scan sans erreur confirme l'exécution du pipeline, pas la validité statistique des stratégies.

## Décisions de refonte issues de cet audit

1. Préserver les quatre tables et leurs données.
2. Reconstituer l'historique complet des migrations et l'intégrer au dépôt avec une procédure contrôlée.
3. Conserver l'idempotence des bougies et des candidats.
4. Versionner les scans, stratégies et expériences.
5. Réduire la dépendance du frontend aux RPC SECURITY DEFINER publiques.
6. Séparer le journal durable des résultats de scan.
7. Mesurer la qualité par symbole/unité et augmenter la profondeur M1/M15 avant toute comparaison statistique sérieuse.
8. Garder le cron et le worker actuels inchangés pendant la phase de conception et de migration.
