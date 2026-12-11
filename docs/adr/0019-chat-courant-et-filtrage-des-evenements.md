# 0019 — Chat courant et filtrage des événements de conversation

- Statut : accepté (vérifié en direct sur Codex 26.1201.41126 le 2026-12-11)
- Date : 2026-12-11
- Remplace la dernière conséquence de : [0012](0012-evenements-et-niveaux-d-api.md)

## Contexte

Les événements `Conversation.*` remontaient tous les tours de la fenêtre : ceux des autres chats et les tours auxiliaires que l'app lance pour elle-même. Un plugin de notification affichait « Tour terminé » pour le titre automatique de chaque nouveau chat, et un journal du chat affiché mélangeait les chats. Les plugins n'avaient pas non plus de notion simple du « chat affiché ».

Observé en direct sur 26.1201 :

- le premier message d'un nouveau chat lance un tour sur un autre thread (titre automatique) ; ce thread n'est annoncé par aucun `thread/started` et n'apparaît ni dans la barre latérale ni dans `thread/list` ;
- les threads de l'app (`ephemeral`) et les sous-agents (`parentThreadId`) sont annoncés par `thread/started` avec ces champs ; un chat de l'utilisateur a `ephemeral: false` et `parentThreadId: null` ;
- un chat créé dans la fenêtre garde dans la barre latérale une clé client (`client-new-thread:<uuid>`) après la création du thread côté serveur ; le fil affiché porte, lui, l'id du serveur.

## Décision

**Champs communs** : chaque événement de chat (`TurnStarted`, `TurnCompleted`, `ItemStarted`, `ItemCompleted`, `DiffUpdated`, `ChatStarted`, `ChatRenamed`, `PromptSubmitted`, `ApprovalRequested`) porte `chatId`, `origin: "user" | "auxiliary"` et `active` (l'événement concerne le chat affiché dans cette fenêtre au moment où il arrive).

**Origine** (cœur) : un thread annoncé par `thread/started` est auxiliaire s'il est éphémère ou sous-agent. Un thread jamais annoncé est un chat de l'utilisateur seulement si la page le connaît : affiché, objet d'un prompt envoyé depuis cette fenêtre, présent dans la barre latérale ou dans les chats récents (`Workspace`) ; sinon il est auxiliaire. Un prompt est toujours d'origine utilisateur.

**Chat courant** : `useActiveChat()` rend l'id du chat affiché (null : accueil, Paramètres, nouveau chat) et `Conversation.ActiveChanged` (`{ chatId, previous }`) signale chaque changement ; `useConversation()` reste l'état complet. Un nouveau chat lancé depuis la fenêtre compte comme affiché dès son `thread/started`, avant que la page ne l'affiche. Une clé client de la barre latérale renvoie au fil affiché.

**Filtrage par défaut** : `on(event, handler, filter?)` et `useEvent(event, handler, filter?)` ne livrent que les tours de l'utilisateur, dans tous les chats. `{ scope: "active" }` limite au chat affiché ; `{ auxiliary: true }` ajoute les tours auxiliaires. Le filtre n'est accepté (au typage) que pour les événements de chat ; les événements des plugins et `ActiveChanged` ne sont jamais filtrés. Le bus brut (`Events.listen`) reste non filtré pour les usages avancés.

Raisons du défaut : un notificateur de fin de tour veut aussi les chats en arrière-plan (c'est son intérêt principal), aucun plugin connu ne veut les tours de titre, et le chat affiché n'est qu'à une option.

## Conséquences

- Les exemples suivent : `turn-notifier` garde le défaut (tous les chats, sans auxiliaires) ; `turn-log` passe à `scope: "active"` et journalise `ActiveChanged`.
- Le kit de test émet des charges complètes (`origin`, `active`) et `showChat(chatId)` change le chat affiché en émettant `ActiveChanged`.
- Le doctor vérifie `chat.active` (aucun chat à l'accueil), `chat.listed` (chats de la barre latérale reconnus) et `chat.origin` (drapeaux de `thread/started` décodés dans la session).
- Un thread que la page ne connaît pas encore (un chat ancien qui tourne en arrière-plan, hors des chats récents) est classé auxiliaire : c'est l'erreur la moins gênante pour un notificateur.

## Alternatives écartées

- Filtrer dans le cœur et ne jamais émettre les tours auxiliaires : un plugin de diagnostic ne pourrait plus les voir.
- Des événements distincts pour les tours auxiliaires : double l'API pour un cas rare.
- Défaut `scope: "active"` : un notificateur oublierait les chats en arrière-plan sans le savoir.
- Interroger `thread/read` pour chaque thread inconnu : retarde les événements et échoue sur les threads éphémères.
