# Spec — API plugin

Paquets publics : `@chatgpt-mod/sdk` et `@chatgpt-mod/ui`. Règle : [ADR 0006](../adr/0006-regle-d-or.md). Modèle : [ADR 0003](../adr/0003-modele-de-plugins.md). Événements et niveaux d'API : [ADR 0012](../adr/0012-evenements-et-niveaux-d-api.md). Surfaces par build : [hooks.md](hooks.md). Kit UI : [ui-kit.md](ui-kit.md).

## Un plugin

```tsx
import { Anchors, Composer, definePlugin, mount, Slots, useComposer } from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"
import { Schema } from "effect"

const Snippet = () => {
  const { draft, insert } = useComposer()
  return (
    <Button
      variant="ghost"
      size="sm"
      title={`${draft.length} caractères`}
      onClick={() => void insert("Réponds en une phrase. ")}
    >
      Concis
    </Button>
  )
}

export const plugin = definePlugin({
  id: "composer-snippet",
  inject: [Slots, Composer],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Composer.Toolbar, Snippet),
})
```

Un workspace de plugin (`plugins/<nom>` ou `plugins/examples/<nom>`) déclare dans son `package.json` :

```json
{
  "exports": { ".": "./src/index.tsx" },
  "chatgptMod": { "id": "composer-snippet", "name": "Composer snippet", "entry": "src/index.tsx" }
}
```

Le module d'entrée exporte `plugin`. Dépendances autorisées : `@chatgpt-mod/sdk`, `@chatgpt-mod/ui`, `effect`, `react`. Exemples complets, un par capacité, avec leurs tests : [plugins/examples](../../plugins/examples).

## definePlugin

| Champ           | Rôle                                                                                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`            | Identifiant stable en kebab-case, clé de configuration et de réglages.                                                                                               |
| `name`          | Libellé (défaut : `id`), titre de la section de Paramètres du plugin.                                                                                                |
| `inject`        | Services requis. Le plugin démarre quand ils sont tous publiés et s'arrête s'il en perd un. Un composant ne peut lire (`useService`, hooks) que les services listés. |
| `config`        | Schéma Effect appliqué à `config.json` → `plugins.<id>.config`.                                                                                                      |
| `setup(config)` | Effect qui installe le plugin ; tout ce qu'il acquiert est libéré à l'arrêt.                                                                                         |

`provide(Service, impl)` publie un service pour d'autres plugins. États : `pending`, `active`, `failed`.

## Ancres

`mount(anchor, Component)` renvoie `{ _tag: "Mounted" }` ou `{ _tag: "Unsupported", reason }`. Les ancres à props sont rendues une fois par instance.

| Ancre                            | Props                                 | Emplacement (26.1201)                                       |
| -------------------------------- | ------------------------------------- | ----------------------------------------------------------- |
| `Anchors.App.Overlay`            | —                                     | calque au-dessus de la fenêtre                              |
| `Anchors.Window.TitleBar`        | —                                     | contrôles de fin de l'en-tête de l'écran (chat, page)       |
| `Anchors.Window.CaptionBar`      | —                                     | fin de la barre de la fenêtre, avant les boutons système    |
| `Anchors.Sidebar.ProjectsHeader` | —                                     | au-dessus de la liste des projets                           |
| `Anchors.Sidebar.ProjectRow`     | `{ projectId }`                       | fin du libellé de chaque projet                             |
| `Anchors.Composer.Toolbar`       | —                                     | après les boutons de gauche du composer                     |
| `Anchors.Message.Actions`        | `{ messageId, chatId, turnId, role }` | fin de la barre d'actions de chaque message                 |
| `Anchors.Settings.Section`       | —                                     | page « Mods » des Paramètres, une section titrée par plugin |

## Services et hooks

| Service (à mettre dans `inject`) | Effect                                                                                                  | React                                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `Events`                         | `on(event, handler, filtre?)`, `emit(event, payload)`, `defineEvent<A>(id)`                             | `useEvent(event, handler, filtre?)`                                                             |
| `ConversationState`              | `.current` (`Readable<ConversationSnapshot>`)                                                           | `useConversation()` → `{ chatId, running, lastTurn, items }` ; `useActiveChat()` → id ou null   |
| `Approvals`                      | `onApproval((request) => Approval.allow() \| deny() \| cancel() \| allowForSession() \| ask())`, `.log` | `useApprovalLog()`                                                                              |
| `Composer`                       | `transformPrompt(fn)`, `.setDraft`, `.insert`, `.draft`                                                 | `useComposer()`, `usePromptTransform(fn)`                                                       |
| `Workspace`                      | `.projects`, `.chats` (`Readable<Loadable<…>>`), `.refresh`                                             | `useProjects()`, `useChats({ projectId })`                                                      |
| `AgentSettings`                  | `.current`, `.models`, `.update({ model, effort, speed })`                                              | `useAgentSettings()`                                                                            |
| `Panels`                         | `registerPanel(definePanel({…}))`                                                                       | `usePanel(panel)` → `open("side" \| "window" \| "tab")`, `close`, `isOpen`                      |
| `Tabs`                           | `registerTab(defineTab({…}))`, `openTab(tab)`, `.current`, `.activate`, `.close`                        | `useTabs()`, `useTab(tab)`, `useTabState(tab)`                                                  |
| `Notifications`                  | `notify({ title, description, tone, duration })`                                                        | `useNotify()`                                                                                   |
| `Settings`                       | —                                                                                                       | `useSetting(defineSetting(key, schema, défaut, ui?))` ; `settingsSection([...])` (avec `Slots`) |
| `Slots`                          | `mount(anchor, Component)`                                                                              | —                                                                                               |
| `Sidebar`                        | `.addFilter(filter)`                                                                                    | `useSidebarFilter(filter \| null)`                                                              |
| `ContextMenu`                    | `contextMenu.add({ target, label, icon, when, onSelect, submenu })`                                     | `useContextMenuItem(item \| null)`                                                              |
| `AppWindow`                      | `controlWindow(action, panel?)`                                                                         | `useWindowState(panel?)`, `useWindowControls(panel?)`                                           |
| `Shortcuts`                      | `addShortcut({ keys, description, onPress })`                                                           | `useWindowShortcut(keys, onPress)`                                                              |
| `AppServer` (avancé)             | `callAppServer("thread/list", { limit })`, `.request`, `.notifications`, `.interceptRequests`           | —                                                                                               |

Événements Codex (`Conversation.*`) : `ChatStarted`, `ChatRenamed`, `PromptSubmitted`, `TurnStarted`, `TurnCompleted`, `ItemStarted`, `ItemCompleted`, `DiffUpdated`, `ApprovalRequested`, `ActiveChanged`. Chaque événement de chat porte `chatId`, `origin` (`"user"` ou `"auxiliary"` : titre automatique, sous-agent) et `active` (chat affiché dans la fenêtre). Par défaut `on` et `useEvent` ne livrent que les tours de l'utilisateur, dans tous les chats ; `{ scope: "active" }` limite au chat affiché, `{ auxiliary: true }` ajoute les tours de l'app ([ADR 0019](../adr/0019-chat-courant-et-filtrage-des-evenements.md)). Exemples :

```ts
// Effect, dans setup : une notification à la fin de chaque tour
on(Conversation.TurnCompleted, (turn) =>
  notify({ title: "Tour terminé", tone: turn.status === "completed" ? "success" : "warning" }),
)

// Effect, dans setup : les tours du chat affiché seulement
on(Conversation.TurnStarted, (turn) => record(turn.turnId), { scope: "active" })

// Effect, dans setup : approuver les commandes sûres, laisser Codex demander pour le reste
onApproval((request) =>
  request.kind === "command" && isSafe(request.command) ? Approval.allow() : Approval.ask(),
)

// Effect, dans setup : réécrire les prompts envoyés
transformPrompt(({ text }) => text.replaceAll("::date", new Date().toLocaleDateString("sv-SE")))

// React : modèle et effort du chat affiché, et changement d'effort
const { settings, models, update } = useAgentSettings()
void update({ effort: "high" })

// Réglages générés dans la page Paramètres
const Greeting = defineSetting("greeting", Schema.String, "Bonjour", { label: "Salutation" })
settingsSection([Greeting])

// Effect, dans setup : une entrée dans le menu contextuel des messages
contextMenu.add({
  target: "message",
  label: "Citer dans le composer",
  icon: "chat",
  onSelect: ({ target }) => composer.insert(`> ${target.text}\n\n`),
})

// React : la fenêtre au premier plan, depuis un bouton ou par Ctrl+Alt+T
const state = useWindowState()
const { setAlwaysOnTop } = useWindowControls()
useWindowShortcut(
  "Mod+Alt+T",
  () => void setAlwaysOnTop(!(state.status === "ready" && state.value?.alwaysOnTop)),
)
```

Données asynchrones : `Loadable<A>` = `{ status: "loading" } | { status: "ready", value } | { status: "unsupported", reason }`. Interceptions : `Support` = `Supported | Unsupported`.

Cibles des menus contextuels (`MenuTarget`, [ADR 0020](../adr/0020-menus-contextuels-natifs.md)) : `message { messageId, chatId, turnId, role, text }`, `chat { chatId, title }`, `project { projectId, name }`, `selection { text, editable }`, `link { url, text }`, `composer { draft, selection }`. Une entrée reçoit `{ target, targets }` : la première cible de ses types et toutes celles sous le pointeur. Les entrées de tous les plugins forment une section « Mods » après celles de l'app. Fenêtres et raccourcis : [ADR 0021](../adr/0021-controles-de-fenetre-et-raccourcis.md) ; un plugin ne pilote que la fenêtre courante et ses propres fenêtres de panneaux, avec des actions déclarées (`minimize`, `maximize`, `restore`, `toggle-maximize`, `focus`, `close`, `set-full-screen`, `set-always-on-top`, `set-bounds`).

## Onglets et navigation ([ADR 0022](../adr/0022-onglets-de-plugin-dans-la-barre-de-codex.md), [0023](../adr/0023-persistance-des-onglets-de-plugin.md))

```tsx
const NotesTab = defineTab({
  id: "notes",
  title: "Notes",
  icon: "pencil", // nom d'icône du kit
  component: Notes,
  state: defineSetting("notes", Schema.String, ""), // persisté dans config.json
  navigation: { label: "Notes" }, // entrée dans la navigation principale
})

const Notes = () => {
  const [text, setText] = useTabState(NotesTab)
  const { tabs, active, activate, close } = useTabs() // onglets du chat affiché, ceux de Codex compris
  …
}

export const plugin = definePlugin({
  id: "example-tab",
  inject: [Panels, Tabs, Settings],
  config: Schema.Struct({}),
  setup: () => registerTab(NotesTab),
})
```

Un onglet s'ouvre dans la barre d'onglets du chat affiché, à côté de Modifications, du navigateur ou du terminal ; chaque chat a ses onglets. `useTab(tab)` donne `isOpen`, `isActive`, `fullView`, `open({ focus, fullView })`, `activate`, `close` ; `openTab(tab)` l'ouvre depuis un Effect ; `usePanel(tab).open("tab")` aussi. L'entrée de navigation ouvre l'onglet en affichage complet. Les onglets de plugin se rouvrent au redémarrage dans le chat où ils étaient ouverts. Là où le build n'a pas d'onglets, `useTabs().supported` est faux et `open` renvoie `Unsupported`.

## Approbations

`onApproval(handler)` (avec `inject: [Approvals]`) reçoit chaque demande que l'agent attend : `kind` `command` (`command` tel que Codex l'affiche, `commandLine`, `cwd`), `file-change` (`files`, `grantRoot`) ou `permissions` (`network`, `read`, `write`), avec `chatId`, `reason`, `summary`. Il renvoie (valeur, Promise ou Effect) `Approval.allow(note?)`, `allowForSession`, `deny`, `cancel` (refuse et arrête le tour) ou `ask` (Codex demande à l'utilisateur, comme sans plugin). Tous les plugins sont interrogés ; la réponse la plus restrictive gagne ; au-delà de 3 s, c'est `ask`. Le cœur répond au serveur, la carte de Codex disparaît, une notification dit quel plugin a décidé, et la décision est journalisée (console, `useApprovalLog()`). L'utilisateur peut couper l'auto-approbation dans la page « Mods » (section du cœur, `plugins["codex-adapter"].settings.autoApprove`) : les refus s'appliquent encore. Détails : [ADR 0018](../adr/0018-reponses-des-plugins-aux-approbations.md), exemple : `plugins/examples/approval-guard`.

## Kit UI

Les composants suivent le thème de Codex par les variables `--cgm-*` que le cœur relie au build ([ui-kit.md](ui-kit.md)) : `Button` (`color`, `variant`, `size`), `IconButton`, `Badge`, `Switch`, `Select`, `TextField`, `SettingsSection`/`SettingsRow`, `Tabs`, `Menu`, `Popover`, `Dialog`/`Sheet`, `toast`… Pour un style en ligne : `cssVar("text-secondary")`, liste dans `tokens`, intentions dans `INTENT_COLORS`. Le cœur monte un `Toaster` par fenêtre : un plugin n'en monte pas.

## Configuration (`config.json`)

```json
{
  "plugins": {
    "design-preview": { "enabled": false },
    "example-settings": { "config": {}, "settings": { "greeting": "Salut", "enabled": false } }
  }
}
```

`settings` est écrit par le cœur ([ADR 0013](../adr/0013-reglages-persistes-et-page-parametres.md)) ; les autres clés sont conservées.

## Tests de plugin

`@chatgpt-mod/sdk/testing` fournit `testCore(options)` : un cœur en mémoire. Options : `sidebar`, `unsupported` (ids d'ancres, et `"tabs"` pour un build sans onglets), `instances` (props de chaque instance d'une ancre), `appServer` (résultats par méthode), `native: false` (menus, fenêtres et raccourcis répondent `Unsupported`, comme sans preload), `appTabs` (onglets de Codex déjà ouverts), `approvalTimeout` (délai des gestionnaires d'approbation, 3 s par défaut). Accès : `anchor(id)`, `anchors(id)`, `panel("<plugin>/<panel>")`, `tabs` (`view()`, `tab("<plugin>/<onglet>")`, `destinations()`, `navigate(label)`), `emit(event, payload)` (charges complètes : `origin`, `active`), `conversation`, `showChat(chatId)` (chat affiché + `ActiveChanged`), `requestApproval(request)` (rend la décision journalisée, `outcome` = `"ask"` si Codex demanderait), `approvals.log` et `approvals.setAutoApprove(false)`, `composer.draft` et `composer.submit(text)` (prompt après transformations), `workspace`, `agent.current/models/updates`, `notices`, `visibleSidebar()`, `stored`, `contextMenu.open(...cibles)` (entrées que verrait l'utilisateur, `select()` pour en choisir une), `window.state("current" | "<plugin>/<panel>")` et `window.actions`, `shortcuts.press(keys)` et `shortcuts.registered()`.

## Build et développement

`bun run build` produit `dist/loader/{loader.cjs, preload.cjs, renderer-host.js}` et `dist/plugins/<id>/` (y compris les exemples, désactivables dans `config.json`). `bun run dev -- --port 9333` reconstruit et recharge la copie lancée avec `--dev`. Console de la copie : `__chatgptMod.status()`, `__chatgptMod.diagnostics()`.

## Interdit dans un plugin (vérifié par le lint)

Import de `runtime`, `codex-adapter`, `loader`, `protocol`, `react-dom` ; globals `document`, `window`, `MutationObserver`, `localStorage`, `fetch`, `WebSocket`, `requestAnimationFrame`, `navigator`… S'il manque une capacité, elle s'ajoute dans le SDK et l'adaptateur.
