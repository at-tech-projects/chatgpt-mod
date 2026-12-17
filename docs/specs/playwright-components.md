# Tests de composants avec Playwright

Un test de composants ouvre une vue de plugin dans un Chromium headless, avec les doubles du SDK à la place de Codex. Il la pilote ensuite par les rôles et les noms accessibles, comme une personne au clavier ou à la souris. Pour une revue dans [Atelier](review.md), le test vérifie la visibilité du repère dans la fenêtre et joint les captures PNG en mémoire, sans référence Playwright. Pour détecter automatiquement un changement de rendu, le test utilise `toHaveScreenshot` avec une référence par plateforme.

Cette famille complète le [simulateur sans IA](testing-plugins.md), qui reste la base des tests de comportement, et les [tests sur la copie réelle](desktop-testing.md), qui montrent les vues dans la vraie fenêtre. Elle réutilise les scènes et le thème figé de la [régression visuelle](fidelity.md#régression-visuelle) ([ADR 0017](../adr/0017-regression-visuelle-du-kit.md)). Le cadre commun des familles Playwright est décrit dans l’[ADR 0042](../adr/0042-tests-sur-la-copie-reelle.md).

| Besoin                                                                 | Famille                                                |
| ---------------------------------------------------------------------- | ------------------------------------------------------ |
| Ordre des événements, panne, reprise, contenu des requêtes             | Simulateur sans IA dans `bun test`                     |
| Vue réelle dans un navigateur, clics, saisie, focus, capture d’une vue | Tests de composants, projet Playwright `components`    |
| Présence d’une ancre sur un build, largeur réelle, thème réel de Codex | Tests sur la copie réelle, projet Playwright `desktop` |

## Scènes

Une scène est une page autonome qui monte une vue avec ses doubles. Le serveur en connaît deux sortes.

- Chaque onglet de la galerie du kit, avec l’identifiant `gallery/<onglet>`.
- Chaque fichier `*.visual.ts` d’un plugin, placé dans `test/` ou `test/visual/`, avec l’identifiant `<dossier du plugin>/<nom du fichier>`. Le fichier `plugins/demo/test/visual/panel.visual.ts` devient la scène `demo/panel`. Les plugins d’exemple suivent la même règle.

Deux scènes ne partagent jamais un identifiant, sans tenir compte de la casse. Un plugin dont le dossier s’appelle `gallery` peut donc entrer en conflit avec un onglet de la galerie. Le fichier `plugins/gallery/test/visual/forms.visual.ts` donnerait par exemple l’identifiant `gallery/forms`, déjà pris par la galerie. Dans ce cas, le serveur refuse toute la liste avec l’erreur `duplicate scene id: gallery/forms`, et la commande `scenes` échoue avec le même message. Renommer le fichier de la scène suffit à lever le conflit.

La découverte est celle de la régression visuelle, avec les mêmes motifs, le même ordre et le même refus des liens symboliques. Une scène existante sert donc aux deux suites sans modification.

Le module d’une scène s’exécute à son chargement. Il crée les doubles avec `testCore` ou `createCodexSimulator` de `@chatgpt-mod/sdk/testing`, monte la vue et peut déjà la conduire jusqu’à un état intéressant. L’état atteint à la fin du module est l’état initial de chaque test. La page reste vivante ensuite. Les composants réagissent aux clics et les doubles répondent comme dans `bun test`.

```ts
// plugins/demo/test/visual/panel.visual.ts
import { writable } from "@chatgpt-mod/sdk"
import { render } from "@testing-library/react"
import { createElement } from "react"

import { Counter } from "../../src/views/counter.tsx"

const count = writable(0)
render(createElement(Counter, { count }))

/**
 * Remplace la valeur affichée, comme une mise à jour venue des services.
 * @public
 */
export const setCount = (value: number) => count.set(value)
```

Une action agit sur les doubles que la scène a créés. Une scène construite avec `testCore` peut par exemple signaler la fin d’un tour avec `core.sessions.emit`. Le commentaire `@public` indique à Knip qu’aucun module du dépôt n’importe cette fonction.

## Écrire un test

Un plugin place ses tests de composants dans `test/playwright/`, avec le suffixe `.component.pw.ts`. Ce dossier peut importer `@chatgpt-mod/playwright`, `@chatgpt-mod/sdk` et `@chatgpt-mod/ui`.

```ts
import { openScene } from "@chatgpt-mod/playwright"
import { expect, test } from "@playwright/test"

test("le compteur suit les clics et les mises à jour", async ({ page }) => {
  const scene = await openScene(page, "demo/panel", { theme: "light" })
  await page.getByRole("button", { name: "Ajouter un" }).click()
  await expect(page.getByRole("status")).toHaveText("1")

  await scene.act("setCount", 41)
  await expect(page.getByRole("status")).toHaveText("41")
  await expect(page).toHaveScreenshot("panel-updated.png")
})
```

Chaque test reçoit une page neuve. Une scène rechargée repart donc toujours de son état initial, et les tests d’un fichier restent indépendants.

`openScene(page, id, options)` prépare la page puis renvoie la scène ouverte.

| Étape                   | Comportement                                                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Média émulé             | `prefers-color-scheme` suit le thème demandé et `prefers-reduced-motion` vaut `reduce`.                                      |
| Chargement              | `/scenes/<id>?theme=<thème>` sur le serveur de scènes. Le thème vaut `dark` par défaut.                                      |
| Attente                 | Fin du module de la scène, polices chargées et deux images affichées. Les animations et transitions sont figées par la page. |
| Échec de construction   | Erreur `scene <id> could not be served` avec le message du bundler.                                                          |
| Exception dans la scène | Erreur `scene <id> failed` avec la pile de l’exception, levée avant le premier geste du test.                                |

La scène ouverte expose les membres suivants.

| Membre                   | Comportement                                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`, `theme`            | Scène et thème chargés.                                                                                                                                |
| `act(nom, ...arguments)` | Appelle dans la page la fonction exportée `nom`, attend sa promesse et renvoie son résultat. Arguments et résultat doivent être sérialisables en JSON. |
| `screenshot`             | Nom de capture `[<dossier>, "<scène>-<thème>.png"]`, utilisable tel quel avec `toHaveScreenshot`.                                                      |

Une action inconnue échoue avec la liste des actions de la scène.

## API de la page

La page d’une scène définit `globalThis.__scene` avant tout module. Un test passe d’habitude par `openScene` et `act`. L’objet reste lisible avec `page.evaluate` pour un besoin ponctuel.

| Champ     | Contenu                                                                                                                           |
| --------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `id`      | Identifiant de la scène.                                                                                                          |
| `theme`   | `dark` ou `light`, lu dans l’adresse.                                                                                             |
| `ready`   | `true` une fois le module terminé, les polices chargées et deux images affichées.                                                 |
| `error`   | `null`, ou la première erreur de la page, exception non rattrapée ou rejet non traité, avec sa pile. Les suivantes sont ignorées. |
| `actions` | Les fonctions exportées par le module de la scène, sous leur nom d’export. Les autres exports sont ignorés.                       |

La page conserve aussi `globalThis.__visualReady`, le signal de la régression visuelle.

## Captures

Les règles de mise à jour des références ci-dessous concernent les comparaisons automatiques. Les [pièces jointes de revue](review.md) restent indépendantes des références de la régression visuelle des scènes.

`toHaveScreenshot` compare la page, ou un localisateur, à la référence du test. La configuration racine fixe le rendu.

- Fenêtre de 960 × 800 pixels à l’échelle 1, la largeur de la régression visuelle.
- Animations désactivées, curseur de saisie masqué, au plus 0,1 % de pixels différents.
- Références à côté du fichier de test, dans `__screenshots__/components/<plateforme>/`, où la plateforme vaut `darwin`, `win32` ou `linux`. Les polices dépendent du système, chaque plateforme a donc ses propres images.

Une scène plus haute que la fenêtre se capture avec `{ fullPage: true }`. Après un clic, une infobulle peut rester affichée sous le pointeur. Déplacer la souris avec `page.mouse.move(0, 0)`, puis attendre `expect(page.getByRole("tooltip")).toHaveCount(0)` avant la capture.

La configuration fixe `updateSnapshots: "none"`, si bien qu’aucune référence n’est écrite sans demande explicite. Une référence absente fait échouer le test avec `A snapshot doesn't exist at <chemin>` avant toute capture de la vue. Seule la capture d’échec de Playwright, qui montre toute la page, est jointe au test dans `tools/playwright/.output/results/`. Pour obtenir l’image de la vue, relancer avec `--update-snapshots=missing`, par exemple `bunx --bun playwright test --pass-with-no-tests --project=components --update-snapshots=missing`. Cette option écrit seulement les références absentes, directement dans `__screenshots__/`. `--update-snapshots` ou `bun run playwright:update` remplacent aussi les références qui diffèrent. Examiner ensuite les images écrites, puis les commiter avec le changement qui les justifie.

## Déclarer un test par scène

`listScenes()` renvoie l’index des scènes, chacune avec `id`, `title`, `plugin` (`null` pour la galerie) et `themes`. Une boucle sur cet index déclare un test par scène et par thème. L’interface de `bun run test:ui` liste alors chacune d’elles, permet de l’ouvrir, de la parcourir et d’y essayer des localisateurs.

```ts
import { listScenes, openScene } from "@chatgpt-mod/playwright"
import { expect, test } from "@playwright/test"

for (const scene of listScenes())
  for (const theme of scene.themes)
    test(scene.title + " (" + theme + ")", async ({ page }) => {
      const opened = await openScene(page, scene.id, { theme })
      await expect(page).toHaveScreenshot(opened.screenshot, { fullPage: true })
    })
```

Playwright déclare les tests avant de démarrer le serveur, de façon synchrone. `listScenes()` lance donc `bun run tools/visual/src/main.ts scenes`, qui imprime l’index en JSON avec la même découverte que le serveur. Le processus principal garde le résultat dans la variable `CHATGPT_MOD_SCENE_INDEX`, et ses workers déclarent ainsi exactement les mêmes tests. Une scène ajoutée apparaît au lancement suivant.

## Serveur de scènes

`bun run tools/visual/src/main.ts serve --port 4174` sert les scènes sur `127.0.0.1`. La configuration Playwright le démarre pour le projet `components` et réutilise un serveur déjà à l’écoute sur ce port s’il a été démarré depuis le même checkout. Un serveur réutilisé reste celui de l’exécution qui l’a démarré et s’arrête avec elle. Une seconde exécution dans le même checkout, par exemple `bun run test:ui` ouvert pendant `bun run test:components` dans un terminal, perd donc ses scènes quand la première se termine. Ses tests suivants échouent alors sur une connexion refusée. Pour mener plusieurs sessions en parallèle, démarrer d’abord le serveur seul avec `bun run tools/visual/src/main.ts serve --port 4174`. Chaque exécution le réutilise et il reste à l’écoute jusqu’à son arrêt. Quand chaque projet nommé sur la ligne de commande est `desktop`, la configuration ne démarre pas ce serveur et ne cherche pas le navigateur des scènes. Comme Playwright, elle lit tous les noms qui suivent `--project` jusqu’à l’option suivante, ainsi que la valeur de chaque `--project=<nom>`. `--project desktop components` démarre donc le serveur. Les processus de test de Playwright reprennent la décision du processus principal, dont ils ne voient pas la ligne de commande.

Le serveur construit les scènes depuis son propre checkout, alors que l’index des tests vient du checkout qui lance Playwright. Avant de réutiliser un serveur, Playwright interroge donc `/checkout?root=<racine du dépôt>` avec la racine du checkout courant. Seul un serveur du même checkout répond 200. Le serveur d’un autre checkout ou d’un autre worktree répond 409, si bien que Playwright essaie de démarrer le sien sur le port occupé. Ce démarrage échoue avec un message qui nomme l’autre checkout. Arrêter ce serveur avant de relancer les tests. Deux checkouts ne lancent donc pas leurs tests de composants en même temps.

La configuration racine lit ces réglages dans `@chatgpt-mod/playwright`. `scenesServer` décrit la commande du serveur et son attente, `scenesOrigin` donne l’adresse de base du projet, `selectsComponents()` dit si la ligne de commande peut lancer ce projet et `sceneBrowser()` renvoie le [navigateur](#navigateur). Ces exports ne servent pas aux tests.

| Adresse                       | Réponse                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------ |
| `/scenes.json`                | Index des scènes, avec `id`, `title`, `plugin` (`null` pour la galerie) et `themes`. |
| `/scenes/<id>?theme=<thème>`  | Page autonome de la scène, avec le thème figé de la plateforme et l’API de la page.  |
| `/scenes/gallery/<onglet>`    | Redirection vers la même adresse complétée par `tab=<onglet>`, lu par la galerie.    |
| `/checkout?root=<chemin>`     | Racine du dépôt servi, avec 200 si `<chemin>` désigne ce dépôt et 409 sinon.         |
| Identifiant inconnu           | 404.                                                                                 |
| Identifiant en double         | 500 avec `duplicate scene id: <id>`, pour toutes les scènes et pour l’index.         |
| Scène qui ne se construit pas | 500 avec le message du bundler.                                                      |
| Autre en-tête `Host`          | 403, quelle que soit l’adresse, `/checkout` compris.                                 |

Le serveur écoute seulement sur `127.0.0.1` et n’accepte que les requêtes dont l’en-tête `Host` vaut `127.0.0.1:<port>` ou `localhost:<port>`, sans tenir compte de la casse. Toute autre valeur, ou son absence, reçoit 403. Une page web ouverte dans un navigateur peut faire pointer son propre nom de domaine vers `127.0.0.1` pour atteindre le serveur. Elle envoie alors ce nom dans `Host` et ne lit ni le chemin du checkout ni le code des scènes. Playwright, `openScene` et la vérification du port occupé utilisent `127.0.0.1` et ne sont pas concernés.

Chaque requête relit la liste des scènes, le thème figé et le code. Une vue modifiée apparaît donc au lancement suivant d’un test, même avec un serveur réutilisé. Une scène se construit en quelques centaines de millisecondes. Les scènes des plugins utilisent la version de développement de React, comme dans la régression visuelle, et la galerie sa version de production.

Le thème est celui de `tools/visual/fixtures/`, choisi selon la plateforme comme pour la régression visuelle. `bun run visual:snapshot` le met à jour depuis une copie en cours d’exécution.

## Navigateur

Le projet `components` rend les scènes avec le même navigateur que la régression visuelle. La configuration le demande à `bun run tools/visual/src/main.ts browser`, seul endroit qui connaît les emplacements possibles. La commande imprime en JSON l’exécutable choisi (`executable`, `null` si aucun) et la version du Chromium de référence (`reference`). L’ordre de recherche est le suivant.

1. La variable `CHATGPT_MOD_BROWSER`, chemin d’un exécutable Chromium.
2. Sous macOS, le Chromium headless de référence de la régression visuelle dans `tools/visual/.output/browser/`, puis Google Chrome, Microsoft Edge et Chromium dans `/Applications`.
3. Sous Windows, Edge puis Chrome dans leurs dossiers d’installation habituels.

Si aucun n’est trouvé, Playwright utilise son propre Chromium. L’installer une fois avec `bunx --bun playwright install chromium`. Les références macOS sont produites avec le Chromium headless de référence. Un autre navigateur peut décaler l’antialiasing et faire échouer des captures sans changement réel. Sous macOS, installer donc la référence avec la commande de la [régression visuelle](fidelity.md#références-macos). Sans elle, un Chrome installé passe avant le Chromium de Playwright.

En intégration continue, le job macOS installe cette version de référence et la désigne par `CHATGPT_MOD_BROWSER`. Le Chrome livré avec l’image du runner, dont la version change avec l’image, n’est donc jamais utilisé. Le job Linux utilise le Chromium de la version de Playwright verrouillée par `bun.lock`.

## Commandes

| Commande                                                                                  | Effet                                                                                                                                                    |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run test:components`                                                                 | Tous les tests de composants, scènes comprises, avec le serveur démarré si besoin.                                                                       |
| `bunx --bun playwright test --pass-with-no-tests --project=components --update-snapshots` | Même parcours, et les captures obtenues remplacent les références.                                                                                       |
| `bunx --bun playwright test --pass-with-no-tests --project=components plugins/<id>`       | Les tests d’un seul plugin.                                                                                                                              |
| `bun run test:ui`                                                                         | Interface Playwright sur tous les projets, avec la liste des scènes.                                                                                     |
| `bun run tools/visual/src/main.ts serve --port 4174`                                      | Serveur seul, pour ouvrir une scène dans un navigateur, garder un serveur entre essais du même checkout ou le partager entre des exécutions simultanées. |
| `bun run tools/visual/src/main.ts scenes`                                                 | Index des scènes en JSON.                                                                                                                                |
| `bun run tools/visual/src/main.ts browser`                                                | Navigateur choisi pour les captures et version du Chromium de référence, en JSON.                                                                        |

Sans `--pass-with-no-tests`, Playwright échoue avec `No tests found` quand aucun fichier ne correspond, par exemple avant le premier `*.component.pw.ts` du dépôt ou pour un plugin qui n’en a pas. Les scripts `test:components`, `test:desktop` et `playwright:update` de `package.json` la portent déjà.

Les rapports, traces et captures d’échec sont écrits dans `tools/playwright/.output/`, ignoré par Git. Une trace s’ouvre avec `bunx --bun playwright show-trace <fichier>`.

## Limites

- Les vues tournent avec les doubles du SDK et le thème figé. Ni les ancres de Codex, ni ses largeurs, ni ses styles réels n’entrent en jeu. Les tests sur la copie réelle couvrent ces points.
- Une action est une fonction exportée par la scène. Une scène qui n’exporte rien se pilote uniquement par l’interface.
- Le module d’une scène s’exécute une fois par page. Revenir à l’état initial demande de rouvrir la scène.
- Les scènes de plugins existent aussi dans la régression visuelle, qui garde ses propres références. Une même vue peut donc avoir deux images de référence à mettre à jour.
- Le port 4174 est fixe. Un autre programme à l’écoute sur ce port fait en général échouer le démarrage du serveur avec `Failed to start server. Is port 4174 in use?`, et il faut libérer le port avant de relancer les tests. Seul un programme qui répond à `/checkout` avec un statut de 200 à 403 serait réutilisé à tort, et les tests échoueraient alors au chargement des scènes.
- La suite a été vérifiée sous macOS. Sous Windows, la résolution du navigateur et le thème figé existent, mais aucune référence `win32` n’a encore été produite.

## Revue graphique

`reviewBounds(target, others = [])` renvoie une promesse du rectangle englobant les localisateurs Playwright dans la page complète, en pixels CSS à échelle 1. Choisir le groupe accessible du composant ou réunir ses différentes régions. Une cible absente ou sans surface fait échouer la mesure.

Utiliser [Atelier](review.md) avec `bun run review` et le skill local `.agents/skills/playwright-review/SKILL.md`. Un test participe à la revue en joignant une capture PNG en mémoire. Le test ordinaire se termine sans attendre de commentaire.

### Monter le composant seul

Une scène peut préparer deux rendus dans le même test. Passer `component: componentKey(test.info())` à `openScene`. La clé associe le sous-dossier du test et le nom du fichier avant `.component.pw.ts`. Un test `project/kanban/Card.component.pw.ts` cible la déclaration de `Card` dans `src/project/kanban.tsx` ou `src/views/project/kanban.tsx`. Le serveur instrumente uniquement le module correspondant du plugin pendant la construction en mémoire. Les scènes ouvertes sans cette clé restent inchangées.

Après les contrôles et la capture en contexte, appeler `await isolatedCapture(target, info)` en dernière étape. La scène choisit l’instance qui contient le repère, puis une instance visible qu’il contient. À défaut, elle prend la première instance visible, puis la première montée, notamment pour les portails. Choisir un repère non ambigu si le composant est répété.

Un nouveau montage React utilise les propriétés de cette instance dans un portail sur un nouveau corps de document. L’ancien arbre reste en mémoire pour fournir les contextes React et les services simulés. Les parents visuels ne participent plus à la mise en page. Les enfants propres au composant restent présents. La largeur initiale peut venir du rendu d’origine. La capture PNG porte sur la page entière après ajustement de la fenêtre. La scène d’origine n’est plus utilisable après ce montage.

L’état local est réinitialisé. Un troisième argument de type `Locator` permet de recliquer sur le déclencheur du composant isolé, par exemple pour rouvrir des détails. Le test vérifie alors que la cible redevient visible. Le mécanisme couvre les fonctions déclarées en tête de ligne dans un module TSX avec `function Name(` ou `const Name = `, y compris les fonctions privées. Pour une classe, un export renommé ou des contextes non reproductibles, prévoir une scène dédiée. Une absence de composant ou de surface visible fait échouer le test.

Les pièces `review-component` et `review-isolated` associent les métadonnées et le second PNG au test. Le rapport contient les repères Playwright, des styles calculés et un extrait de l’arbre ARIA par rendu. Ces informations aident à examiner les rôles et les noms accessibles sans certifier la conformité aux critères d’accessibilité.
