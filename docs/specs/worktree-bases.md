# Partir des prérequis et intégrer une branche

Un ticket qui dépend d’autres tickets doit démarrer sur un code qui contient leurs révisions revues. Le client de worktrees le permet sans extraire ni modifier la copie principale. Une fois le ticket terminé, une commande distincte avance la branche de départ de la copie principale. Aucune opération ne pousse vers un dépôt distant.

## Contrat SDK

Dans la portée de [`openAgentWorktrees(scope)`](plugin-api.md), deux méthodes portent ce contrat. Leurs erreurs sont des chaînes `Worktree · <code>`.

| Méthode                         | Résultat                                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `acquire(agentId, key, bases?)` | `bases` est un `readonly string[]` de révisions complètes, 40 ou 64 caractères hexadécimaux en minuscules, au plus 16. Le résultat reste `Ready`. |
| `integrate(key, revision)`      | `{ branch, head }` après une avance rapide confirmée. `branch` nomme la branche extraite dans la copie principale. `head` est sa nouvelle tête.   |

- Une liste vide équivaut à l’absence du champ. Le SDK n’envoie alors rien de nouveau et un hôte plus ancien reste compatible.
- L’hôte ne lit `bases` qu’à la **première** acquisition d’une clé. Une acquisition ultérieure reprend la branche existante et ignore le champ.
- `integrate` ne dépend d’aucun agent. Elle vise la branche créée pour ce plugin, ce projet, ce chat parent et cette clé. La révision doit être la tête exacte de cette branche.
- Si `revision` est déjà contenue dans la branche de départ, `integrate` réussit sans rien modifier et renvoie la tête actuelle.

## Choisir la base d’une clé

À la première acquisition avec `bases`, l’hôte part de la tête de la copie principale, puis traite les révisions dans l’ordre lexicographique.

1. Chaque révision doit désigner un commit du dépôt. Un objet absent, un arbre ou une étiquette produit `InvalidRequest`.
2. Une révision déjà contenue dans la tête est ignorée. Sinon, elle doit être atteignable depuis une branche `codex-mod/`. Une révision étrangère produit `InvalidRequest`.
3. Si la base courante est un ancêtre de la révision, la base avance jusqu’à elle sans nouveau commit. Avec un seul prérequis, la branche part donc exactement de sa révision.
4. Sinon, `git merge-tree --write-tree` calcule la fusion. En l’absence de conflit, `git commit-tree` crée un commit à deux parents avec l’identité `Codex Mod <codex-mod@localhost>`, sans signature. Sa date reprend la plus récente des deux dates de validation. Deux clés d’un même ticket qui reçoivent les mêmes révisions obtiennent ainsi le même commit.
5. Un conflit produit `Conflict`. Aucune branche, aucun reçu et aucune copie ne sont créés.

Le calcul n’extrait rien et ne touche ni l’index ni les fichiers de la copie principale. Des objets Git non référencés peuvent subsister après un refus. Un pilote de fusion configuré dans le dépôt (`merge.<nom>.driver`), un filtre, une inclusion locale ou un hook déclaratif produit `PermissionDenied`.

## Intégrer une branche

`integrate` exécute `git merge --ff-only` dans la copie principale, sous le même verrou que les autres opérations de worktree. L’hôte vérifie d’abord les points suivants. Un refus ne modifie rien.

| Condition                                                                                         | Erreur en cas d’échec |
| ------------------------------------------------------------------------------------------------- | --------------------- |
| Un reçu existe pour cette clé et la branche du ticket pointe sur `revision`                       | `Conflict`            |
| Une branche ordinaire est extraite, hors `codex-mod/`, et sa tête n’a pas bougé depuis la lecture | `Conflict`            |
| Aucune modification suivie, aucun fichier non suivi, aucune entrée masquée ni opération en cours  | `Dirty`               |
| Aucun filtre, inclusion locale ni hook déclaratif dans la configuration                           | `PermissionDenied`    |
| La tête de la branche de départ est un ancêtre de `revision`                                      | `Conflict`            |

Les fichiers ignorés sont admis. Après la commande, l’hôte relit la branche extraite, sa tête et la propreté de la copie. Si la commande a échoué sans rien changer, la réponse vaut `Unavailable`, ou `Dirty` si une modification est apparue entre-temps. Toute autre situation produit `Unconfirmed`.

## Erreurs

| Erreur                                    | Conduite à tenir                                                                                                                                           |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Worktree · InvalidRequest`               | Avec `bases` ou `integrate`, l’hôte peut être antérieur à ce contrat. Sinon, une révision n’appartient pas au dépôt. Une fusion manuelle reste nécessaire. |
| `Worktree · Conflict`                     | À l’acquisition, les révisions ne se combinent pas sans conflit. À l’intégration, l’avance rapide est impossible. Rien n’a été modifié.                    |
| `Worktree · Dirty`                        | Laisser la personne nettoyer la copie principale, puis redemander l’intégration.                                                                           |
| `Worktree · PermissionDenied`             | Vérifier l’autorisation du projet et la configuration locale du dépôt.                                                                                     |
| `Worktree · Unavailable` ou `Unconfirmed` | Relire l’état de la branche avant toute nouvelle tentative. Ne jamais répéter automatiquement une intégration incertaine.                                  |

Le message `Conflict` ne transmet pas la liste des chemins en conflit. Pour les connaître, la personne reproduit la fusion dans le dépôt.

## Compatibilité

Extension additive du canal worktree v1. `Acquire` reçoit le champ facultatif `bases`. La requête `Integrate` porte `plugin`, `projectId`, `chatId`, `key` et `revision`, sans `agentId`. La réponse `Integrated` porte `branch` et `head`. Les codes d’erreur sont inchangés.

`PROTOCOL_VERSION` reste à 1. Cette valeur décide du chargement des manifestes de plugins. L’incrémenter rendrait tous les plugins installés incompatibles alors que les anciennes requêtes gardent leur forme. Un chargeur plus ancien décode les requêtes strictement et répond `InvalidRequest` à un champ ou une opération inconnus, sans rien modifier. Les doubles qui implémentent `AgentWorktrees` doivent ajouter `integrate`.

## Simulateur et tests

Le [simulateur](testing-plugins.md) applique les mêmes règles sur un graphe de révisions en mémoire.

| Besoin                                 | Commande ou observation                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Vérifier les bases transmises          | `sim.trees.acquisitions` liste `{ agentId, key, bases, head }`. `head` vaut `null` hors première acquisition. |
| Examiner une fusion                    | `sim.trees.parents(revision)` rend les parents d’une révision simulée.                                        |
| Lire ou salir la copie principale      | `sim.trees.main()`, `sim.trees.editMain(true)` et `sim.trees.commitMain(revision)`.                           |
| Provoquer un conflit                   | `sim.trees.conflicting(revision)` fait échouer toute fusion de cette révision avec une base divergente.       |
| Simuler un hôte antérieur à ce contrat | `sim.trees.legacyHost()` répond `InvalidRequest` aux bases non vides et à `Integrate`.                        |
| Contrôler les intégrations demandées   | `sim.trees.integrations` conserve chaque requête, acceptée ou non.                                            |

Les [tests de l’hôte](../../packages/loader/test/worktrees/bases.test.ts) utilisent de vrais dépôts Git temporaires. Ils couvrent un prérequis, deux prérequis, un prérequis déjà intégré, un conflit, une révision étrangère, un pilote de fusion, une copie principale sale, une avance rapide impossible et la répétition d’une intégration. Les [tests du SDK](../../packages/sdk/test/worktrees/ticket-bases.test.ts) couvrent la transmission, les réponses d’un hôte ancien et le double. Le [protocole](../../packages/protocol/test/bridge/worktree.test.ts) et l’[adaptateur](../../packages/codex-adapter/test/projects/worktrees.test.ts) vérifient les formes acceptées. Ces tests s’exécutent avec le Git local. Ils ne certifient pas le comportement d’une distribution Windows particulière.
