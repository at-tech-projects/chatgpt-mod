# Lire un ticket dans Suivi

Dans la barre de titre de la conversation, choisissez **Orchestrator** pour ouvrir **Suivi**. Une fois le suivi chargé, ce bouton affiche en priorité le nombre de décisions, par exemple **2 à valider**, puis le nombre de tickets en cours, ou simplement **Suivi**. Il ouvre la fiche sans changer le destinataire de votre saisie dans Codex.

## Retrouver une décision

1. Dans **Suivi**, choisissez **Ouvrir le suivi** pour afficher la liste **Tickets** en grand. Dans le panneau partagé, vous pouvez aussi tirer le séparateur vers la gauche pour élargir la fiche. Au clavier, atteignez le séparateur avec **Tab** puis utilisez les flèches gauche et droite.
2. Sélectionnez **À décider** pour les spécifications qui attendent votre accord. **En attente** regroupe aussi les tickets bloqués ou en pause. **Terminés** inclut les tickets arrêtés. Pour lever ce filtre, choisissez **Tous**.
3. Cliquez sur **Rechercher** et saisissez un titre, un numéro, une étape ou un nom d’agent. L’identifiant complet d’un ticket local fonctionne aussi. La recherche et les compteurs portent sur les tickets chargés. Si un ticket manque, revenez à **Tous** et choisissez **Charger plus de tickets** si le bouton est proposé.
4. Dépliez la ligne avec son chevron pour voir les étapes sur place, ou ouvrez sa fiche en cliquant sur le titre. Si deux titres sont identiques, **Détails techniques** permet de lire et copier l’identifiant. Sélectionner une fiche ne lance aucune tâche.

## Créer, modifier ou fermer un ticket

Dans **Ajouter › Nouveau ticket**, le **Titre** est obligatoire. Utilisez **Description** pour indiquer ce qui permettra de vérifier le résultat. Pour modifier un ticket existant, ouvrez sa fiche puis **Modifier le ticket** (le crayon). La case **Ticket fermé** permet aussi de changer son état dans la source. Sur GitHub, vérifiez le dépôt avant **Créer sur GitHub** ou **Enregistrer sur GitHub**.

- Si la version a changé pendant la saisie, copiez votre texte, rouvrez le ticket et comparez les deux versions avant d’enregistrer.
- Si l’interface indique **Écriture non confirmée**, votre demande a peut-être abouti. Copiez votre texte et vérifiez directement la source. Le formulaire empêche un second envoi, même après actualisation. Rouvrez-le uniquement si une nouvelle demande est nécessaire.
- Copiez un brouillon utile avant de changer de conversation, de projet ou de source. Il ne suit pas le changement. Un ticket retrouvé uniquement dans l’historique local hors ligne reste consultable sans crayon de modification.

## Lire une preuve et décider

Dans la fiche, **Description** rappelle le besoin. Sous **Spécification**, la **Preuve** contient la proposition de l’agent. **Preuve v2** correspond à sa deuxième version. **Passage 2** désigne la deuxième tentative de l’étape. Le résumé au-dessus de la saisie peut être abrégé. Ouvrez la fiche pour lire la preuve complète.

**Valider** autorise le développement. Si un critère manque, choisissez **Demander une correction**, écrivez une demande précise et cliquez sur **Envoyer**. Si la cible a changé pendant la saisie, fermez la fenêtre, actualisez et relisez la preuve avant de décider.

Avec plusieurs spécialistes, dépliez **Contributions reçues**. **2/4** signifie que deux des quatre contributions ont abouti. Lisez la preuve de chaque mission. Si **Redemander** est proposé pour une contribution terminée ou bloquée, indiquez ce qu’il faut reprendre. Les autres contributions sont conservées. Vous ne pouvez pas redemander une contribution pendant la rédaction de la synthèse ni après sa validation. Si une synthèse était déjà prête à valider, attendez celle qui intégrera la contribution corrigée.

## Adresser une précision à la bonne personne

Sur la mission en cours, **Voir l’agent** ouvre son activité en plein écran. Vérifiez le ticket, l’étape et le passage. Vous pouvez y lire ses messages et les commandes observées. Si seul un rôle apparaît, par exemple **Relecteur**, vérifiez aussi le numéro de passage. Plusieurs agents peuvent tenir ce rôle successivement.

Pour envoyer un complément à cet agent, utilisez **Préciser à l’agent**, puis **Envoyer**. Le champ de saisie habituel de Codex s’adresse toujours au chat qui coordonne les agents. Si le contrôle local disparaît ou si un autre agent prend le relais, la précision en attente ne lui est pas transmise. Choisissez **Retour à l’orchestration**, puis **Actualiser** et rouvrez la mission courante. Revenir au suivi laisse le travail continuer.

**Pause** et **Arrêter** s’appliquent à tout le ticket, y compris aux autres spécialistes. Après **Arrêter**, choisissez **Confirmer l’arrêt**. Pendant **Arrêt en cours**, attendez la mention **Arrêté** avant de considérer l’arrêt comme acquis.

## Retrouver ou partager l’historique

Dans le panneau **Suivi**, passez de **Tickets** à **Activité** pour consulter les tentatives. Au clavier, utilisez **Tab** pour atteindre les onglets puis les flèches pour passer de l’un à l’autre. **Détails techniques › Historique brut** donne les références des tentatives lorsqu’il y en a.

Dans **Activité**, **Aperçu du brouillon** montre le résumé exact, qui peut contenir des identifiants. **Insérer dans le brouillon** l’ajoute au texte déjà présent dans la saisie du chat. Relisez-le avant de l’envoyer. Consulter l’aperçu seul ne change rien au brouillon.

[Créer un premier ticket](index.md) · [Comprendre une attente ou une erreur](suivi.md)
