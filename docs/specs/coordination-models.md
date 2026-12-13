# Déléguer depuis un chat sur un modèle v2

Le chat source conserve son modèle, son titre et ses droits. Depuis ce chat, créez un parent dédié et laissez la première demande de création d’agent démarrer son premier tour. Consultez le motif (`reason`) du [contrôle local](parent-hooks.md).

## Pourquoi une nouvelle racine

Dans le moteur 0.177.1, le schéma v2 de `spawn_agent` impose `task_name` et `message`. Le hook du parent autorise uniquement le message fixe. Même avec un nom de tâche, le serveur interdit `thread/settings/update` et `turn/start` sur un enfant v2. Il ne pourrait donc ni recevoir sa copie de travail ni démarrer la tâche par ce parcours.

Le premier tour d’une racine neuve fixe la version multi-agent. Un changement de modèle ultérieur ne convertit pas une filiation déjà en v2. Si une ancienne racine est dans ce cas, vérifiez ses reçus et ses enfants avant de créer une nouvelle session dédiée. Le catalogue décrit les modèles disponibles et ne révèle pas la version déjà fixée dans un fil.

Ces limites viennent de `core/src/tools/handlers/multi_agents_spec.rs`, `core/src/session/mod.rs` et des contrôles de `thread_input.rs` et `turn_processor.rs` dans `app-server/src/request_processors/`. Les [règles de filiation](../adr/0026-delegation.md) et [d’affectation du worktree](../adr/0027-projets-et-worktrees.md) restent applicables.

## Contrat de l’adaptateur

1. `createGuarded(sourceId)` vérifie la racine locale au repos et consulte `model/list`. L’[adaptateur](../../packages/codex-adapter/src/sessions/coordination-models.ts) parcourt les pages visibles et accepte uniquement `multiAgentVersion === "v1"`. Il privilégie le modèle courant s’il convient, puis le premier modèle v1 du catalogue. Il utilise le champ `model`. Un nom commercial, une version absente ou nulle et un modèle masqué ne suffisent jamais. `createGuardedAt(target)` applique la même sélection au modèle choisi sur l’écran Nouveau chat. Sans modèle, il retient le premier modèle v1.
2. Le [garde](../../packages/codex-adapter/src/sessions/tool-guard.ts) crée la racine avec le modèle source. Les options de session `guardedSessionFlags` empêchent le forçage global de v2 pour ce fil et conservent le hook fixe, la lecture seule et la politique `never`. Lorsque le modèle source est visible et diffère de celui de coordination, `agents.default_subagent_model` le propose à l’enfant dès sa création. Le profil partagé reste intact.
3. Après relecture de la nouvelle racine et confirmation du hook, le garde attend le succès de `thread/name/set` avec **Coordination des agents** ou le titre fourni à `createGuardedAt` avant de rendre l’identifiant à la navigation. Le serveur peut ainsi persister le fil paginé vide avant son ouverture. La source, les enfants et les reprises gardent leur titre. En cas de réponse incertaine, vérifiez la liste des chats avant de recommencer.
4. Sur le parent réservé et vérifié, `requestAgent` relit le catalogue et vérifie le hook avant l’envoi. Le tour en lecture seule reçoit le modèle de coordination et la requête système fixe `codex_mod_dispatch`. Les instructions demandent un seul appel à `spawn_agent`, sans texte technique ni commentaire. Le modèle peut refuser. Le SDK exige toujours le reçu, la filiation directe et `canAcceptDirectInput === true`. Aucun fork, rattachement ou chat indépendant ne remplace l’enfant.
5. Comme `turn/start.model` persiste, l’adaptateur relit le parent à la sortie de l’appel, même si sa réponse est incertaine. Si le modèle temporaire est encore sélectionné, `thread/settings/update` rétablit le choix précédent pour les tours suivants. Un autre choix déjà visible est conservé. Cette lecture et l’écriture ne sont pas atomiques. Pour le travail dans la copie vérifiée, le modèle ou le mode de collaboration explicite prime, sinon le modèle du parent est utilisé.

## Diagnostics et reprise

- Sans v1 visible, ou si le catalogue est illisible ou répète un curseur, `createGuarded` renvoie `blocked` avec l’identifiant source et un motif avant `thread/start`. Depuis Nouveau chat, `createGuardedAt` échoue avec `unavailable`.
- Sur une racine équipée, `protection` et `resumeGuarded` continuent d’indiquer `guarded` si le hook est confirmé. Afficher `reason` même dans cet état. La perte du catalogue empêche le provisionnement avec une `SessionError` avant `turn/start`. Elle ne retire pas le contrôle local et ne donne aucun droit de coordination ordinaire.
- Une erreur de restauration laisse le choix du modèle incertain. Vérifiez le parent, le tour et le reçu avant toute nouvelle demande. `jobs.spawnAgent` peut signaler `Unconfirmed`. Aucun second envoi automatique n’a lieu.

## Modèle de travail après redémarrage

Le moteur peut relire le modèle du dernier tour de coordination malgré le rétablissement du modèle de travail en mémoire. Quand ces modèles diffèrent, l’adaptateur complète le reçu privé `guarded-parent` du parent concerné avec l’identifiant du tour accepté, le modèle de travail et celui réellement utilisé pour la coordination. Il ne conserve ni message ni contenu de tâche.

À la [reprise à froid](../../packages/codex-adapter/src/sessions/guard-recovery.ts), automatique ou explicite, l’adaptateur vérifie le parent, son dossier et le contrôle local. Il lit uniquement le dernier tour complet, qui doit correspondre au reçu et contenir la requête fixe `agent-dispatch` suivie d’une seule création native réussie. Il relit ensuite la racine. Si elle est au repos et utilise encore le modèle de coordination, il rétablit le modèle de travail par `thread/settings/update` sur ce seul parent.

La preuve de création est interprétée par une seule fonction pure, [createdChild](../../packages/shared/src/agent-creation.ts), partagée par la reprise et par `jobs.spawnAgent`. Le tour doit se réduire à une requête reconnue par l’appelant suivie d’un appel `spawnAgent` terminé, émis par le parent, avec un seul identifiant de destinataire non vide et distinct de celui du parent. Le commentaire, le raisonnement et l’activité d’agent sont ignorés pour cette preuve. Une action supplémentaire, un identifiant vide ou plusieurs destinataires, même identiques, rendent la preuve insuffisante et la fonction renvoie `null`. L’appelant vérifie le statut du tour et la complétude de l’historique. Il décide aussi du refus explicite, que toute activité d’agent rend ambigu. La reprise exige la requête fixe `agent-dispatch`. `jobs.spawnAgent` admet aussi les invites historiques. Le [test de la règle partagée](../../packages/shared/test/agent-creation.test.ts) couvre le commentaire et les preuves insuffisantes.

Un autre modèle visible, un tour plus récent ou une preuve incomplète empêche la correction. Les anciens reçus restent utilisables pour restaurer le hook. Pour un parent déjà revenu sur Luna sans reçu de modèle, resélectionnez une fois votre modèle de travail avant la prochaine délégation. Un choix manuel de Luna identique au modèle de coordination sans nouveau tour reste indiscernable dans cet historique.

## Vérification

Les [tests de reprise](../../packages/codex-adapter/test/sessions/guard-recovery.test.ts) vérifient le passage de Luna à Astra après reconstruction de l’adaptateur avec le même stockage simulé, ainsi que les cas où aucun réglage ne doit changer.

Les [tests de contrat](../../packages/codex-adapter/test/sessions/tool-guard.test.ts) simulent notamment un chat sur `gpt-6.3-astra`, la pagination, les refus et un changement concurrent de modèle. Sous Windows, `bun run test:session-store` exerce le [scénario du garde](../../packages/codex-adapter/test/sessions/live/guard.ts) avec le CLI du Store sur profil jetable. Le catalogue `offline` et les réponses du fournisseur sont simulés. Le serveur gère réellement le titre, la filiation, le hook, les réglages, l’archivage et la reprise. La navigation Desktop et le comportement d’un modèle distant relèvent de la vérification E2E.
