# Redirection de studio.rayro.moe

Le 22 décembre 2026, le projet Cloudflare Pages **rayrostudio** a été basculé vers la redirection temporaire de `scripts/legacy-pages/`. Le Worker **rayro-atelier** héberge l’application et ses données séparément.

| Repère | Version |
| --- | --- |
| Dernière version V2 sur GitHub | [rayro-v2-avant-refonte-20261222](https://github.com/DevRayro/RayroStudio/tree/rayro-v2-avant-refonte-20261222) |
| Ancienne production Pages | `38f683cc` |
| Prévisualisation de la redirection | `337e6c3e` |
| Redirection en production | `ff614375` |
| Prévisualisation du retour vidéo | `4581dfeb` |
| Retour vidéo en production | `5e4dc957` |

## Revenir à la version précédente

Dans Cloudflare, ouvrir **Workers & Pages → rayrostudio → Deployments**. Dans le menu du déploiement de production `38f683cc`, choisir **Rollback to this deployment** et confirmer. La version V2 utilise son ancien fonctionnement, extension comprise. Pour rétablir la redirection, refaire la manipulation avec `ff614375`. Voir la [procédure Cloudflare](https://developers.cloudflare.com/pages/configuration/rollbacks/).

La bascule concerne le point d’entrée historique. Elle ne modifie ni les données privées de Rayro, ni la place Roblox, ni Git. Le [lien direct](https://rayro-atelier.rayanchikh91.workers.dev) reste utilisable. Les données saisies dans les deux versions sont indépendantes.

Pour rétablir aussi les sources V2 sur GitHub si nécessaire, créer une branche depuis la dernière version de `main`, puis restaurer l’arbre du tag dans un nouveau commit. Vérifier les fichiers avant de pousser. Conserver l’historique et les copies privées.

```sh
git fetch origin --tags
git switch -c restauration-v2 origin/main
git restore --source rayro-v2-avant-refonte-20261222 --staged --worktree -- .
git diff --cached --stat
git commit -m "Rétablir les fichiers de la V2"
```

## Vérifier ou redéployer la redirection

`npx vitest run tests/legacy.test.mjs` contrôle les règles de redirection en isolation. La production renvoie un 302 sans mise en cache sur les pages, un 410 pour les anciennes API et les fichiers retirés. Les paramètres de recherche sont supprimés. Les fragments `#video`, `#ugc` et `#sales` des anciens favoris sont gérés par le navigateur.

La seule exception pour OAuth est `GET https://studio.rayro.moe/video/authorize`. Le relais transfère uniquement l’état et le code à usage unique vers le fragment de l’adresse fixe de Rayro. L’éditeur efface ce fragment avant l’échange serveur. Les déploiements de prévisualisation refusent le retour OAuth. Le chemin `/video-access.html` ouvre la politique d’accès vidéo.

Pour une nouvelle mise en ligne, créer un ZIP contenant uniquement `index.html` et `_worker.js` à la racine depuis le dossier `scripts/legacy-pages/`. Vérifier une prévisualisation Pages avant de charger le même ZIP en production. Le dossier `dist` de la nouvelle application est déployé indépendamment avec `npm run deploy`.
