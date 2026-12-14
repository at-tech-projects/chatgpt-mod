# Mettre de côté les changements d’une tentative

Un agent peut terminer son tour en laissant des fichiers modifiés ou non suivis dans sa copie, sans commit. La copie ne peut alors ni être libérée ni recevoir un nouveau tour, car l’hôte exige une copie propre dans les deux cas. `shelve` enregistre ces changements dans un commit de sauvegarde, puis remet la copie à la tête de sa branche. Le travail reste récupérable et la tentative suivante peut partir.

## Contrat SDK

Dans la portée de [`openAgentWorktrees(scope)`](plugin-api.md), la méthode suivante complète `finish`.

| Méthode                | Résultat                                                                                                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shelve(agentId, key)` | `Effect<ShelvedChanges \| null, string>`. `null` signifie que la copie était déjà propre. Sinon le résultat porte `revision`, `base`, `ref`, `paths` (64 chemins au plus) et `total`, le nombre de chemins changés. |

- L’agent doit être un enfant direct au repos (`idle` ou `notLoaded`), lié à cette clé. Le SDK le vérifie avant et après l’appel à l’hôte. Un tour en cours ou une autre clé produit `Worktree · Conflict` sans requête à l’hôte.
- Le bail reste à l’agent. Pour libérer la copie, appeler ensuite `finish(job, key, evidence)` comme d’habitude. Pour répondre au même agent, envoyer le tour suivant sur la copie redevenue propre.
- `ShelvedChanges` est exporté par le SDK. `base` est la tête de la branche au moment de la sauvegarde et `revision` le commit de sauvegarde, dont `base` est l’unique parent.

Pour que la tentative suivante récupère les fichiers, indiquer dans sa consigne la commande `git diff --binary <base> <revision> | git apply`. Elle lit les objets du dépôt et n’écrit que dans la copie, sans toucher l’index Git. La copie d’un nouvel agent part de la même tête tant qu’aucun commit n’a été ajouté.

## Contrôles de l’hôte

La requête `Shelve` porte la même cible que `Check` et ne s’adresse qu’au titulaire du bail actif. L’hôte vérifie la preuve de création, l’inscription Git, la branche et la tête, puis procède dans cet ordre.

1. Si la copie est propre, il répond `saved: null` sans rien écrire.
2. Il refuse avec `PermissionDenied` un filtre, une inclusion locale ou un hook déclaratif dans la configuration. Il refuse avec `Dirty` une entrée masquée de l’index, un fichier ignoré par Git ou un dépôt imbriqué, et avec `Conflict` un verrou ou une opération Git en cours. Rien n’est modifié.
3. Un index privé, créé dans le dossier d’administration de la copie, reçoit la tête puis tous les changements suivis et les fichiers non suivis. L’hôte vérifie qu’aucun changement ne reste en dehors.
4. `git commit-tree` crée le commit de sauvegarde avec l’identité `Codex Mod <codex-mod@localhost>` et la date de la tête. Une nouvelle demande sur les mêmes fichiers donne donc le même commit. La référence `refs/codex-mod/saved/<ticket>/<début du commit>` le rend accessible.
5. Une fois la référence confirmée, `git reset --hard` et `git clean -f -d` remettent la copie à la tête de sa branche. L’hôte revérifie la copie, propre et sur la même tête, avant de répondre.

L’index de la copie principale et ses fichiers ne sont jamais touchés. Les fichiers ignorés ne sont jamais supprimés, puisque leur présence refuse l’opération. La branche du ticket ne bouge pas. L’hôte ne supprime jamais une référence de sauvegarde.

## Erreurs

| Erreur                        | Conduite à tenir                                                                                                                                      |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Worktree · Dirty`            | Faire déplacer par la personne les fichiers ignorés ou le dépôt imbriqué hors de la copie, puis recommencer.                                          |
| `Worktree · PermissionDenied` | La configuration locale du dépôt empêche une sauvegarde sûre. Les fichiers restent dans la copie.                                                     |
| `Worktree · InvalidRequest`   | Hôte antérieur à ce contrat. Les fichiers restent dans la copie et doivent être déplacés à la main.                                                   |
| `Worktree · Unconfirmed`      | La sauvegarde a peut-être eu lieu. Inspecter la copie et `refs/codex-mod/saved/` avant toute nouvelle demande. Ne jamais recommencer automatiquement. |

Si la réponse est perdue après le nettoyage, une nouvelle demande trouve une copie propre et répond `saved: null`. Les changements restent sous `refs/codex-mod/saved/`, mais le client ne connaît pas leur commit. Le plugin doit alors laisser la personne consulter cette référence.

## Compatibilité

Extension additive du canal worktree v1, avec la requête `Shelve` et la réponse `Shelved`. `PROTOCOL_VERSION` reste à 1, pour la raison exposée dans [le départ depuis les prérequis](worktree-bases.md#compatibilité). Les doubles qui implémentent `AgentWorktrees` doivent ajouter `shelve`.

## Simulateur et tests

| Besoin                              | Commande ou observation                                                                                   |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Laisser des changements sans commit | `sim.trees.dirty(agentId)`. `shelve` enregistre alors un commit simulé sur le fichier fictif `file.txt`.  |
| Simuler des fichiers ignorés        | `sim.trees.ignoredFiles(agentId)`. `Shelve` répond `Dirty` et la copie reste sale.                        |
| Observer les sauvegardes            | `sim.trees.shelves` conserve chaque requête et son résultat. `sim.trees.parents(revision)` rend `[base]`. |
| Simuler un hôte antérieur           | `sim.trees.legacyHost()` répond `InvalidRequest`.                                                         |

Les [tests de l’hôte](../../packages/loader/test/worktrees/shelve.test.ts) utilisent un vrai dépôt Git temporaire. Ils couvrent des fichiers non suivis et modifiés, la référence créée, la copie remise propre puis libérée, un fichier ignoré, un autre titulaire et un filtre configuré. Les [tests du SDK](../../packages/sdk/test/worktrees/shelve.test.ts) couvrent l’agent au repos, la clé, les codes de l’hôte et le double. Le [protocole](../../packages/protocol/test/bridge/worktree.test.ts) et l’[adaptateur](../../packages/codex-adapter/test/projects/worktrees.test.ts) vérifient les formes acceptées.
