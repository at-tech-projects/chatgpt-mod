# Onglets et navigation de Codex 26.1201 — recherche

Les captures et les structures ci-dessous proviennent du build Windows étudié. Le [test du service d’onglets](../../../packages/codex-adapter/test/tabs/tabs.test.tsx) exerce le comportement sur fixture. Il ne reproduit ni le gestionnaire de fenêtres macOS ni une migration des dispositions réelles.

Build étudié : app 26.1201.41126 (paquet Store 26.1201.5006.0). Sources : extraction en lecture seule de `webview.asar` (`work/extracted/26.1201.41126/webview/webview/assets/async/710843.*.js`, modules `ZU27`, `EpL9`, `YnF4`, `dPKx`, `TZUK`), catalogues de messages (`assets/locales/fr-FR.keys.*`), observation en direct dans la copie isolée (`CHATGPT_MOD_HOME=%LOCALAPPDATA%\chatgpt-mod-tabs`, port 9353) le 11 décembre 2026. Les noms minifiés cités servent à retrouver le code ; le cœur ne les utilise pas (il reconnaît les objets par leur forme, voir [ADR 0022](../../adr/0022-onglets-de-plugin-dans-la-barre-de-codex.md)).

## Ce qu'est un onglet dans Codex

Les onglets appartiennent à un **chat** (« Onglets de chat »), y compris au brouillon de l'accueil. Chaque chat a sa barre d'onglets à droite de la conversation : Modifications (revue), navigateur intégré, terminal, fichiers, « Nouvel onglet » (lanceur), apps MCP, Espace… Le chat lui-même apparaît comme un pseudo-onglet « Chat » en affichage complet. Deux dispositions : **fractionnée** (`split`, chat à gauche et contenu à droite) et **complète** (`full`, l'onglet actif occupe la fenêtre et le composer flotte en bas). Le réglage « Affichage complet par défaut » (`settings.general.defaultWorkspaceFullView`) choisit la disposition à l'ouverture du premier onglet d'un nouveau chat ; « Confirmation avant la fermeture d'une fenêtre » avertit quand le raccourci de fermeture d'onglet fermerait la fenêtre.

### Le store d'un chat (scope)

L'état de l'interface vit dans des **atomes** (store maison proche de Jotai) lus et écrits à travers un **scope** : objet `{ get(atome, clé?), set(atome, …), watch(fn), when(fn), chain, query, value }`. Le scope du chat est fourni par un contexte React au-dessus de la vue principale ; sa `value` décrit la route :

| Clé de `value`                                                                      | Exemple (accueil)                                                     |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `clientThreadId`                                                                    | `client-new-thread:<uuid>` (nouveau à chaque chargement de l'accueil) |
| `routeConversationId`                                                               | `null` sur l'accueil, l'id du chat sinon                              |
| `routeKind`, `routeTemplate`, `pathname`, `search`                                  | `home`, `/`, `/`, `""`                                                |
| `homeDraftClientThreadId`, `projectContext`, `restoreSavedTabLayout`, `shellRootId` | —                                                                     |

### Le contrôleur de panneau d'onglets

Une fabrique (`function({panelId, getPanelOpenSignal, setPanelOpen, singleTab})`, module `ZU27`) crée un contrôleur par panneau ; un seul existe sur ce build, `panelId: "right"`, exporté sous `It`. Ses 42 propriétés ne sont pas minifiées. Toutes les méthodes prennent le scope du chat en premier argument :

| Propriété                                                                                                        | Rôle                                                                       |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `openTab(scope, type, options)`                                                                                  | ouvre ou remplace un onglet ; renvoie son id                               |
| `closeTab(scope, id, {recordCloseUndo})`, `closeAllTabs`, `closeOtherTabs`, `closeTabsToRight`, `closeActiveTab` | fermeture (avec `onBeforeClose` et confirmation pour les onglets épinglés) |
| `activateTab(scope, id)`, `activateAdjacentTab`                                                                  | sélection                                                                  |
| `tabs$`, `tabIds$`, `tabById$`, `activeTab$`, `tabStateById$`                                                    | atomes de la barre (ordre, onglets, actif, état)                           |
| `updateTab`, `updateTabState`, `resetTabState`, `pinTab`, `reorderTab`                                           | mise à jour                                                                |
| `openPendingTab`, `replaceTabContent`, `transferTabsToScope`, `moveTabToConversation`, `detachTabForTransfer`    | restauration et déplacements entre chats et fenêtres                       |

**Type d'onglet** (`type`, 2ᵉ argument) : `{ kind, Component, isAvailable(scope, props), getId?, getTitle?, getIcon?, defaultState?, durableRoute?, retainWhileInactive?, showInNewTabLauncher?, dropDestinations, canUndoClose?, closeOnEscape? }`.

**Options** (3ᵉ argument) : `id`, `kind`, `title`, `titleContent`, `icon` (élément React), `props`, `revealAndFocus`, `isClosable`, `isPreview`, `insertPosition`, `openerTabId`, `defaultState`, `durableRoute`, `onClose`, `onActivate`, `onBeforeClose`, `replaceTabId`, `requiresWorkspaceReady`, `tooltip`, `trailingContent`…

Le `Component` est rendu par le React de Codex avec `{ ...props, tabId, isActive, isVisible, onClose, renderSlots, tabState, setTabState }` : chaque onglet a un **état** en mémoire (`tabState`) qui survit aux changements d'onglet mais pas au rechargement.

### Registre des types et persistance

Un module (`EpL9`) tient le registre des types par `kind` : `v(kind, Component, options)` déclare un type, `nO(type)` l'enregistre s'il est nouveau, `Br(kind)` le lit (`function l(e){return o.get(e)}`). Les types déclarent une `durableRoute` `{ version, serialize(scope, props, route), restore(request), shouldPersist?, canPersistWithoutInitialRoute? }`.

À chaque changement, l'app capture la disposition du chat (`captureThreadTabRouteCheckpoint`) : `{ routes: [{ tabId, kind, payloadVersion, params }], topology: { right: { tabIds, activeTabId, open }, layoutMode, tabsHidden, focusArea, tabTitles… } }`. Elle l'écrit dans **`~/.codex/.codex-global-state.sqlite`** (atome `thread-workspace-draft-tabs-v1` pour les brouillons, par conversation sinon), donc dans les données **partagées avec l'app officielle**. Au chargement d'un chat, chaque route est rouverte par la `restore` de son type ; une route dont le type est inconnu devient un onglet de remplacement `kind: "unrestored-route"` (« Onglet indisponible », « Type d'onglet enregistré : {routeKind} »). Le même mécanisme sert à « Rouvrir l'onglet fermé du panneau ».

### Disposition et barre

| Élément DOM                                              | Rôle                                                            |
| -------------------------------------------------------- | --------------------------------------------------------------- |
| `[data-app-shell-tab-strip-controller="right"]`          | la barre d'onglets                                              |
| `[data-app-shell-tab-controller="right"][data-tab-id]`   | un onglet (titre en texte)                                      |
| `[data-app-shell-workspace-layout="split"\|"full"]`      | disposition courante                                            |
| `[data-app-shell-workspace-layout-toggle="right-panel"]` | bouton « Afficher en plein écran » / « Quitter le plein écran » |
| `[data-app-shell-main-surface]`                          | vue principale (le scope du chat est au-dessus)                 |

### Navigation principale (rail gauche)

Le rail `nav[aria-label="Navigation dans l'application"]` liste des boutons `[data-sidebar-destination="builtin:<id>"]` : `home` (dans son propre conteneur), `space`, `automations` (« Planifié »), `customize` (« Plugins »), `pull-requests` (« Revue de code ») ; plus bas dans la barre latérale, les chats « Dot » ont aussi des destinations `builtin:orbit:<id>`. Les destinations sont rendues par le `Button` de Codex (`color=secondary`, `variant=ghost`, `size=xl`, `iconSize=lg`, `uniform`) avec une infobulle ; leur liste est codée en dur dans le bundle, sans registre ouvert.

## Ce qui a été vérifié en direct

- Le cache de modules ([0016](../../adr/0016-composants-codex-reutilises.md)) donne le contrôleur (`panelId: "right"`, reconnu par `openTab`/`closeTab`/`activateTab`/`tabs$`/`activeTab$`) et le registre (reconnu par une fonction de lecture pure qui renvoie le type `unrestored-route`).
- Le scope du chat se lit dans les contextes au-dessus de `[data-app-shell-main-surface]`.
- `openTab(scope, { kind, Component, isAvailable }, { id, title, revealAndFocus: true })` ouvre un vrai onglet de Codex dont le contenu est un composant rendu par le React de Codex ; titre, fermeture, glisser, « Fermer les autres onglets », plein écran fonctionnent comme pour les onglets natifs. Un îlot (`createRoot` de l'hôte dans l'élément rendu par Codex) y monte le composant du plugin.
- Sur l'accueil (brouillon), l'onglet s'ouvre aussi ; `revealAndFocus: false` l'ouvre en arrière-plan sans afficher le panneau.
- Sans précaution, la disposition contenant un onglet de plugin est écrite dans `.codex-global-state.sqlite` ; c'est ce qui a motivé l'[ADR 0023](../../adr/0023-persistance-des-onglets-de-plugin.md).
- Pièges : une fenêtre cachée ne fait pas tourner `requestAnimationFrame` (l'observateur DOM du cœur ne se déclenche plus) et n'affiche pas la barre ; l'accueil change de `clientThreadId` à chaque chargement ; une seconde fenêtre « Dot » (`index.html?initialRoute=/dots/…`) peut exister à côté de la fenêtre principale.

## Captures

- [design-system-tab-full-view.png](../../assets/tabs/design-system-tab-full-view.png) : la preview du design system en onglet, affichage complet, ouverte depuis son entrée de navigation (icône palette du rail).
- [notes-tab-lists-app-tabs.png](../../assets/tabs/notes-tab-lists-app-tabs.png) : l'onglet « Notes » de `example-tab` liste les onglets du chat, dont un « Nouvel onglet » natif, et peut les activer ou les fermer.
