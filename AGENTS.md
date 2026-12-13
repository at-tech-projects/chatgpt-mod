# chatgpt-mod — conventions

Framework de mods pour l'app desktop Codex (Windows, paquet Store `OpenAI.Codex`). Lire `docs/adr` avant de modifier une frontière, et `docs/specs` avant de toucher au patcher ou à l'API plugin.

## Règles de sécurité (non négociables)

- Ne jamais écrire, renommer ou supprimer quoi que ce soit sous `C:\Program Files\WindowsApps`. L'install Store se lit seulement.
- Ne jamais arrêter un processus de l'app officielle (ChatGPT.exe sous WindowsApps) : c'est l'app dans laquelle l'utilisateur travaille. Pour la copie patchée, utiliser `bun run chatgpt-mod stop`, qui ne vise que `%LOCALAPPDATA%\chatgpt-mod`.
- Ne jamais laisser une copie dans `~/.codex/config.toml`, partagé avec l'app officielle (ADR 0024). Un test ou un outil qui touche à `~/.codex` passe par un chemin injecté (`Layout.codexConfigFile`, `CODEX_HOME` d'un dossier temporaire), jamais par le profil réel.
- Nettoyer les copies avec `bun run chatgpt-mod prune` (aperçu) ; `--yes` seulement à la demande de l'utilisateur.
- Pas de suppression récursive (la politique d'exécution les bloque) ; supprimer des fichiers précis.
- Dépôt distant : `github.com/at-tech-projects/chatgpt-mod` (public). Un agent ne pousse pas et ne force jamais l'historique sans demande explicite de l'utilisateur ; il travaille dans une branche ou un worktree.

## Règle d'or (ADR 0006)

- Un plugin n'importe que `@chatgpt-mod/sdk`, `@chatgpt-mod/ui` (sauf `KitHost`, réservé au cœur), `effect` et `react`. Il n'ajoute du front qu'en montant des composants React sur des ancres (`mount(Anchors.X, Component)`) et n'agit que via des services/hooks typés.
- Aucun sélecteur, classe, data-attribute, `querySelector`, `MutationObserver`, `localStorage`, canal IPC ni détail réseau dans un plugin. Le lint l'impose ; ne pas contourner.
- Toute connaissance du build Codex vit dans `packages/codex-adapter`, dans un profil par build (types et sélection dans `src/profiles.ts`, un dossier `src/profiles/<build>/` par famille), couverte par une fixture de contrat (`test/fixtures/<build>/`). Aucun nom de fichier ne contient de version : la version vit dans le dossier (`src/profiles/26-1201/theme.ts`, `test/profiles/26-1209/fidelity.test.tsx`) et le fichier porte un nom fonctionnel (`theme.ts`, `codex.html`, `witness.json`).
- Nouvelle capacité : contrat dans `packages/sdk` (ancre, service, hook), implémentation dans l'adaptateur, fake dans `@chatgpt-mod/sdk/testing`, puis seulement le plugin.

## Documentation obligatoire

- Toute modification, suppression ou addition dans `packages/sdk/src/` ou `packages/sdk/package.json` s’accompagne dans la même livraison d’une mise à jour des références techniques sous `docs/specs/` ou `docs/sdk/`. Décrire les signatures, les prérequis, les cas d’erreur, les limites par build et la migration si nécessaire. Pour un changement interne, préciser la garantie observable et le test qui la protège. Un ADR documente une décision d’architecture en complément.
- Un plugin officiel occupe `plugins/<id>/` et maintient son guide dans `plugins/<id>/docs/index.md`, avec ses pages complémentaires à côté. Toute évolution visible du plugin doit être décrite dans son guide. Écrire pour les personnes qui utilisent le plugin, avec parcours, décisions, effets sur les données, limites et récupération. Les exemples de `plugins/examples/` restent des exemples de développement.
- Le portail découvre automatiquement les manifestes des plugins officiels et leurs guides. Garder une seule source par page. Aucun import de code du plugin pour construire la documentation, ni copie du guide dans le site, ni liste manuelle à maintenir. Même catalogue pour la navigation, la recherche et les pages destinées aux agents.
- Exécuter `bun run docs:check` et `bun run check`. Avant un commit, vérifier aussi `bun run docs:check --staged`. Pour comparer une branche déjà commitée, passer `--base <commit-de-départ>`. Le contrôle du diff détecte les oublis, la revue vérifie que la documentation correspond au comportement livré. Voir le [contrat des guides](docs/specs/documentation.md) et la [feuille de route](docs/roadmap.md).
- Pour une nouvelle capacité de plugin, ajouter un scénario via le [simulateur sans IA](docs/specs/testing-plugins.md) lorsque la fonctionnalité est couverte. Distinguer une capacité simulée d’une garantie démontrée par le moteur officiel. Vérifier le [portail React](apps/docs/) avec `bun run docs:build`.

## Architecture

- Graphe des workspaces : ADR 0001, imposé par `no-restricted-imports` dans `.oxlintrc.json`. Ajouter une arête = modifier ce fichier et écrire un ADR court.
- `packages/runtime` reste sans DOM ni Codex. Le loader main process est la seule exception aux imports Node (ADR 0005), via ses adaptateurs.
- `packages/shared` regroupe des règles pures identiques dans plusieurs workspaces du cœur (ADR 0034 et 0035). Il ne dépend de rien, ne lit ni disque ni DOM et ne nomme aucun plugin.
- `packages/protocol` est un contrat entre composants installés : un changement incompatible incrémente `PROTOCOL_VERSION`.

## Conventions de code (stack bun-typescript-stack)

- Bun, TypeScript et Effect ; versions exactes, `bun.lock` commité.
- Code organisé par capacité ; chaque workspace expose une petite entrée publique (`exports`) ; graphe acyclique.
- Effect pour les entrées/sorties et les dépendances (services, layers, scopes), Schema aux frontières non fiables, erreurs typées, `Config` pour la configuration. Les API à base de Promise (Bun.build, WebSocket, Electron) sont enveloppées à leur frontière.
- Tests de comportement via les entrées publiques avec `bun:test` ; ressources temporaires et nettoyage par scope ; pas de réseau ni de mutation réelle dans la suite standard (`bun run test:live` est opt-in et en lecture seule). UI : Testing Library + user-event + Happy DOM, chargés seulement dans les fichiers qui en ont besoin.
- Configuration TypeScript, Oxlint, Oxfmt et Knip du dépôt : corriger à la source ; une exception doit être étroite et justifiée en commentaire.
- Docs et ADR en français ; code, identifiants et messages de commit en anglais.

## Commandes

- `bun run check` avant de déclarer un travail terminé (format, typecheck, lint type-aware, Knip ×2, tests). Les hooks de pré-commit et de pré-push (`bun run hooks:install`) complètent cette vérification.
- `bun run build`, `bun run codex-mod add <plugin_name>` (registre local signé), `bun run dev -- --port 9333`, `bun run chatgpt-mod <detect|install|status|launch|doctor|stop|repair-config|prune>`, `bun run devtools <status|eval|shot|reload> --port 9333`.
- Fidélité et régressions ([docs/specs/fidelity.md](docs/specs/fidelity.md)) : `bun run chatgpt-mod doctor` (conformité du cœur et fidélité du kit sur le build installé, rapports dans `<racine>\reports\<version>`), `bun run test:visual` / `bun run visual:update` (suite visuelle opt-in, hors de `check`), `bun run visual:snapshot --port <port>` (refiger le thème Codex). Un changement voulu du rendu du kit s'accompagne de `visual:update` et du commit des références.
- Nouveau build Codex : lancer `doctor`, corriger le profil indiqué par chaque contrôle `broken`, puis relancer `doctor`. Les références de fidélité et les composants retrouvés par l'adaptateur vivent dans `src/profiles/<build>/ui.ts`, les correspondances et surcharges du thème dans `src/profiles/<build>/theme.ts`. Un profil dérivé hérite des champs qu'il ne remplace pas. Pour une version inconnue, `selectProfile` renvoie le profil 26.1201 avec `exact: false`, sans les surcharges de 26.1209.
- Pour les sessions, `bun run test:session-live` lance le serveur du CLI Codex avec un profil jetable et un modèle simulé sur la boucle locale. `bun run test:session-store` utilise une copie temporaire vérifiée du CLI livré avec le Store. Voir [le contrôle des sessions](docs/specs/session-control.md) et [l’ADR 0025](docs/adr/0025-sessions-et-workflows.md).
- Essai live : `bun run build`, `bun run chatgpt-mod install`, `bun run chatgpt-mod launch --debug-port 9333`, `bun run devtools status --port 9333`, puis `bun run chatgpt-mod stop`. Journal du main process : `%LOCALAPPDATA%\chatgpt-mod\loader\loader.log`.
