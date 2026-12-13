# 0026 — Réserver un parent et vérifier la création d’un agent

Mise à jour du 12 décembre 2026. L’[ADR 0028](0028-controle-local.md) ajoute une option locale séparée. Les constats ci-dessous décrivent le mode strict initial. Sur les profils compatibles, `protection` peut désormais interroger le serveur et retourner `guarded`. Cette réponse reste un refus pour tout demandeur strict.

Décision du 12 décembre 2026. Complète [0025](0025-sessions-et-workflows.md). Le [contrat des sessions](../specs/session-control.md) décrit les opérations, les erreurs et la reprise.

## Problème

Un plugin peut avoir besoin de créer un enfant, de lui adresser une consigne puis de retrouver son résultat après redémarrage. Un autre peut exiger que le parent soit incapable de travailler directement. Vérifier la filiation et la destination d’un envoi ne démontre aucune restriction des droits du parent.

## Décision

**Le mode strict est indisponible sur les profils officiels.** Dans le mode initial sans garde locale, pour un identifiant valide, [l’adaptateur officiel](../../packages/codex-adapter/src/sessions/protection.ts) répond localement `blocked` à `Sessions.protection` et à `Sessions.createProtected`, avec l’identifiant fourni et un motif. Dans ce cas, ces appels n’émettent aucune RPC et ne créent aucun chat. Sur le build exact `26.1209.22210` avec la garde Windows ou macOS, `protection` vérifie le hook du fil et peut répondre `guarded`. `createProtected` reste indisponible. `makeSessions` n’expose pas `spawnChild`. Un plugin qui exige une protection effective laisse le suivi accessible et refuse les mutations métier.

### Réservation dans l’hôte

`Sessions.requireDelegation(chatId)` réserve le parent dans la fenêtre. Le compteur est partagé par les plugins de cet hôte. Le dernier propriétaire qui quitte son scope libère la réservation. Le SDK bloque les appels ordinaires à `startTurn` et `steerTurn` sur ce parent. Le transport des plugins filtre également des demandes de travail connues visant la même cible.

Cette politique concerne les plugins de confiance qui utilisent les services de l’hôte. Elle ne modifie aucune permission, ne suspend aucun travail en cours et ne contrôle pas les autres clients. Une requête de l’application peut être observée ou transformée sans pouvoir être annulée de manière fiable. Un changement de vue, une copie de travail ou le choix d’un dossier ne garantissent pas non plus l’absence d’écriture sur un chat libre.

### Création par coordination ordinaire

Un plugin qui accepte explicitement un tour du parent ouvre `const jobs = yield* openAgentJobs(scope)` puis appelle `jobs.spawnAgent(requestId)`. En mode ordinaire, `Sessions.requestAgent` peut démarrer ce tour malgré une réservation locale ordinaire. Seule cette méthode bénéficie de l’exception. Recopier la consigne dans `startTurn` ne donne aucun droit particulier.

La consigne fixe demande un seul enfant et ne contient pas la tâche métier. Le modèle garde accès au contexte et aux outils autorisés du parent. Il peut ignorer la demande, produire du texte ou effectuer une écriture. Le SDK vérifie **après le tour** la consigne, l’appel de création unique et réussi, son destinataire, la filiation directe, le projet et la disponibilité. Une preuve absente ou ambiguë bloque l’attribution sans annuler les effets du tour.

### Refus strict et contrat générique

Un plugin strict contrôle `status === "protected"` et l’identité exacte du chat avant de réserver, après la réservation, à chaque reprise et avant chaque mutation métier. Au premier refus, il s’arrête sans envoyer de consigne. Il ne crée ni chat ordinaire ni enfant de remplacement. L’affichage d’un chat par `ChatNavigation.open` ne vaut jamais permission de travailler.

Le [SDK](../../packages/sdk/src/sessions/session-protection.ts) conserve le contrat générique d’un hôte compatible. Pendant une réservation, appeler `protection` ou `createProtected` sur le parent ferme l’exception de coordination et bloque sa reprise par `resume`, même si le contrôle échoue. Pour une création directe, `withSessionProtection` exige la même réservation stricte et un contrôle positif à jour. Une capacité facultative `spawnChild` absente ou en échec ne permet aucun repli sur le tour du parent. L’[exemple Glossaire](../specs/plugin-platform.md) exerce ce parcours avec les [doubles du SDK](../specs/testing-plugins.md).

### Reçus et continuité

Le SDK réserve la clé de création par écriture conditionnelle avant l’envoi. Le reçu permet de retrouver le tour de coordination ou, sur un hôte simulant la création directe, l’enfant annoncé. Une clé réservée sans identifiant confirmé reste bloquée. Un changement de mode ne permet pas de réutiliser cette clé pour une autre création.

`jobs.dispatch` réserve séparément l’attribution et cible l’enfant vérifié. Le reçu associe le parent, l’enfant et le tour à une tentative. Il limite les doubles envois pour une même clé dans le même stockage. Il ne prouve ni le succès de la tâche ni l’absence d’effets externes. Le plugin décide des critères métier et doit conserver les clés pour la reprise.

## Preuves et limites

- Le [test de l’adaptateur officiel](../../packages/codex-adapter/test/sessions/protection.test.ts) vérifie les deux refus locaux, l’absence de `spawnChild` et l’absence de requête. Les [tests du SDK](../../packages/sdk/test/agents/agent-provision.test.ts) couvrent les fenêtres concurrentes, les réponses perdues et le rejeu avec des doubles.
- Les essais Windows du 12 décembre sur profils jetables ont utilisé les CLI officiels `0.175.0` et `0.177.1` avec un fournisseur de modèle simulé. Le [scénario rejouable](../../packages/codex-adapter/test/sessions/live/session-live.test.ts) vérifie deux enfants distincts et le routage de la tâche. La décision du modèle est programmée pour la simulation.
- Sur les deux versions examinées, les paramètres `allowedTools`, `toolChoice` et `tool_choice` essayés sur `turn/start` n’ont pas restreint les outils proposés. Une consigne fixe ne constitue donc pas une barrière d’écriture.
- Les essais des [hooks officiels](https://developers.openai.com/codex/hooks/) ont montré qu’un `PreToolUse` approuvé pouvait bloquer certaines commandes locales et éditions. Une reprise d’un fil déjà chargé n’a pas appliqué les hooks et une recherche hébergée a échappé au contrôle. `Stop` arrive trop tard pour empêcher la publication du texte. Le mod n’installe aucun hook global.
- Le [test du profil préparé avant ouverture](../specs/parent-hooks.md) confirme sur les deux versions le refus de deux commandes de lecture et d’écriture, y compris après un redémarrage avec le même profil. La délégation native reste possible. Ce cas ne démontre pas une protection rétroactive ou indépendante du profil. Le [test à deux clients](../../packages/codex-adapter/test/sessions/live/session-live.test.ts) vérifie séparément qu’une réservation locale laisse passer un message ordinaire d’un autre client.
