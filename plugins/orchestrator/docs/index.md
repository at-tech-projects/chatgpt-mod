# Piloter un premier ticket avec Orchestrator

Orchestrator vous aide à confier un changement à des agents dans la copie de Codex avec ChatGPT Mod. Vous décrivez le résultat attendu et vous validez la spécification. Un agent développe ensuite le changement, un autre le teste et un dernier le relit. Le code reste sur une branche locale de votre dépôt. Vous décidez de la suite.

## Lancer le travail depuis Nouveau chat

Prenons un exemple. Vous voulez que chaque conversation retrouve son brouillon quand vous revenez dessus.

1. Ouvrez **Paramètres › Mods › Orchestrator**. Vérifiez le **Projet** et la **Source**. Pour cet essai, gardez **SQLite local** et le cadrage **Simple**. Si vous modifiez les réglages, cliquez sur **Enregistrer**. Avec **GitHub Issues**, la création du ticket publie une issue dans le dépôt choisi.
2. Dans **Nouveau chat**, sélectionnez le projet local à la racine d’un dépôt Git qui contient déjà un commit. Activez **Orchestrator** au-dessus du champ de saisie. Le contrôle local est expérimental sur Codex **26.1209.22210**, sous Windows et macOS. Sur Mac, utilisez le [profil de développement adapté](projet.md).
3. Écrivez « Retrouver mon brouillon » sur la première ligne, puis « Quand je reviens au chat A, je retrouve son texte non envoyé. Le chat B conserve son propre brouillon. » Envoyez le message. La première ligne non vide donne le titre, abrégé au-delà de 80 caractères. Le texte entier sert de description. Incluez les critères dans le texte, car les pièces jointes ne font pas partie du ticket.
4. Codex ouvre une conversation dédiée et son panneau **Suivi**. Vérifiez **Contrôle local actif**. Orchestrator crée le ticket, puis tente de le lancer. Si une fenêtre demande l’accès au dépôt, vérifiez le dossier. **Autoriser** permet de poursuivre. **Annuler** conserve le ticket déjà créé et vous pourrez choisir **Lancer** plus tard.
5. Quand **Décision requise** apparaît, lisez la **Preuve** de l’étape **Spécification**. Si le cas du chat B manque, choisissez **Demander une correction**, précisez le critère oublié et cliquez sur **Envoyer**. Quand la proposition couvre les deux cas, choisissez **Valider**. Le développement peut commencer dès qu’une place et la branche sont libres.

**Si le premier envoi ne se passe pas comme prévu**, repérez jusqu’où vous êtes arrivé. Si la session est refusée, le texte reste dans le champ. Vérifiez le projet et la version de Codex avant de réessayer. Si Codex affiche **Session créée.** sans changer de chat, ouvrez la nouvelle conversation dans la barre latérale. Si le suivi manque, ouvrez **Orchestrator** dans cette conversation et vérifiez si le ticket existe avant de le recréer, en particulier sur GitHub.

## Préparer plusieurs tickets avant de lancer les agents

L’option de **Nouveau chat** est désactivée au départ et disparaît après le premier envoi accepté. Pour préparer des tickets dans un chat déjà ouvert, ou choisir la capacité de la future session, partez de ce chat.

1. Dans la barre de titre du chat du projet, ouvrez **Orchestrator**, puis **Ajouter › Nouveau ticket**. Donnez un titre, décrivez un résultat vérifiable et créez le ticket. Vous pouvez en préparer plusieurs sans lancer d’agent. Votre chat garde ses permissions.
2. Lorsque le chat est au repos, dépliez **Session distincte avec contrôle local**. Choisissez la [capacité de la nouvelle session](projet.md) puis **Créer la session encadrée**. Dans cette nouvelle conversation, vérifiez **Contrôle local actif**. Vous y retrouvez les tickets de la même source du projet.
3. Sélectionnez un ticket et cliquez sur **Lancer**. Pour plusieurs tickets, utilisez **Ajouter › Préparer un lot**, cochez les tickets et confirmez le nombre indiqué sur le bouton de lancement. Chacun aura sa propre décision de spécification.

## Continuer

- [Voir le parcours en cinq schémas](parcours.md) pour comprendre où travaillent les agents et où retrouver le code.
- [Configurer le projet](projet.md) pour choisir la source, le nombre de spécialistes et les places disponibles.
- [Lire un ticket dans Suivi](interface.md) pour retrouver une preuve ou adresser une précision à un agent.
- [Débloquer un ticket](suivi.md) si une autorisation manque, si une preuve est incomplète ou si un dossier de travail est conservé.
