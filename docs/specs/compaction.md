# Compactage automatique ou explicite d’une conversation

`watchAutoCompaction` observe la dernière mesure de contexte d’un chat. Quand elle atteint le seuil choisi et que le chat est au repos, le SDK appelle la sauvegarde fournie, revérifie le chat, puis demande le compactage. Une confirmation peut aussi arriver spontanément, sans demande ni sauvegarde locale.

## Installer l’observateur

Importer `watchAutoCompaction` depuis `@chatgpt-mod/sdk`. Dans le scope qui suit la conversation, exécuter `yield* watchAutoCompaction({ chatId, threshold, rearmBelow, guard, save, resume, onError })`. Fournir [Sessions](sessions.md), le scope et les services nécessaires aux callbacks. L’installation se termine avec `void`. Garder le scope ouvert pendant toute la période d’observation.

| Paramètre                  | Contrat                                                                                                                                                                                                           |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chatId`                   | Identifiant non vide, sans espaces en bordure. Il reste la cible même si la conversation affichée change.                                                                                                         |
| `threshold`, `rearmBelow?` | Fractions finies avec `0 < rearmBelow <= threshold <= 1`. Par défaut, le seuil de réarmement vaut `threshold`. Une cible ou des seuils invalides donnent `SessionError` de motif `invalid` avant tout abonnement. |
| `guard?(thread, stage)`    | Effect booléen appelé après chaque lecture au repos. Le premier appel reçoit `"save"`, le second `"compact"`. Renvoyer `false` pour abandonner cette tentative si les conditions ont changé.                      |
| `save(turnId)`             | Effect de résultat `void` pour le **tour mesuré**. Terminer après la sauvegarde. Faire échouer l’Effect si elle reste incertaine. Le SDK ne vérifie ni son support ni son contenu.                                |
| `resume(turnId)`           | Effect de résultat `void` pour le **tour de compactage confirmé**. Cet identifiant peut différer du tour mesuré. Prévoir le cas où aucune sauvegarde correspondante n’existe.                                     |
| `onError?(error)`          | Effect sans erreur qui reçoit les erreurs typées de session ou des callbacks. Par défaut, le SDK écrit un avertissement générique. Un doublon de confirmation ne relance pas une reprise en échec.                |

## Demander un compactage sans mesure

`watchCompaction` s’importe aussi depuis `@chatgpt-mod/sdk`. Avec les mêmes options, services et durée de vie, il renvoie un contrôleur. `watchAutoCompaction` conserve son résultat `void` et les abonnements existants restent compatibles.

```ts
const install = Effect.gen(function* () {
  const controller = yield* watchCompaction({
    chatId,
    threshold: 0.8,
    guard: (_thread, _stage, explicit) => Effect.succeed(explicit),
    save: (id) => saveSnapshot(id),
    resume: (turnId) => reloadHistory(turnId),
  })
  return controller.request("snapshot-42")
})
```

- `request(id: string): boolean` programme une tentative sans exiger de mesure ni de réarmement. L’identifiant local, non vide et sans espaces en bordure, est transmis à `save` à la place du tour mesuré. Il ne désigne pas le tour de confirmation. Une fermeture, un identifiant invalide, une demande explicite déjà en file ou un envoi en attente donnent `false`. Une réponse `true` indique seulement la mise en file. Une fois la tentative terminée, le demandeur reste responsable de reconnaître une commande métier déjà traitée.
- `guard(thread, stage, explicit)` reçoit `true` au troisième argument pour une commande explicite et `false` pour une mesure. L’exemple réserve les départs aux commandes explicites. Sans ce filtre, les deux modes utilisent le même observateur et la même réservation.
- `status: Readable<"idle" | "queued" | "pending">` indique l’état local de l’observateur. Une commande explicite attend en `queued` pendant l’activité ou la préparation. Une lecture occupée nécessite un nouvel événement pour réévaluer le repos. Un refus de la garde ou un échec de sauvegarde abandonne la tentative. `pending` indique une demande envoyée au service ou un début natif observé. Seul `resume` signale une confirmation du moteur. Une annulation ou un refus peuvent aussi ramener l’état à `idle`.

Les contrôles d’identité, de repos et de sauvegarde ci-dessous s’appliquent aux deux modes. Sur Windows et macOS, une demande explicite peut fonctionner sans mesure de fenêtre. La lecture des tours, la commande et la notification finale restent nécessaires. Les [tests du contrôleur](../../packages/sdk/test/sessions/compaction.test.ts) simulent le repos différé, le refus après sauvegarde, une réponse perdue et une confirmation dupliquée.

## De la mesure à la confirmation

1. Pour le chat suivi, le rapport est `last.totalTokens / modelContextWindow`. Le cumul `total` n’intervient pas. Le tour doit être identifié, le nombre de jetons entier sûr et positif ou nul, la fenêtre entière sûre et strictement positive. Une mesure inexploitable pour le tour suivi efface sa candidature sans réarmer. Une mesure pour un autre tour que le tour actif est ignorée.
2. Le seuil haut est inclusif. Un tour actif ou un statut occupé, y compris une approbation en attente, suspend le départ. La fin d’un ancien tour ne libère pas le tour courant. Après `closed`, `archived` ou `deleted`, il faut une réouverture (`started` ou `unarchived`) et une nouvelle mesure. Un `reverted` écarte aussi la candidature courante.
3. Avant et après `save`, le SDK appelle `sessions.read(chatId, { includeTurns: true })`. Les deux lectures doivent retrouver le chat demandé, le même `sessionId` non vide, le statut `idle` et aucun tour `inProgress`. Une invalidation pendant la lecture, la sauvegarde ou le dernier `guard` peut donc empêcher l’envoi même après une sauvegarde réussie.
4. Le SDK marque la demande en attente **avant** d’appeler `sessions.compact(chatId)`. L’accusé de réception, une erreur ou une réponse perdue ne permettent pas de conclure. Un début natif de `contextCompaction` identifié bloque également les nouvelles demandes jusqu’à la fin de ce tour. Sans début identifié, une nouvelle confirmation valide pour ce chat lève l’attente de la demande locale.
5. L’adaptateur traduit la fin de l’élément `contextCompaction` ou la notification `thread/compacted` en `compacted` et déduplique par chat et tour. Certains builds n’envoient ni l’une ni l’autre et signalent seulement le début de l’élément puis la fin du tour. Le SDK accepte alors un `turn-completed` au statut `completed` pour un tour dont le début de `contextCompaction` a été observé, comme confirmation de ce tour. Un statut `failed` ou `interrupted` lève l’attente sans appeler `resume`. Chaque observateur présent peut appeler `resume` une fois par tour, quelle que soit la forme de la confirmation. Pour une nouvelle demande automatique, il faut une mesure **strictement inférieure** à `rearmBelow` puis une mesure atteignant `threshold`.

## Concurrence et reprise

Les abonnements du même chat partagent leur réservation, les demandes en attente, les confirmations déjà vues et le minimum observé depuis la confirmation, dans la même instance de `Sessions`. Une seule préparation peut mener à l’envoi à la fois. Les sauvegardes de plusieurs abonnés ne constituent donc pas une barrière collective. Fermer un scope interrompt son travail et libère une préparation non envoyée. Une nouvelle souscription au même service conserve l’attente et le réarmement sans rejouer les confirmations passées.

Un rechargement par `recycleGuarded` n’émet ni `closed` ni `started` et ne réinitialise pas l’observateur. Le moteur peut renvoyer une mesure du dernier tour, traitée comme toute autre mesure. Une nouvelle instance du service ne récupère pas cette mémoire. Les fenêtres indépendantes n’ont aucun verrou commun ici. Pour reprendre après redémarrage, relire les données dont dépend la reprise dans leur [portée de stockage](storage.md). Le SDK ne peut garantir ni la livraison d’une notification manquée ni une opération atomique entre la dernière vérification et la demande.

## Windows, macOS et vérification locale

La [politique du SDK](../../packages/sdk/src/sessions/compaction.ts) est commune aux deux systèmes. Le build doit exposer la mesure avec une fenêtre connue, la commande de compactage et au moins un format de confirmation pour réaliser le cycle complet. Sans mesure exploitable, aucun départ automatique. Sans confirmation après envoi, aucun nouvel envoi pour ce chat dans cette instance.

Pour reproduire le cycle sans moteur, utiliser `makeTestSessions` avec une lecture au repos et un `compact` qui compte les appels. Avec des seuils de 0,75 et 0,55 et une fenêtre de 100, émettre 75 jetons et attendre la première demande. Confirmer le tour, puis émettre 55 et 90 jetons. Une seule demande doit être partie. Émettre ensuite 54 puis 90 et attendre le traitement de la file. Une deuxième demande doit partir. Les [tests de seuil et de confirmation](../../packages/sdk/test/sessions/compaction.test.ts), les [tests de concurrence et de fermeture](../../packages/sdk/test/sessions/compaction-safety.test.ts) et les [notifications simulées de l’adaptateur](../../packages/codex-adapter/test/sessions/compaction.test.ts) vérifient ces garanties sans lancer l’application.
