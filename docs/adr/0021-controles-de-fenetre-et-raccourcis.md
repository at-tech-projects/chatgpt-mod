# 0021 — Contrôles de fenêtre, barre de titre et raccourcis de fenêtre

- Statut : accepté (vérifié en direct sur Codex 26.1201.41126 le 2026-12-11)
- Date : 2026-12-11
- Complète : [0010](0010-pont-renderer-main.md), [0014](0014-panneaux-fenetres-et-notifications.md)

## Contexte

Des plugins veulent lire et piloter la fenêtre (réduire, agrandir, plein écran, premier plan, focus, taille et position), y compris les fenêtres de panneaux qu'ils ouvrent, ajouter des boutons dans la barre de titre et des raccourcis valables dans toute la fenêtre. La page n'a pas accès à `BrowserWindow`. L'app traite ses propres commandes clavier dans le main (`before-input-event`), avant la page.

Constat sur la barre de titre (Windows, 26.1201) : l'ancre existante `Anchors.Window.TitleBar` se résout dans l'**en-tête de l'écran** affiché (`header[data-app-shell-titlebar]`, barre du chat), dont l'hôte est bien en `no-drag`. La vraie barre de la fenêtre est la **bande du haut** (36 px, région `drag`) qui porte la navigation et la barre de menus de l'application ; les boutons système y sont dessinés en surimpression sur une marge droite réservée (137 px).

## Décision

**Pont** : seules des actions déclarées passent, décodées côté main avec les schémas de `packages/protocol` (`src/bridge/native.ts`) : `window-control` (`minimize`, `maximize`, `restore`, `toggle-maximize`, `focus`, `close`, `set-full-screen`, `set-always-on-top`, `set-bounds` borné), `window-state`, l'événement `window-state-changed`, `shortcuts-set`, l'événement `shortcut-pressed`, `native-info`. Une fenêtre est `self` (celle de l'appelant) ou `<plugin>/<panel>` (fenêtre de panneau ouverte par le cœur, que le main garde dans un registre ; rouvrir un panneau déjà ouvert le ramène au premier plan). Le main surveille une fenêtre dès qu'on l'interroge et envoie chaque changement à sa page (`self`) et, pour un panneau, à toutes les pages (par sa clé).

**SDK** : `useWindowState(panel?)` (`Loadable<WindowState | null>`, `null` quand la fenêtre de panneau n'est pas ouverte), `useWindowControls(panel?)` et `controlWindow(action, panel?)`, service `AppWindow`. Un plugin ne vise que ses propres panneaux (la clé est construite avec son id). Raccourcis : `addShortcut({ keys: "Mod+Shift+K", description, onPress })` ou `useWindowShortcut(keys, onPress)`, service `Shortcuts`. Nouvelle ancre `Anchors.Window.CaptionBar` : fin de la bande du haut, juste avant les boutons système, hôte `no-drag` dans une région `drag`.

**Raccourcis** : le cœur traduit `keys` en accord (`code` pour les lettres et les chiffres, indépendant de la disposition ; `Mod` = Ctrl sous Windows et Commande sous macOS) et envoie la liste de la page au main. Le loader observe `before-input-event` dès la création du webContents, donc **avant** les commandes de l'app : une touche reconnue est retenue et livrée au plugin. Deux plugins ne peuvent pas prendre le même accord (`Unsupported`). La liste est vidée à chaque navigation de la page. Sans preload (ou avec un loader plus ancien), un écouteur en capture de la page prend le relais.

## Conséquences

- Le plugin d'exemple ([plugins/examples/window-controls](../../plugins/examples/window-controls)) garde la fenêtre au premier plan depuis la barre de titre ou par Ctrl+Alt+T, avec l'état observé. `testCore()` fournit `window.state(...)`, `window.actions` et `shortcuts.press(keys)`.
- Un raccourci de plugin l'emporte sur une commande de l'app dans cette fenêtre : c'est voulu (raccourci « global à la fenêtre »), à choisir avec soin.
- Conformité : `window.state`, `shortcuts.main`, `anchor.window.caption-bar` et `window.caption-bar.region` (la bande est `drag`, l'hôte du cœur `no-drag`).
- Les fenêtres de panneaux ont le cadre système (pas de bande de l'app) : `CaptionBar` n'y a pas d'instance, mais elles se pilotent comme les autres.

## Alternatives écartées

- Exposer `BrowserWindow` ou des canaux libres au monde principal : contraire au principe des actions déclarées du pont ([0010](0010-pont-renderer-main.md)).
- Raccourcis seulement dans la page (`keydown`) : les commandes de l'app traitées dans le main ne laissent pas passer leurs touches.
- `globalShortcut` d'Electron : global au système, pas à la fenêtre.
- Déplacer `Window.TitleBar` vers la bande du haut : casserait les plugins existants ; les deux ancres répondent à des besoins différents.
