# Suivre les agents et débloquer un ticket

## Lancer plusieurs tickets

Dans **Ajouter**, utilisez **Choisir un ticket existant** pour retrouver un ticket. **Préparer un lot** permet d’en cocher plusieurs. Vérifiez la sélection avant de cliquer sur **Lancer**. Si [l’accès au dépôt](projet.md) manque, une seule confirmation suffit pour tout le lot. Annuler laisse tous les tickets du lot en attente. Les paramètres du projet fixent le nombre de tâches simultanées entre 1 et 12, avec 3 par défaut. Une correction sur un ticket laisse les autres avancer.

Dans **Suivi**, sélectionnez un ticket pour voir ses étapes. **Activité** rassemble l’historique des tentatives. **Insérer dans le brouillon** prépare un résumé à relire avant envoi. Cette action ne lance aucune tâche.

## Lire les preuves

| Étape         | Ce que vous pouvez vérifier dans **Preuve**                                    | Décision                                                           |
| ------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Spécification | La proposition couvre-t-elle tous les critères du ticket ?                     | **Valider** ou **Demander une correction** avec un exemple précis. |
| Développement | Le résumé décrit-il les fichiers modifiés et le nouveau commit de la branche ? | Le suivi vérifie le commit avant de poursuivre.                    |
| Tests         | La commande a-t-elle abouti sur le commit du développement ?                   | Un échec confirmé peut renvoyer le ticket au développement.        |
| Revue         | Un autre agent a-t-il vérifié les critères sur cette même révision ?           | Un refus peut déclencher une correction et de nouveaux tests.      |

Une nouvelle révision rend les contrôles de l’ancienne version caducs. Le nombre de corrections est limité à trois par étape. Si cette limite est atteinte, relisez les constats et réduisez le périmètre avant de préparer un nouveau ticket.

## Intervenir pendant le travail

- **Préciser à l’agent** envoie un complément à la tentative en cours. Vérifiez le numéro de ticket et l’étape dans la fenêtre de confirmation.
- **Pause** suspend l’enchaînement. Un agent déjà au travail peut finir son tour. **Reprendre** vérifie l’état enregistré avant de poursuivre.
- **Arrêter** demande l’arrêt du ticket sélectionné. Attendez la confirmation. Le journal reste disponible et les commits déjà créés restent sur la branche.

## Comprendre une attente

**L’accès au dépôt a été retiré.** Dans la session encadrée, ouvrez un ticket en cours et cliquez sur **Rétablir l’accès**. Pour un nouveau ticket, cliquez sur **Lancer**. Vérifiez le dossier avant de confirmer. Le suivi récupère les résultats en attente et les étapes déjà autorisées peuvent repartir. Les décisions restent à prendre et les tickets en pause attendent **Reprendre**. **Actualiser** vérifie l’accès sans demander d’autorisation.

**Le tracker ne répond plus.** Le journal local conserve le titre et le suivi des missions inachevées. Après une réouverture hors ligne, vous pouvez encore les suspendre ou demander l’arrêt tant que le contrôle local et l’accès au worktree sont confirmés. Attendez la confirmation de l’enfant. La modification du ticket et les nouveaux départs nécessitent une version à jour.

**Vous changez de source.** Finissez ou arrêtez les agents du projet dans cette fenêtre. Une fois leurs résultats confirmés, changez de source dans les paramètres. Les tickets ne sont pas migrés. Si une autre fenêtre a déjà changé la source, rétablissez la source d’origine pour retrouver le suivi, puis actualisez.

**Le ticket a changé.** Avant un lancement, une décision ou le départ d’un nouvel agent, le suivi relit la version du ticket. Une modification dans une autre fenêtre ou la fermeture du ticket suspend la suite. Actualisez pour lire le nouveau contenu. Un agent déjà lancé peut terminer sa tentative. La pause et l’arrêt restent possibles. Pour repartir avec un autre périmètre, arrêtez l’ancien cycle et préparez un nouveau ticket.

Si l’affectation ciblée a changé, le suivi refuse d’envoyer la précision. Actualisez le suivi avec **Actualiser**, puis vérifiez l’agent et le passage avant de saisir une nouvelle précision.

**Le journal manque de place.** Les rapports et les preuves restent locaux. Tous les projets du plugin partagent le même espace. Le suivi vérifie la place avant de créer un agent et conserve une marge pour les missions en cours. Laissez les missions en cours finir et vérifiez leurs résultats avant de reprendre. Si la limite reste atteinte, gardez une copie du journal et des worktrees. Un simple redémarrage ne libère pas d’espace. Il n’y a pas de suppression automatique des preuves.

**Une place manque.** Vérifiez les autres tickets actifs et la limite dans les paramètres. **Décision requise** demande une intervention sur la spécification.

**Codex a refusé la création de l’agent.** La limite de Codex peut être atteinte même si le suivi affiche encore des places. Vérifiez que les autres agents ont terminé. Lors de l’essai Windows, il a fallu relancer la copie de test puis choisir **Reprendre** sur chaque ticket concerné. Vérifiez que le contrôle local est toujours actif. Si le tour reste incertain, le suivi conserve le reçu et ne renvoie aucune demande.

**La branche est occupée.** Chaque spécialiste utilise sa propre copie en lecture seule. La synthèse, le développement, les tests et la revue utilisent ensuite la branche du ticket à tour de rôle. Dans une session encadrée, Orchestrator sauvegarde sa réponse et vérifie que le dernier tour est terminé. Si le dossier est propre, le suivi archive la conversation de cet agent, libère sa copie et conserve la branche. Vous pouvez retrouver la conversation dans les archives. Inutile de la supprimer.

**Le commit a été refusé par Git.** Dans un worktree, Git enregistre une partie de ses données dans le dépôt commun. Le développeur essaie de créer son commit directement. Si les permissions le bloquent, il peut demander au gestionnaire de worktrees d’enregistrer exactement les fichiers indiqués sur la branche du ticket. Le suivi vérifie le commit puis affiche **Commit local vérifié** au-dessus du rapport initial, qui peut encore mentionner le refus. Ni la branche principale ni un dépôt distant ne reçoivent ces changements.

**Aucun commit confirmé.** Le rapport de l’agent peut mentionner des tests réussis et un refus d’écriture de Git. Les fichiers peuvent encore se trouver uniquement dans le dossier de travail. Inspectez et sauvegardez les modifications avant de supprimer l’agent. Le ticket reste bloqué tant qu’une tentative de développement ne fournit pas un nouveau commit vérifié.

**Le dossier est conservé.** Des changements locaux, des fichiers non suivis ou ignorés, un verrou Git ou une identité incertaine empêchent le nettoyage. Vérifiez le dossier et sauvegardez le travail utile. Évitez les suppressions forcées.

**Le rapport des tests ou de la revue est incomplet.** Par exemple, l’agent a exécuté Git et les tests dans une seule commande puis a déclaré uniquement `bun test`. Une fois la branche libérée, **Reprendre** demande à un autre agent de refaire le contrôle sur le même commit. Cette tentative compte dans la limite de corrections. **Demander une correction** renvoie le ticket au développement. Un échec de tests ou un refus de revue confirmé impose de corriger le code avant de refaire les contrôles.

**Une preuve manque ou le résultat est incertain.** Ouvrez la conversation qui a lancé le ticket, cliquez sur **Actualiser** et comparez la dernière tentative avec son agent. Le suivi attend une confirmation avant de poursuivre. Vérifiez le résultat existant avant de relancer une action.

[Voir les cinq schémas](parcours.md) · [Retour au premier ticket](index.md) · [Configurer le projet](projet.md)
