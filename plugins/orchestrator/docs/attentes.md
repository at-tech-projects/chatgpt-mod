# Répondre à une demande de Codex

Un agent semble à l’arrêt et vous recevez **Saisie requise** ou **Autorisation requise**. Dans la conversation qui a lancé le ticket, ouvrez **Suivi**. La rubrique **Demandes de Codex** indique le ticket, l’étape et le passage concernés, même si vous consultez une autre fiche.

## Choisir où répondre

| Ce que vous voyez                      | Où agir                                                                                                                                         |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Saisie requise**                     | Ouvrez la carte de Codex dans la conversation de l’agent. Renseignez les champs demandés et confirmez sur la carte.                             |
| **Autorisation requise**               | Lisez l’action proposée et vérifiez sa portée sur la carte de Codex. Autorisez-la ou refusez-la depuis cette carte.                             |
| **Saisie et autorisation requises**    | Les deux demandes concernent le même agent. Vérifiez ce qui reste à faire après chaque réponse.                                                 |
| **Questions des agents**               | Une décision sur le contenu du ticket est attendue. Utilisez **Répondre** dans le suivi ou **Je veux en discuter** pour demander une précision. |
| Un ticket bloqué avec un motif d’échec | Consultez le détail de l’étape dans le [guide du suivi](suivi.md) avant de reprendre le travail.                                                |

## Retrouver la carte et vérifier la suite

1. Repérez le bon ticket et l’étape dans **Demandes de Codex**. **Voir l’agent** permet de relire ses échanges. Lui envoyer un message laisse la demande de Codex en attente.
2. Choisissez **Ouvrir dans Codex**. Vérifiez la carte dans la conversation de cet agent avant de répondre. Orchestrator n’accorde aucune permission à votre place. Autoriser une action sur la carte ne valide pas la spécification du ticket.
3. Revenez dans la conversation de départ et ouvrez **Suivi**. Si une seule des deux demandes reste active, son libellé remplace le libellé commun. Quand Codex ne signale plus d’attente, la rubrique disparaît si aucun autre agent ne demande votre intervention. Vérifiez ensuite le résultat de l’étape. La disparition de la demande ne prouve ni l’autorisation ni la réussite du travail.

## Si l’état reste incertain

- **État non confirmé** indique que le suivi n’a pas pu vérifier la dernière demande connue. Consultez la carte avant de refaire quoi que ce soit. Le suivi vérifie de nouveau l’état des agents en cours, même sans nouvelle notification.
- **Conversation indisponible** signifie que l’ouverture directe a échoué. Retrouvez la conversation de l’agent dans Codex. Si la carte a disparu, vérifiez l’activité du ticket avant de relancer une action.
- Si l’agent s’arrête ou change, l’ancienne demande quitte le suivi. Vérifiez le passage en cours avant de répondre à une ancienne notification.

Le suivi garde en mémoire le type de demande signalé par Codex pour chaque agent actif. Il ne recopie ni le contenu de la carte ni votre réponse dans le ticket. Une notification répétée du même état ne déclenche pas de nouvelle alerte. Si la demande disparaît puis revient, vous pouvez recevoir une nouvelle alerte.
