# Tester un plugin sans IA

`createCodexSimulator` démarre un hôte du SDK dans le processus de test. Il charge les vrais plugins, leurs services et leurs composants React. Le test fournit les réponses des sessions. Les tickets, le stockage et Git restent en mémoire. Aucun exécutable Codex, compte, modèle ou dépôt Git n’est nécessaire.

Le simulateur remplace les services du SDK. Il n’isole pas du système un plugin qui appellerait directement des API externes. Utiliser uniquement des plugins de confiance et remplacer leurs éventuels autres clients.

## Premier test avec Bun

Installer le DOM avant de charger le SDK et les modules React du plugin. Dans cet exemple, remplacer `../src/index.tsx` par le point d’entrée du plugin à vérifier.

```ts
import { afterAll, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { plugin } = await import("../src/index.tsx")
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("le plugin reçoit la fin du tour", async () => {
  const sim = createCodexSimulator({ chatId: "note" })
  const host = await sim.spawn(plugin)
  try {
    expect(host.statuses[0]?.state).toBe("active")
    const sessions = host.core.sessions.service
    await Effect.runPromise(sessions.startTurn("note", "Résume la note"))
    await host.finish("note", "Deux décisions")
    expect(sim.server.thread("note").status.type).toBe("idle")
    // Vérifier ici le résultat propre au plugin, par exemple dans son onglet.
  } finally {
    await host.close()
  }
})
```

Le [test minimal du SDK](../../packages/sdk/test/codex-simulator.test.ts) vérifie la réception par un plugin abonné, sa désinscription et la relecture du tour par un nouvel hôte. Le [parcours React complet](../../plugins/orchestrator/test/e2e/orchestrator.e2e.test.ts) clique dans les ancres et les onglets, par rôle et nom accessible. Ces tests démarrent avec `bun run test:e2e`.

## Choisir les capacités

- Par défaut, le projet `project` contient le chat `chat`. `createProtected` renvoie `blocked` et le dépôt n’est pas autorisé. Tester ce refus en premier.
- `allowProtectedSession: true` permet de créer un parent distinct dans le double. La demande doit être explicite. Le chat initial reste ordinaire. `allowWorktrees: true` autorise séparément les copies virtuelles.
- `allowGuardedSession: true` expose le parcours de contrôle local. Choisir un seul des deux modes. Ajouter `allowWorktrees: true` pour l’envoi à un enfant. Après `server.unload(id)`, vérifier que les nouveaux envois sont bloqués jusqu’à la reprise explicite depuis le chat d’origine. Les [scénarios Orchestrator](../../plugins/orchestrator/test/e2e/orchestrator.e2e.test.ts) vérifient ce comportement. Seul le [test CLI](parent-hooks.md) exécute réellement PowerShell et la sandbox. L’écran Nouveau chat affiche le projet simulé. Le [scénario du switch](../../plugins/orchestrator/test/e2e/new-chat.e2e.test.ts) vérifie la session créée depuis cet écran, l’ouverture du chat et le lancement du premier ticket. Le simulateur rejoue la prise de l’envoi par le plugin. La capture réelle des raccourcis et du bouton de Codex est démontrée par les [tests de l’adaptateur](../../packages/codex-adapter/test/composer/new-chat.test.tsx).
- `projectId` et `chatId` fixent les identités de départ. Les options `storage` et `trackers` acceptent les doubles du SDK. Les partager entre tests uniquement pour vérifier explicitement une frontière, par exemple entre deux projets.

## Piloter les événements

| Besoin                      | Action et observation                                                                                                                                                                                                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Changer de conversation     | `host.core.showChat(id)` modifie la vue. Vérifier la cible effective dans `sim.server.turns`.                                                                                                                                                                                                                             |
| Envoyer depuis Nouveau chat | `host.core.showChat(null)`, `host.core.composer.draft.set(texte)` puis `await host.core.composer.sendNewChat()`. Résultat `"codex"` si aucun plugin ne tient l’envoi, `true` si le gestionnaire accepte le message, `false` en cas de refus, d’échec ou d’envoi concurrent ignoré.                                        |
| Terminer un tour            | `await host.finish(id, texte)` enregistre et diffuse le résultat. Pour structurer la preuve, fournir `{ items, status, error }`.                                                                                                                                                                                          |
| Retarder une notification   | `const event = sim.server.finish(id, résultat)` met à jour le serveur seul. Envoyer ensuite `await host.emit(event)` zéro, une ou plusieurs fois.                                                                                                                                                                         |
| Simuler une coupure         | `sim.server.loseNextReply("spawnChild")`, `sim.server.loseNextReply("startTurn")` ou `sim.server.loseNextReply("interruptTurn")` applique l’action puis perd la réponse. Compter les créations, les tours et les interruptions après reprise. Une demande d’arrêt ne termine pas le tour. Confirmer sa fin avec `finish`. |
| Révoquer un droit           | `sim.server.revoke(parentId)` ou `sim.trees.authorize(false)`. Vérifier qu’aucun nouveau travail ne part.                                                                                                                                                                                                                 |
| Examiner les effets         | `sim.server.created`, `turns`, `steering`, `interrupts` et `compactions` conservent les demandes. Une demande d’interruption doit encore recevoir une fin de tour.                                                                                                                                                        |
| Vérifier une branche        | `sim.trees.commit(agentId, revision)`, `head(agentId)` et `dirty(agentId, true)` modélisent la révision et les modifications locales.                                                                                                                                                                                     |
| Détruire un enfant inactif  | `await host.destroy(agentId)` publie la suppression. Vérifier `sim.trees.active()` et `sim.trees.released`. Une fin de tour seule garde le dossier.                                                                                                                                                                       |

Pour rejouer un redémarrage du plugin, fermer l’hôte, rappeler `sim.spawn(plugin)` sur le même simulateur et rouvrir le chat concerné. Les reçus, sessions, tickets et branches survivent. Les abonnements et l’état React de l’hôte précédent disparaissent. Une nouvelle instance de `createCodexSimulator()` repart de zéro.

Le double et l’adaptateur appliquent la même règle de prise exclusive de `Composer.claimNewChat(handler)`. Chaque prise traite un seul envoi à la fois et ignore les tentatives concurrentes. L’acceptation vide le brouillon si la prise est toujours active. Un refus ou un échec le conserve. Le déchargement du plugin libère la prise, même pendant un envoi. Un nouveau titulaire peut envoyer immédiatement. La réponse de l’ancien gestionnaire conserve son résultat, tandis que le brouillon et le verrou d’envoi du nouveau titulaire suivent uniquement sa propre prise. Le [test de la règle partagée](../../packages/shared/test/new-chat.test.ts) couvre ce passage de relais. Le [test du double](../../packages/sdk/test/composer/new-chat.test.ts) et le [test de l’adaptateur sur le profil 26.1209](../../packages/codex-adapter/test/composer/new-chat.test.tsx) couvrent les parcours consommateurs.

## Limites de preuve

Les événements sont dirigés explicitement vers un hôte. Les horloges, la pagination, les autorisations du système, le transport et les courses entre processus ne sont pas reproduits intégralement. La réception d’un événement construit à la main ne prouve pas sa disponibilité dans Codex.

Compléter les scénarios avec les tests de l’adaptateur, les [contrats de session](session-control.md) et les contrôles de [compatibilité](compatibility.md). Le [plan Orchestrator](orchestrator/testing.md) distingue les preuves du simulateur et les conditions d’ouverture de l’exécution stricte.

### Capacité des agents simulés

Avec `allowGuardedSession: true`, `sim.server.threadCapacity(parentId)` renvoie la capacité explicite du parent ou `undefined` par défaut. Le simulateur compte les créations par parent jusqu’à un rechargement à froid. Une demande excédentaire produit un appel de création en échec sans destinataire. Ce scénario reproduit le refus observé sur le moteur 0.177.1 et ne simule ni les quotas du compte ni la facturation.
