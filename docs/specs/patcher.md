# Spec — patcher (`chatgpt-mod`)

Code : `apps/patcher`. Décision : [ADR 0002](../adr/0002-strategie-de-patch.md).

## Commandes

Toutes s'exécutent avec `bun run chatgpt-mod <commande>` et affichent du JSON.

| Commande                                                 | Effet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `detect`                                                 | Version et emplacement du paquet Store `OpenAI.Codex` (`Get-AppxPackage`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `install [--force]`                                      | Crée ou rafraîchit la copie patchée de la version Store courante. `--force` recopie le dossier de l'app même s'il existe. Une nouvelle version Store est ensuite contrôlée par `doctor` (`--skip-doctor`).                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `status`                                                 | Version Store, `install.json`, copie à jour ou non, PID des copies en cours, plugins installés.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `launch [--debug-port N] [--dev]`                        | Lance la copie (profil séparé). Repatche d'abord si la version Store a changé ou si la copie manque. `--debug-port` ouvre le port CDP (développement). `--dev` charge le loader et les plugins depuis `dist/` du dépôt. Une nouvelle version Store est contrôlée par `doctor` avant le lancement (`--skip-doctor`).                                                                                                                                                                                                                                                                                                                      |
| `doctor [--port N] [--attach] [--dev] [--skip-fidelity]` | Lance la copie avec un port de débogage (9339 par défaut), attend l'app, exécute les sondes de conformité et de fidélité du cœur, écrit les rapports, arrête la copie. `--attach` contrôle une copie déjà lancée sans l'arrêter. Code de sortie non nul si un contrôle est cassé. Spec : [fidelity.md](fidelity.md).                                                                                                                                                                                                                                                                                                                     |
| `stop`                                                   | Arrête les processus de la copie, et seulement eux, puis répare `~/.codex/config.toml` comme `repair-config`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `repair-config`                                          | Si `~/.codex/config.toml` (ou `CODEX_HOME`) nomme une copie patchée, remplace ses chemins par ceux de l'install officielle et, quand il se distingue, remet le canal de computer-use officiel ; ancien fichier gardé dans `config.toml.chatgpt-mod.bak`. Aussi lancé par `stop`, `install` et `launch`. Décision : [ADR 0024](../adr/0024-config-codex-partagee.md).                                                                                                                                                                                                                                                                     |
| `prune [--yes]`                                          | Liste les dossiers que plus rien n'utilise, et les supprime avec `--yes` : copies d'autres versions de Codex et copies interrompues (`app-*`, `app-*.partial`) à côté de la copie courante, dossiers de test `%LOCALAPPDATA%\chatgpt-mod-<nom>` et leurs données `%APPDATA%\chatgpt-mod-<nom>`. Répare d'abord `config.toml`, puis garde tout dossier d'où tourne un processus (`ChatGPT.exe` comme les helpers `node_repl.exe`), nommé dans `config.toml` ou contenant la copie, le profil, le loader ou les plugins courants. Indique la taille libérable et, pour chaque dossier gardé, la raison. Sans `--yes`, rien n'est supprimé. |

## Emplacements

| Chemin                                            | Contenu                                                                                        |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `%LOCALAPPDATA%\chatgpt-mod\app-<version Store>\` | Copie complète du dossier `app\` du paquet, avec `resources\app.asar` et `ChatGPT.exe` patchés |
| `%LOCALAPPDATA%\chatgpt-mod\loader\`              | `loader.cjs`, `renderer-host.js`, `loader.log`                                                 |
| `%LOCALAPPDATA%\chatgpt-mod\profile\`             | Profil Chromium de la copie (`--user-data-dir`)                                                |
| `%LOCALAPPDATA%\chatgpt-mod\install.json`         | Manifeste d'installation                                                                       |
| `%LOCALAPPDATA%\chatgpt-mod\reports\<version>\`   | Rapports de `doctor` : `conformance.json`, `fidelity.json`, `summary.md`                       |
| `%APPDATA%\chatgpt-mod\plugins\<id>\`             | `plugin.json` + `renderer.js` de chaque plugin                                                 |
| `%APPDATA%\chatgpt-mod\config.json`               | Activation et configuration des plugins (optionnel)                                            |

Variables d'environnement : `CHATGPT_MOD_HOME` (racine locale), `CHATGPT_MOD_PLUGINS` (dossier des plugins, lu aussi par le loader), `CHATGPT_MOD_CONFIG` (fichier de configuration, loader), `CHATGPT_MOD_LOADER` (loader requis par le stub), `CHATGPT_MOD_DIST` (sortie du build, défaut `<dépôt>/dist`).

## install.json

```json
{
  "schemaVersion": 1,
  "storeVersion": "26.1201.5006.0",
  "storeLocation": "C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1201.5006.0_x64__2p2nqsd0c76g0",
  "appDir": "C:\\Users\\…\\AppData\\Local\\chatgpt-mod\\app-26.1201.5006.0",
  "entry": ".vite/build/early-bootstrap.js",
  "originalHeaderHash": "7829b7b8…",
  "patchedHeaderHash": "c00a40bc…",
  "loaderFile": "C:\\Users\\…\\AppData\\Local\\chatgpt-mod\\loader\\loader.cjs",
  "plugins": ["design-preview", "project-filter"],
  "installedAt": "2026-12-10T22:15:51.470Z"
}
```

## Algorithme de patch

Format ASAR : `[u32 4][u32 taille du pickle d'en-tête]`, puis le pickle `[u32 taille utile][u32 longueur][en-tête JSON][bourrage à 4 octets]`, puis les données. Les offsets de l'en-tête sont relatifs au début des données.

1. Lire `package.json` dans l'archive et en déduire l'entrée `main` (sans `./`). Refuser si l'entrée est absente ou `unpacked`.
2. Nouveau contenu = stub inséré en tête, ou juste après une directive `"use strict"` initiale.
3. Ajouter ce contenu après les données existantes ; mettre à jour `offset`, `size` et `integrity` (`{ algorithm: "SHA256", hash, blockSize, blocks }`, `blockSize` conservé, 4 194 304 dans l'app) ; les autres entrées ne changent pas.
4. Réécrire l'en-tête (`JSON.stringify`), recalculer le bourrage et les tailles du pickle.
5. Remplacer dans `ChatGPT.exe` le SHA-256 hexadécimal de l'ancien en-tête par celui du nouveau. Échec (`ExeHashError`) si le hash n'apparaît pas exactement une fois.

La logique est pure (aucune entrée/sortie, hash via le service `Crypto` d'Effect) : `asar.ts`, `patch-entry.ts`, `exe.ts`, `bootstrap.ts`. `patch-app.ts` lit les originaux dans le dossier Store et écrit dans la copie.

## Stub de démarrage

```js
/* chatgpt-mod bootstrap */ ;(() => {
  try {
    const file = process.env["CHATGPT_MOD_LOADER"] || "<loader installé>"
    require(file).start({ loaderFile: file })
  } catch (error) {
    console.error("[chatgpt-mod] loader failed", error)
  }
})()
```

## Règles de sécurité

- Rien n'est jamais écrit sous WindowsApps ; les originaux y sont seulement lus.
- `install` refuse de travailler si un processus de la copie tourne (`AppRunningError`).
- `stop` ne vise que les processus dont l'exécutable est sous la racine `chatgpt-mod`, et refuse si cette racine contient `WindowsApps`.
- Seul `prune --yes` supprime des dossiers, récursivement, et seulement ceux de son plan : enfants directs de la racine (`app-*`) ou de `%LOCALAPPDATA%`/`%APPDATA%` nommés `chatgpt-mod-<nom>`, jamais sous `WindowsApps`, jamais la racine courante ni ce qu'elle protège, jamais un dossier en cours d'utilisation ou nommé dans `config.toml`. Sans `install.json`, aucune version n'est candidate.
- `~/.codex/config.toml` ne nomme jamais une copie ([ADR 0024](../adr/0024-config-codex-partagee.md)) : la garde du loader le rend à l'app officielle pendant que la copie tourne, `stop`/`install`/`launch`/`repair-config` le réparent ensuite. Son chemin vient du service `Layout` (`CODEX_HOME`, sinon `%USERPROFILE%\.codex`), si bien que les tests n'atteignent jamais le vrai fichier.
- `launch` passe `CHATGPT_MOD_OFFICIAL_APP` (dossier `app` de l'install Store) à la copie.

## Erreurs

`StoreAppNotFoundError`, `AppRunningError`, `DoctorError`, `BuildMissingError` (lancer `bun run build`), `AsarFormatError`, `ExeHashError`, `ProcessError`, plus les `PlatformError` de fichiers.

## Tests

- `test/asar.test.ts` : archive ASAR réelle fabriquée en test (format et intégrité écrits indépendamment du code testé), blocs multiples, directive `use strict`, entrées `unpacked`/absentes/corrompues, remplacement du hash (0, 1, 2 occurrences).
- `test/install.test.ts` : install complète dans des dossiers temporaires avec un faux paquet Store à deux versions ; seules les coutures externes (`StoreApp`, `AppProcesses`, `AppProbe`) sont simulées. Vérifie la copie, l'intégrité de l'original, le loader, les plugins, le repatch après mise à jour Store, le refus quand la copie tourne, le ciblage de `stop`, et `doctor` : contrôle d'une nouvelle version avant le lancement, rapports écrits, copie contrôlée arrêtée, copie attachée laissée ouverte.
- `test/shared-config.test.ts` : `stop` rend `config.toml` à l'app officielle avec son canal et garde une sauvegarde ; canal gardé quand il est ambigu ; fichier officiel jamais réécrit ; variable passée à la copie lancée. La garde du loader est testée dans `packages/loader/test/shared-config.test.ts` (séquence réelle : écriture officielle, écriture de la copie, redémarrage officiel), la fonction pure dans `packages/protocol/test/codex-config.test.ts`.
- `test/prune.test.ts` : faux `%LOCALAPPDATA%` avec ancienne version, copie interrompue, dossier de test utilisé par un `node_repl`, dossier nommé dans `config.toml`, dossier libre et dossier étranger ; l'aperçu ne supprime rien et donne les raisons, `--yes` ne supprime que les dossiers libres.
- `test/live.test.ts` (`bun run test:live`, opt-in) : lit l'app Store réelle et la patche en mémoire, sans rien écrire.

## Points ouverts

- Raccourci Bureau « ChatGPT (mods) » comme dans le prototype.
- Détection et message clair si une future version de Codex ne garde pas le format d'intégrité actuel.
