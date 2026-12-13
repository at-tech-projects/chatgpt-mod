# Spec — API plugin

Paquets publics : `@chatgpt-mod/sdk` et `@chatgpt-mod/ui`. Règle : [ADR 0006](../adr/0006-regle-d-or.md). Modèle : [ADR 0003](../adr/0003-modele-de-plugins.md). Événements et niveaux d'API : [ADR 0012](../adr/0012-evenements-et-niveaux-d-api.md). Surfaces par build : [hooks.md](hooks.md). Kit UI : [ui-kit.md](ui-kit.md).

## Un plugin

Pour les plugins qui contrôlent des conversations, consulter [les sessions et les agents](session-control.md), [les surfaces de remplacement](session-surfaces.md), [les workflows](workflows.md) et [le stockage](storage.md). Voir aussi les [copies en lecture seule](readonly-worktrees.md), la [fin de mission](agent-retirement.md) et la [libération des copies](worktree-release.md). Les [séquences d’Orchestrator](orchestrator/sequences.md) décrivent l’utilisation des services par le [plugin](../../plugins/orchestrator/src/index.tsx). Les principes d’extension sont définis par [l’ADR 0025](../adr/0025-sessions-et-workflows.md).

## Tickets, protections et copies de travail

- Injecter `Trackers` et ouvrir `yield* openTracker(projectId, source)`. Les trois discriminants sont `sqlite`, `markdown` et `github`. Le dernier exige `repo`. Parcourir `list(cursor)`, créer avec `create({ title, body, requestId })`, modifier avec `update(ticket)` en conservant la version. Réutiliser l’identifiant d’une même demande. La publication sur GitHub est une action externe explicite.
- `trackerSourceKey(source: TrackerSource): string` calcule l’identité d’une source typée au sein d’un projet. Elle renvoie `sqlite`, `markdown` ou `github/propriétaire/dépôt` avec le propriétaire et le dépôt en minuscules. Ajouter l’identité du projet pour comparer des sources entre projets. La fonction est pure, sans validation supplémentaire ni dépendance au build. Les paramètres et identifiants persistés gardent leur format.
- Avant de [déléguer une tâche](session-control.md), distinguer le routage vers un enfant de la protection du parent. L’adaptateur officiel ne garantit aucune interdiction d’écriture du parent sur un chat libre. Un plugin qui exige cette garantie conserve la lecture et refuse le travail.
- Vérifier l’autorisation du projet avec `yield* worktreesAvailable(projectId, chatId)`. Si le projet est inconnu, une action explicite peut appeler `yield* requestWorktreeAccess(projectId, chatId)` avec `ConversationState`, `Sessions` et `Worktrees`. Le SDK lit le dossier du chat racine actif. Le processus principal affiche le chemin dans une confirmation native. Attendre `Available`, puis revérifier la protection, la cible et la disponibilité avant d’affecter un agent. Voir [le consentement local](../adr/0030-acces-depot.md).
- Injecter `Worktrees`, `Sessions` et `Storage`. Conserver `yield* openAgentWorktrees({ projectId, chatId }, onError, onReleased)` dans la portée du plugin. Vérifier `available` et `owner(key)` avant de créer un enfant. Utiliser `acquire(agentId, key)` et `check(agentId, key)` avant le tour. `preflight(agentId, key)` contrôle la propreté de la copie et renvoie `base` et `head`. `retained` expose les nettoyages en attente. `onReleased` indique une libération confirmée. Voir [ADR 0027](../adr/0027-projets-et-worktrees.md).
- `watchAutoCompaction({ chatId, threshold, rearmBelow, save, resume })` suit les événements dans la portée courante. `save` doit confirmer une sauvegarde durable. `resume` reçoit le tour du compactage confirmé.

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

| Ancre                            | Props                                 | Emplacement (26.1201)                                     |
| -------------------------------- | ------------------------------------- | --------------------------------------------------------- |
| `Anchors.App.Overlay`            | —                                     | calque au-dessus de la fenêtre                            |
| `Anchors.Window.TitleBar`        | —                                     | contrôles de fin de l'en-tête de l'écran (chat, page)     |
| `Anchors.Window.CaptionBar`      | —                                     | fin de la barre de la fenêtre, avant les boutons système  |
| `Anchors.Sidebar.ProjectsHeader` | —                                     | au-dessus de la liste des projets                         |
| `Anchors.Sidebar.ProjectRow`     | `{ projectId }`                       | fin du libellé de chaque projet                           |
| `Anchors.Composer.Toolbar`       | —                                     | après les boutons de gauche en mode multiligne uniquement |
| `Anchors.NewChat.Setup`          | `{ cwd }`                             | ligne de réglages de l’écran Nouveau chat (26.1209)       |
| `Anchors.Message.Actions`        | `{ messageId, chatId, turnId, role }` | fin de la barre d'actions de chaque message               |
| `Anchors.Settings.Section`       | —                                     | page du plugin dans « Mods », ouverte depuis la liste     |

La page « Mods » des Paramètres liste les plugins qui montent `Anchors.Settings.Section`, triés par nom, avec une recherche à partir de 8 mods. Chaque plugin y a sa page, titrée par son nom. Le cœur ne dessine ni cadre ni titre autour du composant : `settingsSection([...])` rend des lignes séparées comme les réglages de Codex, et un plugin riche compose `SettingsSection` et `SettingsRow` du kit. Le composant n’est monté que pendant que sa page est ouverte. Il démarre à l’ouverture et s’arrête au retour à la liste, donc le travail permanent reste dans `setup`. Le kit de test monte la section directement, sans liste ni page. Détails : [ADR 0031](../adr/0031-page-mods-en-liste.md).

`Anchors.NewChat.Setup` n’existe que sur l’écran « Nouveau chat », avant le premier message, à droite du projet choisi. `cwd` vaut le dossier de ce projet local, ou `null` sans projet, sur un autre hôte ou hors d’un lecteur Windows. La ligne disparaît quand le chat démarre, avec le composant : un réglage choisi à cet endroit ne vaut que pour le chat à créer. Seul le profil exact 26.1209 la résout. Ailleurs, `mount` répond `Unsupported`. Voir [l’écran Nouveau chat](#écran-nouveau-chat).

## Services et hooks

| Service (à mettre dans `inject`)         | Effect                                                                                                                                          | React                                                                                           |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `Events`                                 | `on(event, handler, filtre?)`, `emit(event, payload)`, `defineEvent<A>(id)`                                                                     | `useEvent(event, handler, filtre?)`                                                             |
| `ConversationState`                      | `.current` (`Readable<ConversationSnapshot>`)                                                                                                   | `useConversation()` → `{ chatId, running, lastTurn, items }` ; `useActiveChat()` → id ou null   |
| `ChatNavigation`                         | `.open({ from, to })` → `Effect.Effect<Support>` pour afficher un chat local dans la fenêtre courante, `from: null` depuis l’écran Nouveau chat | `useService(ChatNavigation)`                                                                    |
| `Approvals`                              | `onApproval((request) => Approval.allow() \| deny() \| cancel() \| allowForSession() \| ask())`, `.log`                                         | `useApprovalLog()`                                                                              |
| `Composer`                               | `transformPrompt(fn)`, `.setDraft`, `.insert`, `.draft`, `.claimNewChat(handler)`                                                               | `useComposer()`, `usePromptTransform(fn)`, `useNewChatClaim(handler)`                           |
| `Workspace`                              | `.projects`, `.chats` (`Readable<Loadable<…>>`), `.refresh`                                                                                     | `useProjects()`, `useChats({ projectId })`                                                      |
| `AgentSettings`                          | `.current`, `.models`, `.update({ model, effort, speed })`                                                                                      | `useAgentSettings()`                                                                            |
| [`Sessions`](sessions.md)                | `.create`, `.loaded`, `.read`, `.children`, `.requireDelegation`, `.startTurn`, `.steerTurn`, `.interruptTurn`, `.onEvent`                      | `useSessionEvent(chatId, handler)`                                                              |
| [`SessionWorkflow`](session-control.md)  | `.forChat(id)` pour gérer objectifs, file, plans, revues et écoute                                                                              | `useSessionWorkflow(chatId)`, `useWorkflowChange(chatId, handler)`                              |
| [`Storage`](storage.md)                  | `openStorage({ projectId, chatId })`                                                                                                            | `useStorage(scope)`                                                                             |
| `Sessions` et `Storage`                  | [`openAgentJobs(scope)`](session-control.md) pour créer un enfant, déléguer, préciser, interrompre et rapprocher les résultats                  | `useAgentJobs(scope)`                                                                           |
| [`SessionSurfaces`](session-surfaces.md) | `replaceSurface("agent", View)`                                                                                                                 | `useSessionSurface("agent")`                                                                    |
| `Panels`                                 | `registerPanel(definePanel({…}))`                                                                                                               | `usePanel(panel)` → `open("side" \| "window" \| "tab")`, `close`, `isOpen`                      |
| `Tabs`                                   | `registerTab(defineTab({…}))`, `openTab(tab)`, `.current`, `.activate`, `.close`                                                                | `useTabs()`, `useTab(tab)`, `useTabState(tab)`                                                  |
| `Notifications`                          | `notify({ title, description, tone, duration })`                                                                                                | `useNotify()`                                                                                   |
| `Settings`                               | —                                                                                                                                               | `useSetting(defineSetting(key, schema, défaut, ui?))` ; `settingsSection([...])` (avec `Slots`) |
| `Slots`                                  | `mount(anchor, Component)`                                                                                                                      | —                                                                                               |
| `Sidebar`                                | `.addFilter(filter)`                                                                                                                            | `useSidebarFilter(filter \| null)`                                                              |
| `ContextMenu`                            | `contextMenu.add({ target, label, icon, when, onSelect, submenu })`                                                                             | `useContextMenuItem(item \| null)`                                                              |
| `AppWindow`                              | `controlWindow(action, panel?)`                                                                                                                 | `useWindowState(panel?)`, `useWindowControls(panel?)`                                           |
| `Shortcuts`                              | `addShortcut({ keys, description, onPress })`                                                                                                   | `useWindowShortcut(keys, onPress)`                                                              |
| `AppServer` (avancé)                     | `callAppServer("thread/list", { limit })`, `.request`, `.notifications`, `.interceptRequests`                                                   | —                                                                                               |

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

## Délégation et preuves

Importer les services et les fonctions depuis `@chatgpt-mod/sdk`. Le plugin déclare `inject: [Sessions, Storage]` pour les tâches persistantes. L’hôte fournit `PluginContext` et le scope de `setup`. Un lecteur qui interroge seulement les conversations peut se limiter à `Sessions`.

### Contrat de Sessions

Après `const sessions = yield* Sessions`, les méthodes ci-dessous renvoient des Effects. Dans ce tableau, `Action<A>` abrège `Effect.Effect<A, SessionError>`. Le type public `SessionProtection` contient `{ status: "protected" | "guarded" | "blocked", chatId: string, reason: string }`.

**Le mode strict exige `status === "protected"`.** Un test `status !== "blocked"` est insuffisant depuis l’ajout de `guarded`. Sur le moteur officiel, `createProtected` renvoie toujours `blocked` sans créer de chat. La propriété `spawnChild` est absente. La lecture `protection` peut interroger le serveur sur les profils compatibles.

Les [opérations facultatives de contrôle local](parent-hooks.md) se choisissent explicitement. `createGuarded(sourceId)` demande un nouveau chat et `resumeGuarded(chatId)` réapplique la règle au chargement à froid du même chat. Les deux renvoient `Action<SessionProtection>`. Seul `guarded` confirme le contrôle local des outils. Vérifier la présence des méthodes, l’identité et le niveau avant chaque action. Ne jamais convertir un refus strict en activation locale automatique.

`createGuardedAt(target, options?)` crée le même chat dédié sans chat d’origine, à partir de l’[écran Nouveau chat](#écran-nouveau-chat). `target` vaut `{ cwd, model, name? }`. Le résultat est toujours `guarded` avec un nouvel identifiant. Tout refus échoue avec `SessionError`, puisqu’il n’existe aucun chat source à conserver. Détails et limites dans [le contrôle des sessions](session-control.md).

| Méthode du contrat générique          | Résultat                                         | Portée                                                                                                                                                      |
| ------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `protection(chatId: string)`          | `Action<SessionProtection>`                      | Demander à l’hôte si le chat exact est protégé. Une réponse positive ne vaut que pour cette vérification.                                                   |
| `createProtected(chatId: string)`     | `Action<SessionProtection>`                      | Demander explicitement une autre racine protégée. `protected` exige un autre identifiant, `blocked` conserve celui de la source.                            |
| `requireDelegation(threadId: string)` | `Effect.Effect<void, SessionError, Scope.Scope>` | Réserver localement le parent jusqu’à la fermeture du dernier scope propriétaire. Aucun changement de permission.                                           |
| `requestAgent(threadId: string)`      | `Action<SessionTurn>`                            | Démarrer en mode ordinaire un tour du parent à consigne fixe. Son reçu seul ne prouve aucune création.                                                      |
| `spawnChild?(threadId: string)`       | `Action<string>`                                 | Capacité facultative d’un hôte compatible. Sous réservation stricte, obtenir l’identifiant d’un enfant sans tour du parent. Aucun reçu durable à ce niveau. |

Un plugin strict vérifie `status === "protected"` **et** `chatId === parentId` avant de réserver, après la réservation, à la reprise et avant chaque mutation métier. Une erreur, un autre identifiant ou `blocked` suspend le travail. La présence de `spawnChild` seule ne suffit pas. Ne jamais utiliser un tour de coordination comme solution de repli.

Les plugins utilisent les services injectés. `makeDelegationPolicy` et `withSessionProtection` servent à l’hôte qui les construit. Après réservation et contrôle, seul un parent `guarded` peut encore demander le tour fixe par le service dédié. Les réservations strictes sans contrôle local interdisent ce tour. Voir les [limites par opération](session-control.md).

### Tâches et résultats

`publicTurnItems(turn: SessionTurn): IterableIterator<PublicTurnItem>` parcourt dans l’ordre les éléments déjà chargés. Chaque itération rend une copie des champs publics des messages de l’agent et des commandes. Elle conserve le texte, la commande complète, la saisie logique si fournie, l’état et le code de sortie. La sortie de commande vaut toujours `null`. Les consignes, le raisonnement et les autres éléments sont écartés.

`lastPublicTurnMessage(turn)` et `lastPublicTurnCommand(turn, command: string)` cherchent l’élément correspondant le plus tardif dans l’ordre du tour et rendent la même projection ou `undefined`. La comparaison accepte la commande complète ou la saisie logique, avec égalité exacte. Le résultat conserve l’état d’origine, y compris si la commande a échoué.

Ces fonctions pures travaillent sur le `SessionTurn` fourni quels que soient son état et son `itemsView`. Pour un résultat exhaustif, charger un tour avec `itemsView: "full"`. La saisie logique dépend des [données fournies par le build](command-evidence.md). Ce contrat de projection est vérifié sur un tour du [simulateur sans IA](../../packages/sdk/test/codex-simulator.test.ts).

`rootAgentScope(sessions, parentId)` vérifie la racine libre et fournit un `AgentScope` de forme `{ projectId: string, chatId: string }`. `yield* openAgentJobs(scope)` et `useAgentJobs(scope)` lient le client au plugin, au projet et au parent. Changer d’onglet ne change aucune cible.

- `jobs.spawnAgent(requestId)` rend un `SessionThread` après vérification de la création, de la filiation et de la disponibilité. Sur l’hôte officiel, un tour de coordination demande un enfant avec le seul champ `message`. En mode ordinaire, le modèle conserve ses outils. En mode `guarded`, le hook refuse les autres appels locaux couverts. Les anciens reçus restent lisibles. Réutiliser la clé de création d’une même tentative.
- `jobs.dispatch(jobId, child.id, text, options?)` adresse un nouveau tour à l’enfant et rend un `AgentJob` avec `id`, `parentId`, `agentId`, `turnId` éventuellement nul et `status`. La tâche a son propre reçu. Employer un nouvel identifiant pour une nouvelle consigne. `jobs.read(jobId)` renvoie le reçu ou `undefined`. Par défaut, le ciblage seul ne confine pas les écritures. Pour un parent `guarded`, passer `{ worktree: true }` après `openAgentWorktrees(scope)` et `acquire`. Le SDK retrouve l’affectation du stockage pour ce plugin, ce projet et ce parent. Il passe la demande `Preflight` à `sessions.startWorktreeTurn`, qui exige une réservation vérifiée et une cible confirmée. Un refus ne bascule jamais vers un envoi ordinaire.
- `jobs.observe(jobId, agentId, turn)` rapproche une notification du tour attendu. `jobs.reconcile(jobId)` relit l’historique si nécessaire. `jobs.steer(jobId, text)` et `jobs.interrupt(jobId)` ciblent le tour en cours. `jobs.resumeAgent(agentId)` recharge un enfant persistant après accord.
- `yield* jobs.inspect(jobId, agentId)` renvoie le `SessionTurn` complet de l’affectation en cours. Le SDK relit le reçu et vérifie l’enfant. Un reçu absent, un autre parent ou un autre agent produit `WrongScope`. Un tour absent ou incomplet produit `Unconfirmed`. Une tâche déjà terminée produit `NotRunning` si son tour est identifié. Le dernier tour disponible ne remplace jamais le tour demandé. Après la fin, lire la preuve conservée.
- `agentResult(sessions, job, observed?)` retrouve le tour complet d’une tâche terminée. Pour conserver les éléments utiles après disparition de l’enfant, ouvrir `const evidence = yield* openAgentEvidence(scope)` une fois par parent dans un scope vivant. Appeler `evidence.result(job, observed?)` **avant** l’archivage. Fournir `observed` uniquement après corrélation de l’enfant et du tour.

Sur le chemin `guarded`, l’entrée de coordination est un élément `SessionAgentItem` de type `agent-dispatch` provenant d’une sortie d’outil fixe. Elle ne contient aucune donnée du ticket. Le SDK exige l’appel natif correspondant et la filiation de l’enfant. Les reçus des anciens tours à texte fixe restent lisibles. Voir [la sélection du modèle](coordination-models.md).

Pour enregistrer une modification lorsque le sous-agent ne peut pas écrire l’index Git de la copie, voir [le protocole de commit borné](worktree-commits.md). Le parent ne reçoit aucun droit d’écriture supplémentaire.

Pour transmettre la branche après un résultat confirmé, appeler `yield* trees.finish(job, key, evidence)` sur le client de worktrees du même scope. Le SDK vérifie le reçu du travail, le dernier tour terminé, le lien parent-enfant et la propreté du dossier. Il archive l’enfant, rend la preuve autonome puis vérifie la copie avant de la retirer. Un échec conserve la branche et interrompt le relais. Une notification de fermeture seule ne suffit jamais. Consulter [la spécification du parcours réel](orchestrator/corrections.md).

Le client de [preuves](../../packages/sdk/src/agents/agent-evidence.ts) expose `result(job: AgentJob, observed?: SessionTurn)` et `retire(job: AgentJob)`. Les deux méthodes renvoient un Effect avec les erreurs possibles `AgentJobError | StorageError | SessionError`. La première rend un `SessionTurn`, la seconde `void`.

`result` conserve les messages de l’agent et les commandes avec état et code de sortie. La sortie de commande vaut `null`. Les consignes, le raisonnement et les horodatages du tour sont écartés. Le SDK compare la preuve au tour à chaque relecture et refuse une divergence avec `Unconfirmed`. Après enregistrement de l’événement `deleted` de cet enfant, la preuve reste lisible au redémarrage. Si l’appelant a lui-même confirmé l’archivage, `yield* evidence.retire(job)` rend la preuve déjà capturée autonome sans archiver ni supprimer le fil. Une erreur de lecture ne suffit jamais à rendre la preuve autonome.

Les erreurs sont typées par `SessionError.reason`, `AgentJobError.reason` ou `StorageError.code`. Voir le [parcours de délégation et la conduite à tenir en cas d’échec](session-control.md) et [l’exemple de plugin](plugin-platform.md).

## Écran Nouveau chat

Un plugin peut proposer un mode qui ne vaut que pour le chat à créer ([ADR 0032](../adr/0032-session-encadree-depuis-le-nouveau-chat.md)). Il monte une commande sur `Anchors.NewChat.Setup`, puis prend l’envoi de l’écran avec `Composer.claimNewChat`. Le cœur appelle alors le plugin au lieu de laisser Codex créer un chat ordinaire.

| Élément                            | Contrat                                                                                                                                                                                                                                  |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claimNewChat(handler)`            | `Effect.Effect<Support, never, Scope.Scope>`. Tant que la portée reste ouverte, les raccourcis d’envoi configurés dans Codex et le bouton d’envoi de l’écran Nouveau chat appellent `handler`. Les autres écrans gardent leur envoi.     |
| `NewChatSubmission`                | `{ text, cwd, model }` : texte brut du brouillon (un paragraphe par ligne), dossier du projet local ou `null`, modèle choisi ou `null` si le build ne l’indique pas. Les pièces jointes ne sont pas transmises et restent dans le champ. |
| `NewChatHandler`                   | `(submission) => Effect.Effect<boolean>`. `true` : le plugin a pris le message et le cœur vide le brouillon. `false` ou un échec : rien n’est envoyé et le brouillon reste tel quel.                                                     |
| `useNewChatClaim(handler \| null)` | Prend l’envoi tant que `handler` n’est pas nul et que le composant reste monté. Rend le `Support` de la prise, ou `null` avant la réponse. Mémoriser `handler` : une nouvelle fonction libère puis reprend l’envoi.                      |

Un seul plugin tient l’envoi à la fois : une deuxième prise répond `Unsupported` jusqu’à la libération de la première. Un envoi reçu pendant le traitement du précédent est ignoré. Seul le profil exact 26.1209 connaît cet écran. Ailleurs, la prise répond `Unsupported` et Codex garde son envoi. L’[adaptateur](../../packages/codex-adapter/src/composer/new-chat-claim.ts) remplace la méthode `emit` de l’émetteur du compositeur affiché et intercepte le clic du bouton d’envoi en phase de capture. Il rétablit l’émetteur d’origine à la libération et suit le compositeur quand React le recrée. Les tests [unitaires](../../packages/codex-adapter/test/composer/new-chat-claim.test.ts) et [d’intégration](../../packages/codex-adapter/test/composer/new-chat.test.tsx) protègent ces garanties.

Pour ouvrir le chat créé, appeler `ChatNavigation.open({ from: null, to })`. L’adaptateur l’accepte seulement si aucun chat n’est affiché et si la route est celle de l’accueil. Le plugin Orchestrator combine ces capacités avec `createGuardedAt` dans son [switch](../../plugins/orchestrator/src/views/settings/new-chat.tsx).

```tsx
import { type NewChatHandler, type NewChatSetupProps, useNewChatClaim } from "@chatgpt-mod/sdk"
import { Switch } from "@chatgpt-mod/ui"
import { Effect } from "effect"
import { useState } from "react"

// Défini une fois : la prise reste stable tant que le switch reste actif.
const keepDraft: NewChatHandler = ({ text }) => Effect.succeed(text.trim() === "")

export const Mode = ({ cwd }: NewChatSetupProps) => {
  const [on, setOn] = useState(false)
  useNewChatClaim(on && cwd !== null ? keepDraft : null)
  return (
    <Switch checked={on} disabled={cwd === null} onCheckedChange={setOn}>
      Mon mode
    </Switch>
  )
}
```

## Onglets et navigation ([ADR 0022](../adr/0022-onglets-de-plugin-dans-la-barre-de-codex.md), [0023](../adr/0023-persistance-des-onglets-de-plugin.md))

Pour afficher un chat local existant après une action explicite, injecter `ChatNavigation`. `open({ from, to })` attend deux identifiants serveur distincts, ou `from: null` pour quitter l’écran Nouveau chat. Conserver l’origine de l’action, même si l’utilisateur change de chat entre-temps. La navigation ne crée aucun fil, ne modifie aucun brouillon et ne soumet aucun message.

```ts
import { ChatNavigation } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

export const showParent = (from: string, parentId: string) =>
  Effect.gen(function* () {
    const navigation = yield* ChatNavigation
    const support = yield* navigation.open({ from, to: parentId })
    if (support._tag === "Unsupported") return { parentId, reason: support.reason }
    return { parentId, reason: null }
  })
```

Le [routeur de l’adaptateur](../../packages/codex-adapter/src/chat/chat-navigation.ts) exige un profil reconnu, une origine toujours active et une destination locale au format UUID. Il attend au plus cinq secondes que la route et l’espace d’onglets désignent la cible, y compris pour un chat vide. Une origine périmée, une cible provisoire, un autre chat visible, une redirection ou une attente expirée donnent `Unsupported`. La route peut déjà avoir changé. Garder l’identifiant créé et proposer de retrouver le chat. Seul `Supported` permet d’enchaîner avec l’ouverture d’un onglet, après vérification du chat encore affiché. La protection de ce chat se vérifie séparément.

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

Lors de la prise de focus, `open({ fullView: true })` agrandit l’onglet et `open({ fullView: false })` rétablit le partage avec le chat. Omettre `fullView` pour conserver la disposition actuelle. Un appelant qui utilisait `false` comme valeur neutre doit désormais omettre la propriété. Consulter le [dimensionnement des panneaux](resizable-panels.md) et [l’ancre au-dessus du compositeur](composer-above.md).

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

Le guide [Tester les plugins](testing-plugins.md) présente les doubles de `@chatgpt-mod/sdk/testing`. `makeTestSessions()` répond `blocked` par défaut. Pour simuler un hôte compatible avec la création directe, fournir `protection`, `spawnChild`, `read` et `startTurn`, puis partager `fakeStorage()` entre deux ouvertures du plugin. Faire échouer le test si `requestAgent` est appelé ou si `startTurn` vise le parent.

Sans `spawnChild`, un double peut fournir explicitement un gestionnaire `requestAgent` pour simuler une création sans tour réel. Cette facilité de test ne permet aucun envoi au parent en mode strict dans l’adaptateur officiel. Pour simuler une navigation refusée, utiliser `testCore({ unsupported: ["chatNavigation"] })`.

Pour les sessions, `testCore({ sessions, sessionWorkflow, storage })` accepte des implémentations de test. Utiliser `core.sessions.emit` et `core.sessionWorkflow.emit` pour simuler des notifications. `core.surface.view()` expose la vue de remplacement et `core.surface.setAvailable(false)` simule une perte de cible. Voir [le pilote testé sans Codex](../../plugins/orchestrator/test/fixture.ts).

`@chatgpt-mod/sdk/testing` fournit `testCore(options)` : un cœur en mémoire. Options : `sidebar`, `unsupported` (ids d'ancres, et `"tabs"` pour un build sans onglets), `instances` (props de chaque instance d'une ancre), `appServer` (résultats par méthode), `native: false` (menus, fenêtres et raccourcis répondent `Unsupported`, comme sans preload), `appTabs` (onglets de Codex déjà ouverts), `approvalTimeout` (délai des gestionnaires d'approbation, 3 s par défaut). Accès : `anchor(id)`, `anchors(id)`, `panel("<plugin>/<panel>")`, `tabs` (`view()`, `tab("<plugin>/<onglet>")`, `destinations()`, `navigate(label)`), `emit(event, payload)` (charges complètes : `origin`, `active`), `conversation`, `showChat(chatId)` (chat affiché + `ActiveChanged`), `requestApproval(request)` (rend la décision journalisée, `outcome` = `"ask"` si Codex demanderait), `approvals.log` et `approvals.setAutoApprove(false)`, `composer.draft` et `composer.submit(text)` (prompt après transformations), `composer.sendNewChat(target?)` (envoi depuis l’écran Nouveau chat : `"codex"` si aucun plugin ne le tient, sinon la réponse du plugin ; un message pris vide le brouillon), `workspace`, `agent.current/models/updates`, `notices`, `visibleSidebar()`, `stored`, `contextMenu.open(...cibles)` (entrées que verrait l'utilisateur, `select()` pour en choisir une), `window.state("current" | "<plugin>/<panel>")` et `window.actions`, `shortcuts.press(keys)` et `shortcuts.registered()`.

## Build et développement

`bun run build` produit `dist/loader/{loader.cjs, preload.cjs, renderer-host.js}` et `dist/plugins/<id>/` (y compris les exemples, désactivables dans `config.json`). `bun run dev -- --port 9333` reconstruit et recharge la copie lancée avec `--dev`. Console de la copie : `__chatgptMod.status()`, `__chatgptMod.diagnostics()`.

## Interdit dans un plugin (vérifié par le lint)

Import de `runtime`, `codex-adapter`, `loader`, `protocol`, `react-dom` ; globals `document`, `window`, `MutationObserver`, `localStorage`, `fetch`, `WebSocket`, `requestAnimationFrame`, `navigator`… S'il manque une capacité, elle s'ajoute dans le SDK et l'adaptateur.

## Organisation interne du SDK

Seul `index.ts` reste à la racine des sources du SDK. Les capacités sont rangées par domaine. `chat/` regroupe la conversation, l'espace de travail et les appels app-server. `persistence/` regroupe le stockage et les trackers. `surfaces/` regroupe les panneaux, les onglets, la fenêtre, les ancres, les emplacements, le menu contextuel, les raccourcis, la barre latérale et les notifications. Les réglages occupent `settings/` et les approbations occupent `approvals/` avec le moteur de vote. Les primitives sont rangées par rôle. `react/` relie les services et les portées Effect aux composants, et `reactivity/` porte les valeurs observables et le bus d'événements. Les doubles de `@chatgpt-mod/sdk/testing` suivent le même rangement (`testing/chat`, `testing/host`, `testing/persistence`), comme les tests de `packages/sdk/test`. Cette organisation est interne. Les points d'entrée `@chatgpt-mod/sdk` et `@chatgpt-mod/sdk/testing`, leurs exports et leur comportement restent identiques. [`approvals/approvals.test.ts`](../../packages/sdk/test/approvals/approvals.test.ts) protège la règle du vote le plus restrictif et le traitement d'un délai dépassé. [`surfaces/surfaces.test.tsx`](../../packages/sdk/test/surfaces/surfaces.test.tsx) couvre les surfaces par l'entrée publique.
