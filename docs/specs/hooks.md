# Spec — hooks et services du cœur (à compléter)

> **À compléter par l'agent « hooks ».** Ce document liste les surfaces visées et les contraintes.

Règle : [ADR 0006](../adr/0006-regle-d-or.md). Pour chaque surface : une API publique dans `packages/sdk` (ancre, service typé ou hook), une implémentation dans `packages/codex-adapter` (profil par build, fixture de contrat dans `test/fixtures`), des tests via `@chatgpt-mod/sdk/testing`. Une ancre absente sur un build se dégrade en `Unsupported` ; les diagnostics se lisent avec `bun run devtools status`.

## Surfaces visées

| Surface                | API publique envisagée                                                                                                                                                                | État                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Fenêtre                | `Anchors.Window.TitleBar`, événements focus/taille, thème                                                                                                                             | ancre déclarée                               |
| Sidebar                | `useProjects()`, `useChats()`, `Sidebar.addFilter` (fait), `Anchors.Sidebar.ProjectRow`, actions de navigation (`builtin:home`, `space`, `automations`, `customize`, `pull-requests`) | filtre et en-tête faits                      |
| Boutons                | Ajout de boutons dans les barres d'outils existantes via des ancres dédiées                                                                                                           | à concevoir                                  |
| Paramètres d'agent     | Service de lecture/modification (modèle, effort de raisonnement, vitesse), événements de changement                                                                                   | à concevoir                                  |
| Onglets                | Liste, onglet actif, ouverture, ancre de barre d'onglets                                                                                                                              | à concevoir                                  |
| Nouvelles fenêtres     | Événement de création (`detached-window.html`), injection dans chaque fenêtre (déjà fait par le loader)                                                                               | à concevoir                                  |
| Partage                | Événement et action de partage d'un chat                                                                                                                                              | à concevoir                                  |
| Prompt / composer      | `Anchors.Composer.Toolbar`, événement « prompt soumis », transformation du prompt avant envoi, détection du texte saisi                                                               | ancre déclarée                               |
| Actions sur un message | `Anchors.Message.Actions` (`{ messageId }`), données du message                                                                                                                       | ancre déclarée                               |
| Réseau / IPC           | Interception côté main (handlers `ipcMain`, messages `codex_desktop:*`, requêtes app-server JSON-RPC), événements typés exposés aux plugins                                           | à concevoir, demande le pont renderer ↔ main |
| Page Paramètres        | `Anchors.Settings.Section` + registre de sections, réglages persistés dans `config.json`                                                                                              | ancre déclarée                               |

## Faits connus

- Canaux IPC repérés dans le main (21) : `codex:application-websocket`, `codex_desktop:message-for-view` (bus main → renderer), `codex_desktop:app-server-window-port` / `app-server-window-ready` (MessagePort vers le serveur Codex, JSON-RPC), `codex_desktop:connect-app-server-manager`, `codex_desktop:show-context-menu`, `codex_desktop:check-for-updates`, `codex_desktop:system-theme-variant-updated`… (liste complète dans l'inventaire `work/extracted/INVENTORY.md`).
- Preloads : `preload.js` (fenêtre principale), `application-websocket-preload.js`, `browser-page-preload.js`, `sandbox-preload.js`.
- Le main process injecte déjà du CSS avec `insertCSS`.
- Sous owl, `app.getPath("appData")` ne correspond pas à `%APPDATA%` (ADR 0004).

## À faire en premier

1. Pont renderer → main (preload de session + `contextBridge`, canaux `chatgpt-mod:*`, schémas dans `protocol`), puis plugins côté main (`plugin.json` → `main`).
2. Persistance des réglages dans `config.json` via ce pont.
3. Données de la sidebar (`useProjects`, `useChats`) à partir de l'adaptateur existant.
4. Ancres composer et message, avec fixtures de contrat.
5. Bus d'événements typé (équivalent de `ctx.on` dans Cordis, ADR 0003).
