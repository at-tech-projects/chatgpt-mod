# 0024 — La copie ne laisse jamais ses chemins dans `~/.codex/config.toml`

- Statut : accepté (vérifié en direct sur Codex 26.1201.41126 le 2026-12-11)
- Date : 2026-12-11
- Complète : [0002](0002-strategie-de-patch.md), [0005](0005-exception-node-electron-loader.md)

## Contexte

Sous Windows, en lancement normal, `~/.codex/config.toml` est partagé par l’app officielle, la copie et le CLI `codex`. À chaque démarrage, Codex desktop y écrit les chemins de **sa propre** installation :

- `notify = [ "<app>\\resources\\…\\codex-computer-use.exe", "turn-ended" ]`, écrit directement par le main process (`fs.writeFile`) ;
- `[mcp_servers.node_repl]` (commande, `NODE_REPL_NODE_PATH`, `CODEX_CLI_PATH`, …) et `[mcp_servers.cua_repl]` (`ChatGPT.exe`), envoyés à `codex.exe` par `config/batchWrite` via le process utilitaire `app-server-host` ;
- `SKY_CUA_NATIVE_PIPE_DIRECTORY`, le canal nommé de computer-use, un UUID tiré à chaque démarrage : propre à chaque instance.

Une copie écrivait donc ses chemins dans le fichier de l'app officielle. Constaté le 2026-12-11 : le `codex.exe` officiel avait lancé deux `node_repl.exe` depuis le dossier d'une copie de test, et le canal pointait vers une copie arrêtée. Supprimer ou mettre à jour la copie cassait alors computer-use et le notify de l'app officielle jusqu'à son redémarrage, et le CLI `codex` jusqu'à la prochaine réécriture.

## Décision

L’objectif est de rétablir les chemins officiels après une écriture de la copie. La garde est corrective et laisse un intervalle pendant lequel un autre processus peut lire le chemin de la copie. Deux mécanismes, qui reposent sur une même fonction pure de `@chatgpt-mod/protocol` (`repairSharedConfig`) :

1. **Garde dans la copie** (`packages/loader/src/main/persistence/shared-config.ts`) : le loader surveille `CODEX_HOME` (`fs.watch`, plus un contrôle de secours toutes les 30 s). Quand le fichier nomme le dossier de la copie, il remplace ce dossier par le dossier officiel, sous les trois formes TOML (chaîne littérale, chaîne basique aux antislashs doublés, barres obliques), et remet le dernier canal écrit par l'app officielle. Il n'écrit qu'après deux lectures identiques à 100 ms d'écart, et seulement si le fichier n'a pas changé entre-temps (sinon l'événement suivant reprend). Le dossier officiel vient de `CHATGPT_MOD_OFFICIAL_APP` (posé par `launch`), sinon de `install.json` (copie lancée par son raccourci), sinon du dernier dossier `WindowsApps\OpenAI.Codex_…\app` lu dans le fichier.
2. **Réparation par le patcher** (`apps/patcher/src/distributions/windows/shared-config.ts`) : `stop`, `install` et `launch` réparent le fichier, et `repair-config` le fait à la demande. Elle reconnaît les dossiers `app-*` de la racine et tout dossier `…\chatgpt-mod*\app-<version>` ; l'ancien fichier est gardé dans `config.toml.chatgpt-mod.bak`. Le canal officiel est repris quand il se distingue : aucune copie ne tourne et un seul canal `codex-computer-use-*` est ouvert.

Un texte sans chemin de copie n'est jamais réécrit. Le chemin du fichier passe par le service `Layout` du patcher : les tests ne peuvent pas atteindre le vrai `~/.codex`.

## Codex home privé

Une copie de développement sur macOS (`launch --dev`, avec ou sans `--automation`) reçoit son propre `CODEX_HOME` que l’app officielle ne lit jamais. Le patcher le signale par `CHATGPT_MOD_PRIVATE_CODEX_HOME=1`. Le loader ne surveille alors aucun fichier et l’indique une fois dans son journal. Sans cette variable, par exemple avec un ancien patcher ou sous Windows, la garde fonctionne comme avant. Le profil de développement Windows ne pose pas encore la variable et continue de réécrire son fichier privé.

Quand le fichier nomme la copie et que le dossier officiel reste inconnu, la garde n’écrit rien. L’avertissement correspondant n’est émis qu’une fois, puis de nouveau seulement après une réparation réussie. Le [test de la garde](../../packages/loader/test/persistence/shared-config.test.ts) couvre ces deux cas.

## Conséquences

> **Limite constatée le 12 décembre 2026.** Un processus officiel peut garder en mémoire le chemin d’un auxiliaire de la copie après réparation du fichier. La [qualification proposée](../specs/compatibility.md) exige de vérifier chaque écriture et le chemin effectivement utilisé par le lecteur.

- Au démarrage, les deux écritures observées ont été corrigées en 270 ms et 100 ms. Pendant cet intervalle, une relecture peut suffire à lancer `node_repl` depuis la copie. La réparation du fichier ne garantit donc pas à elle seule qu’une ancienne copie peut être supprimée.
- Dans la copie, `node_repl` lancé depuis la configuration utilise les binaires officiels (même version) et le canal de computer-use de l'app officielle. Computer-use dans la copie dépend donc de l'app officielle ; c'est le prix d'un fichier partagé qui ne nomme qu'une install.
- Si le Store retire l'ancienne version pendant qu'une copie tourne sans repatch, le fichier peut nommer l'ancien dossier officiel ; l'app officielle le réécrit à son démarrage, comme sans chatgpt-mod.

## Alternatives écartées

- **Intercepter `config/batchWrite` et le notify dans la copie** : aucune écriture parasite, mais la requête traverse un `MessagePort` vers le process utilitaire avec une sérialisation RPC interne, et le notify passe par une fonction minifiée : fragile à chaque build, contraire à l'esprit de la règle d'or appliquée au cœur.
- **`CODEX_HOME` séparé pour la copie** : plus aucun conflit, mais la copie perd les chats, réglages et plugins de l'utilisateur, ce qui est son intérêt.
- **Ne rien faire et redémarrer l'app officielle** : elle réécrit ses chemins au démarrage, mais rien ne la protège entre-temps ni le CLI.
