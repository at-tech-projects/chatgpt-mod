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

## Autoriser une conversation et un dépôt

Le contrôle local s’applique à une conversation dédiée. Le chat de départ garde ses permissions. Dans **Suivi**, le badge **Contrôle local actif** confirme que les outils locaux de la conversation principale sont limités à la délégation. Elle peut aussi répondre en texte libre. Si **Aucun modèle de coordination disponible** apparaît, choisissez **Actualiser** avant de lancer un agent. Les agents reçoivent chacun une mission et une copie de travail du dépôt. Certains outils hébergés et les actions depuis d’autres clients Codex échappent à ce contrôle. Fermer le panneau ne change pas les permissions.

Lors du premier lancement, la fenêtre **Autoriser les agents à travailler dans ce dépôt ?** affiche le chemin à vérifier. **Autoriser** mémorise l’accès pour le projet. Cela permet de créer et de retirer des copies de travail et, sous conditions, d’enregistrer un commit local sur la branche d’un ticket. **Annuler** laisse les tickets disponibles. Si vous retirez l’accès plus tard, les branches et les dossiers existants sont conservés.

- **Sous Windows**, choisissez le dossier local du dépôt sur un lecteur, par exemple `C:\Projets\notes`. Un chemin réseau ne convient pas.
- **Sous macOS**, la copie de Codex avec ChatGPT Mod est expérimentale. Pour retrouver ce travail après un redémarrage, utilisez son profil de développement persistant avec son trousseau privé. Le mode d’automatisation utilise un profil jetable. Choisissez le chemin local exact du projet, par exemple `/Users/lea/Projets/notes`. Une différence de majuscules peut empêcher la confirmation, même si le Finder ouvre le dossier.
- **Sur les deux systèmes**, choisissez la racine du dépôt d’origine, avec un premier commit. Une copie de travail déjà attribuée à un agent ne peut pas servir de point de départ à **Nouveau chat**. Si le suivi affiche **Exécution bloquée**, vous pouvez toujours préparer les tickets.

## Choisir la capacité d’une nouvelle session

Depuis le chat d’origine au repos, ouvrez **Session distincte avec contrôle local**. Sous **Capacité de la nouvelle session**, **Codex** conserve la valeur par défaut. Les autres choix sont **12**, **24** et **48**. Depuis **Nouveau chat** ou **Détails du projet › Sessions › Nouvelle session**, la capacité reste celle de Codex.

Cette capacité peut compter des agents déjà archivés. Par exemple, un ticket avec quatre spécialistes mobilise huit agents jusqu’à la revue sans correction. Deux tickets semblables mobilisent seize agents au total. Une capacité de **24** laisse alors une marge pour les reprises, même si vous ne souhaitez que deux **Tâches simultanées**.

## Retrouver la conversation après un redémarrage

Le mod tente de rétablir le contrôle local de la dernière session encadrée mémorisée. Vérifiez **Contrôle local actif** avant de reprendre un ticket.

Dans **Détails du projet › Sessions**, ouvrez une conversation suivie pour consulter son état. Cette action seule ne rétablit pas ses permissions.

Si vous avez créé la session **depuis un chat existant**, ouvrez d’abord ce chat, puis **Session distincte avec contrôle local › Reprendre la dernière session**. Le raccourci concerne la dernière destination créée depuis ce chat pour ce projet. Si la destination a déjà été ouverte sans contrôle local, relancez la copie de Codex avec ChatGPT Mod et utilisez le raccourci avant d’ouvrir la destination. **Nouveau chat** ne crée pas ce raccourci dans un ancien chat. Si le contrôle reste absent, conservez le suivi et évitez de relancer le même ticket ailleurs sans avoir vérifié son état.

## Examiner les copies de travail

Dans le menu du projet, ouvrez **Mods › Détails du projet › Copies de travail**. Vous y retrouvez les copies gérées pour les sessions connues du projet dans ce profil. Utilisez **Actualiser les copies** pour vérifier leur état.

- **En activité** indique qu’un agent utilise la copie. Si elle est **Conservée** ou **À vérifier**, consultez la session et sauvegardez les fichiers utiles. L’absence d’activité ne suffit pas à autoriser le retrait.
- Pour une copie **Retirable**, choisissez **Examiner le retrait**. Vérifiez le chemin, puis confirmez avec **Retirer la copie**. Seul le dossier propre est retiré. La branche et ses commits sont conservés. En cas d’échec, actualisez la liste et vérifiez les fichiers et les verrous.

[Revenir au premier ticket](index.md) · [Comprendre une attente ou un refus](suivi.md)
