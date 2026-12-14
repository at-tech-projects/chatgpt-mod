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

- L’adaptateur joint au tour de délégation des consignes par tour (`collaborationMode.settings.developer_instructions`). Elles demandent de ne jamais répondre, citer ou résumer une `subagent_notification` et de terminer le tour sans texte. Ces consignes s’appliquent aussi aux sessions créées avant le changement.
- Le texte fixe `codex_mod_dispatch` rappelle la même règle. L’ancien texte reste reconnu dans l’historique pour les reçus.
- Le mode de collaboration et le modèle du parent sont relus puis rétablis après la délégation, selon la règle actuelle.
- Le plugin n’efface aucun message. Si le modèle écrit malgré tout, rien ne bloque le cycle.

**Tests.** Fixture de l’adaptateur vérifiant les paramètres du tour de délégation. Test de session vérifiant que les consignes par tour sont reçues par le modèle après une reprise. Mesure en réel du nombre de messages visibles de la racine pendant un cycle à quatre tickets.

**Livraison.** Les consignes par tour sont livrées avec le mode `default`, le modèle de coordination et l’effort courant du parent. La sonde montre que l’enfant créé pendant ce tour ne les reçoit pas. Le rétablissement du modèle reste celui de la règle actuelle et suffit, car le modèle du mode suit la mise à jour. Le serveur ne permet pas de lire le mode avant le tour. Un parent en mode `plan` passe donc en mode `default` après une délégation. Le [test du garde](../../../packages/codex-adapter/test/sessions/tool-guard.test.ts) et le [test de session réel](../../../packages/codex-adapter/test/sessions/live/places-live.test.ts) couvrent ces points. La mesure en réel du nombre de messages visibles reste à faire, car elle consomme du quota de modèle.

## C3 · Base des tickets dépendants et intégration

**Garantie.** Un ticket dont les prérequis sont terminés part d’un code qui les contient, sans intervention et sans toucher à la copie principale.

- `Acquire` accepte une liste facultative `bases` de révisions. L’hôte vérifie que chaque révision est un commit du dépôt atteignable depuis une branche `codex-mod/` ou depuis `HEAD`. Il ignore une révision déjà contenue dans la base. Il calcule la fusion par `git merge-tree --write-tree` puis `git commit-tree`, sans extraction ni modification de la copie principale. Un conflit renvoie `Conflict` avec les chemins concernés et ne crée aucune branche.
- Le plugin fournit les révisions revues des prérequis, celles que la revue a approuvées. Un prérequis sans révision revue bloque le départ, comme aujourd’hui.
- Une nouvelle commande **Intégrer** apparaît sur un ticket terminé. Elle avance la branche de départ par `git merge --ff-only` lorsque la copie principale est propre et que cette branche est extraite. Sinon elle explique pourquoi et ne modifie rien. Elle demande une confirmation et ne pousse jamais.
- Le protocole du pont reçoit un champ facultatif. Un hôte plus ancien répond `InvalidRequest`. Le plugin explique alors qu’une fusion manuelle reste nécessaire.

**Tests.** Tests du chargeur sur dépôts temporaires, couvrant un seul prérequis, deux prérequis, un prérequis déjà intégré, un conflit, une révision étrangère et la copie principale sale. Fake du SDK et scénario du plugin avec quatre tickets en losange. Documentation du contrat dans `docs/specs/`.

## C4 · Lecture du découpage

**Garantie.** Un découpage proposé par la racine se retrouve dans la fiche sans recopie.

- La consigne de la racine fixe le format d’une proposition à plusieurs tickets, un tableau `Ticket | Périmètre | Prérequis` avec « Aucun » pour l’absence de prérequis et les titres exacts des lignes précédentes.
- L’import reconnaît aussi les synonymes courants des colonnes et une liste numérotée dont chaque élément porte une ligne « Prérequis ».
- Tout prérequis non résolu reste soumis à la vérification d’une personne.

**Tests.** Tests unitaires de l’import sur les variantes. Scénario du plugin avec la réponse réelle déjà enregistrée et une réponse sous forme de liste.

## C5 · Lancer plusieurs tickets

**Garantie.** Lancer un ticket ne bloque pas le lancement d’un autre ticket prêt.

- Pendant un lancement, **Lancer** reste disponible sur les autres tickets prêts. Les demandes entrent dans une file traitée dans l’ordre, au rythme des places du projet.
- **Lancer les tickets prêts** démarre en une fois tous les tickets dont les prérequis sont satisfaits, dans la limite des **Tâches simultanées**.
- Chaque ticket garde sa propre approbation.

**Tests.** Scénario du plugin avec deux tickets parallèles lancés pendant un lancement en cours et la commande groupée.

## Ordre de livraison

1. C1 et C2, qui touchent l’adaptateur des sessions et le SDK.
2. C3, qui touche le protocole, le chargeur, l’adaptateur des copies de travail, le SDK et le plugin.
3. C4 et C5, qui ne touchent que le plugin et les consignes de la racine.

Chaque livraison met à jour la référence du SDK, le guide du plugin et cette page. `bun run check`, les scénarios de bout en bout et les captures visuelles doivent réussir.

## Recette finale

Sur la copie macOS de développement, avec un dépôt jetable et une base vide, reprendre l’idée du devis de location. Créer les quatre tickets depuis la réponse de la racine, lancer le premier, puis **Lancer les tickets prêts** pour les deux suivants. Le quatrième doit partir d’une base contenant les trois autres. Vérifier qu’aucun accusé de réception n’apparaît dans la conversation, qu’aucun refus de place ne survient, que le compactage est confirmé et que **Intégrer** avance la branche principale du dépôt jetable. La recette consomme du quota de modèle. Ne la lancer qu’avec l’accord de la personne qui possède le compte.
