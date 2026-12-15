# RayroStudio · Vidéos

Monteur vertical R6. La composition et l’encodage s’exécutent dans le navigateur. Les requêtes serveur lisent les fiches du catalogue, les modèles et les textures accessibles publiquement. Aucune session Roblox ni extension n’est utilisée.

## Montage

1. Dans **Objets**, coller les liens ou ID, séparés par des espaces. Les modèles R6 rigides utilisent leurs attaches lorsqu’elles sont présentes. Les modèles R15 superposés et les maillages Draco ne sont pas pris en charge.
2. Les fichiers refusés par Roblox sont signalés individuellement. Pour un haut, un bas ou un visage, associer sa propre texture. Une texture de visage est projetée sur la tête, elle ne remplace pas la géométrie d’un masque UGC. L’association est réutilisable dans les autres blocs du projet.
3. Dans **Tenue**, choisir le torse, les couleurs, la rotation et la durée. Laisser le prix vide pour le total automatique quand tous les prix sont disponibles. Renseigner le code manuellement. Un code de tenue de jeu ne permet pas de déduire les ID du catalogue.
4. Dans **Montage**, importer le logo, la musique et l’écran de fin puis régler les fondus. La piste recommence si elle est trop courte.
5. Le brouillon reste local à ce navigateur. Utiliser le menu du projet pour télécharger un fichier .rayro et le reprendre ailleurs. Les fichiers peuvent contenir les médias de travail. Ne pas les verser sur GitHub.
6. L’export utilise WebCodecs avec H.264 et AAC, ou la capture du canevas avec MediaRecorder en MP4 ou WebM selon le navigateur.

## Publication

Le dépôt GitHub fournit les deux fichiers de la version Cloudflare Pages indépendante, RayroVideo.html et _worker.js. Placer les deux à la racine d’un nouveau projet Pages. Pour un site existant, conserver son serveur et ses autres fichiers. L’intégrateur privé /integration ajoute les pages sous /tiktok/ et garde les autres routes.

La version de développement est assemblée avec `bash scripts/build.sh`, puis testée avec `node scripts/test.mjs` (FFmpeg et FFprobe) et `node scripts/validate-artifact.mjs`.

## Sources

- [Mannequin R6 pour vêtements classiques de TransgenderLegend](https://devforum.roblox.com/t/3266204), partagé pour réutilisation libre. Le FBX contient un corps R6 et une tête. Son maillage est légèrement adapté au dépliage des vêtements.
- [Woman Torso, Roblox](https://www.roblox.com/catalog/86499666). Les autres objets appartiennent à leurs créateurs. Seuls les fichiers accessibles sont utilisables.
- [Format des maillages](https://devforum.roblox.com/t/326114) et [format binaire RBXM](https://dom.rojo.space/binary.html).
- Les mentions de licence Lucide et Feather sont incluses dans le code des icônes.
