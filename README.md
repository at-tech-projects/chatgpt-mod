# chatgpt-mod

Framework de mods pour l'app desktop Codex/ChatGPT sur Windows, dans l'esprit « tout est plugin » de DeepSeek Harness. Les plugins utilisent React et les services Effect. Le cœur prend en charge les différences entre builds de Codex.

![Suivi de six tickets dans Orchestrator sur le cœur de test](tools/visual/references/plugin-orchestrator-tracking-list-dark.png)

## Utiliser un plugin officiel

Le [guide d’Orchestrator](plugins/orchestrator/docs/index.md) explique comment préparer un projet, lancer plusieurs tickets et comprendre une attente. Le [catalogue](docs/specs/documentation.md) rassemble automatiquement les guides à partir des dossiers des plugins.

## Développer un plugin pour les sessions Codex

- [Portail de documentation](https://chatgpt-mod.at-tech.cloud/) avec recherche locale, pages du SDK et guides de plugins. Lancer `bun run docs:dev` ou générer les pages avec `bun run docs:build`. Voir la [feuille de route](docs/roadmap.md).
- [Simuler Codex sans IA](docs/specs/testing-plugins.md) avec le SDK de test et lancer les [scénarios Orchestrator](docs/specs/orchestrator/testing.md) avec `bun run test:e2e`.
- [Sessions et agents](docs/specs/session-control.md) couvre les tours, la filiation, les objectifs, la file, les plans et les revues du serveur Codex.
- Le [moteur de workflow](docs/specs/workflows.md), le [stockage versionné](docs/specs/storage.md) et les [vues React par conversation](docs/specs/session-surfaces.md) peuvent s’utiliser indépendamment.
- [Orchestrator V1](docs/specs/orchestrator/v1/index.md) ajoute les tickets par projet, l’inspecteur du chat et le suivi en onglet. Le [diagramme de séquence](docs/specs/orchestrator/sequences.md) distingue les services du cœur, les choix du plugin et les capacités disponibles dans Codex. Le chat initial conserve ses permissions. Sur Windows, le profil `26.1209.22210` propose un [contrôle local expérimental](docs/specs/parent-hooks.md) dans une conversation dédiée, avec un enfant natif par tâche et des worktrees autorisés. Le mode strict reste bloqué sur le moteur officiel.
- [Installation depuis le registre local](docs/specs/registry.md) explique la commande `codex-mod add <plugin_name>`. Le code chargé dans la page doit être de confiance.
- [Qualification des mises à jour](docs/specs/compatibility.md) distingue les tests disponibles des contrôles à ajouter avant d’activer les plugins sur un nouveau build.

## Plugins au lancement

La copie charge Orchestrator et le cœur par défaut. Pour inclure les exemples et la galerie « Design system » pendant une session, ajouter `--examples` à `launch`. Cette option respecte les désactivations des réglages. Après la mise à jour, exécuter `bun run build` et `bun run chatgpt-mod install` pour actualiser le chargeur.

## Essai sur macOS

Sur Apple Silicon avec Bun 1.4.4 et les outils en ligne de commande de Xcode, installer les dépendances avec `bun install`, puis lancer la copie depuis le terminal.

```sh
bun run build
bun run chatgpt-mod install
bun run chatgpt-mod launch --dev --automation
```

Ce test démarre avec un profil et un trousseau temporaires. `bun run chatgpt-mod launch --dev --automation --examples` ajoute les démonstrations. `bun run chatgpt-mod stop` ferme la copie et nettoie le profil jetable. Le lanceur retire les anciens bundles après un démarrage réussi. `bun run chatgpt-mod prune` liste les anciens bundles conservés et les profils jetables. Sur macOS, `--yes` retire seulement les profils jetables inactifs. Les anciens bundles restent tant que `launch` n’a pas constaté le démarrage. Pour conserver un profil de développement entre deux lancements, utiliser `bun run chatgpt-mod dev-keychain` une fois, puis `bun run chatgpt-mod launch --dev`. Le build expérimental demande encore la clé de stockage nommée comme celle de Codex. Le lancement sur le trousseau de session reste bloqué. Voir [le guide macOS](docs/specs/patcher.md#essai-sur-macos) et [l’architecture](docs/adr/0033-portabilite-desktop.md).

## Démarrage rapide sur Windows

Prérequis : Windows, l'app Codex installée depuis le Microsoft Store, Bun 1.4.4.

```powershell
bun install
bun run build                                   # dist/ : loader, hôte renderer, plugins
bun run chatgpt-mod install                     # copie patchée dans %LOCALAPPDATA%\chatgpt-mod
bun run chatgpt-mod launch                      # ajouter --examples pour les démonstrations
bun run chatgpt-mod stop                        # arrête la copie, jamais l'app officielle
bun run chatgpt-mod repair-config               # rend ~/.codex/config.toml à l'app officielle (ADR 0024)
bun run chatgpt-mod prune [--yes]               # anciennes copies et dossiers de test inutilisés (aperçu sans --yes)
```

Pour utiliser `codex-mod add orchestrator` depuis n’importe quel dossier, [lier la CLI locale](docs/specs/registry.md) avec `bun link --ignore-scripts` après le build.

Sur Windows, la copie utilise un profil de fenêtre séparé et partage les données Codex par défaut. Avec `launch --dev`, le dossier Codex, SQLite, les réglages et le profil de fenêtre restent dans le dossier `dev` de la copie. Utiliser `stop --dev` pour terminer cet essai. L’installation Store reste en lecture seule. La garde de configuration corrige les chemins après écriture avec une [limite de concurrence connue](docs/adr/0024-config-codex-partagee.md). Après une mise à jour, `launch` repatche et exécute un diagnostic informatif. Le remplacement de la zone agent est indisponible sur un profil de repli.

## Fidélité à Codex

Le kit UI réimplémente les composants de Codex sur des jetons qui suivent Codex en direct ; dans l'app, le cœur lui fournit aussi les glyphes et la forme des boutons de Codex. La conformité du cœur et l'écart du kit sont mesurés par build, et une suite visuelle protège le rendu du kit : [docs/specs/fidelity.md](docs/specs/fidelity.md).

## Développement

```powershell
bun run chatgpt-mod launch --dev --debug-port 9333   # charge loader et plugins depuis dist/
bun run dev -- --port 9333                           # rebuild + rechargement de la fenêtre
bun run devtools status --port 9333                  # état des plugins et des ancres
bun run devtools shot --port 9333 capture.png
bun run docs:dev                                     # portail React local
bun run docs:build                                   # site statique, recherche et index pour les agents
bun run test:e2e                                     # plugins dans le simulateur sans IA
bun run docs:catalog                                 # guides des plugins officiels en JSON
bun run docs:check                                   # guides, liens locaux et changements du SDK
bun run check                                        # documentation, format, types, lint, knip ×2, tests
bun run check:codex                                  # check, captures, patch en mémoire et serveur Store
bun run test:live                                    # patch en mémoire de l'app réelle (lecture seule)
bun run test:session-live                            # CLI Codex local, profil jetable et modèle simulé
bun run test:session-store                           # même parcours sur le CLI du paquet Store
bun run chatgpt-mod doctor                           # conformité du cœur et fidélité du kit sur ce build Codex
bun run test:visual                                  # captures du kit et des plugins (Edge ou Chrome headless)
```

## Écrire un plugin

Voir [l’exemple de badges de projet](plugins/examples/project-badges/src/index.tsx) et la [spec de l'API plugin](docs/specs/plugin-api.md). Un plugin déclare les services qu'il utilise, monte un composant React sur une ancre (`Anchors.Sidebar.ProjectRow` par exemple) et passe par les hooks du SDK. Le cœur gère le DOM de Codex conformément à la [règle d'or](docs/adr/0006-regle-d-or.md).

## Organisation

Pour lancer le lint et `bun run check`, utiliser une version de Node capable de charger la règle Oxlint en TypeScript (par exemple Node 24).

| Dossier                  | Contenu                                                          |
| ------------------------ | ---------------------------------------------------------------- |
| `apps/docs`              | Portail React des références, décisions et guides                |
| `apps/patcher`           | CLI `codex-mod` pour le patch, le registre et le diagnostic      |
| `apps/preview`           | Plugin de preview du design system (Ctrl+Alt+Maj+D)              |
| `packages/runtime`       | Noyau de plugins (inject, provide, scopes, rechargement)         |
| `packages/sdk`           | API publique des plugins : ancres, services, hooks, kit de test  |
| `packages/ui`            | Kit UI React public                                              |
| `packages/codex-adapter` | Connaissance du build Codex (interne)                            |
| `packages/loader`        | Loader du main process et hôte renderer                          |
| `packages/protocol`      | Contrat partagé (constantes, schémas)                            |
| `packages/shared`        | Règles internes communes aux workspaces du cœur (ADR 0034, 0035) |
| `packages/cdp`           | Client CDP partagé (devtools, doctor, suite visuelle)            |
| `plugins/examples`       | Un petit plugin d'exemple par capacité du cœur                   |
| `plugins/orchestrator`   | Plugin pilote du suivi de tâches et de la délégation par chat    |
| `tools/devtools`         | Build et commandes CDP de développement                          |
| `tools/visual`           | Captures du kit et des plugins sur un thème Codex figé           |
| `docs/adr`, `docs/specs` | Décisions et spécifications                                      |

Chaque plugin reste autonome. Le cœur et les applications découvrent les plugins par manifeste, sans importer leur code. Voir [le partage du code et l’isolation des plugins](docs/adr/0034-partage-et-isolation.md).

Ce dépôt reprend et restructure le prototype du 2026-12-10 (`Documents/Codex/2026-12-10/est-il/outputs/chatgpt-mods`).
