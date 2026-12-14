# ADR 0041 · Reprise par l’hôte des modifications conservées

Décision du 14 décembre 2026. Complète [les projets et worktrees](0027-projets-et-worktrees.md), [le départ depuis les prérequis](../specs/worktree-bases.md) et [la mise de côté](../specs/worktree-shelve.md).

## Contexte

Quand une tentative échoue en laissant des fichiers sans commit, l’hôte les enregistre dans un commit de sauvegarde publié sous `refs/codex-mod/saved/`, puis remet la copie propre. Jusqu’ici, la tentative suivante recevait seulement une commande `git diff --binary <base> <sauvegarde> | git apply` à exécuter elle-même. La reprise dépendait donc du modèle. Un agent pouvait ignorer la commande, l’appliquer à moitié ou la lancer dans un shell qui réencode le flux, comme Windows PowerShell 5.1.

Trois garanties existantes limitent les solutions possibles.

1. Chaque tour en copie passe par `Preflight`, qui exige une copie propre, fichiers ignorés compris.
2. Le commit fait par l’hôte pour un agent exige que la base envoyée soit la tête connue du bail et refuse certains chemins (fichiers commençant par un point, `node_modules`, `.env`, clés, `dist`…).
3. Le plugin accepte un développement seulement si la tête de la copie a changé depuis l’acquisition.

## Décision

**L’hôte remet lui-même le travail conservé**, au moment où il crée la copie de la tentative suivante et avant son premier tour. `Acquire` reçoit le champ facultatif `restore`. L’hôte crée la copie sur la tête de la branche, puis l’avance jusqu’au commit de sauvegarde quand celui-ci a pour parent cette tête. Si la branche a avancé depuis la sauvegarde sans toucher les mêmes fichiers, il crée un commit déterministe qui combine les deux. Si les modifications se recouvrent, il répond `Diverged` sans rien changer. La copie part propre, avec les fichiers présents, et les trois garanties tiennent.

**Les chemins que l’hôte refuserait de committer pour l’agent ne sont jamais repris.** Les mêmes règles s’appliquent (noms acceptés, politique `codex-mod-commits.json`, aucun attribut `filter`, fichiers ordinaires seulement). Ces chemins sont listés comme écartés et restent dans la référence de sauvegarde. Sans cette règle, un `.env` créé par un agent entrerait dans la branche du ticket, puis dans la branche principale.

**Pour une question, l’hôte enregistre la copie sur la branche sans retirer les fichiers.** La requête `Checkpoint` publie une sauvegarde, puis avance la branche jusqu’à elle. Le même agent retrouve ses fichiers en place. Seuls les chemins écartés et les fichiers ignorés quittent la copie.

**La personne choisit à chaque relance** entre reprendre ces modifications, repartir sans elles et les consulter. La valeur proposée par défaut dépend de la cause de l’échec. Une interruption demandée par la personne n’en propose aucune.

**Les fichiers ignorés sont déplacés, jamais supprimés.** La requête `ParkIgnored` déplace les entrées ignorées par Git, par exemple `node_modules` après une installation, dans un dossier voisin sous `~/.codex/worktrees/codex-mod-ignored/`. L’hôte renvoie le dossier et les entrées. Le déplacement est un renommage sur le même volume. Un volume différent, un verrou ou un conflit de nom arrête l’opération avant toute perte.

**L’hôte annonce ses capacités.** La requête `Capabilities` liste les opérations connues. Un hôte plus ancien répond `InvalidRequest`, ce que le SDK traduit par une liste vide. Le SDK répond alors `Worktree · Unsupported` sans envoyer de requête, et le plugin revient à la commande transmise à l’agent.

## Options écartées

| Option                                            | Raison du rejet                                                                                                                                      |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Réécrire les fichiers sans commit avant le tour   | Casse `Preflight`. L’agent devrait ensuite lister exactement tous les fichiers repris pour le commit de l’hôte, 32 au plus et avec des noms acceptés |
| Enregistrer le travail sur la branche dès l’échec | Fait entrer du travail non relu avant que la personne ait choisi. Retenu seulement pour la question                                                  |
| Branche de reprise dédiée                         | L’intégration, les bases et les reçus supposent une branche par clé                                                                                  |
| `cherry-pick` ou `git stash`                      | Écrivent dans l’index ou dans `refs/stash`, partagé avec la copie principale                                                                         |
| Donner la copie modifiée au nouvel agent          | Déjà écarté pour la mise de côté, le bail et `Preflight` l’interdisent                                                                               |
| Supprimer les fichiers ignorés                    | Contraire à la règle du dépôt. Le déplacement garde tout récupérable                                                                                 |

## Conséquences

- Les commits de sauvegarde et de reprise, signés `Codex Mod <codex-mod@localhost>`, entrent dans l’historique du ticket puis, par avance rapide, dans la branche principale. La revue lit donc toute la plage du ticket, de sa tête de départ à la révision rendue.
- Un travail déjà repris ne s’annule pas d’un clic. « Repartir sans » porte sur la dernière sauvegarde non reprise.
- Le verdict de développement compare la révision rendue à la tête de la copie avant reprise. Un agent qui juge le travail repris complet peut rendre `HEAD` sans commit vide.
- `PROTOCOL_VERSION` reste à 1. Les requêtes, réponses et champs ajoutés sont facultatifs et ne sont envoyés qu’après `Capabilities`. Un chargeur plus ancien décode strictement et répond `InvalidRequest` sans rien modifier. Le code d’erreur `Diverged` n’est produit que par les nouvelles requêtes.
- L’hôte ne supprime jamais une référence de sauvegarde de lui-même. `DropSaved` agit seulement sur demande explicite et vérifie la valeur de la référence.
- Sous Windows, l’hôte importe `core.autocrlf` et `core.eol` de la configuration de la personne, faute de quoi des fins de ligne CRLF entreraient telles quelles dans la branche.

Le contrat détaillé figure dans [la reprise des modifications conservées](../specs/worktree-restore.md). L’étude complète et les scénarios sont décrits dans [les limites du cycle à plusieurs tickets](../engineering/orchestrator/multi-ticket-limits.md#c8-reprise-par-l-hote-des-modifications-conservees).
