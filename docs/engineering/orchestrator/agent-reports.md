# Rapports des agents et approbation de la spécification

Le [traitement des rapports](../../../plugins/orchestrator/src/progress/reports.ts) lit le dernier message public du tour de l’enfant. `prompt(run, task, guarded)` donne les consignes et les choix confirmés. `outcome(run, task, assignee, turn, saved?)` produit les actions du workflow. Un message privé, une discussion ou une consigne envoyée en cours de travail ne vaut pas décision.

## Suspendre une mission

Chaque rôle peut rendre un seul de ces objets JSON à la place du livrable.

| Réponse de l’enfant                                                                                   | Action                                                                |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `{"status":"needs_input","question":"Restaurer le texte au démarrage ?"}`                             | `ask` avec `scopeChange: false`                                       |
| `{"status":"scope_change","question":"Inclure la synchronisation ?","context":"Plusieurs appareils"}` | `ask` avec `scopeChange: true`                                        |
| `{"status":"blocked","reason":"Dépôt inaccessible"}`                                                  | `fail` avec le motif dans `result.error`, sans correction automatique |

Les deux questions acceptent un contexte facultatif. Le résultat de `ask` contient `turnId`, `question`, `context` (chaîne vide par défaut) et `scopeChange`. L’action reprend `taskId`, `attempt` et `assignee` de la mission. Un statut inconnu, une question vide ou un statut mélangé à une demande de commit produit un échec. Aucun de ces cas ne fournit de preuve.

Le [lecteur des demandes](../../../plugins/orchestrator/src/progress/clarifications.ts) reconnaît aussi les questions en prose, y compris « Ticket incomplet. Faut-il restaurer le texte après redémarrage ? ». Il conserve alors le message entier. La ponctuation interrogative et quelques formulations explicites comme « à confirmer » servent d’indices. Cette heuristique peut suspendre une citation interrogative ou manquer une incertitude implicite. Utiliser les statuts JSON pour lever l’ambiguïté. Les spécialistes peuvent rendre une contribution en prose.

Un rapport peut être précédé d’une phrase, comme le fait Sonnet, par exemple « Le commit a été refusé par les permissions Git, donc HEAD n’a pas changé. » suivi de l’objet JSON. Le lecteur retient alors l’objet qui termine le message, seul ou dans un bloc de code. Si la phrase exprime un doute, le message reste une question. Un texte placé après l’objet empêche de le lire. Les [tests du rapport final](../../../plugins/orchestrator/test/progress/trailing-report.test.ts) couvrent ces cas.

Le prompt associe chaque réponse explicite `answer.answer` à la demande du même cycle, de la même tâche, tentative et attribution. Les choix sont transmis dans l’ordre des réponses à tous les rôles du ticket. Les questions sans réponse, les échanges de discussion et les cycles archivés sont exclus. Le rejeu utilise uniquement les événements de la mission courante.

## Fixture pour les nouvelles missions

Avec `run.structured === true`, fournir au simulateur le message suivant pour la tâche `spec`, avec ou sans spécialistes.

```ts
const spec = JSON.stringify({
  objective: "Restaurer le texte",
  scope: "Éditeur local",
  criteria: ["Le texte revient au démarrage"],
  tasks: ["Sauvegarder le texte"],
  risks: [],
  openQuestions: [],
})
```

Les six champs sont obligatoires et tout champ supplémentaire est refusé. Les textes doivent être non vides et sans espaces au début ou à la fin. Les critères et les tâches comptent au moins une entrée chacun. Un tableau de risques vide indique qu’aucun risque n’a été signalé. Toute question ouverte ou incertitude manifeste dans une rubrique suspend la proposition. Une seule action `ask` regroupe ces points. Une structure invalide produit `fail`.

La réussite conserve `revision` (par exemple `v2` pour la deuxième tentative), `turnId`, le texte de lecture `evidence`, l’objet décodé `specification` et, pour une synthèse, les identifiants, versions et tentatives des contributions dans `inputs`. Pour obtenir une fixture de résultat, passer le message à `outcome` et prendre le résultat de l’action `succeed`. Cela garde le texte affiché cohérent avec l’objet.

La [fonction pure de contrôle](../../../plugins/orchestrator/src/progress/specification.ts) est commune aux approbations manuelle et automatique.

```ts
isCompleteSpecification(result: Schema.Json, structured: boolean | undefined): boolean
```

Appeler `isCompleteSpecification(task.result, run.structured)`. Elle contrôle la structure, les questions et la concordance du texte présenté. Pour les anciennes missions (champ absent ou faux), le livrable reste une contribution textuelle sans nouveau champ. Une question manifeste reste exclue de l’approbation. La fonction ne vérifie ni la pertinence métier, ni l’identité du tour, ni les conditions d’approbation. Le contrôleur doit encore vérifier la version courante, les preuves et la politique applicable.

## Développement, tests et revue

`requestedPaths(turn)` intervient avant le verdict. Il lit les mêmes signaux et refuse une demande ambiguë. La liste `commitPaths` doit contenir de 1 à 32 chemins non vides et accompagner une révision nulle et un rapport de développement. Le [gestionnaire des missions](../../../plugins/orchestrator/src/agent/jobs.ts) contrôle la correspondance exacte des chemins et le reçu. Une correction doit produire une nouvelle révision.

Les tests et la revue doivent viser la révision du développement. Pour les tests, le dernier appel correspondant à la commande dans ce tour doit attester le code de sortie et un état compatible. Seul un échec de tests attesté ou une revue négative sur la bonne révision demande une correction automatique. Un verdict positif conserve les deux actions `succeed` et `prove`.

Les [tests ciblés](../../../plugins/orchestrator/test/progress/agent-reports.test.ts) utilisent des tours en mémoire et les transitions du SDK. Ils couvrent les rôles, le rejeu, la séparation entre tickets et les contrôles de livraison. Ils ne lancent ni application ni commande Git réelle.
