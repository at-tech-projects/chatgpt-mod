# Préparer le projet

## Choisir où conserver les tickets

Ouvrez **Paramètres › Mods › Orchestrator**. Choisissez le **Projet**, puis la **Source** dans **Tickets**. Si aucun projet n’apparaît, ouvrez d’abord **Orchestrator** dans une conversation du projet. **Enregistrer** applique les changements. **Annuler** rétablit les dernières valeurs enregistrées.

| Source            | À choisir pour                                                  | Où retrouver les tickets                                                                                            |
| ----------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **SQLite local**  | Commencer sans service externe. C’est le réglage initial.       | Dans le suivi du projet, sur cet ordinateur.                                                                        |
| **Markdown**      | Pouvoir lire chaque ticket dans un fichier.                     | Un fichier par ticket dans le dossier dont le nom finit par `.trackers`, à côté du fichier de configuration du mod. |
| **GitHub Issues** | Partager les tickets avec les personnes qui ont accès au dépôt. | Dans les issues du dépôt indiqué dans **Dépôt**, au format `propriétaire/dépôt`.                                    |

Pour GitHub, la copie de Codex avec ChatGPT Mod doit pouvoir utiliser GitHub CLI avec un compte autorisé sur ce dépôt. Vérifiez la destination avant de créer, modifier ou fermer un ticket. Changer de source ne transfère aucun ticket. Revenez à la source d’origine pour retrouver la liste et ses [relations, pièces jointes et brouillons](tickets.md). Les preuves et les validations restent dans le suivi local de la conversation qui a lancé le travail.

## Choisir le cadrage et le nombre de places

Dans **Agents**, choisissez **Spécialistes du cadrage**. Le choix est enregistré au premier lancement de chaque ticket. Changer ce réglage laisse les tickets déjà lancés poursuivre leur parcours initial.

| Choix                   | Qui prépare la spécification ?                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **Simple** (par défaut) | Un agent rédige directement la proposition.                                                                        |
| **2**                   | **Périmètre** étudie le besoin et les cas limites. **Validation** définit les critères d’acceptation et les tests. |
| **3**                   | **Expérience** ajoute les parcours utilisateur et l’accessibilité.                                                 |
| **4**                   | **Risques** ajoute les erreurs possibles et les scénarios de reprise.                                              |

Avec des spécialistes, un autre agent rassemble toutes les contributions en une spécification que vous validez. **Tâches simultanées** fixe le nombre de missions qui peuvent avancer ensemble dans le suivi, de 1 à 12, avec 3 par défaut. Avec deux places et quatre spécialistes, deux missions au maximum travaillent en même temps. Les autres attendent. Cliquez sur **Enregistrer** après votre choix.

## Choisir le modèle de coordination

La conversation de pilotage crée chaque agent par un court tour de coordination. Dans **Agents**, **Modèle de coordination** choisit le modèle de ce tour. Il ne change ni le modèle de la discussion ni celui des agents au travail.

| Choix                        | Effet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Automatique** (par défaut) | Le mod prend un modèle compatible, de préférence celui de la conversation. Avec un autre fournisseur, la demande passe dès le départ par les consignes du tour, comme expliqué sous ce tableau. Avec OpenAI, si le fournisseur refuse la demande d’agent avant toute réponse, le mod retire ce tour refusé de la conversation et renvoie la demande au même modèle, placée cette fois dans les consignes que Codex lui donne pour ce seul tour. Si le refus persiste, il essaie une fois le modèle compatible suivant. Ce qui a fonctionné est gardé pour cette session et le suivi l’indique dans **Détails techniques**. |
| Un modèle de la liste        | Toutes les demandes d’agent du projet utilisent ce modèle. Avec OpenAI, en cas de refus, le mod renvoie la demande au même modèle par les consignes du tour, sans changer de modèle. Avec un autre fournisseur, la demande passe déjà par ces consignes et un refus s’affiche aussitôt. Choisissez-le si vous savez quel fournisseur accepte ces demandes.                                                                                                                                                                                                                                                                 |

La liste ne propose que les modèles que Codex déclare capables de coordonner des agents. Certains fournisseurs non OpenAI refusent la forme habituelle de la demande d’agent de Codex. C’est le cas d’Anthropic via opencodex. Le mod reconnaît ces fournisseurs dans la configuration de Codex, y compris opencodex branché par `openai_base_url`. Il passe alors par les consignes du tour dès le premier lancement de chaque session, sans tour refusé, et une conversation sur Sonnet peut rester en **Automatique**. **Détails techniques**, dans le suivi, l’indique par « La demande passe par les consignes du tour ». Si un proxy est branché autrement, par exemple au niveau du réseau, le mod ne peut pas le reconnaître. Le premier lancement de chaque session coûte alors un tour refusé, retiré aussitôt de la conversation. Ce refus n’a pas d’effet sur vos fichiers et aucun agent n’est créé. Un message de la conversation ne peut jamais déclencher une création d’agent, même s’il recopie une ancienne demande. Si un modèle choisi disparaît de la liste, les lancements échouent jusqu’à un autre choix. Cliquez sur **Enregistrer** après votre choix.

## Choisir qui approuve la spécification

Dans **Paramètres › Mods › Orchestrator**, sélectionnez le projet, puis ouvrez **Décisions et contexte**. Choisissez **Approbation des spécifications** et cliquez sur **Enregistrer**. Avant de lancer un ticket, vous pouvez choisir un autre mode dans **Suivi › Approbation de ce ticket**. L’option **Projet** suit le réglage du projet. Chaque ticket conserve le mode en vigueur à son lancement, même au sein d’un lot.

- **Fiche de relecture** est le choix initial. Dans **Suivi**, cliquez sur **Relire la spécification**. Vérifiez le périmètre, les critères et les tâches de la version affichée. **Valider** autorise le développement. **Fermer** laisse la décision en attente. Après une correction, ouvrez la nouvelle version.
- **Manuelle** permet de cliquer directement sur **Valider** dans le suivi.
- **Automatique sous conditions** autorise le passage au développement dès la première proposition si la spécification est complète, les preuves sont cohérentes et aucune question, correction ou erreur ne remet le parcours en cause. En cas de doute, relisez la proposition. Si elle est incomplète ou périmée, demandez une correction ou actualisez le suivi avant de décider.

## Choisir quand compacter le contexte

Dans **Décisions et contexte**, choisissez **Compactage du contexte**, puis **Enregistrer**. Ce réglage concerne la conversation principale protégée du projet.

| Choix                             | Quand la demande part-elle ?                                                                                                                                                                                                       |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Au seuil de 75 %** (par défaut) | Dès que le contexte utilisé atteint 75 % de la fenêtre connue. Après confirmation, il doit redescendre strictement sous 55 % avant un nouveau franchissement.                                                                      |
| **Après conversion**              | Après la création ou la mise à jour confirmée depuis la fiche du besoin. Pour un découpage, tous les tickets sélectionnés et leurs liens doivent être enregistrés. Préparer une proposition ou rouvrir le suivi ne déclenche rien. |
| **Sur suggestion**                | Dans **Suivi**, cliquez sur **Compacter le contexte** quand vous le souhaitez. Le seuil et la conversion ne déclenchent aucun envoi automatique dans ce mode.                                                                      |

Le compactage attend le repos de la conversation. Orchestrator sauvegarde localement le suivi, les références des tickets chargés, y compris ceux sans agent, les liens et la fiche enregistrée avec les décisions et les questions. Enregistrez vos modifications avant de continuer. La vérification des tickets peut nécessiter un accès à GitHub. Les données de la fiche ne sont pas ajoutées au prochain message.

La dernière sauvegarde de compactage reste dans le profil du projet et de la conversation. Effacer la fiche de travail ne supprime pas sa copie dans cette sauvegarde. La prochaine sauvegarde de compactage la remplacera.

Si **Compactage non envoyé** apparaît, vérifiez les écritures en attente, les liens et l’accès à la source, puis actualisez le suivi. Pour demander un nouvel essai, choisissez **Sur suggestion**. Tant que la confirmation du moteur manque, évitez de répéter la demande. **Compactage confirmé par le moteur** indique que Codex a terminé. Le suivi vérifie alors l’état des missions. Une confirmation ne recrée aucun ticket et ne renvoie pas votre brouillon.

## Autoriser une conversation et un dépôt

Le contrôle local s’applique à une conversation dédiée. Le chat de départ garde ses permissions. Dans **Suivi**, le badge **Contrôle local actif** confirme que les outils locaux de la conversation principale sont limités à la délégation. Elle peut aussi répondre en texte libre. Si **Aucun modèle de coordination disponible** apparaît, choisissez **Actualiser** avant de lancer un agent. Les agents reçoivent chacun une mission et une copie de travail du dépôt. Certains outils hébergés et les actions depuis d’autres clients Codex échappent à ce contrôle. Fermer le panneau ne change pas les permissions.

Lors du premier lancement, la fenêtre **Autoriser les agents à travailler dans ce dépôt ?** affiche le chemin à vérifier. **Autoriser** mémorise l’accès pour le projet. Cela permet de créer et de retirer des copies de travail et, sous conditions, d’enregistrer un commit local sur la branche d’un ticket. **Annuler** laisse les tickets disponibles. Si vous retirez l’accès plus tard, les branches et les dossiers existants sont conservés.

- **Sous Windows**, choisissez le dossier local du dépôt sur un lecteur, par exemple `C:\Projets\notes`. Un chemin réseau ne convient pas.
- **Sous macOS**, la copie de Codex avec ChatGPT Mod est expérimentale. Pour retrouver ce travail après un redémarrage, utilisez son profil de développement persistant avec son trousseau privé. Le mode d’automatisation utilise un profil jetable. Choisissez le chemin local exact du projet, par exemple `/Users/lea/Projets/notes`. Une différence de majuscules peut empêcher la confirmation, même si le Finder ouvre le dossier.
- **Sur les deux systèmes**, choisissez la racine du dépôt d’origine, avec un premier commit. Une copie de travail déjà attribuée à un agent ne peut pas servir de point de départ à **Nouveau chat**. Si le suivi affiche **Exécution bloquée**, vous pouvez toujours préparer les tickets.

## Choisir la capacité d’une nouvelle session

Depuis **Nouveau chat** ou **Détails du projet › Sessions › Nouvelle session**, la session encadrée accepte **48** agents. Depuis le chat d’origine au repos, ouvrez **Session distincte avec contrôle local**. Sous **Capacité de la nouvelle session**, **48** est présélectionné. Les autres choix sont **Codex**, qui conserve la valeur par défaut du moteur, **12** et **24**. La valeur par défaut de Codex peut bloquer le deuxième ticket, car un ticket simple mobilise déjà environ quatre agents.

Codex compte tous les agents créés depuis le dernier chargement de la session, y compris ceux déjà terminés et archivés. Par exemple, un ticket avec quatre spécialistes mobilise huit agents jusqu’à la revue sans correction. Pour qu’un cycle de plusieurs tickets ne s’arrête pas faute de place, le suivi recharge la session encadrée lorsqu’elle est au repos. Il le fait avant que ce compte atteigne la capacité moins le nombre de **Tâches simultanées**. Les agents en cours continuent leur travail et aucun message n’apparaît dans la conversation. Si Codex refuse malgré tout un agent, le suivi recharge la session puis renouvelle la demande une fois.

Avec **Codex**, le suivi ne connaît la capacité qu’après un premier refus, qu’il traite de la même façon. Avec une capacité proche du nombre de **Tâches simultanées**, les rechargements deviennent fréquents. Gardez une capacité nettement supérieure, par exemple **24** pour deux tâches simultanées. La capacité ne change pas le nombre de **Tâches simultanées**, qui reste réglé par projet.

## Retrouver la conversation après un redémarrage

Le mod tente de rétablir le contrôle local de la dernière session encadrée mémorisée. Vérifiez **Contrôle local actif** avant de reprendre un ticket.

Dans **Détails du projet › Sessions**, ouvrez une conversation suivie pour consulter son état. Cette action seule ne rétablit pas ses permissions.

Si vous avez créé la session **depuis un chat existant**, ouvrez d’abord ce chat, puis **Session distincte avec contrôle local › Reprendre la dernière session**. Le raccourci concerne la dernière destination créée depuis ce chat pour ce projet. Si la destination a déjà été ouverte sans contrôle local, relancez la copie de Codex avec ChatGPT Mod et utilisez le raccourci avant d’ouvrir la destination. **Nouveau chat** ne crée pas ce raccourci dans un ancien chat. Si le contrôle reste absent, conservez le suivi et évitez de relancer le même ticket ailleurs sans avoir vérifié son état.

## Examiner les copies de travail

Dans le menu du projet, ouvrez **Mods › Détails du projet › Copies de travail**. Vous y retrouvez les copies gérées pour les sessions connues du projet dans ce profil. Utilisez **Actualiser les copies** pour vérifier leur état.

- **En activité** indique qu’un agent utilise la copie. Si elle est **Conservée** ou **À vérifier**, consultez la session et sauvegardez les fichiers utiles. L’absence d’activité ne suffit pas à autoriser le retrait.
- Pour une copie **Retirable**, choisissez **Examiner le retrait**. Vérifiez le chemin, puis confirmez avec **Retirer la copie**. Seul le dossier propre est retiré. La branche et ses commits sont conservés. En cas d’échec, actualisez la liste et vérifiez les fichiers et les verrous.
- **Modifications conservées** liste les sauvegardes des tentatives pour les sessions dont le suivi est ouvert dans cette fenêtre. **Voir les modifications** ouvre le diff en lecture seule. **Supprimer** demande une confirmation, puis retire la référence de la sauvegarde du dépôt. Les fichiers qui n’existent que dans cette sauvegarde ne peuvent plus être repris ensuite. La branche du ticket ne change pas. Aucune sauvegarde n’est supprimée automatiquement.
- Les fichiers ignorés déplacés hors d’une copie restent dans `~/.codex/worktrees/codex-mod-ignored/`. Supprimez ce dossier vous-même quand vous n’en avez plus besoin.

[Revenir au premier ticket](index.md) · [Comprendre une attente ou un refus](suivi.md)
