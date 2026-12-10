# Spec — UI kit et preview (à compléter)

> **À compléter par l'agent « UI kit ».** Ce document fixe le cadre et l'état de départ.

Paquets : `packages/ui` (public) et `apps/preview` (plugin). Règle : [ADR 0006](../adr/0006-regle-d-or.md).

## État au 2026-12-10

- `colorTokens` et `cssVar` : variables CSS du renderer Codex (`--color-text`, `--color-text-secondary`, `--color-text-tertiary`, `--color-surface`, `--color-surface-elevated`, `--color-border`, `--color-ring`).
- `Button` (provisoire, tons `primary`/`secondary`/`ghost`), `SearchField` (Échap efface, raccourci de focus), `useShortcut`.
- `apps/preview` : plugin `design-preview` monté sur `Anchors.App.Overlay`, ouvert par Ctrl+Alt+Maj+D, qui affiche `Gallery` (boutons et jetons). Vérifié en direct.
- Tests : Testing Library + user-event + Happy DOM (`packages/ui/test`, `apps/preview/test`).

## Matériau connu (inventaire du build 26.1201.41126)

- 2 972 propriétés CSS personnalisées dans les CSS du renderer (`--color-surface`, `--color-background-composer-primary`, `--color-background-user-message`, `--color-token-*`…).
- Boutons `Button-*` pilotés par `data-color`, `data-variant`, `data-size`, `data-icon-size`, `data-uniform`, `data-pill`.
- 25 polices woff2 dans `webview.asar/assets`.
- Inventaire complet et extraction en lecture seule : `C:\Users\arthur\Documents\Codex\2026-12-10\est-il\work\extracted\INVENTORY.md`.

## À décider et à faire

- Comment reproduire le design system sans connaître le build dans `ui` : composants restylés à partir des seules variables CSS (stables), ou classes fournies par l'adaptateur via un service de thème. Les noms de classes générés (`Button-bP61lc`) ne doivent pas apparaître dans `ui`.
- Catalogue de composants (boutons, champs, menus, listes, onglets, boîtes de dialogue, sections de Paramètres) et leurs props.
- Thème clair/sombre (`--color-*` suivent déjà le thème de l'app), icônes, typographie.
- Preview : overlay actuel ou fenêtre séparée (demande un pont main, ADR 0004) ; captures de référence dans `docs/assets`.
- Tests visuels éventuels via `bun run devtools shot`.
