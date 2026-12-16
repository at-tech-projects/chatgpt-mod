---
name: playwright-component-test
description: Écrire ou modifier un test Playwright de composant, qui rend une vue de plugin avec les doubles du SDK dans Chromium (scène `*.visual.ts`, test `*.component.pw.ts`, captures de référence). Pour la vraie fenêtre de Codex, utiliser playwright-desktop-test.
---

# Test de composant Playwright

Un test de composant ouvre une **scène** dans Chromium, la pilote par les rôles et les noms accessibles, puis compare son rendu à une référence. Une scène est une page autonome qui monte une vue avec les doubles du SDK. L’API (`openScene`, `act`, `listScenes`, serveur, navigateur) est décrite dans [docs/specs/playwright-components.md](../../../docs/specs/playwright-components.md). Ce skill donne l’ordre de travail et les pièges du dépôt.

## 1. Confirmer la famille

Consulter le tableau « Choisir la bonne famille » de [desktop-testing.md](../../../docs/specs/desktop-testing.md#choisir-la-bonne-famille).

- Ordre des événements, panne, reprise ou contenu des requêtes relèvent du simulateur sans IA dans `bun test` ([testing-plugins.md](../../../docs/specs/testing-plugins.md)).
- Ancre réelle, largeur réelle ou thème réel de Codex relèvent de `playwright-desktop-test`.
- Le test de composant couvre les interactions dans une vraie page et le rendu d’une vue.

## 2. Trouver ou écrire la scène

- `bun run tools/visual/src/main.ts scenes` liste les scènes existantes. Réutiliser celle qui atteint déjà l’état voulu.
- Une nouvelle scène va dans `plugins/<id>/test/visual/<nom>.visual.ts` et reçoit l’identifiant `<dossier du plugin>/<nom>`. Son module monte la vue avec `testCore` ou `createCodexSimulator` et la conduit jusqu’à l’état initial des tests. Suivre les scènes voisines du plugin, par exemple la `fixture()` de `plugins/orchestrator/test/fixture.ts`.
- Chaque fonction exportée devient une action de `scene.act`. Arguments et résultat passent en JSON. Le commentaire `/** @public */` évite que Knip la signale.
- Une nouvelle scène entre aussi dans la régression visuelle (`bun run test:visual`), qui exige sa propre référence. L’écrire avec `bun run visual:update --only plugin-<dossier>-<nom>` puis la relire ([régression visuelle](../../../docs/specs/fidelity.md#régression-visuelle)).

## 3. Écrire le test

- Fichier `plugins/<id>/test/playwright/<nom>.component.pw.ts`. C’est le seul emplacement que les projets Playwright, Knip et le lint acceptent. Il peut importer `@chatgpt-mod/playwright`, `@chatgpt-mod/sdk`, `@chatgpt-mod/ui` et `@playwright/test`.
- Désigner chaque élément par son rôle et son nom accessible (`getByRole`, `getByLabel`), comme une personne au clavier. La règle d’or ([ADR 0006](../../../docs/adr/0006-regle-d-or.md)) tient aussi dans les tests.
- Chaque test reçoit une page neuve et repart de l’état initial de la scène. Une mise à jour venue des services passe par `scene.act`.
- Avant une capture qui suit un clic, déplacer la souris avec `page.mouse.move(0, 0)` et attendre `expect(page.getByRole("tooltip")).toHaveCount(0)`. Une scène plus haute que la fenêtre se capture avec `{ fullPage: true }`.

## 4. Produire et relire les références

- Sous macOS, les références viennent du Chromium headless de référence. `bun run tools/visual/src/main.ts browser` doit renvoyer un `executable` sous `tools/visual/.output/browser/`. Sinon, l’installer avec la commande de [fidelity.md](../../../docs/specs/fidelity.md#références-macos), faute de quoi l’antialiasing d’un autre navigateur décale les captures.
- Écrire les références manquantes du plugin avec `bunx --bun playwright test --project=components plugins/<id> --update-snapshots=missing`.
- Ouvrir chaque image écrite sous `__screenshots__/components/<plateforme>/` et vérifier qu’elle montre la vue attendue, sans infobulle, focus ou état parasite. Les committer avec le test.
- La CI écrit les références Linux manquantes et les publie dans l’artefact `playwright-references-Linux` du workflow Playwright. Les récupérer avec `gh run download <run> -n playwright-references-Linux`, les relire, puis les committer.

## 5. Vérifier

Le travail est fini quand toutes ces conditions sont vraies.

- Le test passe sans option de mise à jour, puis avec `--repeat-each=3`.
- Chaque référence écrite a été ouverte et montre l’état voulu. Elle est commitée à côté du test, avec la référence de régression visuelle d’une nouvelle scène.
- `bun run check` passe, ce qui couvre le lint, Knip et les types des nouveaux fichiers.

Un échec ou une capture qui diffère se diagnostique avec `playwright-test-triage`.
