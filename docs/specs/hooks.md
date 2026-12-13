# Spec — surfaces branchables et services du cœur

Règle : [ADR 0006](../adr/0006-regle-d-or.md). Décisions : [0010 pont](../adr/0010-pont-renderer-main.md), [0011 interception](../adr/0011-interception-du-trafic.md), [0012 événements](../adr/0012-evenements-et-niveaux-d-api.md), [0013 réglages](../adr/0013-reglages-persistes-et-page-parametres.md), [0014 panneaux et notifications](../adr/0014-panneaux-fenetres-et-notifications.md), [0020 menus contextuels](../adr/0020-menus-contextuels-natifs.md), [0021 fenêtres et raccourcis](../adr/0021-controles-de-fenetre-et-raccourcis.md), [0018 approbations](../adr/0018-reponses-des-plugins-aux-approbations.md), [0019 chat courant et filtrage](../adr/0019-chat-courant-et-filtrage-des-evenements.md), [0022 onglets](../adr/0022-onglets-de-plugin-dans-la-barre-de-codex.md), [0023 persistance des onglets](../adr/0023-persistance-des-onglets-de-plugin.md). Recherche des onglets : [docs/research/tabs](../research/tabs/README.md). Recherche : [catalogue des surfaces](../research/hooks/README.md), [protocole app-server](../research/hooks/app-server-protocol.md). API des plugins : [plugin-api.md](plugin-api.md).

## Surfaces sur Codex 26.1201

| Surface                                                                            | API publique                                                                                                                                                                       | État sur 26.1201                                                                         | Vérifié en direct                                                              |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Barre de titre de l'écran (en-tête du chat ou de la page)                          | `Anchors.Window.TitleBar`                                                                                                                                                          | supportée                                                                                | oui                                                                            |
| Barre de titre de la fenêtre (bande du haut, avant les boutons système)            | `Anchors.Window.CaptionBar` (hôte `no-drag` dans la région `drag`)                                                                                                                 | supportée                                                                                | oui (bouton épingle)                                                           |
| Contrôles de fenêtre (réduire, agrandir, plein écran, premier plan, focus, taille) | `useWindowState`, `useWindowControls`, `controlWindow` (fenêtre courante ou fenêtre de panneau)                                                                                    | supportée                                                                                | oui (premier plan, état observé)                                               |
| Raccourcis de fenêtre                                                              | `addShortcut`, `useWindowShortcut` (avant les commandes de l'app)                                                                                                                  | supportée                                                                                | oui (Ctrl+Alt+T)                                                               |
| Sidebar : en-tête des projets                                                      | `Anchors.Sidebar.ProjectsHeader`                                                                                                                                                   | supportée                                                                                | oui                                                                            |
| Sidebar : ligne de projet                                                          | `Anchors.Sidebar.ProjectRow` (`{projectId}`)                                                                                                                                       | supportée                                                                                | oui (pastilles)                                                                |
| Sidebar : filtre                                                                   | `Sidebar.addFilter`, `useSidebarFilter`                                                                                                                                            | supportée                                                                                | oui                                                                            |
| Projets et chats                                                                   | `useProjects()`, `useChats({projectId})`, `Workspace.refresh`                                                                                                                      | supportée                                                                                | oui                                                                            |
| Navigation principale (rail)                                                       | `defineTab({ navigation })`                                                                                                                                                        | supportée (entrée qui ouvre l'onglet en affichage complet)                               | oui                                                                            |
| Sidebar : sections, épinglés, ligne de chat                                        | —                                                                                                                                                                                  | non supportée                                                                            | —                                                                              |
| Menus contextuels : chat, projet                                                   | `contextMenu.add`, `useContextMenuItem` (cibles `chat`, `project`), menu Radix de la page                                                                                          | supportée                                                                                | oui (section « Mods », sous-menu)                                              |
| Menus contextuels : lien                                                           | idem (cible `link`), menu natif décrit par la page                                                                                                                                 | supportée                                                                                | non (fixture ; interception vérifiée par la conformité)                        |
| Menus contextuels : message, composer, sélection                                   | idem (cibles `message`, `composer`, `selection`), menu construit par le main                                                                                                       | supportée                                                                                | oui (menu de l'app complété, compteurs du main)                                |
| Composer : brouillon                                                               | `useComposer()` (`draft`, `setDraft`, `insert`)                                                                                                                                    | supportée                                                                                | oui (insertion)                                                                |
| Composer : barre d'outils                                                          | `Anchors.Composer.Toolbar`                                                                                                                                                         | supportée                                                                                | oui                                                                            |
| Prompt soumis                                                                      | `Conversation.PromptSubmitted`                                                                                                                                                     | supportée                                                                                | oui                                                                            |
| Transformation du prompt avant envoi                                               | `transformPrompt`, `usePromptTransform`                                                                                                                                            | supportée                                                                                | oui (`::date` remplacé côté serveur)                                           |
| Pièces jointes du composer                                                         | compteur dans `PromptSubmitted`                                                                                                                                                    | partielle                                                                                | non                                                                            |
| Actions sur un message                                                             | `Anchors.Message.Actions` (`{messageId, chatId, turnId, role}`)                                                                                                                    | supportée                                                                                | oui                                                                            |
| Flux de conversation                                                               | `Conversation.TurnStarted/TurnCompleted/ItemStarted/ItemCompleted/DiffUpdated/ChatStarted/ChatRenamed` (origine utilisateur ou auxiliaire, `scope: "active"`), `useConversation()` | supportée                                                                                | oui (tours, éléments, tour de titre filtré) ; diff et renommage non déclenchés |
| Chat affiché                                                                       | `useActiveChat()`, `Conversation.ActiveChanged`                                                                                                                                    | supportée                                                                                | oui (y compris un nouveau chat lancé depuis la fenêtre)                        |
| Approbations                                                                       | `Conversation.ApprovalRequested` (observation), `onApproval` (réponse), `useApprovalLog()`                                                                                         | supportée (commande, fichiers, permissions ; la carte de Codex s'affiche puis disparaît) | oui (refus et approbation par plugin)                                          |
| Paramètres d'agent                                                                 | `useAgentSettings()`, `AgentSettings.update({model, effort, speed})`                                                                                                               | supportée (chat affiché), lecture seule pour permissions                                 | oui (effort lu puis changé, picker de l'app mis à jour)                        |
| Panneau latéral                                                                    | `definePanel`, `registerPanel`, `usePanel().open("side")`                                                                                                                          | supportée                                                                                | oui                                                                            |
| Nouvelle fenêtre                                                                   | `usePanel().open("window")`                                                                                                                                                        | partielle (pas d'app-server dans la fenêtre, thème système)                              | oui (preview du design system)                                                 |
| Onglets                                                                            | `defineTab`, `registerTab`, `useTabs()`, `useTab(tab)`, `useTabState(tab)`, `usePanel().open("tab")`                                                                               | supportée (onglets du chat affiché)                                                      | oui (preview, exemple Notes, onglets de Codex listés et fermés)                |
| Notifications                                                                      | `Notifications`, `notify`, `useNotify` (+ `toast` du kit)                                                                                                                          | supportée                                                                                | oui (dans une fenêtre visible)                                                 |
| Page Paramètres                                                                    | entrée « Mods », `Anchors.Settings.Section`, `settingsSection`                                                                                                                     | supportée                                                                                | oui (écriture dans config.json)                                                |
| Réglages persistés                                                                 | `useSetting` → `config.json`                                                                                                                                                       | supportée                                                                                | oui                                                                            |
| Requêtes app-server                                                                | `AppServer`, `callAppServer`                                                                                                                                                       | supportée                                                                                | oui                                                                            |
| Interception de requêtes                                                           | `AppServer.interceptRequests`                                                                                                                                                      | supportée                                                                                | oui (limite réécrite via le preload)                                           |
| Partage / export                                                                   | —                                                                                                                                                                                  | non étudiée                                                                              | —                                                                              |
| Réseau HTTP, IPC brut                                                              | —                                                                                                                                                                                  | non exposés (volontairement)                                                             | —                                                                              |

Une ancre que le profil ne connaît pas renvoie `Unsupported` ; une ancre connue mais absente de l'écran n'a simplement pas d'instance. Les services se dégradent en `Loadable.unsupported`, `Support.Unsupported` ou en erreur typée, sans arrêter le plugin.

## Architecture du cœur

```mermaid
flowchart LR
  subgraph main[Main process]
    L[loader.cjs] -->|registerPreloadScript| P[preload.cjs]
    L --> B[bridge : settings-write, window-open]
    B --> C[(config.json)]
    L --> N[native-bridge : menus, fenêtres, raccourcis]
    N --> E[Menu.prototype.popup, before-input-event, BrowserWindow]
  end
  subgraph page[Page app:// — monde principal]
    H[renderer-host] --> A[codex-adapter]
    A --> T[traffic : messages window]
    A --> R[rpc-port : MessagePort.postMessage]
    A --> D[DOM : ancres, sidebar, Paramètres]
    A --> S[services SDK]
    S --> PL[plugins]
  end
  P -.->|__chatgptModBridge| A
  P -.->|intercept message-from-view| T
  P -.->|intercept + interceptReply show-context-menu| A
```

Fichiers de l'adaptateur : `profile-26-1201.ts` (sélecteurs, ancres, canaux), `profile-26-1201-menus.ts` (cibles des menus, menus de la page, menus natifs), `prompt-calls-26-1201.ts` (appels RPC qui portent un prompt), `traffic*.ts`, `rpc-port.ts`, `conversation.ts`, `composer.ts`, `workspace.ts`, `agent-settings.ts`, `panels.ts`, `notifications.ts`, `settings*.ts`, `slots.ts`, `context-menu/`, `window-control.ts`, `shortcuts.ts`. Côté main : `loader/src/main/native-bridge.ts` et les adaptateurs `electron-menu.ts`, `electron-window.ts`, `electron-shortcuts.ts`.

## Diagnostics

`bun run devtools status --port <port>` (vise désormais `index.html`) affiche l'état des plugins et `__chatgptMod.diagnostics()` : profil, ancres (`resolved`/`unresolved`/`unsupported` et nombre d'instances), présence du pont, panneau de la fenêtre, thème (`{ profile, source, missing }`), `codexUi` (glyphes de l'app fournis au kit, forme des boutons, bouton natif) et la liste des sondes. `__chatgptMod.probe("conformance" | "fidelity")` exécute les contrôles par build décrits dans [fidelity.md](fidelity.md) ; `bun run chatgpt-mod doctor` les lance sur une copie et écrit les rapports.

## Vérification en direct (copie isolée, port 9342)

Captures dans [docs/assets/hooks](../assets/hooks) :

- `settings-section.png` : section générée dans la page « Mods », valeurs écrites dans `config.json` (présentation antérieure à l’[ADR 0031](../adr/0031-page-mods-en-liste.md), qui donne une page à chaque mod) ;
- `composer-toolbar.png` : bouton du composer qui insère du texte, pastilles des projets ;
- `prompt-transform-events.png` : journal des tours (événements), boutons « Approfondir » sous les réponses, `::date` remplacé dans le message envoyé ;
- `agent-settings-titlebar.png` : modèle et effort dans la barre de titre ; effort changé par le plugin, repris par le sélecteur de l'app ;
- `side-panel.png` : panneau latéral d'un plugin ;
- `design-preview-window.png` : preview du design system dans sa propre fenêtre ;
- `notification-toast.png` : notification d'un plugin, déclenchée par un `turn/completed` synthétique.

Trois chats de test « [chatgpt-mod test] » (prompts triviaux, sans outils) ont été créés hors projet, renommés puis archivés. L'install sans `--dev` avec `CHATGPT_MOD_HOME`, `CHATGPT_MOD_PLUGINS` et `CHATGPT_MOD_CONFIG` a été vérifiée (journal du loader : dossiers isolés).

Menus, fenêtres et raccourcis (copie isolée `chatgpt-mod-native`, port 9352, 2026-12-11), captures dans [docs/assets/native](../assets/native) :

- `context-menu-react.png` : clic droit réel sur une ligne de chat, section « Mods » aux classes de l'app, sous-menu déplié ;
- `caption-bar-pin.png` : bouton du plugin dans la bande du haut, état « au premier plan » relu par `useWindowState` ;
- menu construit par le main : clic droit réel sur un message, entrées préparées par la page puis ajoutées au menu de l'app (`native-info` : `prepared 1, appended 1`) ;
- Ctrl+Alt+T intercepté par le main avant l'app, quatre bascules successives cohérentes ; Ctrl+J reste livré à la page ; une action non déclarée (`set-opacity`) est rejetée par le schéma côté main ;
- `doctor --attach` : `menu.react`, `menu.page`, `menu.main`, `window.state`, `shortcuts.main`, `anchor.window.caption-bar`, `window.caption-bar.region` tous `ok`.

Aucun chat n'a été modifié : seul un chat existant a été ouvert en lecture, et aucune entrée n'a été choisie dans un menu natif.

Approbations et chat courant (copie isolée `chatgpt-mod-conversation`, port 9351, 2026-12-11), captures dans [docs/assets/conversation](../assets/conversation) :

- `approval-denied-by-plugin.png` : `echo chatgpt-mod` demandé hors bac à sable dans un chat en « Demander l'approbation » ; `example-approval-guard` (liste des refus réglée sur cette commande) refuse : la carte disparaît, notification « Commande refusée par example-approval-guard », tour interrompu (la requête n'offrait que `accept` et `cancel`) ;
- `approval-allowed-by-plugin.png` : même demande après remise à zéro du réglage ; le plugin approuve, la commande tourne hors bac à sable sans carte ;
- `turn-log-active-chat.png` : journal des tours en `scope: "active"` ; le tour de titre automatique (thread jamais annoncé) n'apparaît pas, le nouveau chat est suivi avant que la barre latérale ne donne son id serveur ;
- console : `[chatgpt-mod] command "echo chatgpt-mod": deny by example-approval-guard` puis `allow`.

Trois chats de test ont été créés hors projet (le troisième par erreur, après un rechargement revenu sur l'accueil), renommés « [chatgpt-mod test] … » puis archivés.

## Points ouverts

- Menus contextuels : navigation au clavier (flèches) des entrées ajoutées aux menus rendus par la page ; un menu natif de lien ouvert pour de vrai reste à vérifier en direct (couvert par fixture).
- Fenêtres de panneaux : pas d'ancre de barre de titre (cadre système).
- Paramètres d'agent du prochain nouveau chat (réécrire `startConversation`) et écriture des permissions.
- Approbations : la carte de Codex apparaît le temps de la décision du plugin (pas de rétention possible sur 26.1201) ; délai de 3 s non réglable ; questions `user-input` et élicitations MCP en observation seulement ; un thread inconnu de la page (chat ancien hors des récents) est classé auxiliaire.
- Fenêtre séparée : thème courant de l'app et accès app-server (relais par la fenêtre d'origine).
- Formulaire de réglages généré avec les composants du kit UI (service du cœur).
- Ancre par ligne de chat, navigation builtin.
