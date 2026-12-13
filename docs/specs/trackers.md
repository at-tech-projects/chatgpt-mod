# Tickets de projet

Injecter `Trackers` dans le plugin et ouvrir `yield* openTracker(projectId, source)` dans son contexte Effect. Le client conserve le plugin, le projet et la source choisis à l’ouverture. Après un changement de projet ou de source, ouvrir un nouveau client, abandonner le curseur et les sélections précédents. Une lecture déjà lancée appartient toujours à son projet d’origine.

## Lire les tickets

`client.list(cursor?: string | null)` renvoie un effet avec `{ tickets, nextCursor }`. Commencer sans curseur et suivre le curseur opaque jusqu’à `null`. Les sources du loader lisent 50 éléments par page. GitHub inclut les demandes de fusion dans ce nombre puis les filtre. Une page vide peut donc avoir une suite.

```ts
const client = yield * openTracker(projectId, { kind: "sqlite" })
const tickets = yield * client.byIds(ids)
```

`client.byIds(ids: readonly string[]): Effect.Effect<readonly TrackerTicket[], TrackerError>` capture les identifiants à l’appel. Chaque exécution relit les pages depuis le début et s’arrête dès que tous les identifiants sont trouvés. Une liste vide ne déclenche aucun accès. Le résultat suit l’ordre de première demande, sans doublons. Les absents sont omis en fin de parcours. Si deux pages se recouvrent, la dernière version rencontrée est conservée. Deux occurrences du même identifiant dans une seule page rendent celle-ci invalide.

- Au plus 10 000 identifiants en entrée. Une entrée invalide échoue avec `InvalidRequest` avant tout appel à l’hôte.
- Au plus 200 pages, y compris les pages vides, et 10 000 tickets parcourus, y compris les tickets ignorés. Un curseur cyclique ou un dépassement renvoie `Unavailable`. Les erreurs de lecture remontent sans résultat partiel.
- Les pages successives peuvent refléter des instants différents. Vérifier les identifiants manquants avant de lancer un lot. Conserver la version reçue pour chaque modification.

## Enregistrer et reprendre

`client.create({ title, body, requestId })` et `client.update(ticket)` renvoient un effet produisant un `TrackerTicket`. Réutiliser le même `requestId` et le même contenu pour une reprise de création. Un reçu confirmé permet de relire le ticket courant. Une modification reprend `id` et `version` du ticket lu dans cette source. En cas de `Conflict`, relire le ticket et rapprocher les modifications avant de réessayer.

- `{ kind: "sqlite" }` exige un hôte avec `node:sqlite`. La comparaison de version et l’écriture partagent une transaction. Les textes UTF-8 invalides sont refusés.
- `{ kind: "markdown" }` utilise un fichier par ticket. Le loader sérialise ses écritures dans un même processus et vérifie aussi le contenu relu. Un éditeur extérieur peut encore intervenir entre cette vérification et le remplacement du fichier.
- `{ kind: "github", repo: "owner/name" }` exige GitHub CLI authentifié et une action explicite pour publier. Deux projets visant le même dépôt voient les mêmes issues. Les reçus locaux restent propres au plugin et au projet. Le connecteur relit la version avant modification, évite un PATCH sans changement et envoie `If-Match` si un ETag fort est disponible. La protection entre lecture et écriture dépend du serveur.

Après `Unconfirmed`, vérifier le résultat dans la source avant toute nouvelle action. Une réservation GitHub incertaine bloque le renvoi de la même mutation. Conserver les données endommagées en cas de `Corrupt`. Vérifier les droits pour `PermissionDenied`, la disponibilité du service pour `Unavailable` et la présence du pont ou du pilote pour `Unsupported`.

## Compatibilité et preuves

`byIds` réutilise `list` sur les builds disposant du pont de tickets, sans changement IPC ni migration. Le double `fakeTrackers({ pageSize })` accepte de 1 à 100 éléments par page et peut être partagé entre clients. Les [tests du SDK](../../packages/sdk/test/persistence/trackers.test.ts), [tests locaux](../../packages/loader/test/trackers/local.test.ts) et [réponses GitHub simulées](../../packages/loader/test/trackers/github.test.ts) couvrent les bornes, les changements de projet, les conflits et les reprises. Voir aussi [l’ADR 0027](../adr/0027-projets-et-worktrees.md).
