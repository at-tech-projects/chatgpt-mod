# Workflows du SDK

Le moteur calcule les transitions d’un graphe de tâches à partir de sa définition et d’un journal ordonné. Le calcul est synchrone et identique sous Windows et macOS. Il ne dépend ni de Codex ouvert, ni d’une horloge, ni de Git. Le code appelant produit les identifiants et décide comment exécuter les tâches.

## Premier départ

```ts
import { createWorkflow, readyTasks, transitionWorkflow } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

const definition = {
  runId: "run-7",
  tasks: [
    { id: "a", gates: ["accuracy"], maxCorrections: 2 },
    { id: "b", dependsOn: ["a"] },
  ],
}

const first = Effect.gen(function* () {
  const state = yield* Effect.fromResult(createWorkflow(definition))
  const [task] = readyTasks(state)
  if (task === undefined) return state
  return yield* Effect.fromResult(
    transitionWorkflow(state, {
      type: "start",
      id: "event-1",
      runId: state.runId,
      revision: state.revision,
      taskId: task.id,
      assignee: "worker-5",
    }),
  )
})
```

La tâche `a` est attribuée à `worker-5` pour la tentative 1. Son succès ouvre une attente de preuve. La tâche `b` devient disponible après validation de `accuracy` pour la version produite.

Les fonctions suivantes sont synchrones et s’importent depuis `@chatgpt-mod/sdk`.

| Appel                                                                              | Retour                                                           |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `createWorkflow(definition: WorkflowDefinition)`                                   | `WorkflowResult` à la révision 0                                 |
| `transitionWorkflow(state: WorkflowState, event: WorkflowEvent)`                   | `WorkflowResult` après un événement                              |
| `replayWorkflow(definition: WorkflowDefinition, events: readonly WorkflowEvent[])` | `WorkflowResult` après le journal, arrêt au premier refus        |
| `readyTasks(state: WorkflowState)`                                                 | `readonly WorkflowTask[]` dans l’ordre déclaré, sans attribution |

`WorkflowResult` est un `Result.Result<WorkflowState, WorkflowError>` d’Effect. Dans React, le réducteur peut garder le dernier état valide et exposer le refus à la vue. Produire les identifiants en dehors du réducteur.

## Graphe et événements

La définition contient `runId` et un tableau non vide `tasks`. Chaque tâche possède un `id` unique. Les listes facultatives `dependsOn` et `gates` sont vides par défaut et sans doublons. Les dépendances peuvent viser une tâche déclarée plus loin. Une référence absente ou un cycle invalide la définition.

Chaque événement porte un `id` unique dans l’exécution, `runId`, la `revision` **avant** application et un `type`. Les identifiants, versions, références et motifs sont des chaînes non vides sans espaces en bordure. Le SDK refuse les champs inconnus. Chaque acceptation ajoute un élément à `state.events` et incrémente `state.revision` de 1. Un refus ne consomme ni identifiant ni révision.

| `type`             | Champs supplémentaires                                   | Effet                                                                                                                                                                      |
| ------------------ | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start`            | `taskId`, `assignee`                                     | L’exécution doit être `running`. Seule une tâche `pending` dont toutes les dépendances sont `succeeded` peut démarrer. Passage à `running` et incrément de `attempt`.      |
| `ask`              | `taskId`, `attempt`, `assignee`, `result: unknown`       | Passe de `running` à `input`. Conserve la tentative, son attribution et la demande JSON dans `result`. Libère la place d’exécution.                                        |
| `answer`           | `taskId`, `attempt`, `assignee`, `answer: string`        | Répond à cette attente précise. Remet la tâche en `pending` et incrémente `clarifications`.                                                                                |
| `succeed`          | `taskId`, `attempt`, `assignee`, `version`, `result`     | Résultat JSON de la tentative active. Passage à `waiting` si une preuve est requise, sinon à `succeeded`.                                                                  |
| `fail`             | `taskId`, `attempt`, `assignee`, `result`                | Conserve le diagnostic JSON, passe à `failed` et bloque les dépendants.                                                                                                    |
| `prove`            | `taskId`, `attempt`, `version`, `gate`, `by`, `evidence` | Atteste une condition déclarée sur cette version. `by` identifie le validateur et `evidence` référence la preuve. La dernière condition satisfaite donne `succeeded`.      |
| `invalidate`       | `taskId`, `proofId`, `reason`                            | Retire la preuve active identifiée par l’`id` du `prove`. Conserve le résultat et les autres preuves. La tâche revient à `waiting`.                                        |
| `correct`          | `taskId`, `attempt`, `reason`                            | Rouvre une tâche `failed`, `waiting` ou `succeeded` dans la limite prévue. Efface le résultat courant et les preuves. Le prochain `start` attribue une nouvelle tentative. |
| `pause` / `resume` | Aucun                                                    | Suspend les départs puis réévalue les tâches. Les retours en vol restent recevables en pause.                                                                              |
| `cancel`           | Aucun                                                    | Annule la file et attend la confirmation des travaux en cours.                                                                                                             |
| `stopped`          | `taskId`, `attempt`, `assignee`                          | Confirme l’arrêt d’une tâche `stopping` après annulation ou invalidation.                                                                                                  |

La révision du journal ordonne les événements. La `version` désigne le résultat précis d’une tentative. Après retrait, la même référence de preuve est refusée pour la même condition de cette tentative, même avec un nouvel identifiant d’événement.

## Demander une clarification

Émettre `ask` quand la tentative a cessé de travailler et attend une précision. Le type d’entrée `WorkflowEvent` accepte un `result` inconnu pour cette demande. Le schéma vérifie que la valeur est JSON avant de l’inscrire dans `state.events` et `task.result`. Le moteur refuse une valeur incompatible, une réponse vide ou une réponse composée uniquement de blancs avec `InvalidEvent`. La réponse est conservée telle quelle dans le journal.

Tant que la tâche est en `input`, elle reste indisponible et ses dépendants attendent. Hors pause, le workflow reste `running` même si aucun départ n’est possible tant qu’une réponse est attendue. Une pause autorise `ask` et `answer`, mais le départ suivant exige une reprise.

Pour répondre, reprendre les trois champs `taskId`, `attempt` et `assignee` de la demande avec un nouvel identifiant et la révision courante. Le moteur signale `StaleAttempt` si la tentative diffère et `WrongAssignee` si l’attribution diffère. Pendant l’attente, le moteur refuse une deuxième question ou un résultat final avec `InvalidTransition`. Après acceptation, `assignee` et `result` reviennent à `null`. L’appelant retrouve la demande et la réponse dans `state.events` pour préparer le prochain `start`, éventuellement avec un autre exécutant.

`WorkflowTask.clarifications?: number` cumule les réponses acceptées depuis le premier départ, même après correction ou invalidation. Son absence vaut zéro. Avec `maxCorrections: 0`, une première réponse autorise la tentative 2, une deuxième la tentative 3, et ainsi de suite sans limite de clarifications.

## Corrections et interruptions

- `maxCorrections` est un entier positif ou nul, par défaut **1** en plus du premier départ. Chaque `start` incrémente `attempt` à partir de zéro, sans remise à zéro. Pour vérifier le budget avant une correction ou après une invalidation, comparer `task.attempt - (task.clarifications ?? 0)` à `task.maxCorrections`. Si le premier nombre dépasse le second, aucun nouveau départ pour correction n’est permis.
- `correct` et `invalidate` réinitialisent tous les dépendants directs et indirects, y compris leurs preuves. Les autres branches restent intactes. L’historique des tentatives reste consultable dans `state.events`. Une demande de correction hors budget échoue avec `CorrectionLimit`. Une révocation reste possible et un dépendant sans budget devient `exhausted`.
- Une invalidation en amont efface la demande en `input` sans attendre `stopped`. Une question restée sans réponse ne donne aucun départ gratuit. Une réponse tardive est refusée. De même, `cancel` passe directement la tâche en `cancelled`.
- Une tâche en cours affectée par une invalidation passe à `stopping`. Son résultat est désormais refusé. Elle attend `stopped` avant tout nouveau départ. Le code appelant doit demander et vérifier l’arrêt effectif.
- L’exécution est `blocked` si le graphe reste incomplet sans départ possible, travail en cours, preuve ou réponse attendue. Une correction autorisée peut la débloquer. En pause, `paused` reste visible jusqu’à reprise ou annulation. Une fois toutes les tâches réussies, l’exécution passe à `completed`, à la reprise si la dernière tâche a réussi pendant la pause. Seuls `correct` et `invalidate` peuvent rouvrir cette exécution.
- Après `cancel`, seuls les `stopped` attendus sont acceptés pendant `cancelling`. Le dernier arrêt confirmé donne `cancelled`, état définitif. Sans tentative active, l’annulation est immédiate.

## Rejeu et intégration

Les anciens journaux se rejouent sans migration et les tâches sans réponse acceptée gardent leur forme initiale. Avant de produire ces événements, prévoir le cas `input` dans les traitements exhaustifs de `WorkflowTask.status` et les cas `ask` et `answer` dans ceux de `WorkflowEvent.type`. Un ancien lecteur ne les reconnaît pas.

Conserver la définition initiale avec les événements acceptés. `WorkflowDefinition` et `WorkflowEvent` sont également des schémas Effect. À la lecture de données externes, décoder la définition et le tableau d’événements avec `Schema.Array(WorkflowEvent)` en refusant les champs inconnus. Reconstruire l’état par `replayWorkflow` avant utilisation. Traiter les instantanés comme des valeurs en lecture seule.

`WorkflowError.code` distingue les données invalides (`InvalidDefinition`, `InvalidEvent`), la concurrence (`WrongRun`, `DuplicateEvent`, `StaleRevision`), l’attribution (`UnknownTask`, `StaleAttempt`, `WrongAssignee`), la preuve (`StaleVersion`, `InvalidProof`) et les refus de transition (`InvalidTransition`, `CorrectionLimit`). Pour un événement refusé au rejeu, `WorkflowError.revision` donne son indice à partir de zéro.

Pour distinguer un événement déjà appliqué d’une décision encore à enregistrer, relire le journal et comparer l’événement entier avec celui qui porte le même `id`. `DuplicateEvent` seul ne prouve pas que les deux contenus concordent. La révision du workflow compte les événements acceptés. La révision du [document de stockage](storage.md) compte les publications de ce document. Utiliser chacune à sa propre frontière.

## Partager une limite entre plusieurs workflows

`assignedTasks(state)` retourne les tâches en cours d’exécution ou d’arrêt. Une pause conserve les affectations en cours. Les tâches en `waiting` ou `input` ne consomment aucune place, même si `assignee` reste renseigné.

`nextWorkflowTask(states, limit, eligible?)` choisit une paire `{ state, task }` parmi les tâches prêtes. Dans chaque état, la première tâche prête et éligible dans l’ordre déclaré est candidate. Le choix entre états privilégie les workflows qui ont le moins de tâches affectées, puis le moins de tentatives lancées, puis l’ordre des entrées. Le prédicat facultatif `(state, task) => boolean` filtre les candidats. Les tâches actives de tous les états fournis comptent dans la limite, même sans candidat éligible. La fonction renvoie `undefined` en l’absence de place, de candidat ou de limite entière positive sûre.

Le choix ne réserve aucune place. Recalculer après chaque `start` accepté. Si deux fenêtres doivent respecter un plafond commun, deux écritures conditionnelles dans des documents distincts peuvent toutes deux réussir. Pour rendre cette décision atomique avec `Storage`, regrouper les départs qui se partagent le plafond dans un même document et publier sous sa révision lue. Après `Conflict`, relire et recalculer avant tout envoi externe. Une écriture confirmée ne prouve pas que le travail externe a démarré.

## Autorisation Git facultative

Le moteur de workflow ne demande aucun accès au dépôt. Pour une opération qui exige une copie Git, `worktreesAvailable(projectId, chatId)` sonde l’autorisation courante sans ouvrir de dialogue. Si elle manque, une action explicite de l’utilisateur peut appeler `requestWorktreeAccess(projectId, chatId)`. Continuer uniquement sur `"Available"`. Une reprise automatique ne doit pas redemander un accord révoqué.

`requestWorktreeAccess(projectId: string, chatId: string)` renvoie un `Effect.Effect<WorktreeAccessReply, never, Worktrees | Sessions | PluginContext | ConversationState>`. Injectez `Worktrees`, `Sessions` et `ConversationState`. Le SDK prend l’identité du plugin dans `PluginContext` et le dossier dans `Sessions.read(chatId)`. Le plugin ne fournit aucun chemin. Avant la demande et au retour, même en cas de refus, le SDK vérifie que le même chat racine est affiché et que son identifiant, son projet et son dossier concordent. En l’absence d’identifiant de projet, le dossier sert de clé.

Le service facultatif `Worktrees["Service"].requestAccess` reçoit un `WorktreeAccessRequest` de forme `{ plugin, projectId, chatId, cwd }`. Les trois identifiants suivent les contraintes de `WorktreeRequest`. Le dossier contient de 1 à 32 767 caractères, sans espaces en bordure ni caractères de contrôle. Le pont utilise le canal indépendant `worktreeAccess`, sans délai imposé à la décision humaine. Si le projet est déjà autorisé pour la même racine, le processus principal répond `"Available"` sans nouveau dialogue. Pour un nouvel accord, il vérifie le dépôt, présente le chemin dans la fenêtre active, revérifie le dépôt et la configuration puis inscrit la racine dans `worktreeProjects` de `config.json`. L’accord porte sur le projet et peut servir aux autres plugins actifs. Elle ne crée aucun worktree à elle seule.

`WorktreeAccessReply` est une chaîne. `"Cancelled"` indique une annulation, `"NotRepository"` un dossier qui ne convient pas à Git et `"Conflict"` un conflit d’autorisation. `"Unavailable"` couvre aussi les anciens ponts sans ce canal, une lecture impossible, un contexte modifié ou une réponse invalide. Dans ces cas, interrompez le lancement. Un changement de chat peut invalider le résultat local après une confirmation déjà enregistrée.

Pour tester le parcours, utilisez `createCodexSimulator({ allowGuardedSession: true, requestWorktreeAccess: "Available" })`. Sans cette dernière option, la capacité est absente. Le simulateur accepte les cinq réponses, cumule les demandes dans `sim.trees.accessRequests` et accorde uniquement le projet demandé sur `"Available"`. Les [tests du SDK](../../packages/sdk/test/worktrees/worktrees.test.ts) et [du pont](../../packages/codex-adapter/test/projects/worktrees.test.ts) couvrent les changements de contexte et les réponses incompatibles. Ils simulent la décision sans ouvrir de dialogue natif ni écrire sur disque.

## Preuves locales

Les [tests du moteur](../../packages/sdk/test/workflow/workflow.test.ts) vérifient le rejeu JSON, les erreurs de révision, la révocation avec arrêt en cours, les budgets épuisés et la capacité partagée en pause. Les [tests de clarification](../../packages/sdk/test/workflow/clarifications.test.ts) couvrent les réponses concurrentes ou périmées, la capacité libérée, les reprises successives, la pause, l’annulation, les invalidations et le rejeu. L’[implémentation du moteur](../../packages/sdk/src/workflow/index.ts) n’inspecte aucun résultat externe. Les droits Git, la disponibilité de la session et la réalité d’un arrêt ou d’une preuve restent à vérifier par l’appelant sur chaque hôte.
