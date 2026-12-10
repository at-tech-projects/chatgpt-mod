# 0007 — Thème du kit UI : jetons sémantiques et profils de thème par build

- Statut : accepté (vérifié en direct sur Codex 26.1201.41126, thèmes clair et sombre)
- Date : 2026-12-10

## Contexte

`@chatgpt-mod/ui` doit avoir l'air natif dans Codex sans dépendre de son build (ADR 0006). Codex expose un design system complet en variables CSS (environ 2 970, recherche dans `docs/research/ui-kit`), recalculées à l'exécution selon le thème, l'accent, le préréglage d'apparence et la taille de police. Les noms de ces variables sont un détail du build : ils peuvent changer à la prochaine version, comme les classes générées.

## Décision

1. **Le kit ne lit que ses propres variables**, `--cgm-<nom>` : 320 jetons sémantiques définis dans `packages/ui/src/theme` (couleurs de texte, surfaces, bordures, remplissages, contrôles, 8 couleurs d'intention × 4 variantes, typographie, tailles de contrôles, rayons, ombres, mouvement). Les composants y accèdent par `var(--cgm-…)` ; un test de contrat vérifie que la feuille du kit ne référence aucun jeton inconnu.
2. **Valeurs par défaut** : chaque jeton a une valeur claire/sombre (`light-dark()`) mesurée sur Codex 26.1201, déclarée dans `@layer cgm-defaults`. Le kit s'affiche donc correctement sans profil (tests, hôte inconnu).
3. **Profil de thème par build dans l'adaptateur** : `packages/codex-adapter/src/theme` associe chaque jeton à une variable ou une expression Codex (`--cgm-text → --color-text`, `--cgm-primary-soft-bg → --color-background-accent-soft-alpha`…) et installe une feuille hors couche, `:where(:root, [data-theme], [data-chatgpt-mod-anchor]) { --cgm-x: var(--codex-y, <défaut du kit>) }`. Elle gagne sur les défauts, et une variable Codex disparue retombe sur le défaut du kit ; l'adaptateur journalise les variables absentes. Le profil est choisi d'après `app.getVersion()`, le plus récent sert de repli.
4. **Résolution au bon endroit** : déclarer la correspondance aussi sur `[data-theme]` et sur les hôtes d'ancres fait résoudre les variables Codex dans le contexte où le plugin est monté (la barre latérale surcharge `--color-text` quand le fond d'écran teinte la sidebar).
5. **Nouvelle arête** `codex-adapter → ui` (`.oxlintrc.json`, `package.json`) : le profil importe la liste des jetons et leurs défauts, et un test vérifie qu'il les couvre tous.

## Conséquences

- Thème clair/sombre, accent, préréglages d'apparence et échelle de police sont suivis sans code : ce sont les variables Codex qui changent.
- Une nouvelle version de Codex se traite dans un seul fichier de profil ; `docs/research/ui-kit/tokens.md` donne la table à revérifier.
- Ajouter un jeton au kit demande de l'ajouter au profil (le test de l'adaptateur échoue sinon).
- Les valeurs par défaut reflètent le préréglage mesuré ; elles ne servent qu'en l'absence de profil ou de variable.

## Alternatives écartées

- **Lire directement `--color-*` dans le kit** (état initial) : le kit dépendrait des noms du build, contre l'ADR 0006.
- **Classes générées fournies par l'adaptateur** (réutiliser `.Button-bP61lc`) : changent à chaque build, imposent la structure DOM interne de Codex et ses états `data-*`.
- **Copier les valeurs mesurées** sans correspondance : figerait un thème et ignorerait les préréglages et l'accent de l'utilisateur.
