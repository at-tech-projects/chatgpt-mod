# 0002 — Stratégie de patch : copie de l'install Store et ASAR patché

- Statut : accepté (testé en direct le 2026-12-10 sur Codex 26.1201.5006.0 / app 26.1201.41126)
- Date : 2026-12-10

Cette décision décrit le paquet Store Windows testé en décembre 2026. Les étapes de signature, les chemins et le partage de profil diffèrent pour la [distribution macOS expérimentale](0033-portabilite-desktop.md).

## Contexte

L'app est un paquet MSIX signé installé dans `C:\Program Files\WindowsApps\OpenAI.Codex_<version>_x64__2p2nqsd0c76g0`, en lecture seule. Elle tourne sur « owl », un fork Chromium d'OpenAI qui expose l'API Electron. Les fuses Electron (dans `chrome.dll`) valent `010011001` : RunAsNode, NODE_OPTIONS et `--inspect` sont désactivés, EmbeddedAsarIntegrityValidation et OnlyLoadAppFromAsar sont actifs. L'intégrité de `app.asar` est vérifiée à partir d'un hash de l'en-tête ASAR stocké en clair dans `ChatGPT.exe` (ressource `INTEGRITY/ELECTRONASAR`), plus un hash par fichier et par bloc de 4 Mio dans l'en-tête.

## Décision

`chatgpt-mod install` :

1. trouve le paquet avec `Get-AppxPackage -Name OpenAI.Codex` ;
2. copie le dossier `app\` vers `%LOCALAPPDATA%\chatgpt-mod\app-<version Store>` (une fois par version, via un dossier `.partial` renommé à la fin) ;
3. lit `app.asar` et `ChatGPT.exe` **depuis l'install Store, intacte**, et écrit dans la copie :
   - le point d'entrée (`package.json` → `main`, aujourd'hui `.vite/build/early-bootstrap.js`) préfixé par un stub d'une ligne, après une éventuelle directive `"use strict"` ; le nouveau contenu est ajouté à la fin de la zone de données, l'entrée reçoit son nouvel offset, sa taille et son intégrité, et l'en-tête est réécrit ;
   - `ChatGPT.exe` avec l'ancien hash d'en-tête remplacé par le nouveau (même longueur, une occurrence exactement, sinon échec) ;
4. copie le loader construit dans `%LOCALAPPDATA%\chatgpt-mod\loader` et les plugins construits dans `%APPDATA%\chatgpt-mod\plugins` ;
5. écrit `install.json` (version, hashes, chemins).

Le stub fait `require()` du loader depuis le disque (`CHATGPT_MOD_LOADER` ou le chemin installé) et avale toute erreur : un loader cassé ne doit jamais empêcher l'app de démarrer, et mettre à jour le loader ne demande pas de repatcher. `chatgpt-mod launch` démarre la copie avec `--user-data-dir=%LOCALAPPDATA%\chatgpt-mod\profile` et repatche automatiquement si la version Store a changé.

Le protocole CDP (`--remote-debugging-port`) reste un outil de développement (`launch --debug-port`, `tools/devtools`) et n'est jamais le mécanisme de chargement.

## Conséquences

- L'app officielle n'est jamais modifiée ni arrêtée ; la copie peut tourner en même temps. Lors de l’essai Windows en mode normal, elle a retrouvé la session et partagé `~/.codex` (mêmes chats, mêmes projets) ; son profil Chromium est séparé.
- Une copie fait environ 1,7 Go (2 873 fichiers) par version ; la copie a pris environ 3 s sur la machine de test. Les anciennes versions restent sur le disque : le patcher n'effectue aucune suppression récursive (le nettoyage manuel, encore à l’étude lors de la décision, est désormais couvert par les [tests Windows de `prune`](../../apps/patcher/test/windows/prune.test.ts)).
- La copie n'est pas signée et n'en a pas besoin aujourd'hui. Si une version future déplace le hash dans une ressource signée ou le stocke plusieurs fois, `ExeHashError` le signale au lieu de produire une copie cassée.
- Les mises à jour Store ne s'appliquent pas à la copie : `launch` les rattrape au lancement suivant.

## Alternatives écartées

- **Patch en place** dans WindowsApps : dossier en lecture seule, paquet signé, et cela casserait les mises à jour Store.
- **NODE_OPTIONS, `--inspect`, RunAsNode** : bloqués par les fuses.
- **CDP comme chargeur** : fonctionne, mais laisse un port de débogage ouvert à tout programme local pendant toute la session. Gardé pour le développement uniquement.
- **Réenregistrer le paquet en mode développeur** (`Add-AppxPackage -Register`) : conflit d'identité avec le paquet Store installé (même famille de paquets). À réévaluer si une identité distincte devient possible.
- **Injection de DLL ou proxy de DLL** : plus fragile, plus intrusif, et détectable comme malveillant.
