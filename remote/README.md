# Studio distant

## Depuis le téléphone

Dans **Atelier UGC → File d’envoi**, choisir un accessoire dont la préparation a été vérifiée. Toucher **Ouvrir ce masque dans Studio**, puis **Démarrer Studio**. Le bouton Studio distant en haut de page ouvre le modèle d’origine pour un essai. Ne pas soumettre le modèle de référence.

Studio est préinstallé dans une image Linux privée. Le bouton lance une session isolée en Europe et transfère en parallèle les masques choisis. Le démarrage prend quelques secondes lorsque la version est prête. Une mise à jour de Roblox ou un incident du fournisseur peut prolonger ce délai. L’atelier vérifie la version disponible en arrière-plan et indique les mises à jour en cours. Les préparations programmées continuent à fonctionner pendant ce temps.

La session dure au maximum 24 minutes, dans la limite du solde disponible. En cas de coupure, revenir sur le même navigateur et rouvrir **Studio distant**. Après trois minutes sans connexion à la vue, le service ferme Studio. **Terminer** permet de libérer la session immédiatement.

On peut réunir jusqu’à six masques prêts dans la même session en cochant **Autres masques à ouvrir** avant le démarrage. Deux copies avec le même maillage et la même texture ne peuvent pas figurer dans cette sélection. L’essai du modèle de référence reste isolé et son plugin ne propose pas de bouton d’envoi.

Écarter deux doigts sur la fenêtre pour l’agrandir jusqu’à cinq fois. Glisser pour déplacer la vue et toucher le pourcentage pour revenir à la vue complète. Ces gestes restent sur le téléphone. Un appui bref transmet un clic, un appui long affiche le menu contextuel. Les flèches de la barre d’outils font défiler la zone de Studio située au centre de la vue. La barre d’outils défile horizontalement sur les petits écrans.

**Cadrer** rapproche la boîte de dialogue active lorsqu’elle est plus petite que l’écran. Le geste reste local. Le service attribue un nouveau numéro à la vue lorsque la fenêtre active change, se déplace ou change de taille. Elle refuse les clics et les touches destinés à une ancienne fenêtre. Attendre la nouvelle image avant de réessayer.

1. Essayer la [connexion rapide Roblox](https://en.help.roblox.com/hc/en-us/articles/360056582012-Quick-Login) en utilisant le code dans l’application Roblox déjà connectée. Ne jamais communiquer le code à un tiers. Roblox demande que les deux appareils soient proches.
2. En voyage, si cette méthode échoue, toucher **Sign in** ou **Login via Browser** dans Studio puis **Afficher Firefox**. Vérifier le domaine Roblox dans la barre d’adresse. Utiliser **Email Me a One-Time Code** si le compte y est éligible. Le bouton **Clavier** ouvre le clavier visuel. Entrer le code directement dans la fenêtre officielle. Ne pas l’envoyer dans le chat. La vue Firefox se referme au bout de quatre minutes et peut être réactivée.
3. Revenir à Studio. Si nécessaire, toucher **Rouvrir le masque**. Studio charge une copie locale du fichier Roblox vérifié dans un espace de travail vide. Le modèle garde le nom, l’attache du visage et les propriétés de miniature. Les copies sauvegardées dans la place d’origine restent dans Roblox. En secours, **Insert from File** dans Workspace permet de sélectionner **Documents → Masque.rbxm**.
4. Dans le panneau flottant **Rayro**, choisir le masque, vérifier son nom et son aperçu puis toucher **Ouvrir l’envoi**. Si le panneau est fermé, essayer **Plugins → Panneau**. La barre d’outils permet aussi de sélectionner le masque puis de choisir **Envoi**. L’autre chemin est un clic droit sur l’accessoire dans Explorer puis **Save to Roblox**. Sur un écran tactile, sélectionner Clic droit puis toucher l’accessoire. Utiliser **Avatar Asset → Face Accessory**. Vérifier le groupe, la miniature, les éventuels frais et le contenu avant de confirmer l’[envoi officiel](https://create.roblox.com/docs/marketplace/publish-to-marketplace).
5. Relever l’ID si disponible. **Terminer** ferme la session. La croix réduit la vue sans arrêter le décompte. L’identification automatique dans la file fonctionne aussi après fermeture de Studio. Si elle ne trouve pas la fiche, l’association manuelle reste disponible.

Pour une série, choisir l’un des numéros du panneau ou **Plugins → Masque 1 → Envoi** puis répéter avec les numéros suivants. Le téléphone reprend le numéro du panneau flottant lorsque Windows reconnaît son intitulé exact dans la fenêtre active de Studio. Sinon, dans **Texte à coller**, sélectionner le même numéro que dans Studio. Toucher le champ de destination dans la fenêtre Roblox puis le bouton Nom ou Description. Vérifier la concordance avec la vignette et le groupe à chaque envoi. Les fichiers de secours sont `Masque.rbxm`, `Masque-02.rbxm`, etc. La durée restante est partagée entre tous les masques de la session.

## Confidentialité et durée

- Le serveur prépare les textures et les copies dans la place à l’échéance. Le téléphone et le Mac peuvent être éteints. L’envoi initial de chaque nouvel accessoire au Marketplace passe par la confirmation du créateur dans Studio.
- Une copie privée de l’application est créée à partir de l’installateur officiel. Le service vérifie la signature de Roblox, les fichiers de la version et l’exécutable avant lancement. La copie de référence ne contient aucun compte, masque ou fichier personnel. À chaque changement de version, le service prépare une [nouvelle image](https://modal.com/docs/guide/sandbox-snapshots) dans un environnement distinct. Le service garde l’ancienne image jusqu’à la validation de la nouvelle. Aucun instantané d’une session personnelle n’est pris.
- Le serveur utilise Wine pour lancer Studio sur Linux. [Les systèmes officiellement pris en charge](https://create.roblox.com/docs/studio/setup) sont macOS et Windows. Une modification de Studio ou de la connexion Roblox peut donc affecter cette compatibilité. L’envoi via le fichier privé `.rbxm` dans un autre Studio reste possible.
- Le système crée une session sans volume persistant, clé Open Cloud ou identité Modal déléguée. Un [jeton de connexion](https://modal.com/docs/guide/sandbox-networking) chiffré côté serveur permet à la session Rayro d’origine d’accéder à la vue. Rayro ne conserve pas les trames. Le compte Roblox peut rester connecté dans cette session jusqu’à sa fermeture. La fermeture ou l’expiration détruit le disque temporaire.
- Le navigateur distant est masqué par défaut. L’afficher requiert une action explicite qui expire au bout de quatre minutes et à chaque déconnexion. La navigation privée est imposée, la mémorisation des mots de passe et les extensions sont désactivées. Un autre appareil autorisé peut révoquer la session Rayro depuis Profils. Le code de contrôle ne contient aucune commande de paiement ni de publication.
- Le coordinateur récupère les seuls fichiers sélectionnés depuis l’origine Cloudflare définie au déploiement. Les fichiers, les noms et les descriptions restent hors des paramètres des fonctions Modal. L’autorisation de transfert expire au premier accusé de réception, à la fermeture ou après une courte fenêtre de reprise de 35 secondes à partir du premier téléchargement. Trois lectures au maximum. Le service vérifie l’appareil d’origine et la session à chaque accès. Le processus qui exécute Studio ne reçoit aucun secret de transfert. La [politique de conservation de Modal](https://modal.com/docs/guide/security) s’applique aux commandes de démarrage et de connexion.
- Rayro limite Studio à une session et à 264 minutes cumulées sur 30 jours glissants. Il déduit la durée maximale au départ et restitue les minutes entières non consommées après confirmation de l’arrêt. Chaque minute entamée compte. Le calcul se base sur les [horaires du fournisseur](https://modal.com/docs/guide/sandbox-lifecycle). Les [tarifs](https://modal.com/pricing), le [coefficient régional](https://modal.com/docs/guide/region-selection) et les autres usages du compte s’appliquent aussi. Le crédit réel de Modal prévaut, y compris pour les mises à jour et les exports vidéo.
- Si le service est indisponible, la préparation, les téléchargements privés et le reste de l’application demeurent utilisables.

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

Pour vérifier hors ligne la sélection, la durée de vie, les changements de version et l’isolation des fenêtres, lancer `python3 -m unittest discover -s tests -p '*_test.py'` depuis la racine du dépôt. Si l’interpréteur Luau est présent dans le PATH ou fourni dans `LUAU_BIN`, ce test vérifie aussi la sélection et la barre d’outils sur une simulation du moteur. La détection du numéro actif dépend de la présence du panneau flottant dans Studio. Le sélecteur manuel reste accessible.
