# chatgpt-mod — conventions

Framework de mods pour l'app desktop Codex (Windows, paquet Store `OpenAI.Codex`). Lire `docs/adr` avant de modifier une frontière, et `docs/specs` avant de toucher au patcher ou à l'API plugin.

## Règles de sécurité (non négociables)

- Ne jamais écrire, renommer ou supprimer quoi que ce soit sous `C:\Program Files\WindowsApps`. L'install Store se lit seulement.
- Ne jamais arrêter un processus de l'app officielle (ChatGPT.exe sous WindowsApps) : c'est l'app dans laquelle l'utilisateur travaille. Pour la copie patchée, utiliser `bun run chatgpt-mod stop`, qui ne vise que `%LOCALAPPDATA%\chatgpt-mod`.
- Ne jamais laisser une copie dans `~/.codex/config.toml`, partagé avec l'app officielle (ADR 0024). Un test ou un outil qui touche à `~/.codex` passe par un chemin injecté (`Layout.codexConfigFile`, `CODEX_HOME` d'un dossier temporaire), jamais par le profil réel.
- Nettoyer les copies avec `bun run chatgpt-mod prune` (aperçu) ; `--yes` seulement à la demande de l'utilisateur.
- Pas de suppression récursive (la politique d'exécution les bloque) ; supprimer des fichiers précis.
- Dépôt distant : `github.com/atinseau/chatgpt-mod` (privé). Un agent ne pousse pas et ne force jamais l'historique sans demande explicite de l'utilisateur ; il travaille dans une branche ou un worktree.

## Règle d'or (ADR 0006)

- Un plugin n'importe que `@chatgpt-mod/sdk`, `@chatgpt-mod/ui` (sauf `KitHost`, réservé au cœur), `effect` et `react`. Il n'ajoute du front qu'en montant des composants React sur des ancres (`mount(Anchors.X, Component)`) et n'agit que via des services/hooks typés.
- Aucun sélecteur, classe, data-attribute, `querySelector`, `MutationObserver`, `localStorage`, canal IPC ni détail réseau dans un plugin. Le lint l'impose ; ne pas contourner.
- Toute connaissance du build Codex vit dans `packages/codex-adapter`, dans un profil par build (`src/profiles.ts`), couverte par une fixture de contrat (`test/fixtures`).
- Nouvelle capacité : contrat dans `packages/sdk` (ancre, service, hook), implémentation dans l'adaptateur, fake dans `@chatgpt-mod/sdk/testing`, puis seulement le plugin.

## Architecture

- Graphe des workspaces : ADR 0001, imposé par `no-restricted-imports` dans `.oxlintrc.json`. Ajouter une arête = modifier ce fichier et écrire un ADR court.
- `packages/runtime` reste sans DOM ni Codex. Le loader main process est la seule exception aux imports Node (ADR 0005), via ses adaptateurs.
- `packages/protocol` est un contrat entre composants installés : un changement incompatible incrémente `PROTOCOL_VERSION`.

## Conventions de code (stack bun-typescript-stack)

- Bun, TypeScript et Effect ; versions exactes, `bun.lock` commité.
- Code organisé par capacité ; chaque workspace expose une petite entrée publique (`exports`) ; graphe acyclique.
- Effect pour les entrées/sorties et les dépendances (services, layers, scopes), Schema aux frontières non fiables, erreurs typées, `Config` pour la configuration. Les API à base de Promise (Bun.build, WebSocket, Electron) sont enveloppées à leur frontière.
- Tests de comportement via les entrées publiques avec `bun:test` ; ressources temporaires et nettoyage par scope ; pas de réseau ni de mutation réelle dans la suite standard (`bun run test:live` est opt-in et en lecture seule). UI : Testing Library + user-event + Happy DOM, chargés seulement dans les fichiers qui en ont besoin.
- Configuration TypeScript, Oxlint, Oxfmt et Knip du dépôt : corriger à la source ; une exception doit être étroite et justifiée en commentaire.
- Docs et ADR en français ; code, identifiants et messages de commit en anglais.

## Commandes

- `bun run check` avant de déclarer un travail terminé (format, typecheck, lint type-aware, Knip ×2, tests). Le hook pre-push (`bun run hooks:install`) ne le remplace pas.
- `bun run build`, `bun run dev -- --port 9333`, `bun run chatgpt-mod <detect|install|status|launch|doctor|stop|repair-config|prune>`, `bun run devtools <status|eval|shot|reload> --port 9333`.
- Fidélité et régressions ([docs/specs/fidelity.md](docs/specs/fidelity.md)) : `bun run chatgpt-mod doctor` (conformité du cœur et fidélité du kit sur le build installé, rapports dans `<racine>\reports\<version>`), `bun run test:visual` / `bun run visual:update` (suite visuelle opt-in, hors de `check`), `bun run visual:snapshot --port <port>` (refiger le thème Codex). Un changement voulu du rendu du kit s'accompagne de `visual:update` et du commit des références.
- Nouveau build Codex : `doctor`, corriger le profil indiqué par chaque contrôle `broken`, relancer `doctor` ; les références de fidélité et les composants de Codex retrouvés par l'adaptateur sont dans le profil (`profile-*-ui.ts`).
- Essai live : `bun run build`, `bun run chatgpt-mod install`, `bun run chatgpt-mod launch --debug-port 9333`, `bun run devtools status --port 9333`, puis `bun run chatgpt-mod stop`. Journal du main process : `%LOCALAPPDATA%\chatgpt-mod\loader\loader.log`.
