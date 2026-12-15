# RayroStudio

Atelier de création pour le groupe Roblox [japannn](https://www.roblox.com/communities/138785748/japannn) · `138785748` · domaine prévu [studio.rayro.moe](https://studio.rayro.moe).

| Objectif | Point de départ | Ce qui reste à faire |
| --- | --- | --- |
| Monter un TikTok vertical | **Vidéo** · Charger le R6, composer les tenues, exporter | Vérifier le fichier puis le publier sur TikTok |
| Analyser les ventes | **Ventes** · Importer les relevés puis actualiser dans Chrome | Fusionner le coffre pour consulter les données sur un autre appareil |
| Décliner un masque | **UGC** · Préparer la texture et télécharger le fichier du plugin | Confirmer la copie dans Studio, la publication et la mise en vente chez Roblox |

**Pour ouvrir un projet existant, reviens au même navigateur et à la même adresse.** Le stockage de la version locale est séparé de celui du site. L’accès privé sert aux fonctions du serveur. Les vidéos et les relevés déjà importés restent disponibles dans le navigateur qui les a enregistrés.

[Installation](#lancer-sur-mac-ou-windows) · [Vidéo](#monter-une-vidéo) · [Chrome](#activer-lextension-chrome) · [Ventes](#ventes-et-téléphone) · [Masques](#préparer-et-programmer-un-masque-ugc) · [Hébergement](#héberger-sur-cloudflare-pages)

## Lancer sur Mac ou Windows

Utilise un Chrome récent, Roblox Studio et Node.js avec npm (Node 22 ou 24 conseillé). Le script de construction utilise la commande Info-ZIP `zip`. Les tests utilisent aussi `unzip`.

- **macOS** · Vérifie les outils avec `node --version`, `npm --version`, `zip -v` et `unzip -v`. L’importeur recherche Roblox Studio dans Applications.
- **Windows** · Utilise PowerShell et vérifie `Get-Command node, npm.cmd, zip, unzip`. Si nécessaire, installe les exécutables Info-ZIP et ajoute leur dossier au `PATH`. Le script cherche la version qui contient `RobloxStudioBeta.exe` dans `%LOCALAPPDATA%\Roblox\Versions`. Si PowerShell bloque `npm.ps1`, remplace `npm` par `npm.cmd` dans les commandes.

Depuis le dossier contenant `package.json`, lance les commandes dans cet ordre.

```sh
npm install
npm run setup
npm run rig
node build.mjs --local
npm start
```

Ouvre [http://127.0.0.1:4173](http://127.0.0.1:4173). Le serveur est limité à la machine locale. Arrête-le avec **Ctrl+C**. Après une modification, reconstruis avec `node build.mjs --local`, puis relance `npm start`.

- `npm run setup` crée `private/RayroStudio.key` si la clé manque et régénère `access.js` avec son empreinte SHA-256. Sauvegarde la clé dans un emplacement privé. Le bouton **Accès privé → Fichier .key** permet de l’utiliser.
- `npm run rig` lit le mannequin, ses attaches, les maillages, le visage et les gabarits de vêtements de Studio. Il crée `src/rig/assets/Rayro-R6.json`. Si la détection échoue, indique le dossier `content` de la bonne installation dans la variable d’environnement `ROBLOX_CONTENT`. `ROBLOX_WOMAN_MESH` accepte en option le chemin d’un maillage Woman Roblox autorisé.
- Pour travailler uniquement avec les ventes ou l’atelier UGC, tu peux omettre l’import du rig et lancer `npm run build` avant `npm start`. Tu pourras importer le R6 dans la page Vidéo plus tard.

## Monter une vidéo

1. **Mannequin R6** · La version locale construite avec `--local` contient le mannequin de l’installation. Sur le site, choisis **Charger le R6** pour importer `Rayro-R6.json`, ou **Depuis Roblox Studio → Choisir le dossier** pour sélectionner directement le dossier `content`. Sur Mac, utilise **⌘⇧G** et colle `/Applications/RobloxStudio.app/Contents/Resources/content`. La géométrie et les attaches viennent de Studio. Le navigateur assure son propre rendu et l’éclairage peut différer.
2. **Tenue** · Règle le torse classique, **Girl · cintré** (maillage Roblox `48112070`) ou Woman, la teinte de peau et le fond en hexadécimal, la durée et le cadrage. Fais glisser le personnage pour choisir son angle initial. **Tours par tenue** fixe la rotation. Une valeur négative inverse le sens. Le torse Woman utilise le maillage Roblox `82987757` et peut demander une autorisation de lecture.
3. **Objets** · Colle jusqu’à 40 ID numériques ou liens du catalogue par ajout, séparés par des espaces, des virgules ou des retours à la ligne. Tu peux aussi importer les textures classiques en PNG ou JPEG. Un nouvel habit classique remplace l’ancien au même emplacement. Plusieurs accessoires rigides peuvent coexister. Les vêtements superposés R15 et les objets dépourvus d’attache compatible peuvent être refusés.
4. **Code et prix** · Le prix automatique apparaît quand tous les articles portent un prix. Saisis un montant pour le corriger ou renseigner les articles hors vente. Le champ **Code** affiche le code Catalog Avatar Creator (CAC) dans la vidéo.
5. **Montage** · Ajoute des blocs de tenue et glisse-les pour modifier l’ordre. L’introduction de 2,4 s accepte un logo et un titre. Choisis la transition, le point de départ de la musique et les fondus. L’écran de fin de 3 s peut afficher une capture du groupe et une invitation. Prévisualise avec **Espace**.
6. **Exporter** · Choisis 1 080 × 1 920 ou 720 × 1 280, à 24, 30 ou 60 images par seconde. L’encodeur privilégie le MP4 H.264 avec AAC pour la musique. Si WebCodecs ne prend pas en charge les codecs nécessaires, le navigateur essaie un enregistrement en temps réel en MP4 ou WebM. Garde l’onglet visible puis vérifie l’aperçu avant de télécharger le fichier.

### Masques privés de japannn

Ouvre **Objets → Importer les masques** et charge le fichier personnel `Japannn.rayromasks` sur chaque nouvel appareil. Cette bibliothèque mémorise localement le maillage, son attache et les textures de la place. Choisis une entrée, colle un lien de catalogue correspondant ou sélectionne ton propre PNG. Le projet DDLC reprend les quatre masques, les codes, les prix et les fonds de la vidéo de référence. Complète les cheveux et les vêtements séparément. La qualité des textures dépend de la résolution disponible dans Studio. Le fichier privé est exclu du dépôt et de l’hébergement.

### Importer une tenue complète

| Entrée | Résultat attendu |
| --- | --- |
| `avatar:123456` ou un lien de profil Roblox | Objets compatibles de l’avatar public et couleur de peau si disponible |
| `outfit:123456` ou un lien Roblox contenant `/outfits/123456` | Définition d’une tenue Roblox publique |
| Code court CAC | Texte à saisir dans **Code**. Aucune API publique documentée n’a été identifiée pour retrouver les objets de ce code |
| Export Studio | Sélectionne ensemble un seul `.obj`, ses fichiers `.mtl` et toutes les textures référencées. Le modèle complet conserve son apparence exportée |

Les imports de profils et tenues gardent au plus 24 objets compatibles et une teinte commune. Vérifie le résultat après import. Les informations du catalogue sont publiques, mais [Roblox exige généralement une authentification pour les fichiers 3D](https://devforum.roblox.com/t/creator-action-required-new-asset-delivery-api-endpoints-for-community-tools/3574403/87). Utilise l’extension Chrome, une clé de lecture côté serveur, ou un export dont tu disposes. Les droits de lecture Roblox restent applicables.

## Activer l’extension Chrome

1. Télécharge **Extension Chrome** dans **Ventes → Accès et données** ou prends `dist/RayroChrome.zip`. Décompresse l’archive dans un dossier que tu conserveras.
2. Dans `chrome://extensions`, active le **Mode développeur**, choisis **Charger l’extension non empaquetée** et sélectionne le dossier contenant `manifest.json`.
3. Connecte-toi sur Roblox dans le même profil Chrome, avec les droits de lecture des revenus du groupe pour les ventes. Recharge RayroStudio puis clique sur l’extension dans cet onglet. Le badge **ON** indique que l’onglet est autorisé. Un second clic retire l’accès.

L’extension répond uniquement à `https://studio.rayro.moe`, `http://127.0.0.1:4173` et `http://localhost:4173`. Les adresses de prévisualisation Pages sont exclues. Chrome joint la session Roblox aux requêtes qui en ont besoin. RayroStudio ne demande jamais de copier un cookie ou un mot de passe Roblox. Après une mise à jour, remplace le contenu du dossier décompressé puis recharge l’extension et l’onglet.

## Ventes et téléphone

**Premier chargement.** Dépose les [relevés du groupe](https://create.roblox.com/docs/production/analytics/analytics-dashboard#sales-data) dans **Ventes**. Plusieurs fichiers sont acceptés, avec un seul CSV par ZIP et une limite de 64 Mo par relevé. Les périodes peuvent se chevaucher. Un Web Worker traite et dédoublonne les lignes, puis les conserve dans IndexedDB.

**Actualisation.** Une fois l’historique importé, **Actualiser** lit les transactions récentes par pages de 100 et s’arrête à une page sans nouvelle vente. Utilise **Compléter l’historique** pour combler les périodes plus anciennes. Tu peux interrompre cette lecture puis la reprendre. Le réglage automatique interroge Roblox toutes les cinq minutes lorsque Ventes est visible et que la fenêtre des réglages est fermée. En cas de limitation, l’extension espace les appels et conserve les ventes déjà lues.

**Lecture des chiffres.** Les dates et heures du tableau de bord sont en UTC. Les revenus incluent les Robux en attente. Le prix brut dépend des prix disponibles. Les acheteurs sans ID sont exclus du compte distinct. La période par défaut se termine à la dernière vente enregistrée. Un jour vide peut signaler un relevé manquant. Les comparaisons exigent des ventes chaque jour des deux périodes.

**Transfert sur téléphone.** Dans **Accès et données**, choisis une phrase secrète de 12 caractères minimum, distincte de la clé du studio. Conserve-la dans un gestionnaire de mots de passe. Elle est nécessaire au déchiffrement.

- **Avec stockage privé** · Sur l’ordinateur, ouvre **Accès privé**, puis **Fusionner le coffre**. Attends au moins une minute. Sur le téléphone, ouvre le même site, connecte-toi avec la clé du studio et fusionne avec la même phrase. Évite les écritures simultanées. La fusion est manuelle et le coffre distant est limité à 18 Mo.
- **Par fichier** · Utilise **Sauvegarder en fichier**, transfère le `.rayro` au téléphone et importe-le dans **Ventes**. Ce mode fonctionne sans compte RayroStudio ni stockage distant.

Le téléphone consulte les dernières données transférées. Pour y retrouver des ventes plus récentes, actualise sur l’ordinateur puis renouvelle le transfert.

## Préparer et programmer un masque UGC

1. Dans **UGC**, choisis **Fichier PNG** (5 Mo maximum, jusqu’à 1 024 × 1 024 pixels) ou **ID Roblox** pour réutiliser un ID **Image**. Un décalque et l’image associée ont des identifiants distincts.
2. Vérifie le nom, le groupe, la description et le prix envisagé. Choisis éventuellement une date locale, puis **Ajouter à la file**. Le sélecteur distingue **Sur cet appareil** et **File privée en ligne**. La file distante accepte 40 brouillons. Utilise **Copier en ligne** pour y transférer un brouillon local.
3. Télécharge **Plugin Studio**. Place `RayroUGC.lua` dans le dossier local des plugins de Studio puis relance Studio. Tu peux aussi coller son contenu dans un Script temporaire de ServerStorage, utiliser **Save as Local Plugin** puis retirer le Script. [Guide des plugins Studio](https://create.roblox.com/docs/studio/plugins).
4. Télécharge **Fichier .rayro** depuis le brouillon. Dans la place **UGC**, en mode édition, ouvre **Plugins → Masques → Ouvrir un fichier .rayro**. Avec ta session privée et le stockage configuré, tu peux aussi choisir **Code Studio**, le coller dans le plugin puis cliquer sur **Charger ce code**. Les détenteurs du code peuvent charger ce masque pendant dix minutes. Le transfert fonctionne sur `studio.rayro.moe` ou avec le serveur local sur le même Mac.
5. Vérifie le modèle proposé et sa **nouvelle caméra de miniature**. Le plugin contrôle le maillage, l’attache et la transformation de la nouvelle caméra. Dans la place UGC, il propose le dernier masque indépendant sur l’axe +Z, hors de `old`. À défaut il utilise le masque Jinshi de `Workspace.RIG`. La copie est détachée du personnage et placée dans Workspace. L’original reste intact. En cas de doute ou d’égalité, choisis explicitement le bon accessoire dans l’Explorateur puis **Utiliser l’accessoire sélectionné**.
6. Confirme la préparation. Le plugin duplique l’accessoire à droite, conserve son maillage et sa configuration de miniature, puis applique la nouvelle texture. Un PNG entraîne la création d’une image pour le groupe si Studio l’autorise. Un ID Image existant évite ce nouvel envoi.
7. Sur la copie sélectionnée, contrôle la texture et la miniature dans **Save to Roblox → Avatar Asset**. Confirme le groupe, les éventuels frais et la publication dans Roblox. Après modération, règle la vente depuis le [Creator Hub](https://create.roblox.com/dashboard/creations).

**Programmation.** La date prend effet une fois la tâche confirmée dans le plugin. Celui-ci attend une tâche à la fois. Garde l’ordinateur éveillé et la place ouverte en mode édition. Fermer Studio annule l’attente. Le rappel calendrier est facultatif. En cas de changement, annule aussi la tâche dans le plugin. Supprimer un brouillon du site ne l’annule pas. Aucun serveur distant ne lance Studio et la publication Marketplace reste à confirmer.

**Envoi facultatif depuis le site.** Avec Open Cloud configuré, **Envoyer l’image à Roblox** crée uniquement la texture du groupe. Attends l’ID Image puis télécharge de nouveau le fichier du plugin. En cas d’interruption, utilise **Vérifier l’envoi** ou consulte l’inventaire avant de réessayer pour éviter une deuxième création. Si la création d’image depuis Studio est indisponible, tu peux aussi réutiliser un ID Image existant.

> Les deux fichiers `.rayro` ont des usages différents. Une sauvegarde de ventes chiffrée s’ouvre dans **Ventes**. Un fichier de masque contient les données de préparation du plugin et doit rester privé.

## Héberger sur Cloudflare Pages

Le projet vise les offres gratuites de Pages, Workers et KV, dans la limite de leurs quotas. Les frais Roblox éventuels restent indépendants de l’hébergement.

1. Identifie le projet Pages qui dessert déjà le sous-domaine et conserve le dernier déploiement de production valide. Utilise un espace KV distinct pour les essais.
2. Dans **Workers & Pages → projet → Settings → Bindings**, ajoute si souhaité un espace [Workers KV](https://developers.cloudflare.com/pages/functions/bindings/) nommé `JOBS`. Ce stockage sert aux sessions, à la file UGC et au coffre de ventes. L’ancien nom `SYNC` est également reconnu. Définis les secrets utiles dans **Variables and Secrets**, pour l’environnement visé.
3. Exécute `npm run build`. Il régénère `dist/` et écrit `RayroStudio-Pages.zip` dans le dossier parent du projet. Ce ZIP contient le Worker compilé et l’extension. Il exclut les données de Studio, la clé privée et les tests. La commande `node build.mjs --local` inclut les ressources privées du rig dans `dist/` et laisse le ZIP Pages intact. **Réserve cette sortie locale à ton ordinateur.**
4. Pour un projet [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/), charge le ZIP Pages dans un nouveau déploiement. Pour une intégration Git, utilise `npm run build` et le répertoire de sortie `dist`. Configure alors un secret stable `STUDIO_PASSWORD` puisque chaque compilation propre génère sa propre clé locale.
5. Après toute modification des liaisons ou des secrets, redéploie. Vérifie **Custom domains** pour `studio.rayro.moe`. Contrôle `/api/session` dans le navigateur, puis l’ouverture des trois outils et la connexion privée. Vérifie les deux appareils avant de remplacer un éventuel export de secours.

| Nom serveur | Configuration et effet |
| --- | --- |
| `JOBS` | Liaison KV, nécessaire pour le partage entre appareils et l’authentification par clé générée. En local, `serve.mjs` utilise `private/local-kv/`. |
| `STUDIO_PASSWORD` | Secret aléatoire long, facultatif avec KV. Il remplace la clé générée pour la connexion. Sans KV, il permet d’utiliser les routes privées liées aux API Roblox. |
| `ROBLOX_READ_KEY` | Secret Open Cloud personnel pour Asset Delivery, autorisation `legacy-asset:manage`. Utilisé seulement en session privée, dans la limite des droits du titulaire. |
| `ROBLOX_ASSETS_KEY` | Secret [Open Cloud Assets](https://create.roblox.com/docs/cloud/guides/usage-assets) avec droits de lecture et d’écriture pour les images du groupe. |
| `ROBLOX_GROUP_ID` | Groupe cible de l’envoi d’images, par défaut `138785748`. L’extension de ventes reste dédiée à japannn. |

Sur le serveur local, définis les secrets facultatifs dans l’environnement du processus avant `npm start`. Le site peut fonctionner sans KV et sans secrets pour les fonctions locales. Les clés Roblox se configurent côté serveur uniquement.

### Confidentialité et retour en arrière

- **Session de studio** · Un seul accès propriétaire. La session dure au maximum 14 jours. La clé privée sert à ouvrir l’accès serveur. La phrase du coffre chiffre les ventes dans le navigateur avec AES-GCM. Perdre cette phrase empêche de restaurer le coffre.
- **Stockage local** · Les projets vidéo, médias, brouillons et ventes utilisent IndexedDB. Le coffre contient les identifiants acheteurs nécessaires au dédoublonnage. L’export CSV d’analyse les exclut. Garde les originaux avant d’effacer les données du navigateur.
- **Stockage distant** · Les brouillons UGC copiés dans KV comprennent leurs textures lisibles par le serveur. Seul le coffre des ventes bénéficie du chiffrement côté navigateur. Ne publie jamais `private/`, des clés, des relevés, les exports du plugin ou les ressources privées du rig dans Git.
- **Restauration** · Sauvegarde le coffre de ventes et les brouillons avant un changement de version. Dans **Deployments**, utilise le menu du déploiement de production précédent puis **Rollback to this deployment** ([documentation](https://developers.cloudflare.com/pages/configuration/rollbacks/)). Vérifie la clé et les liaisons de cette version. Restaurer le code conserve les données KV, les données du navigateur et les créations déjà envoyées à Roblox.

## Architecture et vérification

| Fichiers | Rôle |
| --- | --- |
| `src/main.js`, `src/editor.js`, `src/composition.js`, `src/export.js` | Navigation, montage, rendu vidéo et encodage local |
| `src/rig/`, `src/catalog-client.js`, `src/catalog.js` | Lecture des ressources Roblox, placement sur R6, accès au catalogue |
| `src/sales/` et `src/sales/extension/` | Calculs dans un Web Worker, import des relevés, coffre chiffré et extension Chrome |
| `src/ugc/` | File de préparation, plugin Lua et API d’envoi de textures |
| `_worker.js`, `serve.mjs`, `build.mjs` | Routes `/api/*`, serveur local et création des deux distributions |

Après `npm install`, exécute `node --test`. Les tests emploient des données de contrôle et des réponses Roblox simulées. Sous Windows, les tests qui créent des liens symboliques peuvent nécessiter le mode développeur. Complète ces contrôles par un export vidéo court avec son, un import répété du même relevé et un essai du plugin dans une copie de la place avec un ID Image existant. Vérifie la caméra et le groupe avant tout envoi réel.
