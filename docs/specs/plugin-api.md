# Spec — API plugin (contrat initial)

Paquets publics : `@chatgpt-mod/sdk` et `@chatgpt-mod/ui`. Règle : [ADR 0006](../adr/0006-regle-d-or.md). Modèle : [ADR 0003](../adr/0003-modele-de-plugins.md).

## Un plugin

```tsx
import {
  Anchors,
  definePlugin,
  defineSetting,
  mount,
  Settings,
  Sidebar,
  type SidebarEntry,
  Slots,
  useSetting,
  useSidebarFilter,
} from "@chatgpt-mod/sdk"
import { SearchField } from "@chatgpt-mod/ui"
import { Schema } from "effect"
import { useMemo } from "react"

const Query = defineSetting("query", Schema.String, "")

const ProjectFilter = () => {
  const [query, setQuery] = useSetting(Query)
  const filter = useMemo(
    () => (query === "" ? null : (entry: SidebarEntry) => label(entry).includes(query)),
    [query],
  )
  useSidebarFilter(filter)
  return <SearchField value={query} onChange={setQuery} shortcut="mod+shift+f" />
}

export const plugin = definePlugin({
  id: "project-filter",
  inject: [Slots, Sidebar, Settings],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Sidebar.ProjectsHeader, ProjectFilter),
})
```

Un workspace de plugin (`plugins/<nom>`) déclare dans son `package.json` :

```json
{
  "exports": { ".": "./src/index.tsx" },
  "chatgptMod": { "id": "project-filter", "name": "Project filter", "entry": "src/index.tsx" }
}
```

Le module d'entrée exporte `plugin`. Dépendances autorisées : `@chatgpt-mod/sdk`, `@chatgpt-mod/ui`, `effect`, `react`.

## definePlugin

| Champ           | Rôle                                                                                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`            | Identifiant stable en kebab-case, clé de configuration et de réglages.                                                                                  |
| `name`          | Libellé (défaut : `id`).                                                                                                                                |
| `inject`        | Services requis (`Slots`, `Sidebar`, `Settings`, services d'autres plugins). Le plugin démarre quand ils sont tous publiés et s'arrête s'il en perd un. |
| `config`        | Schéma Effect appliqué à `config.json` → `plugins.<id>.config`. Erreur de décodage → état `failed`.                                                     |
| `setup(config)` | Effect qui installe le plugin. Tout ce qu'il acquiert dans son scope est libéré au déchargement, au rechargement ou à la perte d'un service.            |

`provide(Service, impl)` publie un service pour d'autres plugins jusqu'à l'arrêt du plugin. Un service n'a qu'un fournisseur.

États : `pending` (services manquants, listés dans `missing`), `active`, `failed` (`error` lisible). Recharger un plugin du même `id` dispose l'ancienne instance avant de démarrer la nouvelle ; ses dépendants s'arrêtent avant lui.

## Ancres

`mount(anchor, Component)` monte un composant React jusqu'à l'arrêt du plugin et renvoie `{ _tag: "Mounted" }` ou `{ _tag: "Unsupported", reason }` (le plugin reste actif). Les composants montés peuvent utiliser `useService`, `useSetting` et les autres hooks avec les services du plugin. Un composant qui plante est isolé (rendu vide, erreur journalisée).

| Ancre                            | id                        | Props           | Build 26.1201  |
| -------------------------------- | ------------------------- | --------------- | -------------- |
| `Anchors.App.Overlay`            | `app.overlay`             | —               | pris en charge |
| `Anchors.Sidebar.ProjectsHeader` | `sidebar.projects-header` | —               | pris en charge |
| `Anchors.Sidebar.ProjectRow`     | `sidebar.project-row`     | `{ projectId }` | à faire        |
| `Anchors.Window.TitleBar`        | `window.title-bar`        | —               | à faire        |
| `Anchors.Composer.Toolbar`       | `composer.toolbar`        | —               | à faire        |
| `Anchors.Message.Actions`        | `message.actions`         | `{ messageId }` | à faire        |
| `Anchors.Settings.Section`       | `settings.section`        | —               | à faire        |

## Services et hooks

| API                                                                                     | Contrat                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Slots.mount(anchorId, component)`                                                      | Utilisé via `mount`.                                                                                                                                                                               |
| `Sidebar.addFilter(filter)` / `useSidebarFilter(filter \| null)`                        | Garde les entrées acceptées par tous les filtres. Sémantique (`visibility`) : un chat est visible si lui ou son projet correspond ; un projet est visible s'il correspond ou garde un chat.        |
| `Settings` / `defineSetting` / `useSetting(setting)`                                    | Valeur JSON persistée par plugin, décodée par son schéma (valeur par défaut si absente ou invalide). Stockée aujourd'hui dans le `localStorage` du renderer ; passera par le pont main (ADR 0004). |
| `useService(Service)`                                                                   | Lit un service du plugin dans un composant monté ; erreur explicite s'il n'est pas dans `inject`.                                                                                                  |
| UI : `Button`, `SearchField`, `useShortcut("mod+shift+f", fn)`, `colorTokens`, `cssVar` | Composants qui suivent le thème Codex via ses variables CSS.                                                                                                                                       |

## Configuration (`%APPDATA%\chatgpt-mod\config.json`)

```json
{ "plugins": { "design-preview": { "enabled": false }, "project-filter": { "config": {} } } }
```

## Tests de plugin

`@chatgpt-mod/sdk/testing` fournit `testCore({ sidebar, unsupported })` : un cœur en mémoire (ancres rendues dans des éléments de test, sidebar sous forme de données, réglages en mémoire). `core.start(plugin)` charge le cœur et le plugin ; `core.anchor(id)`, `core.visibleSidebar()`, `core.stored` permettent de vérifier le comportement sans DOM Codex. Voir `plugins/project-filter/test`.

## Build et développement

`bun run build` produit `dist/plugins/<id>/{renderer.js, plugin.json}` (IIFE qui lit les modules partagés sur l'hôte). `bun run dev -- --port 9333` reconstruit à chaque modification et recharge la copie lancée avec `chatgpt-mod launch --dev --debug-port 9333`. Dans la console DevTools de la copie : `__chatgptMod.status()` et `__chatgptMod.diagnostics()`.

## Interdit dans un plugin (vérifié par le lint)

Import de `runtime`, `codex-adapter`, `loader`, `protocol`, `react-dom` ; globals `document`, `window`, `MutationObserver`, `localStorage`, `fetch`, `WebSocket`, `requestAnimationFrame`, `navigator`… S'il manque une capacité, elle s'ajoute dans le SDK et l'adaptateur.
