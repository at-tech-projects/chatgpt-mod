# Tester un plugin sans IA

`createCodexSimulator()` prépare le simulateur. L’appel `await sim.spawn(...plugins)` démarre un hôte du SDK dans le processus de test et y charge les plugins fournis. Le test fournit les réponses des sessions. Les tickets, le stockage et Git restent en mémoire. Aucun exécutable Codex, compte, modèle ou dépôt Git n’est nécessaire.

Le simulateur remplace les services du SDK. Il n’isole pas du système un plugin qui appellerait directement des API externes. Utiliser uniquement des plugins de confiance et remplacer leurs éventuels autres clients.

## Premier test avec Bun

Installer le DOM avant les imports dynamiques du SDK et de React DOM. Ce test provoque une fin de tour côté serveur, puis vérifie qu’un observateur ne la reçoit qu’au moment où le test la livre à son hôte.

```ts
import { afterAll, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { definePlugin, Sessions } = await import("@chatgpt-mod/sdk")
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("une fin de tour peut précéder sa notification", async () => {
  const seen: string[] = []
  const observer = definePlugin({
    id: "observer",
    name: "Observer",
    config: Schema.Struct({}),
    inject: [Sessions],
    setup: () =>
      Effect.gen(function* () {
        const sessions = yield* Sessions
        yield* sessions.onEvent((event) => {
          if (event.kind === "turn-completed") seen.push(event.turn.id)
        })
      }),
  })
  const sim = createCodexSimulator()
  const host = await sim.spawn(observer)
  try {
    expect(host.statuses[0]?.state).toBe("active")
    const sessions = host.core.sessions.service
    const turn = await Effect.runPromise(sessions.startTurn("chat", "Question"))
    const event = sim.server.finish("chat", "Réponse")
    expect(sim.server.thread("chat").status.type).toBe("idle")
    expect(seen).toEqual([])
    await host.emit(event)
    expect(seen).toEqual([turn.id])
  } finally {
    await host.close()
  }
})
```

Pour exécuter les [scénarios de référence du SDK](../../packages/sdk/test/codex-simulator.test.ts) seuls, utiliser `bun test packages/sdk/test/codex-simulator.test.ts`.

## Choisir les capacités

| Option de `createCodexSimulator` | Comportement observable                                                                                                                                                                                                |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `projectId`, `chatId`            | Par défaut, le projet `project` contient le chat ordinaire `chat`. `createProtected` renvoie `blocked`, `spawnChild` est absent et aucun dépôt n’est autorisé.                                                         |
| `allowProtectedSession: true`    | `createProtected` peut créer un parent distinct. `spawnChild` est disponible sur un parent protégé. Le chat initial reste ordinaire.                                                                                   |
| `allowGuardedSession: true`      | Expose `createGuarded`, `createGuardedAt`, `startGuardedDiscussion`, `requestAgent` et `resumeGuarded`. Combiner ce mode avec `allowProtectedSession: true` lève une exception à la création du simulateur.            |
| `allowWorktrees: true`           | Autorise le projet simulé dès le départ, indépendamment du mode de session.                                                                                                                                            |
| `requestWorktreeAccess`          | Simule la décision `Available`, `Cancelled`, `NotRepository`, `Conflict` ou `Unavailable`. Sans option, `requestAccess` est absent. Contrôler `sim.trees.accessRequests`. Seul `Available` autorise le projet demandé. |
| `storage`, `trackers`            | Injectent les services en mémoire. `fakeStorage({ quotaBytes, failure })` et `fakeTrackers({ pageSize, failure })` permettent de provoquer un manque de place, une pagination ou une erreur.                           |

## Piloter les événements

| Besoin                       | Action et observation                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Changer de conversation      | `host.core.showChat(id)` modifie la vue. Vérifier la cible effective dans `sim.server.turns`.                                                                                                                                                                                                                                                                                      |
| Envoyer depuis Nouveau chat  | `host.core.showChat(null)`, `host.core.composer.draft.set(texte)` puis `await host.core.composer.sendNewChat()`. Résultat `"codex"` si aucun plugin ne tient l’envoi, `true` si le gestionnaire accepte le message, `false` en cas de refus, d’échec ou d’envoi concurrent ignoré.                                                                                                 |
| Terminer un tour             | `await host.finish(id, texte)` enregistre et diffuse le résultat. Pour structurer la preuve, fournir `{ items, status, error }`.                                                                                                                                                                                                                                                   |
| Retarder une notification    | `const event = sim.server.finish(id, résultat)` met à jour le serveur seul. Envoyer ensuite `await host.emit(event)` zéro, une ou plusieurs fois.                                                                                                                                                                                                                                  |
| Simuler une coupure          | `sim.server.loseNextReply("spawnChild")`, `sim.server.loseNextReply("startTurn")` ou `sim.server.loseNextReply("interruptTurn")` applique l’action puis perd la réponse. Compter les créations, les tours et les interruptions après reprise. Une demande d’arrêt ne termine pas le tour. Confirmer sa fin avec `finish`.                                                          |
| Révoquer un droit            | `sim.server.revoke(parentId)` ou `sim.trees.authorize(false)`. Vérifier qu’aucun nouveau travail ne part.                                                                                                                                                                                                                                                                          |
| Examiner les effets          | `sim.server.created`, `turns`, `steering`, `interrupts` et `compactions` conservent les demandes. Une demande d’interruption doit encore recevoir une fin de tour.                                                                                                                                                                                                                 |
| Vérifier une branche         | `sim.trees.commit(agentId, revision)`, `head(agentId)` et `dirty(agentId, true)` modélisent la révision et les modifications locales.                                                                                                                                                                                                                                              |
| Partir des prérequis         | `sim.trees.acquisitions` conserve les `bases` reçues et la tête choisie. `editMain`, `conflicting` et `legacyHost` préparent une intégration refusée. Voir [le départ depuis les prérequis](worktree-bases.md#simulateur-et-tests).                                                                                                                                                |
| Mettre de côté une tentative | `sim.trees.dirty(agentId)` puis `shelve`. `sim.trees.shelves` conserve les sauvegardes et `ignoredFiles(agentId)` provoque un refus. Voir [la mise de côté](worktree-shelve.md#simulateur-et-tests).                                                                                                                                                                               |
| Reprendre une sauvegarde     | `sim.trees.write(agentId, path, content)` laisse un fichier réel. Après `acquire` avec `restore`, `sim.trees.files(agentId)` montre les fichiers repris dans la nouvelle copie sans action de l’agent. `divergeBranch`, `capabilities` et `loseNextReply` préparent un conflit, un hôte partiel ou une réponse perdue. Voir [la reprise](worktree-restore.md#simulateur-et-tests). |
| Supprimer un enfant au repos | `await host.destroy(agentId)` retire la session enfant et émet `deleted` vers cet hôte. La méthode ne libère aucun worktree à elle seule. Observer séparément `sim.trees.active()` et `sim.trees.released`.                                                                                                                                                                        |

## Reprise et vérifications avancées

- **Redémarrage.** Fermer l’hôte, appeler `sim.spawn(...)` sur le même simulateur, puis sélectionner le chat voulu. Les sessions, documents `Storage`, tickets, branches et reçus du simulateur persistent en mémoire. Les abonnements, composants React, paramètres `Settings` et brouillons de l’ancien hôte ne sont pas partagés. Un nouveau simulateur repart de zéro sauf services explicitement réinjectés.
- **Discussion et réservation.** Le [test des deux modes](../../packages/sdk/test/codex-simulator.test.ts) vérifie que `startTurn(id, texte)` accepte un parent `guarded` au repos avant `requireDelegation(id)`. Le double de `startGuardedDiscussion` exige une garde et enregistre le même type de message, sans simuler le choix du modèle. Le tour figure dans `sim.server.turns`. Terminer ce tour avec `host.finish(id, réponse)` avant une délégation. Une fois la réservation acquise, le SDK refuse les envois ordinaires du plugin. Le parent strict simulé (`protected`) les refuse dès sa création. Cette différence ne démontre aucune propriété des permissions du moteur officiel.
- **Capacité d’un parent.** En mode `guarded`, créer un parent avec `{ maxConcurrentThreads: 1 }`, puis appeler `requestAgent` deux fois sur ce parent autorisé. Le second appel inscrit un élément `agent-call` en échec sans destinataire. `sim.server.threadCapacity(parentId)` renvoie la limite configurée, ou `undefined` en son absence. `sim.server.unload(parentId)` exige un chat au repos. Une reprise réussie par `resumeGuarded(parentId)` réinitialise le compteur de ce parent. Comme dans Codex, `archive(childId)` ne libère aucune place. `recycleGuarded(parentId)` remet le compteur à zéro sur une racine protégée au repos sans toucher aux enfants, et refuse avec `unavailable` une racine en plein tour. `sim.server.usedPlaces(parentId)` renvoie les places prises et `sim.server.recycled` liste les racines rechargées.
- **Modèle de coordination.** `sim.server.coordination.models` liste les modèles proposés par `listCoordinationModels`, `["coordinator"]` par défaut. Ajouter un modèle à `sim.server.coordination.failing` simule un fournisseur qui refuse toute demande d’agent avant réponse. `sim.server.coordination.rejectsOutput` simule un fournisseur qui refuse seulement la demande envoyée comme sortie d’outil, comme Anthropic derrière opencodex. Le tour refusé échoue avec la seule demande et la racine passe en `systemError`. Comme l’hôte, le double retire ce tour de l’historique, renouvelle avec le même modèle sans sortie d’outil, puis, sans choix explicite, avec le modèle suivant. Sans sortie d’outil, le tour ne contient que l’appel de création. Il retient pour ce parent le canal dans `sim.server.coordination.channels` et le modèle dans `remembered`. Avec `coordinationModel`, il ne change jamais de modèle. `sim.server.coordination.attempts` liste les essais, avec le parent, le modèle, le canal (`output` ou `instructions`) et l’issue. `sim.server.coordination.provider`, `"openai"` par défaut, et `sim.server.coordination.openaiBaseUrl`, `null` par défaut, représentent le fournisseur du parent et l’adresse `openai_base_url`. Comme l’hôte, le double ne joint la sortie d’outil au premier essai que pour `openai` sans adresse. Dans les autres cas, la première demande passe directement par les consignes du tour, sans tour refusé ni retrait. Ces champs peuvent changer entre deux demandes. Le motif de `protection` nomme le modèle retenu et signale le canal des consignes. Le [test du simulateur](../../packages/sdk/test/sessions/simulated-coordination.test.ts) couvre ces réglages.
- **Tour échoué.** `host.finish(id, { status: "failed", items })` laisse le fil en `systemError`, comme Codex après une erreur du fournisseur. Un tour terminé ou interrompu le remet en `idle`. Un plugin qui attend un enfant au repos doit accepter les deux états. Comme dans Codex, `archive(childId)` accepte un enfant en `systemError`.
- **Enfant déchargé.** Après la fin du tour, `sim.server.unload(id)` conserve l’identité et les tours d’un enfant. `sessions.resume(id, { excludeTurns: true })` le remet au repos et renvoie une vue sans tours. L’historique reste consultable par `listTurns`. Le double refuse avec `unavailable` une racine, un enfant éphémère, inconnu ou déjà chargé. Aucun tour ne part lors de la reprise. Le [scénario de reprise après déchargement](../../packages/sdk/test/codex-simulator.test.ts) vérifie que le même enfant reçoit le tour suivant. Ce double commun ne prouve pas la possibilité de reprendre un enfant sur une distribution particulière.
- **Tour en lecture seule.** Dans un des deux modes avec worktrees autorisés, attribuer à un enfant une copie propre, puis demander un tour avec `{ worktree: true, readOnly: true }`. Vérifier `readOnly` et `cwd` dans `sim.server.turns`, puis `readOnly` dans `steering`. Pendant ce tour, les commandes de test `trees.dirty` et `trees.commit` doivent lever une erreur. Ce contrôle ne teste aucune permission de fichiers réelle.
- **Composants React.** Utiliser `host.core.anchor(id)` ou `host.core.panel(key)` pour délimiter une recherche Testing Library, puis interagir par rôle et nom accessible. L’élément d’une ancre contient aussi ce que les autres plugins démarrés y montent. Pour simuler une ancre absente ou plusieurs instances avec leurs props, créer directement `testCore({ unsupported, instances })`. Fermer l’hôte retourné par `core.start(...)`, puis appeler `core.dispose()` pour retirer le conteneur.
- **Migration des ancres partagées.** Le double donnait auparavant un élément à chaque plugin monté sur une ancre. `core.anchors(id)` renvoyait alors un élément par plugin et par instance, et `core.anchor(id)` ne contenait que le premier plugin monté. Il renvoie désormais un seul élément par instance, qui contient ce que tous les plugins démarrés y ont monté. Un test qui démarre un seul plugin sur l’ancre et cherche par rôle dans cet élément n’a rien à changer. Un test qui démarre plusieurs plugins sur la même ancre doit chercher par rôle et nom accessible dans l’élément de l’instance, sans compter les éléments de `core.anchors(id)` ni lire leurs enfants directs. Pour la section de réglages d’un plugin, viser `core.locate("section:<plugin>")`.
- **Migration des onglets déchargés.** Le double fermait auparavant les onglets d’un plugin à son déchargement. Après la fermeture de l’hôte, l’onglet quittait `core.tabs.view()` et `core.tabs.tab(clé)` renvoyait `null`. Comme dans la fenêtre, l’onglet reste désormais ouvert. Son contenu affiche l’avis « Contenu indisponible » à la place du composant, et un nouveau démarrage du plugin y remet son composant. Un test qui attendait la disparition de l’onglet a deux possibilités. Il peut fermer l’onglet avec `Tabs.close(id)` ou la fonction `close` de `useTabs()` avant de fermer l’hôte, puis vérifier son absence. Il peut aussi garder l’onglet et vérifier que `core.locate("tab:<plugin>/<onglet>")` présente l’avis au lieu du composant.
- **Cibles de surface.** `core.locate(cible)` renvoie les éléments montés pour une cible, dans l’ordre du document. La grammaire est celle de [`__chatgptMod.locate`](hooks.md#retrouver-une-surface-montée) dans une fenêtre Codex. `anchor:<ancre>` désigne chaque instance d’une ancre, par exemple `anchor:message.actions`. Comme dans la fenêtre, chaque instance a un seul hôte, partagé par tous les plugins montés sur l’ancre. `panel:<plugin>/<panneau>` désigne un panneau ouvert. `tab:<plugin>/<onglet>` désigne le contenu d’un onglet de plugin ouvert et `section:<plugin>` la section de réglages du plugin, placée dans l’hôte de `anchor:settings.section`. Une cible mal formée, d’un type inconnu ou sans élément monté donne un tableau vide. Le double monte la section de réglages dès le démarrage du plugin. La fenêtre la monte seulement pendant l’affichage de la page du plugin dans Mods et place aussi la section du cœur dans le même hôte. Pour atteindre les réglages d’un plugin, viser `section:<plugin>`. Comme dans la fenêtre ([ADR 0023](../adr/0023-persistance-des-onglets-de-plugin.md)), un onglet ouvert reste dans `core.tabs.view()` après le déchargement de son plugin. `tab:` renvoie alors son contenu, qui signale que le plugin n’est pas actif. Un nouveau démarrage du plugin y remet son composant. Le double garde monté le contenu de chaque onglet ouvert et ne lui ajoute jamais l’attribut `hidden`, même pour un onglet inactif. Dans la fenêtre, Codex choisit de garder ou non ce contenu monté. Les éléments renvoyés sont les conteneurs du double et leurs attributs diffèrent de ceux de la fenêtre. Délimiter la recherche Testing Library avec l’élément renvoyé, sans lire ses attributs. `core.anchors(id)`, `core.panel(clé)` et `core.tabs.tab(clé)` renvoient les mêmes éléments que la cible correspondante de `core.locate`. Le [test du double](../../packages/sdk/test/surfaces/locate.test.tsx) couvre les quatre types de cible, les cibles refusées, l’onglet conservé après le déchargement et le partage d’une ancre entre deux plugins.

Le double et l’adaptateur appliquent la même règle de prise exclusive de `Composer.claimNewChat(handler)`. Chaque prise traite un seul envoi à la fois et ignore les tentatives concurrentes. L’acceptation vide le brouillon si la prise est toujours active et que le texte n’a pas changé pendant la demande. Sur le profil exact, la fenêtre vérifie aussi que le champ est toujours celui de Nouveau chat. Une saisie plus récente est préservée dans le double et dans la fenêtre. Un refus ou un échec le conserve. Le déchargement du plugin libère la prise, même pendant un envoi. Un nouveau titulaire peut envoyer immédiatement. La réponse de l’ancien gestionnaire conserve son résultat, tandis que le brouillon et le verrou d’envoi du nouveau titulaire suivent uniquement sa propre prise. Le [test de la règle partagée](../../packages/shared/test/new-chat.test.ts) couvre ce passage de relais. Le [test du double](../../packages/sdk/test/composer/new-chat.test.ts) et le [test de l’adaptateur sur le profil 26.1209](../../packages/codex-adapter/test/composer/new-chat.test.tsx) couvrent les parcours consommateurs.

## Windows, macOS et limites de preuve

Le [simulateur](../../packages/sdk/src/testing/codex-simulator.ts) emploie les mêmes services en mémoire sur les deux systèmes. Ses chemins `/virtual/project` et `/virtual/trees/...` sont fictifs. `listTurns` renvoie les tours en une seule page et `compact` enregistre la demande sans fabriquer de confirmation. Pour tester une confirmation, envoyer explicitement un événement `compacted` à chaque hôte concerné.

Ces scénarios ne lancent ni Git, ni modèle, ni dialogue natif. Ils ne prouvent ni une garantie de sandbox, ni la réception de notifications par un build donné, ni les quotas d’un compte. Les [tests du simulateur](../../packages/sdk/test/codex-simulator.test.ts) vérifient les interactions ci-dessus avec les services de session. Les tests de l’adaptateur sur fixture couvrent séparément la traduction des événements de l’hôte.

Le [scénario d’inventaire](../../packages/sdk/test/worktrees/inventory.test.ts) combine les doubles de sessions et de stockage avec un hôte mémoire qui peut signaler une copie sale. Il vérifie qu’une lecture de projet n’émet aucun retrait et que le passage de la copie à l’état occupé ou modifié entre la liste et la confirmation bloque la reprise. La vérification Git effective appartient au loader.
