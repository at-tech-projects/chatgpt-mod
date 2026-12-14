# Lire un ticket dans Suivi

Dans l’en-tête du chat, cliquez sur **Orchestrator**. Une fois le suivi chargé, le même bouton indique **Suivi** ou le nombre de tickets **en cours**. En priorité, il compte les spécifications **à valider** et les **questions** des agents, par exemple **1 à valider · 1 question**.

- Un clic ouvre l’onglet **Suivi** à côté de la discussion ou le remet au premier plan. Si cet onglet est actif, un clic le ferme. Les autres onglets restent ouverts.
- Sans onglets, le bouton ouvre ou ferme le panneau latéral. Fermer le suivi laisse les agents travailler et conserve le destinataire de votre saisie.

Le badge **Contrôle local actif** indique que la conversation principale est encadrée. Si l’alerte **Aucun modèle de coordination disponible** apparaît, choisissez **Actualiser** avant de lancer un ticket ou un lot. L’accès au dépôt se confirme séparément.

## Piloter depuis la discussion

La barre au-dessus de la saisie résume les tickets chargés, hors archives. Avec un seul ticket, elle affiche son titre et son état ou son étape. Avec plusieurs, elle donne le total et la répartition, par exemple **4 tickets** et **1 à valider · 1 bloqué · 1 en cours · 1 terminé**. Les questions des agents apparaissent à part, dans un badge **1 question**. La mention **tickets chargés** signale une liste partielle.

Un ticket **fermé** dans la source sans exécution est compté séparément d’un ticket **terminé** après revue.

1. Cliquez sur la barre pour **Déplier le pilotage**. Vérifiez le titre avant d’agir. Votre sélection reste prioritaire. Sans sélection, la dernière réponse peut suggérer un ticket par son numéro ou son titre exact. À défaut, le suivi privilégie une décision, puis un blocage.
2. Pour changer de cible, utilisez **Choisir un ticket**. Dans **Suivi**, la commande s’appelle **Ajouter › Choisir un ticket existant**. La sélection seule ne lance rien.
3. **Voir la fiche** ouvre la description, les relations, les preuves et les actions du ticket sans ouvrir la liste complète. La fiche reste sur ce ticket même si la sélection change derrière elle. **Échap** ferme la fiche. Cliquez à nouveau sur la barre pour **Replier le pilotage**.

## Consulter tous les tickets

**Voir tous les tickets** dans **Suivi** et **Vue d’ensemble** dans la barre dépliée ouvrent l’onglet **Tickets** en affichage partagé, à côté du chat. La **Liste** compacte s’affiche par défaut. Vous pouvez passer au **Tableau** et ajuster la largeur avec le séparateur.

- Choisissez **Plein écran** pour agrandir **Tickets**, puis **Réduire** pour retrouver le partage. Passez directement de l’onglet **Tickets** à **Suivi**. Vos filtres, votre recherche et le brouillon du chat sont conservés.
- Si les onglets sont indisponibles, **Retour à la discussion** rouvre **Suivi** depuis le panneau latéral. Ce panneau ne propose pas de plein écran.
- Filtrez par **À décider**, **Bloqués**, **En pause** ou **Arrêtés**. **À décider** regroupe les spécifications **À valider** et les **Questions** des agents, que la colonne **Étape** distingue. Dans **Rechercher**, saisissez un titre, un numéro, une étape ou un nom d’agent. Pour élargir les résultats, choisissez **Tous**, effacez la recherche et utilisez **Charger plus de tickets** si la liste est partielle.
- Ouvrez une carte ou une ligne pour consulter la fiche. Le crayon **Modifier le ticket** ouvre [l’éditeur du ticket](tickets.md). Pour consulter plusieurs sessions du projet, partez de **Détails du projet** dans la barre latérale.

## Ce que reçoit la conversation principale

Dès le premier envoi avec Orchestrator, le message peut inclure un aperçu de 12 tickets au maximum, enregistré dans le chat et envoyé au modèle. Il privilégie la sélection et les travaux en cours du projet pour la source choisie. Il peut inclure les titres abrégés, les numéros publics, les états, les étapes connues et les prérequis manquants. Les descriptions, les pièces jointes, les preuves et les échanges des agents restent hors de cet aperçu.

Une fois le suivi chargé, fermer son onglet n’interrompt pas cet ajout aux messages. Si une information manque, ouvrez **Suivi**, choisissez **Actualiser**, puis sélectionnez le ticket avant de poser votre question. Après réouverture de la fenêtre, ouvrez **Orchestrator** pour retrouver les commandes.

## Lire une preuve et décider

Dans la fiche, **Description** rappelle le besoin. Sous **Spécification**, la **Preuve** contient la proposition de l’agent. **Preuve v2** correspond à sa deuxième version. **Passage 2** désigne la deuxième tentative de l’étape. Dépliez la preuve pour lire le rapport complet.

Les [questions des agents](questions.md) et les [demandes de Codex](attentes.md) apparaissent dans **Suivi**, indépendamment du ticket sélectionné. Les échanges d’explication restent dans la vue de l’agent.

Avec le [réglage initial](projet.md), ouvrez **Relire la spécification** pour voir la version complète. **Valider** autorise le développement. Si un critère manque, choisissez **Demander une correction**, écrivez une demande précise et cliquez sur **Envoyer**. Si la cible a changé pendant la saisie, fermez la fenêtre, actualisez et relisez la preuve avant de décider.

Avec plusieurs spécialistes, dépliez **Contributions reçues**. **2/4** signifie que deux des quatre contributions ont abouti. Lisez la preuve de chaque mission. Si **Redemander** est proposé pour une contribution terminée ou bloquée, indiquez ce qu’il faut reprendre. Les autres contributions sont conservées. Vous ne pouvez pas redemander une contribution pendant la rédaction de la synthèse ni après sa validation. Si une synthèse était déjà prête à valider, attendez celle qui intégrera la contribution corrigée.

## Adresser une précision à la bonne personne

Sur la mission en cours, **Voir l’agent** ouvre son activité en plein écran. Vérifiez le ticket, l’étape et le passage. Vous pouvez y lire ses messages et les commandes observées. Si seul un rôle apparaît, par exemple **Relecteur**, vérifiez aussi le numéro de passage. Plusieurs agents peuvent tenir ce rôle successivement.

Pour envoyer un complément à cet agent, utilisez **Préciser à l’agent**, puis **Envoyer**. Le champ de saisie habituel de Codex s’adresse toujours au chat qui coordonne les agents. Si le contrôle local disparaît ou si un autre agent prend le relais, la précision en attente ne lui est pas transmise. **Retour à l’orchestration** rouvre **Suivi** ou **Tickets** dans sa disposition précédente. Choisissez **Actualiser** et rouvrez la mission courante.

**Pause** et **Arrêter** s’appliquent à tout le ticket, y compris aux autres spécialistes. Après **Arrêter**, choisissez **Confirmer l’arrêt**. Pendant **Arrêt en cours**, attendez la mention **Arrêté** avant de considérer l’arrêt comme acquis.

## Retrouver ou partager l’historique

Dans **Suivi**, passez de **Tickets** à **Activité** pour consulter les tentatives. Au clavier, utilisez **Tab** pour atteindre les onglets puis les flèches pour passer de l’un à l’autre. **Détails techniques › Historique brut** donne les références des tentatives lorsqu’il y en a.

Dans **Activité**, **Aperçu du brouillon** montre le résumé exact, qui peut contenir des identifiants. **Insérer dans le brouillon** l’ajoute au texte déjà présent dans la saisie du chat. Relisez-le avant de l’envoyer. Consulter l’aperçu seul ne change rien au brouillon.

[Créer un premier ticket](index.md) · [Comprendre une attente ou une erreur](suivi.md)
