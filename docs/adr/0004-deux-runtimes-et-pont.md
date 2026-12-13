# 0004 — Deux runtimes (main process et renderer) et leur pont

- Statut : accepté pour le sens main → renderer ; sens renderer → main livré ensuite par l’[ADR 0010](0010-pont-renderer-main.md)
- Date : 2026-12-10

## Contexte

Le code de mod tourne dans deux contextes séparés de l'app : le main process (Node/Electron, accès fichiers et IPC) et le renderer de chaque fenêtre (page `app://-/index.html`, React, pas de Node). Les plugins doivent partager une seule instance d'Effect, de React et du SDK dans une page, sinon les services, les contextes React et les hooks ne fonctionnent pas entre plugins.

## Décision

**Main process** : `loader.cjs` (bundle CommonJS de `packages/loader/src/main`), requis par le stub d'`app.asar`. Il s'abonne à `web-contents-created` avant que l'app crée ses fenêtres, puis à chaque `dom-ready` d'une page `app://` :

1. lit `renderer-host.js` (à côté du loader), `config.json` et les plugins de `%APPDATA%\chatgpt-mod\plugins\<dossier>\{plugin.json, renderer.js}` ;
2. exécute l'hôte dans la page (`webContents.executeJavaScript`) ;
3. lui envoie le message de démarrage `HostBoot` (`{ protocol, appVersion, configs, settings }`, schéma dans `packages/protocol`) ;
4. exécute chaque bundle de plugin activé, dans l'ordre des dossiers.

Les fichiers sont relus à chaque chargement de page : recharger une fenêtre suffit pour prendre en compte des plugins reconstruits.

**Renderer** : `renderer-host.js` (IIFE) installe `globalThis.__chatgptMod` : l'hôte de plugins (runtime), les modules partagés (`effect`, `react`, `react/jsx-runtime`, `@chatgpt-mod/sdk`, `@chatgpt-mod/ui`), `configure`, `register`, `status`, `diagnostics`. À `configure`, il charge les plugins cœur (l'adaptateur Codex) ; les plugins utilisateur attendent leurs services en `pending`. Une réinjection dispose l'hôte précédent.

**Bundles de plugins** : le build (`tools/devtools`) génère une entrée virtuelle `register(plugin)` et remplace chaque import d'un module partagé par une lecture sur `globalThis.__chatgptMod.modules`. Un plugin ne contient que son propre code (8,5 Ko pour project-filter lors de la mesure initiale).

**Pont renderer → main** (proposition initiale, réalisée dans l’ADR 0010) : choix retenu, un preload de session enregistré par le loader (`session.registerPreloadScript` ou équivalent owl) qui expose via `contextBridge` une API minimale sur des canaux `chatgpt-mod:*`, avec des schémas dans `packages/protocol`. La proposition visait la persistance des réglages, les hooks réseau/IPC et les plugins côté main. Le périmètre livré est décrit dans l’[ADR 0010](0010-pont-renderer-main.md).

Le [loader actuel](../../packages/loader/src/main/inject.ts) transmet aussi les réglages persistés au démarrage. Les chemins ci-dessus sont les valeurs usuelles de Windows. Les [options du loader](../../packages/loader/src/main/settings.ts) acceptent les chemins de configuration et de plugins fournis par le lanceur, notamment pour les profils privés. Les exemples et la galerie sont exclus par défaut.

## Conséquences

- La liste `SHARED_MODULES` est un contrat : l'hôte doit fournir exactement ces modules (vérifié par le typage de `modules.ts`), le build génère les cales correspondantes. Changer la liste impose d'incrémenter `PROTOCOL_VERSION`.
- L'hôte embarque tout le namespace Effect (environ 1,9 Mo minifié sans renommage) ; c'est acceptable pour une page locale, à optimiser plus tard si besoin.
- Les modifications du loader main demandent un redémarrage de la copie ; celles de l'hôte et des plugins un simple rechargement.
- Constat live : sous owl, `app.getPath("appData")` ne pointe pas vers `%APPDATA%` ; le loader calcule donc ses dossiers à partir de la variable d'environnement `APPDATA`, comme le patcher, et journalise dans `%LOCALAPPDATA%\chatgpt-mod\loader\loader.log`.

## Alternatives écartées

- Plugins qui embarquent chacun Effect et React : instances multiples, services et hooks incompatibles entre plugins, bundles lourds.
- Pont via CDP, ou via l'analyse de `console-message` : fragile et détourné.
