# Du premier ticket à la revue en cinq schémas

Prenons le ticket **142 · Retrouver mon brouillon**. Vous voulez confier le travail à plusieurs agents, suivre leurs décisions et retrouver le code quand ils ont terminé. Sur le portail, cliquez sur un schéma pour l’agrandir. Échap vous ramène au guide.

## 1. Où sont mon ticket et mon chat ?

Choisissez la [source des tickets](projet.md) du projet. SQLite enregistre les tickets sur cet ordinateur. Vous pouvez aussi choisir des fichiers Markdown ou GitHub Issues. Avec GitHub, la création du ticket est visible sur le dépôt distant.

```mermaid
sequenceDiagram
    actor U as Vous
    participant A as Chat habituel
    participant P as Projet
    participant B as Chat encadré
    U->>A: Ouvrir le suivi
    U->>A: Ajouter le ticket 142
    A->>P: Enregistrer le ticket
    U->>A: Créer la session encadrée
    A->>B: Ouvrir un autre chat
    B->>P: Retrouver les tickets du projet
    P-->>B: Ticket 142
    B-->>U: Afficher le suivi de ce chat
```

Votre chat habituel reste disponible. Chaque chat garde son propre historique de travail. À ce stade, le projet n’a encore aucune copie de travail créée pour ce ticket. Si **Contrôle local actif** manque, vous pouvez préparer les tickets mais le lancement reste bloqué. Le [contrôle local](projet.md) est expérimental.

## 2. Quand apparaît le premier worktree ?

Un **worktree** est un dossier de travail distinct relié au même dépôt Git. Une **branche** conserve les commits. L’un peut disparaître alors que l’autre reste disponible.

```mermaid
sequenceDiagram
    actor U as Vous
    participant P as Orchestrator
    participant A as Agent
    participant G as Dépôt Git
    U->>P: Lancer le ticket 142
    opt Premier accès au dépôt
        P-->>U: Afficher le chemin du projet
        U->>P: Autoriser ce dépôt
    end
    P->>A: Créer un agent au repos
    P->>G: Demander une copie pour cet agent
    G-->>P: Dossier et branche vérifiés
    P->>A: Affecter le dossier
    A-->>P: Confirmer le dossier
    P->>A: Transmettre la mission
```

Vérifiez le chemin avant de confirmer. **Annuler** vous laisse le ticket, sans démarrer d’agent. Le choix **Autoriser** est mémorisé pour ce projet. Si le dossier de l’agent ne peut pas être confirmé, le ticket reste en attente. Le chat principal garde le dossier initial.

## 3. Comment partager les agents entre deux tickets ?

Vous lancez aussi le **143 · Rechercher un projet**. Avec trois places, les deux tickets se partagent trois missions simultanées. Ici deux spécialistes étudient le 142. Ils lisent la même version dans des dossiers séparés. Leurs rapports alimentent la synthèse.

```mermaid
sequenceDiagram
    actor U as Vous
    participant S as Suivi
    participant A as Ticket 142
    participant B as Ticket 143
    U->>S: Lancer le lot
    par Deux spécialistes du 142
        S->>A: Étudier le besoin et les risques
        A-->>S: Deux rapports
    and Un agent du 143
        S->>B: Préparer la spécification
        B-->>S: Proposition du 143
    end
    S->>A: Confier la synthèse à un autre agent
    A-->>U: Spécification du 142
    U->>S: Valider le 142
    S->>A: Démarrer le développement
    S-->>U: Le 143 attend sa propre décision
```

Valider un ticket laisse les autres décisions en attente. Pour guider un agent en cours de travail, ouvrez [son onglet](interface.md) et choisissez **Préciser à l’agent**. Votre message cible cet agent. Le champ de saisie principal reste associé au chat encadré.

## 4. Où va le code quand un agent termine ?

Après le développement, le ticket 142 a un commit vérifié. L’agent de tests récupère ce commit dans un autre dossier. Avant de retirer une copie, Orchestrator conserve le résultat et vérifie que le travail est en sécurité.

```mermaid
sequenceDiagram
    participant D as Développement
    participant S as Suivi
    participant G as Dépôt Git
    participant T as Tests
    D-->>S: Rendre le résultat et le commit
    S->>G: Vérifier la copie
    alt Dossier propre et agent archivé
        S->>G: Retirer le dossier de développement
        G-->>S: Branche libre, commit conservé
        S->>T: Créer un nouvel agent
        S->>G: Reprendre la branche du ticket
        G-->>S: Nouveau dossier au même commit
        S->>T: Vérifier le dossier puis confier les tests
    else Changement local, verrou ou doute
        S->>S: Garder le dossier et attendre
    end
```

La suppression effective d’un agent déclenche aussi une vérification de sa copie. Fermer un onglet ou mettre le ticket en pause ne suffit pas. Si la branche reste occupée, [consultez la cause](suivi.md) avant de toucher au dossier. Un fichier ignoré par Git peut suffire à empêcher le retrait.

Avec quatre spécialistes, comptez **huit agents sur cinq branches** pour un ticket sans correction. Les quatre spécialistes ont leur propre branche. La synthèse, le développement, les tests et la revue se passent la cinquième. Chaque agent reçoit son dossier à son tour, dans la limite des places disponibles.

## 5. Comment reprendre après un échec ou un long échange ?

Les tests et la revue portent sur la même version. Une correction qui change le code impose de tester la nouvelle version. Consultez **Preuve** pour voir quel résultat a conduit à la décision.

```mermaid
sequenceDiagram
    actor U as Vous
    participant S as Suivi
    participant A as Agents
    S->>A: Tester le commit du 142
    alt Échec confirmé
        A-->>S: Expliquer le problème
        S->>A: Corriger puis retester le nouveau commit
    else Résultat incertain
        S-->>U: Vérifier la preuve avant de reprendre
    else Tests réussis
        S->>A: Faire relire le même commit
        A-->>S: Revue favorable
        S-->>U: Ticket terminé localement
    end
```

Une revue défavorable confirmée renvoie aussi le ticket au développement. Les corrections sont limitées à trois par tâche. Le suivi s’arrête à la revue locale. La publication, la fusion et la mise en production restent à votre charge.

**Si la conversation devient longue**, le suivi prépare un point de reprise à partir de 75 % du contexte connu, quand le parent est au repos. Il vérifie la sauvegarde avant de demander le compactage. Le journal conserve les preuves. Les échanges complets des agents restent dans leurs conversations. Retrouvez le suivi depuis le chat qui a lancé le ticket.

[Retour au premier essai](index.md) · [Comprendre une attente](suivi.md)
