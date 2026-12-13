# Orchestrator · Cycle de vie des tickets, agents et worktrees

[Contrat V1](v1/index.md) · [Délégation](../../adr/0026-delegation.md) · [API du framework](../../specs/plugin-api.md)

Pour comprendre **qui travaille où**, commencez par le diagramme 4 et son exemple. Le diagramme 7 détaille le nettoyage. La branche appartient au parcours du ticket ou de la spécialité. Le dossier appartient à un seul agent à la fois.

Ces séquences décrivent la V1. Les flèches regroupent parfois plusieurs appels. Les [conditions du profil Desktop](v1/index.md) distinguent Windows et macOS. Les [recettes historiques](corrections.md) précisent où chaque parcours a été observé. Aucun schéma ne suppose un parent strict sur le moteur officiel.

## 1. Ouvrir le suivi dans Codex

Le bouton se trouve dans la barre de titre. Une conversation ordinaire suffit pour préparer les tickets. Dans un chat ordinaire sans exécution, ouvrir le suivi ne crée ni enfant ni worktree. Sur un parent déjà actif, le suivi peut rapprocher un travail antérieur.

```mermaid
sequenceDiagram
    actor U as Utilisateur
    participant C as Codex Desktop
    participant F as Framework
    participant P as Orchestrator
    C->>F: Charger les plugins actifs de la copie
    F->>P: Fournir les services du SDK
    P->>F: Enregistrer les vues React et les onglets
    F->>C: Monter le bouton dans Window.TitleBar
    U->>C: Ouvrir Orchestrator dans le chat A
    P->>F: Ouvrir l’inspecteur, panneau si onglet indisponible
    P->>F: Identifier le chat actif et le projet
    F-->>P: Identité et dossier confirmés
    P->>F: Charger préférences, tickets et journal
    P-->>C: Afficher le suivi si une surface est disponible
    opt Parent autorisé avec ticket suivi
        P-->>C: Résumé dans Composer.Above
        U->>P: Voir un agent ou lui envoyer une précision
        P->>F: Cibler cet enfant et sa tentative
    end
```

Le fil et la zone de saisie restent ceux de Codex. L’onglet Agent affiche le détail en grand. **Préciser à l’agent** cible le tour enfant. La saisie native reste reliée au parent. Voir [les ancres](../../specs/composer-above.md) et le [test du chat ordinaire](../../../plugins/orchestrator/test/e2e/orchestrator.e2e.test.ts). Voir aussi [l’entrée du plugin](../../../plugins/orchestrator/src/index.tsx).

## 2. Choisir la source des tickets

Le projet possède les tickets et les préférences. Chaque conversation possède son journal, ses preuves et ses tentatives. Changer de source ne déplace aucun ticket.

```mermaid
sequenceDiagram
    actor U as Utilisateur
    participant P as Orchestrator
    participant F as Framework
    participant S as Source du projet
    U->>P: Choisir le projet et sa source
    P->>F: Enregistrer les préférences avec leur révision
    P->>F: openTracker puis list
    F->>S: SQLite, Markdown ou GitHub Issues
    S-->>P: Tickets versionnés via le SDK
    opt Création ou modification explicite
        U->>P: Enregistrer le ticket
        P->>F: Création identifiée ou version à modifier
        F->>S: Écrire dans la source choisie
        alt Réponse confirmée
            S-->>P: Ticket et nouvelle version via le SDK
        else Conflit ou résultat inconnu
            P-->>U: Vérifier la source avant de réessayer
        end
    end
    P->>F: Relire les tickets avant toute affectation
    F->>S: byIds pour les tickets visés
    S-->>F: Tickets retrouvés
    F-->>P: Versions et états lus
    P->>P: Comparer à la sélection et revérifier les préférences
```

SQLite est le choix initial. GitHub utilise les droits de la session locale de `gh` et écrit sur le dépôt distant. Un ticket modifié, fermé ou introuvable bloque la suite. Un agent déjà au travail peut finir sa tentative. Voir [le test de fermeture hors de la première page](../../../plugins/orchestrator/test/e2e/parallel.e2e.test.ts) et [les vérifications](../../../plugins/orchestrator/src/tracking/ticket-check.ts).

## 3. Créer le parent et choisir sa capacité

Le chat initial A existe seulement dans le premier parcours. B est la conversation dédiée à la coordination. Créer B conserve le dossier du projet et ne réserve aucune branche Git.

```mermaid
sequenceDiagram
    actor U as Utilisateur
    participant P as Orchestrator
    participant F as Framework
    participant C as Serveur Codex
    alt Depuis un chat A existant
        U->>P: Créer ou retrouver le parent dédié B
        P->>F: createGuarded ou vérifier le parent enregistré
        opt B enregistré et déchargé
            P->>F: resumeGuarded
        end
    else Nouveau chat, réglage actif
        U->>P: Envoyer le premier message
        P->>F: createGuardedAt avec dossier et modèle
    end
    F->>C: Vérifier la session et sa garde locale
    alt Parent dédié confirmé
        F-->>P: Identité de B
        opt Premier message depuis Nouveau chat
            P->>F: Vérifier la garde et envoyer la question à B
            F->>C: Tour utilisateur de B avec aperçu des tickets
        end
        P->>F: Ouvrir le suivi de B et vérifier sa protection
        P->>F: Réserver la délégation puis relire la protection
        U->>P: Choisir un ticket ou confirmer son enregistrement
        opt Lancement explicite
            U->>P: Lancer le ticket choisi
            P->>F: Vérifier le repos de B et les conditions du lancement
        end
    else Création refusée
        F-->>P: Aucun lancement
    end
```

Le [contrôle local](../../specs/parent-hooks.md) reste expérimental. Un chat ordinaire garde ses permissions. La protection stricte `protected` dépend d’un moteur qui l’atteste et reste indisponible sur les versions officielles testées. Depuis un chat existant, la création propose la capacité de Codex ou 12, 24 ou 48. Nouveau chat transmet le dossier, le modèle et le titre sans capacité personnalisée. Un refus avant création conserve le brouillon. Une erreur ultérieure peut laisser B créé sans tour de travail. Voir le [gestionnaire](../../../plugins/orchestrator/src/tracking/new-chat-start.ts), la [réservation](../../../plugins/orchestrator/src/tracking/hub.ts) et le [scénario Nouveau chat](../../../plugins/orchestrator/test/e2e/new-chat.e2e.test.ts). Le plafond de tâches simultanées du projet est indépendant.

## 4. Du premier lancement au worktree de l’agent

Le chat initial A et le parent B gardent le dossier du projet. Codex crée d’abord le sous-agent E. Le framework lui attribue ensuite un worktree, vérifie son dossier et lui transmet enfin le ticket.

```mermaid
sequenceDiagram
    actor U as Utilisateur
    participant P as Orchestrator
    participant F as Framework
    participant C as Codex
    participant G as Git local
    U->>P: Lancer un ticket dans B
    P->>F: Vérifier projet, protection et tickets
    opt Premier accès au dépôt
        F->>C: Relire le dossier du chat racine B
        F->>U: Confirmer ce dépôt dans la fenêtre native
        U-->>F: Autoriser ou annuler
        opt Accord sur un dossier reconnu
            F->>G: Vérifier la révision initiale
        end
        break Refus ou dépôt non vérifiable
            F-->>P: Aucun agent ni worktree
        end
        F->>F: Mémoriser le projet et revérifier
    end
    P->>F: Choisir une tâche et vérifier sa clé
    F->>C: Demander un enfant direct de B
    C-->>F: Enfant E au repos
    P->>F: Relire le ticket et la protection
    break Ticket modifié ou protection perdue
        F-->>P: Aucun travail transmis à E
    end
    F->>G: Acquire pour E et cette clé
    alt Première tentative sur la clé
        G->>G: Créer branche et worktree
    else Branche libérée précédemment
        G->>G: Nouveau dossier au commit conservé
    end
    G-->>F: Chemin, branche et commit vérifiés
    F->>C: Affecter le dossier à E puis relire E
    break Mauvaise session ou dossier incertain
        F-->>P: Suspendre sans envoyer le ticket
    end
    P->>F: Journaliser le départ et l’identité de E
    P->>F: Revérifier la protection et la copie
    F->>C: Envoyer la tâche à E
    C-->>P: Résultat du tour via le SDK
    P->>F: Vérifier le verdict et journaliser la transition
    opt Restitution autorisée et copie propre
        F->>C: Archiver E après contrôle des preuves
        F->>G: Retirer cette copie sans forcer
        G-->>F: Branche conservée pour la suite
    end
```

**Le dossier est temporaire, la branche conserve les commits.** La clé du ticket sert à la spécification, au développement, aux tests et à la revue. Chaque spécialité reçoit une clé séparée. Dans le dossier personnel utilisé par le mod, le chemin ressemble à `~/.codex/worktrees/<emplacement>/<dépôt>` et la branche à `codex-mod/<empreinte>`. Le framework choisit les deux. Le [test de lot](../../../plugins/orchestrator/test/batch/batch.test.ts) modifie le ticket pendant la création de l’enfant et vérifie que la tâche ne lui parvient pas. Voir [la demande d’accès](../../adr/0030-acces-depot.md), [l’ordonnanceur](../../../plugins/orchestrator/src/batch/schedule.ts) et [l’affectation du dossier](../../../packages/sdk/src/worktrees/agent-worktrees.ts).

### États enregistrés par le gestionnaire Git

1. **Création** (`adding`). Le framework réserve un emplacement aléatoire et écrit le reçu avant `git worktree add`. Si la création devient incertaine, il bloque la suite.
2. **Travail** (`active`). Le gestionnaire a vérifié la branche, le chemin, le commit et l’identité du dossier. L’enfant doit encore être affecté à cette copie avant de recevoir sa tâche.
3. **Retrait** (`removing`). Le gestionnaire a enregistré l’identité du dossier et son dernier commit avant de demander le retrait. Le diagramme 7 précise les contrôles et les cas de blocage.
4. **Branche libre** (`released`). Le gestionnaire a confirmé la désinscription. La tentative suivante peut acquérir un nouveau dossier au commit conservé.

### Exemple concret avec quatre spécialistes

| Moment                     | Dossiers de travail du mod                                      | Ce qui persiste                                                |
| -------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------- |
| Chat A puis parent B       | Aucun                                                           | Projet et sessions                                             |
| Quatre missions de cadrage | Jusqu’à quatre copies en parallèle si le projet a quatre places | Une branche par spécialité, même commit de départ exigé        |
| Synthèse                   | Une nouvelle copie sur la branche du ticket                     | Spécification et versions des quatre contributions             |
| Attente de validation      | Aucune si les restitutions ont réussi                           | Preuves et branches                                            |
| Développement              | Nouveau dossier sur la branche du ticket                        | Commit vérifié, par exemple `2fdc379`                          |
| Tests puis revue           | Deux dossiers successifs sur cette même branche                 | Chaque verdict porte sur `2fdc379`                             |
| Revue validée              | Aucun si la restitution a réussi                                | Branche du ticket, commits, preuves et conversations archivées |

Dans cet exemple, les quatre spécialistes lisent le même commit de départ sur quatre branches indépendantes. Les quatre autres agents passent chacun à leur tour sur la cinquième branche. Ils retrouvent le travail validé de leur prédécesseur par Git, et sa conclusion par le journal.

Ce parcours complet crée huit enfants et huit copies successives ou parallèles. Il utilise cinq branches de travail. Avec trois places, seuls trois spécialistes travaillent en même temps. La [recette historique Windows](corrections.md) a exercé cette configuration. Il n’existe pas de fusion implicite des branches de cadrage. La synthèse lit leurs rapports.

## 5. Faire avancer plusieurs tickets et corriger un échec

Avec trois places disponibles, les tickets se partagent trois missions actives au maximum. Chaque ticket conserve sa branche, ses validations et son historique. Le schéma suit une correction du ticket 142 pendant que le 143 avance.

```mermaid
sequenceDiagram
    actor U as Utilisateur
    participant P as Orchestrator
    participant F as Framework
    participant E as Enfants Codex
    U->>P: Lancer les tickets 142 et 143
    P->>F: Créer deux parcours indépendants
    par Ticket 142 avec spécialistes
        F->>E: Répartir les analyses en lecture seule
        E-->>F: Contributions du même commit initial
        F-->>P: Preuves des spécialistes
        P->>F: Confier la synthèse à un autre enfant
    and Ticket 143
        F->>E: Confier le cadrage selon les places
    end
    P-->>U: Présenter chaque spécification séparément
    U->>P: Valider la spécification du 142
    P->>F: Déléguer le développement
    F->>E: Nouveau worktree sur la branche du 142
    E-->>F: Commit ou demande locale vérifiable
    F-->>P: Révision confirmée
    P->>F: Tester cette révision avec un autre enfant
    alt Échec vérifié des tests ou de la revue
        P->>F: Invalider les résultats dépendants
        F->>E: Corriger puis refaire les contrôles
    else Preuve incomplète
        P-->>U: Suspendre et vérifier la tentative
    else Tests puis revue validés sur le même commit
        P-->>U: Ticket terminé localement
    end
```

Le [test du cycle avec correction](../../../plugins/orchestrator/test/e2e/orchestrator.e2e.test.ts) exerce le retour au développement. Le [test de preuve partielle](../../../plugins/orchestrator/test/e2e/recovery.e2e.test.ts) exige de nouveaux tests sur le même commit avant la revue. Le cadrage peut être simple ou mobiliser deux à quatre spécialistes. Les corrections sont bornées à trois par tâche. Les agents d’un même ticket se succèdent pour le développement, les tests et la revue. La branche ne fusionne pas automatiquement. Voir [le cadrage parallèle](parallel-stages.md), [les commits locaux](../../specs/worktree-commits.md) et [les règles de validation](../../../plugins/orchestrator/src/batch/decisions.ts).

## 6. Sauvegarder et compacter la conversation

Le seuil est fixé à 75 % du contexte connu. Le framework attend un parent au repos et une vue stable. Les tickets, leurs tentatives et leurs preuves restent dans le journal local.

```mermaid
sequenceDiagram
    participant C as Codex
    participant F as Framework
    participant P as Orchestrator
    participant J as Journal
    C-->>F: Utilisation du contexte de B
    F->>C: Confirmer la session et son repos
    F->>P: Vérifier le projet et la protection
    P->>J: Sauvegarder tour, résumé, tickets et missions
    J-->>P: Relire la révision et le contenu
    P-->>F: Sauvegarde confirmée
    F->>C: Revérifier la session et le repos
    F->>P: Revérifier la protection et la vue
    break Contrôle perdu ou sauvegarde incertaine
        F-->>P: Ne pas demander le compactage
    end
    F->>C: thread/compact/start
    C-->>F: Demande reçue
    C-->>F: Fin du compactage
    F->>F: Dédupliquer les notifications
    F->>P: Rapprocher les tours et le journal
    P-->>C: Actualiser le suivi de B
```

Une réponse à la demande ne prouve pas la fin. Le [test du point de reprise](../../../plugins/orchestrator/test/batch/compaction.test.ts) intercale une perte de protection après l’écriture. La demande ne part pas. Après confirmation, le seuil se réarme sous 55 %. Le plugin n’envoie pas spontanément les transcriptions au parent. La synthèse peut être insérée volontairement dans le brouillon. Voir [la surveillance du SDK](../../../packages/sdk/src/sessions/compaction.ts) et [le point de reprise](../../../plugins/orchestrator/src/tracking/hub.ts).

## 7. Restituer une copie ou détruire un enfant

Deux événements peuvent conduire au retrait. Orchestrator peut rendre un enfant terminé dans une session encadrée. Le SDK peut aussi observer sa suppression effective dans Codex.

```mermaid
sequenceDiagram
    participant P as Orchestrator
    participant F as Framework
    participant C as Codex
    participant G as Git
    alt Fin confirmée dans une session encadrée
        P->>F: Journaliser le résultat et appeler finish
        F->>G: Preflight de la copie
        F->>C: Vérifier enfant, affectation et dernier tour
        F->>F: Conserver les preuves du tour exact
        F->>C: Archiver cet enfant
        C-->>F: Archivage confirmé
        F->>F: Rendre les preuves consultables localement
    else Suppression effective de l’enfant
        C-->>F: thread/deleted
        F->>F: Retrouver la copie de cet enfant précis
    else Pause, fermeture ou simple fin de tour
        F->>F: Conserver la copie sur ce seul signal
    end
    opt Restitution validée ou suppression avec copie connue
        F->>F: Marquer le nettoyage en attente
        F->>G: Vérifier propriétaire, branche et propreté
        alt Copie propre, sans verrou et propriété confirmée
            F->>G: git worktree remove sans forçage
            F->>G: Vérifier la désinscription et le commit
            alt Retrait confirmé
                G-->>F: Released
                F->>F: Retirer l’association à l’enfant
                F-->>P: Relais possible si les autres contrôles passent
            else Réponse incertaine
                F-->>P: Garder le suivi de la copie
            end
        else Copie modifiée, fichiers non suivis ou ignorés, verrou ou doute
            F-->>P: Conserver la copie et signaler la cause
        end
    end
```

`finish` concerne les tours confirmés, y compris les échecs et interruptions identifiés. Si la vérification initiale ou l’archivage échoue, le retrait ne démarre pas. Une suppression externe ne permet de relire que les preuves déjà enregistrées. `thread/closed` peut être un déchargement. Voir [la restitution](../../specs/agent-retirement.md), [les contrôles Git](../../specs/worktree-release.md) et [le passage de relais du plugin](../../../plugins/orchestrator/src/batch/schedule.ts).

**Après une interruption.** Le SDK relit les nettoyages en attente. Un reçu Git `removing` déclenche une vérification de la désinscription, sans second retrait aveugle. Sous Windows, un dossier vide vérifié peut subsister si la branche est libre et le commit intact. Avant retrait, des modifications suivies ou des fichiers non suivis ou ignorés imposent de conserver la copie. Après désinscription, tout contenu résiduel empêche de confirmer le dossier comme vide. Les [tests du gestionnaire Git](../../../packages/loader/test/worktrees/release.test.ts) couvrent un dossier remplacé et un fichier apparu pendant la vérification. Un événement de destruction manqué ne se déduit jamais de l’inactivité.

## Outils et responsabilités

| Propriétaire       | Ce qui existe ou s’ajoute                                                                                                                       | Limite                                                               |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Codex Desktop      | Conversation native, saisie, historique, conteneur des onglets, paramètres de l’application                                                     | La disponibilité des ancres dépend du build                          |
| Serveur Codex      | Sessions, enfants, tours, notifications, historique et compactage                                                                               | La délégation stricte reste bloquée sur les moteurs officiels testés |
| Patcher et loader  | `codex-mod add orchestrator`, installation du paquet, activation dans la copie, transport IPC                                                   | Catalogue local, installation sans publication distante              |
| Framework React    | `Anchors`, `mount`, `Tabs`, `Panels`, `Workspace`, `Composer`, kit UI                                                                           | Les vues du plugin utilisent ces composants, sans sélecteurs Codex   |
| Framework sessions | `Sessions`, `requireDelegation`, `openAgentJobs`, `openAgentEvidence`, `watchAutoCompaction`                                                    | Une protection inconnue bloque toute délégation                      |
| Framework données  | `openStorage`, `openTracker`, versions, pagination, contrôles d’accès et conflits                                                               | Les tickets et le journal d’exécution sont séparés                   |
| Framework Git      | `requestWorktreeAccess`, `openAgentWorktrees`, `Acquire`, `Check`, `Preflight`, `PreviewCommit`, `Commit`, `CommitReceipt`, `finish`, `Release` | Autorisation locale explicite du dépôt, aucune suppression forcée    |
| Orchestrator       | Paramètres, lot, priorités des étapes, preuves, corrections, synthèse et décisions humaines                                                     | Aucun accès direct au disque, à Git, à Electron ou aux secrets       |
| Outils externes    | SQLite embarqué, fichiers Markdown, `gh api` pour GitHub Issues, Git local                                                                      | GitHub nécessite une authentification locale                         |

**Outils du modèle.** Aucun outil MCP supplémentaire n’est enregistré dans le modèle parent. Les noms ci-dessus sont des services TypeScript appelés par le programme. Une future commande conversationnelle pourrait proposer une sélection de tickets ou demander son état. Elle devrait passer par les mêmes contrôles et aucune entrée utilisateur ne pourrait la transformer en accès libre au terminal.
