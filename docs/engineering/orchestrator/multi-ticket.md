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

Le [résumé local](../../../plugins/orchestrator/src/views/tracking/root-tickets.ts) compte les tickets visibles et distingue les listes partielles. Il conserve la sélection explicite, puis recherche une référence unique dans la réponse. À défaut, il privilégie décisions, blocages et travaux actifs. La fiche du ticket et la vue d’ensemble ont des destinations distinctes. Une précision vise explicitement un agent et sa tentative. Le [test de reprise](../../../plugins/orchestrator/test/e2e/recovery.e2e.test.ts) vérifie la cible et le retour depuis la vue Agent.

La [discussion](../../../plugins/orchestrator/src/tracking/discussion.ts) reçoit au plus douze lignes de contexte avec titres et états, en priorité la sélection et les travaux en cours. Les preuves, les fichiers et les transcriptions des enfants restent locaux. Une réponse peut préremplir un formulaire. Les opérations sur la source et les départs exigent une action distincte.

## Prérequis entre tickets

Le [catalogue](../../../plugins/orchestrator/src/project/catalog.ts) distingue hiérarchie, liens simples et prérequis. Le contrôle parcourt tous les prérequis, y compris au-delà de la page visible. Il exige une exécution terminée de la version courante avec revue et toutes les étapes réussies. Fermer un ticket dans la source ne suffit pas. Le [contrôle avant affectation](../../../plugins/orchestrator/src/tracking/ticket-check.ts) relit les versions, les revendications des autres sessions et la révision du catalogue. Une version manquante ou une écriture en attente empêche le départ. Les [scénarios intersessions](../../../plugins/orchestrator/test/e2e/project.e2e.test.ts) couvrent notamment une sélection périmée après modification dans une autre fenêtre.
