# 0010 — Pont renderer ↔ main : preload de session

- Statut : accepté (vérifié en direct sur Codex 26.1201 le 2026-12-10)
- Date : 2026-12-10
- Complète : [0004](0004-deux-runtimes-et-pont.md) (sens renderer → main)

## Contexte

Le cœur a besoin du main process pour persister les réglages dans `config.json`, ouvrir des fenêtres et modifier ce que la page envoie. La page n'a pas Node. L'objet `window.electronBridge` de l'app est exposé par `contextBridge` : il est gelé, non configurable, et ne laisse ni ajouter de canal ni intercepter un envoi.

## Décision

Le loader enregistre `preload.cjs` sur chaque session (`app.on("session-created")` → `session.registerPreloadScript({type: "frame"})`, API qu'owl fournit et que l'app utilise déjà pour Sentry). Le preload de session s'exécute dans le monde isolé **avant** celui de l'app, avec le même objet `ipcRenderer`.

Il ne fait rien hors des pages `app://` de premier niveau. Sur ces pages :

1. il expose `__chatgptModBridge` au monde principal : `invoke(channel, payload)` et `on(channel, listener)` limités aux canaux `chatgpt-mod:*`, et `intercept(channel, fn)` ;
2. il enveloppe `ipcRenderer.createAcknowledgedSender` (propre à owl) et `ipcRenderer.invoke` : quand le monde principal a enregistré un intercepteur pour un canal, le message passe par lui avant l'envoi (délai maximal 3 s, puis envoi de l'original ; une erreur envoie aussi l'original).

Côté main, `handleBridge` refuse tout appel qui ne vient pas du cadre principal d'une page `app://` et décode chaque charge utile avec un schéma de `packages/protocol` (`SettingsWrite`, `WindowOpen`). Canaux initiaux : `chatgpt-mod:settings-write` (invoke), `chatgpt-mod:settings-changed` (diffusion), `chatgpt-mod:window-open` (invoke).

Le [preload](../../packages/loader/src/preload/index.ts) reste sans Effect. Le poids relevé initialement était de 2 Ko. Il gère désormais aussi `interceptReply` pour les [menus](0020-menus-contextuels-natifs.md) et annonce les canaux facultatifs du suivi de tickets et des worktrees. Le renderer lit le pont avec `readBridge` (forme vérifiée) et le passe à l'adaptateur ; sans pont, le cœur se dégrade (réglages en `localStorage`, pas d'interception IPC, pas de fenêtre).

## Conséquences

- Le preload ne sait rien de Codex : il intercepte « un canal » choisi par l'adaptateur (`codex_desktop:message-from-view` sur 26.1201).
- Un changement du preload ou du loader main demande un redémarrage de la copie ; l'hôte et les plugins un simple rechargement.
- Sécurité : le monde principal pouvait déjà lire ce qu'il envoie (l'app émet `codex-message-from-view`) ; le pont ne lui donne aucun canal IPC de l'app, seulement les canaux `chatgpt-mod:*` validés côté main. Les webviews de sites (navigateur intégré) n'ont pas le pont.

## Alternatives écartées

- Envelopper `window.electronBridge` depuis la page : impossible (gelé).
- `webPreferences.preload` des fenêtres : demanderait de patcher la création des fenêtres de l'app.
- Intercepter côté main (`ipcMain.handle` enveloppé) : possible, mais l'aller-retour vers la page pour laisser les plugins décider ajoute de la latence et un protocole de plus.
