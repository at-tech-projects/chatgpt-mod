# ADR 0042 · Tests sur la copie réelle, Playwright attaché par CDP

Décision du 14 décembre 2026. Complète [le graphe des workspaces](0001-stack-et-monorepo.md), [la fidélité par build](0015-conformite-et-fidelite-par-build.md) et [la régression visuelle du kit](0017-regression-visuelle-du-kit.md). Contrat détaillé dans [les tests Playwright et la copie réelle](../specs/desktop-testing.md).

## Contexte

Les scénarios hors ligne exécutent les plugins et leurs vues React dans Happy DOM, avec des doubles pour les sessions, les tickets et les worktrees. Ils sont rapides et reproductibles, mais personne ne voit les composants rendus. Le CSS, la mise en page, le thème réel et le placement dans les ancres de Codex n’y existent pas. Les parcours sur la vraie application se font donc à la main dans la fenêtre, puis sont consignés dans les notes de recette.

Trois faits limitent les solutions.

1. Les fuses de l’application interdisent l’inspecteur Node (`EnableNodeCliInspectArguments=0`, [ADR 0002](0002-strategie-de-patch.md)). Un lanceur de test ne peut pas démarrer l’exécutable en mode piloté.
2. Le lanceur du patcher porte les garanties d’isolation (trousseau temporaire, `CODEX_HOME` privé, profil jetable, arrêt limité à la copie). Le contourner ferait perdre ces garanties.
3. La connaissance du DOM de Codex appartient à l’adaptateur ([ADR 0006](0006-regle-d-or.md)). L’ADR 0015 a écarté les sondes qui envoient des sélecteurs depuis le CLI.

## Décision

**Le patcher lance la copie et Playwright s’y attache.** Un essai lance `launch --dev --automation --debug-port <port> --seed <dossier>`, puis Playwright se connecte par `connectOverCDP` sur la boucle locale. Aucun navigateur n’est téléchargé, le moteur est celui de la copie. `_electron.launch` reste exclu.

**Chaque lancement jetable a une identité.** La sortie de `launch --automation` contient `run`, et `stop --run <id>` n’arrête que les processus de ce profil. Un lancement jetable est accepté pendant qu’une autre copie tourne. Dans tous les cas, il ne retire que les profils jetables qu’aucune copie n’utilise et marqués depuis plus de dix minutes. Il ne retire les anciens bundles que s’il est la seule copie ouverte. Un lancement persistant exige toujours que toutes les copies soient arrêtées. Chaque lancement, jetable ou persistant, n’arrête que les processus d’assistance qu’aucune copie en cours ne possède. `stop` sans option arrête toujours toutes les copies et leurs processus d’assistance. Le [contrat du patcher](../specs/patcher.md) détaille ces règles.

**Les scénarios désignent des surfaces publiques.** L’hôte expose `__chatgptMod.locate(cible)`, résolu par l’adaptateur. La cible nomme une ancre, un panneau, un onglet ou la section de réglages d’un plugin. Le harnais enregistre un moteur de sélection Playwright `surface=` qui délègue à cette méthode, puis cherche par rôle et nom accessible à l’intérieur. `testCore().locate` applique la même grammaire hors ligne. La grammaire vit dans `packages/shared`.

**Un modèle scripté remplace l’IA.** `packages/scripted-model` sert l’API Responses sur la boucle locale à partir de règles écrites par le test. Le dossier de départ du profil contient un `config.toml` qui pointe vers ce serveur et une clé locale de test. Le même module sert les contrats `test:session-live`.

**L’état d’accueil vient de l’adaptateur.** Le dossier de départ contient aussi un `.codex-global-state.json` qui marque le questionnaire de premier lancement comme terminé. Ses clés sont propres au build. Le profil d’une famille connue les porte dans son champ `onboarding`. La fixture `test/fixtures/<build>/onboarded-state.json` est l’état réduit relevé sur un profil 26.1209 après le questionnaire. Elle a le même contenu que l’état du profil, et son test ne protège que d’une modification accidentelle de l’un des deux fichiers. Pour un nouveau build, on lance une copie jetable qui affiche le questionnaire, on le termine, puis on recopie les réglages d’accueil du `.codex-global-state.json` de son dossier Codex dans la fixture et dans le profil, avant `stop --run`. Le harnais lit cet état par le sous-chemin `@chatgpt-mod/codex-adapter/onboarding`, seule partie de l’adaptateur qu’il peut importer. Ce sous-chemin donne l’état de la famille la plus récente que l’adaptateur connaît et le nom de son profil. Il ne charge que les données d’accueil de cette famille, car Playwright l’évalue dans chaque processus. Les autres profils, le SDK, le kit et React restent hors de ce graphe. Le harnais écrit le dossier de départ avant que la copie tourne, sans connaître sa version. Il écrit donc toujours cet état, quel que soit le build installé. Un build que l’adaptateur ne connaît pas encore garde souvent les clés de sa famille, et un choix par version exacte afficherait le questionnaire dès la première mise à jour de l’application. Si les clés ont changé, le questionnaire peut s’afficher et chaque surface attend jusqu’à l’expiration du délai. Après l’attache, le harnais compare donc le build lu dans les diagnostics de l’hôte au profil de l’état écrit. Quand ce build n’est pas une correspondance exacte de ce profil, il l’écrit dans le journal et l’annote sur les tests du fichier, avec le build, le profil et la marche à suivre.

**Playwright Test sous Bun, avec son interface.** Les fichiers `*.component.pw.ts` et `*.desktop.pw.ts` sont exécutés par `bunx --bun playwright test`. Un fichier `*.pw.ts` sans l’un de ces suffixes n’appartient à aucun projet, et Knip le signale comme inutilisé. Le lanceur de Playwright apporte ce que `bun:test` n’a pas, une interface qui liste les scénarios, les rejoue et montre chaque étape avec le DOM et l’image de la fenêtre, ainsi que `toHaveScreenshot`. Le runtime reste Bun, les workers aussi. Deux projets se partagent la [configuration](../../playwright.config.ts). `components` rend les vues des plugins avec les doubles du SDK dans Chromium. `desktop` pilote la copie réelle, local et limité aux plateformes qui ont un lancement jetable. Le harnais `tools/playwright` fournit `useDesktop`, le moteur `surface=` et l’accès au modèle scripté. Les références sont rangées par projet, plateforme et, pour la copie, profil de l’adaptateur. `bun test` ignore les fichiers `*.pw.ts`.

**Graphe.**

| Arête                                                            | Motif                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------------ |
| `tools/playwright` vers `protocol`, `shared`, `scripted-model`   | Nom du global, grammaire des cibles, modèle            |
| `tools/playwright` vers `codex-adapter/onboarding`               | État d’accueil du dossier de départ                    |
| `packages/codex-adapter` (tests seulement) vers `scripted-model` | Contrats `test:session-live`                           |
| `plugins/*/test/playwright/` vers `tools/playwright`             | Scénarios d’un plugin sur la copie                     |
| racine (`playwright.config.ts`) vers `tools/playwright`          | Projets, serveur des scènes et navigateur de référence |

`packages/scripted-model` ne dépend d’aucun workspace. Le lint refuse au harnais l’entrée principale de l’adaptateur et ses autres chemins. Les plugins n’atteignent ce sous-chemin qu’à travers le harnais. L’arête des plugins ne concerne que leurs fichiers de test sous `test/playwright/`. À la racine, seul le fichier `playwright.config.ts` importe un workspace, et le lint lui refuse tout autre paquet que le harnais. Le code livré d’un plugin reste limité au SDK et au kit.

## Conséquences

- Trois familles se complètent. Le simulateur dans `bun test` couvre les pannes, l’ordre des événements et la CI. Les composants dans Chromium couvrent le rendu des vues et leurs interactions, en CI aussi. La copie réelle couvre le montage, le thème et les parcours nominaux.
- Un nouveau build qui casse une surface fait échouer d’abord la fixture de contrat de l’adaptateur. Les scénarios n’ont rien à corriger.
- Les références d’images de la copie dépendent du build. Elles se renouvellent avec `bun run playwright:update` puis une relecture.
- Seule la revue empêche un sélecteur CSS dans un scénario. `DesktopRun.page` est la page Playwright brute, et Oxlint 1.89 n’a pas de règle `no-restricted-syntax` pour refuser `page.locator`, `$` ou `$$` avec une chaîne qui ne commence pas par `surface=`. Une règle ajoutée au greffon de lint du dépôt (`isolation.config.ts`) pourrait l’imposer.
- Knip traite l’entrée de `tools/playwright` comme une API publique, au même titre que le SDK et le kit ([ADR 0001](0001-stack-et-monorepo.md)). Ses exports sont écrits pour les scénarios `*.pw.ts` des plugins, et le dépôt n’en contient encore aucun. Sans cette exception, Knip signalerait toute l’entrée du harnais comme inutilisée. Elle sera réexaminée quand les premiers scénarios arriveront.
- Le rapport, les traces et les captures restent dans `tools/playwright/.output/`, ignoré par Git. Ils servent à la revue visuelle.

## Alternatives écartées

- **`bun:test` avec `playwright-core` comme bibliothèque.** C’était la première version de ce harnais. Elle n’offre ni interface pour parcourir et rejouer les scénarios, ni comparaison d’images intégrée. Playwright Test tourne sous Bun avec `--bun`, ce qui garde un seul runtime.
- **Playwright Test sous Node.** Il aurait fallu des API Node dans le harnais et le modèle scripté. Rien ne l’impose, puisque Bun exécute le lanceur, ses workers et son interface.
- **Étendre `packages/cdp`.** Il faudrait réécrire l’attente automatique, les localisateurs par rôle, les captures par élément et les traces. Le client existant reste celui des sondes et de la galerie.
- **Sélecteurs CSS dans les scénarios.** Ils reproduisent l’alternative rejetée par l’ADR 0015 et cassent à chaque build.
- **Activer l’inspecteur Node dans la copie.** Il faudrait modifier les fuses, ce que l’ADR 0002 refuse.
