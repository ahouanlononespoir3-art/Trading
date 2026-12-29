# Surveillance des portefeuilles virtuels

## Fonctionnement

- La fonction Supabase `virtual-portfolio-monitor` est exécutée côté serveur.
- Le cron Supabase l'appelle chaque minute avec le secret existant `deriv_worker_secret`, lu depuis Vault. Le secret n'est jamais exposé au navigateur.
- La fonction ne lit que les positions `OPEN` de `virtual_positions`.
- Les ticks Deriv sont vérifiés (prix positif, horodatage entier, fraîcheur maximale de 15 secondes).
- Les cours sont demandés par lots parallèles afin de limiter la durée d'exécution.
- Les P/L flottants sont actualisés à partir du dernier tick exploitable.
- Un TP ou SL touché ferme la position via `close_virtual_position`, qui met à jour la position et le P/L réalisé dans une seule transaction.
- Aucune commande d'achat ou de vente réelle n'est transmise à Deriv.

## Sécurité et idempotence

- Chaque appel doit présenter le secret de worker validé par `verify_deriv_worker_secret`.
- Les positions sont isolées par `engine_id` (`DERIV` ou `QUANT_1`).
- La RPC ne ferme qu'une position encore `OPEN`; une seconde tentative ne modifie pas le P/L.
- Si le cours est absent ou périmé, la position reste ouverte et n'est pas marquée artificiellement.
- Le moniteur ne crée aucune position et ne promeut aucun candidat.

## Limite fonctionnelle actuelle

Le scanner DERIV existant stocke ses résultats en `CANDIDATE_ONLY`. La promotion automatique vers un signal confirmé et la création d'une position virtuelle avec une allocation de taille fournie par un gestionnaire de risque ne sont pas encore reliées. En conséquence, le portefeuille peut rester vide même si des candidats sont enregistrés. Il ne faut pas modifier manuellement leur statut pour contourner les validations.

Les portefeuilles sont initialisés avec un capital de référence de 1 000 USD. Ce montant est un paramètre initial de base de données, pas un capital confirmé par l'utilisateur. La conversion de devise exige un taux FX vérifié.
