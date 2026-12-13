# Documentation du SDK et guides des plugins

## Quand le SDK évolue

Une modification de `packages/sdk/src/` ou du manifeste `packages/sdk/package.json` doit s’accompagner d’un ajout ou d’une mise à jour Markdown dans `docs/specs/` ou `docs/sdk/`. Documenter les usages, prérequis, erreurs et limites observables dans la référence concernée. Pour une rupture, montrer la migration. Pour une correction interne, préciser la garantie et son test de régression. Un ADR peut expliquer la décision.

| Commande                             | Comparaison                                                                       |
| ------------------------------------ | --------------------------------------------------------------------------------- |
| `bun run docs:check`                 | Copie de travail face à `HEAD`, fichiers non suivis inclus                        |
| `bun run docs:check --staged`        | Changements SDK et références dans l’index face à `HEAD`                          |
| `bun run docs:check --base <commit>` | Copie de travail face à la révision indiquée, y compris les commits de la branche |

`bun run check` inclut le premier contrôle. Le hook local de pré-commit installé par `bun run hooks:install` utilise le deuxième. Les guides sont toujours lus sur disque. Le workflow GitHub compare la proposition de fusion au commit cible dans un checkout propre. Une suppression de page seule, un ADR seul ou un guide de plugin seul ne valident pas une modification du SDK. La revue vérifie que le texte mis à jour couvre réellement le changement.

## Publier le guide d’un plugin officiel

1. Déclarer le plugin dans `plugins/<id>/package.json` avec le manifeste `chatgptMod` utilisé par le build. Le nom du manifeste sert de titre au catalogue.
2. Écrire `plugins/<id>/docs/index.md` pour les utilisateurs. Partir d’une première action réalisable, expliquer les réglages, les décisions, les effets sur leurs données et les erreurs courantes.
3. Placer les autres pages Markdown et les illustrations dans ce dossier. Utiliser des liens relatifs entre les pages et un titre de niveau 1 par page. Voir le [guide d’Orchestrator](../../plugins/orchestrator/docs/index.md).
4. Lancer `bun run docs:check` puis `bun run docs:catalog`. Le plugin apparaît automatiquement dans le résultat JSON avec ses pages. Modifier ou retirer un guide modifie le prochain catalogue. Retirer le guide d’un plugin toujours présent fait échouer la vérification.

## Contrat du portail

Le [lecteur du catalogue](../../tools/devtools/src/docs/plugin-guides.ts) réutilise la [découverte des manifestes](../../tools/devtools/src/plugins/discovery.ts) et lit uniquement les fichiers. Il ignore les applications et les plugins de démonstration sous `plugins/examples/`. Il refuse les identifiants en double, un guide absent, une page vide et les liens locaux vers des fichiers manquants ou hors du guide. Le rendu contrôle aussi les ancres internes. Aucun site externe n’est interrogé.

Chaque entrée expose `id`, `title`, `path` relatif à la racine du dépôt et `pages`. Chaque page contient `path` relatif au guide, `title` et `text` en Markdown. Le tri est stable par identifiant de plugin, puis `index.md` arrive en tête de ses pages. Aucun bundle du plugin n’est exécuté.

Le [générateur React](../../apps/docs/src/build.ts) lance `bun run docs:catalog` depuis la racine et valide le JSON avec Effect Schema. Il ne dépend d’aucun paquet interne. Il lit aussi les spécifications sous `docs/specs/`, les références facultatives sous `docs/sdk/`, les ADR, la [feuille de route](../roadmap.md) et la version du manifeste du SDK. Les guides sont adressés par l’identifiant du manifeste sous `/plugins/<id>/`. Ainsi, `docs/parcours/debut.md` dans un plugin devient `/plugins/<id>/parcours/debut/`. Une collision de routes arrête la génération.

## Prévisualiser le portail

Depuis la racine du dépôt, avec les dépendances Bun installées, exécuter `bun run docs:dev` et ouvrir `http://127.0.0.1:4173/`. Utiliser `bun run docs:dev --port 4180` pour changer de port. Recharger la page pour relire les guides sur disque. Redémarrer le serveur après une modification du générateur React. Le serveur lie uniquement la boucle locale et sert le résultat en mémoire.

La rubrique SDK ouvre la référence et les [tests sans IA](testing-plugins.md). Plugins regroupe les guides d’utilisation par manifeste. Architecture rassemble les décisions. Pour trouver une signature ou une erreur, ouvrir la recherche avec Ctrl+K ou Cmd+K, sélectionner un résultat avec les flèches et valider avec Entrée. Échap ferme la recherche. Le thème suit le système au premier affichage et le choix manuel reste local au navigateur.

## Produire et contrôler les fichiers

1. Lancer `bun test --parallel ./apps/docs/test` pour vérifier le rendu, les liens, les entrées malformées, la recherche et les exports sur un dépôt factice.
2. Lancer `bun run docs:build`. Le générateur résout les liens puis vérifie les destinations du HTML avant d’écrire dans `apps/docs/dist/`. Une erreur indique la page et le lien à corriger. Une génération ne purge pas le dossier. Pour une livraison sans fichiers obsolètes, utiliser un checkout propre.
3. Servir le contenu de `apps/docs/dist/` à la racine d’une origine HTTP. Chaque route HTML correspond à un `index.html`. Les liens absolus depuis la racine et la lecture de `/search.json` nécessitent un serveur HTTP.

`/llms.txt` regroupe les sources Markdown par usage et indique la version du SDK. `/llms-full.txt` réunit ces mêmes textes pour la lecture hors ligne. Les fichiers Markdown restent accessibles à leur chemin dans le dépôt. Le HTML renvoie les lecteurs vers le dépôt pour les fichiers de code et de recherche.

## Déployer le portail avec Coolify

Depuis la racine du dépôt, lancer `docker compose -f docker/compose.yaml build` puis `docker compose -f docker/compose.yaml run --rm -p 127.0.0.1:8080:8080 docs`. Ouvrir `http://127.0.0.1:8080/`. L’image finale contient le serveur Caddy et les fichiers générés. Le service vérifie que l’accueil répond sur le port interne 8080.

Dans le projet Coolify `chatgpt-mod`, créer une application Docker Compose depuis la GitHub App de l’organisation. Utiliser le dépôt `at-tech-projects/chatgpt-mod`, le répertoire de base `/docker` et le fichier `/compose.yaml`. Le contexte de construction remonte à la racine pour lire les guides et les manifestes de tous les workspaces. Associer le domaine `https://chatgpt-mod.at-tech.cloud:8080` au service `docs`. Le proxy assure le HTTPS sur [chatgpt-mod.at-tech.cloud](https://chatgpt-mod.at-tech.cloud/) et transmet les requêtes au port 8080 du conteneur.

Activer **Deploy on push** sur la branche de production `main`, sans filtre de chemins. Chaque fusion et chaque envoi direct sur cette branche déclenchent une reconstruction. Après une fusion, comparer le commit dans les journaux de déploiement avec celui de GitHub, puis ouvrir le guide et `/search.json`. Si aucun déploiement ne démarre, vérifier la branche et la livraison de l’événement `push` de la GitHub App.

## Contenu accepté

- Utiliser des titres Markdown et des liens relatifs. Pour un titre `## Préparer le projet`, écrire `[Préparer](projet.md#preparer-le-projet)`. Les titres répétés reçoivent un suffixe à partir de `-1`.
- Conserver les illustrations d’un guide sous son dossier `docs/`. Les images locales PNG, JPEG, GIF, WebP et AVIF référencées sont copiées. Les images externes restent sous forme de texte alternatif.
- Pour un parcours illustré, placer un diagramme de séquence ou un organigramme dans un bloc de code `mermaid`. Décrire les décisions, les étapes et les erreurs dans le texte adjacent. Le portail génère une image locale avec `beautiful-mermaid`, affiche sa source et propose un agrandissement. La recherche et les exports pour agents conservent le Markdown. Vérifier le résultat en aperçu, le moteur statique prend en charge une partie de la syntaxe Mermaid.
- Les [séquences du SDK](orchestrator-sequences.md) décrivent les responsabilités et les services. Le [parcours utilisateur](../../plugins/orchestrator/docs/parcours.md) montre les choix et les résultats dans Codex. Pour chaque changement d’étape, vérifier les schémas des deux guides concernés.
- Le rendu utilise `Bun.markdown.react` avec HTML désactivé et des composants React pour les liens, tableaux, images et exemples. Le site affiche le code et permet sa copie. Il n’interprète ni HTML fourni par les auteurs ni MDX. Les fichiers Markdown bruts restent des entrées à traiter comme des données par tout consommateur.
