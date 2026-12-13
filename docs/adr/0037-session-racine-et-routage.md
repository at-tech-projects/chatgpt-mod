# ADR 0037 · La session racine pilote l’orchestration

Décision du 13 décembre 2026. Remplace l’ADR 0032. Complète [le contrôle local](0028-controle-local.md) et [la règle d’or](0006-regle-d-or.md).

## Décision

La session principale sert de routeur. Elle reçoit le premier message et les suivants, aide à choisir le sujet, renseigne sur les tickets, prépare les besoins et propose le ticket à lancer. Une question reste dans la conversation. La création, la modification et le lancement ont chacun leur propre commande dans la racine. Le texte d’une réponse peut préremplir un formulaire ou désigner une cible à vérifier. Il ne vaut jamais autorisation d’écrire dans la source ou de déléguer.

Une fois le lancement demandé, le moteur d’orchestration vérifie la source, la version du ticket, le contrôle local et l’accès au dépôt. Il délègue les étapes aux enfants et remonte les décisions à la racine. La distinction entre un message utilisateur et une demande technique de création d’enfant reste indispensable.

## Entrée depuis Nouveau chat

- L’ancre `Anchors.NewChat.Setup` place une commande dans la ligne de réglages de l’écran Nouveau chat, à droite du projet. Elle disparaît au démarrage du chat. Un réglage posé là ne vaut que pour le chat à créer.
- `Composer.claimNewChat(handler)` laisse un plugin, un seul à la fois, recevoir l’envoi de cet écran à la place de Codex. L’adaptateur capte les deux chemins de Codex 26.1209 : l’événement `submit` de l’émetteur du compositeur (Entrée, raccourci configuré) et le clic du bouton d’envoi. Il rétablit l’émetteur à la libération. Le brouillon n’est vidé que si le plugin prend le message.
- `Sessions.createGuardedAt({ cwd, model, name? })` crée le même parent encadré que `createGuarded`, sans chat source. Toute réponse autre qu’un nouveau chat `guarded` échoue.
- `ChatNavigation.open({ from: null, to })` quitte l’écran Nouveau chat, uniquement depuis la route d’accueil et sans chat affiché.
- Avec Orchestrator activé, le premier envoi démarre un tour de discussion dans la nouvelle racine après vérification de la garde. Le premier tour utilise `startGuardedDiscussion` et le [modèle compatible v1](../specs/coordination-models.md), car le moteur fixe le protocole de délégation dès la première question. Le suivi réserve ensuite la délégation. Les échanges suivants passent par le compositeur natif. La réservation bloque les tours ordinaires lancés par les plugins. Elle laisse les échanges de la personne avec le routeur disponibles.

## Conséquences

Le parcours depuis un chat existant reste disponible et inchangé. La capture de l’envoi dépend de deux détails de Codex 26.1209 décrits dans son [profil](../../packages/codex-adapter/src/profiles/26-1209/new-chat.ts). Sur un autre build, l’ancre et la prise répondent `Unsupported` et Codex garde son envoi. Les pièces jointes et la mise en forme du message ne sont pas transmises.

Le contexte du suivi envoyé au modèle fait partie de la conversation. Il est limité aux titres, numéros publics, états et étapes connus. En cas de réponse perdue au premier tour, le brouillon reste disponible et la personne vérifie la session avant tout nouvel envoi. Le plugin ne réémet rien automatiquement.

## Droits de la racine

Le parent reste en lecture seule avec réseau restreint. Le hook local autorise uniquement la délégation au message fixe. Les consignes lui demandent de répondre en prose et de confier le code aux enfants. Le moteur peut transmettre ces consignes aux enfants. Elles distinguent donc le dossier du projet et le worktree attribué par l’hôte. L’identité de la session, les permissions et le hook contrôlent les outils indépendamment de ce que dit le modèle. Aucun filtre de sortie du moteur ne garantit l’absence absolue d’extraits de code dans une réponse libre.
