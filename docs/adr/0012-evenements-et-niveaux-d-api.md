# 0012 — Événements typés et deux niveaux d'API

- Statut : accepté
- Date : 2026-12-11
- Complète : [0003](0003-modele-de-plugins.md) (bus d'événements générique)

## Contexte

Les plugins doivent réagir à la conversation sans connaître le protocole, et rester triviaux (règle d'or, [0006](0006-regle-d-or.md)). Certains cas avancés ont pourtant besoin du protocole complet.

## Décision

**Bus d'événements générique** (`Events`, équivalent de `ctx.on`/`ctx.emit` de Cordis) : `defineEvent<A>(id)` crée un type d'événement ; `on(event, handler)` s'abonne jusqu'à l'arrêt du plugin, exécute les gestionnaires un par un dans le contexte du plugin (un gestionnaire peut renvoyer un Effect) et journalise ceux qui échouent ; `emit` publie ; `useEvent` est le pendant React. Le même bus sert aux événements de Codex et à ceux des plugins.

**Haut niveau, sans protocole** : le cœur traduit le trafic en types simples du SDK :

- `Conversation.ChatStarted`, `ChatRenamed`, `PromptSubmitted`, `TurnStarted`, `TurnCompleted`, `ItemStarted`, `ItemCompleted`, `DiffUpdated`, `ApprovalRequested` (types `TurnInfo`, `ChatItem`, `PromptInfo`, `ApprovalInfo`) ;
- services d'état exposés comme `Readable` + hooks : `ConversationState`/`useConversation` (chat affiché, tour en cours, éléments du dernier tour), `Workspace`/`useProjects`/`useChats`, `AgentSettings`/`useAgentSettings`, `Composer`/`useComposer`, `Panels`/`usePanel`, `Notifications`/`useNotify`.

**Niveau avancé, protocole typé** : `AppServer` (`request`, `notifications`, `interceptRequests`) et `callAppServer(méthode, params)`, dont le résultat est décodé par un schéma Effect pour les méthodes connues (`thread/list`, `thread/read`, `model/list`, `project/list`). Ce niveau suit la version du moteur ; il n'expose ni canal, ni enveloppe, ni `hostId`.

Selon le service, une indisponibilité se traduit par l’un des contrats suivants : données `Loadable` (`loading` / `ready` / `unsupported`), `Support` (`Supported` / `Unsupported`) pour les interceptions, erreurs typées (`AppServerError`, `AgentSettingsError`).

## Conséquences

- Un plugin de journal des tours tient en une vingtaine de lignes ; un plugin de notification de fin de tour en dix.
- Le kit de test (`@chatgpt-mod/sdk/testing`) émet ces événements et pilote ces états sans Codex : `core.emit(...)`, `core.conversation.set(...)`, `core.composer.submit(...)`, `core.agent.updates`, `core.notices`, `instances` pour les ancres à props.
- ~~Les événements valent pour tous les chats de la fenêtre, y compris les tours auxiliaires (titres automatiques).~~ Remplacé par [0019](0019-chat-courant-et-filtrage-des-evenements.md) : par défaut, tours de l'utilisateur dans tous les chats, `scope: "active"` pour le chat affiché.

## Alternatives écartées

- Exposer les notifications brutes aux plugins : couplage au protocole, contraire à la règle d'or.
- Des flux Effect (`Stream`) comme API principale : plus lourd pour des plugins React ; les `Readable` suffisent et s'adaptent à `useSyncExternalStore`.
