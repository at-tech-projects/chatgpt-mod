# 0016 — Réutiliser les composants de Codex : glyphes et défauts oui, composants à la demande

- Statut : accepté (prototype vérifié en direct sur Codex 26.1201.41126 le 2026-12-11)
- Date : 2026-12-11
- Amende : [0008](0008-composants-du-kit-ui.md) (icônes), [0009](0009-react-partage-par-l-hote.md) (React de Codex)

## Contexte

La question posée : le kit peut-il utiliser les vrais composants React de Codex au lieu de les réimplémenter ? L'ADR 0009 disait le React de Codex inaccessible sans patcher le bundle. La recherche ([docs/research/fidelity](../research/fidelity/README.md)) montre le contraire :

- le bundle est produit par rspack ; un des scripts module de `index.html` exporte `__webpack_require__`, dont la propriété `c` est le cache des modules (9 627 sur l'accueil). Importer ce script depuis la page renvoie l'instance déjà chargée et n'exécute rien ;
- React 19.2.7, React DOM et `createRoot` de Codex s'y reconnaissent par leur forme ;
- depuis un élément rendu par Codex, la fibre (`__reactFiber$…`) donne le composant (`fiber.type`) et ses props : le `Button` (nom minifié `u`) se trouve comme « le composant au-dessus d'un `button[data-color]` dont les props ont `color`, `variant`, `size` » ; le `Tooltip` de même, avec `content` et `forceOpen` ;
- rendre ce `Button` avec le React de Codex dans un conteneur à nous marche sans contexte ; le `Tooltip` (Radix) demande les 46 contextes au-dessus de lui, qu'on rejoue en relisant leurs valeurs ;
- les 542 icônes sont des composants d'un même module ; chacune passe son nom (`preset.name`, ex. `magnifying-glass-lg-light-20`) au moteur de rendu : on peut les rendre une fois (13 ms) et lire leurs tracés.

## Décision

**La règle reste : composants réimplémentés, fidélité mesurée** ([0015](0015-conformite-et-fidelite-par-build.md)). On réutilise Codex là où c'est peu coûteux, vérifiable et réversible, toujours derrière l'API du kit et avec repli :

1. **Glyphes (par défaut)** : l'adaptateur rend la bibliothèque d'icônes de Codex et fournit au kit, pour chacun de ses noms, le tracé du glyphe Codex correspondant (table nom du kit → nom Codex dans le profil, 51 sur 57). `<Icon name="search" />` ne change pas ; sans React de Codex, ou pour un nom absent, le glyphe du kit reste. Rien n'est copié dans le dépôt : les tracés sont lus dans l'app installée, à chaque démarrage. Désactivable par `codexIcons: false`.
2. **Défauts du design system lus sur le composant** : l'adaptateur rend une fois le `Button` de Codex sans forme et en déduit si les boutons de l'app sont en pilule (oui sur 26.1201) ; le kit prend ce défaut.
3. **`Button` natif (opt-in, expérimental)** : avec `config.json` → `plugins["codex-adapter"].config.nativeComponents: ["button"]`, le `Button` du kit à contenu texte est rendu par le `Button` de Codex, avec le React de Codex, dans un îlot (`createRoot` de Codex dans un `<span style="display:contents">` du kit). Mêmes props (`color`, `variant`, `size`, `pill`, `loading`…), gestionnaires, `ref` et attributs transmis. Un bouton avec icône, un contenu non textuel, ou l'absence du composant gardent le bouton du kit.

Le mécanisme est interne : `KitHost` (exporté par `@chatgpt-mod/ui` pour le cœur) reçoit glyphes, défauts et composant natif ; le lint l'interdit aux plugins et à la preview. Toute la connaissance (export du runtime, forme des modules, props qui identifient `Button` et `Tooltip`, module et noms des icônes) est dans le profil 26.1201, et la conformité la vérifie (`react.*`).

**Pas de `Menu`, `Select`, `Tooltip`, `Dialog` natifs** : ils dépendent des contextes de l'app (Radix, focus, portails), leur comportement clavier et leurs états ne sont pas ceux que les tests du kit garantissent, et leurs props ne sont pas une API.

## Fragilité mesurée

| Dépendance                                           | Ce qui la casse                     | Signal                      | Repli                                  |
| ---------------------------------------------------- | ----------------------------------- | --------------------------- | -------------------------------------- |
| export `__webpack_require__` d'un script module      | changement de bundler ou de runtime | `react.runtime` dégradé     | kit seul                               |
| forme de React (`createElement`, `createRoot`…)      | quasi nulle                         | idem                        | kit seul                               |
| props `color`/`variant`/`size` du `Button`           | refonte de l'API du bouton          | `react.button` dégradé      | bouton du kit, forme du kit            |
| props `content`/`forceOpen` + contextes du `Tooltip` | refonte                             | `react.tooltip` dégradé     | paire de fidélité sans référence       |
| id du module d'icônes (`bVeK`)                       | renumérotation                      | aucun : recherche par forme | module qui ressemble à la bibliothèque |
| noms des icônes                                      | renommage                           | `react.icons` n/51 et liste | glyphe du kit pour ce nom              |

Les noms minifiés (`u`, `zd8w`) ne sont jamais utilisés. Deux Reacts cohabitent déjà dans la page ([0009](0009-react-partage-par-l-hote.md)) ; les îlots ne partagent ni contexte ni état avec le kit, seulement des props.

## Conséquences

- L'écart « icônes au trait contre glyphes pleins » disparaît dans Codex (51 noms) ; hors de Codex (tests, suite visuelle) le kit garde ses glyphes.
- L'écart « largeur minimale des menus » était un faux écart : les menus récents de Codex (popover natif) ont un minimum de 180 px comme le kit ; les 228 px sont la largeur propre du menu du compte (Radix).
- Le mode natif ajoute un `createRoot` par bouton (41 dans l'onglet Boutons de la preview, rendu en 21 à 26 ms) ; il reste opt-in tant que le retour du focus et les états clavier ne sont pas vérifiés en direct.
- L'ADR 0009 reste vrai pour les plugins : leurs composants sont rendus par le React de l'hôte, jamais par celui de Codex.

## Alternatives écartées

- **Tout réutiliser** (menus, listes, dialogues de Codex) : couplage à des contextes et à un comportement non contractuels, régressions invisibles pour nos tests.
- **Patcher le bundle** pour exposer des modules (style Vencord) : inutile, le cache est déjà atteignable ; et un patch du bundle invaliderait l'intégrité ASAR ([0002](0002-strategie-de-patch.md)).
- **Copier les SVG de Codex dans le kit** : propriété d'OpenAI, et figés au build copié.
