# Spec — patcher (`chatgpt-mod`)

Code : `apps/patcher`. Décision : [ADR 0002](../adr/0002-strategie-de-patch.md).

## Essai sur macOS

L’essai a porté sur ChatGPT `26.1209.22210` (build `38863`, Apple Silicon). Prévoir Bun 1.4.4, les outils en ligne de commande de Xcode pour `otool` et `swift` et environ 1,5 Go par copie. L’original reste dans `/Applications/ChatGPT.app`. Pour un autre emplacement, donner le chemin absolu du bundle dans `CHATGPT_MOD_BUNDLE`. Le patcher vérifie l’identité `com.openai.codex` et la signature de la distribution avant de préparer la copie.

```sh
bun install
bun run build
bun run chatgpt-mod detect
bun run chatgpt-mod install
bun run chatgpt-mod launch --dev --automation
bun run chatgpt-mod status
bun run chatgpt-mod stop
```

- `detect` lit la version et l’empreinte déclarée dans `Info.plist`. `status` vérifie la source et la copie attendue, si elle existe. Il indique le chemin installé, l’entrée ASAR, les empreintes et les processus de la copie. Le contrôle `bun run test:live` reste en lecture seule.
- `install` vérifie le registre local signé, prépare une copie de développement dans un dossier temporaire puis la publie après contrôle. Une réinstallation du même build réutilise la copie vérifiée et actualise le loader. Elle préserve les plugins existants. Orchestrator est inclus. Les exemples et la galerie de composants sont disponibles avec `launch --dev --examples` pour la durée de ce lancement. Installer uniquement des plugins de confiance.
- `launch --dev` charge le loader et les plugins de `dist/`. Une modification de plugin demande seulement `bun run build` et le rechargement du rendu. Une modification du loader main demande de relancer la copie. Si le bootstrap et le build officiel restent identiques, `install` réutilise le bundle signé.
- Pour automatiser un contrôle sans compte, lancer `launch --dev --automation --debug-port 19378`, puis `bun run devtools status --port 19378`. Arrêter ensuite avec `stop`. Le port est réservé à la boucle locale.
- `stop` cible le chemin complet de l’exécutable des copies publiées et le revérifie avant de demander leur arrêt. Après une mise à jour officielle, faire `stop`, `install`, puis `launch --dev --automation`. Une nouvelle empreinte produit un dossier distinct. Les commandes Windows `repair-config` et `doctor` ne sont pas proposées sur Mac.
- Après une injection dans la fenêtre principale avec au moins un plugin et la vérification du processus, le lanceur retire les anciennes copies signées et inutilisées. Si la nouvelle copie échoue au démarrage, l’ancienne reste disponible. `bun run chatgpt-mod prune` montre les candidats et le chemin conservé. Après fermeture, `bun run chatgpt-mod prune --yes` applique le nettoyage en conservant le bundle vérifié du build courant. Un dossier inconnu, redirigé ou utilisé reste en place.

### Données et limites du profil Mac

La racine est `~/Library/Application Support/chatgpt-mod`. Elle contient les copies `app-<empreinte>/ChatGPT Mods.app`, les plugins installés et les journaux `launch-*.log`. Le loader de développement écrit dans `dist/loader/loader.log`. Le profil indépendant ne constitue pas un confinement système des plugins.

**Automatisation.** `--dev --automation` crée un dossier temporaire macOS neuf pour chaque lancement. Swift génère le secret du trousseau en mémoire. La CLI vérifie que le profil ne voit que ce trousseau dans sa liste utilisateur. Un processus parent retire le fichier du trousseau à la fin de l’application, y compris si elle échoue. Si le superviseur lui-même subit un arrêt forcé, le fichier peut rester dans le dossier temporaire. `stop` et le prochain lancement automatisé récupèrent les profils temporaires marqués par cette installation. Si un auxiliaire utilise encore un dossier, le rapport de nettoyage indique pourquoi il est conservé. Ne pas s’y connecter avec un compte réel.

**Développement persistant.** Après `stop`, lancer une fois `bun run chatgpt-mod dev-keychain` et choisir un nouveau mot de passe dans la fenêtre macOS. Le trousseau `ChatGPT Mods`, les préférences, le profil Chromium, les données Codex et les réglages du mod sont sous `home/`. La commande vérifie un trousseau existant sans le remplacer. `launch --dev` refuse un trousseau absent ou partagé. Une nouvelle signature ad hoc peut provoquer une demande d’accès à la clé dans ce profil. Pour un test sans intervention, employer `--automation`. Aucune autorisation globale n’est nécessaire. Les commandes des agents passent par `zsh -lc` avec ce `HOME` privé, qui ne contient ni `.zprofile` ni `.zshrc`. Les outils installés dans le dossier personnel réel, comme `~/.bun/bin/bun`, sont donc absents du `PATH`. Lors de l’essai Orchestrator, l’agent de test a retrouvé `bun` par son chemin absolu. Pour un projet qui dépend d’un tel outil, ajouter son dossier au `PATH` dans `home/.zprofile`.

**Usage normal.** La distribution doit utiliser le dossier Codex habituel et le trousseau de session avec ses propres identifiants. Le build macOS testé conserve le couple `Codex Storage Key` et `Codex` malgré le changement de nom du bundle. Le lanceur expérimental refuse donc `launch` sans `--dev` tant que cette collision persiste. L’écran de connexion est attendu. Si macOS affiche « Trousseau introuvable », choisir **Annuler**. Éviter toute réinitialisation du trousseau de session. [Apple explique les conséquences d’une réinitialisation](https://support.apple.com/fr-fr/guide/keychain-access/kyca2429/mac). La conservation des identifiants, les retours de connexion par lien, les mises à jour automatiques, les notifications et les capacités liées aux droits Apple de l’éditeur restent à qualifier. Ne pas utiliser de compte sensible pendant cet essai.

En cas d’erreur d’intégrité, vérifier la fin de la mise à jour officielle et relancer `status`. Une section inconnue, plusieurs architectures ou une signature invalide bloquent le lancement. En cas d’absence de confirmation, consulter les journaux et vérifier `status` avant un nouvel essai. Utiliser `stop` pour fermer une copie restée ouverte. Le [test Electron](../adr/0033-portabilite-desktop.md) indépendant se lance avec `bun run test:electron` sur une page locale et un profil jetable. Electron peut télécharger son binaire de développement au premier essai.

## Commandes Windows

Depuis la racine, utiliser `bun run codex-mod <commande>`. L’alias `bun run chatgpt-mod <commande>` reste disponible. L’ajout d’un plugin s’écrit `codex-mod add <plugin_name>` une fois le binaire lié. `--examples` inclut les démonstrations pour le processus lancé par `launch` ou `doctor`. Un diagnostic `--attach` conserve les options de l’instance existante.

| Commande                                                                         | Effet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `add <plugin_name>`                                                              | Installe à la demande un plugin du [registre local signé](registry.md). Un deuxième ajout identique conserve le même dossier et l’état d’activation.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `detect`                                                                         | Version et emplacement du paquet Store `OpenAI.Codex` (`Get-AppxPackage`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `install [--force]`                                                              | Crée ou rafraîchit la copie patchée de la version Store courante. `--force` recopie le dossier de l'app même s'il existe. Une nouvelle version Store est ensuite contrôlée par `doctor` (`--skip-doctor`).                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `status`                                                                         | Version Store, `install.json`, copie à jour ou non, PID des copies en cours, plugins installés.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `launch [--debug-port N] [--dev] [--examples]`                                   | Lance la copie (profil séparé). Repatche d'abord si la version Store a changé ou si la copie manque. `--debug-port` ouvre le port CDP (développement). `--dev` charge le loader et les plugins depuis `dist/` et utilise le profil de développement. Une nouvelle version Store est contrôlée par `doctor` avant le lancement (`--skip-doctor`).                                                                                                                                                                                                                                                                                         |
| `doctor [--port N] [--attach] [--dev] [--examples] [--skip-fidelity] [--strict]` | Lance la copie avec un port de débogage (9339 par défaut), attend l'app, exécute les sondes de conformité et de fidélité du cœur, écrit les rapports, arrête la copie. `--attach` contrôle une copie déjà lancée sans l'arrêter. Code de sortie non nul si un contrôle est cassé. Avec `--strict`, attacher une copie de test isolée avec `--attach`. Toute preuve requise manquante bloque la [qualification](compatibility.md). Voir [les mesures de fidélité](fidelity.md).                                                                                                                                                           |
| `stop [--dev]`                                                                   | Arrête les processus de la copie, et seulement eux, puis répare `~/.codex/config.toml` comme `repair-config`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `repair-config`                                                                  | Si `~/.codex/config.toml` (ou `CODEX_HOME`) nomme une copie patchée, remplace ses chemins par ceux de l'install officielle et, quand il se distingue, remet le canal de computer-use officiel ; ancien fichier gardé dans `config.toml.chatgpt-mod.bak`. Aussi lancé par `stop`, `install` et `launch`. Décision : [ADR 0024](../adr/0024-config-codex-partagee.md).                                                                                                                                                                                                                                                                     |
| `prune [--yes]`                                                                  | Liste les dossiers que plus rien n'utilise, et les supprime avec `--yes` : copies d'autres versions de Codex et copies interrompues (`app-*`, `app-*.partial`) à côté de la copie courante, dossiers de test `%LOCALAPPDATA%\chatgpt-mod-<nom>` et leurs données `%APPDATA%\chatgpt-mod-<nom>`. Répare d'abord `config.toml`, puis garde tout dossier d'où tourne un processus (`ChatGPT.exe` comme les helpers `node_repl.exe`), nommé dans `config.toml` ou contenant la copie, le profil, le loader ou les plugins courants. Indique la taille libérable et, pour chaque dossier gardé, la raison. Sans `--yes`, rien n'est supprimé. |

### Autoriser un dépôt pour les worktrees

Dans Orchestrator, le premier clic sur **Lancer** propose le dépôt du chat encadré. Le [consentement natif](../adr/0030-acces-depot.md) enregistre la même association que la CLI. Aucune saisie de chemin ou d’identifiant n’est nécessaire. Les commandes suivantes restent utiles pour administrer les associations.

`codex-mod worktrees` et `codex-mod worktrees list` affichent uniquement les associations de projets, sans créer de fichier. `codex-mod worktrees allow <project-id> <absolute-root>` autorise explicitement une racine Git locale existante dans `worktreeProjects` du fichier de configuration du mod (`CHATGPT_MOD_CONFIG` ou `%APPDATA%\chatgpt-mod\config.json`). Utiliser l’identifiant exact du projet et mettre le chemin entre guillemets s’il contient des espaces. La commande inspecte les métadonnées sans lancer Git et refuse les liens, jonctions, dépôts nus et redirections. Répéter la même autorisation est sans effet. Pour changer de racine, lancer d’abord `codex-mod worktrees revoke <project-id>`. La révocation conserve le dépôt, les branches et les worktrees existants. Ces commandes ne modifient jamais `config.toml`. Voir l’[ADR 0027](../adr/0027-projets-et-worktrees.md).

Les commandes qui modifient ces associations et les écritures de réglages du loader réservent le même fichier temporaire. Si une publication est déjà en cours ou si la configuration a changé entre-temps, l’écriture échoue sans écraser la configuration courante. Réessayer l’action après la fin de l’autre écriture. Un réglage appliqué après une révocation conserve cette révocation. Voir l’[ADR 0030](../adr/0030-acces-depot.md).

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

La logique est pure (aucune entrée/sortie, hash via le service `Crypto` d'Effect) : `archive/asar.ts`, `archive/patch-entry.ts`, `archive/exe.ts`, `archive/bootstrap.ts`. `distributions/windows/copy/patch-app.ts` lit les originaux dans le dossier Store et écrit dans la copie.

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
- `~/.codex/config.toml` ne nomme jamais une copie ([ADR 0024](../adr/0024-config-codex-partagee.md)) : la garde du loader le rend à l'app officielle pendant que la copie tourne, `stop`/`install`/`launch`/`repair-config` le réparent ensuite. Avec `launch --dev`, `doctor --dev` et `stop --dev`, les contrôles visent le fichier de développement dans `<racine>/dev/.codex`. Le profil Chromium, SQLite et les réglages de développement résident sous `<racine>/dev`. Le compte Windows reste le même. Son chemin vient du service `Layout` (`CODEX_HOME`, sinon `%USERPROFILE%\.codex`), si bien que les tests n'atteignent jamais le vrai fichier.
- `launch` passe `CHATGPT_MOD_OFFICIAL_APP` (dossier `app` de l'install Store) à la copie. Sur macOS, `launch --dev` passe `CHATGPT_MOD_PRIVATE_CODEX_HOME=1` au lieu du dossier officiel. L’app officielle ne lit jamais le `config.toml` de ce profil, donc le loader ne le surveille pas ([ADR 0024](../adr/0024-config-codex-partagee.md#codex-home-privé)).

## Erreurs

`StoreAppNotFoundError`, `AppRunningError`, `DoctorError`, `BuildMissingError` (lancer `bun run build`), `AsarFormatError`, `ExeHashError`, `ProcessError`, plus les `PlatformError` de fichiers.

## Tests

- `test/asar.test.ts` : archive ASAR réelle fabriquée en test (format et intégrité écrits indépendamment du code testé), blocs multiples, directive `use strict`, entrées `unpacked`/absentes/corrompues, remplacement du hash (0, 1, 2 occurrences).
- `test/windows/install.test.ts` : install complète dans des dossiers temporaires avec un faux paquet Store à deux versions ; seules les coutures externes (`StoreApp`, `AppProcesses`, `AppProbe`) sont simulées. Vérifie la copie, l'intégrité de l'original, le loader, les plugins, le repatch après mise à jour Store, le refus quand la copie tourne, le ciblage de `stop`, et `doctor` : contrôle d'une nouvelle version avant le lancement, rapports écrits, copie contrôlée arrêtée, copie attachée laissée ouverte.
- `test/windows/shared-config.test.ts` : `stop` rend `config.toml` à l'app officielle avec son canal et garde une sauvegarde ; canal gardé quand il est ambigu ; fichier officiel jamais réécrit ; variable passée à la copie lancée. La garde du loader est testée dans `packages/loader/test/persistence/shared-config.test.ts` (séquence réelle : écriture officielle, écriture de la copie, redémarrage officiel), la fonction pure dans `packages/protocol/test/codex-config.test.ts`.
- `test/windows/prune.test.ts` : faux `%LOCALAPPDATA%` avec ancienne version, copie interrompue, dossier de test utilisé par un `node_repl`, dossier nommé dans `config.toml`, dossier libre et dossier étranger ; l'aperçu ne supprime rien et donne les raisons, `--yes` ne supprime que les dossiers libres.
- `test/windows/live.test.ts` (`bun run test:live`, opt-in) : lit l'app Store réelle et la patche en mémoire, sans rien écrire.
- `bun run test:session-store` (opt-in) vérifie séparément le CLI fourni avec le paquet Store. [Le contrat des sessions](session-control.md) s’exécute sur une copie temporaire dont l’empreinte est comparée à celle de la source. Il ne lance aucune fenêtre Codex.

## Points ouverts

- Raccourci Bureau « ChatGPT (mods) » comme dans le prototype.
- Détection et message clair si une future version de Codex ne garde pas le format d'intégrité actuel.
