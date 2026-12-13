# 0022 — Onglets de plugin dans la barre d'onglets de Codex

- Statut : accepté (vérifié en direct sur Codex 26.1201.41126 le 2026-12-11)
- Date : 2026-12-11
- Complète : [0014](0014-panneaux-fenetres-et-notifications.md) (panneaux), [0016](0016-composants-codex-reutilises.md) (React de Codex)

## Contexte

Codex 26.1201 a de vrais onglets : chaque chat a sa barre (Modifications, navigateur, terminal, fichiers, « Nouvel onglet »…), en affichage fractionné ou complet, et une navigation principale (rail gauche). Les plugins veulent y ouvrir leurs vues, voir et piloter les onglets existants, et avoir une entrée de navigation. L'ADR 0014 avait écarté les onglets natifs (« trop liés à l'état interne ») ; la [recherche](../research/tabs/README.md) montre qu'ils passent par un contrôleur stable (42 propriétés non minifiées) et un registre de types, atteignables par le cache de modules déjà utilisé par l'ADR 0016.

## Décision

**Un onglet est un panneau** : `defineTab({ id, title, icon, component, state?, navigation? })` étend `Panel` ; `registerTab` l'enregistre dans le même registre que `registerPanel`, avec la même liaison du composant (services du plugin, error boundary). `usePanel(tab).open("tab")` est un **nouveau mode de panneau** à côté de `side` et `window`. Ce qui ne relève pas d'un panneau du plugin vit dans un **service distinct `Tabs`** : la barre du chat affiché (`current: Readable<Loadable<TabsView>>`, onglets de Codex compris), `open`, `activate`, `close`, et les entrées de navigation (`addDestination`). Hooks : `useTabs()` (`tabs`, `active`, `fullView`, `supported`, `open`, `activate`, `close`), `useTab(tab)` (`isOpen`, `isActive`, `open({ fullView })`…), `useTabState(tab)` ([0023](0023-persistance-des-onglets-de-plugin.md)) ; Effect : `openTab(tab)`. Le mode `tab` de `Panels` délègue à `Tabs` : une seule implémentation.

**Côté cœur** (`packages/codex-adapter/src/tabs`, profil `profiles/26-1201/tabs.ts`) :

- le contrôleur du panneau `right` est reconnu par sa forme (`openTab`, `closeTab`, `activateTab`, `tabs$`, `activeTab$`, `panelId`) dans le module indiqué par le profil, sinon dans tout le cache ; le registre par une fonction de lecture **pure** (source `function(e){return o.get(e)}`, seule forme appelée pendant la recherche) qui renvoie le type `unrestored-route`. Aucun nom minifié n'est utilisé ;
- le scope du chat est le contexte au-dessus de `[data-app-shell-main-surface]` dont la `value` porte `clientThreadId` ; hors d'une vue de chat (Paramètres), `open` revient d'abord à l'accueil avec le routeur de l'app ;
- un **seul type d'onglet** `chatgpt-mod:tab` sert à tous les plugins (`props: { plugin, panel }`, id `chatgpt-mod:<plugin>/<onglet>`) ; son `Component`, rendu par le React de Codex, est un îlot où l'hôte monte le composant du plugin avec son React (l'inverse du bouton natif de 0016). L'icône du kit est rendue de même (glyphe de Codex quand le cœur l'a trouvé) ;
- l'affichage complet passe par le bouton de bascule de l'app ;
- les **entrées de navigation** sont des `IconButton` du kit (props du profil : `secondary`, `ghost`, `xl`, icônes `lg`), dans un hôte placé après la dernière destination du rail et replacé après chaque rendu de l'app ; un clic ouvre l'onglet en affichage complet, l'entrée est sélectionnée (`aria-current`) tant qu'il est actif en plein écran.

**Dégradation** : sans React de Codex, sans contrôleur (recherché à nouveau chaque seconde pendant deux minutes, la fenêtre cachée n'ayant pas d'animation), ou dans une fenêtre de panneau, `Tabs.current` est `unsupported` avec la raison, `open` renvoie `Unsupported`, et les plugins restent actifs. La preview retombe alors sur sa feuille latérale.

**Conformité** : `tabs.controller`, `tabs.scope`, `navigation.destinations` (cassé), `tabs.registry`, `tabs.layout` (dégradé), chacun avec le fichier et la clé du profil à corriger.

**Preview du design system** : elle devient un onglet (« Design system », icône palette) avec une entrée de navigation ; Ctrl+Alt+Maj+D ouvre l'onglet en affichage complet, puis le ferme s'il est actif. Le bouton de fenêtre séparée de la barre de titre disparaît ; `usePanel(...).open("window")` reste disponible pour les plugins.

## Conséquences

- Un plugin obtient un onglet natif en une déclaration : glisser, plein écran, « Fermer les autres onglets », raccourcis de l'app, sans connaître la barre.
- Les onglets suivent le modèle de Codex : ils appartiennent au chat affiché. Ouvrir le même onglet dans un autre chat en crée un autre ; changer de chat change la liste de `useTabs()`.
- Le cœur dépend d'objets internes non contractuels : la conformité les vérifie à chaque build et la dégradation est propre.
- `TabInfo.id` des onglets de Codex est opaque (id de l'app) : un plugin peut les activer ou les fermer, pas les interpréter.

## Alternatives écartées

- **Barre d'onglets propre au cœur** (onglets dessinés par le cœur dans la page) : duplique un système que Codex a déjà, en moins bien (pas de glisser, de plein écran ni de raccourcis), et deux barres concurrentes.
- **Un type d'onglet par plugin** dans le registre de Codex : chaque plugin laisserait une entrée au registre global de la page ; un seul type suffit, l'aiguillage se fait par `props`.
- **Onglet comme service sans lien avec `Panels`** : deux registres de vues pour la même chose ; un plugin qui veut la même vue en fenêtre et en onglet la déclarerait deux fois.
- **Ajouter une route au routeur de Codex** pour une vraie page de navigation : le routeur n'a pas d'API d'extension sur ce build ; l'onglet en affichage complet donne le même résultat visuel.
