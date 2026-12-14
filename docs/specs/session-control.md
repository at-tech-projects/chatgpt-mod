# Contrôler les sessions, les agents et les workflows

[Décision 0025](../adr/0025-sessions-et-workflows.md). Les méthodes sont accessibles à tout plugin via `@chatgpt-mod/sdk`. L’hôte de test expose les mêmes services via `@chatgpt-mod/sdk/testing`.

## Choisir une opération

| Intention                                           | Point d’entrée                                                  | Garantie et limite                                                                                                                                                                                       |
| --------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Créer, lister, lire, reprendre, bifurquer, archiver | [Sessions](sessions.md)                                         | Identifiants explicites. Une bifurcation conserve de l’historique sans établir de filiation                                                                                                              |
| Piloter un tour                                     | `startTurn`, `steerTurn`, `interruptTurn`, `updateTurnSettings` | La cible d’une précision ou d’une interruption est un couple conversation et tour                                                                                                                        |
| Lister les conversations en mémoire                 | `Sessions.loaded({ cursor, limit })`                            | Identifiants chargés sur ce serveur. Une conversation chargée peut être inactive                                                                                                                         |
| Suivre la consommation                              | Événement `token-usage`                                         | Identifiants de conversation et de tour, compteurs du dernier pas et cumul, taille de contexte si fournie                                                                                                |
| Retrouver un résultat ancien                        | `findSessionTurn(sessions, chatId, turnId)`                     | Parcourt les pages, renvoie `null` en fin d’historique et signale une erreur si le curseur se répète                                                                                                     |
| Observer une conversation ou tous les agents        | `useSessionEvent(chatId, handler)` ou `Sessions.onEvent`        | Le hook se détache si l’identifiant devient nul. L’abonnement global est lié au scope du plugin                                                                                                          |
| Lire ou changer l’objectif                          | `SessionWorkflow.forChat(id).goal`                              | `read`, `change` et `clear`. Toute mutation se déclare automatique. Un budget explicite est un entier positif, `null` le retire                                                                          |
| Contrôler la file native                            | `SessionWorkflow.forChat(id).queue`                             | `list` paginé, `add`, `edit`, `remove`, `reorder` et `start`. Une conversation libre peut consommer immédiatement un ajout. Un élément riche ne peut pas être remplacé par du texte seul                 |
| Recevoir les changements d’objectif et de file      | `useWorkflowChange(chatId, handler)` ou `watch`                 | Les notifications sont filtrées par conversation. Une notification de file invite à relire son état                                                                                                      |
| Préparer un plan                                    | `preparePlan(markdown)`                                         | Rend un brouillon sans l’envoyer. L’appelant recueille l’accord de l’utilisateur avant cette étape                                                                                                       |
| Lancer une revue                                    | `review(scope)`                                                 | Cible des changements locaux, d’une branche, d’un commit ou d’une consigne. Retourne `{ chatId, rootTurnId }`                                                                                            |
| Interrompre la bonne revue                          | `interruptActiveTurn(receipt)`                                  | Recherche le tour actif de cette racine parmi les 100 derniers tours. Renvoie `false` si aucun ne correspond. Plusieurs correspondances provoquent une erreur. Ne vise jamais le dernier tour par défaut |
| Construire un parcours propre au plugin             | [Moteur de workflow](workflows.md) et [stockage](storage.md)    | Graphe, tentatives, preuves, invalidations et journal rejouable. Le plugin décide des transitions métier                                                                                                 |

Pour piloter la file native, injectez `SessionWorkflow` puis liez `const chat = (yield* SessionWorkflow).forChat(chatId)` à la conversation voulue. Dans React, `useSessionWorkflow(chatId)` fournit le même contrat. Parcourez `chat.queue.list(cursor?)` jusqu’à `nextCursor === null`. Conservez chaque `PendingPrompt` pour `edit(item, text)` et son `id` pour `remove(id)` ou `start(id)`. `add(text, clientId)` demande un envoi. Pour une simple prévisualisation, gardez le texte dans la vue. `watch(handler)` observe les changements dans la portée courante.

Les commandes de `SessionWorkflow` échouent avec `invalid`, `unavailable` ou `incompatible`. Une indisponibilité après envoi ne donne aucune certitude sur l’exécution distante. Relire l’état avant de décider d’une nouvelle écriture. Le [contrat TypeScript](../../packages/sdk/src/sessions/session-workflow.ts) et son [adaptateur](../../packages/codex-adapter/src/sessions/workflow.ts) sont versionnés avec le dépôt.

## Réserver le parent et demander un enfant

**Sur un chat libre, aucune opération du SDK ne garantit que le parent ne pourra pas écrire.** Un parent est le chat racine du parcours. Un enfant est un fil dont le serveur confirme la filiation directe. Le SDK peut vérifier à quel enfant il adresse une tâche. Cette vérification ne réduit les droits ni du parent ni de l’enfant.

### Ce que permet l’adaptateur officiel

Le service [`makeSessions`](../../packages/codex-adapter/src/sessions/host.ts) ne propose pas `spawnChild` et refuse `createProtected(chatId)` sans créer de chat. Par défaut, `protection(chatId)` renvoie `blocked`. Sur le profil exact `26.1209.22210` de Windows ou de macOS, le service contrôle le fil et son hook via le serveur. Il peut alors répondre `guarded`.

Le [mode local facultatif](parent-hooks.md) a son propre parcours. Une action explicite crée une racine via `createGuarded`, ou via `createGuardedAt` depuis l’écran Nouveau chat, ou la recharge à froid via `resumeGuarded`. Le parent réservé et revérifié peut demander la création d’un enfant par consigne fixe. Le travail de cet enfant passe par `jobs.dispatch(..., { worktree: true })` et `startWorktreeTurn` avec vérification de la cible. Un plugin strict exige toujours `protected`.

`blocked` signifie que l’hôte ne garantit pas la protection demandée. Le chat reste utilisable normalement. Un plugin qui exige la protection doit s’arrêter à ce résultat, avant toute réservation, création, reprise ou attribution. Il peut afficher les reçus existants. Un plugin peut proposer un mode ordinaire distinct si l’utilisateur accepte explicitement le tour de coordination et ses risques.

### Capacité d’une session encadrée

Les méthodes optionnelles `createGuarded(sourceId, options?)`, `createGuardedAt(target, options?)` et `resumeGuarded(chatId, options?)` acceptent un `GuardedSessionOptions` de la forme `{ maxConcurrentThreads: 24 }`. Sans argument, Codex conserve son réglage. Le SDK rejette les clés inconnues, les fractions et les valeurs non positives avec `SessionError` de motif `invalid`. Aucun droit supplémentaire ne découle de ce choix.

`createGuardedAt(target, options?)` crée le même parent sans chat d’origine, depuis l’écran Nouveau chat. `target` vaut `{ cwd, model, name? }` : un dossier local absolu hors des copies gérées (lettre de lecteur sous Windows, un seul `/` initial sous macOS), le modèle choisi ou `null` pour le défaut de Codex, et un titre facultatif d’au plus 120 caractères sans espace en bordure (`Coordination des agents` par défaut). Le [SDK](../../packages/sdk/src/sessions/guard-target.ts) rejette une clé inconnue ou une valeur vide avec `SessionError` de motif `invalid`, avant tout appel au serveur. L’[adaptateur](../../packages/codex-adapter/src/sessions/tool-guard.ts) applique les mêmes options de session que `createGuarded`. Il vérifie que le fil s’ouvre dans ce dossier (casse et séparateurs indifférents sous Windows, comparaison exacte sous macOS), sans tour et avec le hook attendu, puis il le nomme et le revérifie. Un dossier refusé, un hook absent ou un catalogue sans modèle v1 échouent avec `SessionError` de motif `unavailable` : il n’existe aucun chat source à rendre. Le résultat est toujours `guarded`, avec un identifiant qu’aucun plugin ne réserve encore. Le reçu de reprise à froid est le même que pour `createGuarded`. Tests : [adaptateur](../../packages/codex-adapter/test/sessions/guard-target.test.ts) et [SDK](../../packages/sdk/test/sessions/guard-target.test.ts).

`SessionProtection.coordinationAvailable?: boolean` indique si le catalogue fournit un modèle compatible au moment du contrôle local sur les profils Windows et macOS pris en charge. Avec `guarded` et `false`, conserver la protection, afficher le motif et suspendre les nouveaux départs jusqu’à une nouvelle vérification. La valeur `true` ne dispense jamais de revérifier la session avant l’envoi. Un ancien hôte peut omettre la propriété, auquel cas la disponibilité est inconnue. Aucune migration. Les [tests du garde](../../packages/codex-adapter/test/sessions/tool-guard.test.ts) couvrent la perte du catalogue et le maintien de la protection.

`startGuardedDiscussion?(id: string, text: string): Effect.Effect<SessionTurn, SessionError>` ouvre un tour de discussion sur une racine locale `guarded` au repos, **avant** la réservation pour délégation. Disponible sur le profil exact Windows et macOS indiqué ci-dessus. L’opération vérifie à nouveau la garde et sélectionne un [modèle compatible](coordination-models.md) pour le premier tour. Le message utilisateur est conservé dans le chat. Le SDK refuse avec `invalid` un identifiant invalide, un texte vide ou un parent réservé lors de la construction ou de l’exécution de l’effet. Un modèle, un catalogue, une garde ou une restauration non confirmés peuvent produire `unavailable`. Une réponse incompatible au démarrage peut produire `incompatible`. Après une erreur, vérifier l’historique avant de répéter l’envoi. Sur un ancien hôte, désactiver l’entrée si ce premier tour est nécessaire. Le [test du SDK](../../packages/sdk/test/sessions/guard-target.test.ts) couvre les effets différés et le [test sur fixture](../../packages/codex-adapter/test/sessions/guard-target.test.ts) vérifie que le message ne déclenche aucune demande d’enfant.

Sur les deux plateformes, le profil exact `26.1209.22210` transmet `maxConcurrentThreads` via le [réglage de session Codex](https://developers.openai.com/codex/config-reference/) `agents.max_concurrent_threads_per_session` uniquement lors de la création ou du chargement à froid. Le reçu privé du dernier parent conserve la valeur choisie. Pour ce même parent, la reprise réutilise le reçu, y compris si l’appelant fournit une autre valeur. Si le stockage privé ne trouve aucun reçu pour le chat demandé, une reprise explicite avec de nouveaux paramètres est bloquée. La reprise explicite sans option reste compatible avec les contrôles d’identité existants. Une session déjà chargée garde ses paramètres. Les anciens reçus restent valides et n’ajoutent aucun réglage. Aucun fichier de configuration utilisateur n’est modifié.

Sur le moteur 0.177.1, archiver l’enfant et libérer son worktree ne suffit pas toujours à rendre la place disponible. Le test Store crée et archive sept enfants natifs successifs avec une capacité de sept, un fournisseur local et un profil jetable. Avec deux places, le même essai rencontre `SpawnRefused`. Le moteur reste décisionnaire, notamment si un autre build ignore cette option. Le nombre de tâches en vol reste sous la responsabilité du planificateur du plugin.

### Portée des contrôles

| Opération                                             | Contrôle effectué                                                                                                                                                                                                                      | Limite                                                                                                                        |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `sessions.read`, `listTurns`, `children`, `jobs.read` | Consulter la cible ou ses reçus sans réserver le parent ni lancer de tour.                                                                                                                                                             | Une lecture décrit un état passé. Un agent libre peut devenir occupé.                                                         |
| `sessions.requireDelegation(parentId)`                | Le [verrou par hôte](../../packages/sdk/src/sessions/delegation-policy.ts) refuse `startTurn` et `steerTurn` sur ce parent aux plugins de la fenêtre. La dernière portée propriétaire qui se ferme libère le verrou.                   | Les autres fenêtres, les clients externes, les actions de l’interface et le travail déjà lancé restent hors de ce contrôle.   |
| Appels des plugins via `AppServer`                    | L’[adaptateur](../../packages/codex-adapter/src/sessions/delegation-policy.ts) filtre les méthodes connues visant un parent réservé, dont le lancement de revue, l’ajout et le démarrage dans la file, et la définition d’un objectif. | La liste est limitée. Un intercepteur de requêtes de la page ne peut pas annuler de façon fiable une action de l’application. |
| `sessions.requestAgent`                               | En mode ordinaire, envoyer une consigne fixe au parent pour demander un enfant. L’objectif métier reste à part.                                                                                                                        | Le modèle peut refuser, appeler un outil ou modifier des fichiers avant la vérification du reçu.                              |
| `jobs.dispatch` sans option de worktree               | Avant un nouvel envoi, vérifier les identités, le projet, la filiation directe, les états libres et la capacité d’entrée de l’enfant. Adresser le texte à cet enfant.                                                                  | La méthode ne vérifie pas elle-même la protection du parent. Elle ne limite ni les outils ni les écritures de l’enfant.       |
| `jobs.steer`, `jobs.interrupt`                        | Viser le couple enfant et tour du reçu en cours.                                                                                                                                                                                       | Une précision est un nouvel envoi. Un arrêt demandé ne confirme ni la fin du tour ni l’annulation de ses effets.              |
| `ChatNavigation.open`                                 | Afficher un chat local existant après vérification de l’origine, ou de l’écran Nouveau chat, et de la cible.                                                                                                                           | Un changement de vue ne réserve aucun chat et ne donne aucun droit de mutation.                                               |

La réservation laisse accessibles des opérations qui modifient la session, notamment l’archivage, le compactage et les réglages. Un plugin en lecture seule doit s’abstenir de les appeler. Pour afficher les reçus sans les modifier, utiliser `jobs.read`. `jobs.observe` et `jobs.reconcile` peuvent écrire dans le stockage du plugin. Voir [l’ADR 0026](../adr/0026-delegation.md).

### Coordination ordinaire

Après accord sur ce mode, ouvrir `const jobs = yield* openAgentJobs(scope)` puis appeler `yield* jobs.spawnAgent(requestId)`. Une réservation locale ordinaire est compatible avec cette opération. Le SDK utilise `sessions.requestAgent(parentId)`, qui démarre un tour visible et potentiellement facturable. La consigne demande de créer un seul enfant sans recopier le contexte et de lui faire répondre `READY`. Elle interdit aussi de répondre aux notifications des enfants, de les citer ou de les résumer, et demande un tour sans texte. Le modèle du parent conserve l’accès à son contexte et aux outils autorisés.

`AGENT_PROVISION_PROMPT` contient le texte actuel de cette consigne. `PREVIOUS_AGENT_PROVISION_PROMPTS` liste les textes antérieurs. Le SDK et l’hôte les reconnaissent encore dans l’historique pour valider un reçu, sans jamais les envoyer. Le [test du refus](../../packages/sdk/test/agents/agent-refusal.test.ts) protège cette compatibilité.

Le [contrôle de création](../../packages/sdk/src/agents/agent-provision.ts) attend au plus 60 secondes la trace complète du tour exact et la disponibilité des fils. Il exige un tour terminé, la consigne attendue et un unique appel `spawnAgent` réussi du parent vers un destinataire. Une commande supplémentaire invalide la preuve. Ce contrôle ne vérifie ni le texte transmis par le modèle à l’enfant ni sa réponse `READY`. Il intervient après le tour et ne peut ni empêcher ni annuler une action du modèle. Le plugin envoie son objectif métier ensuite, par un appel séparé à `jobs.dispatch`.

### Refus strict et simulation

La vérification initiale d’un plugin strict se fait **avant** `requireDelegation`. Sur l’hôte officiel, conserver le suivi en lecture et afficher le motif de refus. Ne jamais enchaîner sur `requestAgent`, une création ordinaire ou une attribution à un enfant existant pour poursuivre ce parcours.

Le [contrat générique du SDK](../../packages/sdk/src/sessions/session-protection.ts) permet de tester les étapes suivantes avec [un hôte simulé](testing-plugins.md).

1. Exiger `status === "protected"` et `chatId === parentId`. Pour demander un nouvel enfant sans tour du parent, vérifier aussi la présence de `sessions.spawnChild`. Conserver le même identifiant lors d’un changement de vue.
2. Acquérir `sessions.requireDelegation(parentId)` dans une portée Effect couvrant la délégation, puis revérifier la protection. Appeler publiquement `protection` ou `createProtected` sur un parent déjà réservé rend sa réservation stricte, même si le contrôle échoue. Le SDK refuse alors le tour de coordination et `resume` sur le parent. Un contrôle tardif ou remplacé ne vaut pas autorisation.
3. Pour la création directe, `withSessionProtection` exige la même réservation et un contrôle positif juste avant `spawnChild`. Une erreur interdit tout repli sur le tour du parent. Le plugin revérifie le statut avant chaque mutation métier et à la reprise. La fermeture du dernier scope impose une nouvelle réservation pour continuer le parcours strict.

Les résultats d’un double ne démontrent aucune restriction effective dans Codex.

### Reçus et reprise après erreur

`jobs.spawnAgent(requestId)` réserve la clé de création par écriture conditionnelle avant l’envoi. Le reçu ordinaire identifie le parent et le tour. Pour la création directe simulée, il identifie le parent et l’enfant. Une même clé dans le même espace de stockage du plugin, du projet et du chat ne peut pas être réutilisée pour changer de mode. Les primitives `requestAgent`, `spawnChild` et `createProtected` ne réservent pas elles-mêmes cette clé.

Au rejeu, le SDK vérifie le reçu, le projet, le parent racine et la filiation directe, sans bifurcation ni rattachement. Parent et enfant doivent être libres et l’enfant doit accepter une entrée directe. La découverte d’un nouveau fil dans la liste des enfants ne remplace jamais le reçu.

| Résultat                                                                         | Conduite à tenir                                                                                                                                                                          |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `blocked`                                                                        | Garder le suivi disponible et refuser le travail strict. Le champ `reason` explique le refus.                                                                                             |
| `SessionError` avec `invalid`, `incompatible` ou `unavailable`                   | Vérifier les paramètres, la réservation et la cohérence de la réponse. Après une écriture, examiner l’état distant avant toute décision.                                                  |
| `AgentJobError` avec `InvalidInput`, `WrongScope`, `Unavailable` ou `NotRunning` | Vérifier les identifiants, le projet, la filiation et l’état du tour ou de l’enfant. Ne jamais substituer le parent.                                                                      |
| `AgentJobError` avec `SpawnRefused`                                              | Le tour de création encadré a échoué sans destinataire. Une reprise explicite est possible après vérification.                                                                            |
| `AgentJobError` avec `Unconfirmed`                                               | La preuve manque ou l’opération reste incertaine. Une clé réservée sans identifiant confirmé reste bloquée. Conserver cette clé et rechercher le résultat avant toute nouvelle tentative. |
| `StorageError` avec `Conflict` ou `QuotaExceeded`                                | Relire après conflit ou traiter le quota. Un échec de réservation empêche l’envoi. Un échec d’enregistrement de la réponse peut suivre une création effective.                            |

En mode encadré, `yield* jobs.spawnAgent(requestId, { retryRefused: true })` permet une nouvelle demande à la suite d’un refus confirmé. Réservez cette option à une action explicite de l’opérateur. Le SDK relit le tour complet du parent. Il exige une seule demande de coordination, un seul appel de création en échec, aucun destinataire, état d’enfant ou autre activité. Le texte du modèle ne constitue jamais une preuve. La mise à jour conditionnelle du reçu protège contre deux reprises concurrentes. Une réussite connue renvoie le même enfant. Voir les [tests de refus](../../packages/sdk/test/agents/agent-refusal.test.ts).

Si la réponse du tour de coordination se perd, `jobs.spawnAgent` renvoie `Unconfirmed`. Une nouvelle lecture avec la même clé ne renvoie pas la consigne. Changer de clé ou perdre le stockage supprime cette protection contre les doublons.

## Déléguer à un enfant existant

Déclarer `inject: [Sessions, Storage]`. En mode ordinaire, on peut adresser un enfant existant sans lancer de tour sur le parent. `rootAgentScope(sessions, chatId)` vérifie le parent libre. `availableAgents(sessions, scope)` parcourt la liste des enfants adressables et écarte les agents occupés. Cette liste ne garantit aucune isolation des écritures.

```ts
import { openAgentJobs, rootAgentScope, Sessions } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

export const delegate = (parentId: string, childId: string, jobId: string, prompt: string) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const scope = yield* rootAgentScope(sessions, parentId)
    const jobs = yield* openAgentJobs(scope)
    return yield* jobs.dispatch(jobId, childId, prompt)
  })
```

1. Choisir un enfant direct. La session de l’enfant peut différer de celle du parent. Une conversation indépendante, une bifurcation ou un fil rattaché ne convient pas.
2. `dispatch` réserve la tâche par écriture conditionnelle avant envoi. Utiliser une clé par tentative. Un reçu déjà confirmé pour ces identifiants est retourné sans renvoyer le texte, même si le texte a changé. Il ne contient pas la consigne. Un concurrent peut recevoir `Conflict`. L’état `dispatching` après une panne laisse l’effet distant inconnu.
3. `steer` exige le tour enregistré. `interrupt` enregistre `interrupting` puis demande l’arrêt. Sur une notification `turn-completed` du bon enfant, utiliser `jobs.observe(jobId, event.threadId, event.turn)`. À la réouverture, `jobs.reconcile(jobId)` parcourt l’historique paginé via `findSessionTurn` pour retrouver le tour enregistré. Un curseur répété signale un protocole incompatible.
4. Si le tour manque alors que l’enfant est actif, `reconcile` conserve le reçu courant. Même traitement pour un statut transitoire `interrupted` sans `completedAt` si le début est connu ou si l’enfant est actif. Cela couvre un tour démarré dont l’enfant vient de redevenir inactif. Attendre la notification finale ou relire avec un délai borné. Ne jamais renvoyer la consigne pour corriger ce décalage. Voir les [tests de rapprochement](../../packages/sdk/test/agents/agent-jobs.test.ts).
5. Pour une tâche `completed`, `agentResult(sessions, job)` retrouve le contenu complet du tour enregistré. Capturer les [preuves de tour](plugin-api.md) via `openAgentEvidence(scope)` avant que l’enfant disparaisse. Une notification seule ne garantit pas que le tour contienne tous les éléments nécessaires à la décision métier.

### Reprendre un agent déchargé

Par défaut, `availableAgents(sessions, scope)` ne renvoie que les agents prêts à travailler. Avec `{ includeUnloaded: true }` en troisième argument, l’interface peut aussi proposer les enfants persistants à recharger. Un agent déchargé ne peut recevoir de consigne qu’après une reprise confirmée et une nouvelle vérification.

Après redémarrage, un enfant persistant peut apparaître avec `status.type === "notLoaded"` et une capacité d’entrée inconnue. Après une action explicite de l’utilisateur, appeler `yield* jobs.resumeAgent(agentId)` ou `yield* resumeAgent(sessions, scope, agentId)`. L’opération vérifie le projet, le parent libre et la filiation directe avant et après `thread/resume`. Elle ne crée aucun tour et ne relance aucune tâche. Après une réponse incertaine, relire les deux sessions. Cette reprise a été observée sur la copie Desktop après redémarrage, avec retour à `idle` et `canAcceptDirectInput === true`.

### Affecter le dossier d’un enfant

Conserver `openAgentWorktrees(scope)` dans une portée vivante. Avant le travail, `acquire` demande un dossier au loader, utilise `Sessions.bindWorktree` puis vérifie la filiation et le contexte. L’adaptateur envoie une fois `thread/settings/update` et relit le fil avec `thread/read`. Il accepte un bref retard de propagation tant que l’ancien dossier reste le seul observé. Un changement de parent, de session ou un autre dossier bloque l’envoi.

Sur les deux CLI testés, le schéma de `spawn_agent` ne contient aucun paramètre de dossier. Le test affecte donc un dossier temporaire au deuxième enfant avant de lui transmettre le travail. Le parent et son premier enfant gardent leurs dossiers. La création Git est simulée. La valeur de `cwd` ne prouve aucune restriction des droits du parent.

## Preuves

### Contrats hors ligne

Depuis la racine du dépôt, ces suites utilisent des doubles en mémoire et des pages simulées. Elles n’exigent aucun serveur local.

```powershell
bun --no-env-file test ./packages/sdk/test/sessions/session-protection.test.ts ./packages/sdk/test/agents/agent-provision.test.ts ./packages/sdk/test/agents/agent-jobs.test.ts ./packages/sdk/test/agents/agent-evidence.test.ts
bun --no-env-file test ./packages/codex-adapter/test/sessions/protection.test.ts ./packages/codex-adapter/test/sessions/delegation-policy.test.ts ./packages/codex-adapter/test/chat/chat-navigation.test.ts
```

Vérifier séparément le [refus de l’adaptateur officiel](../../packages/codex-adapter/test/sessions/protection.test.ts), le [filtrage local](../../packages/codex-adapter/test/sessions/delegation-policy.test.ts) et la [navigation](../../packages/codex-adapter/test/chat/chat-navigation.test.ts). Les [tests du SDK](../../packages/sdk/test/agents/agent-provision.test.ts) simulent également un hôte compatible pour exercer les reçus, la perte de réponse et le refus de tout tour du parent. Voir [Tester les plugins](testing-plugins.md).

### CLI officiels et fenêtre Desktop

- `bun run test:session-live` lance volontairement le serveur du CLI officiel avec un profil jetable et un fournisseur de modèle simulé sur la boucle locale. Il n’utilise pas d’identifiants personnels. Le [scénario](../../packages/codex-adapter/test/sessions/live/session-live.test.ts) vérifie la coordination ordinaire par un tour du parent, la filiation de deux enfants distincts, le rejeu de la première clé et le routage de la consigne vers le seul enfant choisi. Le refus d’un appel ordinaire à `startTurn` sur le parent réservé est vérifié au niveau du SDK.
- Le test couvre aussi la précision, l’arrêt confirmé, une nouvelle tâche terminée, la lecture de sa réponse, la racine du tour de revue et les compteurs d’utilisation. Le modèle est programmé pour suivre le scénario. Les résultats ne prouvent pas qu’un modèle libre respecterait la consigne de coordination ou s’abstiendrait d’écrire.
- Sous Windows, `bun run test:session-store` répète ce parcours sur une copie temporaire du CLI embarqué par le Store. Il compare les empreintes SHA-256 avant lancement et libère la copie en fin de test. Les deux versions exercées le 12 décembre 2026 sont `0.175.0` en autonome et `0.177.1` dans le Store `26.1209.2770.0`.
- Sur une copie isolée de Desktop `26.1209.22210`, le [client local](../../packages/codex-adapter/src/traffic/live.ts) a permis de lire une conversation, ses tours, son enfant direct et sa descendance. Le SDK a lu les modes de collaboration et l’objectif, préparé le brouillon de plan, démarré puis précisé un tour, manipulé la file et confirmé l’interruption du bon tour. Le parent est resté au repos pendant le travail délégué dans cet essai.
- Le rendu, les ancres et la navigation relèvent de la [qualification du build](compatibility.md). Un test du serveur seul ne les valide pas.
