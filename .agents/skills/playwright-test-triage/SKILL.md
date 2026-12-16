---
name: playwright-test-triage
description: Diagnostiquer un test Playwright du dépôt en échec ou instable (projets `components` et `desktop`), relire une capture qui diffère, mettre à jour des références après un changement voulu, ou retrouver une copie jetable restée ouverte.
---

# Diagnostiquer un test Playwright

Les messages d’erreur de la copie réelle et leur correction sont dans la table « Erreurs » de [desktop-testing.md](../../../docs/specs/desktop-testing.md#erreurs). Ceux des tests de composants sont dans le tableau de `openScene` et la section « Limites » de [playwright-components.md](../../../docs/specs/playwright-components.md). Les sorties sont sous `tools/playwright/.output/`, ignoré par Git.

## 1. Reproduire au plus près

Relancer le seul fichier en cause, avec le projet et le chemin du fichier.

- `bunx --bun playwright test --project=components <fichier>`.
- `bun run build && bunx --bun playwright test --project=desktop <fichier>` pour la copie réelle.
- Ajouter `--repeat-each=5` pour un échec intermittent.

## 2. Lire les preuves

- Rapport HTML avec `bunx --bun playwright show-report tools/playwright/.output/report`, trace avec `bunx --bun playwright show-trace <trace.zip>`. La trace montre le DOM et l’image de la fenêtre à chaque étape.
- Sur la copie réelle, chaque fichier a sa trace complète sous `traces/` et les journaux de son run sous `logs/<nom>/` (`launch.log`, `loader.log`). Le `<nom>` reprend le chemin du fichier depuis la racine, sans `.desktop.pw.ts`. Les annotations `desktop run`, `onboarding` et `trace` du test donnent l’identifiant du run, un build sans profil exact et une trace non écrite.
- Une capture qui diffère se juge sur l’image attendue, l’image obtenue et la différence, dans l’onglet de la capture ou sous `tools/playwright/.output/results/`. Ouvrir les trois images avant de conclure.
- Quand le diff de la branche touche le code du produit, vérifier si une capture montre la vue modifiée et lancer aussi les tests `bun test` du plugin. Un test Playwright qui passe ne couvre que ce que ses scènes affichent.

## 3. Classer la cause

Chaque échec relève de l’une de ces causes. La nommer avec sa preuve.

- **Régression du produit.** Le comportement ou le rendu a changé sans intention. Corriger le code.
- **Changement voulu.** Le rendu a changé exprès. Mettre à jour la référence (section 4).
- **Fragilité du test.** Attente fixe, règle du modèle écrite d’après le rang d’une requête, `waitFor` sans `since` qui répond avec une requête plus ancienne, infobulle restée sous le pointeur, état partagé entre les tests d’un fichier desktop. Corriger le test.
- **Environnement.** `dist/` périmé (`host without locate`, relancer `bun run build`), copie non installée pour le build (`bun run codex-mod install`), port 4174 tenu par un autre programme ou par le serveur de scènes d’un autre checkout, build sans profil exact ou sans référence pour son profil. Le navigateur fait l’objet du point suivant.
- **Navigateur des scènes.** `Executable doesn't exist` ou des écarts d’antialiasing sur toute une capture signalent que `bun run tools/visual/src/main.ts browser` ne renvoie pas le Chromium de référence. Un worktree neuf ne l’a jamais, car `tools/visual/.output/` est ignoré par Git. Pointer `CHATGPT_MOD_BROWSER` vers l’exécutable d’un autre checkout, ou installer la référence avec la commande de [fidelity.md](../../../docs/specs/fidelity.md#références-macos). Sous macOS, le Chromium installé par `playwright install` rend avec un autre lissage et produit de faux écarts.

## 4. Mettre à jour des références

Seulement pour un changement voulu, et après avoir vu l’image obtenue.

- Restreindre la mise à jour au fichier concerné, par exemple `bunx --bun playwright test --project=components <fichier> --update-snapshots`. `bun run playwright:update` réécrit toutes les références qui diffèrent, ce qui peut emporter des changements non voulus.
- Les références sont propres à chaque plateforme, et à chaque profil de build pour la copie réelle. Un Mac ne produit pas les références Linux, que la CI publie dans l’artefact `playwright-references-Linux`.
- Une scène de plugin a aussi une référence dans la régression visuelle. La mettre à jour avec `bun run visual:update --only plugin-<dossier>-<nom>` quand la même vue a changé.
- Relire chaque image réécrite avec `git diff --stat` et en l’ouvrant, puis la committer avec le changement qui la justifie.

## 5. Copie jetable restée ouverte

`bun run codex-mod status` liste les copies ouvertes avec leur champ `run`. `bun run codex-mod stop --run <id>` arrête ce run seul et supprime son profil, même quand d’autres copies restent ouvertes. `stop` sans option ferme toutes les copies, dont la copie de travail de l’utilisateur. `prune` ne sert qu’une fois toutes les copies arrêtées.

## Fin

Le diagnostic est fini quand toutes ces conditions sont vraies.

- La cause est nommée avec sa preuve.
- La correction ou la référence relue est commitée, ou la cause tient à l’environnement et la correction de cet environnement est indiquée.
- Le fichier passe avec `--repeat-each=3`.
- Un changement visible dont l’intention reste inconnue est signalé à l’utilisateur avec ses effets, sans correction ni mise à jour de référence.
