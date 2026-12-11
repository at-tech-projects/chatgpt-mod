# 0008 — Composants du kit : primitives natives, styles isolés, icônes propres

- Statut : accepté ; icônes amendées par [0016](0016-composants-codex-reutilises.md) (dans Codex, le cœur fournit les glyphes de l'app)
- Date : 2026-12-10

## Contexte

Le kit doit offrir menus, listes déroulantes, infobulles, dialogues et toasts accessibles, qui s'affichent au-dessus de Codex quel que soit l'endroit où un plugin est monté (une ancre de barre latérale coupe son contenu avec `overflow: hidden`). Codex est lui-même une app React avec Tailwind ; ses styles ne doivent pas déborder sur le kit, ni l'inverse. Plusieurs plugins chargent le kit dans la même page.

## Décision

**Comportement headless écrit dans le kit, sur les primitives du navigateur.** owl est un Chromium 158 :

- menus, listes, popovers, infobulles et zone de toasts sont des **popovers natifs** (`popover="auto"` ou `"manual"`) dans le _top layer_, positionnés par **ancre CSS** (`anchor-name` sur le déclencheur, `position-area` + `position-try-fallbacks` sur le calque). Pas de portail : le calque reste dans l'arbre du composant et hérite du thème de son ancre. Le déclencheur porte `popovertarget` pour que le light dismiss natif reconnaisse l'invocateur. Codex fait de même pour ses menus récents ;
- dialogues et panneaux latéraux sont des `<dialog>` natifs (`showModal()` : page inerte, focus piégé ; ou non modal) ;
- le clavier est géré par le kit : flèches, Début/Fin, saisie de la première lettre, Échap qui rend le focus au déclencheur, Maj+F10 pour le menu contextuel, focus itinérant pour les groupes (radio, onglets) ;
- les délais (infobulle, durée des toasts) sont des animations CSS, sans minuterie JavaScript.

Dans un DOM sans Popover API (Happy DOM des tests), le même hook bascule sur `hidden` et un light dismiss maison : les tests comportementaux couvrent les deux chemins de code partagés.

**Styles isolés par préfixe et cascade layers.** Toutes les règles du kit sont des sélecteurs de classe `cgm-*` (états en `data-*` posés par le kit sur ses propres éléments), **hors couche** : elles gagnent sur tout le CSS de Codex, entièrement en couches, sans `!important` ; elles ne peuvent pas toucher l'interface de Codex. Les défauts de jetons sont dans `@layer cgm-defaults`. La feuille est injectée par React 19 (`<style href="chatgpt-mod-ui-1" precedence="chatgpt-mod-ui">`, rendu par chaque composant) : React la place une seule fois dans `<head>`, sans configuration par plugin ; l'identifiant change avec la feuille. Les styles sont écrits en `.css` importés comme texte par Bun ; seules les règles d'intention (8 couleurs × 22 variables) sont générées en TypeScript.

**Icônes du kit.** Les icônes de Codex sont compilées dans son bundle, sans registre accessible, et appartiennent à OpenAI. Le kit fournit son propre registre (`icons`, 57 glyphes 20×20 au trait de 1,5 px) et accepte des glyphes personnalisés (`{ paths }`).

## Conséquences

- Aucune dépendance de positionnement ou de primitives headless (Floating UI, Radix) ; le comportement tient en quelques hooks testés.
- Le kit suppose un Chromium récent : un Codex qui passerait à un moteur sans anchor positioning afficherait les calques sans placement (contenu toujours accessible). Codex lui-même dépend déjà de ces API.
- Un calque monté sur une ancre qui se fait déplacer dans le DOM sort du top layer : l'adaptateur ne doit pas déplacer ses hôtes sans raison (corrigé pour `app.overlay`, dont l'hôte ne suit plus la fin de `<body>`).
- Les icônes diffèrent visuellement de celles de Codex (contour au lieu de glyphes pleins).

## Alternatives écartées

- **Shadow DOM par ancre** : isolation totale, mais le focus, les tests (Testing Library ne traverse pas les shadow roots) et les calques compliquent tout, et l'adaptateur devrait changer la création de toutes ses ancres.
- **Portails dans `<body>` + z-index** : perdent le contexte de thème de l'ancre et dépendent des z-index de Codex.
- **Styles inline** (état initial) : pas de `:hover`, `:focus-visible`, pseudo-éléments ni media queries.
- **Radix/Floating UI embarqués** : poids, et doublon de ce que le navigateur fait déjà.
