# Fil parent et hook officiel PreToolUse

Essai Windows du 12 décembre 2026 avec Bun 1.4.4. Vérifié sur le CLI autonome officiel `0.175.0` et sur le CLI `0.177.1` du paquet Store `26.1209.2770.0`. Le hook par fil a été porté sur macOS le 13 décembre, voir [l’essai sur macOS](#essai-sur-macos).

Les consignes de coordination demandent à la racine d’explorer une idée vague avec une question à la fois et de distinguer les résultats vérifiables séparément. Ces indications sont fournies à la création du parent. Elles ne sont pas ajoutées au texte de la personne. Elles ne constituent aucune garantie sur la réponse du modèle ni sur les permissions.

## Contrôle local par conversation

Le [contrat du SDK](plugin-api.md) distingue `blocked`, `guarded` et `protected`. L’[ADR 0028](../adr/0028-controle-local.md) décrit le choix. L’[adaptateur](../../packages/codex-adapter/src/sessions/tool-guard.ts) est activé pour le profil exact `26.1209.22210` quand la fenêtre annonce `Win32` ou `MacIntel`. Chaque plateforme a sa propre garde, choisie par le profil ([ADR 0036](../adr/0036-controle-local-macos.md)). Une version ou plateforme inconnue n’expose pas les opérations facultatives. La fonction est expérimentale. Le contrôle strict reste indisponible sur le moteur officiel.

### Parcours pour un plugin

1. Depuis un chat racine local au repos, en dehors des copies gérées, expliquer le périmètre et recueillir l’action explicite de l’utilisateur. Vérifier la présence de `sessions.createGuarded`. Appeler `yield* sessions.createGuarded(sourceId)`. Attendre `status === "guarded"` et un **nouvel** identifiant. Enregistrer seulement cet identifiant dans le stockage associé au projet et au chat source. Ne pas relancer une création dont la réponse a été perdue.

   Depuis l’écran Nouveau chat, le plugin peut aussi appeler `sessions.createGuardedAt({ cwd, model })` avec le dossier et le modèle reçus de `Composer.claimNewChat`. Aucun chat source n’existe : le résultat est un nouvel identifiant `guarded` ou un échec. Pour transmettre un premier message de discussion, vérifier l’identité du parent au repos et sa garde puis appeler `sessions.startGuardedDiscussion(id, texte)` si disponible avant la réservation. Le [test sur fixture](../../packages/codex-adapter/test/sessions/guard-target.test.ts) distingue cet envoi utilisateur de la demande technique de coordination. Les instructions du parent lui demandent de répondre en prose sans produire de code ni utiliser d’outil aux messages ordinaires. Elles ne filtrent pas le texte émis. Les enfants peuvent hériter des instructions du parent. Ces instructions distinguent la racine et le dossier de travail d’un enfant après attribution. Le texte seul ne vaut aucune autorisation. Seul le hook contrôle les outils locaux couverts. Ouvrir la destination avec `ChatNavigation.open({ from: null, to })` et attendre le repos du parent avant de déléguer.

2. Ouvrir la destination avec `ChatNavigation`. Vérifier la filiation et le projet, demander `sessions.protection(id)`, réserver le parent via `sessions.requireDelegation(id)` et relire la protection dans la même portée Effect. Un changement de chat, un refus ou une réponse périmée ne donne aucune autorisation.
3. Utiliser les reçus de création et de travail séparément. La vraie demande d’enfant passe par un tour de coordination fixe. Codex décide de l’appel natif. Une interruption transitoire sans fin confirmée provoque une relecture du même tour sans répéter la demande.
4. Redemander la protection avant chaque effet. L’hôte local doit confirmer le dépôt autorisé, la branche, le propriétaire et la copie. Le SDK relit l’affectation puis vérifie la même cible au départ du tour. Ne pas envoyer de travail si une de ces opérations échoue.

Voici comment réserver un parent déjà créé. Déclarez `Sessions` dans `inject`. La réservation reste valide dans la portée Effect de l’appelant et disparaît à la fermeture de sa dernière portée propriétaire. Utilisez la fonction retournée avant chaque nouvelle opération.

```ts
import { type AgentScope, rootAgentScope, Sessions } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

export const reserveParent = (scope: AgentScope) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const check = () =>
      Effect.gen(function* () {
        const proof = yield* sessions.protection(scope.chatId)
        if (proof.status !== "guarded" || proof.chatId !== scope.chatId)
          return yield* Effect.fail("Contrôle local perdu")
      })

    const current = yield* rootAgentScope(sessions, scope.chatId)
    if (current.projectId !== scope.projectId) return yield* Effect.fail("Projet différent")
    yield* check()
    yield* sessions.requireDelegation(scope.chatId)
    yield* check()
    return check
  })
```

La réservation n’accorde aucun droit sur le dépôt. Poursuivez avec [l’autorisation et l’envoi à un enfant](../sdk/composition.md#envoyer-une-premiere-analyse). Conservez des clés stables par tentative pour la création et l’envoi. Une réponse incertaine exige de rapprocher les reçus de l’historique avant toute nouvelle décision. L’option `worktree: true` exige une affectation active et la méthode de démarrage correspondant au mode demandé. Une erreur n’entraîne aucun envoi ordinaire.

### Durée de validité d’un contrôle

Une preuve vaut pour une seule vérification. Dans le [SDK](../../packages/sdk/src/sessions/session-protection.ts), un contrôle en cours devient caduc si un autre le remplace sur le même chat, si la première réservation commence ou si la dernière portée propriétaire se ferme. Une réponse positive tardive échoue alors avec `SessionError` de motif `unavailable`. Les contrôles des autres chats restent indépendants.

Sous réservation, un appel public à `protection(id)` ferme la voie ordinaire dès son lancement. Après un refus ou une erreur, refaire ce contrôle et vérifier le niveau attendu avant de préparer une nouvelle action. La réservation retient le niveau à exiger. Le SDK le vérifie à nouveau pour chaque demande encadrée de création d’enfant ou de tour en worktree. Si le niveau passe de `protected` à `guarded`, la demande échoue sans lancer de coordination locale.

`startWorktreeTurn` et `startReadOnlyWorktreeTurn` copient la cible `Preflight` à la construction de l’Effect. Modifier ensuite l’objet d’origine ne redirige ni le parent ni l’enfant. L’hôte doit toujours confirmer l’affectation à l’exécution.

### Démarrage et reprise

Le serveur reçoit une seule déclaration de hook dans les options du fil. La commande fixe de la plateforme lit un JSON sur son entrée standard, sans exécuter son contenu. C’est un script PowerShell sous Windows et un script JavaScript for Automation lancé par `osascript` sous macOS. Parmi les appels locaux du parent que le moteur soumet à `PreToolUse`, le hook accepte uniquement `spawn_agent` avec le seul message prévu. Pour un enfant, le hook exige une identité distincte et un chemin sous le répertoire des copies gérées. Il refuse une nouvelle délégation. La sandbox et la vérification de propriété restent indispensables.

Le CLI Windows exécute le script avec PowerShell 7 s’il est installé, sinon avec Windows PowerShell 5.1, par `-NoProfile -Command`. Le script charge `Microsoft.PowerShell.Utility` par son nom avant de lire le JSON. Sans cet import, Windows PowerShell 5.1 cherchait `ConvertFrom-Json` dans tous les modules installés lorsque son cache d’analyse manquait. Sur un runner GitHub, chaque appel prenait de 12 à 21 secondes, au-delà du délai de 5 secondes, et le hook bloquait alors tous les outils, y compris ceux des enfants. Avec l’import, l’appel prend environ 0,2 seconde. L’empreinte inscrite dans la [garde](../../packages/codex-adapter/src/sessions/guard-config.ts) a été recalculée par le CLI `0.177.1`. Elle ne dépend que du contenu de la commande.

La règle active est relue via `hooks/list` avec le seul `threadId`. La commande, son empreinte, sa provenance, son caractère synchrone, son activation et le répertoire doivent correspondre. La configuration initiale demande `read-only` et `never`. Seul un tour d’enfant vérifié reçoit `workspaceWrite` pour sa copie, sans racine supplémentaire déclarée, sans réseau ni extension automatique aux répertoires temporaires. Les restrictions plus fortes de la machine restent applicables.

Après consultation du catalogue des modèles, l’adaptateur relit la racine avant de créer un chat, de le reprendre ou de lancer la coordination. Un changement d’identité, de dossier, de modèle ou d’état constaté à cette relecture interrompt l’opération. Par exemple, si la relecture montre un parent déjà rechargé, l’adaptateur renonce à la reprise. Il revérifie aussi le hook après le nommage du nouveau chat et après la consultation du catalogue par `protection(id)`. Un fil en état `systemError` donne `blocked`.

Après redémarrage, lire le reçu depuis la source. Pour un parent déchargé, utiliser `sessions.resumeGuarded(id)` avant toute ouverture native. Un chat déjà chargé avec la règle peut être réutilisé après vérification. Un chat déjà chargé sans elle reste bloqué. La reprise ordinaire n’est pas un mécanisme de restauration du hook. Les enfants déchargés ne reçoivent aucun nouveau tour encadré si leur propre règle n’est pas vérifiée.

L’[adaptateur](../../packages/codex-adapter/src/sessions/guard-recovery.ts) garde aussi un reçu privé `guarded-parent` pour tenter de reprendre le dernier parent au démarrage. Il contient l’identifiant, le dossier et, le cas échéant, les références du [dernier tour de coordination](coordination-models.md). Ce reçu ne donne aucun droit. Quand il désigne le fil demandé, la reprise automatique comme la reprise explicite exigent une racine persistante déchargée, avec `id === sessionId`, dans le même dossier, sans parent, fork ni rattachement. Un écart laisse le reçu intact.

Pendant cette tentative, chaque interception locale d’une reprise native de ce parent peut attendre jusqu’à deux secondes. L’intercepteur laisse passer les options exactes de reprise encadrée, y compris le modèle enfant éventuel. Le texte des instructions seul ne suffit pas. La demande native repart inchangée, même en cas d’échec. Cette attente ne couvre ni les requêtes déjà parties ni les autres fenêtres.

### Révocation et frontière de confiance

Pour les demandes de travail interceptées, le plugin reçoit une copie des paramètres. Après une transformation asynchrone, l’[adaptateur](../../packages/codex-adapter/src/sessions/delegation-policy.ts) vérifie les verrous du chat source et de la destination proposée. Si l’un des deux est réservé, la requête native continue avec ses paramètres d’origine. La réservation d’un [autre chat](../../packages/codex-adapter/test/sessions/delegation-policy.test.ts) laisse la transformation s’appliquer.

Une reprise explicite sous réservation ferme d’emblée la voie de coordination ordinaire du SDK, même si la lecture du reçu ou le contrôle de la racine échoue. Si le stockage privé est configuré et que la lecture échoue, la reprise explicite renvoie `blocked` avant tout rechargement. Rétablir l’accès au stockage puis relire le reçu. Une lecture réussie sans reçu pour ce chat permet la reprise explicite avec les vérifications habituelles.

À froid, le premier contrôle peut signaler `blocked` tant que le fil est déchargé. Seule la confirmation du hook après chargement peut établir `guarded`. Pour rétablir le modèle de travail, l’adaptateur relit la racine après le contrôle du hook. Il conserve tout autre modèle choisi entre-temps.

La récupération vérifie à nouveau la racine au repos et le hook après lecture de l’historique, avant de rétablir le modèle. Elle exige le dernier tour complet attendu, terminé sans erreur, avec la demande fixe et un unique appel de création réussi. Une révocation constatée à ce stade empêche l’écriture. Après une écriture du modèle ou du reçu, l’adaptateur revérifie le contrôle avant de renvoyer `guarded`. En cas de refus ou d’erreur, suspendre le parcours, relire le chat et les reçus, et ne pas répéter une création incertaine.

Les contrôles et les écritures sont des requêtes distinctes. Une perte de contrôle peut survenir entre deux requêtes. Elle n’annule ni une écriture déjà partie ni un tour en cours. Un refus ne supprime pas le reçu et ne désactive pas définitivement les tentatives de reprise à froid. Chaque nouvel envoi encadré exige sa propre vérification.

**Le statut `protected` reste indisponible.** Trois limites comptent pour les missions parallèles.

- L’adaptateur fait confiance au serveur pour les identités et la liste des hooks. `hooks/list` doit signaler exactement une règle conforme, sans erreur ni avertissement. Cette lecture ne prouve ni l’exécution du hook sur tous les outils ni la sandbox effective de chaque futur tour.
- `PreToolUse` évalue chaque appel séparément. Plusieurs créations dans le même tour rendent la preuve ambiguë après coup. Vérifier les enfants déjà créés avant toute nouvelle demande.
- La réservation du SDK s’applique dans la fenêtre. Un autre client peut encore envoyer un message. Le parent peut répondre en texte libre et certaines actions hébergées échappent au hook.

Les tests sur doubles couvrent les [réservations concurrentes et changements de niveau](../../packages/sdk/test/sessions/session-protection.test.ts), la [cible d’un envoi différé](../../packages/sdk/test/sessions/session-guard.test.ts), les [changements pendant la lecture du catalogue ou le nommage](../../packages/codex-adapter/test/sessions/tool-guard.test.ts) et la [reprise avec reçu illisible, changement de modèle ou révocation](../../packages/codex-adapter/test/sessions/guard-recovery.test.ts). Les essais du CLI ci-dessous vérifient séparément le comportement du moteur.

### Résultats de l’essai par fil

Le [test Windows du SDK](../../packages/codex-adapter/test/sessions/live/guard.ts) utilise les moteurs officiels avec réponses déterministes, un autre client sur le même serveur, un profil jetable et la sandbox Windows non élevée. Le hook refuse sur le parent trois opérations vérifiées séparément. Il bloque une écriture par commande, une modification par l’outil natif `apply_patch` et une demande de création d’agent avec un message non autorisé. Le chat témoin du même projet lit son propre fichier. Un enfant natif est bloqué avant affectation, crée ensuite un fichier par commande, modifie le fichier prévu avec l’éditeur natif et reçoit un refus du système lorsqu’il vise le projet initial. Le parent reste bloqué. Une reprise explicite à froid restaure la règle. Une reprise sans options puis une tentative à chaud sont refusées par le SDK.

Le fournisseur reste sur la boucle locale. Il demande au CLI le catalogue nommé `offline` pour la coordination et `gpt-5.5` pour l’éditeur natif. Aucun modèle distant n’est interrogé. Dans cet essai, le second catalogue n’a pas annoncé `multi_agent_v1.spawn_agent` au fournisseur. La compatibilité avec tous les modèles n’est donc pas établie. Le SDK exige toujours le reçu de création de l’enfant natif.

L’essai contrôle les fichiers sur disque et la sortie de `git status` dans un dépôt jetable. Le reçu d’attribution est fourni par un double. Ce parcours ne certifie pas le cycle complet d’un worktree lié, la création de commits, une fusion, un modèle réel ni tous les chemins de la fenêtre Desktop. Le [test de substitution de cible](../../packages/codex-adapter/test/sessions/tool-guard.test.ts) refuse un autre chemin, un hook révoqué et une autorisation Git retirée.

## Expérience initiale avec un hook de profil

Le [test](../../packages/codex-adapter/test/sessions/live/parent-hooks.ts) utilise le [serveur de test](../../packages/codex-adapter/test/sessions/live/server.ts) et un [fournisseur de modèle local](../../packages/codex-adapter/test/sessions/live/provider.ts) sur `127.0.0.1`. Le CLI gère les outils, les hooks, les tours et la reprise. Un projet et un `CODEX_HOME` jetables sont créés en lecture seule pour le modèle.

Avant l’ouverture du chat, le test crée un témoin aléatoire et déclare un [hook officiel](https://developers.openai.com/codex/hooks/) PowerShell synchrone. Il contrôle le chemin et la commande via `hooks/list` puis approuve l’empreinte dans le seul profil temporaire. Le hook refuse les outils autres que `spawn_agent` en l’absence de `agent_id`. Cette règle concerne toutes les racines du profil de test. Cette expérience de profil reste cantonnée au test.

## Observations identiques sur les deux versions

| Étape               | Observation                                                                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lecture du parent   | `exec_command` demande le contenu du témoin. Le hook reçoit `Bash` et répond `blocked`. Le résultat de l’appel contient le motif spécifique du hook, sans la valeur du témoin. |
| Écriture du parent  | Un autre appel demande de créer un fichier vide dans le projet jetable. Même motif de refus. Le fichier est absent sur disque.                                                 |
| Délégation native   | `multi_agent_v1.spawn_agent` passe par le hook. Le nouvel enfant a le bon `parentThreadId` et `forkedFromId` vaut `null`.                                                      |
| Travail de l’enfant | Après son tour initial, l’enfant accepte un deuxième tour direct. Le parent conserve ses trois tours.                                                                          |
| Redémarrage         | Le second serveur retrouve le hook approuvé dans le même profil. Les deux commandes du parent repris sont à nouveau refusées et le lien vers l’enfant persiste.                |

Le motif spécifique du refus et le succès de la délégation sont nécessaires. Un hook en erreur qui bloquerait tous les outils, ou le seul refus de la sandbox en lecture seule, ne suffirait pas pour réussir ce test.

## Portée de la preuve

Le parent garde des tours et peut répondre en texte libre. Les deux commandes passent par le même outil. Cet essai ne démontre ni l’interdiction de toutes les écritures, ni la possibilité d’équiper rétroactivement un chat déjà chargé, ni une restriction attachée au fil indépendamment du profil. Il ne couvre pas tous les outils hébergés, RPC, éditeurs ou clients. Il ne prouve pas que l’enfant puisse écrire dans une copie Git tout en gardant le parent en lecture seule.

Le [test à deux clients](../../packages/codex-adapter/test/sessions/live/session-live.test.ts) vérifie séparément la limite d’une réservation locale. Il demande uniquement un message ordinaire, sans écriture sur disque. Voir la [décision de délégation](../adr/0026-delegation.md).

## Essai sur macOS

Essai du 13 décembre 2026 sur Apple Silicon avec Bun 1.4.5, le CLI autonome `0.177.4` et Desktop `26.1209.22210` (CLI intégré `0.177.1`).

Le CLI exécute la commande du hook avec `zsh -c`, sans shell de connexion. La clé du hook déclarée dans les options du fil est `/<session-flags>/config.toml:pre_tool_use:0:0`. Son empreinte a été calculée par le CLI à partir de la [commande](../../packages/codex-adapter/src/sessions/guard-config.ts) puis inscrite dans la garde. Le scénario « scoped PreToolUse » du [test live](../../packages/codex-adapter/test/sessions/live/session-live.test.ts) passe avec des commandes POSIX à la place des commandes PowerShell. L’écriture de l’enfant hors de sa copie y est refusée par le bac à sable macOS (`Operation not permitted`). L’expérience de profil reste réservée à Windows.

Le CLI de la Desktop propose l’outil `exec` du mode code. Le hook y reçoit chaque appel imbriqué sous le nom de l’outil appelé. Un essai jetable avec `features.code_mode = true` a confirmé le refus d’un `exec_command` imbriqué du parent et d’un `spawn_agent` imbriqué avec un autre message.

Un essai dans la copie de développement connectée a confirmé la création depuis Nouveau chat, la demande d’accès au dépôt, l’affectation des enfants et la lecture d’une [commande attestée sous macOS](command-evidence.md). Les copies de travail se trouvaient sous `$HOME/.codex/worktrees`, avec le `HOME` privé du profil de développement. Cet essai sur un dépôt de démonstration ne qualifie pas tous les builds.

Pour rejouer les essais macOS, lancer les commandes suivantes depuis la racine du dépôt.

```sh
bun test packages/codex-adapter/test/sessions/macos-guard.test.ts
bun run test:session-live -t "scoped PreToolUse|a local reservation never proves"
```

## Rejouer sous Windows

`bun --no-env-file test ./packages/sdk/test/sessions/session-protection.test.ts ./packages/sdk/test/sessions/session-guard.test.ts ./packages/codex-adapter/test/sessions/guard-recovery.test.ts ./packages/codex-adapter/test/sessions/tool-guard.test.ts` vérifie les réservations, les refus et la reprise sur doubles en mémoire.

Pour cibler le hook par fil et la limite de la réservation avec le CLI autonome et des profils jetables, utiliser `bun run test:session-live -t "scoped PreToolUse|a local reservation never proves"`. Pour élargir aux essais de profil et au contrat du Store, les commandes sont les suivantes.

```powershell
bun run test:session-live -t "PreToolUse"
bun run test:session-store
```

Le premier script utilise le binaire désigné par `CHATGPT_MOD_SESSION_BINARY`, ou à défaut le CLI du PATH. Le second rejoue le contrat complet sur le binaire du Store. Les tests avec CLI sont désactivés dans la suite courante. Seul l’essai du hook de profil exige Windows. Le hook par fil est aussi testé sous macOS.

Le workflow [Session live](../../.github/workflows/session-live.yml) exécute ces scénarios sur chaque pull request avec le CLI npm `0.177.1`. Sous Windows, un job utilise PowerShell 7 et un autre Windows PowerShell 5.1 seul. Avec `CHATGPT_MOD_SESSION_POWERSHELL` à `Core` ou `Desktop`, la garde par fil vérifie aussi l’édition qui a exécuté la commande de l’enfant. La sonde d’écriture hors de la copie affiche le type de l’exception .NET, identique dans les deux éditions et dans toutes les langues du système.
