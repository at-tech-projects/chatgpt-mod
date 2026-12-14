# Architecture d’Orchestrator

Orchestrator relie un ticket à des tentatives de travail dans des conversations enfants. Pour comprendre pourquoi un ticket avance ou reste bloqué, partir du [contrat V1](v1/index.md), puis suivre la tentative dans les [sept diagrammes de séquence](sequences.md).

| Question                                                                      | Où chercher                                                                             |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Comment passer d’une idée à la validation, y compris si un agent a un doute ? | [Spécification du refinement](refinement.md) et [rapports des agents](agent-reports.md) |
| Qui possède le ticket, le journal et les décisions après redémarrage ?        | [Suivi de plusieurs tickets](multi-ticket.md)                                           |
| Pourquoi un cycle à plusieurs tickets peut-il bloquer, et comment l’éviter ?  | [Limites du cycle à plusieurs tickets](multi-ticket-limits.md)                          |
| Deux agents peuvent-ils travailler sur le même ticket ?                       | [Cadrage parallèle et synthèse](parallel-stages.md)                                     |
| Qui attribue, archive et restitue une copie de travail ?                      | [Séquences d’affectation et de restitution](sequences.md)                               |
| Que démontrent le simulateur et les tests de plateforme ?                     | [Qualification](testing.md)                                                             |
| Quels parcours ont déjà été observés dans Desktop ?                           | [Recettes Windows et macOS](corrections.md)                                             |

## Historique du pilote séquentiel

Le [pilote conservé dans les tests](../../../plugins/orchestrator/test/pilot/entry.tsx) remplaçait le compositeur d’un chat existant. L’opérateur choisissait un enfant direct, pouvait le recharger, puis lui déléguait une tâche dans une action distincte. Le pilote réservait les envois du parent via le SDK. Cette réservation ne régissait pas les autres clients du serveur. Les [tests de régression](../../../plugins/orchestrator/test/pilot/pilot.test.ts) exercent la sélection, la reprise incertaine, deux fenêtres, la pause et la vérification du tour lors d’une précision.

L’[entrée distribuée](../../../plugins/orchestrator/src/index.tsx) conserve aujourd’hui le compositeur natif du chat. Elle monte un raccourci dans la barre de titre, un résumé au-dessus de la saisie, un réglage sur Nouveau chat et une section de paramètres. L’inspecteur et le suivi essaient les onglets, puis les panneaux si le premier service est indisponible. La vue Agent permet de viser un enfant particulier.

## Cible historique de livraison distante

La [bibliothèque du projet](../../adr/0038-bibliotheque-projet.md) conserve les relations et vérifie les prérequis entre tickets. Le projet initial envisageait aussi une PR maintenue pendant les corrections, l’accord de fusion lié au commit et une autorisation de déploiement révocable. Le [scénario de livraison](../../../plugins/orchestrator/test/batch/delivery.test.ts) explore un graphe distinct en mémoire, jusqu’à l’échec d’un contrôle de santé. Dans le [graphe distribué](../../../plugins/orchestrator/src/batch/workflow.ts), la dernière étape est la revue locale. Choisir GitHub Issues comme source autorise des opérations sur les tickets du dépôt indiqué. Cela n’ajoute aucune étape de publication du code.
