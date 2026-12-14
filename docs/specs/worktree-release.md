# Confirmer la libération d’un worktree

Lors de la [restitution de l’agent](agent-retirement.md), le loader répond `Released` quand Git a libéré la branche et que le chemin de la copie est absent ou vide et vérifié. Sous Windows, un processus peut garder le dernier dossier ouvert après la désinscription. Le loader laisse ce dossier et son parent sur disque. Le prochain `Acquire` réserve un nouvel emplacement aléatoire et reprend la même branche au commit vérifié.

## Retrait d’une copie active

Le loader retrouve le [bail](../adr/0027-projets-et-worktrees.md) à partir du dépôt autorisé, du plugin, du projet, de la conversation et de la clé. Seul l’agent propriétaire peut demander `Release`. Le loader vérifie la preuve de création, l’inscription Git, la branche et le HEAD avant et après le contrôle de propreté. Des changements suivis, non suivis ou ignorés, un verrou ou une identité incertaine bloquent le retrait. Pour libérer une copie qui contient des changements sans commit, les [mettre de côté](worktree-shelve.md) d’abord.

Avant `git worktree remove -- <chemin>`, le loader enregistre la phase `removing`, le SHA complet observé et une empreinte `directory` du dossier et de son parent immédiat. Cette empreinte reste vérifiable après disparition du fichier `.git`. La commande s’exécute sans forçage. Le loader ne supprime ni branche ni dossier résiduel.

## Confirmation et reprise

Une demande `Release` sur un reçu `removing` effectue uniquement les contrôles suivants.

1. Observer le chemin calculé par le loader. Si le dossier subsiste, le parent et le dossier doivent être de vrais répertoires, sans lien symbolique ni jonction. Leurs chemins résolus et leurs identités sur disque doivent correspondre à l’empreinte enregistrée. L’énumération doit réussir et ne contenir aucune entrée, même cachée, ignorée ou vide.
2. Lire `git worktree list --porcelain -z` depuis le dépôt autorisé. Refuser toute inscription au chemin prévu, quelle que soit sa branche, et toute inscription de la branche attendue, même à un autre chemin. Vérifier que la référence locale exacte désigne directement le commit du reçu.
3. Observer de nouveau le chemin. Exiger la même absence ou le même dossier vide. Relire le reçu avant de publier `released`. Un changement de propriétaire ou de reçu empêche cette écriture.

Les anciens reçus `removing` restent lisibles. Leur preuve d’origine dépend du fichier `.git` disparu. Dans ce cas, les deux observations doivent établir une identité stable et la vacuité du dossier. Le loader consigne cette identité dans le reçu `released` sans revendiquer la propriété du dossier. Une ancienne version du loader à décodage strict peut refuser le nouveau champ.

Si le chemin a disparu, le reçu `released` conserve le format antérieur sans champ `directory`. La réapparition d’un dossier, même vide, provoque alors un refus. Une nouvelle demande `Release` du même propriétaire revérifie l’état sans réécrire le reçu. Aucun de ces parcours ne rejoue la suppression. Les contrôles sont des observations successives. Ils ne verrouillent pas les opérations externes sur le dépôt.

## Cas de doute

- Une expiration du délai laisse le reçu en `removing` et renvoie `Unconfirmed`. La reprise peut confirmer le retrait par observation. Tant que le doute persiste, le bail bloque le successeur.
- Si Git renvoie une erreur après désinscription et laisse le dossier vide vérifié, les mêmes contrôles peuvent confirmer la libération immédiatement. Si le chemin a disparu après une erreur, la confirmation attend la prochaine demande.
- Si Git refuse et que la copie d’origine est toujours inscrite, intacte et propre au même SHA, le loader peut rétablir `active` et signaler `Unavailable`. Seule une nouvelle demande explicite sur cette copie active peut alors déclencher un retrait.

Les [tests de régression](../../packages/loader/test/worktrees/release.test.ts) utilisent des dossiers temporaires et un double Git. Ils couvrent la reprise, les remplacements, les jonctions, les changements concurrents, les inscriptions déplacées et la transmission de la branche à un nouvel emplacement. Les [tests du bail](../../packages/loader/test/worktrees/worktree.test.ts) couvrent aussi la copie intacte et le refus de Git.
