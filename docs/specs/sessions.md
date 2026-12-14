# Sessions et tours

Le service Effect `Sessions` agit sur le serveur de la fenêtre. Un plugin déclare `inject: [Sessions]` et obtient le service avec `yield* Sessions`. Chaque requête vise un identifiant explicite. Changer de conversation pendant un appel ne change pas sa cible.

Le [contrat TypeScript](../../packages/sdk/src/sessions/sessions.ts) définit les options et les résultats. L’[adaptateur](../../packages/codex-adapter/src/sessions/host.ts) utilise les requêtes et notifications du service `AppServer`. Les schémas reprennent le sous-ensemble utile des [types officiels v2](../research/hooks/app-server-protocol.md), générations locale stable et expérimentale. Une méthode expérimentale peut manquer ou être refusée sur un serveur donné.

## Conversations et filiation

| Appel                                            | Résultat et portée                                                                                                                                                                             |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create({ cwd, model, serviceTier, ephemeral })` | `thread/start` crée un thread indépendant. Toutes les options sont facultatives.                                                                                                               |
| `read(id, { includeTurns })`                     | `thread/read` renvoie un `SessionThread`. Par défaut, le tableau des tours est vide.                                                                                                           |
| `list(query)`                                    | `thread/list` renvoie une page. Les filtres portent sur les archives, le titre et le dossier. Le serveur choisit les sources interactives par défaut.                                          |
| `loaded(pagination?)`                            | `thread/loaded/list` renvoie les identifiants des threads en mémoire dans `data` et un `nextCursor` opaque. Passer `{ cursor, limit }` pour paginer. Un thread chargé peut être inactif.       |
| `children(id, query)`                            | Filtre expérimental de `thread/list` sur les sous-agents directs. Un fork, un autre parent ou le parent lui-même invalide la page.                                                             |
| `descendants(ancestorId, options?)`              | `thread/list` avec `ancestorThreadId` et les sources de sous-agents. Renvoie une page vérifiée à toute profondeur, avec les mêmes options et curseurs que `list`.                              |
| `resume(id, options)`                            | `thread/resume` rejoint ou recharge le thread. Renvoie `thread`, les curseurs d’historique et le mode de collaboration connu.                                                                  |
| `fork(id, options)`                              | `thread/fork` renvoie un nouveau thread avec `forkedFromId === id`. Si fourni, `lastTurnId` est inclus et doit désigner un tour terminé.                                                       |
| `archive(id)` et `unarchive(id)`                 | `thread/archive` accuse réception. `thread/unarchive` renvoie le thread désarchivé. Utiliser `resume` pour le reprendre. Archiver un enfant ne libère pas sa place dans la capacité du parent. |
| `compact(id)`                                    | `thread/compact/start` demande un compactage. Sa fin peut être observée via l’événement `compacted`.                                                                                           |
| `revert(id, beforeTurnId)`                       | **Destructif.** `thread/revert` retire le tour indiqué et tous les suivants de l’historique paginé persistant. Les fichiers restent inchangés. Le résultat contient le thread et les curseurs. |

Le contrôle local ajoute des opérations facultatives sur une racine encadrée. `recycleGuarded(chatId)` la recharge au repos pour libérer les places des agents déjà créés. Voir [le contrôle des sessions](session-control.md#recharger-une-racine-encadrée).

**Projet d’un fil.** Certains fils locaux arrivent sans `projectId` dans `thread/read`. L’adaptateur complète alors ce champ à partir de l’espace de travail, par la liste des chats ou par la racine du projet qui contient le dossier. Pour que l’identité ne dépende pas du moment du chargement, `read` attend au plus cinq secondes le premier chargement complet de `project/list` et `thread/list`. Ce chargement est réessayé chaque seconde pendant une minute, car le client local de la page ne répond qu’une fois un chat monté. Passé ce délai, le fil garde le `projectId` du serveur, éventuellement absent. Un plugin qui range des données par projet doit donc relire le fil avant chaque effet et refuser un changement de projet. Le [test de résolution](../../packages/codex-adapter/test/sessions/project.test.ts) et le [test de chargement](../../packages/codex-adapter/test/projects/workspace-load.test.tsx) protègent ce comportement.

`SessionThread.modelProvider` reprend le fournisseur que `thread/read` indique pour le fil, par exemple `openai` pour le fournisseur intégré de Codex. Le champ est facultatif et peut être nul selon le build. Il ne dit pas si `openai_base_url` redirige ce fournisseur vers un proxy. Le même champ figure dans `AppServerSchemas.Thread` et dans le résultat typé de `callAppServer("thread/read")`. L’usage qu’en fait l’adaptateur est décrit dans [le choix du canal de coordination](coordination-models.md#choisir-le-canal-de-la-demande).

Les opérations sur un thread utilisent `thread.id`. Pour reconnaître un enfant direct, vérifier `child.parentThreadId === parent.id`. Un enfant créé par `spawn_agent` peut avoir son propre `sessionId`, comme observé avec le CLI 0.175 et un fournisseur simulé. Une égalité ou une différence de `sessionId` ne permet donc pas de déduire la filiation.

Pour chaque résultat de `descendants`, l’adaptateur remonte les liens `parentThreadId` jusqu’à l’ancêtre demandé. Il réutilise les threads de la page et les chaînes déjà vérifiées pendant cet appel. Il lit chaque parent manquant une seule fois via `thread/read`, sans les tours, dans la limite de 64 lectures supplémentaires pour toute la page. Un cycle, un fork dans la chaîne, un doublon, l’ancêtre lui-même, une filiation incohérente ou un dépassement de cette limite invalide toute la page (`incompatible`). Une lecture refusée renvoie `unavailable`. Réduire `limit` peut aider si plusieurs branches épuisent le budget.

`forkedFromId` indique l’origine d’une copie et `attachedToThreadId` un rattachement persistant facultatif. Ces liens sont indépendants de la filiation. Pour un fork éphémère, l’adaptateur envoie `excludeTurns: true` et refuse une valeur explicite `false` avant l’envoi. Les champs `agentRole` et `agentNickname` décrivent le rôle et le surnom attribués par le moteur quand il les connaît.

Les appels client documentés ne permettent pas de créer directement un sous-agent avec un rôle choisi. Un élément `agent-call` portant `spawnAgent` décrit une opération observée. Vérifier la filiation sur le thread obtenu avant d’utiliser son identifiant. Une page vide ne prouve pas l’absence d’enfants, notamment pour les travaux éphémères. Le champ expérimental `canAcceptDirectInput` absent ou nul laisse la capacité inconnue.

## Tours et réglages

Utiliser `SessionTurn.id` pour cibler le tour serveur. Le CLI 0.177 peut aussi fournir `clientTurnId`, un identifiant opaque de corrélation en lecture seule. Sa valeur peut être nulle. Le champ est absent sur le CLI 0.175. Le SDK le restitue dans les réponses et événements qui contiennent le tour. Il reste distinct de `clientUserMessageId` et ne sert jamais de cible.

- `startTurn(id, text, options?)` envoie du texte simple par `turn/start` et renvoie le tour rapporté par le moteur. En présence d’un tour actif, le serveur peut lui ajouter l’entrée. `parentTurnId` et `rootTurnId` attribuent un travail à une chaîne de tours sans changer la filiation des threads. `clientUserMessageId` ne garantit pas la déduplication.
- `steerTurn(id, expectedTurnId, text)` utilise la précondition de `turn/steer` et vérifie l’identifiant retourné. `interruptTurn(id, turnId)` envoie `turn/interrupt`. Attendre `turn-completed` ou relire l’historique pour connaître l’issue.
- `listTurns(id, { cursor, limit, sortDirection, itemsView })` lit une page via `thread/turns/list`. Pour un historique paginé, préférer `excludeTurns: true` à la reprise ou au fork. Utiliser `turnsBackwardsCursor` avec `sortDirection: "desc"` après une reprise ou un retour en arrière. Continuer avec `nextCursor`. Les éléments suivent `itemsView` (`notLoaded`, `summary`, `full`) et la représentation simplifiée du SDK.
- `models(options?)` lit une page de `model/list`, avec filtre de fournisseur et option `includeHidden`. `yield* sessions.collaborationModes` lit les préréglages expérimentaux de `collaborationMode/list`. Un champ nul dans un préréglage peut nécessiter un choix explicite.
- `updateThreadSettings(id, patch)` configure les tours suivants via `thread/settings/update`. `updateTurnSettings(id, turnId, patch)` cible les étapes restantes du tour indiqué via `turn/settings/update`. Ces deux appels sont expérimentaux. Le second renvoie `applied` ou `targetUnavailable`. Les étapes déjà lancées et les sous-agents conservent leurs réglages.

Les réglages communs sont `model`, `effort`, `summary` et `serviceTier`. Pour les mises à jour, omettre `serviceTier` conserve sa valeur et `null` la retire. Les réglages de `startTurn` peuvent persister sur les tours suivants. `serviceTierForTurn` vise uniquement le nouveau tour. Le mode expérimental `collaborationMode: { mode: "plan", model: "…", effort: null }` est accepté au démarrage d’un tour et pour les réglages du thread. Il utilise les instructions intégrées du mode `plan` ou `default` et prend la priorité sur le modèle et l’effort au démarrage.

## Observation et échecs

L’événement `token-usage` reprend `thread/tokenUsage/updated`. Il porte `threadId`, `turnId`, le cumul `total`, le dernier pas `last` et la taille de la fenêtre de contexte `modelContextWindow` en jetons (`null` si inconnue). Chaque relevé contient `totalTokens`, `inputTokens`, `cachedInputTokens`, `cacheWriteInputTokens` (zéro si omis), `outputTokens` et `reasoningOutputTokens`. Afficher le cumul fourni par le serveur sans additionner les notifications successives.

Dans une vue React, `useSessionEvent(threadId, handler)` filtre déjà par thread. Dans le gestionnaire, tester `event.kind === "token-usage" && event.turnId === turnId` avant de lire les compteurs. Fermer le scope détache les écouteurs locaux et préserve les autres consommateurs du thread.

`onEvent` écoute les notifications de la fenêtre, auxiliaires comprises, jusqu’à la fermeture du scope. Filtrer par `threadId` et, pour le suivi d’un travail, par identifiant de tour. Exemple pour un plugin qui veut suivre un seul tour déjà connu.

```ts
import { Sessions, type SessionTurn } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

const observe = (threadId: string, turnId: string, report: (turn: SessionTurn) => void) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    yield* sessions.onEvent((event) => {
      if (
        event.kind === "turn-completed" &&
        event.threadId === threadId &&
        event.turn.id === turnId
      ) {
        report(event.turn)
      }
    })
  })
```

Le SDK expose `started`, `status`, `settings`, `archived`, `unarchived`, `closed`, `deleted`, `reverted`, `compacted`, les débuts et fins de tours et d’éléments. Un thread actif peut attendre une approbation ou une saisie. Après un tour `failed`, par exemple une erreur du fournisseur, le moteur place le thread en `systemError`. Il reste chargé, accepte un nouveau tour et revient à `idle` après un tour réussi. `sessionAtRest(status)` renvoie `true` pour `idle` et `systemError`. Le SDK l’utilise pour exiger un parent au repos, par exemple dans `rootAgentScope` et avant un envoi à un enfant. Le [test de l’adaptateur](../../packages/codex-adapter/test/sessions/coordination-dispatch.test.ts) vérifie qu’une racine encadrée dans cet état garde son contrôle local. Un événement `turn-error` avec `willRetry: true` indique que le moteur prévoit un nouvel essai. Attendre la fin du tour avant de conclure à un échec. Les éléments `agent-activity` et `agent-call` contiennent les identifiants fournis par le serveur. Les notifications mal formées sont ignorées. Aucune garantie de rejeu, d’ordre entre requête et notification ou de livraison unique. Après une coupure, relire l’état.

`SessionError.reason` distingue une entrée refusée avant envoi (`invalid`), un échec du transport ou du serveur (`unavailable`) et une réponse invalide ou incohérente (`incompatible`). Après envoi, une erreur peut laisser l’issue inconnue. Aucune écriture n’est répétée automatiquement. L’API exclut les paramètres d’approbation, de sandbox, de profil de permissions et de configuration libre. Elle conserve les règles du serveur. Elle ne garantit ni le confinement d’un plugin hostile, ni la délégation obligatoire, ni l’inactivité du parent.

## Vérification hors ligne

`makeTestSessions(overrides?)` dans `@chatgpt-mod/sdk/testing` renvoie `{ service, emit }`. Les lectures et les envois sans scénario échouent avec `unavailable`. Par défaut, `protection` et `createProtected` renvoient `blocked`, la réservation locale est active une fois acquise et les méthodes facultatives de contrôle local sont absentes. Par défaut, `emit(event)` livre l’événement aux abonnements ouverts. Avec `testCore({ sessions: overrides })`, utiliser `core.sessions.emit(event)`.

```sh
bun test --parallel packages/sdk/test/sessions/sessions.test.ts packages/codex-adapter/test/sessions/sessions.test.ts packages/codex-adapter/test/sessions/descendants.test.ts packages/codex-adapter/test/sessions/host.test.ts
```

Ces tests utilisent des réponses synthétiques et un pont en mémoire. Ils ne qualifient aucun build installé.

Le test facultatif `bun run test:session-live` lance le CLI autonome en stdio sur un profil jetable, avec un fournisseur simulé sur `127.0.0.1`. Sous Windows, `bun run test:session-store` répète le parcours avec une copie vérifiée du CLI du Store. Les deux vérifient que `loaded()` contient le thread créé, puis que `descendants` retrouve le même enfant natif que `children` après `spawn_agent`. Le parcours vérifie aussi la présence de `clientTurnId` sur le CLI 0.177 et les 10 jetons d’entrée et 2 jetons de sortie déclarés pour le tour de délégation.
