# Tickets de projet avec Trackers

Injecter `Trackers` dans le plugin et ouvrir `yield* openTracker(projectId, source)` dans son contexte Effect. Le client conserve le plugin, le projet et la source choisis à l’ouverture. Après un changement de projet ou de source, ouvrir un nouveau client, abandonner le curseur et les sélections précédents. Une lecture déjà lancée appartient toujours à son projet d’origine.

Le module `@chatgpt-mod/sdk` exporte les schémas `TrackerSource` et `TrackerTicket`. `trackerSourceKey(source)` vaut `sqlite`, `markdown` ou `github/owner/name` avec le dépôt en minuscules. Associer cette clé au projet et au propriétaire pour identifier une source dans un cache. L’ouverture lie le contexte. La validation de la cible est signalée au premier appel nécessitant le transport.

## Lire les tickets

`client.list(cursor?: string | null)` renvoie un effet avec `{ tickets, nextCursor }`. Commencer sans curseur et suivre le curseur opaque jusqu’à `null`. Les sources du loader renvoient au plus 50 éléments par page. GitHub inclut les demandes de fusion dans ce nombre puis les filtre. Une page vide peut donc avoir une suite.

```ts
import { openTracker } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

const loadTickets = (projectId: string, ids: readonly string[]) =>
  Effect.gen(function* () {
    const client = yield* openTracker(projectId, { kind: "sqlite" })
    return yield* client.byIds(ids)
  })
```

`client.byIds(ids: readonly string[]): Effect.Effect<readonly TrackerTicket[], TrackerError>` capture les identifiants à l’appel. Chaque exécution relit les pages depuis le début et s’arrête dès que tous les identifiants sont trouvés. Une liste vide ne déclenche aucun accès. Le résultat suit l’ordre de première demande, sans doublons. Les absents sont omis en fin de parcours. Si deux pages se recouvrent, la dernière version rencontrée est conservée. Deux occurrences du même identifiant dans une seule page rendent celle-ci invalide.

- Au plus 10 000 identifiants en entrée. Une entrée invalide échoue avec `InvalidRequest` avant tout appel à l’hôte.
- Au plus 200 pages, y compris les pages vides, et 10 000 tickets parcourus, y compris les tickets ignorés. Un curseur cyclique ou un dépassement renvoie `Unavailable`. Les erreurs de lecture remontent sans résultat partiel.
- Les pages successives peuvent refléter des instants différents. Une absence dans le résultat signifie que le parcours n’a pas rencontré cet identifiant. Conserver la version reçue pour chaque modification.

## Écrire sous condition de version

Un `TrackerTicket` contient `id`, `title`, `body`, `state` (`open` ou `closed`), `version` et éventuellement une `url` GitHub. Traiter `version` comme une chaîne opaque. Un identifiant de projet, de ticket, de requête, de version ou de curseur comporte 1 à 512 unités UTF-16, sans espaces en bordure ni caractères de contrôle. Les chaînes doivent être bien formées. Le titre accepte 1 à 256 unités, au moins un caractère autre qu’un espace blanc et aucun caractère de contrôle. Le corps accepte jusqu’à 65 536 unités et peut être vide, sans caractère nul.

`client.create({ title, body, requestId })` et `client.update(ticket)` renvoient un effet produisant un `TrackerTicket`. Réutiliser le même `requestId` et le même contenu pour une reprise de création. Un reçu confirmé permet de relire le ticket courant. Réutiliser le même identifiant de création avec un contenu différent provoque `Conflict`. Une modification reprend `id` et `version` du ticket lu dans cette source, par exemple `client.update({ ...ticket, state: "closed" })`. Garder le ticket renvoyé pour l’écriture suivante. Le SDK vérifie la concordance du résultat de modification avec les champs demandés. En cas de `Conflict`, relire le ticket et rapprocher les modifications avant de réessayer.

## Sources sous Windows et macOS

Le contrat public et les trois connecteurs du loader sont communs aux deux systèmes. Les fichiers locaux et les reçus sont rangés sous `<configFile>.trackers`, séparément par plugin, empreinte du projet et type de source. Le dossier du dépôt de travail n’est pas requis pour les sources locales. Voir les [chemins de configuration](storage.md).

- `{ kind: "sqlite" }` exige un hôte avec `node:sqlite`. La comparaison de version et l’écriture partagent une transaction `BEGIN IMMEDIATE` dans `tickets.sqlite`. Les textes UTF-8 invalides sont refusés.
- `{ kind: "markdown" }` utilise un fichier par ticket. La version inclut le contenu relu. Une modification manuelle du texte invalide donc une version précédente, même si les métadonnées ont été conservées. Le loader sérialise ses propres écritures dans un même processus. Un éditeur extérieur peut encore intervenir entre cette vérification et le remplacement du fichier.
- `{ kind: "github", repo: "owner/name" }` utilise `gh` accessible au processus du mod, authentifié sur `github.com` avec les droits requis. Une création ou une modification publie sur ce dépôt. Demander une action explicite avant de l’appeler. Deux projets visant le même dépôt voient les mêmes issues. Les reçus locaux restent propres au plugin et au projet. Le connecteur relit la version avant modification, évite un PATCH sans changement et envoie `If-Match` si un ETag fort est disponible. La protection entre lecture et écriture dépend du serveur.

## Réponse perdue et concurrence

Le pont vérifie que la page appelante a chargé le plugin et que celui-ci reste activé. Une seule mutation peut être en cours sur ce pont, toutes fenêtres confondues. Une mutation concurrente reçoit `Unavailable` sans être mise en file. À l’expiration du délai de 30 secondes de l’adaptateur, une lecture donne `Unavailable`, une écriture `Unconfirmed`. Aucun repli sur une autre source.

Pour GitHub, le loader réserve localement la création par dépôt et `requestId`, ou la modification par dépôt, `id` et `version`, avant le POST ou le PATCH. Un reçu confirmé permet de relire le ticket. Une réservation sans identifiant confirmé bloque le renvoi. Après `Unconfirmed`, vérifier l’état dans la source. Changer de `requestId` pour contourner l’attente risque de publier deux fois. Un refus explicite du serveur peut permettre une nouvelle tentative.

Corriger les champs après `InvalidRequest`. Conserver les données endommagées en cas de `Corrupt`. Vérifier les droits pour `PermissionDenied`. Un exécutable `gh` absent donne `Unavailable`. Un canal de tickets absent ou un pilote SQLite non importable donne `Unsupported`.

## Compatibilité et preuves

`byIds` réutilise `list` sur les builds disposant du pont de tickets, sans changement IPC ni migration. Le double `fakeTrackers({ pageSize, failure })` accepte de 1 à 100 éléments par page et peut être partagé entre clients. Il isole ses données par projet, même en mode GitHub. Il ne reproduit donc pas le partage des issues distantes entre deux projets visant le même dépôt. Les [tests du SDK](../../packages/sdk/test/persistence/trackers.test.ts), [tests locaux](../../packages/loader/test/trackers/local.test.ts) et [réponses GitHub simulées](../../packages/loader/test/trackers/github.test.ts) couvrent les bornes, les changements de projet, les conflits et les reprises. Les [tests du pont](../../packages/loader/test/trackers/bridge.test.ts) couvrent les droits et les écritures concurrentes entre fenêtres. Aucun de ces tests ne publie sur GitHub.
