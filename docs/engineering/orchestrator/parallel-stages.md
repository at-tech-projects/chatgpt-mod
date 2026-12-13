# Cadrage parallèle d’un ticket

Un ticket peut commencer directement par une spécification, ou demander deux, trois ou quatre contributions avant la synthèse. Le choix du projet est copié dans l’exécution au lancement. Les réglages ultérieurs ne réécrivent pas son graphe. Le [graphe du plugin](../../../plugins/orchestrator/src/batch/workflow.ts) retient les premières spécialités dans l’ordre Périmètre, Validation, Expérience, Risques. Le développement, les tests et la revue restent séquentiels pour ce ticket.

## De la première lecture à la décision humaine

1. L’[ordonnanceur](../../../plugins/orchestrator/src/batch/schedule.ts) demande un enfant direct différent pour chaque tentative. Chaque spécialité a sa clé de worktree. La première acquisition fixe le commit de départ. Les autres spécialistes, la synthèse et le premier développement doivent retrouver ce commit. Un écart interrompt le départ concerné.
2. La mission spécialisée et la synthèse demandent explicitement un tour en lecture seule. En session encadrée, le [choix des permissions](../../../plugins/orchestrator/src/agent/jobs.ts) exige aussi la lecture seule pour le cadrage simple, les tests et la revue. Seul le développement reçoit une copie accessible en écriture. Pour chaque verdict de cadrage, le plugin vérifie la copie et l’absence de changement du commit. Les droits effectifs du processus relèvent de l’hôte.
3. La synthèse dépend de toutes les spécialités choisies. Son instruction contient leurs conclusions et versions. Le [traitement du rapport](../../../plugins/orchestrator/src/progress/reports.ts) enregistre pour chaque entrée son identifiant, sa version et sa tentative. Il exige une réponse non vide. Il ne vérifie pas que le texte de l’agent a correctement interprété chaque contribution. Cette appréciation appartient à la personne qui valide la spécification.
4. Avant validation, l’opérateur peut reprendre une spécialité avec une note. Le [contrôleur de décision](../../../plugins/orchestrator/src/batch/decisions.ts) vérifie la mission et l’état de la synthèse. L’ancienne tentative reste dans le journal. Une nouvelle synthèse doit prendre en compte la contribution renouvelée. Après approbation de la version courante, un nouvel enfant développe sur la branche du ticket. Aucune branche de spécialité n’est fusionnée.

## Places, interruption et reprise

La limite du projet compte les affectations du journal de la conversation. La [sélection des tâches](../../../packages/sdk/src/workflow/index.ts) privilégie les graphes éligibles ayant le moins de tâches affectées. Deux tickets prêts partagent ainsi deux places dès le premier départ du lot. Ce budget ne réserve aucune capacité sur le serveur. Un refus explicite de création permet une reprise ciblée. Une issue incertaine demande un rapprochement avant tout nouvel envoi.

Une précision vise la mission et la tentative affichées. La pause conserve les affectations déjà parties. L’arrêt demande l’interruption des tours actifs du ticket et conserve l’état d’attente si une confirmation manque. Le journal peut être relu après redémarrage. La restitution d’une copie et l’envoi suivant restent soumis aux [contrôles de relais](sequences.md).

## Preuves et limites

Le [test de cadrage parallèle](../../../plugins/orchestrator/test/e2e/parallel.e2e.test.ts) suit deux tickets à quatre spécialistes et deux places, inverse l’ordre des réponses, rejoue une notification et rouvre le suivi. Il couvre aussi le recadrage d’une seule mission, la synthèse renouvelée, la pause et l’arrêt. Le [test de charge](../../../plugins/orchestrator/test/e2e/load.e2e.test.ts) va jusqu’à la revue pour trois tickets et 24 agents simulés. Les [observations Desktop](corrections.md) distinguent le cadrage parallèle exercé sous Windows du cycle local consigné sur Mac. Les écritures concurrentes suivies d’une intégration entre branches restent hors du graphe livré.
