# 0006 — Règle d'or : les plugins ne connaissent jamais le build Codex

- Statut : accepté
- Date : 2026-12-10

## Contexte

Codex est une app React aux classes Tailwind générées, sans API d'extension. Chaque version peut changer la structure du DOM, les attributs, les canaux IPC et les requêtes réseau. Si chaque plugin code ses propres sélecteurs et observateurs, chaque mise à jour de Codex casse tous les plugins, et ils se marchent dessus dans le DOM. Le modèle visé (DeepSeek Harness) est l'inverse : des plugins simples qui composent des services ; le cœur porte la complexité.

## Décision

Un plugin n'utilise que l'API publique : `@chatgpt-mod/sdk` (definePlugin, ancres, contrats de services, hooks React) et `@chatgpt-mod/ui` (composants React). Aucun sélecteur CSS, classe, data-attribute, `querySelector`, `MutationObserver`, nom de canal IPC ni détail réseau dans un plugin. Le seul moyen d'ajouter du front est de monter un **composant React** sur une **ancre** nommée et typée (`Anchors.Sidebar.ProjectsHeader`, `Anchors.Composer.Toolbar`, `Anchors.Message.Actions`, `Anchors.Settings.Section`, `Anchors.Window.TitleBar`, `Anchors.App.Overlay`…). Les données et comportements passent par des services typés (`Sidebar.addFilter`, `Settings` et les [événements de conversation](0012-evenements-et-niveaux-d-api.md)).

Découpage retenu :

- `packages/runtime` : noyau générique (plugins, services, scopes), interne, sans rien de Codex ;
- `packages/sdk` : API publique stable ; ré-exporte `definePlugin`/`provide` du runtime, définit `Anchors`, les contrats `Slots`, `Sidebar`, `Settings`, les hooks, la sémantique commune (`visibility`) et un kit de test (`@chatgpt-mod/sdk/testing`) ;
- `packages/codex-adapter` : interne, seul endroit qui connaît le build. Un **profil par famille de builds** (`profiles.ts` : sélecteurs, résolution des ancres) choisi d'après `app.getVersion()`. Il publie les services du SDK sous forme d'un plugin cœur ;
- `packages/ui` : composants publics, qui ne lisent que les variables CSS de thème.

Ce découpage en paquets plutôt qu'en module interne du runtime permet au lint d'imposer la frontière : les overrides de `.oxlintrc.json` interdisent à `plugins/**` et `apps/preview` d'importer autre chose que `sdk` et `ui`, interdisent `react-dom` et le kit de test dans leur code source, et y bannissent les globals `document`, `window`, `MutationObserver`, `localStorage`, `fetch`, `WebSocket`, `requestAnimationFrame`… Le runtime reste testable sans DOM, et l'adaptateur évolue au rythme des builds sans toucher à l'API publique.

## Conséquences

- Le cœur absorbe les changements de build : une nouvelle version de Codex se traite en ajoutant ou en ajustant un profil dans l'adaptateur, sans modifier les plugins.
- **Tests de contrat de l'adaptateur** : chaque profil a une fixture HTML de la structure réelle (`packages/codex-adapter/test/fixtures/<build>/`, noms fonctionnels comme `codex.html` ou `menu.html`) sur laquelle les ancres, la réinsertion après re-rendu et le filtrage sont testés ; en direct, `bun run devtools status` interroge `__chatgptMod.diagnostics()` pour savoir quelles ancres se résolvent dans l'app réelle.
- **Dégradation propre** : une ancre que le profil ne connaît pas renvoie `{ _tag: "Unsupported", reason }` et un avertissement ; le plugin reste actif. Pour une version inconnue de Codex, `selectProfile` sélectionne le profil historique 26.1201 avec `exact: false`. Un composant de plugin qui plante est isolé par une error boundary et n'affecte ni l'app ni les autres plugins.
- Une ancre peut exister dans le SDK sans être encore prise en charge : c'est le cas de toutes sauf `sidebar.projects-header` et `app.overlay` au 2026-12-10.
- Coût : toute nouvelle capacité commence dans le cœur (SDK + adaptateur + fixture) avant qu'un plugin puisse s'en servir.
- L’exemple historique `project-filter` déléguait à l’adaptateur la lecture du DOM, l’observation des nouveaux rendus et le masquage. Les [exemples actuels](../../plugins/examples) illustrent les usages des services et des ancres.

## Alternatives écartées

- Laisser les plugins manipuler le DOM avec des utilitaires partagés : ne protège pas des changements de build, et chaque plugin garde des sélecteurs.
- Mettre l'adaptateur dans le runtime : la frontière ne serait plus vérifiable par paquet, et le noyau dépendrait du DOM.
