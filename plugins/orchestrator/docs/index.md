# Piloter un premier ticket avec Orchestrator

Vous pouvez préparer un ticket sans ouvrir de chat ou discuter du besoin avant de l’enregistrer. Dans les deux cas, vous décidez quand lancer les agents.

## Partir du projet sans créer de chat

Dans la barre latérale, ouvrez le menu **…** du projet, puis **Mods › Détails du projet**. Dans **Tickets**, choisissez **Nouveau ticket** ou ouvrez une fiche. Pour passer à la discussion, choisissez **Ouvrir une session de pilotage** dans la fiche. Vérifiez le titre du ticket dans **Suivi** avant de le lancer.

Le [guide des tickets](tickets.md) explique comment joindre une capture, garder un brouillon, définir des prérequis et retrouver un ticket archivé.

## Partir de Nouveau chat

1. Dans **Paramètres › Mods › Orchestrator**, vérifiez le **Projet** et la **Source**. Pour un premier essai, gardez **SQLite local** et le cadrage **Simple**. Cliquez sur **Enregistrer** si vous modifiez les réglages.
2. Dans **Nouveau chat**, choisissez la racine d’un dépôt Git local qui contient déjà un commit. Activez **Orchestrator** près du projet. Ce choix vaut pour ce nouveau chat uniquement. Le contrôle local est expérimental sur Codex **26.1209.22210** sous Windows et macOS. Sur Mac, vérifiez le [profil de développement](projet.md).
3. Demandez par exemple « Quels tickets attendent ma décision ? ». L’envoi ouvre la conversation principale avec **Suivi**. Vérifiez le badge **Contrôle local actif**. Le premier message passe en texte simple, sans pièce jointe. Sa première ligne donne le nom du chat. Le premier échange peut utiliser un modèle de coordination différent. Les suivants reprennent le modèle choisi.

La conversation principale a pour consigne de répondre dans votre langue, en citant le titre exact du ticket. Elle donne d’abord le résultat, puis propose une action ou pose une question courte. Demandez les détails techniques si nécessaire. Le code revient aux agents. Le contrôle local limite les outils de la conversation et les écritures dans le dépôt, sans filtrer le texte des réponses.

## Vous avez une idée, sans ticket

Écrivez votre problème dans le chat. Si vous dites « Je perds le fil quand je change de conversation », la discussion peut vous aider à distinguer un brouillon perdu d’une position de lecture oubliée. Dans **Suivi › Affiner un besoin**, notez votre choix et un exemple à vérifier. Vous pouvez [reprendre la fiche ou préparer plusieurs tickets](refinement.md). La commande **Explorer en lecture seule** confie une question sur le projet à un agent sans lancer de ticket.

## Transformer une réponse en ticket

Demandez par exemple « Propose un titre et des critères vérifiables pour retrouver mon brouillon ». Attendez la fin de la réponse, puis dépliez la barre au-dessus de la saisie.

- **Créer depuis la réponse** préremplit le titre et la description. Relisez-les, puis choisissez **Créer**. Pour partir d’une fiche vide, utilisez **Suivi › Ajouter › Nouveau ticket**.
- Pour compléter un ticket ouvert, vérifiez le titre proposé ou utilisez **Choisir un ticket**. **Ajouter au ticket** place la réponse à la suite de la description. Ajustez le texte, puis choisissez **Enregistrer**. Pour guider un agent déjà au travail, utilisez [Préciser à l’agent](interface.md).

Avec **GitHub Issues**, vérifiez le dépôt avant **Créer sur GitHub** ou **Enregistrer sur GitHub**. Ces commandes publient vos changements. Un message dans le chat ne crée ni ne modifie de ticket.

## Lancer et valider

1. Une fois la réponse terminée, vérifiez le titre et [le mode d’approbation](projet.md) dans **Suivi**, puis choisissez **Lancer**. La mention **Lancement en cours…** indique que la demande est prise en charge. Vous pouvez déjà lancer un autre ticket prêt. Il partira ensuite, comme l’explique [Lancer plusieurs tickets](suivi.md#lancer-plusieurs-tickets). Si Codex demande l’accès au dépôt, vérifiez le dossier. **Annuler** laisse le ticket disponible.
2. Si une [question de l’agent](questions.md) apparaît, choisissez **Je veux en discuter** ou répondez directement. Pour une [demande native de Codex](attentes.md), agissez sur sa carte. Une fois la spécification disponible, choisissez **Relire la spécification** avec le réglage initial. Si un critère manque, choisissez **Demander une correction** directement dans la fenêtre de relecture.
3. **Valider** autorise le développement, puis les tests et la revue. Le code reste sur une branche locale. Vous pouvez continuer à discuter pendant le cycle. L’étape suivante peut attendre la fin d’une réponse sans que vous ayez à relancer le ticket.
4. Une fois le ticket **Terminé**, choisissez [Intégrer](suivi.md#intégrer-un-ticket-terminé) pour avancer la branche de départ de votre dépôt local. Un ticket qui dépend d’autres tickets part de leur code revu sans que vous ayez à le fusionner.

## Préparer un lot depuis un chat existant

1. Dans l’en-tête du chat, ouvrez **Orchestrator**, puis **Ajouter › Nouveau ticket**. Vous pouvez préparer plusieurs tickets. Le chat conserve ses permissions.
2. Quand le chat est au repos, dépliez **Session distincte avec contrôle local**. Choisissez la [capacité de la nouvelle session](projet.md), puis **Créer la session encadrée**. Vérifiez **Contrôle local actif** dans la nouvelle conversation.
3. Dans **Suivi › Ajouter › Préparer un lot**, cochez les tickets disponibles et vérifiez le nombre indiqué sur le bouton de lancement. Pour prendre tous les tickets dont les prérequis sont terminés, choisissez **Lancer les tickets prêts** dans l’onglet **Tickets**. Avec le réglage initial, chaque spécification attendra votre décision.

## En cas de doute

- **Session encadrée non créée.** Le texte reste dans le champ. Vérifiez le projet et la version de Codex.
- **Premier envoi non confirmé.** Ouvrez la session créée depuis la barre latérale et vérifiez son historique avant de renvoyer le brouillon.
- **Session créée.** Si le chat ne change pas, ouvrez la nouvelle conversation dans la barre latérale.

[Lire le résumé et les preuves](interface.md) · [Débloquer un ticket](suivi.md) · [Suivre le parcours en cinq schémas](parcours.md)
