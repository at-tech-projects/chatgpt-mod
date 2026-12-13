# Workflows du SDK

Un plugin décrit des tâches et soumet des événements. Le SDK calcule les tâches disponibles et l’état suivant sans horloge, génération d’identifiants, stockage ni transport. Le même journal rejoué sur la même définition donne le même état. Le plugin choisit ses étapes, ses responsables et ses critères de validation.

Les [sept diagrammes de séquence](orchestrator/sequences.md) détaillent le partage des responsabilités entre Codex, le SDK et le plugin. Accès directs à [l’affectation du worktree](orchestrator/sequences.md#4-du-premier-lancement-au-worktree-de-l-agent), au [traitement de plusieurs tickets](orchestrator/sequences.md#5-faire-avancer-plusieurs-tickets-et-corriger-un-echec) et au [nettoyage](orchestrator/sequences.md#7-restituer-une-copie-ou-detruire-un-enfant).

## Partager une limite entre plusieurs workflows

`assignedTasks(state)` retourne les tâches en cours d’exécution ou d’arrêt. Une pause conserve les affectations en cours. Les validations en attente ne consomment aucune place.

`nextWorkflowTask(states, limit, eligible?)` choisit une paire `{ state, task }` parmi les tâches prêtes. Le choix privilégie les workflows qui ont le moins de tâches affectées, puis le moins de tentatives lancées, puis l’ordre des entrées. Le prédicat facultatif `(state, task) => boolean` filtre les candidats. Les tâches actives de tous les états fournis comptent dans la limite, même sans candidat éligible. La fonction renvoie `undefined` en l’absence de place, de candidat ou de limite entière positive sûre.

Le choix ne réserve rien. Fournissez un état par exécution, inscrivez le départ par écriture conditionnelle, puis recalculez sur les états actualisés. Après un conflit, relisez le journal avant tout nouvel envoi. Voir [les tests du moteur](../../packages/sdk/test/workflow/workflow.test.ts) et [le répartiteur du plugin](../../plugins/orchestrator/src/batch/schedule.ts).

## Autoriser les worktrees au lancement d’un ticket

Au clic sur **Lancer**, vérifiez la sélection et la protection du chat parent. Appelez ensuite `yield* worktreesAvailable(projectId, chatId)`. Cette sonde ne demande aucune confirmation et ne modifie aucun droit. Si elle renvoie `false`, appelez une seule fois `yield* requestWorktreeAccess(projectId, chatId)` pour ce clic. Seul `"Available"` permet de poursuivre. Après révocation, ne redemandez jamais l’accès lors d’une reprise ou d’une relance automatique.

`requestWorktreeAccess(projectId: string, chatId: string)` renvoie un `Effect.Effect<WorktreeAccessReply, never, Worktrees | Sessions | PluginContext | ConversationState>`. Injectez `Worktrees`, `Sessions` et `ConversationState`. Le SDK prend l’identité du plugin dans `PluginContext` et le dossier dans `Sessions.read(chatId)`. Le plugin ne fournit aucun chemin. Avant la demande et au retour, même en cas de refus, le SDK vérifie que le même chat racine est affiché et que son identifiant, son projet et son dossier concordent. Comme pour les agents, en l’absence d’identifiant de projet, le dossier sert de clé.

Le service facultatif `Worktrees["Service"].requestAccess` reçoit un `WorktreeAccessRequest` de forme `{ plugin, projectId, chatId, cwd }`. Les trois identifiants suivent les contraintes de `WorktreeRequest`. Le dossier contient de 1 à 32 767 caractères, sans espaces en bordure ni caractères de contrôle. Le pont utilise le canal indépendant `worktreeAccess`, sans délai imposé à la décision humaine. Le processus principal vérifie le dépôt et demande une confirmation native du chemin avant d’enregistrer le projet dans `worktreeProjects` de `config.json`. L’autorisation reste valable pour ce projet jusqu’à révocation. Elle ne crée aucun worktree à elle seule.

`WorktreeAccessReply` est une chaîne. `"Cancelled"` indique une annulation, `"NotRepository"` un dossier qui ne convient pas à Git et `"Conflict"` un conflit d’autorisation. `"Unavailable"` couvre aussi les anciens ponts sans ce canal, une lecture impossible, un contexte modifié ou une réponse invalide. Dans ces cas, interrompez le lancement. Un changement de chat peut invalider le résultat local après une confirmation déjà enregistrée.

Pour tester le parcours, utilisez `createCodexSimulator({ allowGuardedSession: true, requestWorktreeAccess: "Available" })`. Sans cette dernière option, la capacité est absente. Le simulateur accepte les cinq réponses, cumule les demandes dans `sim.trees.accessRequests` et accorde uniquement le projet demandé sur `"Available"`. Les [tests du SDK](../../packages/sdk/test/worktrees/worktrees.test.ts) et [du pont](../../packages/codex-adapter/test/projects/worktrees.test.ts) couvrent les changements de contexte et les réponses incompatibles. Ils simulent la décision sans ouvrir de dialogue natif ni écrire sur disque.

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

Les quatre fonctions sont synchrones et s’importent depuis `@chatgpt-mod/sdk`.

| Appel                                                                              | Retour                                                           |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `createWorkflow(definition: WorkflowDefinition)`                                   | `WorkflowResult` à la révision 0                                 |
| `transitionWorkflow(state: WorkflowState, event: WorkflowEvent)`                   | `WorkflowResult` après un événement                              |
| `replayWorkflow(definition: WorkflowDefinition, events: readonly WorkflowEvent[])` | `WorkflowResult` après le journal, arrêt au premier refus        |
| `readyTasks(state: WorkflowState)`                                                 | `readonly WorkflowTask[]` dans l’ordre déclaré, sans attribution |

`WorkflowResult` est un `Result.Result<WorkflowState, WorkflowError>` d’Effect. Dans React, le réducteur peut garder le dernier état valide et exposer le refus à la vue. Produire les identifiants en dehors du réducteur.

```ts
import {
  transitionWorkflow,
  type WorkflowError,
  type WorkflowEvent,
  type WorkflowState,
} from "@chatgpt-mod/sdk"
import { Result } from "effect"
import { useReducer } from "react"

type View = { state: WorkflowState; error: WorkflowError | null }

function reduce(view: View, event: WorkflowEvent): View {
  const change = transitionWorkflow(view.state, event)
  return Result.isSuccess(change)
    ? { state: change.success, error: null }
    : { state: view.state, error: change.failure }
}

function useWorkflow(initial: WorkflowState) {
  return useReducer(reduce, { state: initial, error: null })
}
```

## Graphe et événements

La définition contient `runId` et un tableau non vide `tasks`. Chaque tâche possède un `id` unique. Les listes facultatives `dependsOn` et `gates` sont vides par défaut et sans doublons. Les dépendances peuvent viser une tâche déclarée plus loin. Une référence absente ou un cycle invalide la définition.

Chaque événement porte un `id` unique dans l’exécution, `runId`, la `revision` **avant** application et un `type`. Les identifiants, versions, références et motifs sont des chaînes non vides sans espaces en bordure. Le SDK refuse les champs inconnus. Chaque acceptation ajoute un élément à `state.events` et incrémente `state.revision` de 1. Un refus ne consomme ni identifiant ni révision.

| `type`             | Champs supplémentaires                                   | Effet                                                                                                                                                                      |
| ------------------ | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `start`            | `taskId`, `assignee`                                     | Seule une tâche `pending` dont toutes les dépendances sont `succeeded` peut démarrer. Passage à `running` et incrément de `attempt`.                                       |
| `succeed`          | `taskId`, `attempt`, `assignee`, `version`, `result`     | Résultat JSON de la tentative active. Passage à `waiting` si une preuve est requise, sinon à `succeeded`.                                                                  |
| `fail`             | `taskId`, `attempt`, `assignee`, `result`                | Conserve le diagnostic JSON, passe à `failed` et bloque les dépendants.                                                                                                    |
| `prove`            | `taskId`, `attempt`, `version`, `gate`, `by`, `evidence` | Atteste une condition déclarée sur cette version. `by` identifie le validateur et `evidence` référence la preuve. La dernière condition satisfaite donne `succeeded`.      |
| `invalidate`       | `taskId`, `proofId`, `reason`                            | Retire la preuve active identifiée par l’`id` du `prove`. Conserve le résultat et les autres preuves. La tâche revient à `waiting`.                                        |
| `correct`          | `taskId`, `attempt`, `reason`                            | Rouvre une tâche `failed`, `waiting` ou `succeeded` dans la limite prévue. Efface le résultat courant et les preuves. Le prochain `start` attribue une nouvelle tentative. |
| `pause` / `resume` | Aucun                                                    | Suspend les départs puis réévalue les tâches. Les retours en vol restent recevables en pause.                                                                              |
| `cancel`           | Aucun                                                    | Annule la file et attend la confirmation des travaux en cours.                                                                                                             |
| `stopped`          | `taskId`, `attempt`, `assignee`                          | Confirme l’arrêt d’une tâche `stopping` après annulation ou invalidation.                                                                                                  |

La révision du journal ordonne les événements. La `version` désigne le résultat précis d’une tentative. Après retrait, la même référence de preuve est refusée pour la même condition de cette tentative, même avec un nouvel identifiant d’événement.

## Corrections et interruptions

- `maxCorrections` est un entier positif ou nul, par défaut **1** en plus du premier départ. Chaque réattribution compte, y compris si une dépendance a changé. La tentative démarre à 0 avant attribution et son numéro ne redescend jamais.
- `correct` et `invalidate` réinitialisent tous les dépendants directs et indirects, y compris leurs preuves. Les autres branches restent intactes. L’historique des tentatives reste consultable dans `state.events`. Une demande de correction hors budget échoue avec `CorrectionLimit`. Une révocation reste possible et un dépendant sans budget devient `exhausted`.
- Une tâche en cours affectée par une invalidation passe à `stopping`. Son résultat est désormais refusé. Elle attend `stopped` avant tout nouveau départ. Le code appelant doit demander et vérifier l’arrêt effectif.
- L’exécution est `blocked` si le graphe reste incomplet sans départ possible, travail en cours ni preuve attendue. Une correction autorisée peut la débloquer. En pause, `paused` reste visible jusqu’à reprise ou annulation. Toutes les tâches réussies donnent `completed`. Seuls `correct` et `invalidate` peuvent rouvrir cette exécution.
- Après `cancel`, seuls les `stopped` attendus sont acceptés pendant `cancelling`. Le dernier arrêt confirmé donne `cancelled`, état définitif. Sans tentative active, l’annulation est immédiate.

## Rejeu et intégration

Conserver la définition initiale avec les événements acceptés. `WorkflowDefinition` et `WorkflowEvent` sont également des schémas Effect. À la lecture de données externes, décoder la définition et le tableau d’événements avec `Schema.Array(WorkflowEvent)` en refusant les champs inconnus. Reconstruire l’état par `replayWorkflow` avant utilisation. Traiter les instantanés comme des valeurs en lecture seule.

`WorkflowError.code` distingue les données invalides (`InvalidDefinition`, `InvalidEvent`), la concurrence (`WrongRun`, `DuplicateEvent`, `StaleRevision`), l’attribution (`UnknownTask`, `StaleAttempt`, `WrongAssignee`), la preuve (`StaleVersion`, `InvalidProof`) et les refus de transition (`InvalidTransition`, `CorrectionLimit`). Pour un événement refusé au rejeu, `WorkflowError.revision` donne son indice à partir de zéro.

Le code qui relie les [sessions et le stockage](plugin-platform.md) doit persister la décision sous condition de révision avant de lancer un effet externe. Après conflit, relire et vérifier l’attribution avant de soumettre un retour avec la révision courante. Garder l’identifiant d’origine pour détecter les doublons. Éviter les secrets et les contenus volumineux dans le journal.

L’intégration vérifie l’identité, les droits, la provenance des preuves, la portée de la version et les règles de séparation des rôles. Le SDK vérifie la cohérence des références déclarées. Il ne consulte aucun artefact et ne lance ni n’arrête de session.
