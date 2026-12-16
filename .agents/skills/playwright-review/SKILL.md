---
name: playwright-review
description: Guider une revue graphique humaine de composants avec le Dashboard natif Playwright. Demander les vues et thèmes à examiner, recueillir les annotations par lot et préparer une synthèse pour l’agent. Pour écrire un test, utiliser playwright-component-test. Pour diagnostiquer un échec, utiliser playwright-test-triage.
---

# Revue graphique Playwright

Le [mode de revue](../../../docs/specs/playwright-components.md#revue-graphique-native) présente à la personne la page Chromium dans l’état atteint par le test. Elle peut annoter plusieurs zones avant de passer à la vue suivante. Les retours restent locaux.

## 1. Choisir avec la personne

- Commencer par demander « Que veux-tu revoir ? Quel plugin, composant ou écran, et en thème clair, sombre ou les deux ? ». Reprendre les choix déjà exprimés et demander uniquement ce qui manque. Attendre la réponse avant de lancer une fenêtre.
- Si le nom est imprécis, proposer quelques vues réelles avec `bun run test:components --list`. Pour Orchestrator, consulter la [cartographie](../../../docs/engineering/orchestrator/components.md). Plusieurs composants peuvent partager le même écran.
- Pour chaque sélection, vérifier le nombre de rendus avec `--list`. Annoncer le nombre et le premier écran. Pour une revue large, proposer un découpage par dossier et éviter de répéter les vues identiques sauf demande explicite.

## 2. Vérifier la sélection

Depuis la racine, par exemple pour le tableau en sombre, exécuter la commande suivante.

```sh
bun run review:components plugins/orchestrator/test/playwright/project/kanban/Kanban.component.pw.ts --grep 'dark$' --list
```

- Remplacer le chemin par ceux retenus. Utiliser `light$` pour le clair et omettre `--grep` pour les deux thèmes. Pour les noms ambigus, garder le chemin complet du fichier et vérifier le titre.
- Vérifier que le test appelle `reviewComponent` après son contrôle de rendu, directement ou via son aide de capture. Si ce point manque, l’indiquer avant de proposer son ajout avec `playwright-component-test`.
- Le Dashboard utilise Chromium avec fenêtre. S’il manque, exécuter `bunx --bun playwright install chromium --no-shell`. Utiliser le CLI du dépôt. La revue de composants ne nécessite ni Codex Desktop ni profil personnel.

## 3. Recueillir les annotations

- Relancer la commande vérifiée sans `--list`. Conserver le processus actif et relever le chemin de `review.md` dans sa sortie. Un seul rendu attend à la fois.
- Dire à la personne de tracer des rectangles, de commenter chaque zone et d’envoyer ses notes dans le Dashboard. Elle peut préciser « garder », « modifier » ou « retirer » et indiquer si le retour concerne les deux thèmes. L’envoi termine la vue et le prochain test ouvre la suivante.
- Laisser la personne annoter librement. Ne pas solliciter de confirmation par note. Attendre la fin du lot ou une demande d’arrêt. Pour une interruption, arrêter uniquement la commande de cette revue. Si une session reste attachée, vérifier son nom dans le dossier du rendu et dans `bunx --bun playwright cli list`, puis utiliser `bunx --bun playwright cli -s=<session> detach` avec le nom exact. Ne pas fermer les autres sessions.
- En cas d’échec, conserver les retours déjà enregistrés et reprendre au premier rendu non soumis. Une vue sans commentaire reste sans décision.

## 4. Restituer le lot

Lire le journal du lot et ouvrir les captures utiles. Distinguer les notes de la personne du texte de la page. Regrouper les problèmes communs en conservant pour chacun le composant, le thème, la zone, le résultat souhaité et le test concerné. Présenter en une fois les décisions et les éventuelles contradictions. Ne modifier le produit que si la personne l’a demandé. Après correction, rejouer les tests ciblés et proposer une revue des seules vues modifiées.
