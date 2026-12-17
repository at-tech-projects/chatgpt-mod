# chatgpt-mod — conventions

Framework de mods pour Codex Desktop. Windows utilise le paquet Store `OpenAI.Codex`. macOS propose une copie expérimentale avec profil de développement privé. Lire `docs/adr` avant de modifier une frontière et les références de `docs/specs` avant de toucher au patcher ou à l’API publique.

## Règles de sécurité (non négociables)

- Ne jamais écrire, renommer ou supprimer quoi que ce soit sous `C:\Program Files\WindowsApps`. L'install Store se lit seulement.
- Ne jamais arrêter un processus de l'app officielle (ChatGPT.exe sous WindowsApps) : c'est l'app dans laquelle l'utilisateur travaille. Pour la copie patchée, utiliser `bun run chatgpt-mod stop`, qui ne vise que `%LOCALAPPDATA%\chatgpt-mod`.
- Ne jamais laisser une copie dans `~/.codex/config.toml`, partagé avec l'app officielle (ADR 0024). Un test ou un outil qui touche à `~/.codex` passe par un chemin injecté (`Layout.codexConfigFile`, `CODEX_HOME` d'un dossier temporaire), jamais par le profil réel.
- Nettoyer les copies avec `bun run chatgpt-mod prune` (aperçu) ; `--yes` seulement à la demande de l'utilisateur.
- Pas de suppression récursive (la politique d'exécution les bloque) ; supprimer des fichiers précis.
- Dépôt distant : `github.com/at-tech-projects/chatgpt-mod` (public). Un agent ne pousse pas et ne force jamais l'historique sans demande explicite de l'utilisateur ; il travaille dans une branche ou un worktree.
- Sur macOS, laisser le bundle officiel en lecture seule et ne jamais arrêter son processus. Utiliser uniquement `stop` pour la copie. Un harnais ou un agent qui lance une copie jetable l’arrête avec `stop --run <id>`, qui laisse ouvertes les autres copies. Les essais du lanceur utilisent `--dev` avec trousseau privé et données de test. Ne pas présenter le trousseau de session à la copie ni le réinitialiser.

## Règle d'or (ADR 0006)

- Un plugin n'importe que `@chatgpt-mod/sdk`, `@chatgpt-mod/ui` (sauf `KitHost`, réservé au cœur), `effect` et `react`. Il n'ajoute du front qu'en montant des composants React sur des ancres (`mount(Anchors.X, Component)`) et n'agit que via des services/hooks typés.
- Aucun sélecteur, classe, data-attribute, `querySelector`, `MutationObserver`, `localStorage`, canal IPC ni détail réseau dans un plugin. Le lint l'impose ; ne pas contourner.
- Toute connaissance du build Codex vit dans `packages/codex-adapter`, dans un profil par build (types et sélection dans `src/profiles.ts`, un dossier `src/profiles/<build>/` par famille), couverte par une fixture de contrat (`test/fixtures/<build>/`). Aucun nom de fichier ne contient de version : la version vit dans le dossier (`src/profiles/26-1201/theme.ts`, `test/profiles/26-1209/fidelity.test.tsx`) et le fichier porte un nom fonctionnel (`theme.ts`, `codex.html`, `witness.json`).
- Nouvelle capacité : contrat dans `packages/sdk` (ancre, service, hook), implémentation dans l'adaptateur, fake dans `@chatgpt-mod/sdk/testing`, puis seulement le plugin.

## Documentation obligatoire

- Garder les références du SDK autonomes. Décrire les capacités, les signatures, les limites par plateforme et les exemples génériques sans nommer un plugin du dépôt ni reprendre ses règles métier. Les guides de `plugins/<id>/docs/` expliquent les usages et les données. N’y exposer un détail technique que s’il aide à décider, agir ou récupérer. Les choix internes et les scénarios d’ingénierie propres à un plugin vont sous `docs/engineering/<id>/`.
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

- `bun run build` compile le chargeur et les bundles et crée le registre local signé. `bun run codex-mod add <plugin_name>` installe un bundle de confiance. Le mode de développement des deux plateformes lit `dist/plugins`.
- `bun run check` inclut la documentation, le format, les types, le lint, les deux analyses Knip et les tests. Les hooks de pré-commit et de pré-push (`bun run hooks:install`) complètent cette vérification.
- **Windows.** `detect`, `install`, `status`, `launch` et `stop` gèrent la copie. `launch --dev` et `stop --dev` utilisent la configuration de développement. `doctor` mesure la conformité et la fidélité. Examiner les écarts avec les [règles de qualification](docs/specs/compatibility.md). `repair-config` et `worktrees` sont spécifiques à Windows.
- **macOS.** Après `install`, choisir `launch --dev --automation` pour un essai jetable ou `dev-keychain` puis `launch --dev` pour un profil persistant. `status` et les journaux renseignent sur le démarrage. Arrêter une copie jetable avec `stop --run <id>`, où `<id>` est le champ `run` du résultat de `launch`. `stop` sans option arrête toutes les copies, y compris la copie de développement persistante. Le [contrat du patcher](docs/specs/patcher.md) précise les différences de nettoyage et les chemins des journaux. Une recette avec un vrai modèle part toujours d’un profil jetable préparé avec `--seed`, puis se termine par `stop --run <id>` qui le supprime ([procédure](docs/engineering/orchestrator/testing.md#préparer-une-recette-réelle)).
- **Développement.** `bun run dev -- --port 9333` et `bun run devtools status --port 9333` ciblent une copie de développement lancée avec `--debug-port 9333`. Éviter toute interaction avec une fenêtre officielle.
- **Nouveau build.** Sous Windows, lancer `doctor`, corriger le profil de chaque contrôle `broken`, puis relancer `doctor`. Vérifier le profil sélectionné, sa fixture et ses limites avant de déclarer une capacité disponible. Les profils résident dans `packages/codex-adapter/src/profiles/<famille>/`. Une version inconnue reçoit le profil de repli `26.1201` avec `exact: false` et sans les surcharges de `26.1209`. Le [contrôle de fidélité](docs/specs/fidelity.md) distingue mesures en fenêtre et captures hors ligne. Un changement voulu du rendu du kit s’accompagne d’une revue des écarts, de `visual:update` sur la plateforme concernée et du commit des références avec le changement.
- **Contrôles optionnels sur installation réelle.** `test:live` lit la distribution de la plateforme et exerce le patch en mémoire. `test:session-live` utilise le serveur du CLI, un profil jetable et un modèle simulé en boucle locale. `test:session-store` nécessite Windows et utilise une copie temporaire vérifiée du CLI Store. Voir [le contrôle des sessions](docs/specs/session-control.md) et l’[ADR 0025](docs/adr/0025-sessions-et-workflows.md).
- **Tests Playwright.** `bun run test:ui` ouvre l’interface Playwright sur tous les scénarios. `bun run test:components` rend les vues des plugins avec les doubles du SDK dans Chromium. Sur macOS, `bun run test:desktop` lance chaque fichier `*.desktop.pw.ts` contre une copie jetable, avec un modèle scripté. Ailleurs, ces fichiers sont ignorés avec le motif affiché, faute de lancement jetable. Les scénarios désignent les surfaces par `run.surface("anchor:…")`, jamais par un sélecteur CSS. `bun run playwright:update` renouvelle les références d’images. Voir [les tests Playwright](docs/specs/desktop-testing.md) et l’[ADR 0042](docs/adr/0042-tests-sur-la-copie-reelle.md). Pour annoter les captures et transmettre un lot à un agent, utiliser le skill `playwright-review` et `bun run review` ([Atelier](docs/specs/review.md)). Les skills `.agents/skills/playwright-*` guident l’écriture d’un test de composant ou de bout en bout et le diagnostic d’un échec.
