# Spec — fidélité au design de Codex et détection des régressions

Décisions : [0015 conformité et fidélité par build](../adr/0015-conformite-et-fidelite-par-build.md), [0016 composants de Codex réutilisés](../adr/0016-composants-codex-reutilises.md), [0017 régression visuelle](../adr/0017-regression-visuelle-du-kit.md). Recherche et rapports réels : [docs/research/fidelity](../research/fidelity/README.md).

## La réponse courte

Les captures vérifient le kit sur un thème figé. Les contrôles automatiques d’un nouveau build exécutent la conformité seule. La [proposition de qualification des mises à jour](compatibility.md) détaille les angles morts et les futurs scénarios d’injection.

Le kit n'est pas le code de Codex : ses composants sont réimplémentés sur 322 jetons qui, eux, suivent Codex en direct. Dans Codex, le cœur lui fournit en plus les **glyphes de Codex** (51 icônes) et la **forme par défaut de ses boutons**, et peut, en option, rendre le `Button` du kit avec le vrai `Button` de Codex. Trois contrôles disent où on en est, chacun pour une question différente :

| Question                                        | Outil                               | Où ça tourne                       | Quand                                                              |
| ----------------------------------------------- | ----------------------------------- | ---------------------------------- | ------------------------------------------------------------------ |
| Le cœur marche-t-il encore sur ce build Codex ? | conformité (`doctor`)               | copie live                         | à l’installation d’un nouveau build par le patcher ou à la demande |
| De combien le kit s'écarte-t-il de Codex ?      | fidélité mesurée (`doctor`)         | copie live, thèmes sombre et clair | à la demande avec `doctor` complet                                 |
| Avons-nous changé le rendu du kit ?             | régression visuelle (`test:visual`) | Chromium headless, sans Codex      | à la demande, hors de `check`                                      |
| Le comportement et les contrats tiennent-ils ?  | `bun run check`                     | Bun, Happy DOM                     | toujours                                                           |

## Commandes

```powershell
bun run chatgpt-mod doctor                     # lance la copie (port 9339), conformité + fidélité, arrête la copie
bun run chatgpt-mod doctor --skip-fidelity     # conformité seule
bun run chatgpt-mod doctor --attach --port 9343 # copie déjà lancée avec --debug-port, laissée ouverte
bun run chatgpt-mod doctor --dev --port 9343   # loader et plugins de dist/ (développement)
bun run test:visual                            # galerie et scénarios hors ligne des plugins
bun run visual:update                          # réécrit les références (changement voulu)
bun run visual:snapshot --port 9343            # refige le thème Codex depuis une copie lancée
```

Dans la console de la copie : `await __chatgptMod.probe("conformance")`, `await __chatgptMod.probe("fidelity")`, `__chatgptMod.diagnostics().codexUi`.

`install` et `launch` exécutent `doctor` (sans la fidélité) quand ils installent une nouvelle version Store ; `--skip-doctor` l'évite. Un échec est journalisé et n'empêche pas le lancement.

## Conformité de l'adaptateur

Rapport : `%LOCALAPPDATA%\chatgpt-mod\reports\<version de l'app>\conformance.json` et `summary.md` (avec `diagnostics()`). Chaque contrôle a un statut et, s'il n'est pas `ok`, le fichier et la clé à mettre à jour :

```text
Codex 26.1201.41126, profile 26.1201: 24 ok, 0 degraded, 0 broken, 1 skipped
broken anchor.composer.toolbar: 0 instance(s) -> update packages/codex-adapter/src/profiles/26-1201/index.ts (anchors["composer.toolbar"])
```

| Contrôle                                                            | Vérifie                                                                                                                                                                      | Échec                                      |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `build.profile`                                                     | un profil correspond exactement à la version                                                                                                                                 | dégradé                                    |
| `theme.variables`                                                   | toutes les variables Codex du profil de thème sont définies                                                                                                                  | cassé                                      |
| `traffic.app-server`                                                | `model/list` (lecture seule) envoyé et sa réponse décodée                                                                                                                    | cassé                                      |
| `traffic.page-sender`, `bridge.preload`                             | envoi page → main, pont preload                                                                                                                                              | cassé                                      |
| `rpc.message-port`                                                  | appels Cap'n Web décodés, dont `sendRequest`                                                                                                                                 | cassé                                      |
| `anchor.*` (accueil)                                                | barre de titre, en-tête des projets, composer, overlay                                                                                                                       | cassé                                      |
| `anchor.sidebar.project-row`, `sidebar.projects`, `composer.editor` | lignes de projet, lecture des projets, éditeur                                                                                                                               | dégradé ou cassé                           |
| `router`, `settings.*`, `anchor.settings.section`                   | routeur de l'app, navigation et panneau des Paramètres, page « Mods »                                                                                                        | cassé                                      |
| `menu.react`                                                        | le menu d'une ligne de chat, ouvert par la sonde, reçoit la section « Mods » aux classes de l'app ([0020](../adr/0020-menus-contextuels-natifs.md))                          | cassé ou dégradé                           |
| `menu.page`, `menu.main`                                            | interception des menus natifs de la page ; crochet du main sur `Menu.prototype.popup` (avec compteurs)                                                                       | dégradé                                    |
| `window.state`, `shortcuts.main`                                    | état de la fenêtre lu par le pont ; `before-input-event` observé ([0021](../adr/0021-controles-de-fenetre-et-raccourcis.md))                                                 | dégradé                                    |
| `anchor.window.caption-bar`, `window.caption-bar.region`            | bande du haut de la fenêtre : région `drag`, hôte du cœur `no-drag`                                                                                                          | cassé ou dégradé                           |
| `react.runtime`, `react.button`, `react.tooltip`, `react.icons`     | React de l'app, composants et glyphes ([0016](../adr/0016-composants-codex-reutilises.md))                                                                                   | dégradé                                    |
| `tabs.controller`, `tabs.scope`, `navigation.destinations`          | contrôleur d'onglets, scope du chat, rail de navigation ([0022](../adr/0022-onglets-de-plugin-dans-la-barre-de-codex.md))                                                    | cassé                                      |
| `tabs.registry`, `tabs.layout`                                      | registre des types d'onglets, disposition (affichage complet)                                                                                                                | dégradé                                    |
| `approvals.answer`, `approvals.requests`                            | envoi des réponses page → main ; demandes d'approbation décodées dans la session ([0018](../adr/0018-reponses-des-plugins-aux-approbations.md))                              | cassé ; ignoré si aucune demande           |
| `chat.active`, `chat.listed`, `chat.origin`                         | aucun chat affiché à l'accueil ; chats de la barre latérale reconnus ; drapeaux de `thread/started` décodés ([0019](../adr/0019-chat-courant-et-filtrage-des-evenements.md)) | cassé, dégradé ; ignoré si aucun chat créé |
| `anchor.message.actions`                                            | non vérifié : demande un chat ouvert                                                                                                                                         | ignoré                                     |

## Fidélité mesurée

Rapport : `fidelity.json` (toutes les valeurs) et `summary.md` (les écarts). Paires et propriétés comparées :

| Paire                                                  | Référence Codex                                      | Propriétés                                                              |
| ------------------------------------------------------ | ---------------------------------------------------- | ----------------------------------------------------------------------- |
| `button.<couleur>.<variante>.<taille>[.icon][.pill-x]` | matrice rendue par le `Button` de Codex (43 boutons) | hauteur, paddings, rayon, police, graisse, couleur, fond peint, bordure |
| `sidebar.project-row`                                  | ligne de projet de la barre latérale                 | hauteur, rayon, police, couleur                                         |
| `menu`                                                 | menu à popover natif ouvert par son invocateur       | surface (min-width, padding, rayon, fond, flou, ombre) et item          |
| `tooltip`                                              | `Tooltip` de Codex forcé ouvert                      | surface                                                                 |
| `settings.row`                                         | ligne de Paramètres avec interrupteur                | paddings, libellé, description                                          |
| `switch`, `select`, `search`                           | contrôles de Paramètres › Général et recherche       | piste, déclencheur, champ                                               |

Tolérances : 0,5 px ; 3/255 par canal de couleur (couleurs converties en sRGB par le navigateur) ; couches d'ombre transparentes ignorées. Les sélecteurs des références sont dans le profil (`FIDELITY_26_1201`), les échantillons du kit dans `packages/codex-adapter/src/fidelity/samples.tsx`.

**Ajouter une paire** : un échantillon dans `SAMPLES` (composition du kit, sans rien de Codex), une entrée dans `references` du profil (scène, sélecteur de l'élément Codex, parties et jeu de propriétés), puis `doctor --attach` sur une copie lancée.

## Régression visuelle

`tools/visual` : la galerie de la preview, sept onglets × deux thèmes + menu, liste et infobulle ouverts (17 scénarios), rendue avec le thème Codex figé dans un Chromium headless (Edge, sinon Chrome, sinon `CHATGPT_MOD_BROWSER`). Références : `tools/visual/references/*.png` ; en cas d'écart, `tools/visual/.output/<scénario>.actual.png` et `.diff.png` (pixels changés en rouge, [exemple](../assets/fidelity/visual-diff-example.png)). Seuils : 24/255 par canal, 0,1 % des pixels.

Pour ajouter un état de la galerie, déclarer un scénario dans `tools/visual/src/scenarios/scenarios.ts` (onglet, thème, script d’action). La hauteur de la galerie suit le contenu.

### Références macOS

Le même kit fonctionne sur les deux plateformes. La pile de polices choisit la police système disponible et les raccourcis `mod` s’affichent avec ⌘ sur Mac. Avec le même thème Windows figé, les 37 scénarios ont dépassé le seuil sur le Mac testé. Les boutons sombres différaient de 5,857 % et la galerie d’icônes mesurait 744 px de haut contre 727. Le navigateur, le système et le rendu des polices peuvent tous contribuer à cet écart.

Sur macOS, `visual:snapshot` écrit `tools/visual/fixtures/codex-theme-macos.json`, `visual:update` écrit dans `tools/visual/references/macos/` et `test:visual` place les écarts dans `tools/visual/.output/macos/`. Les chemins Windows restent inchangés. Le thème Mac provient de la fenêtre de connexion du build `26.1209.22210`. Le thème Windows provient du build `26.1201.41126`. Cette différence de version interdit d’attribuer tous les écarts de variables au système.

Pour reproduire les captures sur Apple Silicon, installer une fois le navigateur de référence depuis la racine du dépôt. Le navigateur peut aussi être sélectionné par `CHATGPT_MOD_BROWSER`. En son absence, le lanceur cherche le binaire ci-dessous, puis Chrome, Edge ou Chromium dans `/Applications`.

```sh
npx @puppeteer/browsers install chrome-headless-shell@159.0.8154.59 --path tools/visual/.output/browser
bun run test:visual
```

Les 37 captures incluent les scénarios hors ligne d’Orchestrator. Elles couvrent le contenu web à l’échelle 1. Les contrôles de fenêtre natifs, un écran Retina à l’échelle réelle et les actions après connexion demandent un essai complémentaire.

### Scénarios hors ligne des plugins

Pour chaque plugin officiel (`plugins/*/`) ou exemple (`plugins/examples/*/`), le runner découvre les fichiers `<nom>.visual.ts` dans `test/visual/` et directement dans `test/`. Déplacer un scénario entre ces deux dossiers conserve son nom et celui de ses références. Chaque fichier est une entrée navigateur autonome, compilée en développement pour `React.act` et `testCore`. Utiliser des données synthétiques, sans réseau ni import de `bun:test`. Le scénario monte son interface dans le corps de la page et attend ses interactions avec `await` au niveau du module.

Le navigateur applique le thème figé avant le module et conserve une fenêtre de **960 × 800**. La page signale `__visualReady` après la fin du module, le chargement des polices et deux trames. Une attente expirée, une page vide ou un filtre sans correspondance font échouer la commande.

Chaque entrée produit les références `plugin-<dossier>-<nom>-light.png` et `plugin-<dossier>-<nom>-dark.png`, où `<dossier>` est le nom du dossier du plugin. Pour cibler ces deux captures, passer `--only plugin-<dossier>-<nom>` à `bun run test:visual` ou, pour une évolution volontaire, à `bun run visual:update`. Le filtre cherche une sous-chaîne.

## Ce que fait chaque mécanisme quand Codex change

| Changement de Codex                   | Conformité               | Fidélité                       | Visuel                  |
| ------------------------------------- | ------------------------ | ------------------------------ | ----------------------- |
| attribut ou structure DOM d'une ancre | `broken anchor.*`        | —                              | —                       |
| variable CSS renommée                 | `broken theme.variables` | couleurs ou tailles en écart   | —                       |
| nouveau design d'un composant         | —                        | écarts sur la paire            | —                       |
| API du `Button` ou module d'icônes    | `degraded react.*`       | matrice sans référence         | —                       |
| nouveau thème par défaut              | —                        | écarts de couleur              | après `visual:snapshot` |
| changement du kit (le nôtre)          | —                        | écart si on s'éloigne de Codex | captures en écart       |
