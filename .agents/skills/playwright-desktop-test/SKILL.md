---
name: playwright-desktop-test
description: Écrire ou modifier un scénario Playwright de bout en bout sur la vraie copie patchée de Codex Desktop (`*.desktop.pw.ts`, `useDesktop`, modèle scripté, surfaces `anchor:`/`panel:`/`tab:`/`section:`). Pour une vue rendue avec les doubles du SDK, utiliser playwright-component-test.
---

# Scénario sur la copie réelle

Un scénario `*.desktop.pw.ts` lance une copie jetable de Codex Desktop, s’y attache par CDP, répond aux requêtes du modèle avec des règles écrites par le test et pilote les surfaces des plugins dans la vraie fenêtre. L’API (`useDesktop`, membres du run, cibles, modèle scripté, erreurs) est décrite dans [docs/specs/desktop-testing.md](../../../docs/specs/desktop-testing.md). Ce skill donne l’ordre de travail et les pièges du dépôt.

## 1. Confirmer la famille et les prérequis

- Consulter le tableau « Choisir la bonne famille » de la spec. Une panne, une notification perdue ou un ordre précis relèvent du simulateur sans IA, que la copie réelle ne sait pas provoquer. La copie réelle prouve ce que les doubles ne voient pas, comme la présence d’une ancre sur un build, une largeur réelle ou le thème de Codex.
- La copie réelle tourne seulement sous macOS. `bun run codex-mod status` donne le build de ChatGPT présent et doit montrer une copie installée pour lui (`installed` non nul), sinon lancer `bun run codex-mod install`.
- Le harnais lance la copie seul et ne l’arrête qu’avec `stop --run <id>`. Une fenêtre jetable s’ouvre à côté des copies de l’utilisateur, qui restent ouvertes. Le harnais ne touche ni l’application officielle ni `~/.codex`.
- Les ancres montées dépendent du profil d’adaptateur que `selectProfile` choisit pour ce build dans `packages/codex-adapter/src/profiles.ts`. Chaque profil n’accepte que les versions que teste sa fonction `matches`. Un autre build reçoit le profil de repli, qui déclare dans sa table d’ancres celles qu’il ne monte pas, avec leur motif (`profiles/26-1201/ui.ts`). Comparer le build donné par `status` à ces profils avant d’écrire un scénario qui dépend d’une ancre. Pendant un run, l’annotation `onboarding` et `run.diagnostics()` signalent le même cas. Une ancre absente du profil retenu demande d’abord de qualifier le build (« Nouveau build » dans `AGENTS.md`).

## 2. Choisir les surfaces

- Une cible a la forme `anchor:<ancre>`, `panel:<plugin>/<id>`, `tab:<plugin>/<id>` ou `section:<plugin>`. Les identifiants d’ancres sont dans `packages/sdk/src/surfaces/anchors.ts`, ceux des panneaux et onglets dans le code du plugin.
- À l’intérieur d’une surface, chercher par rôle et nom accessible (`run.surface(cible).getByRole(...)`).
- Un élément natif de Codex s’atteint par le clavier ou par un texte visible ([règle d’or](../../../docs/adr/0006-regle-d-or.md)). Avant d’envoyer un message au clavier, vérifier que le texte tapé est visible, ce qui confirme que la saisie a le focus. Une surface que le plugin ne peut pas exposer demande une nouvelle capacité du SDK, selon la section « Nouvelle capacité » d’`AGENTS.md`, avant le scénario.

## 3. Scripter le modèle

- Écrire les règles d’après le texte de la requête (`request.text`), ses éléments (`request.items`, par exemple un `type` `function_call_output` après un appel d’outil) ou les outils proposés (`request.tools`). Le rang d’une requête ne sert jamais de critère.
- Codex envoie aussi des requêtes de service, par exemple pour nommer la conversation, et celle-ci peut citer le message de l’utilisateur. Une règle fondée sur ce seul texte y répond aussi, et la réponse peut alors s’afficher deux fois, dans le fil et comme titre. Distinguer le tour principal par un critère vu dans de vraies requêtes, et viser le texte attendu dans la bonne surface ou avec `{ exact: true }`.
- Terminer par une règle de repli `{ when: () => true, reply: … }`. Une requête sans règle reçoit une erreur 400.
- Pour connaître les outils et le texte que Codex envoie, joindre `run.model.requests()` et `run.diagnostics()` au rapport avec `test.info().attach`, dans un test exploratoire ou dans un `afterEach` en cas d’échec. Écrire ensuite les règles d’après ce que montre le rapport.
- Pour attendre la requête qu’un geste provoque, relever `const since = run.model.requests().length` avant le geste, puis appeler `run.model.waitFor(prédicat, { since })`.

## 4. Écrire le scénario

- Fichier `plugins/<id>/test/playwright/<nom>.desktop.pw.ts`, avec un seul `useDesktop(options)` en tête. Les tests du fichier s’exécutent dans l’ordre et partagent la fenêtre et son état. Chaque fichier repart d’un profil neuf. Le `package.json` du plugin reste inchangé, la racine déclare le harnais et `@playwright/test`.
- Les hooks du fichier (`afterEach` par exemple) peuvent appeler la fonction renvoyée par `useDesktop`, une fois le run démarré.
- Pour une capture comparée, appeler `await run.freeze()`, puis `toHaveScreenshot(run.snapshot("<nom>.png"))` sur la surface, ce qui range la référence sous le profil du build. `run.capture(cible, nom)` joint une image au rapport pour la revue, sans comparaison.
- Remplacer chaque attente fixe par une assertion Playwright qui réessaie (`await expect(...).toBeVisible()`) ou par `waitFor` sur le modèle.

## 5. Lancer, produire les références, vérifier

- Un fichier seul se lance avec `bun run build && bunx --bun playwright test --project=desktop plugins/<id>/test/playwright/<nom>.desktop.pw.ts`. `bun run test:ui` montre chaque étape, en cochant le projet `desktop` dans le filtre « Projects ».
- Les références manquantes s’écrivent en ajoutant `--update-snapshots=missing`. Ouvrir chaque image écrite sous `__screenshots__/desktop/<plateforme>/<profil>/`, vérifier qu’elle montre l’état voulu, puis la committer avec le scénario.
- Le job `desktop` de la CI ne part qu’à la main sur un runner qui n’existe pas encore. La preuve vient donc de l’exécution locale. Sans lancement possible, vérifier au moins les types, le lint, Knip, `bunx --bun playwright test --list --project=desktop` et un passage avec `CHATGPT_MOD_DESKTOP_SKIP=1`, puis dire que le scénario n’a jamais tourné.

Le travail est fini quand toutes ces conditions sont vraies.

- Le fichier passe deux fois de suite sans option de mise à jour, sans avertissement `onboarding` imprévu.
- `bun run codex-mod status` ne liste plus aucun run lancé par ces essais.
- Chaque référence écrite a été ouverte et montre l’état voulu.
- `bun run check` passe.

Un échec, une copie restée ouverte ou une capture qui diffère se diagnostiquent avec `playwright-test-triage`.
