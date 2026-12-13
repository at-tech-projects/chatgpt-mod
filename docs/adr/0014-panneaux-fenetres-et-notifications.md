# 0014 — Panneaux, fenêtres et notifications fournis par le cœur

- Statut : accepté
- Date : 2026-12-11

## Contexte

Des plugins (dont la preview du design system) veulent afficher du contenu React hors des ancres : un panneau latéral, une fenêtre à part. Plusieurs plugins montaient chacun leur `Toaster`, ce qui dupliquait les notifications.

## Décision

**Panneaux** : un plugin déclare `definePanel({ id, title, component, width?, height? })` et l'enregistre avec `registerPanel` ; `usePanel(panel)` donne `open("side" | "window")`, `close` et `isOpen`.

- `side` : le cœur affiche un panneau flottant à droite de la fenêtre (en-tête avec titre et fermeture), largeur initiale demandée par le plugin ou valeur par défaut du cœur. Le [redimensionnement](../specs/resizable-panels.md) conserve la largeur choisie.
- `window` : le cœur demande au main ([0010](0010-pont-renderer-main.md), `window-open`) une fenêtre `app://-/detached-window.html?chatgptModPanel=<plugin>/<panel>` créée avec la session et le preload de la page d'origine. Le loader y injecte l'hôte et les plugins comme partout ; le cœur de cette fenêtre affiche le panneau en plein écran dès que le plugin l'enregistre. La fenêtre a les styles et les jetons de Codex, mais le main de l'app ne la connaît pas : les services fondés sur l'app-server n'y répondent pas.

**Notifications** : le cœur monte un seul `Toaster` du kit UI par fenêtre et publie `Notifications.show(notice)` (`notify`, `useNotify`). Un plugin qui utilise directement `toast.show` du kit profite du même toaster.

## Conséquences

- Dans la version initiale, la preview du design system s’ouvrait dans sa propre fenêtre depuis la barre de titre, en plus du raccourci Ctrl+Alt+Maj+D (feuille latérale).
- Le thème de la fenêtre séparée suit le thème système (l'app ne s'y initialise pas) ; passer le thème courant à la fenêtre est un point ouvert.
- Les onglets natifs de l'app ne sont pas utilisés : leur barre (`data-app-shell-tab-*`) est trop liée à l'état interne. Revu par [0022](0022-onglets-de-plugin-dans-la-barre-de-codex.md) : le cœur passe par le contrôleur d'onglets de l'app, et un onglet est un mode de panneau (`open("tab")`).

## Alternatives écartées

- `BrowserWindow` vers une page locale sans l'app (`about:blank`, fichier) : ni styles ni jetons de Codex, et le loader n'injecte que dans `app://`.
- Un toaster par plugin : notifications dupliquées et empilements concurrents.
