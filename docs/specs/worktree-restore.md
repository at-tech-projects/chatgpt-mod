# Reprendre les modifications conservées

Quand une tentative échoue avec des fichiers sans commit, [la mise de côté](worktree-shelve.md) les enregistre dans un commit de sauvegarde. Ce contrat permet ensuite à l’hôte de remettre lui-même ce travail dans la copie de la tentative suivante, avant son premier tour. Il couvre aussi l’enregistrement de la copie d’un agent qui pose une question, le déplacement des fichiers ignorés et la consultation des sauvegardes. La décision est expliquée dans [l’ADR 0041](../adr/0041-reprise-des-modifications-conservees.md).

## Capacités de l’hôte

`trees.features` renvoie `Effect<ReadonlySet<WorktreeFeature>>`. Le SDK interroge l’hôte avec la requête `Capabilities` à chaque lecture, et seulement à ce moment. L’assemblage du service par `openAgentWorktrees` et un `acquire` sans `restore` n’envoient aucune requête `Capabilities`, même vers un hôte qui agit dès l’appel de `execute`. Le [test de reprise du SDK](../../packages/sdk/test/worktrees/restore.test.ts) protège cette garantie.

| Capacité        | Méthodes concernées                         |
| --------------- | ------------------------------------------- |
| `restore`       | `acquire` avec `restore`                    |
| `checkpoint`    | `checkpoint`                                |
| `saved-changes` | `inspectSaved`, `savedChanges`, `dropSaved` |
| `park-ignored`  | `parkIgnored`                               |

Un hôte antérieur à ce contrat répond `InvalidRequest` à `Capabilities`. Le SDK renvoie alors un ensemble vide. Toute méthode ci-dessus échoue ensuite avec `Worktree · Unsupported` sans envoyer de requête. `shelve` reste disponible sur ces hôtes, sans la capacité correspondante.

## Contrat SDK

Les méthodes suivantes complètent [`openAgentWorktrees(scope)`](plugin-api.md). Leurs erreurs sont des chaînes `Worktree · <code>`.

| Méthode                           | Résultat                                                                                                                                                                                                    |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `acquire(agentId, key, options?)` | `options` vaut un tableau de bases, comme avant, ou `AcquireOptions` `{ bases?, restore? }`. Le résultat `AcquiredWorktree` ajoute à `Ready` les champs `base`, `origin` et, après une reprise, `restored`. |
| `preflight(agentId, key)`         | `Ready` avec `base` et `origin`.                                                                                                                                                                            |
| `checkpoint(agentId, key)`        | `CheckpointedChanges \| null`. `null` signifie que la copie était propre.                                                                                                                                   |
| `parkIgnored(agentId, key)`       | `ParkedFiles \| null`. `null` signifie qu’aucun fichier ignoré n’était présent.                                                                                                                             |
| `inspectSaved(key, revision)`     | `SavedChangesView`, lecture seule.                                                                                                                                                                          |
| `savedChanges(key)`               | `readonly ShelvedChanges[]`, toutes les sauvegardes de la clé, 64 au plus.                                                                                                                                  |
| `dropSaved(key, revision)`        | `void` une fois la référence supprimée ou déjà absente.                                                                                                                                                     |

### Lien entre agent et copie

Le SDK mémorise pour chaque bail `base` et `origin`.

- `base` est la tête que l’hôte connaît pour ce bail. Le commit fait par l’hôte pour l’agent part de cette valeur. Après une reprise, `base` vaut la cible de la reprise. Après `checkpoint`, `base` devient la nouvelle tête.
- `origin` est la tête de la copie avant toute reprise. `checkpoint` ne la change pas. Un lien enregistré par une version antérieure n’a pas d’`origin` et le SDK renvoie alors `base`.

Un verdict qui exige une nouvelle révision compare donc la révision rendue à `origin`. Un agent qui juge le travail repris complet peut ainsi rendre la tête actuelle sans commit vide.

### Reprendre une sauvegarde

`acquire(agentId, key, { restore: revision })` exige la capacité `restore`. `revision` est le commit de sauvegarde renvoyé par `shelve`, `checkpoint` ou `savedChanges` pour la même clé. Le champ `bases` reste ignoré quand la clé a déjà une branche.

`RestoredChanges` porte les champs suivants.

| Champ                     | Sens                                                                        |
| ------------------------- | --------------------------------------------------------------------------- |
| `saved`                   | La sauvegarde reprise                                                       |
| `from`                    | Tête de la branche avant la reprise, recopiée dans `origin`                 |
| `merged`                  | `true` si la branche avait avancé et que l’hôte a combiné les deux          |
| `paths`, `total`          | Chemins repris, 64 au plus, et leur nombre                                  |
| `skipped`, `skippedTotal` | Chemins écartés, 64 au plus, et leur nombre. Ils restent dans la sauvegarde |

La copie est propre à la réponse. `head` vaut la cible de la reprise et `base` aussi. Les fichiers repris sont présents sans action de l’agent.

### Enregistrer la copie d’un agent qui pose une question

`checkpoint(agentId, key)` vise un agent au repos qui garde son bail, comme `shelve`. L’hôte enregistre la copie dans un commit de sauvegarde publié sous `refs/codex-mod/saved/`, puis avance la branche jusqu’à un commit qui contient les chemins enregistrables. Les fichiers restent en place. Seuls les chemins écartés quittent la copie, et ils restent dans la sauvegarde.

`CheckpointedChanges` contient `saved` (un `ShelvedChanges`), `head`, la nouvelle tête de branche, ainsi que `skipped` et `skippedTotal`. Après la réponse, `preflight` renvoie `base === head`.

### Déplacer les fichiers ignorés

`parkIgnored(agentId, key)` vise un agent au repos. L’hôte liste les entrées ignorées par Git, un dossier ignoré comptant pour une entrée, puis les renomme une à une dans `~/.codex/worktrees/codex-mod-ignored/<emplacement>-<n>/`, en gardant leur chemin relatif. `ParkedFiles` contient `path`, le dossier créé, `entries`, 64 entrées au plus, et `total`.

- Rien n’est supprimé. Un renommage qui échoue arrête l’opération avec `Dirty`. Les entrées déjà déplacées restent dans le dossier créé, les autres dans la copie.
- Le dossier doit être sur le même volume que la copie. Sinon l’hôte répond `Dirty` sans rien déplacer.
- Un dépôt imbriqué ignoré est déplacé tel quel. Un dépôt imbriqué non suivi et non ignoré reste un refus de `shelve`.

Appeler `parkIgnored` avant `shelve` ou `checkpoint`, qui refusent toujours une copie contenant des fichiers ignorés.

### Consulter, lister et supprimer

`SavedChangesView` contient `revision`, `base` (parent de la sauvegarde), `applies`, `files` (200 au plus), `total`, `patch` et `truncated`.

| `applies`   | Sens                                                                                                        |
| ----------- | ----------------------------------------------------------------------------------------------------------- |
| `direct`    | La branche est toujours sur `base`. La reprise est une avance rapide, ou un commit sans les chemins écartés |
| `merge`     | La branche a avancé sans recouvrement. La reprise crée un commit combiné                                    |
| `conflict`  | La reprise répondrait `Diverged`                                                                            |
| `contained` | La sauvegarde est déjà dans la branche                                                                      |

Chaque `SavedFile` indique `path`, `change` (`added`, `modified` ou `deleted`), `binary`, `added` et `removed` (lignes, `null` pour un fichier binaire), `restorable` et `atHead`. `atHead` compare la sauvegarde à la tête actuelle de la branche. `saved` signifie identique, `changed` une autre version et `missing` un fichier sauvegardé absent de la tête. Après une reprise, `missing` signale un fichier repris puis supprimé.

`patch` contient le diff texte des seuls chemins repris, limité à 256 Kio, et `truncated` indique une coupure. Les chemins écartés n’y figurent jamais, puisqu’ils peuvent contenir des secrets.

`savedChanges(key)` relit `refs/codex-mod/saved/<ticket>/` pour retrouver une sauvegarde dont la réponse s’est perdue. `dropSaved(key, revision)` supprime la référence en vérifiant sa valeur actuelle. Les objets Git restent jusqu’au prochain nettoyage de Git. N’appeler `dropSaved` que sur demande explicite de la personne.

## Contrôles de l’hôte

### Reprise

La reprise s’applique à une clé dont le reçu est libéré, ou à une copie déjà créée pour le même agent après une réponse perdue.

1. `refs/codex-mod/saved/<ticket>/<début du commit>` doit valoir exactement `restore`. Le commit doit avoir un seul parent, l’auteur `Codex Mod <codex-mod@localhost>` et le message de sauvegarde. Sinon, `InvalidRequest`.
2. Si le parent vaut la tête de branche, l’arbre de la sauvegarde sert tel quel. Si le parent est un ancêtre de la tête, `git merge-tree --write-tree` combine les deux. Un conflit, ou un parent étranger à la branche, produit `Diverged`. Une sauvegarde déjà contenue dans la branche produit `InvalidRequest`.
3. Chaque chemin changé passe les règles du commit fait par l’hôte. Les noms doivent passer `safePaths` et la politique `codex-mod-commits.json`. `git check-attr filter` doit répondre `unspecified`. Seuls les fichiers ordinaires, exécutables ou non, et les suppressions sont repris. Les liens symboliques et les sous-modules sont écartés. Un chemin écarté reprend sa version de la tête, ou disparaît.
4. Sans combinaison ni chemin écarté, la cible est la sauvegarde elle-même. Sinon, `git commit-tree` crée un commit à un seul parent, la tête, avec l’identité `Codex Mod` et la plus récente des deux dates. La même demande produit donc le même commit.
5. L’hôte crée la copie sur la tête, l’amène à la cible par `git read-tree -m -u`, puis met à jour la branche en vérifiant son ancienne valeur. Le reçu prend la cible pour tête.

Une demande répétée après une réponse perdue retrouve la copie, recalcule la même cible et renvoie le même résultat. Une interruption entre la mise à jour des fichiers et celle de la branche est reprise à la demande suivante, après vérification que les fichiers valent exactement la cible.

### Mise de côté et enregistrement

`Shelve` et `Checkpoint` suivent les mêmes étapes.

1. Un index privé enregistre l’état de la copie dans un arbre, publié par un commit de sauvegarde et sa référence.
2. L’hôte inscrit l’opération dans un registre propre à l’agent, sous `~/.codex/worktrees/.codex-mod/`.
3. `git read-tree <sauvegarde>`, `git update-index --refresh`, puis `git read-tree -m -u <sauvegarde> <cible>`. Git refuse tout fichier modifié depuis l’instantané et ne touche pas un fichier créé entre-temps. En cas de refus, l’index de la copie revient à la tête et l’hôte répond `Dirty`. Rien n’est perdu, la sauvegarde existe déjà.
4. Pour `Checkpoint`, la branche avance jusqu’à la cible en vérifiant son ancienne valeur, puis le reçu.
5. L’hôte vérifie la copie propre et marque l’opération terminée dans le registre.

La cible vaut la tête pour `Shelve` et le commit des chemins enregistrables pour `Checkpoint`. Une demande répétée sur une copie dont chaque fichier vaut sa version sauvegardée ou celle de la tête termine l’opération inscrite et renvoie la même sauvegarde. Elle couvre la réponse perdue et l’interruption pendant le nettoyage.

## Erreurs

| Erreur                      | Conduite à tenir                                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Worktree · Unsupported`    | L’hôte ne connaît pas l’opération. Aucune requête n’est partie. Revenir au comportement antérieur, par exemple transmettre la commande `git diff --binary <base> <sauvegarde> \| git apply` à l’agent. |
| `Worktree · Diverged`       | La sauvegarde ne s’applique plus sans conflit. Rien n’a changé. Proposer de repartir sans elle ou de confier la réconciliation à l’agent.                                                              |
| `Worktree · InvalidRequest` | Révision étrangère à la clé, déjà contenue dans la branche, ou hôte antérieur.                                                                                                                         |
| `Worktree · Dirty`          | Un fichier a changé pendant l’opération, une entrée ignorée n’a pas pu être déplacée ou la copie n’est pas propre avant une reprise. Rien n’est supprimé.                                              |
| `Worktree · Unconfirmed`    | Relire avec `savedChanges` et `preflight` avant toute nouvelle demande. Ne jamais répéter automatiquement une opération qui modifie la branche.                                                        |

## Délais

L’adaptateur coupe l’attente à 120 secondes pour `Shelve`, `Checkpoint`, `ParkIgnored` et `Acquire` avec `restore`, et à 30 secondes pour les autres opérations. Chaque commande Git reste limitée à 20 secondes. Une coupure côté adaptateur produit `Unconfirmed` pendant que l’hôte termine, ce que la demande répétée et `savedChanges` permettent de rattraper.

## Fins de ligne

L’hôte ignore la configuration Git globale et système, sauf `core.autocrlf` et `core.eol`. Si le dépôt ne les définit pas, il reprend la valeur de la configuration de la personne, pour que les fichiers enregistrés aient les mêmes fins de ligne que ceux de ses propres commits. Git for Windows règle souvent `core.autocrlf=true` dans sa configuration système. Sans cet import, un fichier CRLF écrit par un agent entrerait tel quel dans la branche. Les autres réglages restent ignorés, et seules les valeurs reconnues (`true`, `false`, `input` et `lf`, `crlf`, `native`) sont reprises.

Les [tests des fins de ligne](../../packages/loader/test/worktrees/line-endings.test.ts) simulent une configuration système et vérifient la conversion à l’enregistrement et à la reprise, ainsi que la priorité du réglage du dépôt. Des [tests réservés à Windows](../../packages/loader/test/worktrees/windows.test.ts), exécutés par la CI `windows-latest`, lisent la vraie configuration de Git for Windows et verrouillent un fichier pendant le nettoyage ou le déplacement des fichiers ignorés. Rien ne doit être perdu et la demande répétée doit aboutir une fois le verrou levé.

## Compatibilité

Extension additive du canal worktree v1. `PROTOCOL_VERSION` reste à 1, pour la raison exposée dans [le départ depuis les prérequis](worktree-bases.md#compatibilité). Le SDK n’envoie `restore` et les nouvelles requêtes qu’après avoir lu la capacité. Les doubles qui implémentent `AgentWorktrees` doivent ajouter `features`, `checkpoint`, `parkIgnored`, `inspectSaved`, `savedChanges` et `dropSaved`. L’appel `acquire(agentId, key, bases)` avec un tableau reste valide.

## Simulateur et tests

Le double de `@chatgpt-mod/sdk/testing` modélise le contenu des fichiers de chaque copie et de chaque révision.

| Besoin                             | Commande ou observation                                                                                                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Écrire ou supprimer un fichier     | `sim.trees.write(agentId, path, content)` et `sim.trees.remove(agentId, path)`                                                                                                                    |
| Lire la copie d’un agent           | `sim.trees.files(agentId)` renvoie un objet chemin → contenu                                                                                                                                      |
| Lire une révision                  | `sim.trees.contents(revision)`                                                                                                                                                                    |
| Faire avancer la branche d’une clé | `sim.trees.divergeBranch(key, paths)` crée un commit qui modifie ces chemins                                                                                                                      |
| Simuler un hôte partiel            | `sim.trees.capabilities({ restore: false })` retire une capacité. `legacyHost()` les retire toutes                                                                                                |
| Observer les effets                | `sim.trees.checkpoints`, `parked` et `dropped` conservent les enregistrements, les déplacements et les suppressions. `sim.trees.changed(from, to)` liste les chemins changés entre deux révisions |
| Perdre une réponse                 | `sim.trees.loseNextReply("Shelve")` applique l’opération puis répond `Unconfirmed`                                                                                                                |

Les [tests du SDK](../../packages/sdk/test/worktrees/restore.test.ts) vérifient sur le double que les fichiers repris sont présents dans la nouvelle copie sans action de l’agent, que `base` et `origin` suivent la reprise puis `checkpoint`, que `Unsupported` part sans requête ni réservation, ainsi que `Diverged`, `parkIgnored` et la reprise d’une réponse perdue par `savedChanges`.

Les [tests de l’hôte](../../packages/loader/test/worktrees/restore.test.ts) utilisent un vrai dépôt Git temporaire. Ils couvrent l’avance rapide à l’octet près (fichier binaire, CRLF, fichier exécutable), les suppressions et renommages, la fusion déterministe calculée deux fois, le refus `Diverged` sans effet, une révision étrangère, les chemins écartés (`.env`, `node_modules`, attribut `filter`, lien symbolique), trois sauvegardes enchaînées, une panne avant et après la mise à jour de la branche puis la demande répétée, la consultation, la liste et la suppression. Les [tests des fichiers ignorés](../../packages/loader/test/worktrees/ignored.test.ts) établissent d’abord le comportement antérieur, où `Shelve`, `Preflight` et `Release` refusent avec `Dirty` dès qu’un `node_modules` ignoré est présent et où seul un déplacement à la main libère la copie. Ils vérifient ensuite le déplacement d’un dossier et d’un fichier ignorés avec leur contenu, un nouveau dossier à chaque demande, un dépôt imbriqué ignoré déplacé intact et, hors Windows, un renommage refusé qui arrête l’opération sans rien perdre.

Les [tests de `Checkpoint`](../../packages/loader/test/worktrees/checkpoint.test.ts) vérifient sur un vrai dépôt que les fichiers restent en place avec leur date de modification, qu’un chemin écarté quitte la copie en restant dans la sauvegarde, que la demande répétée renvoie le même résultat, qu’une interruption avant la mise à jour de la branche est reprise et que le commit fait par l’hôte part ensuite de la nouvelle tête. Le [protocole](../../packages/protocol/test/bridge/worktree.test.ts) et l’[adaptateur](../../packages/codex-adapter/test/projects/worktrees.test.ts) vérifient les formes acceptées, la correspondance de la sauvegarde reprise et les délais.
