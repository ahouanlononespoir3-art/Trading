# QUANT 1 — recherche autonome serveur

Le worker `quant-autonomous-research` s'exécute côté serveur via Supabase Cron toutes les 15 minutes, sans dépendre d'un onglet ouvert.

## Périmètre d'une exécution
- Lit le catalogue Deriv public et construit dynamiquement l'univers d'indices synthétiques actifs.
- Analyse jusqu'à 30 marchés par cycle, sur M15, H1 et H4.
- Fait tourner un curseur persistant dans `autonomous_engine_state.settings.quant1_market_cursor` afin que les catalogues de plus de 30 marchés soient parcourus au fil des cycles.
- Vérifie la fraîcheur du tick, la clôture des bougies, la continuité de la série et les niveaux de prix.
- Conserve jusqu'à 30 exemples de tâches échouées (marché, timeframe et message Deriv) dans les métadonnées du cycle pour diagnostiquer les exécutions partielles.
- Recherche des configurations EMA20/EMA50, momentum ATR et RSI.
- Enregistre les candidats dans `quant1_research_candidates`, dans l'espace QUANT 1 exclusivement.

## Gouvernance et limites
Les candidats sont toujours `RESEARCH_ONLY`. Ils ne sont ni des signaux confirmés, ni des ordres, ni des positions. Le worker ne promeut pas une stratégie à partir d'un simple signal technique. Les seuils de découverte, validation, holdout, walk-forward et paper trading de 14 jours doivent être satisfaits par des résultats mesurés avant activation.

## Portefeuille virtuel
Le moniteur appelle `allocate_confirmed_virtual_signals` pour chaque moteur. Seuls les enregistrements préalablement insérés par un worker de gouvernance de confiance dans `engine_confirmed_signals` sont admissibles. La taille est calculée à partir d'un budget de risque de 0,5 % de l'equity, plafonné à 2 % de risque ouvert total. Les quantités sont des unités virtuelles normalisées (`point_value = 1`), pas des tailles de contrats Deriv. Les allocations sont idempotentes et isolées par moteur.

Aucun ordre réel n'est transmis.
