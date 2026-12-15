# Mesurer la fidélité visuelle à Codex

Le kit React utilise des jetons de thème alimentés par l’adaptateur. Dans une fenêtre compatible, le cœur peut aussi fournir les glyphes et la forme de bouton de Codex. La [régression visuelle](#régression-visuelle) détecte un changement de rendu dans le dépôt. La mesure de fidélité compare, sur un build desktop identifié, les styles du kit à ceux d’éléments visibles de Codex. Ces deux mesures répondent à des questions différentes.

| Question                                                                | Contrôle              | Où et quand                                                                                      |
| ----------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------ |
| Le cœur retrouve-t-il les éléments et services attendus ?               | Sonde de conformité   | Windows, `doctor` explicite ou diagnostic automatique après installation d’une nouvelle version. |
| De combien les échantillons diffèrent-ils de Codex ?                    | Sonde de fidélité     | Windows, `doctor` explicite avec fidélité. Comparaison en clair et en sombre.                    |
| Une modification du dépôt change-t-elle les pixels d’une scène connue ? | `bun run test:visual` | Windows et macOS, dans Chromium avec le thème figé de la plateforme. Hors de `bun run check`.    |

La CLI macOS ne fournit pas `doctor`. Une capture réussie sur Mac ne vaut pas observation de tous les contrôles dans l’application. Voir la [qualification par capacité](compatibility.md) et les [mesures historiques avec version et date](../research/fidelity/README.md).

## Conformité de l’adaptateur

Sous Windows, `bun run codex-mod doctor` démarre la copie sur le port 9339 par défaut, mesure puis ferme la copie. `--skip-fidelity` limite le contrôle à la conformité. `--attach --port N` observe une copie déjà lancée et la laisse ouverte. `--dev` choisit le profil de développement pour un lancement. Les sondes naviguent dans la fenêtre. Pour la qualification stricte, préparer une copie de test isolée puis suivre la [procédure du témoin](compatibility.md).

Les rapports informatifs se trouvent par défaut sous `%LOCALAPPDATA%\chatgpt-mod\reports\<version desktop>`. Lire `summary.md` pour repérer un écart, `conformance.json` pour les diagnostics, `fidelity.json` pour les mesures de l’exécution avec fidélité et `qualification.json` pour le verdict détaillé. Le mode strict écrit dans un nouveau sous-dossier `run-*`. Le mode informatif réutilise le dossier par version. Une exécution sans fidélité peut donc y laisser un ancien `fidelity.json`. Vérifier sa date avant de l’interpréter.

La [sonde de conformité](../../packages/codex-adapter/src/conformance/run.ts) contrôle notamment le profil sélectionné, les variables de thème, le pont, les échanges avec le serveur, les ancres visibles, les composants retrouvés, les réglages et les onglets. Un contrôle `skipped` indique une observation manquante. Par exemple, mesurer une action sur un message demande un chat identifié. `degraded` signale une capacité dégradée et `broken` une panne. Les états et traces exigés pour chaque capacité figurent dans les [règles du verdict](../../apps/patcher/src/qualification/qualify.ts). Un résultat informatif positif peut coexister avec une qualification stricte bloquée.

## Fidélité mesurée

La [sonde de fidélité](../../packages/codex-adapter/src/fidelity/run.ts) prépare les scènes d’accueil, de menu, d’infobulle et de réglages dans les deux thèmes. Elle rend les [échantillons du kit](../../packages/codex-adapter/src/fidelity/samples.tsx) et lit leurs styles calculés face aux éléments de référence du profil. La matrice de boutons couvre des combinaisons de variantes, de tailles et de formes. Les autres références peuvent inclure ligne de projet, menu, infobulle, ligne de réglage, interrupteur, liste et recherche. Les parties et propriétés à examiner dépendent de la référence.

| État de la paire | Interprétation                                                                       |
| ---------------- | ------------------------------------------------------------------------------------ |
| `match`          | Toutes les parties mesurées concordent dans les tolérances.                          |
| `drift`          | Au moins une propriété mesurée diffère. Le rapport indique les valeurs Codex et kit. |
| `incomplete`     | Au moins une partie attendue manque.                                                 |
| `no-reference`   | La sonde n’a pas obtenu l’élément Codex de référence pour cette scène.               |

La [comparaison des propriétés](../../packages/codex-adapter/src/fidelity/measure.ts) tolère un écart de 0,5 px sur les longueurs simples et de 3/255 par canal de couleur. Elle normalise aussi les couleurs des propriétés composées et certains calques d’ombre transparents. Seules les propriétés énumérées sont comparées. Une forme de glyphe, un état de focus ou une différence de disposition hors de la scène peuvent échapper à la mesure. Pour étendre la couverture, ajouter un échantillon et déclarer la scène, la cible et les parties dans le profil concerné. Le [test de fidélité du profil](../../packages/codex-adapter/test/profiles/26-1209/fidelity.test.tsx) vérifie notamment le choix de la référence d’interrupteur.

## Régression visuelle

`bun run test:visual` compare les références versionnées aux captures d’un navigateur headless. La [liste des scénarios](../../tools/visual/src/scenarios/scenarios.ts) est construite à partir des onglets de la galerie, de trois états ouverts et des entrées `*.visual.ts` découvertes dans le dépôt. Les scénarios de galerie suivent la hauteur de leur contenu. Les autres gardent une fenêtre de 960 × 800, à l’échelle 1. Le filtre `--only <texte>` sélectionne les noms contenant le texte. Une sélection vide, une scène vide ou un délai expiré font échouer la commande.

Le [comparateur PNG](../../tools/visual/src/capture/compare.ts) marque un pixel si un canal RGBA diffère de plus de 24/255. La capture échoue au-delà de 0,1 % des pixels ou si les dimensions diffèrent. Examiner le fichier `*.actual.png` et, si la taille permet la comparaison, `*.diff.png`. Une référence absente donne aussi lieu à un échec. Pour un changement voulu, vérifier le rendu puis mettre à jour uniquement les scénarios concernés avec `bun run visual:update --only <texte>`. `bun run visual:snapshot --port N` actualise le thème depuis une copie lancée sur ce port et doit être traité comme un changement de référence.

### Références macOS

Tous les chemins de ce tableau sont relatifs à `tools/visual/`. La [sélection par plateforme](../../tools/visual/src/platform.ts) conserve deux jeux distincts.

| Plateforme | Thème figé et version desktop                      | Références          | Écarts           |
| ---------- | -------------------------------------------------- | ------------------- | ---------------- |
| Windows    | `fixtures/codex-theme.json`, `26.1201.41126`       | `references/`       | `.output/`       |
| macOS      | `fixtures/codex-theme-macos.json`, `26.1209.22210` | `references/macos/` | `.output/macos/` |

`CHATGPT_MOD_BROWSER` a priorité sur les chemins détectés. Sur macOS, le [lanceur](../../tools/visual/src/capture/browser.ts) cherche ensuite le Chromium de référence, puis Chrome, Edge ou Chromium dans `/Applications`. Il ne cherche que la version ARM de la référence. Sur un Mac Intel, il passe donc aux navigateurs de `/Applications`. Pour y utiliser la référence, l’installer avec la commande ci-dessous puis désigner l’exécutable obtenu par `CHATGPT_MOD_BROWSER`. `bun run tools/visual/src/main.ts browser` affiche en JSON le navigateur retenu (`executable`, `null` si aucun) et la version de référence (`reference`). Pour installer cette version depuis la racine du dépôt, comme le fait l’intégration continue :

```sh
reference=$(bun run tools/visual/src/main.ts browser | jq -r .reference)
bunx @puppeteer/browsers@3.3.3 install "$reference" --path tools/visual/.output/browser
```

Les deux thèmes proviennent de versions différentes. Une différence entre captures Windows et Mac peut aussi venir du navigateur et des polices. Les contrôles natifs, la densité réelle d’un écran et les interactions après connexion nécessitent des observations distinctes.

### Ajouter un scénario hors ligne

Déclarer une entrée navigateur `test/<nom>.visual.ts` ou `test/visual/<nom>.visual.ts` dans un workspace de `plugins/*` ou `plugins/examples/*`. Utiliser des données synthétiques, des interactions attendues au niveau du module et aucun import de `bun:test`. Le runner applique le thème avant l’entrée, attend les polices et deux trames, puis capture après vérification du contenu. Chaque entrée produit `plugin-<dossier>-<nom>-light.png` et `plugin-<dossier>-<nom>-dark.png`. Les [tests de découverte](../../tools/visual/test/scenarios.test.ts) vérifient les chemins, le filtrage et les collisions.
