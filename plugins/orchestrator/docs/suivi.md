# Suivre les agents et débloquer un ticket

Ouvrez **Suivi** dans la conversation qui a lancé le ticket. Vérifiez son titre, l’étape et le passage avant d’intervenir. **Actualiser** rapproche les informations du ticket et de ses agents. Une étape déjà autorisée peut alors repartir si les conditions sont réunies. L’actualisation ne donne aucune nouvelle autorisation au dépôt et ne valide aucune spécification.

## Lancer plusieurs tickets

- **Pendant un lancement.** **Lancer** reste disponible sur les autres tickets prêts. Le ticket affiche alors **Lancement prévu après celui en cours…**. Les demandes partent ensuite une par une, dans l’ordre de vos clics. Choisissez le mode d’approbation avant **Lancer**. Il ne change plus tant que la demande attend.
- **Lancer les tickets prêts.** Dans l’onglet **Tickets**, ce bouton apparaît quand au moins deux tickets peuvent partir dans une session encadrée. Il indique leur nombre. Il lance en une fois tous les tickets ouverts, jamais lancés, dont les prérequis sont terminés. Un ticket **Bloqué par** n’en fait pas partie. Les tickets dont d’autres dépendent partent en premier, puis ceux de la liste dans son ordre.
- **Places.** **Tâches simultanées** limite le nombre d’agents au travail pour le projet. Les tickets lancés au-delà restent **En attente** et partent seuls dès qu’une place se libère, par exemple quand une spécification attend votre décision. Chaque ticket garde son propre mode d’approbation.
- **Accès au dépôt.** Une seule demande couvre le lancement en cours et ceux qui attendent. Si vous choisissez **Annuler** ou si un lancement échoue, les lancements demandés ensuite sont retirés et le message le signale. Les tickets restent disponibles. Corrigez la cause, puis lancez-les à nouveau.

## Une réponse est attendue

Pour une [question sur le besoin](questions.md), choisissez **Je veux en discuter** pour ouvrir l’agent concerné ou **Répondre** pour confirmer votre décision. Pour une [demande de Codex](attentes.md), ouvrez la carte native. Une clarification ne compte pas comme correction. Une spécification incomplète doit être corrigée avant de pouvoir être validée.

## Que faut-il vérifier à chaque étape ?

| Étape             | Ce qu’il faut lire dans **Preuve**                                                  | Ce qui permet de poursuivre                                                                                                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Spécification** | Le périmètre et les critères couvrent-ils la demande ?                              | La [politique d’approbation](projet.md) du ticket. Par défaut, ouvrez **Relire la spécification** puis choisissez **Valider**. **Demander une correction** permet de préciser ce qui manque. |
| **Développement** | Quels fichiers ont changé ? Le travail est-il enregistré sur la branche du ticket ? | Le suivi confirme un nouveau commit local avant de lancer les tests.                                                                                                                         |
| **Tests**         | Quelle commande a été exécutée et quel résultat a-t-elle donné ?                    | Le rapport doit correspondre à la commande observée sur le commit du développement.                                                                                                          |
| **Revue**         | Les critères sont-ils couverts sur la version qui a passé les tests ?               | Une revue favorable vérifiée termine le travail local. Aucune publication ni fusion n’est automatique. **Intégrer** reste à votre initiative.                                                |

Un échec de tests ou un refus de revue confirmé peut renvoyer le ticket au développement. La correction doit alors produire un nouveau commit qui sera testé puis relu. Chaque tâche accepte jusqu’à trois corrections. Si la limite est atteinte, conservez les constats et revoyez le périmètre avant de préparer un autre ticket.

## Le lancement est bloqué

| Ce que vous voyez                                          | Ce que vous pouvez faire                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Exécution bloquée**                                      | Revenez à la [conversation encadrée du projet](projet.md). Le chat ordinaire permet de préparer les tickets. Vérifiez **Contrôle local actif** avant le lancement.                                                                                                                                                     |
| **Aucun modèle de coordination disponible**                | Choisissez **Actualiser** dans **Suivi**. Le badge **Contrôle local actif** peut rester visible pendant cette alerte. Attendez la disponibilité du modèle avant de lancer un ticket ou un lot.                                                                                                                         |
| **Bloqué par** ou **Prérequis non terminé ou non vérifié** | Ouvrez la fiche du prérequis, puis vérifiez les [dépendances](tickets.md) et les preuves de sa version actuelle. Actualisez le suivi après la revue. Changer de session ne lève pas le blocage.                                                                                                                        |
| **Révision revue introuvable pour le prérequis**           | Le prérequis est terminé sans révision revue lisible, par exemple après un ancien parcours. Intégrez son code à la main dans la branche de départ, puis demandez une nouvelle revue ou préparez un nouveau ticket.                                                                                                     |
| **ne se combinent pas sans conflit**                       | Deux prérequis modifient les mêmes lignes. Aucune copie n’a été créée. Fusionnez-les à la main dans la branche de départ du dépôt, puis choisissez **Reprendre**. Un prérequis déjà présent dans cette branche est ignoré.                                                                                             |
| **Départ depuis les prérequis refusé**                     | Si chatgpt-mod n’est pas à jour, mettez-le à jour puis choisissez **Reprendre**. Une version plus ancienne ne sait pas partir des prérequis, même après une fusion manuelle. Si le refus persiste, une révision revue n’existe plus. Fusionnez les prérequis dans la branche de départ, puis choisissez **Reprendre**. |
| **Ce ticket est déjà attribué à une autre session.**       | Retrouvez le ticket dans **Détails du projet › Tickets**, puis choisissez **Ouvrir une session de pilotage** pour vérifier le travail en cours.                                                                                                                                                                        |
| Une demande d’accès au dépôt                               | Vérifiez le chemin et choisissez **Autoriser** si vous reconnaissez le dépôt. Une seule confirmation couvre un lot et les lancements demandés pendant l’attente. **Annuler** laisse tous ces tickets disponibles et retire les lancements qui attendaient.                                                             |
| **Accès au dépôt indisponible** ou dossier refusé          | Choisissez la racine locale d’un dépôt Git contenant un premier commit. Vérifiez le projet et la conversation. Sous macOS, vérifiez aussi l’orthographe exacte du chemin. Sous Windows, choisissez un dossier sur un lecteur local.                                                                                    |
| L’accès a été retiré                                       | Dans la fiche d’un ticket déjà lancé, choisissez **Rétablir l’accès** si le bouton est proposé. Pour un nouveau ticket, choisissez **Lancer**. Les étapes déjà autorisées peuvent repartir après confirmation. Les tickets en pause attendent **Reprendre**.                                                           |
| **Codex a refusé la création de l’agent**                  | Les agents terminés et archivés comptent encore dans la [capacité de la session](projet.md). Laissez finir les missions en cours, puis choisissez **Reprendre**. Si le refus persiste, redémarrez Codex, reprenez la dernière session et vérifiez le contrôle local avant de réessayer.                                |
| **Tour non confirmé. Aucun renvoi automatique.**           | Consultez l’agent et sa dernière tentative dans la conversation d’origine du travail. Actualisez le suivi. Tant que la réception reste incertaine, évitez de soumettre une deuxième fois la même mission.                                                                                                              |

Si vous avez demandé un lancement pendant une réponse de la conversation principale et que le suivi vous invite à patienter, attendez la fin de la réponse, puis cliquez à nouveau sur **Lancer**. Pour un cycle déjà engagé, l’étape suivante peut attendre la fin de la réponse et repartir seule.

Si le ticket attend juste après une étape, dépliez **Pourquoi cette attente ?** lorsque ce choix apparaît. L’étape suivante a besoin d’une place et de la branche libérée par l’agent précédent. La fin d’un tour ne suffit pas à prouver que la branche est libre.

## Le ticket a changé ou sa source ne répond plus

- **Version antérieure.** Une autre fenêtre a pu modifier ou fermer le ticket. Actualisez pour lire sa nouvelle version. La tentative déjà envoyée peut se terminer. Les nouveaux départs et la validation restent bloqués si le contenu diffère de celui du lancement. Si vous changez le périmètre, arrêtez l’ancien suivi et préparez un nouveau ticket.
- **Source indisponible.** Le suivi local permet de retrouver les missions inachevées. Tant que le contrôle de la session et l’accès au dépôt sont confirmés, vous pouvez les mettre en pause ou demander leur arrêt. Un ticket retrouvé uniquement dans l’historique local reste consultable sans crayon de modification. Les nouveaux départs attendent le retour de la source.
- **Changement de source refusé.** Terminez les opérations en cours ou arrêtez les agents du projet dans cette fenêtre et attendez la confirmation. Si la source a déjà changé ailleurs, rétablissez la source précédente puis actualisez pour retrouver ses tickets.
- **Espace du journal insuffisant.** Aucun nouvel agent n’est lancé pour l’étape concernée. Laissez finir les missions en cours et préservez leurs preuves et leurs dossiers avant toute intervention sur le stockage. Redémarrer ne libère pas l’espace du journal.

## Le code, les tests ou la revue restent bloqués

**Aucun commit confirmé.** Même si l’agent annonce que les tests passent, ses modifications peuvent se trouver uniquement dans sa copie de travail. Inspectez et sauvegardez les fichiers utiles. Gardez le dossier tant que le travail n’est pas en sécurité. Sans nouveau commit vérifié, les tests du parcours ne démarrent pas.

**Le rapport mentionne une écriture Git refusée.** Dans une session encadrée, le développeur peut demander l’enregistrement local des fichiers modifiés sur la branche du ticket. Si le suivi affiche **Commit local vérifié**, l’enregistrement a été confirmé après le rapport initial. Les tests peuvent alors porter sur ce commit local dès que la branche et une place sont libres.

**Le dossier de travail est conservé.** Des fichiers modifiés, non suivis ou ignorés, un verrou Git ou un nouveau tour dans la conversation de l’agent peuvent empêcher la libération de la branche. Vérifiez le dossier et les derniers échanges. Consultez [Copies de travail](projet.md) pour vérifier si le retrait est possible. Évitez toute suppression forcée. Quand le passage de relais aboutit, la conversation de l’agent est archivée, la copie propre peut être retirée et le commit reste sur la branche.

**Le rapport des tests ou de la revue est incomplet.** Une commande de tests annoncée par l’agent peut, par exemple, ne pas correspondre à celle qui a été observée. Pour refaire le contrôle sur le **même commit**, choisissez **Reprendre** une fois la branche libre. Cette reprise utilise une correction. Si c’est le code qui doit changer, **Demander une correction** renvoie le travail au développement. Si l’agent de revue n’a même pas pu être créé, il n’y a pas encore de rapport à corriger. Vérifiez les places puis choisissez **Reprendre**.

## Intégrer un ticket terminé

Sur un ticket **Terminé**, **Intégrer** avance la branche extraite dans votre copie principale jusqu’à la révision approuvée par la revue. Vérifiez la révision indiquée dans la fenêtre, puis choisissez **Confirmer l’intégration**. Rien n’est poussé vers un dépôt distant. Une fois l’opération confirmée, la fiche affiche par exemple **Intégré dans main · 4f3a2c1** et le bouton disparaît.

L’intégration n’a lieu que par avance rapide. Elle refuse de créer un commit de fusion et ne touche à rien en cas de refus.

| Ce que vous voyez                                               | Ce que vous pouvez faire                                                                                                                                                                            |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **La copie principale contient des modifications**              | Enregistrez ou mettez de côté vos changements et vos fichiers non suivis, terminez toute opération Git en cours, puis recommencez. Les fichiers ignorés ne gênent pas.                              |
| **Avance rapide impossible**                                    | La branche de départ a reçu d’autres commits depuis le départ du ticket, ou aucune branche n’est extraite. Fusionnez la révision indiquée à la main, ou intégrez d’abord un ticket qui la contient. |
| **Cette version de chatgpt-mod ne sait pas intégrer un ticket** | Mettez chatgpt-mod à jour, ou fusionnez la révision indiquée à la main.                                                                                                                             |
| **Intégration non confirmée**                                   | Vérifiez la branche de départ dans le dépôt avant de recommencer.                                                                                                                                   |

Dans un ensemble de tickets dépendants, intégrez de préférence le dernier ticket terminé. Sa révision contient déjà ses prérequis. Les tickets qu’il contient s’intègrent ensuite sans changement. Par exemple, après **Intégrer** sur **Devis**, **Intégrer** sur **Tarif** confirme simplement que son code est déjà présent. À l’inverse, si **Tarif** est intégré en premier, **Disponibilité** ne peut plus avancer seul par avance rapide. **Devis**, qui contient les deux, reste intégrable.

## Mettre en pause ou arrêter

**Pause** suspend l’enchaînement sur ce ticket. Les agents déjà au travail peuvent finir leur tour. **Reprendre** vérifie l’état enregistré avant de poursuivre. Pour interrompre les missions du ticket, choisissez **Arrêter** puis **Confirmer l’arrêt**. Attendez **Arrêté**. Les preuves et les commits déjà enregistrés sont conservés. Les autres tickets peuvent continuer.

[Voir le passage de relais en cinq schémas](parcours.md) · [Retrouver une preuve dans l’interface](interface.md) · [Configurer le projet](projet.md)
