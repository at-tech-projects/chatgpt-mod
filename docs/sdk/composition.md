# Coordonner plusieurs agents depuis une vue React

Pour faire analyser une révision par plusieurs agents, donnez à chaque enfant sa propre copie de travail et vérifiez que les analyses portent sur la même révision. Ce parcours relie les API publiques depuis la sélection du projet jusqu’à la reprise après fermeture de la fenêtre. Il suppose un [premier composant monté](../specs/plugin-api.md#un-plugin).

## Choisir ce que la fenêtre peut faire

| Situation                                                          | Décision                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Suivre un chat existant                                            | Lire les [sessions et les tours](../specs/sessions.md). Un changement de vue ne change jamais la cible d’un appel déjà parti.                                                                                                                                |
| Demander un parent avec contrôle local                             | Sur le profil exact `26.1209.22210` de Windows ou macOS, vérifier les méthodes facultatives et obtenir l’accord de la personne avant de créer une conversation dédiée. Sur macOS, utiliser la [copie de développement](../specs/patcher.md#essai-sur-macos). |
| Exiger que tous les clients soient empêchés d’agir sur le parent   | Exiger `protected`. Pour une création directe, vérifier aussi `spawnChild`. Les versions officielles étudiées ne satisfont pas ce contrat. Le [simulateur](../specs/testing-plugins.md) peut le fournir pour les tests.                                      |
| Profil inconnu, méthode absente, contrôle perdu ou résultat ambigu | Conserver les lectures et le brouillon. Suspendre les effets concernés, afficher le motif et relire les reçus.                                                                                                                                               |

Le [contrôle local](../specs/parent-hooks.md) donne `guarded`. La création d’un enfant utilise alors un tour de coordination du parent, potentiellement facturable. Le [choix du modèle](../specs/coordination-models.md) et la capacité du serveur peuvent empêcher cette création. Une restriction locale ne couvre pas les autres clients ni tous les outils hébergés.

## Relier les vues à une cible stable

1. Déclarez dans `inject` les services utilisés par le code et ses composants. Utilisez `Slots` pour les [ancres](../specs/hooks.md), `ConversationState` avec `useActiveChat()`, et `Workspace` avec `useProjects()`. Une vue peut se démonter pendant une requête. Placez la supervision dans la portée Effect de `setup` et rattachez les vues à son état.
2. Sur un chat existant, proposez une création explicite par `sessions.createGuarded(sourceId)`. Sur [Nouveau chat](../specs/plugin-api.md#ecran-nouveau-chat), utilisez `Composer`, la prise exclusive de l’envoi et `createGuardedAt({ cwd, model })`. Conservez l’identifiant retourné avant de demander à `ChatNavigation` d’ouvrir la destination. Si la navigation échoue, proposez de rouvrir cette destination. Une deuxième création peut produire un doublon.
3. Distinguez le projet, le parent, la source des données et la tentative. Associez la préférence de source au projet. Pour des [tickets](../specs/trackers.md), conservez la clé `trackerSourceKey(source)`, l’identifiant et la version de chaque entrée. Avant un nouvel envoi, relisez la sélection avec `byIds`. Une version différente demande une nouvelle décision.
4. Partagez un instantané entre [panneau](../specs/resizable-panels.md), [onglet](../specs/plugin-api.md) et [zone au-dessus du brouillon](../specs/composer-above.md). Ne laissez jamais un résultat du projet précédent remplacer l’état du nouveau.

`writable<A>(initial)` crée un `Writable<A>`. Donnez aux vues sa partie `Readable<A>` avec `get()` et `subscribe(listener)`. La fonction retournée par `subscribe` désabonne le lecteur. Dans React, `useReadable(source)` suit la valeur et libère l’abonnement au démontage. Publiez une nouvelle valeur avec `set(next)` car `Object.is` filtre les valeurs identiques. Ce mécanisme reste en mémoire. Pour retrouver les travaux après redémarrage, utilisez le [stockage versionné](../specs/storage.md).

## Envoyer une première analyse

Le diagramme montre un seul départ autorisé. Le client écrit une intention durable avant les opérations distantes. Les deux reçus du SDK distinguent la création de l’enfant de l’envoi du travail.

```mermaid
sequenceDiagram
    participant V as Vue
    participant P as Supervision
    participant S as SDK
    participant H as Hôte
    V->>P: Confirmer la cible et la révision
    P->>S: Contrôler et réserver le parent
    P->>S: Vérifier ou demander l’accès au dépôt
    alt Accès confirmé
        P->>S: Enregistrer la tentative sous condition de révision
        P->>S: spawnAgent avec la clé de création
        S->>H: Demander un enfant par le parent
        H-->>S: Tour et filiation à vérifier
        S-->>P: Enfant confirmé
        P->>S: acquire puis preflight
        S-->>P: Révision de la copie
        alt Révision attendue et contrôles maintenus
            P->>S: dispatch en lecture seule
            S->>H: Démarrer le tour enfant
            H-->>S: Identifiant du tour
            S-->>P: Reçu du travail
        else Écart de révision ou de droits
            P-->>V: Suspendre et conserver les références
        end
    else Accès refusé ou incertain
        P-->>V: Expliquer le refus sans créer d’enfant
    end
```

L’exemple commence **après** la réservation du parent et la confirmation du dépôt. Injectez `Sessions`, `Storage` et `Worktrees`. Pour demander l’accès depuis une action explicite, ajoutez `ConversationState` et suivez le [contrat de consentement](../specs/workflows.md). Dans la même portée, ouvrez une seule fois les clients ci-dessous par parent. La fermeture de cette portée arrête les observateurs locaux.

```ts
import {
  type AgentScope,
  openAgentEvidence,
  openAgentJobs,
  openAgentWorktrees,
  rootAgentScope,
  Sessions,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

export const openAnalysis = (scope: AgentScope) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const jobs = yield* openAgentJobs(scope)
    const trees = yield* openAgentWorktrees(scope)
    const evidence = yield* openAgentEvidence(scope)

    const check = Effect.gen(function* () {
      const current = yield* rootAgentScope(sessions, scope.chatId)
      const proof = yield* sessions.protection(scope.chatId)
      if (
        current.projectId !== scope.projectId ||
        proof.chatId !== scope.chatId ||
        proof.status !== "guarded" ||
        !sessions.startReadOnlyWorktreeTurn ||
        !(yield* trees.available)
      )
        return yield* Effect.fail("Analyse indisponible")
    })

    const start = (id: string, key: string, revision: string, text: string) =>
      Effect.gen(function* () {
        if (!text.trim() || !revision.trim()) return yield* Effect.fail("Entrée vide")
        if (yield* jobs.read(id)) return yield* jobs.reconcile(id)
        yield* check
        if (yield* trees.owner(key)) return yield* Effect.fail("Copie déjà attribuée")
        const child = yield* jobs.spawnAgent("create/" + id)
        yield* check
        const owner = yield* trees.owner(key)
        if (owner && owner !== child.id) return yield* Effect.fail("Copie occupée")
        yield* trees.acquire(child.id, key)
        const copy = yield* trees.preflight(child.id, key)
        if (copy.head !== revision) return yield* Effect.fail("Révision différente")
        yield* check
        return yield* jobs.dispatch(id, child.id, text, { worktree: true, readOnly: true })
      })

    return { start, jobs, evidence, trees }
  })
```

Vérifiez `sessions.protection(chatId)` avant et après `yield* sessions.requireDelegation(chatId)`. N’ouvrez ce parcours que pour le parent dédié confirmé. Affectez un `id` immuable à chaque tentative et une `key` distincte par copie simultanée. Réservez ces valeurs avec la consigne et la révision dans votre journal. Le rejeu d’un identifiant connu rapproche le reçu enregistré, même si le texte a changé. Vérifiez donc la correspondance avec votre intention enregistrée avant l’appel. Si une copie est déjà occupée, attendez sa libération avant de créer un nouvel enfant.

Le contrôle de révision précède l’envoi. La [lecture seule](../specs/readonly-worktrees.md) ne fige pas les fichiers. Relisez la révision avant de comparer les résultats. Un changement impose de suspendre la validation.

## Passer à plusieurs travaux

Décrivez les dépendances avec `createWorkflow`. Deux tâches sans dépendance peuvent partir en parallèle. Une troisième peut les nommer dans `dependsOn`. Si une validation humaine est indispensable, ajoutez une condition dans `gates` et consignez la décision par `prove` sur la tentative et la version concernées.

Utilisez `nextWorkflowTask(states, limit)` sur les états de toutes les exécutions. Ce calcul ne réserve aucune place. Sérialisez la décision par écriture conditionnelle, puis recalculez après chaque départ. Pour un journal où `start.assignee` désigne l’enfant, enregistrez l’intention avant sa création, puis la transition `start` après confirmation de l’enfant et **avant** `dispatch`. Scindez alors la fonction d’exemple à cet endroit. Une écriture concurrente refusée impose de relire le journal. Le plafond de départs du plugin et la capacité du moteur sont indépendants.

## Suivre, valider et reprendre

| Signal                     | Action                                                                                                                                                                                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nouvelle notification      | Filtrer `Sessions.onEvent` sur l’enfant et le tour du reçu. Pour `turn-completed`, appeler `jobs.observe(id, event.threadId, event.turn)`. Après un événement manquant ou arrivé avant le reçu, appeler `jobs.reconcile(id)`.                                    |
| Précision ou arrêt         | Confirmer la tentative active, puis utiliser `jobs.steer(id, text)` ou `jobs.interrupt(id)`. Attendre la fin effective avant de déclarer l’arrêt. Fermer une vue ne met pas fin au tour.                                                                         |
| Travail terminé            | Obtenir `yield* evidence.result(job)` pour un reçu `completed`. Examiner `lastPublicTurnMessage`, `publicTurnItems` et la [preuve de commande](../specs/command-evidence.md). Une réponse libre ne garantit ni la réussite ni la révision.                       |
| Travail en écriture        | Demander ce mode explicitement pour une autre tentative. Contrôler la révision avec `preflight`. Si nécessaire, distinguer [aperçu, commit et relecture du reçu](../specs/worktree-commits.md). Aucune fusion automatique.                                       |
| Fin de mission             | Persister la décision, puis appeler `trees.finish(job, key, evidence)` pour un enfant dont le cycle de vie vous appartient. Conserver la copie si [l’archivage](../specs/agent-retirement.md) ou la [libération](../specs/worktree-release.md) reste incertaine. |
| Rechargement ou compactage | Restaurer la définition et rejouer le [journal](../specs/workflows.md) avec `replayWorkflow`. Rapprocher les reçus connus avant tout départ. Un [résumé de contexte](../specs/compaction.md) ne remplace pas le journal.                                         |

**Test de reprise.** Avec `createCodexSimulator({ allowGuardedSession: true, allowWorktrees: true })`, créez un parent dédié, réservez-le et lancez une analyse. Terminez le tour sans publier l’événement. Rouvrez l’hôte sur le même simulateur et vérifiez que `reconcile` retrouve le tour. Recommencez en perdant la réponse de `startTurn`. Le reçu sans identifiant de tour doit rester incertain et le compteur d’envois ne doit pas augmenter. Vérifiez aussi l’absence de création si le contrôle local est indisponible. Voir [les commandes du simulateur](../specs/testing-plugins.md).
