# Orchestrator · Historique du pilote séquentiel

Le [contrat V1](v1/index.md) et les [séquences](sequences.md) remplacent cette première proposition. Le [pilote séquentiel](../../../plugins/orchestrator/test/pilot/entry.tsx) reste accessible dans les tests de régression. L’installation actuelle garde le compositeur natif.

## Parcours historique du pilote local

1. Le scénario de test démarre l’ancien plugin avec un hôte simulé.
2. Ouvrir un chat local existant, sans tour actif, sur un build dont l’adaptateur reconnaît la zone agent. Le bouton **Orchestrator** remplace le compositeur de ce chat. Un profil de repli ou une cible ambiguë laisse la zone native intacte. La [vue React](../session-surfaces.md) revient à son état initial à la sortie du mode.
3. Saisir un objectif ou importer celui du chat. Sélectionner un enfant direct. Si l’enfant est déchargé, cliquer sur **Recharger le sous-agent**. Cette reprise n’envoie aucune consigne. Après confirmation, utiliser **Déléguer**. Le [SDK](../session-control.md) vérifie la filiation avant l’envoi. Sans enfant éligible, la délégation est indisponible. Le pilote ne crée pas de faux enfant et ne transfère pas le travail au parent.
4. Suivre la spécification, le développement, les tests et la revue. Pendant un tour, saisir une précision pour le sous-agent affiché. Le pilote relit la révision du journal avant de cibler le tour exact. Un échec conserve le texte, sans renvoi automatique. La pause masque cette commande. Les corrections suivent les dépendances. Les tentatives et preuves alimentent un journal local versionné. Une interruption en attente reste visible jusqu’à confirmation.

Pour revenir à **Classique** pendant un travail, choisir **Pause** ou **Arrêter**. Sur le même profil, rouvrir le pilote restaure le journal et les décisions en attente. Un rechargement n’envoie aucune consigne.

Le pilote réserve les envois du parent dans le SDK pendant l’activation. Les changements de chat conservent cette réservation. Le retour à Classique la libère. Le pilote conserve la sélection d’un enfant existant. La [création à la demande](../session-control.md) est disponible dans le SDK. Une autre fenêtre ou un autre client peut encore envoyer un tour au parent. Le verrouillage global du parent et la création forcée d’un sous-agent nécessitent une capacité serveur supplémentaire. Les confirmations distantes, la fusion et la production restent hors du pilote local. La qualification du serveur local ne qualifie pas le rendu du dernier build Store.

## Vérifier l’interface et le comportement

- `bun test plugins/orchestrator/test/pilot/pilot.test.ts` exerce le parcours local et les refus. [Le scénario partagé](../../../plugins/orchestrator/test/fixture.ts) démarre le plugin et simule les services publics avec `testCore`.
- [Le scénario de livraison simulée](../../../plugins/orchestrator/test/batch/delivery.test.ts) utilise le même moteur de workflow avec un autre graphe. Il garde la même PR pendant les corrections, invalide les preuves si le commit change, vérifie le retrait puis le renouvellement d’une autorisation de déploiement et termine en état bloqué sur un contrôle de santé en erreur. Il n’effectue aucune action distante.
- `bun run test:visual --only plugin-orchestrator-` compare les quatre captures de la [validation de spécification](../../../tools/visual/references/plugin-orchestrator-approval-light.png) et de la [revue en cours](../../../tools/visual/references/plugin-orchestrator-review-dark.png) dans les deux thèmes. Ce sont des rendus de test du composant React.
- `bun run test:session-live` vérifie séparément le serveur et le cycle de vie d’un sous-agent réel avec un modèle local simulé. La [qualification](../compatibility.md) décrit les limites du profil de bureau.
- Sur la copie isolée `26.1209.22210`, le pilote a délégué une spécification depuis sa vue React. La réponse de l’enfant a ouvert la validation. Après validation, l’arrêt de la deuxième étape a produit un tour enfant `interrupted` sans nouveau tour parent. Le trajet A → B → A a restauré la vue du pilote uniquement sur A. **Classique** a rendu la saisie native. Le modèle simulé n’a effectué ni modification de code ni publication.

## Scénario de référence

Dans une conversation classique A, Arthur active **Orchestrator** et envoie « Ajouter la recherche aux projets ». Un sous-agent prépare la spécification. Arthur la corrige puis l’approuve. Un développeur travaille sur une branche dédiée, un testeur vérifie son résultat et un autre agent relit les changements. Une remarque de revue renvoie le travail au développement. Arthur peut ouvrir B et continuer à discuter normalement. En revenant dans A, il retrouve le travail en cours, les preuves et la prochaine action attendue.

Le pilote réussit si le parent n’a exécuté aucune tâche métier, si chaque résultat est attribuable à un enfant et si une conversation classique ne change jamais de comportement.

## Ce que voit l’utilisateur

Le sélecteur **Classique / Orchestrator** se trouve dans la barre du compositeur. L’activation est explicite et limitée à une conversation déjà identifiée, sans tour en cours. Afficher les capacités manquantes si le mode est indisponible. Conserver l’historique, le brouillon, la navigation et les demandes natives d’autorisation accessibles.

```text
Recherche dans les projets                      Orchestrator ▾   Pause   Arrêter
Spécification ✓    Développement ✓    Tests ✓    Revue ●    PR ○    Fusion ○

Tâche                   Responsable      État                Dernière preuve
Contrat de recherche    Analyste         Validé              Spec v2
Filtre et raccourci     Développeur      Terminé            Commit a8d20cf
Navigation clavier      Testeur          Réussi             12 tests sur 12
Accessibilité           Relecteur        À corriger         1 remarque ouverte

Le focus se perd quand la liste se vide.                    Voir la remarque
[Demander une correction]   [Ouvrir le sous-agent]   [Voir le diff]

Envoyer une précision à l’orchestrateur…                              Envoyer
```

- Le plugin remplace uniquement la zone agent dans A. La chronologie, les tâches, les agents, les dépendances, les erreurs et les preuves sont des composants React du kit. Chaque ligne ouvre l’historique de ses tentatives. Présenter les statuts en texte, avec navigation clavier et focus visible.
- La cible au-delà du pilote prévoit qu’une précision pendant un travail rejoigne sa file. Afficher son destinataire et permettre de l’annuler avant sa prise en compte. Un changement de périmètre invalide les étapes concernées et repasse par la validation de la spécification.
- Dans B, dans un enfant ou à l’accueil, restaurer immédiatement la vue native. La page reçoit l’état du chat affiché. Le suivi des enfants continue en arrière-plan tant que la copie tourne. Deux fenêtres sur A montrent la même exécution.
- Revenir en mode classique pendant un travail demande de le mettre en pause ou de l’arrêter. Indiquer les tâches toujours actives. Une erreur de vue restaure l’affichage natif et affiche un avertissement du cœur. Le routage reste bloqué pour A jusqu’à reprise ou sortie explicite. Aucun brouillon en attente n’est envoyé automatiquement.

## Contrat indispensable avec le cœur

Ce tableau décrit la cible du mode strict. `SessionSurfaces` assure aujourd’hui le remplacement local. `Sessions` et `openAgentJobs` suivent et contrôlent les enfants existants. `Storage` conserve le journal. Le routage et la politique d’exécution globale ne sont pas fournis. Aucun sélecteur, canal ou appel brut à l’app-server dans le plugin.

| Contrat             | Garantie du cœur                                                                                                                              | Preuve exigée                                                                                                                   |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `AgentView`         | Remplacement exclusif et réversible par clé de conversation. Le cœur gère le focus, les conflits de plugins et la restauration                | A → B → A, deux fenêtres, nouveau rendu React, exception et désactivation sans doublon ni perte de brouillon                    |
| `TurnRouter`        | Décision atomique avant départ, parmi envoi natif, prise en charge durable et refus explicite avec conservation du texte                      | Clic, Entrée, nouvel essai, modification, file et raccourci suivent la même décision. Aucun départ natif dans A, un seul dans B |
| `Delegation`        | Créer, retrouver, suivre, préciser et arrêter un véritable sous-agent relié au parent et à la tâche. Publier état, preuves et résultat validé | Un enfant identifié apparaît, son résultat revient au bon travail après rechargement. Un chat auxiliaire sans lien est ignoré   |
| `ExecutionPolicy`   | Le parent peut organiser, déléguer, demander une décision et synthétiser. Toute action métier directe du parent est impossible avant effet    | Tenter une édition, une commande et une action externe depuis le parent produit zéro effet, même sans demande d’approbation     |
| `Jobs` et `Storage` | Journal durable et décisions conditionnelles par révision. Un seul propriétaire d’une tentative                                               | Double clic, double fenêtre, panne après acceptation distante et réponses désordonnées ne créent aucun doublon                  |

### Rendre la délégation obligatoire

Conserver la conversation comme point d’entrée. Le cœur consomme l’envoi **avant** le tour ordinaire, enregistre le travail puis retourne un accusé de réception. Le coordinateur exécute une machine à états locale. Si une synthèse par modèle est nécessaire, utiliser uniquement un contexte sans outil d’exécution. La spécification, le code, les tests et la revue sont confiés à des enfants identifiés. Le coordinateur ne reçoit ni terminal, ni écriture de fichier, ni accès direct aux opérations de livraison.

Une consigne textuelle, `transformPrompt`, l’observation de `PromptSubmitted` ou un gestionnaire `onApproval` ne prouvent pas cette garantie. Certaines actions peuvent partir avant une notification ou sans approbation. Tant qu’un chemin d’envoi échappe au contrôle, que la filiation des agents est ambiguë ou que le build échoue à la [qualification](../compatibility.md), **le mode strict reste indisponible**. Aucun repli automatique vers un tour classique, un faux sous-agent ou une validation silencieuse.

Le pouvoir d’un enfant est limité à son rôle, à sa tâche, au projet autorisé et aux droits déjà accordés. Il ne peut ni déléguer à nouveau par défaut ni augmenter les permissions du parent. Les demandes humaines restent entre les mains de l’utilisateur. Seul un connecteur du cœur autorisé peut effectuer les opérations de livraison approuvées.

## Déroulement d’un travail

Une étape démarre quand ses dépendances et validations sont satisfaites. Le journal conserve son responsable, chaque tentative, le résultat structuré, les preuves et le motif de transition. Une affirmation textuelle de succès ne remplace jamais une preuve attendue.

| Étape                 | Responsable et preuve                                                                                         | Suite ou retour                                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Spécification         | Analyste en lecture seule. Objectif, périmètre, critères vérifiables, risques, tâches et dépendances          | Validation humaine de la version précise. Toute correction produit une nouvelle version                                                |
| Développement         | Un ou plusieurs enfants sur des espaces de travail isolés. Diff et commit par tâche                           | Vérifier les dépendances et intégrer les résultats sur une révision candidate. Conflit transmis à un enfant dédié                      |
| Tests                 | Testeur distinct sur la révision candidate. Commandes du projet, codes de sortie, résultats et artefacts      | Échec vers le développeur avec reproduction. Tests impossibles ou manquants bloquent la suite                                          |
| Revue                 | Relecteur distinct de l’auteur. Constats classés, critères couverts et révision relue                         | Remarque bloquante vers développement puis tests et nouvelle revue. Aucune auto-validation                                             |
| PR et revue distante  | Connecteur autorisé. Lien de PR, branche cible, révision, contrôles et discussions                            | Une demande de changement relance la boucle sur la même PR. Un nouveau commit invalide les preuves attachées à l’ancien                |
| Fusion                | Accord sur le dépôt, la cible et la révision courante, contrôles requis verts et discussions résolues         | Relire l’état distant juste avant fusion. En cas de changement, suspendre et requalifier. Enregistrer le commit réellement fusionné    |
| Livraison facultative | Connecteur du projet. Environnement, artefact issu du commit fusionné, accord, exécution et contrôle de santé | Échec vers incident avec lien et procédure de retour arrière. Une livraison incertaine exige vérification avant toute nouvelle demande |

### Paramètres du projet

Le profil choisi dans Mods fixe le terme du parcours, les contrôles attendus, la branche cible, les rôles, le parallélisme et les limites. Au démarrage, figer sa révision. Une configuration lue dans un dépôt est une proposition à confirmer. Elle ne confère aucune autorisation.

| Profil proposé         | Fin normale                                              | Opérations interdites par défaut     |
| ---------------------- | -------------------------------------------------------- | ------------------------------------ |
| Local, valeur initiale | Diff testé et relu, remis à l’utilisateur                | Publication, fusion et déploiement   |
| Équipe                 | PR ouverte, revue et contrôles suivis jusqu’à validation | Fusion et déploiement                |
| Intégration            | Fusion confirmée sur la cible autorisée                  | Production                           |
| Livraison              | Déploiement confirmé et contrôle de santé réussi         | Tout autre environnement ou artefact |

Pour le pilote, une intervention humaine distincte est nécessaire pour publier, fusionner et déployer. Chaque confirmation porte sur une action, sa cible et une révision. Un accord devient caduc si l’un de ces éléments change. Une remarque reçue après fusion ouvre une tâche corrective liée, avec nouvelle branche et nouvelle PR. Elle bloque une livraison encore en attente. Aucun retour arrière automatique en production.

## Cohérence, interruption et reprise

- Clé de conversation stable incluant profil, hôte, projet et chat. Une seule exécution active par clé. Le chat affiché et `origin: "auxiliary"` ne suffisent jamais à attribuer un résultat. Le cœur rapproche `runId`, `taskId`, `attempt`, identifiant d’enfant, tour et révision. Un événement inconnu, tardif ou déjà traité ne fait pas avancer le travail.
- États du travail proposés — `queued`, `running`, `waitingForUser`, `paused`, `blocked`, `cancelling`, `cancelled`, `failed` et `completed`. L’étape est un champ séparé. Le passage à `completed` exige les preuves du profil choisi. Toute transition vérifie la révision précédente et ajoute un événement dans la même transaction.
- Deux tâches parallèles au maximum et trois boucles de correction par étape par défaut pour le pilote. Limites de temps et de coût définies avant lancement selon les compteurs disponibles. Dépassement ou compteur requis indisponible suspend le travail et présente les choix à l’utilisateur. Une tâche bloquée ne lance pas ses dépendants.
- **Pause** arrête les nouveaux départs et conserve les résultats en vol. **Arrêter** annule la file et demande l’arrêt aux enfants. Rester en `cancelling` tant qu’une interruption n’est pas confirmée. Afficher les effets irréversibles déjà produits. **Reprendre** relit les droits, la version du projet et l’état des enfants avant toute action.
- Chaque demande externe dispose d’une clé stable par travail, étape, tâche et tentative. Après un incident, rechercher l’enfant, la PR ou la livraison correspondant à l’intention persistée. Si le résultat demeure inconnu, passer en `blocked`. Une nouvelle tentative explicite crée une nouvelle clé. Les résultats d’une ancienne tentative restent consultables sans modifier la tentative courante.
- Conserver les références des preuves et un journal minimal. Les prompts, secrets et contenus privés restent hors des rapports de compatibilité. Une précision destinée à un enfant ne transmet que le contexte autorisé de sa tâche.

## Parcours d’acceptation du pilote

1. **Faisabilité réelle.** Dans deux conversations jetables, activer A seulement. Vérifier un seul enfant pour un envoi, zéro action directe du parent et un tour natif dans B. Refaire le test avec une capacité supprimée. Le sélecteur explique alors le blocage.
2. **Parcours local déterministe.** Avec `testCore` et des enfants simulés, faire refuser une première spécification, échouer les tests puis remonter une remarque de revue. Prouver que chaque correction repasse les contrôles sur le bon commit et que le profil local termine sans appel externe.
3. **Reprise.** Simuler la fermeture après création d’un enfant et avant réception de son identifiant. Reprendre dans deux fenêtres, livrer deux fois le même résultat et un résultat tardif, puis annuler. Vérifier les compteurs de départs et l’absence de tâche orpheline non signalée.
4. **Livraison simulée.** Ouvrir une seule PR, injecter une demande de changement, modifier la tête après l’accord de fusion puis retirer le droit de déploiement. Constater les blocages, renouveler les autorisations dans le simulateur et injecter une panne du contrôle de santé. Aucun appel vers un véritable dépôt ou environnement.
5. **Interface.** Capturer et tester en clair et sombre le suivi, une erreur, une attente d’accord, une boucle, la reprise et la restauration native. Répéter par clavier, avec fenêtre masquée puis restaurée et lors du basculement A → B → A.

La première livraison s’arrête au parcours local. Les opérations distantes restent simulées jusqu’à validation séparée des connecteurs et des droits du projet.
