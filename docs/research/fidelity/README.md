# Fidélité du kit et réutilisation de Codex — recherche (26.1201)

Copie patchée isolée (`CHATGPT_MOD_HOME=%LOCALAPPDATA%\chatgpt-mod-fidelity`, port 9343), Codex 26.1201.41126 (MSIX 26.1201.5006.0), 2026-12-11. Rapports bruts : [reports/26.1201.41126](reports/26.1201.41126/summary.md). Décisions : [0015](../../adr/0015-conformite-et-fidelite-par-build.md), [0016](../../adr/0016-composants-codex-reutilises.md), [0017](../../adr/0017-regression-visuelle-du-kit.md).

Les rapports joints décrivent uniquement cette exécution Windows. Un test sur fixture ou une capture headless avec le thème macOS ne reproduit pas ces mesures dans l’application. Les [références par plateforme](../../specs/fidelity.md#références-macos) servent à détecter les régressions du kit.

## Résultats sur 26.1201

**Conformité** : 24 ok, 0 dégradé, 0 cassé, 1 ignoré (`message.actions`, pas de chat ouvert). Contrôles détaillés dans [conformance.json](reports/26.1201.41126/conformance.json). Deux démarrages à froid successifs donnent le même rapport. Pendant la mise au point, le contrôle a révélé deux faiblesses de la sonde elle-même, corrigées : observer passivement des messages app-server échoue quand l'app est inactive (remplacé par une requête `model/list`), et la page Paramètres est chargée à la demande (attente bornée de son panneau).

**Fidélité** : 50 paires × 2 thèmes = 100 mesures.

| Étape                    | Identiques | Écarts | Cause principale                                                     |
| ------------------------ | ---------- | ------ | -------------------------------------------------------------------- |
| première mesure          | 8          | 90     | boutons : graisse 430 au lieu de 400, forme carrée au lieu de pilule |
| après corrections du kit | 92         | 8      | voir ci-dessous                                                      |

Corrections apportées au kit, toutes vérifiées par une nouvelle mesure : jeton `font-weight-regular` (400, mappé sur `--font-weight-normal`) pour les boutons et les descriptions ; forme par défaut des boutons fournie par le cœur d'après le vrai `Button` (pilule sur 26.1201) ; `Select` toujours à bords carrés comme le déclencheur de Codex ; lignes de Paramètres qui fixent leur propre taille de texte (13 px).

Décisions de style (11/12/2026) : les **menus du kit sont opaques** comme les popovers natifs récents de Codex (fond `--color-surface-elevated-secondary`, pas de flou, ombre `0 4px 8px -2px` à 10 % dans les deux thèmes, jeton `shadow-menu`) ; les **lignes de Paramètres n'ont plus de retrait ni de carte**, séparateurs pleine largeur, comme Paramètres › Général. Nouvelle mesure : 94 identiques sur 100.

Écarts restants (deux thèmes chacun), laissés en connaissance de cause :

| Paire     | Écart                                                                       | Lecture                                                                             |
| --------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `menu`    | taille de police de la surface : 16 px (héritée) contre 13 px               | invisible : la surface ne porte pas de texte et les items font 13 px des deux côtés |
| `tooltip` | le kit ajoute un anneau de 0,5 px                                           | détail de style du kit                                                              |
| `search`  | couleur du texte : `#fff` contre `--color-text` teinté de la barre latérale | le champ de Codex lit une autre variable                                            |

Les deux écarts connus avant ce travail : **icônes** — dans Codex le kit dessine désormais 51 de ses 57 icônes avec les glyphes de Codex ([capture](../../assets/fidelity/kit-icons-codex-glyphs-dark.png)) ; `chevron-up`, `chevron-up-down`, `more-vertical`, `sun`, `moon` et `keyboard` n'ont pas d'équivalent dans la bibliothèque chargée et gardent le glyphe du kit. **Largeur des menus** — la mesure montre `min-width: 180px` et `max-width: min(320px, …)` sur les menus à popover natif de Codex, comme le kit ; les 228 px venaient du menu du compte (Radix), dont la largeur est propre à ce menu. La hauteur maximale du kit passe de 360 à 350 px comme Codex.

## Accès au React de Codex

| Élément           | Constat                                                                                                                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bundler           | rspack. Cinq scripts module dans `index.html` ; les chunks exportent `__webpack_modules__` et `__rspack_esm_ids`, le runtime exporte `__webpack_require__`.                                                                     |
| Cache des modules | `__webpack_require__.c` : 9 627 modules sur l'accueil, ids de 4 caractères (`zd8w`). `import(src)` du script renvoie l'instance déjà chargée.                                                                                   |
| React             | 19.2.7 (l'hôte chatgpt-mod a 19.3.1). Deux ids exportent la même instance de React, de React DOM et du client.                                                                                                                  |
| Racine            | `window.__codexRoot` (une `ReactDOMRoot`).                                                                                                                                                                                      |
| Fibres            | clé `__reactFiber$<aléatoire>` sur chaque élément ; `fiber.return.type` d'un `button[data-color]` = le `Button`.                                                                                                                |
| `Button`          | nom minifié `u` ; défauts `color="primary"`, `variant="solid"`, `size="xs"`, `pill` depuis la config de l'app (vrai), `squircle` sinon ; rend `.Button-bP61lc` + `ButtonInner`. Rendu hors de l'app sans contexte : fonctionne. |
| `Tooltip`         | au-dessus du bouton de la barre latérale, props `content`, `shortcut`, `side`, `forceOpen` ; Radix (`data-state="instant-open"`). Demande les 46 contextes au-dessus de lui.                                                    |
| Routeur           | React Router (data router) dans un contexte : `navigate("/settings/general-settings")`.                                                                                                                                         |
| Icônes            | un module de 542 composants (`bVeK`) ; chacun rend via un moteur commun qui reçoit `preset.name` (`gear-light-20`…) et un tracé `fill="currentColor"`. Les rendre toutes : 13 ms.                                               |

## Prototype : `Button` de Codex derrière l'API du kit

Avec `nativeComponents: ["button"]`, la preview rendue dans la copie ([capture](../../assets/fidelity/native-button-preview-dark.png)) :

- 41 boutons texte de l'onglet Boutons rendus par le `Button` de Codex (`.Button-bP61lc`), les boutons avec icône restent ceux du kit ;
- changement d'onglet (41 îlots) en 21 à 26 ms ;
- clics : toast « Enregistré » affiché, dialogue ouvert ;
- déclencheur de menu natif : `ref`, `popovertarget` et `anchor-name` traversent le composant de Codex, le menu s'ouvre sous le bouton avec le focus sur le premier item ;
- non vérifié : retour du focus au déclencheur après Échap (dans le test synthétique, le raccourci Échap global de Codex donne le focus au composer).

Tests de contrat sans Codex : `packages/codex-adapter/test/codex-react/codex-ui.test.tsx` simule l'app (arbre React, cache de modules derrière un script module, `Button` en pilule, bibliothèque d'icônes) et vérifie glyphes, forme, bouton natif et repli.

## Limites

- Un seul préréglage d'apparence mesuré (« codex », accent de l'utilisateur).
- Les états `:hover`, `:active` et `:focus-visible` ne sont pas mesurés (styles calculés au repos).
- La fidélité compare des styles, pas des pixels : un écart d'icône ou d'espacement interne d'un composant composé peut lui échapper.
