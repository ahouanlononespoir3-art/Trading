# Deriv Intelligence

Application personnelle d'analyse des indices synthétiques Deriv.

## Stack
- Next.js 15 / React 19 / TypeScript
- Flux public Deriv WebSocket (catalogue et ticks)
- Déploiement Vercel

## Démarrage
```bash
npm install
npm run dev
```

Saisir un App ID Deriv dans l'interface pour établir la connexion publique en lecture seule. Aucun ordre de trading n'est envoyé.

## État
Le tableau de bord et la connexion de marché sont une première base fonctionnelle. Les stratégies, backtests, stockage historique et signaux restent à implémenter et valider. Aucun résultat de trading fictif n'est présenté.
