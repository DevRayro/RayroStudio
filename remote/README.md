# Studio distant

## Depuis le téléphone

Dans **Atelier UGC → File d’envoi**, choisir un accessoire dont la préparation a été vérifiée. Toucher **Ouvrir ce masque dans Studio**, puis **Démarrer Studio**. Le bouton Studio distant en haut de page ouvre le modèle d’origine pour un essai. Ne pas soumettre le modèle de référence.

Une machine Windows neuve télécharge Roblox Studio et vérifie la signature de Roblox. Rayro attend jusqu’à six minutes qu’une machine soit disponible en Europe. Ce délai varie avec la capacité du service. Le compte à rebours de 12 minutes démarre lorsque Windows démarre et comprend l’installation. L’horloge du serveur fait foi. Pendant la réservation, **Arrêter la session** annule la demande. Si le réseau se coupe, revenir sur le même navigateur et ouvrir Studio distant. Toute session active est attachée à l’appareil qui l’a lancée.

On peut réunir jusqu’à six masques prêts dans la même session en cochant **Autres masques à ouvrir** avant le démarrage. Deux copies avec le même maillage et la même texture ne peuvent pas figurer dans cette sélection. L’essai du modèle de référence reste isolé et son plugin ne propose pas de bouton d’envoi.

Écarter deux doigts sur la fenêtre pour l’agrandir jusqu’à cinq fois. Glisser pour déplacer la vue et toucher le pourcentage pour revenir à la vue complète. Ces gestes restent sur le téléphone. Un appui bref transmet un clic, un appui long affiche le menu contextuel. Les flèches de la barre d’outils font défiler la zone Windows située au centre de la vue. La barre d’outils défile horizontalement sur les petits écrans.

**Cadrer** rapproche la boîte de dialogue active lorsqu’elle est plus petite que l’écran. Le geste reste local. La machine attribue un nouveau numéro à la vue lorsque la fenêtre active change, se déplace ou change de taille. Elle refuse les clics et les touches destinés à une ancienne fenêtre. Attendre la nouvelle image avant de réessayer.

1. Essayer la [connexion rapide Roblox](https://en.help.roblox.com/hc/en-us/articles/360056582012-Quick-Login) en utilisant le code dans l’application Roblox déjà connectée. Ne jamais communiquer le code à un tiers. Roblox demande que les deux appareils soient proches.
2. En voyage, si cette méthode échoue, toucher **Sign in** dans Studio puis **Afficher Edge**. Vérifier le domaine Roblox dans la barre d’adresse. Utiliser **Email Me a One-Time Code** si le compte y est éligible. Le bouton **Clavier Windows** ouvre le clavier visuel de Microsoft. Entrer le code directement dans la fenêtre officielle. Ne pas l’envoyer dans le chat. La vue Edge se referme au bout de quatre minutes et peut être réactivée.
3. Revenir à Studio. Si nécessaire, toucher **Rouvrir le masque**. Studio charge une copie locale du fichier Roblox vérifié dans un espace de travail vide. Le modèle garde le nom, l’attache du visage et les propriétés de miniature. Les copies sauvegardées dans la place d’origine restent dans Roblox. En secours, **Insert from File** dans Workspace permet de sélectionner **Documents → Masque.rbxm**.
4. Dans le panneau flottant **Rayro**, choisir le masque, vérifier son nom et son aperçu puis toucher **Ouvrir l’envoi**. Si le panneau est fermé, essayer **Plugins → Panneau**. La barre d’outils permet aussi de sélectionner le masque puis de choisir **Envoi**. L’autre chemin est un clic droit sur l’accessoire dans Explorer puis **Save to Roblox**. Sur un écran tactile, sélectionner Clic droit puis toucher l’accessoire. Utiliser **Avatar Asset → Face Accessory**. Vérifier le groupe, la miniature, les éventuels frais et le contenu avant de confirmer l’[envoi officiel](https://create.roblox.com/docs/marketplace/publish-to-marketplace).
5. Relever l’ID si disponible. **Terminer** détruit la machine. La croix réduit la vue sans arrêter le décompte. L’identification automatique dans la file est indépendante de Windows. Si elle ne trouve pas la fiche, l’association manuelle reste disponible.

Pour une série, choisir l’un des numéros du panneau ou **Plugins → Masque 1 → Envoi** puis répéter avec les numéros suivants. Le téléphone reprend le numéro du panneau flottant lorsque Windows reconnaît son intitulé exact dans la fenêtre active de Studio. Sinon, dans **Texte à coller**, sélectionner le même numéro que dans Studio. Toucher le champ de destination dans la fenêtre Roblox puis le bouton Nom ou Description. Vérifier la concordance avec la vignette et le groupe à chaque envoi. Les fichiers de secours sont `Masque.rbxm`, `Masque-02.rbxm`, etc. La durée de 12 minutes est partagée entre tous les masques de la session.

## Confidentialité et durée

- Le serveur prépare les textures et les copies dans la place à l’échéance. Le téléphone et le Mac peuvent être éteints. L’envoi initial de chaque nouvel accessoire au Marketplace passe par la confirmation du créateur dans Studio.
- La machine démarre depuis une image Windows vierge à chaque lancement. Elle n’a aucun volume persistant, aucune clé Open Cloud et aucune identité Modal déléguée. L’accès passe par un [jeton de connexion Modal](https://modal.com/docs/guide/sandbox-networking) gardé chiffré côté serveur. Les trames ne sont pas conservées par Rayro. Le compte reste connecté dans la machine pendant la session. La fermeture et l’expiration détruisent le disque temporaire.
- L’accès à l’écran est réservé à la session Rayro d’origine. Un autre appareil authentifié peut révoquer cette session depuis Profils. Le code de contrôle ne contient aucune commande de paiement ou de publication.
- Les noms, descriptions et fichiers ne passent pas par la file des fonctions de contrôle de Modal. Une fois Windows attribué, le coordinateur récupère les seuls fichiers sélectionnés depuis l’origine Cloudflare définie au déploiement. L’autorisation expire au premier accusé de réception, à la fermeture ou après une courte fenêtre de reprise de 35 secondes à partir du premier téléchargement. Trois lectures au maximum. Le service vérifie l’appareil d’origine et la session à chaque accès. Windows ne reçoit aucun secret de transfert. La [politique de conservation de Modal](https://modal.com/docs/guide/security) s’applique aux commandes de démarrage et de connexion.
- Une seule machine à la fois, 264 minutes réservables par période glissante de 30 jours. Chaque démarrage réserve 12 minutes. Un arrêt confirmé restitue les minutes entières inutilisées, avec une minute minimum pour le lancement. Le calcul de Rayro exclut le temps passé en file quand le service confirme les [horaires de la machine](https://modal.com/docs/guide/sandbox-lifecycle). Ce plafond local réserve une marge. Les [tarifs Windows en bêta](https://modal.com/docs/guide/sandbox-windows) et le [coefficient régional](https://modal.com/docs/guide/region-selection) peuvent changer. Le solde réel de Modal et les autres usages du compte s’appliquent aussi. À 2 CPU et 6 Gio dans la région européenne, 12 minutes consomment environ 0,13 USD du crédit de calcul, hors fonction de contrôle et trafic. La limite du compte prévaut en cas d’épuisement.
- Si le service est indisponible, la préparation, les téléchargements privés et le reste de l’application demeurent utilisables. Il n’existe pas de session permanente à restaurer.

## Maintenance

L’application principale s’exécute dans Cloudflare Workers. L’application Modal `rayro-studio-control` reste déployée quand la CLI est déconnectée. Les conteneurs de contrôle peuvent revenir à zéro. La fonction de démarrage utilise les droits natifs de l’application Modal, jamais un jeton personnel transféré au navigateur.

Pour une **nouvelle installation uniquement**, sur le compte privé du propriétaire, vérifier le plafond de consommation Modal et s’authentifier avec les CLI officielles. À la racine du dépôt, après `npm ci`, utiliser Python 3.11 dans un environnement virtuel.

```sh
python -m pip install modal==1.7.1
python remote/deploy.py --init --origin https://application.compte.workers.dev
npm run deploy
```

Remplacer le domaine par celui du Worker. Le script configure uniquement le secret Modal `rayro-studio-access` et le secret Worker `STUDIO_REMOTE`. Le fichier local `private/bridge.json` est privé et exclu de Git. Ne pas le partager. Pour redéployer le code seul, utiliser `python remote/deploy.py` avec la configuration existante ou avec le libellé de l’application dans `RAYRO_LABEL` et le domaine dans `RAYRO_ORIGIN`. Lors de la première mise à jour d’un ancien déploiement, ajouter `--origin` et l’URL du Worker.

Pour arrêter la fonctionnalité, terminer d’abord toute session dans l’atelier, retirer le secret Worker `STUDIO_REMOTE`, puis arrêter l’application Modal. Les préparations dans la place, les ventes et les montages fonctionnent indépendamment de ce service.

La procédure de contrôle vérifie les signatures des requêtes, l’unicité des démarrages, la révocation des appareils et l’absence de clés côté client. Les tests de la file sont simulés avec Miniflare. L’essai réel du modèle vérifie l’installation de Studio sans envoyer l’accessoire au Marketplace.

Pour contrôler les fichiers générés et simuler une réservation lente ou annulée hors connexion, lancer `python3 -m unittest discover -s tests -p '*_test.py'` depuis la racine du dépôt. Si l’interpréteur Luau est présent dans le PATH ou fourni dans `LUAU_BIN`, ce test vérifie aussi la sélection et la barre d’outils sur une simulation du moteur.

Le test `tests/windows-panel.ps1` est destiné à une session Windows de test vide. Il compile le composant natif puis vérifie la reconnaissance des six intitulés sur des fenêtres de test. L’identification automatique dépend de l’exposition du panneau en tant que fenêtre Windows par la version de Studio. Le sélecteur manuel reste nécessaire pour un panneau ancré ou non reconnu.
