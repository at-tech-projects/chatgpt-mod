# Restituer le worktree d’un agent après son dernier tour

`trees.finish(job, key, evidence)` renvoie un `Effect.Effect<void, string>`. Sa réussite confirme la restitution de la copie. Seul un tour `completed` peut fournir une preuve de réussite à l’appelant.

Ouvrir `openAgentJobs(scope)`, `openAgentWorktrees(scope)` et `openAgentEvidence(scope)` pour le même plugin, projet et parent. Utiliser la clé exacte passée à `trees.acquire`. Enregistrer d’abord la décision du parcours, puis transmettre le reçu durable obtenu par `jobs.observe` ou `jobs.reconcile`. Ne pas réaffecter l’enfant pendant la restitution.

| État du reçu                                                              | Condition dans l’historique de l’enfant                                            | Lecture après archivage                                                         |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `completed`                                                               | Le dernier tour correspond au reçu et la preuve de succès habituelle est vérifiée. | `evidence.result(job)` reste disponible.                                        |
| `interrupted`                                                             | Le dernier tour complet est `interrupted` et l’arrêt est confirmé.                 | `evidence.retirement(job)` conserve le statut `interrupted`, même sans message. |
| `failed`                                                                  | Le dernier tour complet est `failed`.                                              | `evidence.retirement(job)` conserve le statut `failed`.                         |
| `dispatching`, `inProgress`, `interrupting` ou identifiant de tour absent | Restitution refusée. Une demande d’arrêt ne suffit pas.                            | Attendre la confirmation du tour.                                               |

## Vérifications et archivage

Le SDK exige le reçu enregistré à l’identique, la filiation directe, l’enfant au repos (`idle` ou `notLoaded`) et une seule affectation du worktree. L’hôte contrôle la copie et sa propreté avant l’archivage puis au retrait. Le SDK archive uniquement l’enfant avec `Sessions.archive`. La conversation et la branche restent conservées. Aucune commande de suppression forcée, de commit ou de publication n’est envoyée.

Pour `interrupted` et `failed`, le SDK relit le dernier tour en vue `full` avant et après sauvegarde. Il exige le même identifiant, le même statut et le même contenu ainsi qu’une session et une affectation inchangées. Comme pour le [rapprochement des travaux](session-control.md), une interruption avec un début connu et sans `completedAt` reste provisoire. Un historique sans horodatages reste recevable si l’enfant est inactif et les deux lectures concordent.

Pour les échecs et les interruptions, les autres reçus du parent sont examinés avant l’archivage et avant la libération. Une autre affectation non résolue du même enfant, un second reçu pour le même tour ou un changement de ses travaux pendant l’archivage bloque la restitution. Les travaux des autres enfants peuvent continuer. La sauvegarde conditionnelle réserve le tour à une seule fenêtre. L’archivage natif et la libération Git sont deux opérations distinctes. Le SDK ne peut pas verrouiller un démarrage externe à ces contrôles.

## Résultat durable et reprise

`evidence.retirement(job: AgentJob)` lit uniquement un arrêt ou un échec déjà enregistré et rendu autonome après confirmation de l’archivage ou réception de `deleted` pour cet enfant. L’Effect renvoie `{ status: "interrupted" | "failed", turnId, items }` ou une erreur `AgentJobError | StorageError`. Cette lecture locale reste possible après redémarrage. Elle ne confirme pas à elle seule le retrait de la copie. Les messages et les [commandes](command-evidence.md) peuvent être partiels. Les consignes, le raisonnement, les sorties des commandes et l’erreur brute du serveur sont exclus.

`agentResult`, `evidence.result` et `evidence.retire` restent réservés aux succès. Le [stockage](storage.md) `agent-evidence` v1 garde le format des succès existants. Seuls les nouveaux arrêts et échecs portent le champ `status`. Une ancienne version à décodage strict refusera un document contenant ce champ. Utiliser la même version du SDK dans les fenêtres qui partagent le stockage.

En cas de doute sur le reçu, le dernier tour, la sauvegarde ou l’archivage, `finish` échoue et ne demande pas le retrait. Pour un échec ou une interruption, une fois la réservation écrite, une réponse perdue bloque un second archivage, y compris au redémarrage. Contrôler alors la conversation et `trees.owner(key)` avant toute reprise. Si le retrait lui-même échoue, par exemple avec `Worktree · Dirty`, consulter `trees.retained`. Le nettoyage enregistré sera réexaminé à la prochaine ouverture selon les [règles de conservation](../adr/0027-projets-et-worktrees.md).

Le parcours exige un hôte autorisant les worktrees et des services de session capables de vérifier le dossier, lire le tour et confirmer l’archive. Aucun build supplémentaire n’est présumé compatible. Les [tests du SDK](../../packages/sdk/test/agents/agent-retirement.test.ts) vérifient ces garanties avec des sessions et des copies simulées, sans application installée.
