# 0017 — Régression visuelle du kit : galerie, thème figé, Chromium headless

- Statut : accepté
- Date : 2026-12-11
- Complète : [0001](0001-stack-et-monorepo.md) (deux workspaces, nouvelles arêtes)

## Contexte

Les tests Happy DOM du kit vérifient le comportement, pas le rendu : un padding, un rayon ou une couleur d'intention peuvent changer sans qu'un test casse. Il faut une suite déterministe, sans Codex, utilisable en CI, qui détecte nos propres régressions visuelles.

## Décision

`tools/visual` rend la galerie de la preview (`@chatgpt-mod/preview/gallery`, les sept onglets) dans un Chromium headless et compare chaque capture à une image de référence commitée.

- **Thème** : un instantané figé des 322 jetons `--cgm-*` résolus dans la copie live, en sombre et en clair (`tools/visual/fixtures/codex-theme.json`, `bun run visual:snapshot --port <port>`). Les variables de Codex y sont déjà substituées : la suite ne dépend pas de Codex.
- **Scénarios** : chaque onglet dans les deux thèmes, plus menu ouvert, liste déroulante ouverte et infobulle (17 captures dans la suite initiale, 930 Ko de références).
- **Déterminisme** : largeur 960 px, hauteur du contenu, échelle 1, profil de couleur sRGB, animations terminées à l'instant (`animation-duration: 0s`), transitions et curseur désactivés. Lors de l’essai Windows initial, deux exécutions successives ont produit 17 captures identiques au pixel.
- **Comparaison** dans le navigateur lui-même (canvas) : un pixel diffère si un canal bouge de plus de 24/255 ; une capture échoue au-delà de 0,1 % de pixels. Les captures et les images de diff (pixels changés en rouge) vont dans `tools/visual/.output/` (ignoré par Git). Dans le même essai, une régression volontaire de la graisse des boutons a produit 3,3 % de pixels changés.
- **Navigateur.** [La recherche du navigateur](../../tools/visual/src/capture/browser.ts) prend d’abord `CHATGPT_MOD_BROWSER`. Sans cette variable, elle cherche Edge puis Chrome sous Windows. Sous macOS, elle cherche d’abord le Chromium headless de référence puis les applications installées. La machine Windows de l’essai initial utilisait Chrome 158.0.8127.108.
- **Opt-in** : `bun run test:visual` (environ 4 s lors de cet essai) et `bun run visual:update` sont hors de `bun run check`, qui garde un test rapide de la page construite.

**Graphe** : `packages/cdp` (aucune dépendance interne) est utilisé par `tools/devtools`, `apps/patcher` et `tools/visual`. `tools/visual` peut importer `cdp`, `ui` et `preview`, et seulement le sous-chemin public `@chatgpt-mod/preview/gallery` (exception étroite dans `.oxlintrc.json`).

## Conséquences

- Toute modification volontaire du rendu du kit passe par `bun run visual:update` et un commit des références, relu comme du code.
- Les polices sont celles du système (Segoe UI sur Windows) : les références valent pour une machine Windows avec la même police ; la suite dispose maintenant de [références macOS distinctes](../../tools/visual/src/platform.ts) et inclut les [scènes déclarées par les plugins](../../tools/visual/src/scenarios/scenarios.ts).
- Un nouveau build Codex qui change le thème se traite en deux temps : `visual:snapshot` sur la copie, puis `visual:update` si le nouveau rendu est voulu.

## Alternatives écartées

- **Playwright** : télécharge ses navigateurs (plus de 100 Mo) et ajoute une dépendance lourde pour ce que CDP fait déjà.
- **Captures dans la copie live** : dépendent de l'app, des données de l'utilisateur et de la fenêtre ; c'est le rôle de la fidélité mesurée ([0015](0015-conformite-et-fidelite-par-build.md)).
- **Décodeur PNG en TypeScript** (pngjs, pixelmatch) : une dépendance de plus, alors que le canvas du navigateur décode et compare déjà.
