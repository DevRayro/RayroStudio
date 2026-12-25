# Rayro Studio

[Ouvrir l’atelier privé](https://studio.rayro.moe/) · [Lien direct](https://rayro-atelier.rayanchikh91.workers.dev) · [Groupe japannn](https://www.roblox.com/communities/138785748/japannn) · [Retour à la version précédente](scripts/legacy-pages.md)

Rayro réunit les ventes, le montage R6 et la préparation des accessoires de visage. L’application fonctionne dans un navigateur sur téléphone et ordinateur. Les données, les fichiers et la file de préparation résident dans un Durable Object SQLite sur Cloudflare. Aucune extension ni aucun serveur personnel à laisser allumé.

## Utilisation

Le propriétaire ouvre la page avec son code d’accès. Dans **Profils et accès → Appareils**, le QR temporaire associe un autre appareil. Il expire au bout de deux minutes et ne fonctionne qu’une fois. Le code permanent reste privé. **Appareils connectés** permet de vérifier le navigateur, la date et le mode de connexion et de révoquer une session précise. Renouveler un QR laisse les sessions existantes actives. **Fermer toutes les sessions** révoque tous les appareils et le QR actif.

Dans **Profils et accès → Groupe → Nouveau groupe**, coller le lien de la communauté ou son numéro. Vérifier le nom et l’icône, puis choisir un nom de profil et son fuseau. L’aperçu ne crée rien. Si le groupe existe, ouvrir son profil. Après une modification sur un autre appareil, Rayro demande de recharger les réglages avant de les remplacer. Chaque clé saisie dans **Roblox** reste associée au groupe affiché.

### Depuis un téléphone

Ouvrir Rayro dans le navigateur, se connecter, puis l’ajouter à l’écran d’accueil. Sur les appareils compatibles avec le [partage vers une application installée](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target), choisir **Partager → Rayro** pour préparer une photo ou un lot depuis la galerie. Jusqu’à 12 images PNG, JPG ou WebP, 16 Mo par fichier et 48 Mo par partage. Une adresse directe du catalogue ou d’un profil remplit le champ de montage. Toucher **+** pour l’appliquer. Si le système ne propose pas Rayro, ouvrir l’atelier et choisir les photos ou coller l’image. Pour un lien court sans ID, ouvrir d’abord la fiche sur Roblox et copier son adresse complète.

Le relais de partage est limité au chemin `/reception/`. Il conserve les fichiers en mémoire jusqu’à leur première lecture par la page, au maximum 30 secondes. L’aperçu attend la connexion à Rayro et ne programme aucune préparation. Les sessions, fichiers, API et écrans distants sont hors du périmètre de ce relais. Un navigateur sans relais actif reçoit une erreur de partage et le serveur ne stocke aucun fichier pour ce chemin.

### Alertes sur cet appareil

La cloche de **File d’envoi** ou **Profils et accès → Groupe → Alertes sur cet appareil** ouvre les réglages du groupe choisi. Les alertes restent désactivées tant que tu ne les actives pas. Sur [iPhone et iPad à partir de la version 16.4](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), ouvre l’application depuis son icône sur l’écran d’accueil.

- **Masques UGC** ouvre la file filtrée sur les préparations prêtes à soumettre, archivées ou à vérifier.
- **Studio distant** signale la disponibilité ou l’échec du démarrage sur le seul appareil qui a lancé la session. Le serveur suit le démarrage même après fermeture de la page. Une alerte permet de retrouver la session existante pendant sa durée de vie.
- **Exports MP4** ouvre la liste des vidéos. Le téléchargement reste disponible 24 h après la fin du calcul.

Les messages Web Push sont chiffrés. L’écran verrouillé n’affiche aucun nom de groupe, de masque ou de vidéo. Le serveur conserve l’adresse de livraison et les clés d’abonnement chiffrées, liées à la session. Il ne communique qu’avec les services de notifications des navigateurs reconnus. La déconnexion, la révocation ou l’expiration de la session supprime cet abonnement de Rayro. Les réglages se font séparément pour chaque appareil et chaque groupe. Une notification peut arriver en retard ou être masquée par les réglages du système. La file dans l’application donne l’état à jour.

### Stockage privé

Chaque import garde le profil sélectionné au début de la conversion, même si on change de groupe pendant le chargement. Rayro vérifie l’appartenance des nouveaux fichiers avant d’enregistrer un montage, de lancer un export ou de préparer un masque. La bibliothèque installée et les fichiers historiques sans groupe restent partagés entre les profils du propriétaire.

Dans **Profils et accès → Groupe → Stockage privé**, consulter l’espace utilisé par la base, la bibliothèque, les exportations temporaires et les nouveaux fichiers du groupe. Le plafond affiché correspond à [Cloudflare Free](https://developers.cloudflare.com/durable-objects/platform/limits/). Les médias identiques de même type peuvent partager le même fichier dans le groupe. Dès 64 Kio, Rayro vérifie l’empreinte sur le serveur avant de transférer le contenu. Cette vérification concerne le stockage de Rayro. La création d’une image chez Roblox reste une opération distincte.

Après sept jours sans ajout ni réutilisation, les fichiers suivis qui ne figurent dans aucun montage, historique, export actif ou envoi UGC deviennent sélectionnables. Télécharger un fichier au besoin, vérifier la sélection puis confirmer son retrait. Vérifier également les saisies non enregistrées sur les autres appareils. Au moment du retrait, le serveur recontrôle toute la sélection. En cas de conflit, il conserve les fichiers. La bibliothèque, les actifs Roblox et les fichiers plus anciens sans attribution à un groupe sont exclus du nettoyage.

### Analytics

1. Choisir le groupe ou en créer un avec son lien Roblox. Les ventes et les projets sont séparés par groupe.
2. Ouvrir **Importer des ventes** pour charger les exports Roblox CSV, ZIP ou JSON, ou coller les transactions JSON affichées par Roblox. Sur les appareils compatibles, le partage de fichiers vers Rayro ouvre aussi l’aperçu des relevés. Un partage accepte jusqu’à 12 fichiers du même type de contenu, images ou rapports séparément.
3. Choisir la période et la provenance. Survoler ou toucher la vente pour connaître le canal. Une expérience est identifiée via sa place puis son univers, tous deux recherchables par ID. Les lieux restent filtrables quand le titre est indisponible. Le site Roblox, le Marketplace et les origines manquantes restent distincts.
4. Ouvrir un article pour étudier ses prix, son revenu net, les sources et les acheteurs déjà observés, ou l’envoyer au montage. Les prix inconnus sont exclus des calculs de prix. Les périodes non importées peuvent affecter les comparaisons.
5. Toucher un point du graphique pour ouvrir le détail de l’heure, de la journée, de la semaine ou du mois et exporter les transactions correspondantes. Les périodes calendaires sont en UTC. Une période partielle est comparée à la même portion de la période précédente.
6. Dans **Provenance → Ventes par heure**, comparer les ventes, les revenus ou les acheteurs uniques par jour de semaine. Les filtres de dates restent en UTC. Le mode **Heure locale** regroupe chaque vente selon l’heure de l’appareil à la date d’achat, y compris les changements d’heure. Toucher une case pour exporter le créneau, ouvrir un objet ou filtrer ses transactions. Les cumuls reflètent les données importées, et le nombre de lundis et de dimanches peut varier selon la période.
7. Dans **Fidélité**, sélectionner un mois et un délai pour voir les achats suivants, leur provenance et les premiers objets des acheteurs revenus. Les filtres s’appliquent au premier achat non annulé dans tout l’historique importé. Le suivi couvre ensuite tous les objets du groupe, y compris après la période filtrée. Chaque taux exclut les personnes dont le délai n’est pas encore écoulé à la dernière vente importée. Deux achats à la même milliseconde ne comptent pas comme un retour. **Exporter le suivi** fournit les totaux mensuels sans identifiants individuels.

L’appareil contrôle toute la sélection avant le premier envoi, dans la limite de 40 Mo par fichier et 48 Mo pour l’ensemble décompressé. Vérifier le groupe, les périodes et le total de chaque relevé, puis toucher **Confirmer l’import**. Une copie identique n’est lue qu’une fois. Si deux versions d’un même mois sont présentes, retirer celle à ignorer. Sans numéro de groupe dans le nom ou les colonnes, l’appareil ne peut pas attribuer automatiquement un export.

Garder l’onglet ouvert jusqu’à la fin. **Reprendre l’import** reprend au premier lot dont le serveur n’a pas confirmé la réception. Même après avoir quitté la page, relire les mêmes fichiers permet de réconcilier les ventes sans les ajouter deux fois.

Les archives mensuelles officielles dont le nom contient le groupe et le mois sont vérifiées après import pour les mois terminés en UTC. Les dates, articles, prix, revenus et provenances du fichier doivent correspondre à ceux du serveur. Dans **Données disponibles**, les éventuelles anciennes lignes sans prix peuvent être mises de côté ou réintégrées. Les acheteurs ne sont jamais fusionnés sur la seule base d’un horaire proche.

Les acheteurs sont pseudonymisés par groupe côté serveur. Les imports successifs réconcilient les ventes du flux et les exports détaillés. Le flux de [transactions de groupe](https://create.roblox.com/docs/cloud/reference/features/groups-legacy) dépend encore d’une session Roblox. Le formulaire de profil refuse les cookies Roblox. La synchronisation toutes les 15 minutes n’est proposée que si le déploiement privé dispose déjà d’un secret serveur dédié à ce groupe (`SALES_<id du groupe>`). Une session Roblox donne des droits étendus et peut être révoquée par Roblox. Privilégier les relevés pour éviter de confier une session au serveur.

Quand tu reviens à l’analyse après une minute, Rayro vérifie si le groupe a reçu de nouvelles lignes. Cette vérification relit les imports sur le serveur Rayro. Elle ne demande aucun relevé à Roblox. Si la connexion tombe, le tableau conserve les chiffres déjà chargés et affiche **Relire les ventes**.

Pour limiter le transfert sur téléphone, les historiques de vente jusqu’à 40 000 lignes et environ 10 Mo de texte sont regroupés dans une seule réponse privée. Les acheteurs y sont repérés par leur première ligne dans cette réponse. Seules les ventes candidates à un rapprochement manuel ont besoin de conserver leur identifiant pseudonyme. Le serveur garde au plus une réponse en mémoire pour cinq minutes et en vérifie la version à chaque lecture. Pour les historiques plus grands, il vérifie que toutes les pages viennent de la même version.

### Comparer le démarrage des objets

Dans **Objets → Démarrage**, choisir la première vente observée ou la création Roblox comme point de départ. Le moment de la mise en vente peut différer des deux. Choisir 24 heures, 7 jours, 30 jours ou 90 jours, puis sélectionner les ventes, le net ou les acheteurs distincts. La comparaison utilise tout l’historique importé du groupe. Les filtres de la page principale restent en place à la fermeture.

Toucher un objet pour suivre son cumul face à la médiane des objets classés. **Comparer avec** permet de choisir un autre objet. Survoler ou toucher la courbe pour consulter chaque intervalle terminé. La provenance distingue les ventes en jeu, le site Roblox et les achats explicitement attribués au Marketplace. Le fichier CSV comprend les dates de départ et de fin en UTC, le rang, les montants versés et en attente et les données de provenance, sans identifiant d’acheteur.

La fin de chaque intervalle est exclue. Les annulations restent hors du calcul. Les résultats provisoires supposent au moins une opération du groupe chaque jour sans relevé vérifié. Les périodes en cours, les lacunes dans les imports et les dates manquantes ne donnent aucun rang. Activer **Mois vérifiés seuls** pour utiliser uniquement les fenêtres couvertes par des mois clos dont les ventes visibles correspondent encore aux relevés contrôlés. Un objet sans vente observée peut être classé à zéro si l’on part de sa création et que la période est couverte.

### Rentabilité d’un objet

Dans **Analytics → Objets → Rentabilité** ou depuis la fiche d’un article, saisir les dépenses cumulées en Robux. Les cases vides comptent pour zéro après enregistrement. **Saisir en série** applique les mêmes frais d’envoi et d’avance à plusieurs objets encore vierges. La liste de confirmation montre chaque masque concerné. Les frais ne provoquent aucun paiement.

Le résultat versé additionne les ventes nettes versées et les remboursements d’avance déjà crédités, puis retranche l’envoi, l’avance initiale, la création et la promotion. Roblox détaille les [remboursements d’avance](https://create.roblox.com/docs/marketplace/marketplace-fees-and-commissions) séparément des commissions de vente. Ne les compter qu’une seule fois. La deuxième colonne ajoute les ventes en attente au dernier relevé. Les ventes annulées ou sans statut de versement connu sont exclues de ces calculs. Le nombre de ventes restant à effectuer est une estimation au net moyen connu, sans frais ni remboursement ultérieurs.

La rentabilité s’appuie sur tout l’historique importé. Une période manquante ou des frais incomplets peuvent modifier le résultat. Les totaux couvrent uniquement les objets renseignés, y compris ceux sans vente. Les montants restent propres au groupe et sont partagés entre les appareils connectés. **Exporter la liste** produit un CSV de la sélection, sans acheteurs.

### Montage

L’interface est en anglais et utilise un thème sombre. Les couleurs du décor et de l’export restent indépendantes du thème.

- **Video editor → Items** accepte une adresse ou un identifiant Roblox, ainsi que plusieurs références séparées par des espaces. Les masques de la place sont reconnus par identifiant. Un profil se charge par `@pseudo`, une tenue par `outfit:123`. Si Roblox refuse le fichier ou si l’objet exige R15, le message précise le problème.
- Avec le profil japannn et sa place UGC, si Roblox restreint la lecture du modèle, le serveur demande au moteur Roblox les paramètres d’essayage. Aucun enregistrement de place ni achat. Les fichiers de géométrie et les textures doivent rester accessibles. Les réglages obtenus sont mis en cache 24 heures et conservés dans le projet pour le rendu.
- **Avatar** propose **Normal**, **Girl** avec ses bras assortis ou **Woman** avec le torse cintré et les membres carrés. Les noms ont changé sans modifier les silhouettes enregistrées. Saisir une couleur dans **Skin tone** avec trois ou six chiffres hexadécimaux. **Scene → Backdrop** propose un dégradé, une couleur unie, une grille ou une photo. Choisir la couleur au sélecteur ou en HEX. **Scene → Camera** regroupe les cadrages.
- Le squelette, les maillages et les attaches viennent du pack Studio privé. Les objets rigides sont placés par leur attache et la transformation inverse du Handle. **Adjust item → Refit from Roblox** recharge un objet ancien. Les nouveaux plans durent huit secondes. **R6 idle** reconstitue la respiration et le mouvement des références vidéo. **Motion → Turn 360°** est activé pour chaque nouvelle tenue. Le mouvement des projets existants est conservé.
- **Timeline → Intro** ajoute un écran de 2,1 secondes. **Add anime logo** accepte un PNG transparent, un JPG ou un WebP. La tenue suivante, son décor et son prix apparaissent floutés derrière le logo et le titre. **Preview intro** rejoue la montée du logo et la révélation de la tenue avec son code. **Back to outfit** reprend le montage. Les anciens écrans de titre restent modifiables avec l’option **Use blurred intro**.
- **Split** ouvre une règle. Déplacer le curseur, puis **Trim start** pour retirer le début, **Trim end** pour retirer la fin ou **Split here** pour conserver deux plans. La caméra et le mouvement se poursuivent sans redémarrage. Chaque côté doit durer au moins une demi-seconde.
- **Text** gère le code de tenue, le prix calculé ou saisi et le texte libre. Les masques peuvent aussi rejoindre une vidéo depuis la file UGC.

En cas de coupure pendant l’enregistrement, garder l’onglet ouvert permet de réessayer au retour de la connexion. Après fermeture, **Montage → Projets → Sur cet appareil** permet de vérifier une copie en attente. L’ouvrir ne remplace aucun projet. L’enregistrer ou la modifier crée un projet indépendant. Un autre onglet peut encore modifier l’original.

La récupération sur cet appareil nécessite le stockage du navigateur et une première connexion réussie. Les modifications locales sont chiffrées dans IndexedDB et liées au groupe, à l’outil et à la session. Elles restent récupérables pendant sept jours au maximum. La déconnexion, l’expiration de la session ou la suppression des données du site coupent l’accès. Les entrées expirées sont purgées à la prochaine lecture. La copie du montage contient les références aux médias déjà envoyés. Seuls les projets enregistrés en ligne sont disponibles sur les autres appareils.

- Les modifications sont enregistrées automatiquement. En cas de conflit entre deux appareils, enregistrer une copie pour conserver les deux versions.
- Dans **Projets**, toucher l’horloge d’un montage et choisir une version. **Ouvrir en copie** charge une copie indépendante à enregistrer, avec la piste audio, les photos et le cadrage d’origine. Pour récupérer uniquement un plan, le toucher dans la liste. Il s’insère après le plan courant du montage ouvert. **Annuler** retire l’insertion. Le serveur conserve jusqu’à 12 versions précédentes par projet dans la limite de 2,8 Mo de données de montage, en donnant la priorité aux dernières sauvegardes et aux suppressions de plans. Les médias sont partagés entre les versions. Supprimer le projet efface son historique. Son identifiant reste réservé pour empêcher qu’une tentative d’enregistrement tardive le fasse réapparaître.
- Dans **Caméra → Ajouter une photo de fond**, choisir une image et déplacer le cadre sur sa miniature. Les flèches du clavier déplacent aussi ce cadre. Régler le zoom du fond et son assombrissement. **Appliquer ce fond aux tenues** conserve les mouvements de caméra de chaque plan. Les titres gardent un fond indépendant. Une photo peut servir à plusieurs plans et aux deux modes d’export. Le navigateur limite sa taille à 1 920 pixels de côté et 2 073 600 pixels au total, puis l’enregistre en PNG sans ses métadonnées. Le fond est réservé au montage, il ne peut pas servir de texture dans la file UGC.
- Dans **Caméra**, choisir **Tenue → Visage**, **Visage → Tenue** ou **Pivot**, puis **Départ** et **Arrivée**. Pour chaque position, régler le cadrage, le zoom, l’angle et l’inclinaison. Faire glisser le personnage modifie l’angle sélectionné. **Lire ce plan** s’arrête à son dernier cadrage. **Scinder ici** conserve le trajet, les tours du personnage et les fondus de part et d’autre de la coupe. **Utiliser le mouvement entier** rejoue le mouvement complet sur le seul extrait sélectionné.
- Dans **Son → Caler au rythme**, écouter le début de la piste et vérifier les coupes indiquées en violet. Choisir le nombre de temps par tenue et conserver les titres ou les inclure dans les coupes. Le tempo est estimé sur l’appareil à partir du début de son choisi. Corriger les BPM et la position du premier temps ou marquer le rythme en tapant plusieurs fois. L’alignement utilise un tempo constant, avec un minimum de 0,5 seconde par plan. Une seule annulation rétablit les durées précédentes.
- **Export → This device** utilise WebGL et WebCodecs. Laisser l’onglet ouvert jusqu’à la fin. Le MP4 H.264 est privilégié et le WebM est disponible selon le navigateur. La vidéo reste sur cet appareil jusqu’au téléchargement ou au partage.
- **Export → Background** utilise une machine temporaire sur Modal. Une fois le lancement confirmé, le téléphone et l’ordinateur peuvent être éteints. Ouvrir **Video editor → My exports** sur un appareil connecté au même profil pour lire, télécharger ou supprimer le MP4. **Lire** vérifie le fichier, puis propose le partage si le système l’accepte. Un changement du projet pendant le calcul ne modifie pas la vidéo en cours. Voir les [limites et la configuration du service vidéo](remote/VIDEO.md).

### Atelier UGC

**UGC workshop → New accessory** propose le nom du fichier comme nom de masque. Déposer la texture, vérifier la prévisualisation puis sélectionner **Now** ou **Schedule** sous **Prepare in UGC**. La file continue sur le serveur, appareils éteints.

Pour un masque individuel, conserver l’archivage automatique et cocher **Plan a Marketplace sale**. Choisir une seconde date, un prix et la tarification régionale. Sans autorisation de paiement, le serveur garde uniquement l’objectif de vente. La restauration du formulaire ne rétablit jamais le consentement au paiement.

Roblox impose encore [une première soumission de chaque accessoire 3D dans Studio](https://create.roblox.com/docs/marketplace/publish-to-marketplace). **Open submission in Studio** démarre une session privée à la demande. Pour un seul masque vérifié, le panneau essaie d’ouvrir directement la fenêtre officielle. Si nécessaire, choisir **Open upload**. Vérifier le groupe, la catégorie, la vignette et les frais avant de confirmer chez Roblox.

Avec une clé Marketplace autorisée en lecture et en publication, **Publish automatically after approval** permet d’autoriser une demande unique pour un masque, un payeur, des frais exacts et un prix donnés. Le serveur recherche une nouvelle fiche du groupe, vérifie nom, type, maillage et texture, puis relit la place après l’archivage. Il vérifie la modération, les frais et le prix plancher avant d’envoyer la date de vente à Roblox. L’avance peut être débitée dès cette demande. **Stop automatic publication** annule l’autorisation en attente. En cas de tarif différent, de changement de profil ou de délai manqué, aucune demande payante ne part. Une réponse incertaine exige une vérification dans Creator Hub et ne déclenche jamais de nouvelle tentative payante.

Si l’onglet s’est fermé pendant la création d’un masque, **Atelier UGC → Voir les copies** affiche les saisies de cet appareil. La récupération suit les mêmes règles de session et de durée que pour un montage. Elle garde le PNG, son éventuelle version avant recadrage, le maillage, la date et le texte du masque. Une modification de la file et le nouveau masque à côté restent séparés.

**Reprendre la saisie** rouvre le formulaire sans envoi. Si une demande était déjà partie, **Vérifier la file** consulte le reçu du serveur. Un masque reçu s’ouvre dans la file. En l’absence de confirmation, **Reprendre cet envoi** renvoie la demande exacte avec le même identifiant. Une modification concurrente ou un départ déjà intervenu laisse la saisie disponible pour une copie en brouillon. Une copie sur le téléphone ne déclenche jamais une programmation. Vérifier la file avant de partir.

Dans **Plusieurs masques**, fermer la fenêtre garde la série sur le téléphone si le stockage local est disponible. **Voir les copies → Reprendre la série** retrouve les images, leur ordre, les descriptions, les choix de réutilisation et les horaires. La série reprend à l’écran où on l’a laissée. Après une coupure, les transferts déjà confirmés restent acquis. **Vérifier la série** recherche les masques reçus dans la file. Si la série manque, on peut réessayer avec les mêmes identifiants. Une confirmation de la file libère les copies locales concernées.

**Gabarit** utilise les coordonnées UV du modèle actif. Le bouton **Gabarit PNG** exporte une grille transparente de 1 024 × 1 024 pixels pour un logiciel de dessin. Toucher la tête 3D repère le même point sur la texture. Sur ordinateur, les flèches déplacent le dessin d’un pixel et Maj avec une flèche le déplace de dix pixels.

Après avoir choisi un fichier ou une image existante, **Ajuster** permet de déplacer le dessin, le tourner ou le retourner et, sur téléphone, de le redimensionner avec deux doigts. Pour une image rectangulaire, choisir le recadrage voulu. **Superposer le modèle** aide à positionner les traits du visage. Les repères et le modèle superposé restent absents du fichier final. **Appliquer** crée un nouveau PNG dans le navigateur et **Rétablir la texture d’origine** remet le fichier ou l’ID précédent. Vérifier les zones transparentes sur le R6 avant de préparer le masque.

La bibliothèque privée contient le modèle extrait de la place UGC, ses masques et les composants R6. Le flux habituel ne demande qu’une texture et un nom. Une description et un autre modèle avec UV sont facultatifs.

Dans **Modèle 3D**, faire glisser le masque pour le tourner et écarter deux doigts pour l’agrandir. **Sur R6** permet de vérifier l’ajustement du masque sur la tête, y compris les zones transparentes. Choisir Normal, Woman ou Girl, puis le bouton silhouette pour voir le corps entier. Le maillage importé par ID garde sa taille d’origine sur le personnage.

**Vignette** estime le cadrage du catalogue à partir du dernier modèle vérifié. Le libellé **Caméra UGC** indique que Rayro a retrouvé la caméra et sa cible dans le fichier Roblox. Sans ces données, la vue de face sert de référence. **120 px** réduit l’affichage pour contrôler la lisibilité. Le téléchargement reste un PNG de 420 × 420 px. Le rendu peut varier dans Roblox. Les réglages de l’aperçu restent locaux et ne modifient jamais la [vignette enregistrée dans le modèle](https://create.roblox.com/docs/marketplace/custom-thumbnails).

Pour une texture reconnue, **Réutiliser l’image** conserve son ID Roblox. Rayro compare les pixels visibles sur l’appareil avec les masques de la place et les images dont Roblox a confirmé la création dans le groupe. Il vérifie la correspondance avec le fichier original avant de proposer un choix. Le nom, le modèle et la description restent modifiables. L’ID repris est celui de la texture. La création d’un nouvel accessoire conserve ses propres étapes et frais. En cas de doute, garder le nouveau PNG.

Pour une série, choisir directement plusieurs fichiers dans le sélecteur de photos ou toucher **Plusieurs masques**. Jusqu’à 12 textures peuvent partager le modèle de la place. Le récapitulatif permet de reprendre ensemble les images qui ont une seule correspondance vérifiée et indique le nombre de nouveaux PNG. Vérifier chaque aperçu 3D, ajuster les noms et les descriptions puis choisir **Brouillons**, **Maintenant** ou **Programmer**. Le serveur inscrit toute la série dans la file en une opération. Les dates sont calculées dans le fuseau affiché avant confirmation. Un rythme quotidien conserve l’heure locale à travers le passage à l’heure d’été. En cas de coupure, reprendre le même envoi conserve les identifiants. Chaque préparation Roblox reste indépendante et peut être reprogrammée ou annulée avant son départ.

Dans **File d’envoi**, rechercher un masque par nom ou ID, changer le tri ou choisir un état. Dès qu’une date est programmée, **Voir le planning** affiche le mois et les masques par journée. Les flèches autour du jour sélectionné sautent à la préparation précédente ou suivante. Appuyer sur l’horloge d’un masque pour le déplacer. En voyage, les boutons des fuseaux permettent de comparer l’agenda du groupe à celui du téléphone. Sur un jour libre ou déjà occupé, **Préparer à cette date** remplit la date de création. Vérifier l’heure avant de confirmer. **Calendrier (.ics)** télécharge une copie des dates à venir correspondant aux filtres, sans mise à jour automatique.

**File d’envoi → Modifier** permet de corriger un masque en brouillon ou programmé. On peut remplacer le PNG, réutiliser un ID, corriger le nom ou la description et changer la date. La position dans la série reste la même. La programmation actuelle continue tant que tu n’as pas enregistré. **Remettre en brouillon** annule le départ. Si un autre appareil a enregistré un changement ou si le serveur a déjà démarré, **Garder une copie en brouillon** préserve ta saisie sans écraser la version en cours.

**Voir la série → Planifier la série** modifie ensemble les préparations cochées. On peut les remettre en brouillon ou les répartir à partir d’une nouvelle date. Si un masque a changé depuis un autre appareil ou si une préparation a commencé entre-temps, Rayro conserve les données et demande un rechargement. **Montage** reprend l’ordre des masques de la série hors annulations et laisse vérifier chaque plan avant son insertion.

**Historique de la préparation** affiche les étapes enregistrées par le serveur, avec l’heure de l’appareil, les reports et la version de place confirmée. Une lecture temporairement interrompue peut reprendre jusqu’à quatre fois. Si la réponse à une sauvegarde se perd, Rayro vérifie la dernière version de la place sans renvoyer la modification. En cas de doute sur la création d’une image ou d’un maillage, la file attend une vérification dans le Creator Hub avant tout nouvel envoi de ce fichier.

Dans **Profils et accès → Groupe → Fuseau de l’atelier**, choisir une ville de référence pour le groupe, ou suivre l’appareil. Le bouton près de la date permet de changer de fuseau pour une seule programmation en gardant l’heure saisie. En voyage, l’équivalent sur l’appareil s’affiche en dessous. Un rythme quotidien garde la même heure dans le fuseau choisi. Un rythme horaire garde un intervalle de 60 minutes. Le planning signale les heures qui n’existent pas et permet de distinguer les deux passages pendant le changement d’heure d’automne. Changer de fuseau dans le profil ne déplace aucune préparation déjà enregistrée.

1. Vérifier l’aperçu puis enregistrer un brouillon, lancer la préparation ou la programmer. Les dates sont enregistrées en temps absolu. Dans la file, **Dupliquer** réutilise l’ID si l’image a déjà été créée. Pour remplacer cette image, charger un autre fichier.
2. À l’échéance, le serveur ouvre une [tâche Luau sur Roblox](https://create.roblox.com/docs/cloud/reference/features/luau-execution). Il teste le modèle et la caméra sur une copie isolée avant l’envoi. Une texture locale devient un asset Image du groupe. L’envoi fixe le montant maximal à zéro Robux avec `expectedPrice`. Les maillages facultatifs utilisent la clé de la tâche Luau.
3. Rayro clone `Workspace.template`, conserve `ThumbnailConfiguration`, règle le nom, le type Face et `Handle.Mesh.TextureId`. Le moteur sauvegarde la nouvelle version sans la publier dans l’expérience. Rayro relit ensuite la version la plus récente dans une autre session Roblox avant d’afficher le résultat. Activer les sauvegardes par API dans les réglages de la place et fermer les sessions Team Create qui bloquent [SavePlaceAsync](https://create.roblox.com/docs/reference/engine/classes/AssetService#SavePlaceAsync).
4. **Submit in Studio** signifie que la copie est prête. Depuis le téléphone, ouvrir **Open submission in Studio**. Rayro charge une copie isolée du fichier exporté par Roblox avec la caméra et l’attache d’origine. Choisir **Open upload** dans le panneau Rayro, **Plugins → Upload** ou faire un clic droit sur l’accessoire dans Explorer et choisir **Save to Roblox → Avatar Asset → Face Accessory**. Vérifier le groupe, le nom, la description, la vignette et les frais. Roblox exige [une soumission dans Studio avant modération](https://create.roblox.com/docs/marketplace/publish-to-marketplace). L’[API Assets](https://create.roblox.com/docs/cloud/guides/usage-assets) ne crée pas directement cette fiche Marketplace.
5. Tant que le masque n’est pas soumis, **Retirer de la place** permet d’enlever uniquement sa copie vérifiée de Workspace. L’image Roblox et les anciens masques sont conservés. Le serveur recherche une nouvelle fiche correspondante pendant sept jours lorsque la détection est activée. L’archivage automatique exige le même groupe, le même nom, le même type, le même maillage et la même texture. En cas de doute, vérifier puis associer l’ID dans la file. La copie rejoint `Workspace.old` à trois studs vers la droite du dernier masque, sur l’axe +Z de cette place.
6. Après modération, ouvrir **Mise en vente**. Sans clé Marketplace, sélectionner le masque ou coller son lien pour ouvrir sa fiche dans le Creator Hub. Dans **Manage Item**, utiliser **Schedule Sale** pour [programmer la vente dans les 30 jours](https://create.roblox.com/docs/marketplace/publish-to-marketplace#schedule-item-sale). Ces liens sont également disponibles dans l’analyse d’un objet, avec les statistiques officielles des plateformes et pays de vente.
7. En mode manuel, avec une clé Marketplace autorisée à publier, la première mise en vente d’un accessoire non limité du groupe passe par un récapitulatif du prix, des frais et du payeur, puis une confirmation avec le code propriétaire. Un résultat incertain bloque les répétitions. Vérifier le Creator Hub avant toute nouvelle opération. Roblox distingue les frais de soumission et l’avance de publication. La date de préparation et la date de mise en vente sont deux actions séparées.

La préparation et l’archivage tournent côté serveur. Le [Studio distant](remote/README.md) s’ouvre à la demande dans un environnement Linux privé du compte Modal du propriétaire. Studio est déjà installé et utilise Wine. La programmation des préparations fonctionne même si le Mac et le téléphone sont éteints. La première soumission d’un nouvel accessoire nécessite de se connecter et de confirmer dans Studio. Toucher **Open submission in Studio** sur la fiche du masque prêt dans la file. **Studio distant** en haut de page permet aussi d’essayer le modèle de référence. Jusqu’à six masques prêts peuvent s’ouvrir dans une même session, avec une sélection et une confirmation distinctes dans Studio. Le téléchargement du fichier `.rbxm` permet aussi de l’ouvrir dans un autre Studio.

## Autorisations Roblox

Les clés se saisissent dans **Profils et accès → Roblox** sur l’instance privée. Les champs laissés vides conservent leurs valeurs. Le bouton de suppression permet de retirer une clé. Les clés sont chiffrées en AES-GCM et ne sont jamais renvoyées au navigateur. Les accès doivent appartenir au bon utilisateur et au bon groupe.

| Champ | Droits à limiter au besoin réel |
| --- | --- |
| Textures PNG du groupe | `asset:write` restreint à un seul créateur. Roblox autorise aussi la modification d’assets avec ce droit. Rayro réserve la clé à la création d’une nouvelle Image PNG et au suivi de son opération. Le serveur fixe le groupe depuis le profil et refuse les autres formats. |
| Objets 3D protégés | Lecture publique par défaut. Clé distincte et facultative pour `legacy-asset:manage` ou `thumbnail:read`, selon les fichiers. |
| Place UGC | `universe.place:read`, `universe.place.luau-execution-session:read` et `universe.place.luau-execution-session:write` sur l’univers UGC, avec les droits nécessaires à la sauvegarde. |
| Nouveaux maillages 3D | Clé facultative distincte pour créer un nouveau Mesh depuis un OBJ ou GLB avec les droits de la tâche Luau et de création d’assets du groupe. Sans cette clé, un OBJ ou GLB est disponible en aperçu, en brouillon et au montage. Le modèle habituel et les ID de maillage existants restent utilisables. |
| Marketplace | `marketplace.item:read` pour consulter les créations et les frais. Ajouter `marketplace.item:write` pour reprogrammer une vente et `marketplace.item:publish` uniquement pour permettre les publications payantes. |

[Gestion des clés](https://create.roblox.com/dashboard/credentials) · [Liste des autorisations](https://create.roblox.com/docs/cloud/reference/scopes)

## Développement

Utiliser Node.js 22.13 ou une version ultérieure compatible. Sur un nouveau poste de développement, créer **des secrets de test distincts de la production** dans un nouveau dossier voisin du dépôt.

```sh
npm ci
node scripts/init.mjs ../rayro-local
cp ../rayro-local/vault.env .dev.vars
npm run check
npm run dev
```

Le serveur local répond sur `http://127.0.0.1:8787`. Le code est dans `../rayro-local/owner.code`. Vite compile les vues et Wrangler sert le résultat avec l’API. Relancer `npm run build` après une modification de l’interface.

- `npm run check` lance TypeScript, les tests unitaires et d’intégration, la compilation et une simulation Wrangler. Les requêtes Roblox des tests de file et de paiement sont simulées dans Miniflare.
- `npm run format` formate le code TypeScript, Vue et JavaScript.
- Après `npm run build` et l’installation de Chromium et WebKit avec Playwright, `node scripts/studio-resume.mjs` simule une coupure réseau, une fermeture sans réponse, une réduction pendant le lancement et une reprise après rechargement. Ce test local intercepte toutes les requêtes. Il fonctionne sans identifiant et sans service distant.
- Pour tester les trois R6 avec la bibliothèque installée, lancer `npx playwright install chromium webkit` puis `npm run smoke -- http://127.0.0.1:8787 < ../rayro-local/owner.code`. Ce test utilise une session temporaire et intercepte les écritures de projets. Il vérifie aussi la lecture sur une connexion ralentie.

### Bibliothèque privée

Les fichiers R6, les textures, le maillage, les données de vente, les sauvegardes et les secrets restent hors de Git et hors du dossier public. L’application en ligne charge le R6 automatiquement. Pour initialiser une autre instance depuis une sauvegarde privée, utiliser le script suivant avec des chemins privés hors du dépôt. Remplacer `ORIGINE` par l’adresse exacte du Worker, sans barre finale.

```sh
node scripts/library.mjs backup "$ORIGINE" ../rayro-sauvegarde < ../rayro-prod/owner.code
node scripts/library.mjs verify "$ORIGINE" ../rayro-sauvegarde < ../rayro-prod/owner.code
node scripts/library.mjs install http://127.0.0.1:8787 ../rayro-sauvegarde < ../rayro-local/owner.code
```

La commande de sauvegarde crée un nouveau dossier privé et des sommes SHA-256. Elle couvre la bibliothèque, pas les ventes ni les projets. L’installation vérifie les fichiers et refuse les conflits par défaut. Le script `scripts/pack-r6.mjs` sert uniquement à reconstruire le pack à partir du contenu Studio et des maillages détenus par le créateur. Il utilise Python 3 pour lire les articulations R6.

### Déploiement Cloudflare

L’instance existante conserve le nom du Worker, sa migration SQLite et ses secrets. `npm run deploy` exécute les contrôles, déploie le Worker puis compare les fichiers servis aux fichiers compilés. Les fichiers des cinq dernières versions restent accessibles aux onglets ouverts. En cas de nouveaux fichiers, une première étape les déploie et les vérifie avec l’ancienne page, avant que la seconde publie et vérifie la nouvelle page. Une erreur pendant la première étape laisse l’ancienne page en place.

Pour reprendre les déploiements sur une autre machine, partir du commit en ligne, installer les dépendances avec `npm ci`, lancer `npm run build` puis `node scripts/publish.mjs --adopt-live "$ORIGINE"` avec l’adresse HTTPS du Worker. La commande vérifie la page et les empreintes des fichiers en lecture seule. La copie locale de cette version dans `.wrangler/rayro-releases/` permet ensuite les transitions en deux étapes. Revenir au code à livrer avant de lancer `npm run deploy`.

Pour un **nouveau compte Cloudflare vide uniquement**, lancer `npx wrangler login`, créer une nouvelle paire avec `node scripts/init.mjs ../rayro-prod`, compiler avec `npm run build`, déployer la première version avec `npx wrangler deploy`, puis charger les deux secrets avec `npx wrangler secret bulk ../rayro-prod/vault.env`. Installer ensuite la bibliothèque privée et vérifier le déploiement. L’API refuse les connexions tant que les deux secrets ne sont pas présents.

Conserver une sauvegarde confidentielle de `VAULT_KEY`. La remplacer sans migration rendrait les clés Roblox illisibles et modifierait les pseudonymes des acheteurs. Pour révoquer un code divulgué, remplacer uniquement `ACCESS_HASH` par l’empreinte SHA-256 en base64 d’un nouveau code aléatoire et fermer les sessions. Ne jamais joindre de fichier d’accès, de relevé ou de clé à un commit.
