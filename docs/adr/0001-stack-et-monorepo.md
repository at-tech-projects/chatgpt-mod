# 0001 — Stack et monorepo

- Statut : accepté
- Date : 2026-12-10

## Contexte

Le projet visait initialement l’application desktop Codex du Store Windows. La [copie de développement macOS](0033-portabilite-desktop.md) utilise désormais le même cœur. Le code tourne à quatre endroits : un outil en ligne de commande sur Bun (patcher, build, outils de dev), le main process Electron de l'app (loader), le renderer de l'app (hôte de plugins, adaptateur, plugins) et les tests. Plusieurs agents vont travailler en parallèle : il faut des frontières de paquets nettes et vérifiées par les outils.

## Décision

Monorepo Bun (workspaces, `linker = "isolated"`, versions exactes, `bun.lock` commité) basé sur le starter du skill bun-typescript-stack : Bun 1.4.4, TypeScript 7.0.2 avec @effect/tsgo, Effect 4.0.6, Oxlint type-aware, Oxfmt, Knip en deux passes, Lefthook, `bun:test`. React 19 pour l'UI, testé avec Testing Library et Happy DOM.

Les bibliothèques exposent leurs entrées par `exports`. Les exécutables et les bundles du loader ont aussi des manifestes de workspace, sans entrée importable. Le tableau indique les dépendances internes et inclut les exemples sous `plugins/examples/*`. Dans `.oxlintrc.json`, les règles `no-restricted-imports` imposent le graphe acyclique et interdisent les imports profonds (`@chatgpt-mod/x/src/...`). La règle [d’isolation](0034-partage-et-isolation.md) vérifie que les chemins relatifs restent dans leur workspace sous `apps/`, `packages/` et `plugins/`.

| Workspace                 | Rôle                                                               | Peut importer                                                                |
| ------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `packages/protocol`       | Contrat entre patcher, loader, hôte et build (constantes, schémas) | —                                                                            |
| `packages/shared`         | Règles internes pures ([ADR 0034](0034-partage-et-isolation.md))   | —                                                                            |
| `packages/runtime`        | Noyau de plugins (ADR 0003), sans connaissance de Codex            | —                                                                            |
| `packages/sdk`            | API publique des plugins (ADR 0006)                                | runtime, shared                                                              |
| `packages/ui`             | Kit UI React public                                                | —                                                                            |
| `packages/codex-adapter`  | Connaissance du build Codex (ADR 0006), interne                    | sdk, shared, ui (runtime et scripted-model en test)                          |
| `packages/cdp`            | Client CDP partagé (ADR 0017)                                      | —                                                                            |
| `packages/scripted-model` | Modèle scripté sur la boucle locale (ADR 0042)                     | —                                                                            |
| `packages/loader`         | Loader main process + hôte renderer (ADR 0004, 0005)               | protocol, runtime, sdk, ui, codex-adapter, shared                            |
| `apps/patcher`            | CLI `chatgpt-mod` (ADR 0002, 0015)                                 | protocol, cdp, shared                                                        |
| `apps/docs`               | Portail et lecture du catalogue JSON                               | —                                                                            |
| `apps/preview`            | Plugin de preview du design system                                 | sdk, ui                                                                      |
| `plugins/*`               | Plugins                                                            | sdk, ui (playwright dans `test/playwright/`)                                 |
| `tools/devtools`          | Build Bun.build et commandes CDP de dev                            | protocol, cdp                                                                |
| `tools/visual`            | Régression visuelle du kit (ADR 0017)                              | cdp, ui, preview (`preview/gallery`)                                         |
| `tools/playwright`        | Tests Playwright et copie réelle (ADR 0042)                        | protocol, shared, scripted-model, codex-adapter (`codex-adapter/onboarding`) |
| racine (`*.config.ts`)    | Configurations des outils du dépôt                                 | playwright (`playwright.config.ts` seulement)                                |

Une flèche pleine va du consommateur vers sa dépendance de production. La flèche pointillée désigne une dépendance de test. La configuration Playwright de la racine ne sert qu’à lancer les tests et a donc une flèche pointillée. Le portail lit le catalogue généré sans importer les plugins.

```mermaid
graph TD
  docs[apps/docs]
  patcher[apps/patcher] --> protocol
  patcher --> shared[packages/shared]
  loader --> shared
  devtools[tools/devtools] --> protocol
  devtools --> cdp[packages/cdp]
  patcher --> cdp
  visual[tools/visual] --> cdp
  visual --> ui
  visual --> preview
  loader[packages/loader] --> protocol
  loader --> runtime
  loader --> sdk
  loader --> ui
  loader --> adapter[packages/codex-adapter]
  adapter -. tests .-> runtime
  adapter --> sdk
  adapter --> shared
  adapter --> ui
  sdk --> runtime
  sdk --> shared
  preview[apps/preview] --> sdk
  preview --> ui
  plugins[plugins/*] --> sdk
  plugins --> ui
  playwright[tools/playwright] --> protocol
  playwright --> shared
  playwright --> model[packages/scripted-model]
  playwright -->|onboarding| adapter
  adapter -. tests .-> model
  plugins -. tests .-> playwright
  config[playwright.config.ts] -. tests .-> playwright
```

Un seul `tsconfig.json` à la racine couvre tous les workspaces (lib DOM + types Bun, `jsx: react-jsx`). Les environnements (Node/Electron, navigateur) sont séparés par le lint plutôt que par plusieurs projets TypeScript, ce qui garde `tsc -b` simple.

## Conséquences

- Ajouter une arête au graphe demande de modifier `.oxlintrc.json` et de l'expliquer dans un ADR court.
- Knip analyse chaque workspace ; `sdk` et `ui` sont déclarés « API publique » (leurs exports d'entrée n'ont pas besoin de consommateur interne, les plugins externes en sont les clients).
- `bun run check` exécute en parallèle docs:check, format, typecheck, lint, Knip (tout le code, puis production stricte) et tests.
- Le dossier `dist/` produit par `bun run build` n'est pas versionné.

## Alternatives écartées

- Un seul paquet avec des dossiers par fonctionnalité : impossible d'imposer qu'un plugin n'importe que l'API publique.
- Projets TypeScript séparés par environnement (références `tsc -b` avec `composite`) : plus lourd, et l'émission de déclarations imposée par `composite` n'apporte rien ici.
