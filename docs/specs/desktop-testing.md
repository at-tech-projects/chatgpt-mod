# Tests Playwright et copie réelle

Le dépôt a trois façons de vérifier un plugin. Le [simulateur sans IA](testing-plugins.md) reste la base des tests de comportement, dans `bun test`. Playwright ajoute deux familles qui affichent les vues dans un vrai navigateur. Les [tests de composants](playwright-components.md) rendent les vues d’un plugin avec les doubles du SDK dans Chromium. Les tests sur la copie réelle, décrits ici, lancent la copie patchée de Codex Desktop dans un profil jetable et pilotent les surfaces des plugins dans la vraie fenêtre. La décision et ses limites sont dans l’[ADR 0042](../adr/0042-tests-sur-la-copie-reelle.md).

## Choisir la bonne famille

Deux questions orientent le choix. Le scénario doit-il voir la vraie application ? Vérifie-t-il un comportement ou un rendu ?

| Moteur                | Fonctionnel                                                                                                  | Visuel                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Simulé dans Happy DOM | `createCodexSimulator` et `testCore` dans `bun test`. Pannes, ordre des événements, reprise. Toujours en CI. | Aucun rendu visible.                                                          |
| Doubles dans Chromium | Projet Playwright `components`. Interactions par rôle sur une vue montée avec les doubles.                   | Captures comparées par `toHaveScreenshot`, thème figé de Codex.               |
| Copie réelle          | Projet Playwright `desktop`. Montage dans les ancres, parcours nominaux, échanges avec le modèle scripté.    | Captures limitées à une surface, comparées par build, et trace de la fenêtre. |

Un comportement qui dépend d’une panne, d’une notification perdue ou d’un ordre précis reste dans le simulateur. La copie réelle ne sait pas provoquer ces cas. Elle prouve en revanche ce que les autres familles ne voient pas, comme la présence d’une ancre sur un build, la largeur réelle d’un panneau ou le thème de Codex.

## Lancer les tests et l’interface

Playwright Test exécute les scénarios sous Bun (`bunx --bun playwright`). La [configuration](../../playwright.config.ts) déclare les projets `components` (`*.component.pw.ts`) et `desktop` (`*.desktop.pw.ts`). Seuls ces deux suffixes comptent. Un fichier `*.pw.ts` sans l’un d’eux n’est exécuté par aucun projet, et Knip le signale comme inutilisé.

| Commande                      | Effet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bun run test:ui`             | Build, puis l’interface Playwright. Elle liste tous les scénarios des deux projets, les exécute et montre chaque étape avec le DOM et l’image de la fenêtre à cet instant. Au premier affichage, seul le projet `components` est coché. Cocher `desktop` dans le filtre « Projects » pour voir les scénarios sur la copie réelle.                                                                                                                                                                      |
| `bun run test:components`     | Les tests de composants seuls, sans build ni copie.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `bun run test:desktop`        | Build, puis les fichiers `*.desktop.pw.ts`, avec une copie jetable par fichier et deux fichiers à la fois au plus.                                                                                                                                                                                                                                                                                                                                                                                     |
| `bun run playwright:update`   | Même parcours que `test:ui` sans interface, et les captures obtenues remplacent les références.                                                                                                                                                                                                                                                                                                                                                                                                        |
| `bun test` ou `bun run check` | Ignorent les fichiers `*.pw.ts`. Les fonctions pures du harnais sont testées par `tools/playwright/test/harness.test.ts`. Son cycle de vie l’est par `tools/playwright/test/lifecycle.test.ts` avec un patcher simulé, sans copie ni navigateur. Ce test couvre l’annulation d’un démarrage, l’arrêt du run à la fin d’un fichier, la conservation des journaux, l’ordre de l’arrêt et le refus d’un nom de fichier de départ qui contient un chemin ou qui remplacerait un fichier du modèle scripté. |

Sur la copie réelle, les instantanés du DOM gardent le style de Codex. La visionneuse de traces ne sait pas charger les feuilles servies en `app://`. Au début de chaque test, le harnais place donc une copie de leurs règles dans une balise `<style>` juste après chaque feuille. Les règles et leur place dans la cascade ne changent pas, et une capture de la fenêtre avant et après cette copie est identique au pixel près. Chaque copie suit sa feuille pendant le test. Elle disparaît quand la feuille est retirée ou désactivée, et reprend les règles et le média de la feuille quand celle-ci change d’adresse ou de média. Une règle qu’un script ajoute à une feuille déjà chargée n’est recopiée qu’au début du test suivant. Jusque-là, la copie peut masquer cette règle dans la fenêtre. Les polices et images en `app://` restent absentes des instantanés. La bande d’images en haut de la trace montre, elle, les vrais pixels de la fenêtre.

Le rapport HTML, les traces et les captures d’échec sont écrits sous `tools/playwright/.output/`, ignoré par Git. `bunx --bun playwright show-report tools/playwright/.output/report` ouvre le rapport. Une trace s’ouvre aussi seule avec `bunx --bun playwright show-trace <trace.zip>`.

Sur la copie réelle, chaque fichier de test a aussi sa trace complète, ses captures de revue et les journaux de son run. Leur nom reprend le chemin du fichier depuis la racine du dépôt, sans le suffixe `.desktop.pw.ts`. Deux plugins qui ont un fichier du même nom gardent ainsi des sorties distinctes. Pour `plugins/demo/test/playwright/panneau.desktop.pw.ts`, la trace est `traces/plugins-demo-test-playwright-panneau.zip` et les captures vont sous `captures/plugins-demo-test-playwright-panneau/<plateforme>-<profil>/`. Avant l’arrêt du run, qui supprime son dossier, le journal de lancement et le journal du chargeur sont copiés sous `logs/plugins-demo-test-playwright-panneau/` (`launch.log` et `loader.log`) et joints au rapport.

Le projet `desktop` désactive la trace par test de Playwright (`trace: "off"` dans la configuration). Playwright trace sinon la fenêtre dès que le harnais s’y attache et refuse la trace du fichier. L’interface (`test:ui`) et l’option `--trace` imposent malgré tout leur trace par test. Le harnais n’écrit alors pas la trace du fichier et le signale dans la sortie du test et par l’annotation `trace` sur chaque test du fichier. Chaque test garde sa propre trace dans l’interface ou dans le rapport.

## Prérequis de la copie réelle

- macOS, avec la copie installée par `bun run codex-mod install` pour le build de ChatGPT présent. Windows n’a pas encore de lancement jetable. Ailleurs, les fichiers `*.desktop.pw.ts` sont ignorés avec le motif affiché. `CHATGPT_MOD_DESKTOP_SKIP=1` les ignore aussi sur macOS.
- `bun run build`, que `test:desktop` et `test:ui` lancent eux-mêmes. La copie lit le chargeur et les plugins de `dist/`.
- Aucun compte. Le profil reçoit un `config.toml` qui envoie les requêtes du modèle au [modèle scripté](#modèle-scripté) et une clé locale de test qui ne quitte pas la boucle locale.

Une copie de développement déjà ouverte peut rester ouverte. Le lancement jetable a son propre profil, son propre trousseau, son propre journal de démarrage et son propre port. L’arrêt ciblé ne ferme que lui ([contrat du patcher](patcher.md)).

## Écrire un scénario sur la copie réelle

Un plugin place ses fichiers Playwright dans `test/playwright/`. Ce dossier seul peut importer `@chatgpt-mod/playwright`.

```ts
import { reply, rules, useDesktop } from "@chatgpt-mod/playwright"
import { expect, test } from "@playwright/test"

const desktop = useDesktop({
  respond: rules(
    { when: (request) => request.text.includes("Bonjour"), reply: reply.text("Bien reçu.") },
    { when: () => true, reply: reply.text("Réponse de service.") },
  ),
})

test("le réglage du plugin est monté sur Nouveau chat", async () => {
  const run = desktop()
  const setup = run.surface("anchor:new-chat.setup")
  await expect(setup.getByRole("switch")).toBeVisible()
  await run.freeze()
  await expect(setup.first()).toHaveScreenshot(run.snapshot("new-chat-setup.png"))
})
```

`useDesktop(options)`, appelé une fois en tête de fichier, lance une copie avant le premier test et l’arrête après le dernier. Les tests du fichier s’exécutent dans l’ordre et partagent la fenêtre et son état. Chaque fichier commence sur un profil neuf. La fonction renvoyée donne le run courant à partir du premier test.

Dès que le patcher confirme le lancement, l’identifiant du run apparaît dans la sortie du test (`desktop run <id> launched`) et dans l’annotation `desktop run` de chaque test du fichier. Un démarrage qui dépasse le délai du `beforeAll` est interrompu à la fin du fichier. Un lancement encore en cours se termine d’abord, puis son run est arrêté avec le reste. L’appel au patcher reçoit SIGTERM après 150 secondes pour `launch` et 60 secondes pour `stop`, puis SIGKILL s’il n’a pas fini 60 secondes plus tard. Un `launch` dure donc au plus 210 secondes et un `stop` au plus 120 secondes.

| Option       | Effet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `respond`    | Règles du [modèle scripté](#modèle-scripté). Par défaut, chaque requête reçoit un court texte fixe.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `seed`       | Fichiers ajoutés au `CODEX_HOME` jetable. Uniquement des fichiers ordinaires, sans sous-dossier. Le harnais y écrit lui-même `config.toml` et `auth.json` pour le modèle scripté, et un fichier de départ portant l’un de ces noms fait échouer le démarrage avec `seed files may not replace`. Un `.codex-global-state.json` fourni ici remplace l’état d’accueil que le harnais écrit par défaut (voir `onboarding`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `onboarding` | `true` affiche le questionnaire de premier lancement. Par défaut, le dossier de départ contient un `.codex-global-state.json` qui le marque comme terminé. Cet état est celui de la famille de builds la plus récente que connaît l’adaptateur. Il vient du champ `onboarding` de son profil, que vérifie la fixture `packages/codex-adapter/test/fixtures/26-1209/onboarded-state.json` ([ADR 0042](../adr/0042-tests-sur-la-copie-reelle.md)). Quand l’adaptateur ne retient pas ce profil comme correspondance exacte du build lancé, le harnais ajoute au test une annotation d’avertissement et un message dans le journal. Ils nomment le build lancé et le profil dont l’état a été écrit, puis indiquent où ajouter l’état d’accueil de ce build, dans `packages/codex-adapter/src/profiles`. Un autre build de la même famille, comme 26.1209.41427, déclenche donc aussi cet avertissement, tout comme un build que les diagnostics de l’hôte ne donnent pas. Si le questionnaire couvre alors la fenêtre, ajouter l’état d’accueil du nouveau build à son profil et à sa fixture. |
| `theme`      | `"dark"` (défaut) ou `"light"`, appliqué par émulation du média `prefers-color-scheme`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `viewport`   | Taille du rendu, `1280 × 800` par défaut. Fixée par émulation pour que les captures ne dépendent pas de l’écran.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `examples`   | Charge aussi les plugins d’exemple.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `name`       | Nom du run dans les sorties, pour sa trace et ses captures. `useDesktop` donne le chemin du fichier de test, `startDesktop` prend par défaut l’identifiant du run.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

Le run expose les éléments suivants.

| Membre                      | Comportement                                                                                                                                                                                                                                                                                                                  |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `page`                      | Page Playwright de la fenêtre principale (`app://-/index.html`).                                                                                                                                                                                                                                                              |
| `model`                     | Modèle scripté du run. `requests()` liste les requêtes reçues et `waitFor(prédicat, options)` renvoie la première qui correspond, déjà reçue ou à venir ([attente](#attendre-une-requête)).                                                                                                                                   |
| `surface(cible)`            | Localisateur Playwright de la surface. Les recherches par rôle se font ensuite à l’intérieur.                                                                                                                                                                                                                                 |
| `freeze()`                  | Coupe animations, transitions et curseur clignotant dans la page affichée, avant une capture. Le gel dure jusqu’à la prochaine navigation ou au prochain rechargement de la fenêtre, donc aussi pour les tests suivants du fichier. Un nouvel appel après un rechargement le rétablit, et `capture()` l’applique de lui-même. |
| `snapshot(nom)`             | Nom à passer à `toHaveScreenshot`. Il range la référence sous le profil d’adaptateur du build.                                                                                                                                                                                                                                |
| `capture(cible, nom)`       | Capture la première instance d’une surface pour la revue, l’écrit sous `.output/captures/` et la joint au rapport du test.                                                                                                                                                                                                    |
| `diagnostics()`             | Résultat de `__chatgptMod.diagnostics()`, dont le profil d’adaptateur choisi et l’état de chaque ancre.                                                                                                                                                                                                                       |
| `profile`                   | Profil d’adaptateur que l’hôte a choisi pour le build, sous une forme utilisable comme nom de fichier, par exemple `26.1209.22210`. Un build inconnu donne le nom du profil de repli. `unknown` signale des diagnostics illisibles. `snapshot()` et les dossiers de `capture()` s’en servent.                                 |
| `run`, `port`, `profileDir` | Identité du lancement jetable, utile pour lire ses journaux pendant le run. Ils sont copiés dans les sorties avant l’arrêt.                                                                                                                                                                                                   |

`startDesktop(options)` fournit le même run hors de `useDesktop`, avec `stop()` à appeler soi-même.

L’entrée `@chatgpt-mod/playwright` expose les éléments suivants.

| Export                                                                                                      | Usage                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `useDesktop`, `startDesktop` et les types `DesktopOptions`, `DesktopRun`, `DesktopSession`, `SurfaceTarget` | Scénarios sur la copie réelle.                                                                                               |
| `reply`, `rules`, `ScriptedModelError` et les types `ModelReply`, `ModelRequest`                            | [Modèle scripté](#modèle-scripté).                                                                                           |
| `listScenes`, `openScene` et les types `SceneInfo`, `SceneTheme`, `OpenSceneOptions`, `OpenedScene`         | [Tests de composants](playwright-components.md).                                                                             |
| `sceneBrowser`, `scenesOrigin`, `scenesServer`, `selectsComponents`                                         | Réservés à la configuration racine `playwright.config.ts` ([serveur de scènes](playwright-components.md#serveur-de-scènes)). |

### Désigner une surface

Une cible a la forme `<type>:<identifiant>`. Le harnais la transmet à `__chatgptMod.locate`, que l’adaptateur résout avec le profil du build.

| Cible                 | Élément désigné                                                      |
| --------------------- | -------------------------------------------------------------------- |
| `anchor:<ancre>`      | Chaque instance d’une ancre portant au moins un composant de plugin. |
| `panel:<plugin>/<id>` | Un panneau ouvert du plugin, latéral ou en fenêtre.                  |
| `tab:<plugin>/<id>`   | Le contenu d’un onglet de plugin dans la barre de Codex.             |
| `section:<plugin>`    | La page du plugin dans les réglages Mods, quand elle est ouverte.    |

Une cible mal formée ou d’un type inconnu, comme `button:Envoyer`, lève `invalid surface target` dès l’appel de `surface(cible)`. Un identifiant inconnu ou une surface absente donne une liste vide. Le localisateur attend alors l’apparition de la surface jusqu’au délai de Playwright. Il attend de même tant que le chargeur n’a pas démarré dans la fenêtre, après un rechargement par exemple. Un hôte sans `locate` fait au contraire échouer la recherche aussitôt avec `host without locate`. Les éléments natifs de Codex ne sont pas des surfaces. Un scénario les atteint seulement par le clavier ou par un texte visible, jamais par un sélecteur CSS ([règle d’or](../adr/0006-regle-d-or.md)). Hors ligne, `testCore().locate(cible)` applique la même grammaire ([tests sans IA](testing-plugins.md)).

### Modèle scripté

`packages/scripted-model` sert l’API Responses sur `127.0.0.1` avec un port libre. La fonction `respond` reçoit chaque requête de Codex sous la forme suivante.

| Champ   | Contenu                                                                                                                                                     |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model` | Modèle demandé par Codex.                                                                                                                                   |
| `body`  | Corps JSON tel que reçu.                                                                                                                                    |
| `input` | Champ `input` du corps, sans transformation.                                                                                                                |
| `items` | Entrée aplatie dans l’ordre reçu, chaque élément avec son `type`, son `role` et son `text`.                                                                 |
| `text`  | Textes de tous les éléments, séparés par un saut de ligne.                                                                                                  |
| `tools` | Outils proposés, espaces dépliés. Chacun a son `name`, le `namespace` de son espace pour un outil d’espace de noms et ses `parameters` quand il en déclare. |

`respond` renvoie, directement ou par une promesse, l’une des réponses suivantes.

| Réponse                                          | Effet dans Codex                                                                                                                                                                                                                    |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reply.text(texte)`                              | Un message de l’assistant, puis la fin du tour.                                                                                                                                                                                     |
| `reply.tool({ name, namespace, arguments, id })` | Un appel d’outil. Codex l’exécute puis renvoie une nouvelle requête. `arguments` est sérialisé en JSON s’il n’est pas une chaîne. `id` fixe la base des identifiants `resp_`, `fc_` et `call_` de la réponse, aléatoire par défaut. |
| `reply.hold()`                                   | Le tour reste en cours jusqu’à son interruption ou l’arrêt du run. L’arrêt réinitialise la connexion du flux, et Codex voit une erreur réseau.                                                                                      |
| `reply.reject(statut, message, type)`            | Une erreur du fournisseur au format OpenAI. `type` vaut `server_error` par défaut pour un statut de 500 ou plus, `invalid_request_error` sinon.                                                                                     |
| `reply.delay(ms, réponse)`                       | La réponse indiquée, après le délai.                                                                                                                                                                                                |

`rules({ when, reply }, …)` compose des règles, la première qui correspond répond. `reply` est une réponse fixe ou une fonction qui reçoit la requête et renvoie une réponse, directement ou par une promesse. Une requête sans règle reçoit une erreur 400, d’où une dernière règle de repli `{ when: () => true, reply: … }` dans la plupart des scénarios. Écrire les règles d’après le texte de la requête ou les outils proposés, jamais d’après le rang de la requête. Codex peut envoyer des requêtes de service, par exemple pour nommer une conversation.

Une règle qui lève une erreur reçoit une erreur JSON 500 de type `server_error` dont le message nomme la cause. Une réponse que le serveur ne peut pas envoyer, comme un `reply.reject` au statut invalide, reçoit la même erreur. Codex réessaie les erreurs 5xx. Une règle cassée se voit donc comme plusieurs requêtes identiques dans `requests()`, puis comme un échec du tour qui n’arrive qu’après ces essais.

#### Attendre une requête

`run.model.requests()` renvoie les requêtes valides reçues, dans l’ordre d’arrivée. `run.model.waitFor(prédicat, { since, timeoutMs })` renvoie la première requête qui satisfait le prédicat parmi celles de rang `since` ou plus, qu’elle soit déjà reçue ou à venir.

| Option      | Effet                                                                                |
| ----------- | ------------------------------------------------------------------------------------ |
| `since`     | Rang de la première requête examinée. `0` par défaut, donc tout l’historique du run. |
| `timeoutMs` | Délai d’attente en millisecondes, `10000` par défaut.                                |

Sans `since`, une requête plus ancienne qui correspond répond aussitôt. Pour attendre la requête provoquée par un geste, relever le nombre de requêtes avant ce geste.

```ts
const since = run.model.requests().length
await run.page.keyboard.press("Enter")
const request = await run.model.waitFor((request) => request.text.includes("Bonjour"), { since })
```

L’attente échoue avec `ScriptedModelError`, exportée par `@chatgpt-mod/playwright`, quand le délai expire sans requête correspondante, et quand le modèle est fermé à la fin du run. Une attente commencée après la fermeture échoue aussitôt, sauf si une requête déjà reçue correspond. L’attente échoue aussi quand le prédicat lève une erreur. Le champ `cause` de `ScriptedModelError` porte alors cette erreur. Seule cette attente échoue, et la réponse envoyée à Codex comme les autres attentes restent intactes. Un scénario peut reconnaître ces échecs avec `instanceof`.

### Captures et références

`toHaveScreenshot` compare la capture d’un localisateur à sa référence. La configuration coupe les animations et le curseur, capture en pixels CSS et tolère 0,1 % de pixels différents. Les références sont rangées à côté du fichier de test, sous `__screenshots__/<projet>/<plateforme>/`. Pour la copie réelle, `run.snapshot(nom)` ajoute le profil que l’adaptateur choisit pour le build, par exemple `26.1209.22210`. Une version sans profil exact reçoit le profil de repli, qui a ses propres références. Un nouveau build demande donc de nouvelles images, relues comme le reste du profil.

Une référence absente fait échouer le test, et l’image obtenue est écrite dans `tools/playwright/.output/results/`. La configuration fixe `updateSnapshots: "none"`, si bien qu’un lancement ordinaire n’écrit jamais de référence. Seule une option `--update-snapshots` explicite le fait. `bun run playwright:update` écrit ainsi les références manquantes ou modifiées. Relire les images, puis les committer avec le changement. Dans l’interface, l’onglet de la capture montre l’attendu, l’obtenu et la différence.

## Isolation et sécurité

- La copie est lancée uniquement par `bun run codex-mod launch --dev --automation`. Playwright s’y attache par `connectOverCDP` et ne lance aucun exécutable. Le harnais n’énumère ni n’arrête aucun processus lui-même.
- L’arrêt passe par `stop --run <id>`. Une autre copie ouverte reste ouverte. L’application officielle n’est jamais concernée.
- Le `CODEX_HOME` du run est neuf et privé. Le `~/.codex` réel n’est ni lu ni copié. Le dossier de départ est créé dans un dossier temporaire puis supprimé fichier par fichier.
- Le port de débogage écoute seulement sur `127.0.0.1`, pendant la durée du run. Tout programme local peut s’y connecter pendant ce temps. Le harnais choisit un port libre, puis se connecte à l’adresse que la copie annonce dans son propre journal de lancement. Cette adresse contient un identifiant propre au navigateur de la copie. Si un autre programme prend le port entre le choix et le lancement, la copie ne peut pas l’ouvrir et le démarrage échoue au lieu de piloter ce programme.
- Après un arrêt brutal du test, la copie du run peut rester ouverte. Son identifiant figure dans l’annotation `desktop run`, dans la sortie du test et dans le message d’un lancement qui échoue. `bun run codex-mod status` le donne aussi, dans le champ `run` de chaque copie de `running`. `bun run codex-mod stop --run <id>` arrête alors ce run seul et supprime son profil, même quand d’autres copies restent ouvertes. `bun run codex-mod prune` exige au contraire qu’aucune copie ne tourne et ne sert qu’ensuite, pour les profils jetables restés sur le disque.

## Erreurs

| Message                                        | Cause et correction                                                                                                                                                                                                                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `launch failed` avec la sortie du patcher      | Copie absente, build manquant ou démarrage refusé. Lire le journal indiqué, puis `install` ou `build`.                                                                                                                                                                               |
| `launch did not finish within 150 s`           | Le patcher n’a pas fini à temps. Interrompu, il arrête le run qu’il a lancé s’il termine dans les 60 secondes suivantes, la limite de `stop --run`. Le message reprend sa sortie, où figure l’identifiant du run. Si `status` liste encore ce run, l’arrêter avec `stop --run <id>`. |
| `Run chatgpt-mod install for this build first` | ChatGPT a changé de build depuis l’installation de la copie. Relancer `bun run codex-mod install`.                                                                                                                                                                                   |
| `no app:// page on the debug port`             | La fenêtre principale n’est pas apparue sur le port. Lire le journal de lancement du run.                                                                                                                                                                                            |
| `the copy did not open its debug port`         | Un autre programme a pris le port choisi pour le run. Relancer le test, qui choisit un autre port.                                                                                                                                                                                   |
| `no host in the window`                        | Vingt secondes après l’ouverture de la fenêtre, le chargeur n’y a toujours pas installé son hôte. Il n’a pas démarré dans la page ou il a été refusé. Lire `loader.log` dans les journaux du run, copiés sous `logs/` et joints au rapport.                                          |
| `host without locate`                          | Le chargeur de `dist/` est antérieur à cette fonction. Le démarrage du run ou la recherche d’une surface échoue aussitôt. Relancer `bun run build`.                                                                                                                                  |
| Capture différente ou absente                  | Le rendu a changé ou la référence manque. Corriger, ou relancer `playwright:update` puis relire.                                                                                                                                                                                     |

## Intégration continue

Le workflow `.github/workflows/playwright.yml` a deux jobs.

- **Composants.** Sur chaque pull request et sur demande, le job `components` tourne sur `ubuntu-latest` et `macos-latest`. Il installe le Chromium de Playwright sous Linux et le [Chromium de référence](playwright-components.md#navigateur) sous macOS, puis lance `bun run test:components --update-snapshots=missing`. Une référence existante doit correspondre. Une référence absente pour la plateforme est écrite, signalée par un avertissement et publiée dans l’artefact `playwright-references-<OS>`, à relire puis committer. Un Mac ne produit pas les références Linux. Une référence supprimée par erreur serait recréée de la même façon, d’où l’avertissement.
- **Copie réelle.** Le job `desktop` ne part que sur demande, sur un runner auto-hébergé étiqueté `self-hosted`, `macOS` et `codex-desktop`, où l’app officielle et la copie sont installées. Les runners hébergés ne conviennent pas, car l’app officielle n’a pas de téléchargement public utilisable en CI et le patcher vérifie sa signature. Le rapport, les résultats, les traces, les captures de revue et les journaux des runs sont publiés dans l’artefact `playwright-desktop`.

La condition de déclenchement manuel ne protège que ce job. Le dépôt est public, et une pull request venue d’un fork peut ajouter son propre workflow qui vise les mêmes étiquettes. Le runner `codex-desktop` ne s’enregistre qu’une fois les réglages suivants en place, faute de quoi le code d’un fork pourrait s’exécuter sur la machine qui porte l’app officielle.

- Dans les réglages Actions du dépôt, exiger une approbation avant l’exécution des workflows de tous les collaborateurs extérieurs.
- Placer le runner dans un groupe de runners de l’organisation réservé à ce dépôt et limité au workflow `playwright.yml` de la branche par défaut. Des runners éphémères créés pour une seule exécution déclenchée (runners « just-in-time ») offrent la même garantie.

Le groupe limité au workflow de la branche par défaut restreint aussi le job `desktop` à cette branche. Une exécution déclenchée sur la branche d’une pull request lit le fichier de workflow de cette branche, et aucun runner du groupe ne la prend en charge. Pour vérifier une branche sur la copie réelle, il faut donc des runners éphémères « just-in-time », créés pour cette exécution.

## Ce que la suite ne prouve pas

- La reproductibilité d’un vrai modèle. Toutes les réponses viennent des règles du test.
- Le comportement sur un build dont le profil n’a pas de référence.
- Les permissions effectives du moteur, la sandbox ou une publication distante.

## Étapes suivantes

| Étape                                            | Contenu                                                                                                                                                   |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Un vocabulaire de scénario pour les deux moteurs | Les parcours d’un plugin et le script de ses agents, écrits une fois pour le simulateur, reçoivent une seconde implémentation qui pilote la copie réelle. |
| Mode jetable sous Windows                        | `--automation`, `--seed` et `stop --run` pour la copie Store, puis la même suite.                                                                         |
| Actions natives pilotées par l’adaptateur        | Ouvrir les réglages, créer un projet ou envoyer un message sans clavier, par des actions déclarées dans le profil du build.                               |
