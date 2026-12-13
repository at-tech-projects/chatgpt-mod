# Lire un ticket dans Suivi

Dans la barre de titre de la conversation, ouvrez **Orchestrator**. Une session lancée depuis l’écran Nouveau chat ouvre **Suivi** d’elle-même. Après ouverture, le même bouton indique en priorité les décisions attendues, par exemple **2 à valider**. En leur absence, il indique le nombre de tickets en cours ou **Suivi**. Il reste dans la barre de titre quand vous ouvrez **Tickets** en plein écran. Le bouton **+** du champ de saisie conserve ses fonctions Codex. Si vous n’avez qu’un ticket, sa fiche apparaît directement. S’il en reste d’autres à charger, la liste et **Charger plus de tickets** restent accessibles. Sélectionner un ticket ne lance aucune tâche.

Pour élargir **Suivi** en vue partagée, tirez le séparateur vers la gauche. Au clavier, placez le focus sur la séparation avec **Tab**, puis utilisez les flèches gauche et droite. **Début** et **Fin** atteignent les limites. Pour redimensionner la fenêtre entière, quittez le plein écran et tirez un bord de la fenêtre restaurée.

## Retrouver un ticket

Dans **Ouvrir le suivi**, utilisez **À décider** pour retrouver les arbitrages. **Rechercher** accepte un titre, un numéro, une étape ou un nom d’agent. Vous pouvez aussi coller l’identifiant complet d’un ticket local. Les numéros des issues GitHub restent visibles.

Le chevron déplie les étapes sur place. Au clavier, utilisez **Tab** puis **Entrée** ou **Espace**. Le titre ouvre directement la fiche. Vous pouvez aussi déplier la ligne puis choisir **Examiner la décision** ou **Ouvrir l’inspecteur**. Si deux titres sont identiques, vérifiez le ticket dans **Détails techniques**, à côté du crayon, avant d’agir.

Dans une session encadrée, dépliez **Contrôle local actif** pour lire ses limites. Le résumé au-dessus de la saisie suit le ticket sélectionné. L’extrait privilégie une fin de phrase. Le signe « … » indique que la suite reste à lire. La preuve complète reste dans la fiche. Les lignes « Temps d’activité » viennent de Codex et correspondent notamment aux créations d’agents. Consulter le résumé n’ajoute aucun message et laisse votre brouillon intact.

## Créer ou modifier un ticket

Choisissez **Ajouter** puis **Nouveau ticket**, ou utilisez le crayon pour modifier un ticket. Vérifiez la source affichée dans la fenêtre. Sur GitHub, vérifiez aussi le dépôt avant de choisir **Créer sur GitHub** ou **Enregistrer sur GitHub**. Un ticket affiché hors ligne sans version est en lecture seule.

Copiez votre brouillon avant de changer de suivi, de projet ou de source. Ce changement ferme la fenêtre sans transférer le texte. Un double-clic envoie une seule demande. Si l’écriture reste non confirmée, copiez le texte, fermez la fenêtre et vérifiez le ticket dans sa source avant toute nouvelle demande. Une actualisation ne déverrouille pas cet envoi.

## Suivre les spécialistes

Avec plusieurs spécialistes, **2/4** signifie que deux contributions sur quatre sont disponibles. Dans la fiche du ticket, dépliez **Contributions reçues** sous **Spécification**. Ouvrez la preuve d’une mission terminée ou choisissez **Voir l’agent** sur la ligne de la mission en cours.

Avant la validation, **Redemander** vous permet de préciser ce qui manque à une contribution. Vérifiez le nom du spécialiste et le passage dans la fenêtre. La note est obligatoire. Les autres résultats restent acquis. Si la synthèse était déjà prête, attendez la nouvelle version avant de valider.

## Suivre et recadrer un agent

Sur un ticket en cours, choisissez **Voir l’agent** si le bouton est disponible. La vue plein écran affiche le titre, l’étape, le numéro de passage, les messages de l’agent et les commandes observées. Les commandes sont en lecture seule. Si la protection est révoquée ou si l’agent est remplacé, les informations en direct et le formulaire de recadrage disparaissent. Une précision en cours d’envoi ne suit pas l’agent remplaçant. Revenez au suivi, choisissez **Actualiser**, puis vérifiez l’agent et le passage avant de saisir une nouvelle précision.

La saisie habituelle de Codex s’adresse toujours au parent. Pour recadrer le sous-agent, choisissez **Préciser à l’agent**. Vérifiez le destinataire et le passage, écrivez votre complément, puis choisissez **Envoyer**. Une note composée uniquement d’espaces est refusée. Si la cible change, l’envoi est bloqué ou la fenêtre se ferme. Rouvrez l’agent depuis sa mission pour vérifier le nouveau passage.

**Pause** et **Arrêter** concernent le ticket entier, y compris les autres spécialistes. Pendant **Arrêt en cours**, les commandes disparaissent. Attendez la mention **Arrêté** avant de considérer l’arrêt comme confirmé.

Une fois le travail fini, la preuve du passage consulté reste visible tant qu’elle figure dans le suivi. Si l’activité est indisponible ou si le ticket a changé de passage, utilisez **Retour à l’orchestration** pour retrouver son état actuel. Revenir au suivi n’interrompt pas le travail.

## Vérifier une preuve

L’état du ticket apparaît sous le titre. Si Codex ne fournit qu’un identifiant de session, la fiche indique le rôle de l’agent selon l’étape, par exemple **Analyste** ou **Relecteur**. Deux tentatives peuvent avoir le même rôle et des agents différents.

1. Dépliez **Description** pour relire l’objectif.
2. La preuve de l’étape courante s’ouvre automatiquement. **Preuve v2** désigne la deuxième version de la spécification. **Passage 2** signale une deuxième tentative. Utilisez le bouton **Preuve** d’une autre étape pour comparer les résultats.
3. Vérifiez le périmètre et les critères avant de **Valider**. En cas d’écart, choisissez **Demander une correction** et indiquez le résultat attendu. Si la tentative a changé, fermez la fenêtre et relisez la nouvelle preuve.

Si la création de l’agent de revue a échoué, aucune preuve ne peut encore être corrigée. Vérifiez les places disponibles puis choisissez **Reprendre**.

Si la fiche signale une **version antérieure**, choisissez **Actualiser**. Tant que les versions diffèrent, vous pouvez encore suspendre ou arrêter le travail si la session le permet. Pour travailler sur le contenu modifié, préparez un nouveau ticket si le décalage persiste.

Le panneau met en forme les titres, le gras, les listes simples, le code et les tableaux Markdown. Un tableau trop large défile horizontalement dans le panneau. Les alignements indiqués par les deux-points de la ligne de séparation sont respectés. Dans les résumés courts, une ligne de tableau devient une suite de cellules séparées par « · ». Le HTML, les images et les liens restent du texte.

Ouvrez **Détails techniques** pour copier l’identifiant du ticket ou consulter les preuves brutes avec les références de tour et de commit disponibles. Dépliez **Historique brut** pour retrouver les références des tentatives précédentes. La preuve conserve le texte du rapport, y compris un SHA cité par l’agent, un préfixe comme « v2 » ou le séparateur « · ». Le bouton indique la version de la spécification ou de la contribution. Le résumé peut abréger le texte. Le compteur de contributions indique combien de missions ont abouti, indépendamment du contenu des rapports.

## Parcourir l’historique au clavier

Utilisez **Tab** pour atteindre les onglets, puis les flèches pour passer de **Tickets** à **Activité**. **Entrée** ou **Espace** ouvre une preuve. **Échap** ferme la fenêtre des détails et rend le focus au bouton.

Dans **Activité**, ouvrez **Aperçu du brouillon** pour lire le texte exact du résumé, qui peut contenir des identifiants. **Insérer dans le brouillon** le place dans la zone de saisie. Relisez-le avant de l’envoyer. Consulter une preuve ou l’historique ne modifie pas le brouillon.

[Premier ticket](index.md) · [Comprendre une attente ou une erreur](suivi.md)
