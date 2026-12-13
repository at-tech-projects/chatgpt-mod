# 0005 — Exception Node/Electron pour le loader main process

- Statut : accepté
- Date : 2026-12-10

## Contexte

Les conventions du skill interdisent les imports Node (`import/no-nodejs-modules`) et les globals `process`, `require`, `Buffer`, `setTimeout`… au profit des services Effect et des API Bun. Le loader tourne dans le main process Electron de l'app : Bun et `@effect/platform-bun` n'y existent pas. `@effect/platform-node` y fonctionnerait mais tirerait `undici` et d'autres dépendances pour trois appels de fichiers.

## Décision

Exception limitée aux fichiers `packages/loader/src/main/**` et `packages/loader/test/**` (`import/no-nodejs-modules` désactivé dans `.oxlintrc.json`), avec, à l’origine, les adaptateurs suivants :

- `persistence/files.ts` : lecture de fichiers et de dossiers (`node:fs/promises`) derrière des Effects avec erreur typée ;
- `electron/bridge.ts` : `app.on("web-contents-created")`, `dom-ready`, `executeJavaScript`, `getPath`, `getVersion` ;
- `index.ts` : journal fichier (`appendFileSync`) et chemins (`node:path`).

Les autres règles restent actives : pas de `process` (l'environnement passe par `Config`), pas de `require` (`electron` est importé en ESM et laissé externe par le bundler), pas de `Buffer`. `electron` est une `peerDependency` (fourni par l'app) et une `devDependency` pour ses types.

Le stub injecté dans `app.asar` (`apps/patcher/src/archive/bootstrap.ts`) est du texte généré, pas du code du dépôt : il utilise `require` et `process.env` parce qu'il s'exécute dans le bundle CommonJS de l'app.

## Conséquences

- Le reste du dépôt garde la règle stricte ; les adaptateurs Node du main couvrent aujourd’hui aussi le [stockage](../../packages/loader/src/main/persistence), les [tickets](../../packages/loader/src/main/trackers) et [Git](../../packages/loader/src/main/worktrees).
- Effect 4.0.6 lit `import.meta?.env`, interdit hors module ESM : le build réécrit cette seule expression (`tools/devtools/src/build/import-meta.ts`). À réévaluer à chaque mise à jour d'Effect ; le test de build vérifie qu'aucun bundle ne contient `import.meta`.

## Alternatives écartées

- `@effect/platform-node` dans le loader : dépendances lourdes pour un besoin minime.
- Désactiver la règle pour tout le paquet `loader` : la partie renderer n'a aucune raison d'importer Node.
