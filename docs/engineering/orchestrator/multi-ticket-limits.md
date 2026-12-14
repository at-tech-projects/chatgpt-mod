# Lever les limites du cycle à plusieurs tickets

Spécification de correction du 14 décembre 2026. Elle part de la [recette à plusieurs tickets](testing.md#recette-du-14-décembre-2026--découpage-en-plusieurs-tickets) et d’une sonde du serveur Codex CLI livré avec la copie macOS 26.1209, pilotée par un modèle simulé en boucle locale. La sonde ne consomme aucun quota. Chaque correction indique la garantie attendue, l’endroit où elle vit et le test qui la protège.

## Constats mesurés

| Comportement du moteur    | Mesure                                                                                                                                                                                                                             |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capacité d’une session    | Avec `agents.max_concurrent_threads_per_session = 2`, le troisième `spawn_agent` échoue avec « agent thread limit reached ».                                                                                                       |
| Archiver un enfant        | `thread/archive` réussit mais ne libère aucune place.                                                                                                                                                                              |
| Se désabonner d’un enfant | `thread/unsubscribe` sur l’enfant ne libère aucune place.                                                                                                                                                                          |
| Fermer un enfant          | `close_agent` appelé par le parent libère une place. Le hook actuel du parent refuse cet outil.                                                                                                                                    |
| Recycler la racine        | `thread/unsubscribe` puis `thread/resume` de la racine, dans le même processus, remet le compteur à zéro. Un enfant en plein tour termine normalement.                                                                             |
| Redémarrer                | Un nouveau processus suivi de `thread/resume` remet aussi le compteur à zéro.                                                                                                                                                      |
| Notifications des enfants | Le parent n’est jamais réveillé seul. Les `subagent_notification` en attente entrent dans le tour suivant du parent, c’est-à-dire le tour de délégation. Le modèle y répondait « Bien reçu ».                                      |
| Consignes du parent       | `thread/resume` ne remplace pas les consignes fixées à la création. `turn/start` accepte `collaborationMode.settings.developer_instructions`, qui s’ajoutent aux consignes de création et restent actives pour les tours suivants. |

Côté plugin, la recette a aussi montré qu’un ticket dépendant part de la branche principale du dépôt, sans le code de ses prérequis, que le découpage dépend de la forme du tableau proposé par le modèle et qu’un lancement bloque le bouton **Lancer** des autres tickets.

## C1 · Places d’agents

**Garantie.** Un cycle de plusieurs tickets ne s’arrête jamais faute de place tant que le nombre de **Tâches simultanées** reste sous la capacité de la session.

- La capacité des nouvelles sessions encadrées est de 48 agents. Ce point est livré.
- Le SDK expose `Sessions.recycleGuarded(chatId)`. L’opération exige une racine encadrée au repos, sans tour en cours ni délégation non confirmée. L’adaptateur se désabonne de la racine puis la reprend par le chemin encadré existant, avec les options et le reçu mémorisés. Il revérifie la protection avant de rendre la main. Une protection non confirmée bloque tout travail, comme aujourd’hui.
- Le plugin recycle automatiquement après un refus `SpawnRefused`, puis renouvelle une seule fois la même demande. Il recycle aussi de façon préventive, au repos, quand le nombre d’agents créés depuis le dernier recyclage atteint la capacité moins la concurrence du projet. Le compteur vit dans le journal du chat.
- Un recyclage n’interrompt jamais un enfant. La sonde le montre et le test de session le vérifie.
- Le simulateur modélise la capacité, l’archivage sans effet et la remise à zéro par recyclage.

**Tests.** Test de session opt-in avec le CLI réel et un modèle simulé, couvrant la limite, l’archivage, le recyclage pendant un tour d’enfant et la reprise après redémarrage. Tests du SDK pour les préconditions. Scénario du plugin avec trois tickets et une capacité réduite, sans refus visible.

**Livraison.** Le recyclage est livré avec les précisions suivantes.

- Après `thread/unsubscribe`, la racine reste chargée et au repos. Seule une reprise qui repasse toutes les options de session remet le compteur à zéro. Sans désabonnement, la même reprise ne change rien. Avec une configuration partielle, le hook disparaît. L’adaptateur suit donc un [chemin dédié](../../../packages/codex-adapter/src/sessions/recycle.ts), avec les mêmes options, le même reçu et les mêmes contrôles que la reprise à froid. Il rétablit ensuite le modèle de travail comme après un redémarrage.
- Le SDK exige la réservation confirmée `guarded` et aucune demande d’agent en cours dans la fenêtre. Pendant l’opération, la réservation bloque les envois. Seul le dernier parent encadré de la fenêtre a un reçu. Une autre racine n’est jamais rechargée.
- Le plugin compte les agents créés par son planificateur dans le document `agent-places` du chat. La capacité vient du choix fait à la création depuis le chat d’origine, ou vaut 48. Un refus la corrige avec le compte observé. Le seuil préventif vaut la capacité moins les **Tâches simultanées**, au moins un. Les agents d’investigation du cadrage ne sont pas comptés. Un refus éventuel passe alors par le recyclage après refus.
- Si le recyclage échoue, le ticket affiche un message dédié. Si la nouvelle demande est encore refusée, le message de `SpawnRefused` indique que la session a déjà été rechargée.

Tests livrés. [Test de session réel](../../../packages/codex-adapter/test/sessions/live/places-live.test.ts), [tests de l’adaptateur](../../../packages/codex-adapter/test/sessions/recycle.test.ts), [tests du SDK](../../../packages/sdk/test/sessions/session-recycle.test.ts), [simulateur](../../../packages/sdk/test/codex-simulator.test.ts), [compteur du plugin](../../../plugins/orchestrator/test/batch/places.test.ts) et [scénario à trois tickets](../../../plugins/orchestrator/test/e2e/places.e2e.test.ts).

## C2 · Notifications et consignes à jour

**Garantie.** La conversation d’orchestration ne reçoit pas d’accusé de réception des agents. Les sessions déjà ouvertes reçoivent les nouvelles consignes.

- L’adaptateur joint au tour de délégation des consignes par tour (`collaborationMode.settings.developer_instructions`). Elles demandent de ne jamais répondre, citer ou résumer une `subagent_notification` et de terminer le tour par le seul marqueur ✓. Une réponse vide est exclue, car Anthropic refuse ensuite un bloc de texte blanc dans l’historique. Ces consignes s’appliquent aussi aux sessions créées avant le changement.
- Le texte fixe `codex_mod_dispatch` rappelle la même règle. L’ancien texte reste reconnu dans l’historique pour les reçus.
- Le mode de collaboration et le modèle du parent sont relus puis rétablis après la délégation, selon la règle actuelle.
- Le plugin n’efface aucun message. Si le modèle écrit malgré tout, rien ne bloque le cycle.

**Tests.** Fixture de l’adaptateur vérifiant les paramètres du tour de délégation. Test de session vérifiant que les consignes par tour sont reçues par le modèle après une reprise. Mesure en réel du nombre de messages visibles de la racine pendant un cycle à quatre tickets.

**Livraison.** Les consignes par tour sont livrées avec le mode `default`, le modèle de coordination et l’effort courant du parent. La sonde montre que l’enfant créé pendant ce tour ne les reçoit pas. Le rétablissement du modèle reste celui de la règle actuelle et suffit, car le modèle du mode suit la mise à jour. Le serveur ne permet pas de lire le mode avant le tour. Un parent en mode `plan` passe donc en mode `default` après une délégation. Le [test du garde](../../../packages/codex-adapter/test/sessions/tool-guard.test.ts) et le [test de session réel](../../../packages/codex-adapter/test/sessions/live/places-live.test.ts) couvrent ces points. La mesure en réel du nombre de messages visibles reste à faire, car elle consomme du quota de modèle.

## C3 · Base des tickets dépendants et intégration

**Garantie.** Un ticket dont les prérequis sont terminés part d’un code qui les contient, sans intervention et sans toucher à la copie principale.

- `Acquire` accepte une liste facultative `bases` de 1 à 16 révisions complètes. L’hôte ne la lit qu’à la première acquisition d’une clé. Il vérifie que chaque révision est un commit du dépôt, ignore celles déjà contenues dans la tête de la copie principale et exige que les autres soient atteignables depuis une branche `codex-mod/`. Une révision inconnue ou étrangère renvoie `InvalidRequest`.
- Les révisions sont traitées dans l’ordre lexicographique. Quand la base courante est un ancêtre de la révision, la base avance jusqu’à elle sans nouveau commit. Un ticket à un seul prérequis part donc exactement de sa révision revue. Sinon, `git merge-tree --write-tree` puis `git commit-tree` créent un commit à deux parents, signé `Codex Mod <codex-mod@localhost>` et daté de la plus récente des dates de ses parents. Ce commit est identique pour chaque clé du ticket, missions de cadrage comprises, ce qui préserve le contrôle de la révision de cadrage.
- Un conflit renvoie `Conflict` et ne crée ni branche, ni reçu, ni copie. La réponse ne transmet pas les chemins en conflit, car le contrat d’erreur du pont reste inchangé. Un pilote de fusion configuré dans le dépôt renvoie `PermissionDenied`.
- Le plugin calcule les révisions au départ de chaque étape qui acquiert une copie, avant de créer l’agent. Il reprend pour chaque prérequis, même indirect, la version de l’étape **Revue** dans le journal de la session qui l’a terminé. Un prérequis sans révision revue lisible bloque le départ avec un message dédié.
- La commande **Intégrer** apparaît sur un ticket terminé dont la révision revue est connue. Après confirmation, l’hôte vérifie que la branche du ticket pointe encore sur cette révision, qu’une branche ordinaire est extraite dans la copie principale, que cette copie est propre, fichiers non suivis compris, et que l’avance rapide est possible. Il exécute alors `git merge --ff-only` et relit le résultat. Une révision déjà contenue réussit sans changement. Le journal du ticket conserve la branche et la tête intégrées, puis la fiche affiche **Intégré dans …**. Rien n’est jamais poussé.
- Le protocole du pont reçoit le champ facultatif `bases`, la requête `Integrate` et la réponse `Integrated`. `PROTOCOL_VERSION` reste à 1, comme pour l’ajout des commits bornés. Un hôte plus ancien répond `InvalidRequest` et le plugin explique qu’une mise à jour ou une fusion manuelle est nécessaire. Avec un tel hôte, un ticket à prérequis ne peut pas démarrer, même après une fusion manuelle, puisque le plugin transmet toujours ses bases.

**Tests.** [Tests du chargeur](../../../packages/loader/test/worktrees/bases.test.ts) sur dépôts Git temporaires, couvrant un seul prérequis, deux prérequis, un prérequis déjà intégré, un conflit, une révision étrangère, un pilote de fusion, la copie principale sale, l’avance rapide impossible et la répétition d’une intégration. [Tests du SDK et du double](../../../packages/sdk/test/worktrees/ticket-bases.test.ts). [Scénario du plugin](../../../plugins/orchestrator/test/e2e/prerequisites.e2e.test.ts) avec quatre tickets en losange, un conflit entre prérequis et un hôte ancien. Contrat dans [le départ depuis les prérequis](../../specs/worktree-bases.md).

## C4 · Lecture du découpage

**Garantie.** Un découpage proposé par la racine se retrouve dans la fiche sans recopie.

- La consigne de la racine fixe le format d’une proposition à plusieurs tickets, un tableau `Ticket | Périmètre | Prérequis` avec « Aucun » pour l’absence de prérequis et les titres exacts des lignes précédentes. Elle demande aussi, une fois le découpage final, d’indiquer le bouton **Examiner le découpage** de **Suivi**.
- Tant qu’aucun ticket n’est issu du découpage de la dernière réponse, **Suivi** et le pilotage proposent **Examiner le découpage**, qui ouvre la fiche sur ses résultats. La fiche retient la clé du découpage, une empreinte de ses lignes, dans le champ facultatif `plan` de son état enregistré. La proposition disparaît quand un ticket porte un titre proposé ou que la fiche de même clé a créé des tickets. Une fiche en pause, en cours de découpage ou en attente de vérification n’est jamais remplacée.
- L’import reconnaît aussi les synonymes courants des colonnes, en français et en anglais, et une liste numérotée dont chaque élément porte une ligne « Prérequis ». Seul le premier élément peut l’omettre. Une ligne « Périmètre » facultative fournit la description.
- Un prérequis peut citer un titre, une partie de titre sans ambiguïté ou un numéro de ligne, comme « 2 et 3 » ou « Ticket 1 ».
- Tout prérequis non résolu, ambigu ou qui vise un élément suivant reste soumis à la vérification d’une personne. Deux découpages dans la même réponse n’importent rien.

**Tests.** Les [tests de l’import](../../../plugins/orchestrator/test/refinement/ticket-table.test.ts) couvrent les synonymes, les références par numéro et les variantes de liste. Le [scénario du plugin](../../../plugins/orchestrator/test/e2e/refinement-table.e2e.test.ts) reprend la réponse réelle déjà enregistrée et sa version en liste. C4 est livré. La consigne de format de la racine est livrée avec C2, dans les consignes de création et dans les consignes par tour.

## C5 · Lancer plusieurs tickets

**Garantie.** Lancer un ticket ne bloque pas le lancement d’un autre ticket prêt.

- Pendant un lancement, **Lancer** reste disponible sur les autres tickets prêts. Les demandes entrent dans une file traitée dans l’ordre, au rythme des places du projet. Chaque demande relit les tickets et leur approbation au moment de partir. Le planificateur de lots démarre ensuite ce que les places permettent.
- La file vit dans l’état du suivi (`stateFor` et `controls.ts`). Une demande en attente s’affiche **Lancement prévu après celui en cours…**. Si un lancement échoue, les demandes suivantes sont retirées et le message le dit. Un accès au dépôt refusé n’est ainsi jamais redemandé sans nouveau clic. Accordé, il couvre toute la file.
- **Lancer les tickets prêts** apparaît dans l’onglet **Tickets** du suivi dès que deux tickets peuvent partir dans une session encadrée. Il passe par le même mécanisme que **Préparer un lot** et démarre en une fois tous les tickets dont les prérequis sont satisfaits, dans la limite des **Tâches simultanées**. Les autres attendent une place dans le journal du lot. Les tickets dont d’autres dépendent partent en premier.
- Chaque ticket garde sa propre approbation. Le choix reste modifiable pendant un lancement pour un ticket qui n’y participe pas.

**Tests.** Le [scénario des lancements](../../../plugins/orchestrator/test/e2e/launch-queue.e2e.test.ts) lance deux tickets pendant un lancement en cours, retenu par une demande d’accès sans réponse. Il vérifie l’ordre, l’unique demande d’accès et le retrait de la file après un refus. Il couvre aussi la commande groupée avec deux places, un ticket bloqué et une approbation propre à un ticket. C5 est livré.

## C6 · Fournisseurs non OpenAI

**Constat.** Recette réelle sur la copie de développement avec `anthropic/claude-sonnet-5-5`, servi par le proxy opencodex et déclaré multi-agent v1 dans son catalogue. La discussion de la racine fonctionnait et suivait le format du tableau. Le premier tour de délégation a échoué aussitôt avec « tool result requires a non-empty string call_id ». Le suivi affichait ensuite « Exécution bloquée · Contrôle local absent ou non vérifié » et « Protection de la conversation non confirmée ».

**Cause.** `turn/start.toolOutput` n’a pas de champ `call_id`. Le CLI 0.177.1 envoie donc la sortie `codex_mod_dispatch` avec un `call_id` vide. Le backend ChatGPT l’accepte, la traduction d’opencodex vers Anthropic la refuse. La sonde du CLI montre la suite. Le tour passe à `failed` avec la seule sortie d’outil, et la racine passe en `systemError`. Le SDK classait ce tour en `Unconfirmed`, et non en `SpawnRefused`. Le recyclage n’a donc pas été déclenché. Le blocage venait du contrôle local de l’adaptateur, qui renvoyait `blocked` pour une racine en `systemError`. Ce statut ne disparaît qu’après un tour réussi, que le plugin ne pouvait plus envoyer.

**Livré.**

- Une racine en `systemError` est au repos. Le contrôle local, la reprise, le recyclage et les envois l’acceptent. `sessionAtRest` porte cette règle dans le SDK.
- Seul un appel `spawnAgent` en échec sans destinataire, dans un tour sans erreur, reste `SpawnRefused` et déclenche le recyclage. Un tour terminé sans appel d’outil devient `DispatchFailed`, qu’il soit `failed` ou `completed`. La recette avec Sonnet a montré le second cas, quand le modèle de coordination refuse une demande qu’il prend pour du texte collé. Il ne recycle rien et une nouvelle demande avec la même clé le renouvelle.
- Après un recyclage raté ou `blocked`, le SDK relance un contrôle `protection`. La réservation ne reste plus bloquée tant que l’hôte confirme le contrôle local.
- En mode automatique, l’adaptateur suit le tour de délégation jusqu’au premier élément. S’il échoue avant, il renouvelle une seule fois avec le modèle v1 suivant, puis mémorise ce modèle dans le reçu `guarded-parent`. Le motif de `protection` nomme le modèle retenu. La partie « Livré ensuite » ajoute un renouvellement avec le même modèle avant ce changement.
- Le réglage **Modèle de coordination** du projet propose **Automatique** ou un modèle v1 visible. Un choix explicite ne change jamais de modèle.

**Second constat.** Avec un modèle de coordination explicite, `openai-api/gpt-6-luna` puis `gpt-6.2-sol`, la sortie `codex_mod_dispatch` arrivait au modèle, qui répondait « Le texte collé ici ne déclenche pas la création d’un agent ». Les sources d’opencodex montrent qu’une sortie d’outil au `call_id` vide devient un message utilisateur « [tool output for unknown call] » suivi du texte. Le modèle appliquait donc la consigne de la racine, qui refuse toute demande venue d’un message utilisateur. Pour `gpt-6.2-sol`, le message `<collaboration_mode>` était vide. Les sondes du CLI 0.177.1 montrent qu’en mode `default`, les consignes par tour sont écartées pour les modèles dont le catalogue fournit ses propres messages de mode. Les modèles routés comme `openai-api/gpt-6-luna` ou `anthropic/…` n’en fournissent pas. Le chemin du modèle explicite et le rétablissement n’y étaient pour rien.

**Troisième constat.** Pour une recette entièrement Anthropic, la sortie au `call_id` vide est rejetée. Les sondes montrent que Codex la garde dans l’historique, si bien que chaque requête suivante de la racine est aussi rejetée, tours de l’utilisateur compris. `thread/revert` avec `beforeTurnId` retire le tour refusé et rend la racine utilisable. `turn/start` accepte une entrée vide sans sortie d’outil, et le modèle reçoit alors seulement les consignes du tour.

**Livré ensuite.**

- Chaque tour de délégation porte la demande dans ses consignes, `collaborationMode.settings.developer_instructions`, en mode `plan` avec un jeton aléatoire propre au tour. Ce mode transmet les consignes pour tous les modèles du catalogue. Le hook `PreToolUse` reste inchangé et seul juge de `spawn_agent`.
- Dès que `turn/start` rend la main, `thread/settings/update` remet le mode `default` avec les règles normales, qui déclarent les demandes précédentes closes. Les sondes montrent que la fermeture ne coupe pas le tour en cours, qu’elle persiste après un redémarrage du CLI et qu’un tour utilisateur suivant ne crée rien. Les enfants ne reçoivent ni la demande ni ces règles.
- Les consignes de la racine acceptent une demande venue d’une sortie d’outil nommée `codex_mod_dispatch` ou d’une demande active dans les consignes du tour courant, jamais d’un message utilisateur ou d’une sortie présentée comme texte.
- Après un échec avant tout élément, l’adaptateur retire le tour qui portait la sortie d’outil, renouvelle avec le même modèle sans sortie d’outil, puis, en mode automatique, avec le modèle v1 suivant. Le reçu `guarded-parent` garde le canal (`channel: "instructions"`) et, s’il a changé, le modèle. Le motif de `protection` le signale. Sonnet peut ainsi rester modèle courant en **Automatique**.
- Le SDK reconnaît sur une racine encadrée un tour sans aucune entrée comme la demande, puisqu’il ne lit que le tour rendu par `requestAgent`. `createdChild` reçoit pour cela le paramètre `implicitRequest`. Un tour avec un message utilisateur n’est jamais reconnu ainsi.

**Quatrième constat.** La mémoire du canal suit le parent. Chaque nouvelle session derrière opencodex payait donc un tour refusé, retiré ensuite par `thread/revert`. Les sondes du CLI 0.177.1 montrent que `thread/read` et `thread/start` renvoient le fournisseur du fil dans `modelProvider`. opencodex se branche par `openai_base_url` et garde le nom `openai`, mais `config/read` expose cette adresse. `model/list` ne donne aucun fournisseur par modèle. La variable `OPENAI_BASE_URL` est ignorée par ce CLI, et une entrée `model_providers.openai` l’empêche de démarrer.

**Livré en dernier.**

- Le canal du premier essai est choisi avant l’envoi. Le canal mémorisé du parent passe en premier. Ensuite, seul le fournisseur `openai` sans `openai_base_url` dans la configuration effective du dossier du parent reçoit la sortie d’outil, avec le renouvellement existant. Tout autre fournisseur, une adresse renseignée, un fournisseur absent ou une configuration illisible partent directement par les consignes du tour. Aucun tour n’est refusé et aucun `thread/revert` n’est envoyé.
- Le cas sans signal prend les consignes du tour, qui fonctionnent avec tous les fournisseurs. L’erreur inverse laisserait une sortie refusée dans l’historique.
- Le motif de `protection` applique la même règle et signale le canal des consignes dès la création de la session.
- Le suivi du tour de délégation attend la fin d’un tour encore provisoire, jusqu’à son délai de 20 secondes. Des séries répétées du test réel, avec une trace des lectures, ont montré que le premier tour d’une racine pouvait apparaître `interrupted`, sans fin ni élément, avant son enregistrement. Le suivi y voyait une progression et s’arrêtait sans renouveler la demande. Le SDK classait ensuite le tour en `DispatchFailed`. Une lecture en erreur est aussi traitée comme un tour en cours, puisque le SDK a déjà observé une absence d’historique sur le premier tour.
- Le SDK ajoute le champ facultatif `modelProvider` à `AppServerSchemas.Thread`, donc à `SessionThread`. Le simulateur reçoit `coordination.provider` et `coordination.openaiBaseUrl`.
- Le fournisseur de l’enfant n’intervient pas, puisque seul le parent reçoit la sortie. Un modèle de coordination explicite garde le fournisseur du fil. Un parent dont le fournisseur change est relu à chaque demande. Le détail figure dans [le choix du canal](../../specs/coordination-models.md#choisir-le-canal-de-la-demande).

**Tests.** [Choix du canal selon le fournisseur](../../../packages/codex-adapter/test/sessions/coordination-dispatch.test.ts), [simulateur](../../../packages/sdk/test/sessions/simulated-coordination.test.ts), [scénario du plugin derrière un proxy](../../../plugins/orchestrator/test/e2e/coordination.e2e.test.ts) et [test de session réel](../../../packages/codex-adapter/test/sessions/live/proxy-live.test.ts). Ce dernier lance le CLI avec un fournisseur déclaré, puis avec le fournisseur intégré redirigé par `openai_base_url` comme opencodex. Il vérifie qu’aucune requête de la session ne porte la sortie d’outil et qu’aucun tour n’est refusé dès la première délégation. Le parcours du fournisseur intégré reste vérifié en réel en imposant son canal, car le fournisseur local ne peut être atteint que par `openai_base_url`. Le fournisseur local répond 426 à la tentative WebSocket du fournisseur intégré, qui passe alors aussitôt en HTTP.

**Tests des étapes précédentes.** [Classement des échecs](../../../packages/sdk/test/agents/agent-refusal.test.ts), [nouveau contrôle après recyclage](../../../packages/sdk/test/sessions/session-recycle.test.ts), [renouvellements, retrait, jeton, fermeture et mémorisation dans l’adaptateur](../../../packages/codex-adapter/test/sessions/coordination-dispatch.test.ts), [règle partagée](../../../packages/shared/test/agent-creation.test.ts), [simulateur](../../../packages/sdk/test/sessions/simulated-coordination.test.ts) et [scénarios du plugin](../../../plugins/orchestrator/test/e2e/coordination.e2e.test.ts), dont un modèle Sonnet seul qui refuse la sortie d’outil. Deux tests de session utilisent le vrai CLI et un fournisseur local. Le [premier](../../../packages/codex-adapter/test/sessions/live/coordination-live.test.ts) refuse toute demande pour un modèle. Le [second](../../../packages/codex-adapter/test/sessions/live/proxy-live.test.ts) aplatit la sortie orpheline comme opencodex, ou la rejette pour `anthropic/claude-sonnet-5-5`, avec un modèle programmé qui n’appelle `spawn_agent` que si une demande à jeton figure dans les consignes du tour. Il couvre aussi `gpt-6.2-sol`, dont le catalogue intégré fournit ses messages de mode, et vérifie qu’un tour utilisateur qui cite un ancien jeton ne crée rien.

**Limites.** Derrière opencodex ou un fournisseur déclaré, plus aucun tour n’est refusé. Un proxy placé ailleurs que dans `openai_base_url`, par exemple au niveau du réseau, reste invisible. Sa première demande de chaque parent coûte alors encore un tour refusé, retiré ensuite. `config/read` relit les fichiers sur disque, si bien qu’une adresse modifiée pendant que Codex tourne peut différer de celle du serveur jusqu’au redémarrage. Une adresse `openai_base_url` qui vise le backend officiel compte comme un proxy et perd seulement la sortie d’outil. Le canal de la sortie d’outil n’est plus exercé en réel qu’en l’imposant au test. Sans `thread/revert`, une racine dont la sortie a été rejetée reste inutilisable avec ce fournisseur. Le mode `plan` apparaît brièvement dans les notifications `thread/settings/updated` pendant le tour. Le passage par les consignes du tour suppose que le modèle les suive. Seuls les modèles programmés des tests le démontrent. La recette avec Sonnet reste à refaire sur la copie de développement. Elle consomme du quota.

## C7 · Reprise après une tentative échouée

**Constat.** Lors de la recette Sonnet du 14 décembre, un développeur a créé deux fichiers non suivis puis rendu un rapport précédé d’une phrase. Le plugin l’a rejeté avec « Diff ou révision manquante ». La lecture de ce rapport est corrigée depuis. La tâche est passée en échec avec les fichiers toujours présents. **Reprendre** échouait avec `Worktree · Dirty`, car la libération exige une copie propre. **Demander une correction** ne pouvait pas démarrer de nouvelle tentative, puisque l’ancien agent gardait la copie. Il a fallu déplacer les fichiers à la main.

**Garantie.** Après l’échec d’une tentative avec des modifications sans commit, la tentative suivante du même ticket repart sans intervention et sans perte de travail. Rapport rejeté, question, blocage, arrêt et tour échoué sont couverts.

**Choix.** Deux options ont été évaluées.

- Transmettre la copie sale au nouvel agent. Le nouvel agent retrouverait les fichiers sans commande. Mais l’adaptateur exige une copie propre avant chaque tour en copie, garantie documentée dans [les copies en lecture seule](../../specs/readonly-worktrees.md) et dont dépend le commit de secours. Il faudrait aussi changer le titulaire du bail chez l’hôte. Une réponse à une question, envoyée au même agent, resterait bloquée.
- Faire enregistrer les changements par l’hôte, puis repartir d’une copie propre. Les garanties existantes restent intactes et la même opération sert à la libération comme à la réponse à une question. Le prochain agent doit réappliquer les fichiers lui-même.

La seconde option est retenue. Les fichiers ignorés par Git ne sont jamais supprimés. Leur présence bloque l’opération et le message dit quoi faire.

- L’hôte reçoit la requête `Shelve`, réservée au titulaire du bail. Il enregistre les changements suivis et les fichiers non suivis dans un commit de sauvegarde construit par un index privé, publié sous `refs/codex-mod/saved/<ticket>/<début du commit>`. Il remet ensuite la copie à la tête de sa branche. Le contrat est décrit dans [la mise de côté](../../specs/worktree-shelve.md).
- Le SDK expose `trees.shelve(agentId, key)` pour un agent au repos.
- Avant de libérer la copie d’une tâche terminée, le plugin met de côté ses changements et les note dans le journal du ticket. Il fait de même avant d’envoyer une réponse à un développeur qui a posé une question.
- La consigne du développement suivant donne le commit, la référence, les fichiers et la commande `git diff --binary <base> <commit> | git apply`. La note disparaît dès qu’un développement aboutit à un commit.
- **Reprendre** sur un développement en échec démarre une nouvelle tentative, comme **Demander une correction** sans note. Auparavant, ce bouton répondait « Ce ticket n’est pas en pause ».

**Tests.** [Tests de l’hôte](../../../packages/loader/test/worktrees/shelve.test.ts) sur un dépôt Git temporaire. [Tests du SDK et du double](../../../packages/sdk/test/worktrees/shelve.test.ts). [Scénarios du plugin](../../../plugins/orchestrator/test/e2e/failed-attempt.e2e.test.ts) couvrant un rapport rejeté avec fichiers non suivis puis **Demander une correction**, la même situation puis **Reprendre**, des fichiers ignorés qui bloquent puis la reprise une fois déplacés, et une question suivie d’une réponse au même agent. Chaque parcours aboutit à un commit et à la suite du cycle.

**Limites.** Le prochain agent devait exécuter la commande pour retrouver les fichiers. Les fichiers ignorés et les dépôts imbriqués restaient à déplacer à la main. Si la réponse de l’hôte se perdait après le nettoyage, la sauvegarde restait sous `refs/codex-mod/saved/` sans être mentionnée par la consigne suivante. La section C8 lève ces limites. Un hôte antérieur répond `InvalidRequest` et le message demande un déplacement manuel. Les références de sauvegarde ne sont jamais supprimées automatiquement.

## C8 · Reprise par l’hôte des modifications conservées

**Constat.** Depuis C7, l’hôte met de côté les fichiers d’une tentative échouée, mais la tentative suivante recevait seulement une commande `git diff --binary <base> <sauvegarde> | git apply` à lancer elle-même. La reprise dépendait du modèle. Une revue de la conception a relevé cinq autres défauts.

- Un fichier écrit entre l’instantané et le nettoyage par `reset --hard` et `clean -f -d` était écrasé ou supprimé.
- Après une question, le même agent perdait ses fichiers et devait les réappliquer.
- Le journal ne gardait qu’une sauvegarde, et une réponse perdue la faisait disparaître du suivi. Le délai de 30 secondes de l’adaptateur rendait ce cas probable sur un gros dépôt ou sous Windows.
- La consigne de revue pouvait se lire comme limitée au dernier commit.
- Un simple `npm install` bloquait la mise de côté et la libération, puisque l’hôte refuse les fichiers ignorés.

**Garantie.** Après l’échec d’une tentative avec des modifications sans commit, la personne choisit entre les reprendre, repartir sans elles et les consulter. Si elle choisit de les reprendre, les fichiers sont présents dans la copie de l’agent suivant avant son premier tour, sans aucune action de sa part. Un agent qui pose une question retrouve ses fichiers en place. Aucun fichier n’est supprimé, ignorés compris.

**Choix.** L’hôte avance la branche du ticket jusqu’au commit de sauvegarde au moment où il crée la copie suivante. Si la branche a avancé sans recouvrement, il crée un commit déterministe qui combine les deux. Sinon il refuse avec `Diverged` sans rien changer. Les chemins qu’il refuserait de committer pour l’agent ne sont jamais repris. La décision et les options écartées sont décrites dans l’[ADR 0041](../../adr/0041-reprise-des-modifications-conservees.md) et le contrat dans [la reprise des modifications conservées](../../specs/worktree-restore.md).

Décisions prises avec la personne qui possède le dépôt.

- Les commits de sauvegarde et de reprise entrent dans l’historique du ticket puis, par avance rapide, dans la branche principale. Ils sont signés `Codex Mod` et leur message les décrit.
- Les chemins refusés par `safePaths` (fichiers commençant par un point, `.env`, `node_modules`, clés…) ne sont jamais repris. Ils sont listés comme écartés et restent dans la référence de sauvegarde.
- Aucune référence n’est supprimée automatiquement.

**Livré.**

| Partie     | Contenu                                                                                                                                                                                                                                                                                                                 |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hôte       | `Shelve` nettoie par `git read-tree -m -u` et tient un registre. Une demande répétée renvoie la même sauvegarde. Ajout de `Capabilities`, `Acquire.restore`, `Checkpoint`, `ParkIgnored`, `InspectSaved`, `ListSaved`, `DropSaved` et du code `Diverged`. Import de `core.autocrlf` et `core.eol`                       |
| Adaptateur | Contrôle des nouvelles réponses et délai de 120 secondes pour les opérations longues                                                                                                                                                                                                                                    |
| SDK        | `features`, options d’acquisition, `origin`, `checkpoint`, `parkIgnored`, `inspectSaved`, `savedChanges`, `dropSaved` et l’erreur `Unsupported`. Le double de test modélise le contenu des fichiers                                                                                                                     |
| Plugin     | Journal de toutes les sauvegardes avec leur état, choix à la relance avec valeur par défaut selon la cause, consignes reformulées, verdict comparé à la tête avant reprise, revue sur la plage complète du ticket, fichiers ignorés déplacés et listés, sauvegardes visibles et supprimables dans **Copies de travail** |

Valeur proposée par défaut selon la cause.

| Cause de l’échec                                                  | Choix proposé                                                               |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Rapport refusé, révision absente, tour en erreur, blocage déclaré | Reprendre les modifications                                                 |
| Tour interrompu par la personne dans la conversation de l’agent   | Aucun, le choix est obligatoire                                             |
| Sauvegarde en conflit avec la branche                             | Reprise indisponible. Repartir sans, ou confier la réconciliation à l’agent |
| Limite de corrections atteinte                                    | Pas de relance. Consulter ou supprimer la sauvegarde                        |

**Fichiers ignorés.** Le comportement antérieur a été mesuré sur un vrai dépôt avant tout changement. Un `node_modules` ignoré faisait refuser `Shelve`, `Preflight` et `Release` avec `Dirty`, et seul un déplacement à la main libérait la copie. Le déplacement par l’hôte est retenu, car il ne supprime rien. Chaque entrée ignorée est renommée vers un dossier neuf sous `~/.codex/worktrees/codex-mod-ignored/`, sur le même volume. Un volume différent, un verrou ou un renommage refusé arrête l’opération avec `Dirty`. Les entrées déjà déplacées restent dans le dossier, les autres dans la copie. Le journal du ticket garde le dossier et les entrées, et la fiche les affiche.

**Recette réelle à mener.** Elle consomme du quota de modèle et ne se lance qu’avec l’accord de la personne qui possède le compte. Utiliser la copie macOS de développement avec un profil jetable préparé par `--seed`, le proxy opencodex, un dépôt jetable sans dépendances et une seule tâche simultanée. Aucune interaction avec la fenêtre officielle. Dans une session encadrée, l’agent ne peut pas committer lui-même, donc tout échec avant le rapport laisse ses fichiers sans commit. Pour attendre ce moment sans écrire dans l’index de la copie, surveiller `git --no-optional-locks -C <copie> status --porcelain` jusqu’à au moins deux lignes.

1. **Tour en erreur.** Dès que les fichiers apparaissent, arrêter le proxy et le laisser arrêté jusqu’à l’échec affiché par le suivi. Relancer le proxy, puis **Reprendre** avec **Reprendre les modifications**, proposé par défaut.
2. **Interruption.** Même surveillance, puis interrompre le tour dans la conversation de l’agent. **Arrêter** termine le suivi du ticket et ne permet pas de relancer. Vérifier qu’aucun choix n’est proposé par défaut, puis choisir **Repartir sans**.
3. **Question.** Une spécification qui laisse un point ouvert, l’arrondi par exemple. Ce déclencheur dépend du modèle.

Après chaque déclencheur, vérifier les points suivants.

- `git log --oneline codex-mod/<branche>` montre la sauvegarde, ou le commit de reprise, puis le commit de la tentative suivante.
- `git for-each-ref refs/codex-mod/saved` liste les sauvegardes attendues, et la fiche les affiche avec leur état.
- Le premier tour de la tentative suivante ne contient aucune commande de récupération. `git diff --stat <sauvegarde> <révision finale>` mesure ce que le modèle a gardé ou réécrit.
- Après **Repartir sans**, la copie suivante ne contient pas les fichiers et le modèle ne les cherche pas dans les références.
- Après la question, le même agent continue sans perdre ses fichiers.
- La consigne de revue cite la plage complète du ticket.
- **Intégrer** avance la branche principale du dépôt jetable.
- Avec un `npm install` dans la copie, `node_modules` est déplacé sous `~/.codex/worktrees/codex-mod-ignored/` et la fiche l’indique.

Terminer par `stop`, puis `prune` en aperçu seulement.

**Limites.** Un travail déjà repris ne s’annule pas d’un clic. Les dossiers vides sont perdus, car Git ne les suit pas. **Arrêter** termine le suivi du ticket. Ses sauvegardes restent consultables et supprimables dans **Copies de travail**, sans relance possible. Les fichiers ignorés déplacés ne sont jamais remis dans une copie. Un hôte antérieur répond `Unsupported` et la consigne revient à la commande, dans une forme sûre sous Windows. Le comportement sous Windows est couvert par des tests réservés à la CI Windows. Seule une recette réelle mesure la réaction d’un vrai modèle aux fichiers repris.

## Ordre de livraison

1. C1 et C2, qui touchent l’adaptateur des sessions et le SDK.
2. C3, qui touche le protocole, le chargeur, l’adaptateur des copies de travail, le SDK et le plugin.
3. C4 et C5, qui ne touchent que le plugin et les consignes de la racine.

Chaque livraison met à jour la référence du SDK, le guide du plugin et cette page. `bun run check`, les scénarios de bout en bout et les captures visuelles doivent réussir.

## Recette finale

Sur la copie macOS de développement, avec un dépôt jetable et une base vide, reprendre l’idée du devis de location. Créer les quatre tickets depuis la réponse de la racine, lancer le premier, puis **Lancer les tickets prêts** pour les deux suivants. Le quatrième doit partir d’une base contenant les trois autres. Vérifier qu’aucun accusé de réception n’apparaît dans la conversation, qu’aucun refus de place ne survient, que le compactage est confirmé et que **Intégrer** avance la branche principale du dépôt jetable. La recette consomme du quota de modèle. Ne la lancer qu’avec l’accord de la personne qui possède le compte.

## État au 14 décembre 2026

C1 à C5 sont livrés et protégés par les tests cités. C7 et C8 sont livrés et couverts par les tests de l’hôte sur dépôt réel, les tests du SDK et les scénarios du simulateur. Les tests réservés à Windows de C8 tournent sur la CI `windows-latest`. `bun run check`, les scénarios de bout en bout, les captures visuelles et le test de session avec le vrai CLI réussissent. La [recette du 14 décembre 2026 avec un profil neuf](testing.md) a validé C6 et C8 avec Sonnet dans la copie de développement. Elle a révélé qu’un tour que le fournisseur fait échouer laisse l’enfant en `systemError`, ce que la mise de côté et l’archivage refusaient. Ce cas est corrigé et couvert par un scénario. La réaction de la fenêtre au rechargement de la racine reste à observer.
