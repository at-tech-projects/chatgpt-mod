# 0007 — Thème du kit UI : jetons sémantiques et profils de thème par build

- Statut : accepté (vérifié en direct sur Codex 26.1201.41126, thèmes clair et sombre)
- Date : 2026-12-10

## Contexte

`@chatgpt-mod/ui` doit avoir l'air natif dans Codex sans dépendre de son build (ADR 0006). Codex expose un design system complet en variables CSS (environ 2 970, recherche dans `docs/research/ui-kit`), recalculées à l'exécution selon le thème, l'accent, le préréglage d'apparence et la taille de police. Les noms de ces variables sont un détail du build : ils peuvent changer à la prochaine version, comme les classes générées.

## Décision

1. **Le kit ne lit que ses propres variables**, `--cgm-<nom>` : 322 jetons sémantiques définis dans `packages/ui/src/theme` (couleurs de texte, surfaces, bordures, remplissages, contrôles, 8 couleurs d'intention × 4 variantes, typographie, tailles de contrôles, rayons, ombres, mouvement). Les composants y accèdent par `var(--cgm-…)` ; un test de contrat vérifie que la feuille du kit ne référence aucun jeton inconnu.
2. **Valeurs par défaut** : chaque jeton a une valeur claire/sombre (`light-dark()`) mesurée sur Codex 26.1201, déclarée dans `@layer cgm-defaults`. Le kit s'affiche donc correctement sans profil (tests, hôte inconnu).
3. **Profil de thème par build dans l'adaptateur**. Les associations de jetons aux variables ou expressions Codex (par exemple `--cgm-text → --color-text`) vivent dans [le profil 26.1201](../../packages/codex-adapter/src/profiles/26-1201/theme.ts). [Le profil 26.1209](../../packages/codex-adapter/src/profiles/26-1209/theme.ts) hérite de ces associations et ajoute ses surcharges CSS. `selectProfile` choisit le profil d'après la version de l'application. Une version inconnue reçoit le profil historique 26.1201, sans les surcharges de 26.1209. Le moteur générique dans [`src/theme`](../../packages/codex-adapter/src/theme) installe la feuille du profil sélectionné hors couche. Chaque variable Codex absente laisse place au défaut du kit et l'adaptateur signale les variables manquantes.
4. **Résolution au bon endroit** : déclarer la correspondance aussi sur `[data-theme]` et sur les hôtes d'ancres fait résoudre les variables Codex dans le contexte où le plugin est monté (la barre latérale surcharge `--color-text` quand le fond d'écran teinte la sidebar).
5. **Nouvelle arête** `codex-adapter → ui` (`.oxlintrc.json`, `package.json`). Le moteur importe la liste des jetons et leurs défauts. Un test vérifie la couverture du profil.

## Conséquences

- Thème clair/sombre, accent, préréglages d'apparence et échelle de police sont suivis sans code : ce sont les variables Codex qui changent.
- Pour un nouveau build, les correspondances et les surcharges propres au thème se déclarent dans `src/profiles/<build>/theme.ts`. La [table des jetons](../research/ui-kit/tokens.md) sert de référence pour les mesures.
- Ajouter un jeton au kit demande de l'ajouter au profil (le test de l'adaptateur échoue sinon).
- Les valeurs par défaut reflètent le préréglage mesuré ; elles ne servent qu'en l'absence de profil ou de variable.

## Alternatives écartées

- **Lire directement `--color-*` dans le kit** (état initial) : le kit dépendrait des noms du build, contre l'ADR 0006.
- **Classes générées fournies par l'adaptateur** (réutiliser `.Button-bP61lc`) : changent à chaque build, imposent la structure DOM interne de Codex et ses états `data-*`.
- **Copier les valeurs mesurées** sans correspondance : figerait un thème et ignorerait les préréglages et l'accent de l'utilisateur.
