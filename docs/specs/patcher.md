# Patcher de l’application desktop

Le patcher prépare et lance une copie locale de Codex. Depuis la racine du dépôt, `bun run codex-mod <commande>` et `bun run chatgpt-mod <commande>` utilisent la [même entrée](../../apps/patcher/src/main.ts). Elle sélectionne la [CLI macOS](../../apps/patcher/src/distributions/macos/cli.ts) ou la [CLI Store Windows](../../apps/patcher/src/distributions/windows/cli.ts) avant de résoudre les chemins. Compiler le dépôt avec `bun run build` avant l’installation.

| Opération               | Windows                                                                                                            | macOS expérimental                                                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Identifier la source    | `detect` interroge le paquet `OpenAI.Codex`.                                                                       | `detect` lit l’identité, la version, le numéro de build et l’empreinte déclarée dans le plist.                                                               |
| Préparer la copie       | `install` copie la version Store et rafraîchit le chargeur. `--force` recopie aussi les fichiers de l’application. | `install` vérifie le registre signé et la distribution. Réutilise un bundle identique vérifié, actualise le chargeur et préserve les plugins déjà installés. |
| Examiner l’installation | `status` compare les versions Store et manifeste. Il liste les PID et le dossier de plugins.                       | `status` simule le patch en mémoire, vérifie la copie attendue si elle existe et liste les processus des copies.                                             |
| Ajouter un bundle       | `add <plugin_name>`                                                                                                | `add <plugin_name>`. Le mode de développement lit directement `dist/plugins`. Voir le [registre](registry.md).                                               |
| Lancer et arrêter       | `launch` puis `stop`. En développement, utiliser `launch --dev` puis `stop --dev`.                                 | `launch --dev --automation` puis `stop`. Pour conserver le profil entre lancements, voir ci-dessous.                                                         |
| Diagnostiquer           | `doctor`, `repair-config`, `worktrees`.                                                                            | Ces sous-commandes sont absentes. Utiliser `status` et les journaux de la copie pour le démarrage.                                                           |

## Essai sur macOS

Le parcours documenté concerne Apple Silicon ([ADR 0033](../adr/0033-portabilite-desktop.md)). Prévoir les outils en ligne de commande Xcode. La source par défaut est `/Applications/ChatGPT.app`. Pour un autre emplacement, définir `CHATGPT_MOD_BUNDLE` sur le chemin du bundle officiel. Le patcher exige une source canonique distincte de sa racine, l’identifiant `com.openai.codex` et la signature attendue pour préparer la copie.

```sh
bun run codex-mod detect
bun run codex-mod install
bun run codex-mod launch --dev --automation
bun run codex-mod status
bun run codex-mod stop
```

Les bundles publiés résident dans `~/Library/Application Support/chatgpt-mod/app-<empreinte>/ChatGPT Mods.app`. L’empreinte dépend notamment du chemin source, des versions et des empreintes d’en-tête. Après une mise à jour officielle, arrêter la copie, refaire `install` puis `launch`. Un lancement sans copie vérifiée pour ce build échoue. Pour observer la copie en développement, ajouter `--debug-port N` (1024 à 65535, boucle locale). `--examples` inclut les démonstrations pour ce lancement.

### Données et limites du profil Mac

- **Essai jetable.** `--automation` crée un dossier temporaire avec un `HOME`, un dossier Codex, un profil Chromium et un trousseau propres. Le superviseur nettoie le fichier du trousseau en fin d’exécution. Un arrêt brutal peut laisser un profil marqué. `stop` et le prochain lancement automatisé tentent de récupérer les profils inutilisés de cette installation. Utiliser uniquement des données de test.
- **Développement persistant.** Copie arrêtée, lancer une fois `bun run codex-mod dev-keychain` et choisir un mot de passe dans la fenêtre macOS. `launch --dev` vérifie le trousseau privé et conserve les données sous `home/` dans la racine du mod. Si la fenêtre demande le mot de passe du trousseau « ChatGPT Mods », le profil persistant peut attendre son déverrouillage. Le verrouillage automatique après inactivité ou mise en veille dépend des réglages du trousseau privé. Cette fenêtre ne démontre aucun changement de signature. Une modification du renderer ou d’un plugin se teste avec une reconstruction et un rechargement de la fenêtre de développement. Le `PATH` de lancement contient les répertoires système, `/opt/homebrew/bin` et `/usr/local/bin`. Un outil installé uniquement dans le dossier personnel habituel peut nécessiter un chemin explicite.
- **Trousseau de session.** Le lanceur refuse tout lancement sans `--dev`, y compris sur une version inconnue. La copie expérimentale conserve l’identité de stockage de Codex. Ne pas réinitialiser le trousseau de session pour essayer de démarrer la copie. Une signature ad hoc et un profil séparé ne démontrent ni le confinement du JavaScript chargé ni le fonctionnement des services liés aux droits de l’éditeur.
- **Récupération.** Lire `launch-*.log` dans la racine du mod et `dist/loader/loader.log` pour l’injection. Un échec de confirmation peut laisser la copie ouverte. Vérifier `status` puis employer `stop`. Si l’intégrité échoue, attendre la fin de la mise à jour officielle et relancer `status`.

### Nettoyage sur Mac

`prune` exige une copie arrêtée et un bundle courant vérifié. L’aperçu distingue bundles retirés et profils jetables. **`prune --yes` supprime seulement les profils jetables admissibles.** Les anciens bundles attendent un `launch` qui constate une injection d’au moins un plugin dans la fenêtre principale et vérifie l’identité du processus. Le lanceur tente alors de retirer ceux qui passent les contrôles. Un démarrage non confirmé préserve les précédents. Les [tests de nettoyage](../../apps/patcher/test/macos/prune.test.ts) couvrent cette différence et le traitement des liens.

## Commandes Windows

- **Installer et lancer.** `install` construit `app-<version Store>` à partir du dossier `app` du Store. `launch` installe si le manifeste manque, si la version a changé ou si le dossier enregistré est absent. La première installation et un changement de version déclenchent un diagnostic de conformité sans mesure visuelle. `launch` tente aussi ce diagnostic s’il a dû installer. `--skip-doctor` l’omet. Une panne du diagnostic automatique est journalisée par `launch`, qui poursuit le démarrage.
- **Choisir le profil.** En usage normal, le profil Chromium est séparé et le dossier Codex est partagé. `launch --dev` lit le chargeur et les plugins de `dist/` et place profil, réglages, `CODEX_HOME` et SQLite sous `<racine>/dev`. `--examples` et `--debug-port N` sont facultatifs. `stop --dev` cible les processus des copies comme `stop` et oriente la réparation vers le profil de développement.
- **Mesurer.** `doctor` démarre une copie sur le port 9339 par défaut, attend les sondes et arrête la copie qu’il a lancée. `--port N` change le port. `--attach` conserve l’instance existante. `--skip-fidelity` omet la mesure du kit. `--dev` et `--examples` concernent le lancement de la copie. `--strict` exige une cible isolée et `--attach`. Voir les [verdicts et fichiers de rapport](compatibility.md).
- **Réparer la configuration.** `repair-config` remplace les chemins de copie reconnus dans `config.toml` et rétablit le canal officiel s’il peut le distinguer. En cas de remplacement, le contenu précédent est sauvegardé dans `config.toml.chatgpt-mod.bak`. La garde du chargeur agit après écriture. Un lecteur concurrent peut donc voir un chemin transitoire ([ADR 0024](../adr/0024-config-codex-partagee.md)). Les réparations automatiques de `stop`, `install` et du lancement normal sont tentées sans bloquer sur une erreur de réparation.
- **Prévisualiser le nettoyage.** `prune` tente d’abord la réparation de la configuration, même en aperçu. Il présente les anciennes copies, les copies partielles et les dossiers de test admissibles avec leur taille et les motifs de conservation. Il protège notamment la copie courante, le profil, le chargeur, les plugins et les chemins utilisés par un processus ou encore présents dans la configuration lue. Aucune suppression sans `--yes`.

### Autoriser un dépôt pour les worktrees

`codex-mod worktrees` ou `worktrees list` affiche les associations. `worktrees allow <project-id> <absolute-root>` autorise un dépôt Git local existant pour cet identifiant. Si le chemin contient des espaces, le passer entre guillemets. Le contrôle refuse notamment les chemins redirigés et les dépôts nus. Répéter la même autorisation conserve l’association. Pour changer de racine, révoquer d’abord avec `worktrees revoke <project-id>`. La révocation conserve dépôt, branches et worktrees. Ces commandes utilisent `worktreeProjects` dans la configuration du mod. Une écriture concurrente peut échouer sans écraser les modifications en cours. Voir les [tests de la CLI](../../apps/patcher/test/worktrees.test.ts) et l’[ADR 0030](../adr/0030-acces-depot.md).

### Emplacements Windows

| Chemin par défaut            | Contenu                                                                                                                                                                                                                                             |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `%LOCALAPPDATA%\chatgpt-mod` | Copies `app-<version Store>`, `loader/`, `profile/`, `dev/`, `install.json` et `reports/`. Le manifeste consigne la source, la version, l’entrée ASAR, les empreintes, le chargeur, les identifiants ajoutés lors de cette installation et sa date. |
| `%APPDATA%\chatgpt-mod`      | Plugins installés dans `plugins/` et configuration du mod dans `config.json`.                                                                                                                                                                       |
| `%USERPROFILE%\.codex`       | Configuration Codex partagée par défaut, remplaçable par `CODEX_HOME`.                                                                                                                                                                              |

La [configuration Windows](../../apps/patcher/src/distributions/windows/layout.ts) accepte `CHATGPT_MOD_HOME`, `CHATGPT_MOD_PLUGINS` et `CHATGPT_MOD_DIST` pour la racine, les plugins et les artefacts de build. `CHATGPT_MOD_CONFIG` désigne la configuration du mod. Ces substitutions Windows ne déplacent pas la [racine macOS](../../apps/patcher/src/distributions/macos/layout.ts).

## Intégrité et périmètre des tests

L’[algorithme ASAR](../../apps/patcher/src/archive/patch-entry.ts) lit `main` dans le `package.json` de l’archive. Il insère le bootstrap en préservant une directive initiale `use strict`, ajoute les nouvelles données en fin d’archive, puis recalcule l’offset, la taille, les empreintes par bloc et l’en-tête. Les offsets des autres entrées restent valides. Une entrée principale absente ou externe à l’archive est refusée. Le bootstrap commun choisit `CHATGPT_MOD_LOADER` ou le chemin installé et journalise l’échec éventuel du chargeur.

- **Windows.** Le patcher lit les originaux du Store et écrit dans la copie. Il remplace dans `ChatGPT.exe` l’unique occurrence attendue de l’empreinte de l’ancien en-tête. Zéro ou plusieurs occurrences font échouer le patch. Les [tests ASAR](../../apps/patcher/test/asar.test.ts), [d’installation](../../apps/patcher/test/windows/install.test.ts), [de réparation](../../apps/patcher/test/windows/shared-config.test.ts) et [de nettoyage](../../apps/patcher/test/windows/prune.test.ts) utilisent des archives construites et des répertoires temporaires.
- **macOS.** La [préparation](../../apps/patcher/src/distributions/macos/copy.ts) vérifie la signature source, l’en-tête et le sceau Electron. Elle modifie dans une copie temporaire l’archive, l’identité du bundle, le plist et le sceau du framework, puis signe localement et vérifie avant publication. Les [tests macOS](../../apps/patcher/test/macos/macos.test.ts) couvrent les métadonnées, le digest, le ciblage des processus, le profil et le signal d’injection dans la fenêtre principale.

Ces tests hors ligne vérifient des comportements précis. Les [contrôles optionnels sur une installation réelle](compatibility.md) ont un périmètre différent. Ne jamais écrire dans l’installation officielle ni arrêter son processus.
