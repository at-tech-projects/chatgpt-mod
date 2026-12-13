# Enregistrer localement le travail d’un agent

Le parcours prioritaire reste le commit de l’agent. Vérifier sa révision complète avec `preflight`. Si le tour s’est terminé sans révision parce que Git ne pouvait pas écrire ses objets, un plugin de confiance peut demander au processus principal d’enregistrer le travail de cet enfant, sur sa branche dédiée. Le SDK ne déclenche jamais cette opération à la réception d’un message.

## Autorisation du projet

Le [bail de worktree](../adr/0027-projets-et-worktrees.md) doit avoir été acquis par ce plugin pour ce projet, ce chat, cette clé et cet enfant. Le pont vérifie à chaque requête le plugin chargé et actif et l’association locale explicite dans `worktreeProjects`. Sous Windows, un projet déjà autorisé avec `codex-mod worktrees allow <projectId> <racine-absolue>` conserve son bail. Sur les deux plateformes, le [consentement natif](workflows.md) permet d’autoriser le projet. La sous-commande `worktrees` est absente sous macOS. La révocation du projet bloque aussi la consultation des reçus.

Pour limiter davantage le recours, le propriétaire du dépôt peut créer `codex-mod-commits.json` dans le répertoire Git commun, normalement `.git` de la copie principale. L’exemple suivant cible le projet `projet-local`.

```json
{
  "plugin": "code-review",
  "projectId": "projet-local",
  "paths": ["src/result.ts", "test/result.test.ts"]
}
```

En présence du fichier, seul le couple indiqué peut enregistrer des modifications. Chaque chemin doit figurer littéralement dans la liste, avec la même casse et des séparateurs `/`. Aucun motif glob. Une règle illisible, invalide ou ambiguë bloque l’opération. En son absence, l’autorisation du projet et les exclusions ci-dessous s’appliquent. L’agent ne peut pas assouplir la règle en déposant un fichier dans sa copie.

## Contrat SDK

Dans la portée de [`openAgentWorktrees`](plugin-api.md), les trois méthodes prennent des chaînes et renvoient des Effects dont l’erreur est une chaîne.

| Méthode                                     | Résultat                                                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `previewCommit(agentId, key, turnId)`       | `WorktreeCommitPreview` contient `base`, `fingerprint` et `paths: readonly string[]`. Lecture seule.               |
| `commit(agentId, key, turnId, fingerprint)` | `WorktreeCommitReceipt` reprend ces champs et ajoute `revision`, l’identifiant complet du commit.                  |
| `commitReceipt(agentId, key, turnId)`       | Le reçu vérifié ou `undefined` en l’absence de réservation pour ce tour du titulaire. Aucun nouvel enregistrement. |

Le plugin doit vérifier une demande explicite dans le résultat du tour. Exigez une liste structurée des chemins autorisés et vérifiez son association au tour, à la copie et à la révision de départ. Un message libre ne suffit pas. Le SDK reste indépendant du format métier des messages.

1. Relire le reçu avant toute tentative. S’il existe, rapprocher ses chemins du résultat enregistré. Le rejeu d’un verdict ne doit effectuer aucune écriture Git.
2. En l’absence de reçu, vérifier que l’action est encore autorisée. Demander l’aperçu et comparer **tous** ses chemins à la liste demandée, sans doublons, ajout ni omission.
3. Vérifier à nouveau que la tentative est active. Transmettre uniquement l’empreinte de cet aperçu à `commit`. Conserver le reçu avec la preuve du tour.
4. Appeler `preflight` avant la validation ou la libération. Exiger une copie propre, la même base et `head === receipt.revision`. Une preuve historique reste valable après réattribution sans décrire le nouvel état de la branche.

Pour l’aperçu et l’écriture, le SDK vérifie la filiation directe, le dossier et le bail persistant avant et après la lecture du dernier tour. Il exige la même session enfant et une seule affectation pour cet agent et cette clé. L’enfant doit être au repos (`idle`) ou déchargé et persistant (`notLoaded`, non éphémère). La requête limitée à un tour, en ordre décroissant, doit rendre uniquement le tour demandé, avec le statut `completed`. Aucune reprise de session ni exécution de modèle. La consultation d’un reçu fonctionne aussi après archivage ou suppression de l’enfant.

## Contrôles de l’hôte

Le chargeur retrouve la racine autorisée, la preuve de création, l’identité du dépôt, l’inscription Git du worktree et la branche `codex-mod/…`. Le HEAD doit encore être le commit de départ du bail. Le client ne fournit ni dossier, ni branche, ni chemins à indexer, ni message de commit, ni commande. Il ne peut pas demander une fusion ou une publication.

- Une opération porte sur 1 à 32 fichiers ordinaires ajoutés ou modifiés, en UTF-8 sans octet nul, au plus 512 Kio par fichier. Les chemins relatifs sont limités à 512 caractères. Les segments commencent par une lettre ASCII, un chiffre ou un souligné. Les points, espaces et traits d’union sont admis à l’intérieur. Les noms Windows réservés sont exclus.
- Tout le lot est refusé pour un fichier caché ou ignoré, une suppression, un renommage, un conflit, une indexation préalable, un verrou ou une opération Git en cours. Les liens, sous-modules, entrées masquées et fichiers à filtre Git sont exclus. Les répertoires de dépendances et de génération courants, les noms de secrets et les extensions de clés ou de bases locales sont filtrés. Ce contrôle de noms ne détecte pas un secret dans le texte d’un fichier ordinaire.
- Le processus utilise Git sans shell, sans configuration globale ou système, sans signature, hooks, protocole réseau ou récupération à la demande. Les filtres LFS système de Git pour Windows n’empêchent pas de traiter du JavaScript ordinaire. Les filtres configurés localement, hooks déclaratifs et inclusions locales bloquent le recours.
- Les exclusions du projet (`.gitignore` et `info/exclude`) s’appliquent aussi aux fichiers déjà suivis qui ont changé. Le chargeur vérifie la casse de chaque segment sur disque et refuse les collisions entre fichiers ou dossiers dans l’index et les ajouts. Un renommage limité à la casse, un segment terminé par un point ou une espace et un nom réservé tel que `CON .txt` bloquent la sauvegarde.
- L’empreinte SHA-256 lie le titulaire, le dossier, le tour, la base, la règle de projet, l’état de l’index, les chemins, les modes, les objets d’origine, l’identité et les octets des fichiers. Un remplacement à contenu identique ou un rafraîchissement de l’index peut invalider l’aperçu. Après un conflit, contrôler les changements et demander un nouvel aperçu. Les empreintes antérieures à cette mise à jour doivent aussi être renouvelées. Le format des reçus reste compatible.
- L’hôte prépare un index privé sous verrou à partir de la base. Il transmet à Git les octets vérifiés sans conversion de fins de ligne. Il compare le diff brut de l’arbre aux ajouts et modifications attendus, chemin, mode et identifiants d’objets compris. Il relit les changements, le bail et les deux index du worktree avant de déplacer uniquement la référence dédiée, sous condition de l’ancienne valeur. L’index et les fichiers de la copie principale restent intacts. Des objets Git non référencés peuvent subsister en cas de refus tardif.

## Reprise et erreurs

Une réservation exclusive est synchronisée sur disque avant la mise à jour de la référence. Les fichiers `~/.codex/worktrees/.codex-mod/commit-<empreinte>.json` sont indépendants du reçu de bail. Ils conservent les identifiants nécessaires, les empreintes, les chemins et les révisions, sans texte des fichiers ni sortie de commande. Ils survivent au redémarrage, à la libération et aux agents suivants. La relecture vérifie le parent unique, le message lié aux données du reçu et l’appartenance à l’historique de la branche. Une réponse perdue peut ainsi être confirmée par observation.

| Erreur                                    | Conduite à tenir                                                                                                              |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `Worktree · PermissionDenied`             | Vérifier le plugin, le projet, la règle locale, les exclusions et la configuration Git.                                       |
| `Worktree · InvalidRequest`               | Vérifier les identifiants, la révision complète et l’empreinte.                                                               |
| `Worktree · Conflict` ou `Dirty`          | Conserver la copie. Examiner le bail, le HEAD, l’index et les changements avant une nouvelle décision.                        |
| `Worktree · Unavailable` ou `Unconfirmed` | Relire le reçu. En cas d’ambiguïté, suspendre la tentative. Ne pas répéter l’écriture ni supprimer de verrou automatiquement. |

Les contrôles successifs ne verrouillent pas les fichiers de travail contre un éditeur externe. La mise à jour de la référence et la publication de l’index sont distinctes. Une interruption entre les deux peut laisser un commit confirmé avec un index à examiner. Si le verrou a changé, le chargeur le conserve. La relecture ne répare pas l’index et ne libère jamais une copie sale.

## Compatibilité et tests

Extension additive du canal worktree v1 avec `PreviewCommit`, `Commit` et `CommitReceipt`. Le champ facultatif `Ready.commit` appartient à ces trois réponses. Les anciennes requêtes et les baux existants gardent leur format. Un ancien chargeur refuse une opération inconnue. Les doubles qui implémentent `AgentWorktrees` doivent fournir les trois méthodes. L’hôte et le SDK doivent être mis à jour ensemble pour utiliser le recours. Il dépend des capacités de lecture de session du build et d’un Git local compatible.

Le [simulateur](testing-plugins.md) s’utilise avec `allowWorktrees: true`, puis `sim.trees.dirty(agentId, true)` pour le fichier fictif `file.txt`. Un nouvel hôte sur le même simulateur conserve les reçus. Les [tests du SDK](../../packages/sdk/test/worktrees/agent-worktrees.test.ts) vérifient la reprise à froid et le refus d’un changement de session pendant la lecture du tour. Les [tests de l’hôte](../../packages/loader/test/worktrees/commit.test.ts) couvrent les substitutions de fichiers et d’index, les exclusions, les écarts de l’arbre et la préservation de la copie principale avec un double Git et des fichiers temporaires. Le [contrôle Git local](../../packages/loader/test/worktrees/git.test.ts) exerce les lectures sur un dépôt jetable. Ces tests ne certifient pas un tour réel dans l’application Windows.
