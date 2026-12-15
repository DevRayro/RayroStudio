# Ventes de japannn

## Première utilisation

1. Ouvre **Ventes**. Dépose les fichiers de ventes mensuels du groupe 138785748. Tu peux sélectionner plusieurs CSV ou ZIP Roblox à la fois. Les exports répétés enrichissent le relevé existant.
2. Choisis une période ou un mois. Clique sur **Analyser** sous un article pour isoler sa courbe. Le tableau propose les articles, les lieux d’achat et les transactions. Le CSV exporté reprend la vue filtrée.
3. Pour ajouter les ventes récentes, ouvre **Accès et données** et télécharge l’extension. Décompresse le ZIP et, dans Chrome, ouvre `chrome://extensions`. Active le mode développeur puis charge le dossier qui contient `manifest.json`. En développement, tu peux choisir directement `src/sales/extension`.
4. Connecte-toi sur Roblox avec un compte habilité à consulter les revenus de japannn. Recharge RayroStudio et clique sur l’extension dans cet onglet. Le badge **ON** donne accès aux ventes et aux objets. Un deuxième clic coupe l’accès.
5. Clique sur **Actualiser**. En option, active l’actualisation toutes les cinq minutes dans **Accès et données**. Elle fonctionne lorsque la vue Ventes est ouverte et visible. Pour récupérer d’anciens mois absents, utilise **Compléter l’historique**. Une interruption conserve le curseur de reprise disponible.

Le flux de ventes récent peut omettre le prix brut, le type précis d’accessoire ou le lieu d’achat. Les relevés mensuels permettent de compléter ces champs. Les données en attente sont comprises dans les revenus affichés. Un jour sans ligne ne prouve pas l’absence de vente. Les dates et heures du tableau sont en UTC.

## Téléphone

Dans **Accès et données**, choisis une phrase secrète de 12 caractères ou plus, distincte du mot de passe du site. Conserve-la dans ton gestionnaire de mots de passe.

- Avec un stockage privé configuré, connecte-toi au studio puis clique sur **Fusionner le coffre** sur le premier appareil. Attends au moins une minute, ouvre le même site sur le téléphone, saisis la même phrase et clique à nouveau sur **Fusionner le coffre**. Renouvelle l’action sur chaque appareil pour propager les nouvelles ventes. Évite les écritures simultanées, le stockage KV peut présenter un retard entre régions.
- Sans serveur, choisis **Sauvegarder en fichier** puis transfère le fichier .rayro. Sur l’autre appareil, saisis la phrase et choisis **Importer un fichier .rayro**.

Le coffre chiffré est distinct pour chaque hébergement. Le site local et le site public ne partagent pas le même stockage. L’extension de bureau sert à récupérer les ventes Roblox. Le téléphone peut lire les données transférées et importer les relevés Roblox.

## Données et limites

- La base locale IndexedDB contient aussi les identifiants acheteurs, nécessaires au calcul des acheteurs distincts. Ils sont exclus du CSV d’analyse. Effacer les ventes locales laisse le coffre distant intact.
- La sauvegarde regroupe les ventes du navigateur, les compresse avec gzip si disponible puis les chiffre par AES-GCM. La clé est dérivée localement avec PBKDF2-SHA-256, 600 000 itérations et un sel aléatoire. Le serveur reçoit le coffre chiffré sur action explicite. Taille maximale de 18 Mio pour le coffre distant.
- L’extension utilise la session existante pour une requête directe vers Roblox. Elle ne demande pas l’autorisation Chrome d’accéder aux cookies. Elle s’active uniquement pour l’onglet autorisé sur `https://studio.rayro.moe`, `http://localhost:4173` ou `http://127.0.0.1:4173`.
- Chaque page de 100 ventes s’ajoute à l’historique local par transaction IndexedDB. Le chargement progressif respecte les réponses 429 et le délai Retry-After. Une actualisation ordinaire s’arrête à une page déjà présente. L’API Roblox est expérimentale et peut changer.
- Les CSV du groupe utilisent les colonnes Id, Date and Time, Asset Id et Revenue. Les ZIP à un seul CSV sont acceptés jusqu’à 64 Mio décompressés. Les rapports Roblox nommés pour un autre groupe sont refusés.

## Vérification

Depuis la racine du dépôt, lance `node --test src/sales/sales.test.mjs` avec Node 20 ou plus récent. Les tests emploient des données synthétiques.

[Relevés de ventes Roblox](https://create.roblox.com/docs/production/analytics/analytics-dashboard#sales-data) · [API de transactions de groupe](https://create.roblox.com/docs/cloud/reference/domains/economy) · [Catalog Avatar Creator, lieu 7041939546](https://www.roblox.com/games/7041939546/Catalog-Avatar-Creator)
