# Journal de refonte — Deriv Intelligence

## 2026-12-27 — Lot initial

Branche : `rebuild/architecture-v1`  
PR : https://github.com/ahouanlononespoir3-art/Trading/pull/36  
Statut : PR brouillon, non fusionné. Aucun déploiement.

### Réalisé

- Audit statique du monolithe frontend, des règles, du worker, du collecteur et de la reproductibilité Supabase.
- Architecture cible et ADR-001.
- Contrats de données de marché indépendants du framework :
  - timeframes canoniques M1/M15/H1/H4/D1 ;
  - bougies OHLC, cotations, instruments et états de données.
- Inspection déterministe des séries OHLC :
  - alignement des timestamps ;
  - cohérence OHLC ;
  - doublons et désordre ;
  - trous de données ;
  - bougies non clôturées ;
  - profondeur minimale.
- Normalisation du catalogue Deriv :
  - lecture des lignes réelles `active_symbols` ;
  - déduplication des codes ;
  - séparation des indices synthétiques ;
  - correspondance exacte des alias ;
  - état explicite ambigu/manquant au lieu d'inventer un symbole.
- Registre descriptif des cinq stratégies implémentées, toutes classées **RESEARCH** ; aucune n'est déclarée indépendamment validée.
- Contrat de cycle de vie des candidats avec transitions autorisées, chronologie monotone et états terminaux immuables.
- Tests unitaires ajoutés au script CI existant.

### À vérifier dans le CI de la tête actuelle

- Type-check Deno.
- Tests moteur, données, catalogue, registre de stratégies et cycle de vie.
- Tests Python du collecteur.
- Build Next.js.

Le succès d'un commit précédent ne valide pas automatiquement la tête actuelle. La fusion reste bloquée jusqu'au résultat du CI sur le dernier SHA.

### Non réalisé dans ce lot

- Le grand composant `app/page.tsx` n'est pas encore découpé.
- Le gestionnaire WebSocket n'est pas encore extrait.
- Le noyau de stratégie n'est pas encore partagé avec le worker.
- Le worker garde encore sa configuration et son orchestration actuelles.
- Les migrations Supabase historiques ne sont pas encore reconstituées.
- Les nouvelles routes et le nouveau design ne sont pas encore construits.
- Le module portefeuille du PR #35 n'est pas encore intégré.
- Aucun test navigateur E2E n'a été ajouté.

### Garde-fous

La production reste sur son déploiement précédent. Ne pas fusionner ce PR ou lancer un déploiement de production simplement parce que le premier lot de contrats est prêt. Continuer la refonte par lots vérifiables, préserver les données existantes et basculer seulement après validation de bout en bout.


## 2026-12-27 — Interface parallèle et catalogue dynamique

- Nouvelle interface responsive ajoutée sous /workspace, sans remplacer la page de production.
- Shell desktop/mobile avec navigation par domaine.
- Dashboard serveur branché en lecture seule sur les RPC publiques Supabase : état du dernier scan et candidats récents.
- Tableau des candidats avec marché, unité, stratégie, direction, entrée, stop, cible et heure UTC.
- Catalogue d'indices synthétiques Deriv construit à partir de active_symbols : recherche, familles, favoris locaux et état de suspension fourni par la source.
- Les pages Stratégies et Données montrent les informations réelles disponibles ; les autres modules non migrés sont clairement signalés comme en construction.
- Aucun cours fictif, aucun faux agent IA et aucune action d'ordre n'ont été ajoutés.

### CI vérifié sur la tête 7ecc02cc5f43c4b111d08b0d80699586d9954dbd

- Type-check Deno : réussi.
- Tests moteur, données, catalogue, registre de stratégies et cycle de vie : réussis.
- Tests Python du collecteur : réussis.
- Build Next.js : réussi.

Ce CI valide les tests automatisés et la compilation. Il ne remplace pas encore les tests visuels navigateur ni les vérifications live des modules qui restent à migrer.

### État restant

- Le monolithe app/page.tsx reste intact et sert encore l'accueil historique ; la nouvelle interface est parallèle sous /workspace.
- Le flux live et les graphiques ne sont pas encore intégrés au nouveau poste de marché.
- Le Laboratoire, le portefeuille et le journal durable ne sont pas encore migrés dans les nouvelles routes.
- Les migrations historiques Supabase restent à reconstituer dans Git.
- Aucun déploiement de production n'a été déclenché.
