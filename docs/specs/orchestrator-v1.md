# Orchestrator V1 · Contrat de réalisation

Décisions du 12 décembre 2026 après revue des [trois vues](orchestrator-multi-ticket.md). Ce contrat prime sur le pilote séquentiel. Les écrans visés et la validation de chaque capacité restent distincts. Aucune opération GitHub réelle, fusion ou mise en production ne fait partie des essais.

Voir les [sept diagrammes de séquence et la liste des outils](orchestrator-sequences.md) et [l’ADR 0027](../adr/0027-projets-et-worktrees.md).

## Utiliser le suivi

1. Construire le dépôt avec `bun run build` et installer avec `bun run codex-mod add orchestrator` ou `codex-mod add orchestrator` si la CLI est installée. Charger la nouvelle version du loader et recharger la copie moddée.
2. Ouvrir une conversation existante et cliquer sur **Orchestrator**. Le chat reste disponible à gauche. **Ouvrir le suivi** affiche tous les tickets dans un onglet. Si les onglets sont indisponibles, le framework essaie un panneau latéral.
3. Dans les paramètres d’Orchestrator, choisir le projet, sa source et la limite de tâches simultanées, de 1 à 12, avec 3 par défaut. **Enregistrer** applique la nouvelle configuration. Changer de source ne migre aucun ticket.
4. Utiliser **Ajouter** pour créer un ticket, retrouver un ticket ou sélectionner un lot. GitHub utilise `gh` authentifié et demande le nom `propriétaire/dépôt`. Les boutons de création et de modification GitHub écrivent sur le dépôt indiqué. Une erreur de confirmation exige de vérifier la source avant toute nouvelle saisie.
5. Dans la session encadrée, cliquer sur **Lancer** pour un ticket ou un lot. Si le dépôt n’est pas encore autorisé pour le projet, vérifier son chemin dans la fenêtre native et confirmer. Une seule confirmation couvre le lot. Le lancement se poursuit sans actualisation. Annuler conserve les tickets sans les lancer.

## Périmètre vérifié

Le [contrôle local](parent-hooks.md) est une option expérimentale du profil Windows `26.1209.22210`. Depuis un chat ordinaire au repos, choisir **Session distincte avec contrôle local** puis **Créer la session encadrée**. Pour la retrouver après redémarrage, utiliser **Reprendre la dernière session** depuis le chat d’origine avant toute ouverture directe. Le parcours des outils a été exercé avec les deux CLI sur des profils jetables et des réponses programmées. Les tests d’interface utilisent le simulateur et une [recette Desktop avec des modèles réels](orchestrator-corrections.md). Dans cette recette, deux tickets ont avancé en parallèle, puis un autre cycle a atteint la revue avec quatre spécialistes et huit enfants dans une même session.

Lors du premier essai avec le serveur officiel, le build Desktop 26.1209.22210 de la copie de test a permis de créer trois tickets SQLite, de retrouver les tickets après redémarrage, d’ouvrir les deux vues et de vérifier le refus de création protégée. Le chat garde ses permissions habituelles, y compris sa capacité à envoyer des messages. Le refus concerne les exécutions du plugin. Voir le [guide utilisateur](../../plugins/orchestrator/docs/index.md).

Le [simulateur hors ligne du SDK](testing-plugins.md) permet de qualifier le cycle de vie sur un hôte fictif capable de créer un parent protégé et des enfants directs. Ce contrat hypothétique est testé séparément du comportement officiel. Voir les [preuves attendues et les limites](orchestrator-testing.md).

Les deux CLI réels testés (`0.175.0` et `0.177.1`) acceptent l’affectation d’un dossier temporaire à un enfant déjà créé. Le [test de session](session-control.md) vérifie que le deuxième enfant conserve sa filiation et reçoit seul l’objectif. Il utilise un tour de coordination avec une réponse de modèle programmée. Orchestrator bloque ce procédé en mode strict. Le dossier de travail ne borne pas les droits d’accès du processus.

Les tests d’intégration locaux exercent SQLite et Markdown. La suite standard utilise des doubles pour les mutations GitHub et le cycle Git. Les références visuelles, dont l’exécution bloquée et le contrôle local en clair et en sombre, utilisent le thème figé 26.1201.41126, des données de démonstration et les composants React livrés. Les quatre captures du pilote initial restent réservées aux tests. Les tests de sessions du CLI s’exécutent avec un modèle local simulé.

## Choix actés

- Un projet choisit son tracker dans les paramètres du plugin. SQLite local par défaut, Markdown local et GitHub Issues sont prévus dès la première version. Une source fait foi pour le contenu d’un ticket à un instant donné. Le journal de suivi est local quel que soit le choix.
- Conserver le chat existant si sa protection est insuffisante. Proposer une session protégée distincte sur action explicite. Tant que les restrictions effectives du parent ne sont pas prouvées, l’exécution est bloquée. Le suivi, la préparation des tickets et les brouillons restent utilisables. Aucune rétrogradation automatique vers un tour libre.
- Une conversation centrale, un inspecteur facultatif à droite et un onglet de suivi utilisent un seul état par conversation. Conserver navigation, historique, saisie et composants natifs de Codex. Menus opaques sans retrait. Ne pas réintroduire de grand formulaire à la place du compositeur.
- Le framework est responsable des capacités réutilisables, des droits, du stockage, des versions et de la corrélation des événements. Le plugin compose ces capacités. Il définit les phases métier, les libellés, les priorités, les boucles et les synthèses. Aucune dépendance du cœur au plugin.

## Cycle d’un ticket

Le bouton Ajouter permet la saisie d’un titre et d’une description ou la sélection de tickets existants. Un ticket contient un identifiant stable dans sa source, un titre, un corps, un état et une version. L’identité de travail inclut projet, source et identifiant. Le changement de tracker conserve les travaux précédents avec leur source d’origine. Un import ou une création ne vaut ni lancement ni publication d’un autre type. Une écriture externe est explicite et un résultat incertain impose un rapprochement avant toute nouvelle tentative.

SQLite persiste le backlog local entre redémarrages. Markdown conserve des fichiers lisibles avec identité stable. GitHub liste les issues du dépôt choisi, exclut les PR, prend en compte la pagination et utilise l’authentification locale du connecteur. Les secrets ne remontent jamais au plugin. En cas d’indisponibilité, afficher l’erreur et conserver les travaux en cours. Ne jamais substituer silencieusement le stockage local.

## Exécution sur un hôte compatible

Un lot porte N tickets et une limite de concurrence. Chaque ticket conserve son workflow, ses preuves et ses tentatives. Une correction invalide les étapes concernées, sans arrêter les autres tickets. Le coordinateur ne reçoit ni terminal, ni écriture, ni moyen de publier du code. Déléguer au seul enfant natif confirmé. Aucune action métier du parent ne doit être nécessaire, y compris si le modèle refuse la délégation. Une simple instruction textuelle ou le [verrou SDK](../adr/0026-delegation.md) ne suffit pas à autoriser l’exécution.

La session centrale montre les décisions et changements significatifs. L’inspecteur présente les tentatives et les preuves. Le suivi permet de filtrer, sélectionner et revenir au chat. Une sélection ne change jamais implicitement le destinataire d’un message. Chaque reprise rapproche les reçus de la session et des tours exacts. Un redémarrage ne relance pas une opération incertaine.

## Worktrees et destruction des agents

Une branche conserve les commits du ticket. Chaque agent reçoit un worktree Git dédié. Un nouvel agent reprend la branche dans sa propre copie après la libération de la précédente. Deux tickets peuvent avancer en parallèle. Le répertoire principal et les modifications locales de l’utilisateur restent hors du périmètre des agents. Une racine Git doit être explicitement autorisée par le propriétaire du projet.

L’ouverture, **Actualiser** et les événements de suivi utilisent uniquement la sonde `worktreesAvailable`. Si l’accès manque, seul un lancement explicite peut appeler `requestWorktreeAccess(projectId, chatId)`. Le plugin vérifie la réservation de délégation, la protection effective du parent, le journal, la source et les versions des tickets ouverts. Le SDK vérifie le chat racine actif, le projet et le dossier avant et après la demande. Le plugin ne fournit aucun chemin. Le processus principal conserve l’association dans `worktreeProjects` de `config.json`.

Seule la réponse `Available` permet de poursuivre après une nouvelle vérification de l’accès, de la protection et des tickets. L’absence de capacité, un refus, un dossier Git invalide ou un conflit interrompent le lancement. Après révocation, **Rétablir l’accès** sur un ticket déjà suivi permet de reprendre le suivi sans rejouer une décision. Aucun événement de fond ne sollicite le consentement.

Le framework associe durablement plugin, projet, chat parent, identifiant de travail et enfant. Avant de transmettre le travail, il vérifie la filiation, le worktree enregistré, la branche et le répertoire effectif de l’enfant. Si le serveur ne permet pas de confirmer cette affectation, le ticket reste bloqué. Une instruction textuelle ne peut pas faire office d’isolation.

À la fin d’une étape, le framework vérifie la propreté de la copie et relit le commit. Le développement doit produire un nouveau commit dont l’identifiant complet correspond au résultat. Les tests et la revue doivent conserver et citer ce même commit. Le suivi indique si la branche est encore occupée. Après une libération confirmée, le planificateur revérifie les autorisations et les preuves avant de déléguer.

**La destruction confirmée d’un agent déclenche automatiquement la suppression de son worktree.** La fin d’un tour, la pause, la fermeture d’une fenêtre, le déchargement du plugin, un compactage ou une erreur réseau ne prouvent aucune destruction. Un événement dupliqué est sans effet. Le nettoyage ne concerne que la copie créée par le framework pour cet agent. Une branche reste disponible pour la suite du ticket, même après la suppression du dernier worktree.

Ne jamais forcer la suppression. Toute modification non sauvegardée, fichier ignoré ou non suivi, verrou, autre propriétaire ou doute sur l’identité Git conserve le dossier avec une raison consultable. Après interruption, un nettoyage déjà demandé peut reprendre sans redéclencher le travail. Les copies manuelles et les worktrees de l’application officielle restent intacts.

## Compactage

Conserver un état durable versionné indépendant des messages du modèle. Enregistrer l’objectif, les décisions, les travaux actifs, les versions et le dernier événement traité. Observer le compactage natif et ses notifications modernes et historiques, dédupliquées. Si un compactage explicite est requis, agir sur une conversation au repos après sauvegarde. Attendre la confirmation, réconcilier les événements survenus entre-temps et préserver les autres chats. Aucune modification du profil global de Codex.

## Validation

1. Créer et retrouver les tickets dans chaque source. Vérifier les doublons, les conflits, l’indisponibilité, les permissions et l’isolation de deux projets.
2. Sur un chat non protégé, vérifier zéro envoi métier, conservation du brouillon et possibilité de rester en suivi. Une protection non vérifiable doit bloquer avant effet.
3. Vérifier N tickets, plusieurs tentatives, plafond, indépendance des travaux, refus des preuves périmées, redémarrage et compactage reçu deux fois.
4. Capturer les vues React en clair et sombre, vérifier la navigation et la portée des événements. Identifier séparément ce qui a été testé sur une copie Desktop et ce qui vient d’un double de test.
5. Vérifier avec le [simulateur](../../plugins/orchestrator/test/worktree-access.e2e.test.ts) le premier lancement, le lot, l’annulation, les erreurs et la reprise explicite après révocation. Ces scénarios simulent la réponse de la fenêtre native et la persistance de l’accès.
