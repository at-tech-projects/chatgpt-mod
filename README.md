# chatgpt-mod

ChatGPT Mod permet d’étendre l’application desktop Codex avec des composants React et des services typés. Le patcher prépare une copie de l’application. Il prend en charge le paquet Microsoft Store sous Windows et propose un mode de développement expérimental sur macOS Apple Silicon. Les capacités du SDK dépendent du build desktop et du moteur de session.

## Choisir une documentation

| Je souhaite…                               | Point d’entrée                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Utiliser un plugin                         | [Guides du portail](https://chatgpt-mod.at-tech.cloud/plugins/). Le [guide utilisateur d’Orchestrator](plugins/orchestrator/docs/index.md) décrit les parcours de ce plugin.                                                                                                                                                                                                                                                         |
| Développer une extension                   | [API publique](docs/specs/plugin-api.md), [kit UI](docs/specs/ui-kit.md) et [simulateur sans IA](docs/specs/testing-plugins.md). Pour piloter des conversations, commencer par [la composition des services](docs/sdk/composition.md) et les [sessions](docs/specs/session-control.md), puis les [surfaces React](docs/specs/session-surfaces.md), les [workflows](docs/specs/workflows.md) ou le [stockage](docs/specs/storage.md). |
| Comprendre l’implémentation d’Orchestrator | [Dossier d’ingénierie](docs/engineering/orchestrator/index.md), [séquences](docs/engineering/orchestrator/sequences.md), [scénarios de test](docs/engineering/orchestrator/testing.md) et [contrat d’exécution](docs/engineering/orchestrator/v1/index.md).                                                                                                                                                                          |
| Installer ou diagnostiquer la copie        | [Commandes du patcher](docs/specs/patcher.md), [registre local signé](docs/specs/registry.md), [compatibilité par build](docs/specs/compatibility.md) et [fidélité visuelle](docs/specs/fidelity.md).                                                                                                                                                                                                                                |

Le [portail](https://chatgpt-mod.at-tech.cloud/) propose une recherche locale. Pour un agent, commencer par [l’index Markdown](https://chatgpt-mod.at-tech.cloud/llms.txt), puis lire les pages utiles. Pour développer une extension, [l’export SDK seul](https://chatgpt-mod.at-tech.cloud/llms-sdk.txt) rassemble les références techniques. [L’export complet](https://chatgpt-mod.at-tech.cloud/llms-full.txt) regroupe les pages en un fichier. Depuis le dépôt, `bun run docs:dev` sert le portail et `bun run docs:build` génère les pages et leurs index.

## Préparer le dépôt

À la racine, utiliser Bun 1.4.4, version déclarée dans [package.json](package.json).

```sh
bun install
bun run build
```

Le build produit le chargeur et les bundles dans `dist/` ainsi que le registre signé. Pour installer un bundle de confiance, utiliser `bun run codex-mod add <plugin_name>` en remplaçant le paramètre par son identifiant. Les scripts `codex-mod` et `chatgpt-mod` appellent le même patcher. Les exemples et la galerie sont masqués par défaut. Ajouter `--examples` à `launch` les rend disponibles pour ce lancement, sous réserve des désactivations explicites.

## Démarrage rapide sur Windows

Installer d’abord Codex depuis le Microsoft Store. Les commandes suivantes opèrent sur la copie sous `%LOCALAPPDATA%\chatgpt-mod`. L’installation Store reste en lecture seule.

```powershell
bun run codex-mod detect
bun run codex-mod install
bun run codex-mod launch
bun run codex-mod stop
```

Par défaut, la copie dispose de son propre profil Chromium et partage les données Codex. La [garde de configuration](docs/adr/0024-config-codex-partagee.md) répare les chemins après écriture. Pour développer avec un dossier Codex, une base SQLite et des réglages séparés, utiliser `launch --dev` puis `stop --dev`. Après une mise à jour du Store, `launch` prépare la copie manquante et tente un diagnostic informatif.

## Essai sur macOS

Prévoir la distribution officielle (par défaut `/Applications/ChatGPT.app`) et les outils en ligne de commande Xcode. Depuis le dépôt compilé, lancer les commandes suivantes.

```sh
bun run codex-mod detect
bun run codex-mod install
bun run codex-mod launch --dev --automation
bun run codex-mod stop
```

Ce parcours utilise un profil et un trousseau jetables. Pour conserver les données entre deux lancements, préparer un trousseau privé avec `dev-keychain` puis lancer `launch --dev`. Le lancement avec le trousseau de session est refusé. Après une mise à jour officielle, arrêter la copie puis refaire `install` avant `launch`. Le [guide macOS](docs/specs/patcher.md#essai-sur-macos) détaille le nettoyage et la récupération.

## Développer et vérifier

Un plugin déclare ses services et monte ses composants sur les ancres publiques. Le cœur prend en charge le DOM de Codex selon la [règle d’or](docs/adr/0006-regle-d-or.md). Les [consignes de contribution](AGENTS.md) décrivent les frontières de code et de documentation.

| Commande depuis la racine             | Usage                                                                                                                                                       |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run check`                       | Documentation, format, types, lint, Knip et tests. Utiliser une version de Node capable de charger les règles Oxlint en TypeScript.                         |
| `bun run test:e2e`                    | Scénarios sur simulateur, sans Codex ni modèle distant.                                                                                                     |
| `bun run test:visual`                 | Comparaison avec les captures de référence de la plateforme, dans Chromium.                                                                                 |
| `bun run docs:catalog`                | Catalogue JSON des guides officiels découverts dans le dépôt.                                                                                               |
| `bun run dev -- --port 9333`          | Reconstruction et rechargement d’une copie de développement déjà lancée avec `--debug-port 9333`.                                                           |
| `bun run devtools status --port 9333` | Diagnostic de la fenêtre de la copie en cours de développement.                                                                                             |
| `bun run check:codex`                 | Campagne Windows incluant les captures, le patch en mémoire et le CLI du Store. Les [contrôles disponibles sur Mac](docs/specs/compatibility.md) diffèrent. |

Le SDK public vit dans `packages/sdk` et le kit React dans `packages/ui`. Les profils desktop sont dans `packages/codex-adapter`, le chargeur dans `packages/loader` et la CLI dans `apps/patcher`. Le portail `apps/docs` publie les références du dépôt et les guides de `plugins/<id>/docs/`. Voir le [contrat de documentation](docs/specs/documentation.md).
