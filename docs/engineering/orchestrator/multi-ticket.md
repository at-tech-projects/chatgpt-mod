# Suivre plusieurs tickets dans une conversation

La proposition du 12 décembre 2026 séparait la saisie native, l’inspecteur et le suivi global. Cette page décrit ce que la V1 en a retenu. Un lot est une sélection de tickets à lancer ensemble. Chacun garde sa propre validation et sa propre fin.

## Identités et persistance

| Donnée                                      | Portée et règle de reprise                                                                                                                                                                                      |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source, concurrence, nombre de spécialistes | Les [préférences](../../../plugins/orchestrator/src/tracking/preferences.ts) appartiennent au projet. SQLite, trois places et un cadrage simple sont les valeurs initiales. L’écriture compare la révision lue. |
| Ticket                                      | La source conserve le titre, le corps, l’état et la version. Changer de source ne copie rien. Pour GitHub, le dépôt fait partie de l’identité de la source.                                                     |
| Exécution                                   | Le [journal](../../../plugins/orchestrator/src/batch/store.ts) est ouvert pour le projet et le chat. Il distingue les enregistrements par source et ticket et restaure leur graphe à partir des événements.     |
| Tentative                                   | La clé du travail associe exécution, tâche et numéro de tentative. Les reçus permettent de rapprocher l’enfant et le tour. Une réponse tardive ne vaut pas preuve pour une nouvelle tentative.                  |

## Distribuer trois places entre dix tickets

Le [planificateur](../../../plugins/orchestrator/src/batch/schedule.ts) examine les graphes du journal, compte les affectations en cours, puis cherche une tâche prête parmi les travaux de la source courante sans problème signalé. Dix tickets et trois places n’entraînent pas dix créations. Une tâche en attente de décision humaine ne consomme plus de place. Une tâche déjà affectée compte encore pendant une pause ou un arrêt non confirmé. Le réglage du projet va de 1 à 12. Un refus du moteur reste possible même quand il reste une place.

Avant un départ, le planificateur estime l’espace nécessaire aux preuves. Quand le stockage fournit sa mesure d’occupation, il exige 64 Kio par affectation, nouvelle affectation comprise, plus 32 Kio de marge. Deux chats peuvent consommer en même temps le quota du plugin. Cette estimation ne réserve aucun octet. Les [tests de lots](../../../plugins/orchestrator/test/batch/batch.test.ts) couvrent le quota insuffisant, les dix tickets, le tour en pause et l’arrêt en attente.

## Modifier, interrompre ou reprendre

- Avant une affectation, le [contrôle de version](../../../plugins/orchestrator/src/tracking/ticket-check.ts) lit les tickets par identifiant, exige qu’ils soient ouverts et compare leurs versions. Il vérifie la révision des préférences avant et après cette lecture. Le planificateur répète ce contrôle après la création de l’enfant, avant de lui attribuer une copie.
- Une approbation porte sur la version de spécification de la tentative affichée. Si une deuxième fenêtre a déjà modifié le suivi, le premier clic devenu périmé ne débloque pas le développement.
- La pause empêche de nouveaux départs pour le ticket. L’arrêt vise ses tours affectés et attend leur confirmation. Quand la source devient inaccessible, le journal permet encore de retrouver ces affectations. Une ligne de secours pour un ticket absent de la liste ne fournit pas de version modifiable.
- Un changement de source est refusé si le suivi du projet connaît des affectations actives ou une opération en cours. Le [scénario à plusieurs fenêtres](../../../plugins/orchestrator/test/e2e/parallel.e2e.test.ts) vérifie aussi la fermeture d’un ticket hors de la première page et la reprise hors ligne.

## Ce que voit le parent

Le [résumé local](../../../plugins/orchestrator/src/views/tracking/root-summary.tsx) choisit parmi les tickets suivis celui qui est sélectionné, puis une attente ou un blocage, une activité ou, à défaut, le dernier ticket. Il renvoie au suivi. Ouvrir un ticket ne redirige pas la saisie native vers l’enfant. Une précision vise explicitement un agent et sa tentative. Le [test de reprise](../../../plugins/orchestrator/test/e2e/recovery.e2e.test.ts) vérifie la cible du recadrage et le retour depuis la vue Agent.

Les dépendances entre tickets, les budgets de coût par lot et l’interprétation automatique d’une décision en langage naturel appartenaient à la proposition. Le [graphe actuel](../../../plugins/orchestrator/src/batch/workflow.ts) exprime les dépendances à l’intérieur d’une exécution. La [sauvegarde avant compactage](sequences.md) conserve un résumé et des références sans envoyer les transcriptions au modèle parent.
