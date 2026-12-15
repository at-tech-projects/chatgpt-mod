# API plugin

Pour ajouter un bouton à Codex, choisissez une [ancre disponible](hooks.md), montez un composant React et appelez le service du SDK qui porte l’action. Pour un parcours avec plusieurs conversations, consultez [Coordonner plusieurs agents](../sdk/composition.md).

## Un plugin

Dans le monorepo, créez `plugins/sample-insert/src/index.tsx` avec le code suivant. Le bouton insère une flèche dans le brouillon. Il ne soumet aucun message. L’infobulle affiche la longueur du brouillon.

```tsx
import { Anchors, Composer, definePlugin, mount, Slots, useComposer } from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"
import { Effect, Schema } from "effect"

const Snippet = () => {
  const { draft, insert } = useComposer()
  return (
    <Button
      variant="ghost"
      size="sm"
      title={`${draft.length} caractères`}
      onClick={() => void insert("→ ")}
    >
      Insérer une flèche
    </Button>
  )
}

export const plugin = definePlugin({
  id: "sample-insert",
  inject: [Slots, Composer],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Composer.Toolbar, Snippet).pipe(Effect.asVoid),
})
```

Dans `plugins/sample-insert/package.json`, déclarez le point d’entrée et les dépendances. Les versions ci-dessous correspondent au dépôt actuel.

```json
{
  "name": "sample-insert",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "dependencies": {
    "@chatgpt-mod/sdk": "workspace:*",
    "@chatgpt-mod/ui": "workspace:*",
    "effect": "4.0.6",
    "react": "19.3.1"
  },
  "devDependencies": { "@types/react": "19.3.3" },
  "exports": { ".": "./src/index.tsx" },
  "chatgptMod": { "id": "sample-insert", "name": "Insertion de texte", "entry": "src/index.tsx" }
}
```

Le module d’entrée exporte `plugin`. Les dépendances d’exécution autorisées sont `@chatgpt-mod/sdk`, `@chatgpt-mod/ui`, `effect`, `react`. Le build lit `version` à la racine du paquet et résout `chatgptMod.entry` depuis ce dossier. Utiliser le même identifiant dans `definePlugin` et `chatgptMod.id`. Voir [le manifeste généré et le chargement du bundle](plugin-platform.md).

### Essayer le bouton

1. Pour ce workspace officiel, ajoutez `plugins/sample-insert/docs/index.md` avec un titre et le mode d’emploi du bouton. Les exemples de développement sous `plugins/examples/` sont exclus du catalogue des guides.
2. Depuis la racine, exécutez `bun install`, puis `bun run build`. Vérifiez la présence de `dist/plugins/sample-insert/plugin.json` et de `renderer.js`. Utilisez le [simulateur sans IA](testing-plugins.md) pour tester le composant hors ligne.
3. Préparez la [copie adaptée à votre système](patcher.md). Avec `launch --dev`, le chargeur lit le build local sur Windows et macOS. Ouvrez un chat avec la barre de saisie, cliquez sur **Insérer une flèche** et vérifiez le brouillon. Pour le lancement Windows hors développement, installez ce bundle avec `bun run codex-mod add sample-insert` puis rechargez la page. Consultez les [limites du registre](registry.md).
4. Si le bouton manque, vérifiez l’activation dans Mods, la disponibilité des services et le résultat de `mount`. Une ancre prise en charge peut n’avoir aucune instance sur l’écran courant. Voir [le cycle de vie](plugin-platform.md).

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

| Ancre                            | Props                                 | Emplacement sur un profil compatible                           |
| -------------------------------- | ------------------------------------- | -------------------------------------------------------------- |
| `Anchors.App.Overlay`            | —                                     | calque au-dessus de la fenêtre                                 |
| `Anchors.Window.TitleBar`        | —                                     | contrôles de fin de l'en-tête de l'écran (chat, page)          |
| `Anchors.Window.CaptionBar`      | —                                     | fin de la barre de la fenêtre, avant les boutons système       |
| `Anchors.Sidebar.ProjectsHeader` | —                                     | au-dessus de la liste des projets                              |
| `Anchors.Sidebar.ProjectRow`     | `{ projectId }`                       | fin du libellé de chaque projet                                |
| `Anchors.Composer.Above`         | —                                     | [bloc avant le compositeur de conversation](composer-above.md) |
| `Anchors.Composer.Toolbar`       | —                                     | après les boutons de gauche en mode multiligne uniquement      |
| `Anchors.NewChat.Setup`          | `{ cwd }`                             | ligne de réglages de l’écran Nouveau chat (26.1209)            |
| `Anchors.Message.Actions`        | `{ messageId, chatId, turnId, role }` | fin de la barre d'actions de chaque message                    |
| `Anchors.Settings.Section`       | —                                     | page du plugin dans « Mods », ouverte depuis la liste          |

La page « Mods » des Paramètres liste les plugins qui montent `Anchors.Settings.Section`, triés par nom, avec une recherche à partir de 8 mods. Chaque plugin y a sa page, titrée par son nom. Le cœur ne dessine ni cadre ni titre autour du composant : `settingsSection([...])` rend des lignes séparées comme les réglages de Codex, et un plugin riche compose `SettingsSection` et `SettingsRow` du kit. Le composant n’est monté que pendant que sa page est ouverte. Il démarre à l’ouverture et s’arrête au retour à la liste, donc le travail permanent reste dans `setup`. Le kit de test monte la section directement, sans liste ni page. Détails : [ADR 0031](../adr/0031-page-mods-en-liste.md).

`Anchors.NewChat.Setup` n’existe que sur l’écran « Nouveau chat », avant le premier message, à droite du projet choisi. `cwd` vaut le dossier de ce projet local, ou `null` sans projet, sur un autre hôte ou lorsque le chemin absolu est absent ou méconnu. Les chemins de lecteur Windows et les chemins POSIX locaux de macOS sont reconnus. Les chemins relatifs et les partages UNC sont exclus. La ligne disparaît quand le chat démarre, avec le composant : un réglage choisi à cet endroit ne vaut que pour le chat à créer. Seul le profil exact 26.1209.22210 la résout. Ailleurs, `mount` répond `Unsupported`. Voir [l’écran Nouveau chat](#écran-nouveau-chat).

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
| `Panels`                                 | `registerPanel(definePanel({…}))`                                                                                                               | `usePanel(panel)` → `open("side" \| "window" \| "tab")`, `close`, `isOpen` (panneau flottant)   |
| `Tabs`                                   | `registerTab(defineTab({…}))`, `openTab(tab)`, `.current`, `.activate`, `.close`                                                                | `useTabs()`, `useTab(tab)`, `useTabState(tab)`                                                  |
| `Notifications`                          | `notify({ title, description, tone, duration })`                                                                                                | `useNotify()`                                                                                   |
| `Settings`                               | `readSetting(setting)`                                                                                                                          | `useSetting(defineSetting(key, schema, défaut, ui?))` ; `settingsSection([...])` (avec `Slots`) |
| `Slots`                                  | `mount(anchor, Component)`                                                                                                                      | —                                                                                               |
| `Sidebar`                                | `.addFilter(filter)`                                                                                                                            | `useSidebarFilter(filter \| null)`                                                              |
| `ContextMenu`                            | `contextMenu.add({ target, label, icon, when, onSelect, submenu })`                                                                             | `useContextMenuItem(item \| null)`                                                              |
| `AppWindow`                              | `controlWindow(action, panel?)`                                                                                                                 | `useWindowState(panel?)`, `useWindowControls(panel?)`                                           |
| `Shortcuts`                              | `addShortcut({ keys, description, onPress })`                                                                                                   | `useWindowShortcut(keys, onPress)`                                                              |
| `AppServer` (avancé)                     | `callAppServer("thread/list", { limit })`, `.request`, `.notifications`, `.interceptRequests`                                                   | —                                                                                               |

Événements Codex (`Conversation.*`) : `ChatStarted`, `ChatRenamed`, `PromptSubmitted`, `TurnStarted`, `TurnCompleted`, `ItemStarted`, `ItemCompleted`, `DiffUpdated`, `ApprovalRequested`, `ActiveChanged`. À l’exception de `ActiveChanged`, qui livre `{ chatId, previous }` sans filtrage, chaque événement de cette liste porte `chatId`, `origin` (`"user"` ou `"auxiliary"` : titre automatique, sous-agent) et `active` (chat affiché dans la fenêtre). Par défaut `on` et `useEvent` ne livrent que les tours de l'utilisateur, dans tous les chats ; `{ scope: "active" }` limite au chat affiché, `{ auxiliary: true }` ajoute les tours de l'app ([ADR 0019](../adr/0019-chat-courant-et-filtrage-des-evenements.md)). Exemples :

```ts
import { Conversation, definePlugin, Events, Notifications, notify, on } from "@chatgpt-mod/sdk"
import { Schema } from "effect"

export const plugin = definePlugin({
  id: "sample-turn-notice",
  inject: [Events, Notifications],
  config: Schema.Struct({}),
  setup: () =>
    on(
      Conversation.TurnCompleted,
      (turn) =>
        notify({
          title: "Tour terminé",
          tone: turn.status === "completed" ? "success" : "warning",
        }),
      { scope: "active" },
    ),
})
```

Données asynchrones : `Loadable<A>` = `{ status: "loading" } | { status: "ready", value } | { status: "unsupported", reason }`. Interceptions : `Support` = `Supported | Unsupported`.

Cibles des menus contextuels (`MenuTarget`, [ADR 0020](../adr/0020-menus-contextuels-natifs.md)) : `message { messageId, chatId, turnId, role, text }`, `chat { chatId, title }`, `project { projectId, name }`, `selection { text, editable }`, `link { url, text }`, `composer { draft, selection }`. Une entrée reçoit `{ target, targets }` : la première cible de ses types et toutes celles sous le pointeur. Les entrées de tous les plugins forment une section « Mods » après celles de l'app. Fenêtres et raccourcis : [ADR 0021](../adr/0021-controles-de-fenetre-et-raccourcis.md) ; un plugin ne pilote que la fenêtre courante et ses propres fenêtres de panneaux, avec des actions déclarées (`minimize`, `maximize`, `restore`, `toggle-maximize`, `focus`, `close`, `set-full-screen`, `set-always-on-top`, `set-bounds`).

## Tickets, protections et copies de travail

- Injecter `Trackers` et ouvrir `yield* openTracker(projectId, source)`. Les trois discriminants sont `sqlite`, `markdown` et `github`. Le dernier exige `repo`. Parcourir `list(cursor)`, créer avec `create({ title, body, requestId })`, modifier avec `update(ticket)` en conservant la version. Réutiliser l’identifiant d’une même demande. La publication sur GitHub est une action externe explicite.
- `trackerSourceKey(source: TrackerSource): string` calcule l’identité d’une source typée au sein d’un projet. Elle renvoie `sqlite`, `markdown` ou `github/propriétaire/dépôt` avec le propriétaire et le dépôt en minuscules. Ajouter l’identité du projet pour comparer des sources entre projets. La fonction est pure, sans validation supplémentaire ni dépendance au build. Les paramètres et identifiants persistés gardent leur format.
- Avant de [déléguer une tâche](session-control.md), distinguer le routage vers un enfant de la protection du parent. L’adaptateur officiel ne garantit aucune interdiction d’écriture du parent sur un chat libre. Un plugin qui exige cette garantie conserve la lecture et refuse le travail.
- Vérifier l’autorisation du projet avec `yield* worktreesAvailable(projectId, chatId)`. Si le projet est inconnu, une action explicite peut appeler `yield* requestWorktreeAccess(projectId, chatId)` avec `ConversationState`, `Sessions` et `Worktrees`. Le SDK lit le dossier du chat racine actif. Le processus principal affiche le chemin dans une confirmation native. Attendre `Available`, puis revérifier la protection, la cible et la disponibilité avant d’affecter un agent. Voir [le consentement local](../adr/0030-acces-depot.md).
- Pour retrouver les copies d’un ensemble de chats, `projectWorktrees(projectId, chatIds)` fournit l’effet `list` et la reprise contrôlée `retry(expected)`. Voir les [limites de l’inventaire](agent-retirement.md).
- Injecter `Worktrees`, `Sessions` et `Storage`. Conserver `yield* openAgentWorktrees({ projectId, chatId }, onError, onReleased)` dans la portée du plugin. Vérifier `available` et `owner(key)` avant de créer un enfant. Utiliser `acquire(agentId, key, options?)` et `check(agentId, key)` avant le tour. `options` vaut la liste `bases` des révisions revues que la première copie de la clé doit contenir, ou `{ bases?, restore? }`. `restore` remet dans la nouvelle copie une sauvegarde de la même clé. `preflight(agentId, key)` contrôle la propreté de la copie et renvoie `base`, `origin` et `head`. `integrate(key, revision)` avance la branche de départ de la copie principale par avance rapide. `shelve(agentId, key)` met de côté les changements sans commit d’un agent au repos sur une référence dédiée, puis remet sa copie propre. Voir [la mise de côté](worktree-shelve.md). `features` liste les capacités de l’hôte. `checkpoint`, `parkIgnored`, `inspectSaved`, `savedChanges` et `dropSaved` enregistrent la copie sans retirer les fichiers, déplacent les fichiers ignorés et consultent ou suppriment les sauvegardes. Voir [la reprise des modifications conservées](worktree-restore.md). `retained` expose les nettoyages en attente. `onReleased` indique une libération confirmée. Voir [ADR 0027](../adr/0027-projets-et-worktrees.md) et [le départ depuis les prérequis](worktree-bases.md).
- `watchAutoCompaction({ chatId, threshold, rearmBelow, save, resume })` suit les événements dans la portée courante. `save` doit confirmer une sauvegarde durable. `resume` reçoit l’identifiant du tour de compactage confirmé, qui peut différer du tour mesuré. Voir [le compactage automatique](compaction.md).

## Délégation et preuves

Importer les services et les fonctions depuis `@chatgpt-mod/sdk`. Le plugin déclare `inject: [Sessions, Storage]` pour les tâches persistantes. L’hôte fournit `PluginContext` et le scope de `setup`. Un lecteur qui interroge seulement les conversations peut se limiter à `Sessions`.

### Contrat de Sessions

Après `const sessions = yield* Sessions`, les méthodes ci-dessous renvoient des Effects. Dans ce tableau, `Action<A>` abrège `Effect.Effect<A, SessionError>`. Le type public `SessionProtection` contient `{ status: "protected" | "guarded" | "blocked", chatId: string, reason: string }`.

**Le mode strict exige `status === "protected"`.** Un test `status !== "blocked"` est insuffisant depuis l’ajout de `guarded`. Sur le moteur officiel, `createProtected` renvoie toujours `blocked` sans créer de chat. La propriété `spawnChild` est absente. La lecture `protection` peut interroger le serveur sur les profils compatibles.

Les [opérations facultatives de contrôle local](parent-hooks.md) se choisissent explicitement. `createGuarded(sourceId)` demande un nouveau chat et `resumeGuarded(chatId)` réapplique la règle au chargement à froid du même chat. Les deux renvoient `Action<SessionProtection>`. Seul `guarded` confirme le contrôle local des outils. Vérifier la présence des méthodes, l’identité et le niveau avant chaque action. Ne jamais convertir un refus strict en activation locale automatique.

`createGuardedAt(target, options?)` crée le même chat dédié sans chat d’origine, à partir de l’[écran Nouveau chat](#écran-nouveau-chat). `target` vaut `{ cwd, model, name? }`. Le résultat est toujours `guarded` avec un nouvel identifiant. Tout refus échoue avec `SessionError`, puisqu’il n’existe aucun chat source à conserver. Détails et limites dans [le contrôle des sessions](session-control.md).

La méthode facultative `startGuardedDiscussion(id, text): Action<SessionTurn>` reçoit le premier message avant réservation. Le champ facultatif `SessionProtection.coordinationAvailable` signale séparément la disponibilité du modèle. En cas de valeur fausse, afficher le motif et attendre une nouvelle vérification. Voir les [préconditions et erreurs](session-control.md).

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

Sur le chemin `guarded`, l’entrée de coordination est un élément `SessionAgentItem` de type `agent-dispatch` provenant d’une sortie d’outil fixe. Elle ne contient aucune consigne destinée à l’enfant. Quand l’hôte porte la demande dans les seules consignes du tour, le tour n’a aucune entrée. Le SDK le reconnaît alors par son identifiant, rendu par `requestAgent`, et jamais un tour qui contient un message utilisateur. Le SDK exige l’appel natif correspondant et la filiation de l’enfant. Les reçus des anciens tours à texte fixe restent lisibles. Voir [la sélection du modèle](coordination-models.md).

Pour enregistrer une modification lorsque le sous-agent ne peut pas écrire l’index Git de la copie, voir [le protocole de commit borné](worktree-commits.md). Le parent ne reçoit aucun droit d’écriture supplémentaire.

Pour transmettre la branche après un résultat confirmé, appeler `yield* trees.finish(job, key, evidence)` sur le client de worktrees du même scope. Le SDK vérifie le reçu du travail, le dernier tour terminé, le lien parent-enfant et la propreté du dossier. Il archive l’enfant, rend la preuve autonome puis vérifie la copie avant de la retirer. Un échec conserve la branche et interrompt le relais. Une notification de fermeture seule ne suffit jamais. Consulter [les conditions de libération](worktree-release.md).

Le client de [preuves](../../packages/sdk/src/agents/agent-evidence.ts) expose `result(job: AgentJob, observed?: SessionTurn)` et `retire(job: AgentJob)`. Les deux méthodes renvoient un Effect avec les erreurs possibles `AgentJobError | StorageError | SessionError`. La première rend un `SessionTurn`, la seconde `void`.

`result` conserve les messages de l’agent et les commandes avec état et code de sortie. La sortie de commande vaut `null`. Les consignes, le raisonnement et les horodatages du tour sont écartés. Le SDK compare la preuve au tour à chaque relecture et refuse une divergence avec `Unconfirmed`. Après enregistrement de l’événement `deleted` de cet enfant, la preuve reste lisible au redémarrage. Si l’appelant a lui-même confirmé l’archivage, `yield* evidence.retire(job)` rend la preuve déjà capturée autonome sans archiver ni supprimer le fil. Une erreur de lecture ne suffit jamais à rendre la preuve autonome.

Les erreurs sont typées par `SessionError.reason`, `AgentJobError.reason` ou `StorageError.code`. Voir le [parcours de délégation et la conduite à tenir en cas d’échec](session-control.md) et [le cycle de vie du bundle](plugin-platform.md).

## Écran Nouveau chat

Un plugin peut proposer un mode qui ne vaut que pour le chat à créer ([ADR 0037](../adr/0037-session-racine-et-routage.md)). Il monte une commande sur `Anchors.NewChat.Setup`, puis prend l’envoi de l’écran avec `Composer.claimNewChat`. Le cœur appelle alors le plugin au lieu de laisser Codex créer un chat ordinaire.

| Élément                            | Contrat                                                                                                                                                                                                                                  |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claimNewChat(handler)`            | `Effect.Effect<Support, never, Scope.Scope>`. Tant que la portée reste ouverte, les raccourcis d’envoi configurés dans Codex et le bouton d’envoi de l’écran Nouveau chat appellent `handler`. Les autres écrans gardent leur envoi.     |
| `NewChatSubmission`                | `{ text, cwd, model }` : texte brut du brouillon (un paragraphe par ligne), dossier du projet local ou `null`, modèle choisi ou `null` si le build ne l’indique pas. Les pièces jointes ne sont pas transmises et restent dans le champ. |
| `NewChatHandler`                   | `(submission) => Effect.Effect<boolean>`. `true` : le plugin a pris le message et le cœur vide le brouillon si la prise est toujours active. `false` ou un échec : rien n’est envoyé et le brouillon reste tel quel.                     |
| `useNewChatClaim(handler \| null)` | Prend l’envoi tant que `handler` n’est pas nul et que le composant reste monté. Rend le `Support` de la prise, ou `null` avant la réponse. Mémoriser `handler` : une nouvelle fonction libère puis reprend l’envoi.                      |

Un seul plugin tient l’envoi à la fois : une deuxième prise répond `Unsupported` jusqu’à la libération de la première. Un envoi reçu pendant le traitement du précédent est ignoré. Seul le profil exact 26.1209.22210 connaît cet écran. Ailleurs, la prise répond `Unsupported` et Codex garde son envoi. L’[adaptateur](../../packages/codex-adapter/src/composer/new-chat-claim.ts) remplace la méthode `emit` de l’émetteur du compositeur affiché et intercepte le clic du bouton d’envoi en phase de capture. Il rétablit l’émetteur d’origine à la libération et suit le compositeur quand React le recrée. Les tests [unitaires](../../packages/codex-adapter/test/composer/new-chat-claim.test.ts) et [d’intégration](../../packages/codex-adapter/test/composer/new-chat.test.tsx) protègent ces garanties.

Pour ouvrir le chat créé, appeler `ChatNavigation.open({ from: null, to })`. L’adaptateur l’accepte seulement si aucun chat n’est affiché et si la route est celle de l’accueil.

```tsx
import { type NewChatHandler, type NewChatSetupProps, useNewChatClaim } from "@chatgpt-mod/sdk"
import { Switch } from "@chatgpt-mod/ui"
import { Effect } from "effect"
import { useState } from "react"

// Défini une fois : la prise reste stable tant que le switch reste actif.
const keepDraft: NewChatHandler = () => Effect.succeed(false)

export const Mode = ({ cwd }: NewChatSetupProps) => {
  const [on, setOn] = useState(false)
  const support = useNewChatClaim(on && cwd !== null ? keepDraft : null)
  return (
    <Switch checked={on} disabled={cwd === null} onCheckedChange={setOn}>
      {support?._tag === "Unsupported" ? "Prise refusée — " + support.reason : "Suspendre l’envoi"}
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
import { definePlugin, defineTab, Panels, registerTab, Tabs } from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

const details = defineTab({
  id: "details",
  title: "Détails",
  component: () => <p>Informations de la fenêtre</p>,
  navigation: { label: "Détails" },
})

export const plugin = definePlugin({
  id: "sample-details",
  inject: [Panels, Tabs],
  config: Schema.Struct({}),
  setup: () => registerTab(details).pipe(Effect.asVoid),
})
```

Pour conserver un état, déclarer `state: defineSetting(key, schema, fallback)` dans l’onglet, injecter `Settings` et utiliser `useTabState(tab)` dans son composant. La valeur est enregistrée pour l’extension et la clé de réglage, indépendamment du chat affiché.

Lors de la prise de focus, `open({ fullView: true })` agrandit l’onglet et `open({ fullView: false })` rétablit le partage avec le chat. Omettre `fullView` pour conserver la disposition actuelle. Un appelant qui utilisait `false` comme valeur neutre doit désormais omettre la propriété. Consulter le [dimensionnement des panneaux](resizable-panels.md) et [l’ancre au-dessus du compositeur](composer-above.md).

Un onglet s'ouvre dans la barre d'onglets du chat affiché, à côté de Modifications, du navigateur ou du terminal ; chaque chat a ses onglets. `useTab(tab)` donne `isOpen`, `isActive`, `fullView`, `open({ focus, fullView })`, `activate`, `close` ; `openTab(tab)` l'ouvre depuis un Effect ; `usePanel(tab).open("tab")` aussi. L'entrée de navigation ouvre l'onglet en affichage complet. Si le stockage local de la copie est disponible, le cœur mémorise les onglets ouverts par chat et les rouvre quand le chat est affiché et le panneau de nouveau enregistré. Là où le build n'a pas d'onglets, `useTabs().supported` est faux et `open` renvoie `Unsupported`.

Sur le profil 26.1209.22210, un onglet de plugin sélectionné dans un volet masqué reste ouvert. `isActive` vaut alors `false` et `Tabs.current` publie `active: null`. Pour le révéler, appeler `open({ focus: true, fullView: false })`. Réserver `close()` à une demande de fermeture. Les [tests du bandeau](../../packages/codex-adapter/test/tabs/tabs.test.tsx) vérifient le masquage et le réaffichage.

## Approbations

`onApproval(handler)` (avec `inject: [Approvals]`) reçoit chaque demande que l'agent attend : `kind` `command` (`command` tel que Codex l'affiche, `commandLine`, `cwd`), `file-change` (`files`, `grantRoot`) ou `permissions` (`network`, `read`, `write`), avec `chatId`, `reason`, `summary`. Il renvoie (valeur, Promise ou Effect) `Approval.allow(note?)`, `allowForSession`, `deny`, `cancel` (refuse et arrête le tour) ou `ask` (Codex demande à l'utilisateur, comme sans plugin). Les gestionnaires enregistrés votent en parallèle. Un échec ou un délai de trois secondes dépassé compte comme `ask` pour ce seul vote. Par priorité décroissante, le moteur retient l’annulation, le refus, l’autorisation ponctuelle, l’autorisation de session puis la décision manuelle. Pour une demande de permissions, une annulation vaut refus. Si l’auto-approbation est désactivée dans la page « Mods », les autorisations sont ignorées. `useApprovalLog()` expose les votes et leur résultat. Une décision manuelle laisse la demande à Codex. Le cœur affiche une notification uniquement après avoir transmis une réponse à une demande encore en attente. Détails : [ADR 0018](../adr/0018-reponses-des-plugins-aux-approbations.md).

## Kit UI

Les composants suivent le thème de Codex par les variables `--cgm-*` que le cœur relie au build ([ui-kit.md](ui-kit.md)) : `Button` (`color`, `variant`, `size`), `IconButton`, `Badge`, `Switch`, `Select`, `TextField`, `SettingsSection`/`SettingsRow`, `Tabs`, `Menu`, `Popover`, `Dialog`/`Sheet`, `toast`… Pour un style en ligne : `cssVar("text-secondary")`, liste dans `tokens`, intentions dans `INTENT_COLORS`. Le cœur monte un `Toaster` par fenêtre : un plugin n'en monte pas.

## Configuration (`config.json`)

```json
{
  "plugins": {
    "sample-details": { "enabled": false },
    "sample-preferences": { "config": {}, "settings": { "compact": true } }
  }
}
```

`settings` est écrit par le cœur ([ADR 0013](../adr/0013-reglages-persistes-et-page-parametres.md)) ; les autres clés sont conservées.

## Tests de plugin

Le guide [Tester les plugins](testing-plugins.md) présente les doubles de `@chatgpt-mod/sdk/testing`. `makeTestSessions()` répond `blocked` par défaut. Pour simuler un hôte compatible avec la création directe, fournir `protection`, `spawnChild`, `read` et `startTurn`, puis partager `fakeStorage()` entre deux ouvertures du plugin. Faire échouer le test si `requestAgent` est appelé ou si `startTurn` vise le parent.

Sans `spawnChild`, un double peut fournir explicitement un gestionnaire `requestAgent` pour simuler une création sans tour réel. Cette facilité de test ne permet aucun envoi au parent en mode strict dans l’adaptateur officiel. Pour simuler une navigation refusée, utiliser `testCore({ unsupported: ["chatNavigation"] })`.

Pour les sessions, `testCore({ sessions, sessionWorkflow, storage })` accepte des implémentations de test. Utiliser `core.sessions.emit` et `core.sessionWorkflow.emit` pour simuler des notifications. `core.surface.view()` expose la vue de remplacement et `core.surface.setAvailable(false)` simule une perte de cible. Voir les [tests de la surface simulée](../../packages/sdk/test/sessions/session-surfaces.test.tsx).

`@chatgpt-mod/sdk/testing` fournit `testCore(options)` : un cœur en mémoire. Options : `sidebar`, `unsupported` (ids d'ancres, et `"tabs"` pour un build sans onglets), `instances` (props de chaque instance d'une ancre), `appServer` (résultats par méthode), `native: false` (menus, fenêtres et raccourcis répondent `Unsupported`, comme sans preload), `appTabs` (onglets de Codex déjà ouverts), `approvalTimeout` (délai des gestionnaires d'approbation, 3 s par défaut). Accès : `anchor(id)` et `anchors(id)` (un hôte par instance, partagé par les plugins montés sur l’ancre), `panel("<plugin>/<panel>")`, `locate(cible)` (même grammaire que [`__chatgptMod.locate`](hooks.md#retrouver-une-surface-montée)), `tabs` (`view()`, `tab("<plugin>/<onglet>")`, `destinations()`, `navigate(label)`), `emit(event, payload)` (charges complètes : `origin`, `active`), `conversation`, `showChat(chatId)` (chat affiché + `ActiveChanged`), `requestApproval(request)` (rend la décision journalisée, `outcome` = `"ask"` si Codex demanderait), `approvals.log` et `approvals.setAutoApprove(false)`, `composer.draft` et `composer.submit(text)` (prompt après transformations), `composer.sendNewChat(target?)` (envoi depuis l’écran Nouveau chat : `"codex"` si aucun plugin ne le tient, sinon la réponse du plugin ; un message pris vide le brouillon), `workspace`, `agent.current/models/updates`, `notices`, `visibleSidebar()`, `stored`, `contextMenu.open(...cibles)` (entrées que verrait l'utilisateur, `select()` pour en choisir une), `window.state("current" | "<plugin>/<panel>")` et `window.actions`, `shortcuts.press(keys)` et `shortcuts.registered()`.

## Build et développement

`bun run build` produit `dist/loader/{loader.cjs, preload.cjs, renderer-host.js}` et `dist/plugins/<id>/` (les exemples sont chargés sur demande avec `launch --examples`). `bun run dev -- --port 9333` reconstruit et recharge la copie lancée avec `--dev`. Console de la copie : `__chatgptMod.status()`, `__chatgptMod.diagnostics()`.

## Interdit dans un plugin (vérifié par le lint)

Import de `runtime`, `codex-adapter`, `loader`, `protocol`, `react-dom` ; globals `document`, `window`, `MutationObserver`, `localStorage`, `fetch`, `WebSocket`, `requestAnimationFrame`, `navigator`… S'il manque une capacité, elle s'ajoute dans le SDK et l'adaptateur.

## Organisation interne du SDK

Seul `index.ts` reste à la racine des sources du SDK. Les capacités sont rangées par domaine. `chat/` regroupe la conversation, l'espace de travail et les appels app-server. `persistence/` regroupe le stockage et les trackers. `surfaces/` regroupe les panneaux, les onglets, la fenêtre, les ancres, les emplacements, le menu contextuel, les raccourcis, la barre latérale et les notifications. Les réglages occupent `settings/` et les approbations occupent `approvals/` avec le moteur de vote. Les primitives sont rangées par rôle. `react/` relie les services et les portées Effect aux composants, et `reactivity/` porte les valeurs observables et le bus d'événements. Les doubles de `@chatgpt-mod/sdk/testing` suivent le même rangement (`testing/chat`, `testing/host`, `testing/persistence`), comme les tests de `packages/sdk/test`. Cette organisation est interne. Les points d'entrée `@chatgpt-mod/sdk` et `@chatgpt-mod/sdk/testing`, leurs exports et leur comportement restent identiques. [`approvals/approvals.test.ts`](../../packages/sdk/test/approvals/approvals.test.ts) protège la règle du vote le plus restrictif et le traitement d'un délai dépassé. [`surfaces/surfaces.test.tsx`](../../packages/sdk/test/surfaces/surfaces.test.tsx) couvre les surfaces par l'entrée publique.
