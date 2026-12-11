# chatgpt-mod

Framework de mods pour l'app desktop Codex/ChatGPT sur Windows, dans l'esprit « tout est plugin » de DeepSeek Harness. Les plugins sont de petits composants React et des services Effect ; le cœur se charge de tout ce qui dépend du build de l'app.

![project-filter dans la copie patchée](docs/assets/live-project-filter.png)

## Démarrage rapide

Prérequis : Windows, l'app Codex installée depuis le Microsoft Store, Bun 1.4.4.

```powershell
bun install
bun run build                                   # dist/ : loader, hôte renderer, plugins
bun run chatgpt-mod install                     # copie patchée dans %LOCALAPPDATA%\chatgpt-mod
bun run chatgpt-mod launch                      # lance la copie (profil séparé)
bun run chatgpt-mod stop                        # arrête la copie, jamais l'app officielle
bun run chatgpt-mod repair-config               # rend ~/.codex/config.toml à l'app officielle (ADR 0024)
bun run chatgpt-mod prune [--yes]               # anciennes copies et dossiers de test inutilisés (aperçu sans --yes)
```

L'app officielle n'est jamais modifiée : la copie tourne à côté, connectée, avec les mêmes données Codex (`~/.codex`). Après une mise à jour Store, `launch` repatche tout seul et contrôle le nouveau build (`doctor`) : le rapport dit ce qui marche encore et quel profil mettre à jour.

## Fidélité à Codex

Le kit UI réimplémente les composants de Codex sur des jetons qui suivent Codex en direct ; dans l'app, le cœur lui fournit aussi les glyphes et la forme des boutons de Codex. La conformité du cœur et l'écart du kit sont mesurés par build, et une suite visuelle protège le rendu du kit : [docs/specs/fidelity.md](docs/specs/fidelity.md).

## Développement

```powershell
bun run chatgpt-mod launch --dev --debug-port 9333   # charge loader et plugins depuis dist/
bun run dev -- --port 9333                           # rebuild + rechargement de la fenêtre
bun run devtools status --port 9333                  # état des plugins et des ancres
bun run devtools shot --port 9333 capture.png
bun run check                                        # format, types, lint, knip ×2, tests
bun run test:live                                    # patch en mémoire de l'app réelle (lecture seule)
bun run chatgpt-mod doctor                           # conformité du cœur et fidélité du kit sur ce build Codex
bun run test:visual                                  # régression visuelle du kit (Edge ou Chrome headless)
```

## Écrire un plugin

Voir [plugins/project-filter](plugins/project-filter/src/index.tsx) et la [spec de l'API plugin](docs/specs/plugin-api.md). Un plugin déclare les services qu'il utilise, monte un composant React sur une ancre (`Anchors.Sidebar.ProjectsHeader`…) et passe par les hooks du SDK. Il ne touche jamais au DOM de Codex : c'est la [règle d'or](docs/adr/0006-regle-d-or.md).

## Organisation

| Dossier                  | Contenu                                                         |
| ------------------------ | --------------------------------------------------------------- |
| `apps/patcher`           | CLI `chatgpt-mod` : détection, copie, patch ASAR/exe, lancement |
| `apps/preview`           | Plugin de preview du design system (Ctrl+Alt+Maj+D)             |
| `packages/runtime`       | Noyau de plugins (inject, provide, scopes, rechargement)        |
| `packages/sdk`           | API publique des plugins : ancres, services, hooks, kit de test |
| `packages/ui`            | Kit UI React public                                             |
| `packages/codex-adapter` | Connaissance du build Codex (interne)                           |
| `packages/loader`        | Loader du main process et hôte renderer                         |
| `packages/protocol`      | Contrat partagé (constantes, schémas)                           |
| `packages/cdp`           | Client CDP partagé (devtools, doctor, suite visuelle)           |
| `plugins/project-filter` | Filtre des projets et chats de la sidebar                       |
| `plugins/examples`       | Un petit plugin d'exemple par capacité du cœur                  |
| `tools/devtools`         | Build et commandes CDP de développement                         |
| `tools/visual`           | Régression visuelle du kit (thème Codex figé, références PNG)   |
| `docs/adr`, `docs/specs` | Décisions et spécifications                                     |

Ce dépôt reprend et restructure le prototype du 2026-12-10 (`Documents/Codex/2026-12-10/est-il/outputs/chatgpt-mods`).
