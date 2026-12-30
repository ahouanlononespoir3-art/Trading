# Surveillance et allocation des portefeuilles virtuels

## Exécution en arrière-plan
- Supabase Cron exécute `virtual-portfolio-monitor` chaque minute, navigateur fermé ou non.
- Le secret worker est lu dans Supabase Vault et n'est jamais envoyé au navigateur.
- Le moniteur traite DERIV et QUANT 1 séparément, valide les ticks Deriv (positifs, récents de 15 secondes maximum), actualise les P/L flottants et ferme les positions TP/SL par RPC atomique.
- Un snapshot d'equity, de peak equity, de drawdown, de risque ouvert et de nombre de positions est enregistré pour chaque moteur.
- Les snapshots périmés (plus de cinq minutes) bloquent les nouvelles allocations.
- Les ouvertures, clôtures, incidents et rétablissements alimentent l'outbox Telegram. Les envois sont idempotents et réessayés avec un nombre d'essais borné.

## Allocation adaptative par moteur
- Un signal doit être confirmé et inscrit dans `engine_confirmed_signals` par la gouvernance.
- `allocate_confirmed_virtual_signals` vérifie de nouveau que la version de stratégie est active et que son paper trading possède au moins 30 trades, une expectancy positive, un profit factor suffisant, une qualité de données propre et un stress de coûts virtuels validé.
- Chaque moteur possède son propre objet `autonomous_engine_state.settings.risk` : `max_risk_per_position_pct`, `max_aggregate_open_risk_pct` et `max_open_positions`. Les limites sont plafonnées côté serveur ; l'interface ne fixe pas la taille.
- Le budget est réduit par la qualité statistique de la stratégie et par le drawdown du portefeuille. À 10 % de drawdown observé, les nouvelles allocations sont bloquées. Le plafond global est vérifié avant chaque ouverture.
- Une seule position ouverte par marché et par moteur est autorisée ; le nombre total de positions est limité.
- Les signaux invalides, dupliqués ou refusés par le gestionnaire de risque sont explicitement marqués `SKIPPED_INVALID`, `SKIPPED_DUPLICATE` ou `SKIPPED_RISK`. Les signaux expirés ne sont pas ouverts.
- Le portefeuille est exprimé en unités virtuelles normalisées : `quantity × distance au stop × point_value = budget de risque`. Le `point_value` actuel est un multiplicateur de simulation, pas un contrat Deriv vérifié.

## Devises
- Les trois devises permises sont XOF, EUR et USD.
- Le changement de devise utilise un taux Frankfurter/ECB daté pour USD/EUR et la parité fixe de 655,957 XOF pour 1 EUR.
- La conversion est atomique et couvre capital initial, P/L, budgets de risque, point value, positions et snapshots d'equity. Le taux, sa source et sa date sont historisés.
- Un taux de plus de sept jours est refusé. Le taux de référence ne représente pas les frais ou spreads d'une banque.

## Limites honnêtes
Le modèle d'exécution est un stress virtuel conservateur à 0,20R, appliqué aux trades paper. Il ne constitue pas une mesure de slippage réel chez Deriv. Aucune taille de contrat ou valeur de point réelle n'est revendiquée. Aucun ordre réel n'est envoyé.
