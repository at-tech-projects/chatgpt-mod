# 0009 — React fourni par l'hôte, jamais celui de Codex

- Statut : accepté ; amendé par [0016](0016-composants-codex-reutilises.md) : le React de Codex est atteignable sans patch et l'adaptateur s'en sert pour rendre des composants de Codex, jamais ceux des plugins
- Date : 2026-12-10

## Contexte

Les plugins montent des composants React. Codex a son propre React dans son bundle, sans export. L'ADR 0004 a fait de `react`, `react/jsx-runtime`, `@chatgpt-mod/sdk` et `@chatgpt-mod/ui` des modules partagés de l'hôte renderer.

## Constat (build du 2026-12-10)

| Fichier                                                                      | Taille                                                                             |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `renderer-host.js` (Effect, React, React DOM, runtime, SDK, kit, adaptateur) | 1,97 Mo (1,87 Mo avant le kit complet : le kit et sa feuille pèsent environ 95 Ko) |
| `plugins/design-preview/renderer.js` (galerie complète)                      | 46 Ko                                                                              |
| `plugins/project-filter/renderer.js`                                         | 8,5 Ko                                                                             |

Un plugin qui embarquerait React DOM ajouterait environ 190 Ko minifiés, et surtout une seconde instance : ses composants ne pourraient pas être rendus par les racines React de l'adaptateur (hooks invalides), ni partager le contexte des services.

## Décision

- Tous les composants de plugins d’une page utilisent la même instance de React, fournie par l’hôte. L'adaptateur crée une racine (`createRoot`) par composant monté ; les plugins n'importent jamais `react-dom` (lint).
- `@chatgpt-mod/ui` est un module partagé : une seule feuille de styles, un seul magasin de toasts, une seule version du kit par page.
- Lors de cette décision, le React interne semblait inaccessible. L’[ADR 0016](0016-composants-codex-reutilises.md) décrit comment l’adaptateur l’a ensuite retrouvé pour rendre des composants natifs isolés.

## Conséquences

- Le kit peut utiliser React 19 (`<style precedence>`, `use`, `ref` en prop) indépendamment de la version de Codex.
- Les composants du kit et ceux de Codex ne partagent ni contexte ni événements React ; le kit ne compte que sur le DOM et les variables CSS (ADR 0007, 0008).
- Mettre à jour React ou le kit se fait dans l'hôte, pour tous les plugins à la fois ; changer `SHARED_MODULES` reste un changement de protocole.
