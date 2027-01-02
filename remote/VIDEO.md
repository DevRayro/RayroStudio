# Exporter une vidéo en arrière-plan

Dans **Montage**, choisir **Exporter → En arrière-plan**. Sélectionner la résolution et la cadence, puis **Lancer le MP4**. Attendre de voir la vidéo dans la file. Le calcul se poursuit même si l’onglet se ferme. Le montage reste modifiable. L’export local est toujours disponible et ne consomme aucun crédit Modal.

## Récupérer le fichier

- Ouvrir **Montage → Mes exports** sous le même profil. Le MP4 est disponible pendant les 24 heures suivant la fin du calcul. Jusqu’à trois résultats par profil. Supprimer un résultat conserve le projet de montage.
- **Lire** vérifie la taille et la somme de contrôle du fichier. Sur un téléphone compatible, le bouton de partage apparaît ensuite. **Télécharger** permet aussi de récupérer la vidéo directement.
- Une réponse perdue après le lancement n’impose pas de recommencer le calcul. Rayro réutilise le numéro de la demande. Si la connexion revient, actualiser la liste avant de relancer.
- Le serveur produit du H.264 en 540p, 720p ou 1080p à 24, 30 ou 60 images par seconde, avec une piste AAC stéréo à 48 kHz si le montage a du son. Durée maximale de 90 secondes, 120 fichiers, 80 Mo d’entrées et 32 Mo pour le MP4. Les plans animés sont plus coûteux que les images fixes. Rayro propose un autre réglage quand le montage dépasse la capacité prévue. Le temps de calcul effectif varie avec la complexité des scènes et la disponibilité du service.
- Une vidéo à la fois pour l’ensemble de l’espace. Chaque envoi réserve 9 minutes sur un budget de 100 minutes par période glissante de 30 jours. Les minutes entières non consommées sont restituées à la confirmation de fin ou d’arrêt. Une minute minimum par lancement. Si le serveur perd le contact, il conserve la réservation. Le plafond de Studio distant est distinct. Les deux services utilisent le même crédit Modal, dont le solde fait foi.

## Accès et données

Cloudflare enregistre l’état de l’export avant le lancement. Un rappel du Durable Object relance les demandes non acquittées avec le même identifiant. Le point d’entrée Modal exige une signature HMAC, une date récente, un identifiant à usage unique et l’origine prévue. Le coordinateur reçoit une autorisation temporaire pour les seuls fichiers du montage. La session du navigateur, les clés Roblox et les ventes restent hors de ce circuit.

Les médias passent par l’[API du disque temporaire](https://modal.com/docs/guide/sandbox-files) d’une machine Linux lancée en Europe. Le calcul s’effectue dans une instance sans identité déléguée, sans volume persistant et [sans accès au réseau](https://modal.com/docs/guide/sandbox-networking). Le lecteur utilise le même moteur de rendu, les mêmes polices et le même mixage audio que l’éditeur. Seuls les fichiers répertoriés sont disponibles. Le coordinateur détruit la machine après récupération du résultat ou en cas d’arrêt. Une limite de 420 secondes s’applique aussi à la machine si le coordinateur s’interrompt.

Les fonctions de contrôle reçoivent uniquement des données de commande, dont un accès temporaire expirant au plus tard au bout de 9 minutes. Les politiques de [rétention de Modal](https://modal.com/docs/guide/security) s’appliquent aux requêtes et à leurs métadonnées. Le choix de la région de calcul ne garantit pas une résidence exclusive des données en Europe. Rayro retire l’autorisation à la fin, supprime la copie de travail et les blocs incomplets, et vérifie le MP4 reçu avant de le rendre accessible. Les projets et les médias enregistrés dans la bibliothèque conservent leur propre durée de vie.

## Déploiement facultatif

Avec Node 22, les dépendances du projet, Python 3.11 et les CLI Wrangler et Modal déjà connectés à tes espaces privés, depuis la racine du dépôt, remplacer le domaine par celui du Worker.

```sh
python -m pip install modal==1.7.1
python remote/deploy_movie.py --init --origin https://application.compte.workers.dev
npm run deploy
```

Le script compile le lecteur autonome dans `.wrangler/offline-player`. Il embarque ce répertoire et `movie_render.py` dans l’image de calcul. Il initialise un secret spécifique chez Modal et le secret `RENDER_SERVICE` du Worker. Aucune clé Roblox n’est nécessaire au déploiement. Le fichier privé `private/video.json` conserve le nom du service, son URL et l’origine après la configuration. En cas d’interruption pendant l’initialisation, ce fichier peut encore contenir la clé de signature. Le protéger et reprendre sans `--init`.

Après un changement du moteur de rendu, des polices ou des fonctions distantes, redéployer le lecteur et le site depuis la même révision.

```sh
python remote/deploy_movie.py
npm run deploy
```

Après vérification de l’URL, le script inscrit la version du lecteur dans `RENDER_PLAYER`. Tant que cette version est absente, l’éditeur dirige les montages qui utilisent les nouveaux fichiers 3D vers **This device**. Le serveur refuse ces mêmes montages avant de réserver du temps de rendu. Retirer `RENDER_PLAYER` en cas de retour à un ancien lecteur.

Désactiver les nouveaux lancements en retirant uniquement le secret `RENDER_SERVICE` une fois les calculs en cours terminés. Les vidéos déjà produites restent accessibles jusqu’à leur échéance. Studio distant conserve son propre secret.
