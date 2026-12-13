# Documentation du SDK et guides des plugins

## Choisir une rubrique

| Public        | Où écrire                                                           | Contenu                                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Développement | `docs/specs/` et `docs/sdk/`                                        | Contrats génériques, prérequis, erreurs, capacités par build, exemples indépendants et tests. Voir [la composition de plusieurs services](../sdk/composition.md).       |
| Utilisation   | `plugins/<id>/docs/`                                                | Choix à l’écran, conséquences sur les données, limites et récupération. Expliquer une technique seulement si elle change une décision.                                  |
| Maintenance   | `docs/adr/`, `docs/engineering/`, cette page et la feuille de route | Décisions datées, détails internes, études de cas, mesures et objectifs à qualifier. Les observations archivées de `docs/research/` restent consultables dans le dépôt. |

Le portail vérifie les noms et identifiants des manifestes officiels dans le texte des pages SDK, exemples et liens compris. Il rejette aussi un lien local du SDK vers un guide ou une étude technique. La revue vérifie les choix métier qui ne comportent aucun nom propre. Les guides doivent pouvoir se lire sans connaissance de TypeScript ou du protocole.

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
3. Placer les autres pages Markdown et les illustrations dans ce dossier. Utiliser des liens relatifs entre les pages et un titre de niveau 1 par page.
4. Lancer `bun run docs:check` puis `bun run docs:catalog`. Le plugin apparaît automatiquement dans le résultat JSON avec ses pages. Modifier ou retirer un guide modifie le prochain catalogue. Retirer le guide d’un plugin toujours présent fait échouer la vérification.

## Contrat du portail

Le [lecteur du catalogue](../../tools/devtools/src/docs/plugin-guides.ts) réutilise la [découverte des manifestes](../../tools/devtools/src/plugins/discovery.ts) et lit uniquement les fichiers. Il ignore les applications et les plugins de démonstration sous `plugins/examples/`. Il refuse les identifiants en double, un guide absent, une page vide et les liens locaux vers des fichiers manquants ou hors du guide. Le rendu contrôle aussi les ancres internes. Aucun site externe n’est interrogé.

Chaque entrée expose `id`, `title`, `path` relatif à la racine du dépôt et `pages`. Chaque page contient `path` relatif au guide, `title` et `text` en Markdown. Le tri est stable par identifiant de plugin, puis `index.md` arrive en tête de ses pages. Aucun bundle du plugin n’est exécuté.

Le [générateur React](../../apps/docs/src/build.ts) lance `bun run docs:catalog` depuis la racine et valide le JSON avec Effect Schema. Il ne dépend d’aucun paquet interne. Il lit aussi les spécifications sous `docs/specs/`, les références sous `docs/sdk/`, les études sous `docs/engineering/`, les ADR, la [feuille de route](../roadmap.md) et la version du manifeste du SDK. Les guides sont adressés par l’identifiant du manifeste sous `/plugins/<id>/`. Ainsi, `docs/parcours/debut.md` dans un plugin devient `/plugins/<id>/parcours/debut/`. Une collision de routes arrête la génération.

## Prévisualiser le portail

Depuis la racine du dépôt, avec les dépendances Bun installées, exécuter `bun run docs:dev` et ouvrir `http://127.0.0.1:4173/`. Utiliser `bun run docs:dev --port 4180` pour changer de port. Recharger la page pour relire les guides sur disque. Redémarrer le serveur après une modification du générateur React. Le serveur lie uniquement la boucle locale et sert le résultat en mémoire.

La rubrique SDK ouvre la référence et les [tests sans IA](testing-plugins.md). Plugins regroupe les guides d’utilisation par manifeste. Architecture rassemble le projet, les études techniques et les décisions. Pour trouver une signature ou une erreur, ouvrir la recherche avec Ctrl+K ou Cmd+K, saisir les termes dans un ordre quelconque, filtrer éventuellement par rubrique, sélectionner un résultat avec les flèches et valider avec Entrée. Échap ferme la recherche. Le thème suit le système au premier affichage et le choix manuel reste local au navigateur.

## Produire et contrôler les fichiers

1. Lancer `bun test --parallel ./apps/docs/test` pour vérifier le rendu, les liens, les entrées malformées, la recherche et les exports sur un dépôt factice.
2. Lancer `bun run docs:build`. Le générateur résout les liens puis vérifie les destinations du HTML avant d’écrire dans `apps/docs/dist/`. Une erreur indique la page et le lien à corriger. Une génération ne purge pas le dossier. Pour une livraison sans fichiers obsolètes, utiliser un checkout propre.
3. Servir le contenu de `apps/docs/dist/` à la racine d’une origine HTTP. Chaque route HTML correspond à un `index.html`. Les liens absolus depuis la racine et la lecture de `/search.json` nécessitent un serveur HTTP.

### Lire le portail depuis un agent

- Commencer par `/llms.txt` pour identifier la version et les liens Markdown par rubrique. Les chemins commençant par `/` sont relatifs à la racine du portail.
- Charger `/llms-sdk.txt` pour développer sans guides ni historique du projet. Pour cibler une question, filtrer `/search.json` sur `audience` (`SDK`, `Plugins`, `Architecture`), puis lire `title`, `section`, `text` et le lien HTML `href` avec son ancre. La recherche locale ignore casse et accents et sépare les noms qualifiés comme `Sessions.createGuarded`. Elle affiche jusqu’à douze résultats avec un extrait du texte de chaque section.
- Utiliser `/llms-full.txt` pour les trois rubriques. Chaque chapitre commence par le chemin Markdown publié et la rubrique. Les liens vers le code et les recherches pointent vers le dépôt.
- Les sous-dossiers de `docs/specs/` sont aplatis dans les adresses historiques. Par exemple, `docs/specs/a/b.md` donne `/docs/specs/a-b.md` et `/sdk/a-b/`. Les études déplacées dans `docs/engineering/` sont publiées sous `/architecture/engineering/` avec leur arborescence. Les anciens liens HTML renvoient à la nouvelle adresse et les anciens fichiers Markdown indiquent le nouveau chemin.

## Déployer le portail avec Coolify

Depuis la racine du dépôt, lancer `docker compose -f docker/compose.yaml build` puis `docker compose -f docker/compose.yaml run --rm -p 127.0.0.1:8080:8080 docs`. Ouvrir `http://127.0.0.1:8080/`. L’image finale contient le serveur Caddy et les fichiers générés. Le service vérifie que l’accueil répond sur le port interne 8080.

Dans le projet Coolify `chatgpt-mod`, créer une application Docker Compose depuis la GitHub App de l’organisation. Utiliser le dépôt `at-tech-projects/chatgpt-mod`, le répertoire de base `/docker` et le fichier `/compose.yaml`. Le contexte de construction remonte à la racine pour lire les guides et les manifestes de tous les workspaces. Associer le domaine `https://chatgpt-mod.at-tech.cloud:8080` au service `docs`. Le proxy assure le HTTPS sur [chatgpt-mod.at-tech.cloud](https://chatgpt-mod.at-tech.cloud/) et transmet les requêtes au port 8080 du conteneur.

Activer **Deploy on push** sur la branche de production `main`, sans filtre de chemins. Chaque fusion et chaque envoi direct sur cette branche déclenchent une reconstruction. Après une fusion, comparer le commit dans les journaux de déploiement avec celui de GitHub, puis ouvrir le guide et `/search.json`. Si aucun déploiement ne démarre, vérifier la branche et la livraison de l’événement `push` de la GitHub App.

## Contenu accepté

- Utiliser des titres Markdown et des liens relatifs. Pour un titre `## Préparer le projet`, écrire `[Préparer](projet.md#preparer-le-projet)`. Les titres répétés reçoivent un suffixe à partir de `-1`.
- Conserver les illustrations d’un guide sous son dossier `docs/`. Les images locales PNG, JPEG, GIF, WebP et AVIF référencées sont copiées. Les images externes restent sous forme de texte alternatif.
- Pour un parcours illustré, placer un diagramme de séquence ou un organigramme dans un bloc de code `mermaid`. Décrire les décisions, les étapes et les erreurs dans le texte adjacent. Le portail génère une image locale avec `beautiful-mermaid`, affiche sa source et propose un agrandissement. La recherche et les exports pour agents conservent le Markdown. Vérifier le résultat en aperçu, le moteur statique prend en charge une partie de la syntaxe Mermaid.
- Distinguer les schémas de services, les séquences internes et les décisions visibles dans l’interface. Vérifier chaque flèche contre la commande ou le test correspondant, y compris les refus et les reprises.
- Le rendu utilise `Bun.markdown.react` avec HTML désactivé et des composants React pour les liens, tableaux, images et exemples. Le site affiche le code et permet sa copie. Il n’interprète ni HTML fourni par les auteurs ni MDX. Les fichiers Markdown bruts restent des entrées à traiter comme des données par tout consommateur.
