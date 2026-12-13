# Registre local de plugins

`codex-mod add <plugin_name>` installe un plugin compilé par un dépôt de confiance. Depuis ce dépôt, la commande équivalente est `bun run codex-mod add <plugin_name>`. Le script et le binaire utilisent [la même entrée Bun](../../apps/patcher/src/main.ts). Le [patcher](patcher.md) conserve la commande `chatgpt-mod`.

Pour rendre le binaire accessible depuis un autre dossier, lancer `bun link --ignore-scripts` à la racine du dépôt après `bun install` et `bun run build`. Le dossier indiqué par `bun pm bin -g` doit être dans le `PATH`. Le lien pointe vers ce dépôt. La version utilisée dépend du dernier build local.

## Essai Windows sur un profil jetable

Dans une nouvelle session PowerShell à la racine d’une copie de développement de confiance avec ses dépendances déjà installées, exécuter les commandes suivantes. Fermer la session après l’essai. Le build actualise le registre de cette copie.

```powershell
$testRoot = [System.IO.Directory]::CreateTempSubdirectory("registry-test-").FullName
$env:APPDATA = Join-Path $testRoot "roaming"
$env:LOCALAPPDATA = Join-Path $testRoot "local"
$env:CHATGPT_MOD_HOME = Join-Path $testRoot "home"
$env:CHATGPT_MOD_PLUGINS = Join-Path $testRoot "plugins"
$env:CHATGPT_MOD_CONFIG = Join-Path $testRoot "config.json"
$env:CODEX_HOME = Join-Path $testRoot "codex"
$env:CHATGPT_MOD_DIST = $null
bun run build
if ($LASTEXITCODE) { throw "Échec du build" }
bun run codex-mod add orchestrator
bun run codex-mod add orchestrator
```

Le premier ajout renvoie `installed`, puis le second `unchanged`. La sortie JSON précise l’identifiant, la version, les droits supplémentaires requis, l’état d’activation et le moment de prise en compte. Le chargeur relit les plugins au prochain chargement de page, hors mode `--dev`. Aucune commande ci-dessus ne démarre Codex.

## Origine et intégrité

- [Le build](../../tools/devtools/src/build/registry.ts) indexe les workspaces qu’il vient de compiler. Un dossier résiduel sous `dist/plugins` ne suffit jamais. Le catalogue `dist/registry.json` contient l’éditeur `chatgpt-mod/local`, les identifiants révoqués et les versions avec protocole, droits requis et empreintes SHA-256 de `plugin.json` et `renderer.js`.
- Chaque build crée une paire Ed25519 éphémère. La clé privée reste en mémoire et la signature détachée des octets exacts du catalogue va dans `dist/registry.sig`. La CLI lit la clé publique brute dans `apps/patcher/dist/registry.pub`, indépendamment du dossier choisi par `CHATGPT_MOD_DIST`. Un build de test avec sortie explicite conserve sa clé dans cette sortie et ne modifie pas celle de la CLI.
- La confiance porte sur les sources, les dépendances, le build local et l’installation de la CLI. Recompiler remplace la clé publique et invalide les catalogues précédents. Une personne pouvant modifier la CLI ou sa clé peut changer cette confiance. Il n’y a ni téléchargement, ni certification d’un éditeur externe, ni évaluation du JavaScript pendant l’ajout.
- [La résolution](../../apps/patcher/src/registry/catalog.ts) valide le nom exact avec le schéma public `PluginId` et exclut les noms de périphériques Windows avant de lire le registre. Elle vérifie la signature, le schéma, l’éditeur et les révocations. Elle refuse les doublons de version et sélectionne la plus récente version stable compatible, par ordre numérique `majeur.mineur.correctif`. Le build conserve une seule version physique par identifiant. Le manifeste v1 doit correspondre à la version retenue, au protocole et au nom demandé.

## Plugins livrés avec le patcher

Le booléen signé `bundled` contrôle les fichiers livrés. Le build inclut les exemples de `plugins/examples/*`, les applications de `apps/*` et les plugins directs de `plugins/*` dont le manifeste de workspace déclare `chatgptMod.bundled` à `true`, comme Orchestrator. Les autres plugins directs restent disponibles via `add`.

Le chargement est distinct de la livraison. Le build intègre au loader les identifiants des workspaces de `plugins/examples` et de la galerie `apps/preview`. Le loader écarte ces manifestes avant de lire leur JavaScript, même sur une installation existante. `launch --examples` active les démonstrations pour ce lancement, y compris avec `--dev`. Une désactivation explicite reste prioritaire. Le choix passe par `CHATGPT_MOD_EXAMPLES` et ne modifie aucun fichier de configuration. Le format du manifeste installé v1 reste inchangé. Après une mise à jour, reconstruire et réinstaller le loader.

[L’installation du patcher](../../apps/patcher/src/distributions/windows/copy/install.ts) vérifie le catalogue et les bundles par défaut avant de modifier la copie. Elle ignore les entrées révoquées, les versions incompatibles et les dossiers absents du catalogue. Même avec `--force`, une destination occupée ou un identifiant déjà installé reste intact. Le champ `plugins` de `install.json` énumère les plugins effectivement ajoutés pendant cette installation.

Un ancien build de confiance sans `registry.json` ni `registry.sig` conserve le parcours historique pour les dossiers contenant `renderer.js`, avec ou sans manifeste v1. Sans index, on ne peut pas distinguer un ancien dossier valide d’un plugin encore livré. Un registre partiel ou invalide bloque l’installation. La commande `add` exige toujours un registre signé. Le mode de développement `--dev` lit directement `dist/plugins`, y compris les dossiers résiduels.

## Activation et publication

Le [contrat v1](plugin-platform.md) réserve la page partagée aux plugins locaux de confiance. La CLI annonce cet accès avant publication. Aucune capacité supplémentaire n’est qualifiée ici. Un droit requis supplémentaire ou une extension inconnue du manifeste bloque l’ajout. La validation du registre ne qualifie pas un [build de Codex](compatibility.md).

[L’installation](../../apps/patcher/src/registry/index.ts) lit la configuration de Mods sans l’écrire. Une entrée absente suit le défaut du chargeur, une désactivation reste en vigueur et une configuration invalide bloque l’ajout. Les dossiers existants sont contrôlés par nom et par identifiant du manifeste. Seuls les deux fichiers vérifiés sont préparés dans un dossier temporaire voisin de `plugins`, relus puis publiés par renommage. Une interruption avant le renommage peut laisser un dossier temporaire hors de la découverte du chargeur. Aucune installation existante ni donnée métier n’est remplacée.

Les [tests du registre](../../apps/patcher/test/registry.test.ts) et [du patcher](../../apps/patcher/test/windows/install.test.ts) utilisent un faux Store et des profils jetables. Pour vérifier le chargement hors ligne, fournir au chargeur `injectInto` une page synthétique qui enregistre les scripts sans les évaluer. Après les deux scripts du cœur, attendre exactement une occurrence du bundle ajouté. Avec `enabled: false`, vérifier son absence et le maintien des autres plugins.

Le registre protège l’ajout. Il ne surveille pas les fichiers après publication. La révocation bloque les ajouts futurs sans désinstaller un plugin déjà présent. La mise à jour et la restauration d’une version avec ses données restent à définir avant d’autoriser le remplacement. La distribution de code tiers reste fermée tant que l’isolation n’est pas démontrée.
