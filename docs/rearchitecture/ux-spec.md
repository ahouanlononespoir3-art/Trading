# Spécification UX — Deriv Intelligence v1

## Positionnement visuel

Un terminal d'analyse, pas un casino ni un tableau de pronostics.
- Interface française par défaut.
- Densité maîtrisée : beaucoup d'informations utiles, mais une hiérarchie visuelle stable.
- Palette sobre ardoise/noir, surfaces légèrement contrastées, accent turquoise discret.
- Vert/rouge réservés aux directions et résultats ; ambre pour les données retardées ; gris pour les états neutres.
- Chiffres alignés en tabulaire, prix et horaires lisibles, unités toujours visibles.
- Pas de pourcentages de confiance décoratifs, de badges partout, de cartes répétitives ou d'animations inutiles.

## Shell

### Ordinateur
- Sidebar fixe avec navigation principale et favoris de marchés.
- Topbar : connexion Deriv, heure locale/UTC, état des données, sélecteur d'indice et unité de temps.
- Zone de contenu avec largeur adaptée à chaque page.
- Panneau latéral contextuel seulement quand une sélection est active.

### Mobile
- Barre supérieure compacte : symbole, prix, état live.
- Navigation basse : Vue d'ensemble, Marchés, Signaux, Journal.
- « Plus » donne accès à Stratégies, Laboratoire, Portefeuille, Données et Paramètres.
- Les tables deviennent des lignes/cartes compactes ; aucun défilement horizontal de page.
- Graphique en plein espace disponible, commandes essentielles accessibles au pouce.
- Les panneaux secondaires se replient ; aucune modale géante pour les filtres courants.

## Écrans

### 1. Vue d'ensemble — /
Objectif : comprendre l'état du système en quelques secondes.
- État du flux Deriv et âge du dernier tick.
- Dernier scan serveur : heure, marchés traités, tâches échouées, durée.
- Résumé de couverture historique par unité de temps.
- Marchés favoris avec prix, variation récente et fraîcheur.
- Candidats récents clairement étiquetés « recherche / non validés ».
- Alertes de données : trous, historique insuffisant, scan en échec.
- Aucun classement « meilleur signal » tant que les stratégies n'ont pas de preuve indépendante.

### 2. Marchés — /markets
Objectif : parcourir tout le catalogue réel, sans liste fixe de 20 symboles.
- Catalogue découvert depuis Deriv active_symbols.
- Recherche par nom/code, filtres par famille et favoris.
- État ouvert/suspendu lorsque la source le fournit.
- Indicateur de disponibilité des ticks et de profondeur historique.
- Sélection d'un marché ouvre sa page de travail.

### 3. Poste de marché — /market/[symbol]
Objectif : analyser un indice sans quitter sa fiche.
- En-tête avec nom, symbole Deriv, prix, heure source, heure de réception et fraîcheur.
- Graphique principal en chandeliers.
- Sélecteur M1/M15/H1/H4/D1 et raccourcis de période.
- Superpositions distinctes : prix live, niveaux proposés, zones structurelles, dessins manuels.
- Légende obligatoire pour chaque annotation ; entrée, SL et TP restent visibles et différenciés.
- Panneau stratégies : résultat par stratégie, raison de déclenchement ou de rejet.
- Vue multi-timeframes qui montre les faits de chaque unité sans additionner artificiellement les scores.
- Bouton « Analyser ce marché » ; il indique l'heure, les unités et la fraîcheur des données utilisées.

### 4. Signaux — /signals
Objectif : suivre les candidats et leur cycle de vie.
- Filtres marché, stratégie, unité, direction, état et période.
- Colonnes : marché, unité, stratégie/version, direction, entrée, SL, TP, détecté à, expire à, qualité des données, état.
- Détail avec conditions satisfaites, conditions manquantes, invalidation et bougies de référence.
- Actions : ouvrir le graphique, commencer le suivi paper, annoter, archiver.
- Pas d'action d'achat/vente et aucun envoi d'ordre.

### 5. Stratégies — /strategies
Objectif : savoir exactement ce que le moteur fait.
- Registre versionné ; une fiche par stratégie réelle.
- Maturité visible : Brouillon, Recherche, Forward, Paper validée, Retirée.
- Règles, timeframes compatibles, régime attendu, données minimales et paramètres.
- Historique de versions et résultats de tests associés.
- Les stratégies non implémentées ne sont pas affichées comme agents.
- Aucune stratégie n'est présentée comme validée avant d'avoir atteint des critères documentés.

### 6. Laboratoire — /laboratory
Objectif : tester de façon reproductible.
- Paramètres : marché(s), unité(s), stratégie/version, dates, folds, warm-up, coûts et hypothèses de remplissage.
- Contrôle préalable de la qualité et de la profondeur des données.
- Rapport : nombre de candidats, décidés, ouverts, ambigus, expirés, win rate avec intervalle, expectancy, profit factor, net R, coûts et drawdown.
- Résultats par fold, marché, stratégie et régime.
- Identifiant de run, version du moteur et empreinte des données.
- Comparaison uniquement si les protocoles sont identiques.
- Résultats non concluants explicitement affichés comme tels.

### 7. Portefeuille — /portfolio
Objectif : tester les expositions simultanées.
- Une position active par indice par défaut.
- Limite globale simultanée et groupes de corrélation configurables.
- Risque par position et risque agrégé, avec unités R et hypothèses de capital séparées.
- Candidats acceptés et rejetés avec motif.
- Courbe d'equity simulée uniquement lorsque taille, capital et hypothèses sont définis.
- Aucune position réelle n'est ouverte.

### 8. Journal — /journal
Objectif : garder une trace durable et vérifiable.
- Événements de détection, suivi, invalidation et résolution.
- Notes et captures de contexte facultatives.
- Résultats non résolus conservés comme tels.
- Filtres temporels, marché, stratégie et état.
- Historique immuable des versions de stratégie associées.

### 9. Données — /data
Objectif : diagnostiquer la fiabilité des entrées.
- Connexion Deriv et état WebSocket.
- Dernier tick par marché.
- Profondeur et dernière bougie par timeframe.
- Trous, doublons, bougies ouvertes, timestamps invalides.
- Dernier scan et durée, nombre de marchés et tâches en échec.
- Statut Supabase, cron et Edge Function.
- Historique des incidents et événements de qualité.

### 10. Paramètres — /settings
- Préférences d'affichage, langue et fuseau horaire.
- Marchés favoris.
- Préférences de rafraîchissement et unités visibles.
- Hypothèses de coûts, de risque et limites du portefeuille paper.
- Paramètres personnels privés ; aucun secret Deriv n'est demandé pour la lecture publique.

## Accès et confidentialité

Mode par défaut : espace de recherche privé, sans inscription publique. Prévoir une authentification propriétaire/invitations avant de stocker des notes personnelles et des préférences côté serveur. Les données publiques de marché peuvent être servies par des RPC de lecture séparées, mais elles ne doivent jamais exposer les données privées du journal. Toute table contenant des données personnelles doit porter une politique RLS liée à son propriétaire.

## Graphique

Le graphique central doit être rendu dans l'application, pas dépendre d'une iframe externe pour les fonctions essentielles. Utiliser un adaptateur isolé autour d'une bibliothèque de chandeliers performante (candidat : Lightweight Charts), puis dessiner les zones et niveaux via une couche overlay distincte. Le choix final de bibliothèque est validé avec un prototype de charge et un test mobile.

Types d'annotations :
- prix live et dernière bougie clôturée ;
- entrée théorique, stop, cible(s) ;
- zones d'offre/demande ou structure si une règle explicite les produit ;
- dessin manuel de l'utilisateur ;
- annotations de données périmées ou trous.

Chaque annotation porte un identifiant, un type, une source (ENGINE, USER, DATA), une version et un état. Les dessins utilisateur ne sont jamais confondus avec les calculs de stratégie.

## États UX obligatoires

Chaque écran doit définir :
- chargement ;
- aucune donnée ;
- données partielles ;
- données périmées ;
- déconnecté ;
- erreur récupérable ;
- erreur bloquante ;
- données prêtes.

Les valeurs issues d'un scan ancien ne doivent jamais être affichées comme live. Un prix sans horodatage/fraîcheur n'est pas présenté comme cours actuel.
