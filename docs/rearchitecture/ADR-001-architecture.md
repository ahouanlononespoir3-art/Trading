# ADR-001 — Architecture cible de Deriv Intelligence

- **Statut :** proposé pour la refonte
- **Date :** 2026-12-27
- **Décision :** architecture modulaire Next.js + noyau TypeScript pur partagé + Supabase pour la persistance et les tâches planifiées.

## Contexte

Le prototype mélange actuellement interface, transport WebSocket, état, dessin de graphique, analyse et journal dans un unique composant client de grande taille. Le worker planifié et l'interface possèdent des chemins d'analyse séparés. Le schéma Supabase n'est pas entièrement reproductible depuis le dépôt.

## Décision

1. Découper l'interface par routes et domaines fonctionnels.
2. Isoler le transport Deriv dans un service dédié.
3. Déplacer les règles de marché dans un noyau TypeScript pur, sans dépendance au framework.
4. Faire importer le même noyau par Next.js et Supabase Edge Functions.
5. Garder Supabase comme source de vérité des scans, historiques normalisés, candidats et journaux durables.
6. Garder Vercel comme hébergement web ; aucun ordre Deriv n'est ajouté.
7. Migrer progressivement en parallèle de la production existante.

## Conséquences positives

- Moins de divergences entre analyse navigateur et analyse serveur.
- Tests unitaires déterministes et réutilisables.
- Frontend plus léger, routable, accessible et maintenable.
- Historique de signaux et expériences reproductibles.
- Déploiements plus sûrs grâce à une migration incrémentale.

## Coûts et risques

- Le découpage initial demande du travail et des tests de non-régression.
- Les imports TypeScript partagés doivent rester compatibles avec Deno et Node.
- La chaîne historique des migrations Supabase doit être reconstituée avant toute évolution du schéma.
- Les résultats historiques peuvent changer si le nouveau moteur corrige des erreurs ; les versions anciennes doivent rester identifiables.

## Alternatives écartées

- Réécrire entièrement le frontend et écraser la production en une seule opération : trop risqué pour les données et les parcours existants.
- Garder toute la logique dans `app/page.tsx` : augmente les couplages et rend les tests difficiles.
- Maintenir des règles distinctes dans le navigateur et le worker : risque de divergences non détectées.
- Ajouter maintenant du machine learning ou des « agents IA » : aucune base de données indépendante et protocole de validation suffisant n'a été démontré.
