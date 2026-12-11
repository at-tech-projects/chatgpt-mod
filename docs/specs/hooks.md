# Spec — surfaces branchables et services du cœur

Règle : [ADR 0006](../adr/0006-regle-d-or.md). Décisions : [0010 pont](../adr/0010-pont-renderer-main.md), [0011 interception](../adr/0011-interception-du-trafic.md), [0012 événements](../adr/0012-evenements-et-niveaux-d-api.md), [0013 réglages](../adr/0013-reglages-persistes-et-page-parametres.md), [0014 panneaux et notifications](../adr/0014-panneaux-fenetres-et-notifications.md), [0022 onglets](../adr/0022-onglets-de-plugin-dans-la-barre-de-codex.md), [0023 persistance des onglets](../adr/0023-persistance-des-onglets-de-plugin.md). Recherche des onglets : [docs/research/tabs](../research/tabs/README.md). Recherche : [catalogue des surfaces](../research/hooks/README.md), [protocole app-server](../research/hooks/app-server-protocol.md). API des plugins : [plugin-api.md](plugin-api.md).

## Surfaces sur Codex 26.1201

| Surface                                     | API publique                                                                                                                | État sur 26.1201                                            | Vérifié en direct                                               |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------- |
| Barre de titre                              | `Anchors.Window.TitleBar`                                                                                                   | supportée                                                   | oui                                                             |
| Contrôles de fenêtre natifs                 | —                                                                                                                           | non supportée                                               | —                                                               |
| Sidebar : en-tête des projets               | `Anchors.Sidebar.ProjectsHeader`                                                                                            | supportée                                                   | oui                                                             |
| Sidebar : ligne de projet                   | `Anchors.Sidebar.ProjectRow` (`{projectId}`)                                                                                | supportée                                                   | oui (pastilles)                                                 |
| Sidebar : filtre                            | `Sidebar.addFilter`, `useSidebarFilter`                                                                                     | supportée                                                   | oui                                                             |
| Projets et chats                            | `useProjects()`, `useChats({projectId})`, `Workspace.refresh`                                                               | supportée                                                   | oui                                                             |
| Navigation principale (rail)                | `defineTab({ navigation })`                                                                                                 | supportée (entrée qui ouvre l'onglet en affichage complet)  | oui                                                             |
| Sidebar : sections, épinglés, ligne de chat | —                                                                                                                           | non supportée                                               | —                                                               |
| Menus contextuels projet/chat               | —                                                                                                                           | non supportée                                               | —                                                               |
| Composer : brouillon                        | `useComposer()` (`draft`, `setDraft`, `insert`)                                                                             | supportée                                                   | oui (insertion)                                                 |
| Composer : barre d'outils                   | `Anchors.Composer.Toolbar`                                                                                                  | supportée                                                   | oui                                                             |
| Prompt soumis                               | `Conversation.PromptSubmitted`                                                                                              | supportée                                                   | oui                                                             |
| Transformation du prompt avant envoi        | `transformPrompt`, `usePromptTransform`                                                                                     | supportée                                                   | oui (`::date` remplacé côté serveur)                            |
| Pièces jointes du composer                  | compteur dans `PromptSubmitted`                                                                                             | partielle                                                   | non                                                             |
| Actions sur un message                      | `Anchors.Message.Actions` (`{messageId, chatId, turnId, role}`)                                                             | supportée                                                   | oui                                                             |
| Flux de conversation                        | `Conversation.TurnStarted/TurnCompleted/ItemStarted/ItemCompleted/DiffUpdated/ChatStarted/ChatRenamed`, `useConversation()` | supportée                                                   | oui (tours, éléments) ; diff et renommage non déclenchés        |
| Approbations                                | `Conversation.ApprovalRequested` (observation)                                                                              | partielle                                                   | non (fixture seulement)                                         |
| Paramètres d'agent                          | `useAgentSettings()`, `AgentSettings.update({model, effort, speed})`                                                        | supportée (chat affiché), lecture seule pour permissions    | oui (effort lu puis changé, picker de l'app mis à jour)         |
| Panneau latéral                             | `definePanel`, `registerPanel`, `usePanel().open("side")`                                                                   | supportée                                                   | oui                                                             |
| Nouvelle fenêtre                            | `usePanel().open("window")`                                                                                                 | partielle (pas d'app-server dans la fenêtre, thème système) | oui (preview du design system)                                  |
| Onglets                                     | `defineTab`, `registerTab`, `useTabs()`, `useTab(tab)`, `useTabState(tab)`, `usePanel().open("tab")`                        | supportée (onglets du chat affiché)                         | oui (preview, exemple Notes, onglets de Codex listés et fermés) |
| Notifications                               | `Notifications`, `notify`, `useNotify` (+ `toast` du kit)                                                                   | supportée                                                   | oui (dans une fenêtre visible)                                  |
| Page Paramètres                             | entrée « Mods », `Anchors.Settings.Section`, `settingsSection`                                                              | supportée                                                   | oui (écriture dans config.json)                                 |
| Réglages persistés                          | `useSetting` → `config.json`                                                                                                | supportée                                                   | oui                                                             |
| Requêtes app-server                         | `AppServer`, `callAppServer`                                                                                                | supportée                                                   | oui                                                             |
| Interception de requêtes                    | `AppServer.interceptRequests`                                                                                               | supportée                                                   | oui (limite réécrite via le preload)                            |
| Partage / export                            | —                                                                                                                           | non étudiée                                                 | —                                                               |
| Réseau HTTP, IPC brut                       | —                                                                                                                           | non exposés (volontairement)                                | —                                                               |

Une ancre que le profil ne connaît pas renvoie `Unsupported` ; une ancre connue mais absente de l'écran n'a simplement pas d'instance. Les services se dégradent en `Loadable.unsupported`, `Support.Unsupported` ou en erreur typée, sans arrêter le plugin.

## Architecture du cœur

```mermaid
flowchart LR
  subgraph main[Main process]
    L[loader.cjs] -->|registerPreloadScript| P[preload.cjs]
    L --> B[bridge : settings-write, window-open]
    B --> C[(config.json)]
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
```

Fichiers de l'adaptateur : `profile-26-1201.ts` (sélecteurs, ancres, canaux), `prompt-calls-26-1201.ts` (appels RPC qui portent un prompt), `traffic*.ts`, `rpc-port.ts`, `conversation.ts`, `composer.ts`, `workspace.ts`, `agent-settings.ts`, `panels.ts`, `notifications.ts`, `settings*.ts`, `slots.ts`.

## Diagnostics

`bun run devtools status --port <port>` (vise désormais `index.html`) affiche l'état des plugins et `__chatgptMod.diagnostics()` : profil, ancres (`resolved`/`unresolved`/`unsupported` et nombre d'instances), présence du pont, panneau de la fenêtre, thème (`{ profile, source, missing }`), `codexUi` (glyphes de l'app fournis au kit, forme des boutons, bouton natif) et la liste des sondes. `__chatgptMod.probe("conformance" | "fidelity")` exécute les contrôles par build décrits dans [fidelity.md](fidelity.md) ; `bun run chatgpt-mod doctor` les lance sur une copie et écrit les rapports.

## Vérification en direct (copie isolée, port 9342)

Captures dans [docs/assets/hooks](../assets/hooks) :

- `settings-section.png` : page « Mods » des Paramètres, section générée, valeurs écrites dans `config.json` ;
- `composer-toolbar.png` : bouton du composer qui insère du texte, pastilles des projets ;
- `prompt-transform-events.png` : journal des tours (événements), boutons « Approfondir » sous les réponses, `::date` remplacé dans le message envoyé ;
- `agent-settings-titlebar.png` : modèle et effort dans la barre de titre ; effort changé par le plugin, repris par le sélecteur de l'app ;
- `side-panel.png` : panneau latéral d'un plugin ;
- `design-preview-window.png` : preview du design system dans sa propre fenêtre ;
- `notification-toast.png` : notification d'un plugin, déclenchée par un `turn/completed` synthétique.

Trois chats de test « [chatgpt-mod test] » (prompts triviaux, sans outils) ont été créés hors projet, renommés puis archivés. L'install sans `--dev` avec `CHATGPT_MOD_HOME`, `CHATGPT_MOD_PLUGINS` et `CHATGPT_MOD_CONFIG` a été vérifiée (journal du loader : dossiers isolés).

## Points ouverts

- Menus contextuels natifs (projet, chat) : intercepter `codex_desktop:show-context-menu` dans le preload pour ajouter des entrées.
- Paramètres d'agent du prochain nouveau chat (réécrire `startConversation`) et écriture des permissions.
- Répondre à une approbation depuis un plugin (`mcp-response` vers le serveur).
- Fenêtre séparée : thème courant de l'app et accès app-server (relais par la fenêtre d'origine).
- Formulaire de réglages généré avec les composants du kit UI (service du cœur).
- Ancre par ligne de chat, navigation builtin.
