# ADR 0032 · Session encadrée depuis l’écran Nouveau chat

Décision du 13 décembre 2026. Complète [le contrôle local](0028-controle-local.md) et [la règle d’or](0006-regle-d-or.md).

## Contexte

Le contrôle local s’applique à l’ouverture d’un fil : le moteur refuse de l’ajouter à un chat déjà chargé. Orchestrator demandait donc un chat d’origine au repos, puis créait une seconde conversation encadrée. Ce chat d’origine ne servait qu’à fournir le dossier du projet et le modèle. Sur l’écran Nouveau chat d’un projet sans conversation, aucune commande Orchestrator n’apparaissait.

## Décision

- L’ancre `Anchors.NewChat.Setup` place une commande dans la ligne de réglages de l’écran Nouveau chat, à droite du projet. Elle disparaît au démarrage du chat. Un réglage posé là ne vaut que pour le chat à créer.
- `Composer.claimNewChat(handler)` laisse un plugin, un seul à la fois, recevoir l’envoi de cet écran à la place de Codex. L’adaptateur capte les deux chemins de Codex 26.1209 : l’événement `submit` de l’émetteur du compositeur (Entrée, raccourci configuré) et le clic du bouton d’envoi. Il rétablit l’émetteur à la libération. Le brouillon n’est vidé que si le plugin prend le message.
- `Sessions.createGuardedAt({ cwd, model, name? })` crée le même parent encadré que `createGuarded`, sans chat source. Toute réponse autre qu’un nouveau chat `guarded` échoue.
- `ChatNavigation.open({ from: null, to })` quitte l’écran Nouveau chat, uniquement depuis la route d’accueil et sans chat affiché.
- Orchestrator en tire un switch désactivé par défaut. Activé, le premier message crée la session encadrée, l’ouvre avec **Suivi**, devient le premier ticket et lance son cadrage.

## Conséquences

Le parcours depuis un chat existant reste disponible et inchangé. La capture de l’envoi dépend de deux détails de Codex 26.1209 décrits dans son [profil](../../packages/codex-adapter/src/profiles/26-1209/new-chat.ts). Sur un autre build, l’ancre et la prise répondent `Unsupported` et Codex garde son envoi. Les pièces jointes et la mise en forme du message ne sont pas transmises. Avec une source GitHub, l’envoi crée une issue.
