# Surveillance et allocation des portefeuilles virtuels

## Exécution en arrière-plan
- Supabase Cron exécute `virtual-portfolio-monitor` chaque minute, navigateur fermé ou non.
- Le secret de worker existant est lu dans Supabase Vault; il n'est pas envoyé au navigateur.
- Le moniteur lit les positions ouvertes des deux moteurs séparément.
- Les ticks Deriv doivent être positifs, récents (15 secondes maximum) et horodatés correctement.
- Les P/L flottants sont mis à jour à partir des cours réels.
- Une position qui atteint TP ou SL est clôturée par une RPC atomique; le P/L est enregistré une seule fois.

## Entrée automatique au portefeuille
- Un signal doit d'abord être confirmé par un worker de gouvernance et inscrit dans `engine_confirmed_signals`.
- `allocate_confirmed_virtual_signals` traite les signaux confirmés en attente et évite les doublons.
- Le budget par position est plafonné à 0,5 % de l'equity; le risque ouvert cumulé est plafonné à 2 %.
- La taille est exprimée en unités virtuelles normalisées: `quantity × distance au stop = budget de risque`, avec `point_value = 1`. Ce ne sont pas des tailles de contrat Deriv.
- Si le plafond de risque est atteint, le signal confirmé reste en attente jusqu'à ce qu'une allocation devienne possible. Les signaux expirés ne sont pas ouverts.
- DERIV et QUANT 1 ont des portefeuilles, des signaux et des plafonds séparés.

## Limites honnêtes
Le scanner DERIV actuel produit des candidats, pas des signaux confirmés. Le worker QUANT 1 produit des lignes `RESEARCH_ONLY`. Aucun de ces candidats n'est automatiquement promu. Le mécanisme de confirmation et d'allocation est prêt à recevoir un signal approuvé, mais le producteur de confirmation doit encore satisfaire les tests de découverte, validation, holdout, walk-forward et paper trading de 14 jours.

Aucun ordre réel n'est envoyé.
