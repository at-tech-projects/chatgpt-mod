# Répondre à une question d’agent

Dans la conversation qui a lancé le ticket, dépliez la barre de pilotage au-dessus de la saisie ou ouvrez **Suivi**. Le compteur indique le nombre de questions. Deux spécialistes peuvent poser chacun une question sur le même ticket. Vérifiez le titre, l’étape et le numéro de passage au-dessus de chaque question, même si une autre fiche est sélectionnée.

La mission attend votre décision. Les étapes qui en dépendent attendent aussi. Les autres travaux indépendants peuvent continuer. Une question ne valide aucune étape et ne déclenche aucun commit.

## Demander une explication

1. Choisissez **Je veux en discuter**. La vue de l’agent qui a posé la question s’ouvre avec le contexte et les échanges déjà reçus.
2. Dans **Message à l’agent**, écrivez par exemple « Que perd-on avec un export PDF ? », puis choisissez **Envoyer**. La discussion se déroule en lecture seule. La saisie principale de Codex reste destinée à la conversation de pilotage.
3. Attendez la réponse avant d’envoyer un autre message ou de prendre une décision. Vous pouvez faire plusieurs échanges ou choisir **Retour à l’orchestration** pour décider plus tard.

Même si vous écrivez « D’accord pour le CSV » dans la discussion, la mission reste en attente. Le journal local conserve les échanges avec cet agent. Orchestrator ne les recopie pas dans la conversation principale.

## Donner sa décision

Dans la carte de la question ou dans la vue de l’agent, saisissez votre choix dans **Réponse**, puis choisissez **Répondre**. Donnez une consigne compréhensible sans relire la discussion, par exemple « Exporter en CSV avec une ligne d’en-tête ».

Dans la vue de l’agent, **Réponse enregistrée** confirme que le choix est conservé. **Voir la suite dans Suivi** permet de vérifier le passage suivant. L’enregistrement ne garantit pas que la mission a déjà repris.

Le journal conserve la question et votre décision. Les agents qui interviennent ensuite sur ce ticket pendant le même cycle reçoivent ce choix. La mission peut reprendre pour un nouveau passage. Cette précision ne consomme pas de correction. Si la question portait sur la spécification, vous devrez encore relire et valider la proposition.

## Si le périmètre change

Quand l’agent signale un changement de périmètre, la carte propose **Je veux en discuter** et des choix précis. Vous ne pouvez pas donner votre accord à une extension par une réponse libre.

Pour continuer le travail prévu, choisissez **Conserver le périmètre actuel**. Cette commande enregistre immédiatement la décision « Conserver le périmètre actuel. Poursuivre la mission sans cette extension. » La mission peut reprendre sans modifier le ticket ni ajouter l’extension.

Pour examiner la proposition, ouvrez **Suivi** puis **Revoir le périmètre** pour le ticket concerné. Vérifiez le ticket de départ et le contenu avant d’enregistrer. Une fiche déjà sauvegardée pour ce chat et cette source s’ouvre en priorité.

- **Extension indépendante.** Choisissez **Préparer un ticket lié**, puis relisez la proposition avant de la créer. Cette création ne lance aucun agent. Revenez à la question et choisissez **Conserver le périmètre actuel** pour reprendre la mission initiale.
- **Remplacement de l’objectif.** Choisissez **Enregistrer la fiche** avant de la fermer. Sur la question, choisissez **Arrêter le ticket**, puis **Confirmer l’arrêt**. L’arrêt concerne tous les agents du ticket. Attendez **Arrêté** dans **Suivi**. Une pause ne suffit pas. Les preuves et commits existants sont conservés. Rouvrez **Affiner un besoin**, vérifiez la fiche et choisissez **Compléter dans l’éditeur**. Enregistrer et lancer sont deux actions distinctes.

## Si la réponse ne part pas

- **L’agent prépare sa réponse…** Attendez la fin de l’échange. Si l’envoi reste incertain, choisissez **Actualiser** dans **Suivi** et consultez le dernier tour de l’agent avant tout nouvel envoi.
- **Mission indisponible.** Vérifiez le contrôle local et l’accès au dépôt. Actualisez le suivi et rouvrez la question du passage en cours. Si le ticket a changé, consultez le [guide de reprise](suivi.md) avant de poursuivre.
- **Demande de Codex.** Pour une saisie ou une autorisation demandée par Codex, choisissez **Ouvrir dans Codex** et traitez la carte dans la conversation de l’agent. Un message de discussion ne répond pas à cette carte.

Pour guider un agent encore au travail, utilisez [Préciser à l’agent](interface.md).
