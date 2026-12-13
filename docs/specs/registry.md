# Installer un plugin du registre local

Depuis le dépôt compilé, `bun run codex-mod add <plugin_name>` installe un bundle local de confiance sous Windows ou macOS. Remplacer `<plugin_name>` par l’identifiant exact d’une entrée de `dist/registry.json`. La commande ne télécharge rien et n’exécute pas le JavaScript du bundle. Après `bun install` et `bun run build`, `bun link --ignore-scripts` rend aussi la CLI accessible depuis un autre dossier si le résultat de `bun pm bin -g` est dans le `PATH`. Ce lien utilise la CLI du dépôt et son dernier build local.

## Interpréter le résultat

La CLI écrit l’avertissement d’accès à la page partagée sur la sortie d’erreur. Le résultat JSON contient `id`, `version`, `status`, `required`, `enabled` et `effective`. `installed` signifie que le dossier a été publié. Un deuxième ajout des mêmes fichiers renvoie `unchanged`. Une désactivation existante reste en vigueur. Une configuration illisible ou invalide fait échouer l’ajout.

| Mode de lancement              | Dossier lu par le chargeur                          | Effet d’un ajout                                                                                                                          |
| ------------------------------ | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Windows, `launch`              | Par défaut `%APPDATA%\chatgpt-mod\plugins`          | Au prochain chargement de page si le plugin est activé. Les démonstrations demandent aussi `--examples`.                                  |
| Windows ou Mac, `launch --dev` | `dist/plugins` du build                             | L’ajout dans le dossier installé ne change pas le répertoire chargé en développement. Reconstruire les bundles puis recharger la fenêtre. |
| macOS, dossier installé        | `~/Library/Application Support/chatgpt-mod/plugins` | `add` peut y publier. Le [lanceur Mac](patcher.md#essai-sur-macos) refuse actuellement le lancement normal.                               |

`enabled` décrit le réglage lu lors de l’ajout. Il ne vérifie ni la présence du plugin dans la fenêtre ni le profil de développement qui sera utilisé ultérieurement.

## Origine et intégrité

1. Le [build](../../tools/devtools/src/build/registry.ts) indexe les workspaces découverts et compilés. Un dossier résiduel dans `dist/plugins` ne suffit pas pour entrer au catalogue. Chaque entrée indique l’identifiant, la version, le protocole, les droits requis, le booléen `bundled` et les SHA-256 de `plugin.json` et `renderer.js`.
2. Le build signe les octets de `dist/registry.json` avec une paire Ed25519 éphémère. La clé privée reste en mémoire. La CLI lit `dist/registry.sig` et la clé publique de confiance dans `apps/patcher/dist/registry.pub`. Rediriger `CHATGPT_MOD_DIST` sous Windows ne change pas la clé de confiance. Recompiler avec une nouvelle clé invalide les catalogues signés par la précédente.
3. La [résolution](../../apps/patcher/src/registry/catalog.ts) vérifie le nom demandé avant l’accès au registre. Elle refuse les noms de périphériques Windows réservés, un registre incomplet ou mal signé, un éditeur différent de `chatgpt-mod/local`, une entrée révoquée et les doublons de version d’un identifiant. Elle choisit la version numérique `majeur.mineur.correctif` la plus élevée compatible avec le protocole et sans droit supplémentaire.
4. Les deux fichiers doivent correspondre aux empreintes signées. Le manifeste doit respecter le schéma v1, sans propriété supplémentaire, avec l’identifiant, le protocole et la version retenus. Le build conserve une seule paire de fichiers physiques par identifiant.

## Livraison, activation et reprise

Pour les workspaces qui déclarent une entrée `chatgptMod`, la [règle de distribution](../../tools/devtools/src/plugins/distribution.ts) livre par défaut les exemples et les entrées d’application. Un workspace direct de `plugins/*` doit déclarer `chatgptMod.bundled: true` pour être livré automatiquement. La sélection des démonstrations au chargement est indépendante de `bundled`. `--examples` vaut pour le lancement en cours et respecte la désactivation dans les réglages.

Avec un registre signé, `install` vérifie les bundles par défaut avant de modifier la copie. Les versions incompatibles, les entrées révoquées et les dossiers hors catalogue sont écartés. Un dossier déjà occupé ou un identifiant déjà installé est préservé, même lors d’une réinstallation forcée sous Windows. Le champ `plugins` du manifeste Windows et `seeded` du résultat Mac indiquent uniquement les ajouts de cette installation.

**Ancien build.** Sous Windows, `install` accepte aussi un build de confiance où le catalogue et sa signature sont tous deux absents. Il examine alors les dossiers contenant `renderer.js` et, si présent, leur manifeste. Ce mode historique ne distingue pas un dossier résiduel d’un bundle voulu. `install` sur Mac et `add` sur les deux plateformes exigent un registre signé.

**Conflit.** [La publication](../../apps/patcher/src/registry/index.ts) prépare les deux fichiers dans un dossier temporaire voisin de la racine des plugins, relit leur contenu, revérifie la destination puis renomme le dossier. Un autre dossier déclarant le même identifiant ou des fichiers différents à destination bloquent `add`. Une interruption peut laisser un dossier temporaire hors de la découverte du chargeur. La commande ne met pas à jour une installation divergente et n’écrit pas les réglages.

La confiance repose sur les sources, les dépendances, le build et la clé de la CLI. Une révocation empêche un nouvel ajout sans désinstaller ni surveiller du code déjà publié. Une signature ne démontre ni le confinement du code chargé dans la page ni la [compatibilité de la fenêtre](compatibility.md).

Les [tests du registre](../../apps/patcher/test/registry.test.ts) utilisent des catalogues et des profils temporaires pour vérifier la signature, les empreintes, la sélection de version, les conflits et la conservation des réglages. Les [tests du chargeur](../../packages/loader/test/inject.test.ts) couvrent séparément la sélection et l’injection.
