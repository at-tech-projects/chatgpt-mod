# Du premier ticket à la revue en cinq schémas

Les schémas illustrent le mode de relecture initial. En mode automatique, une première proposition complète peut passer au développement sans clic. Les [questions des agents](questions.md) demandent toujours votre intervention.

Suivons deux tickets d’exemple, **#142 Retrouver mon brouillon** et **#143 Rechercher un projet**. Chaque schéma répond à une question que vous pouvez vous poser dans le suivi. Sur le portail, **Agrandir** ouvre le schéma et **Échap** le referme.

## 1. Où sont mon ticket et mon chat ?

Depuis un chat existant, vous pouvez enregistrer un ticket puis décider plus tard de le lancer. La liste appartient à la source du projet. L’historique des tentatives appartient à la conversation qui les a lancées. Dans cet exemple, vous créez une issue GitHub depuis le chat d’origine.

```mermaid
sequenceDiagram
    actor U as Vous
    participant C as Chat d’origine
    participant G as GitHub Issues
    participant S as Session encadrée
    U->>C: Ajouter un nouveau ticket
    C->>G: Créer l’issue dans le dépôt choisi
    G-->>C: Issue 142 créée
    U->>C: Créer la session encadrée
    C->>S: Ouvrir le suivi du nouveau chat
    S->>G: Charger les tickets du projet
    G-->>S: Issue 142 disponible
    S-->>U: Afficher le ticket à sélectionner
```

Vous pouvez aussi partir de [Détails du projet](tickets.md) sans ouvrir de chat. Dans la fiche, **Ouvrir une session de pilotage** rejoint une conversation du projet ou en crée une. Depuis [Nouveau chat](index.md), discutez d’abord du besoin, puis choisissez ou créez le ticket. Dans les deux cas, le cycle du ticket commence avec **Lancer**. Une [exploration en lecture seule](refinement.md) peut disposer de sa propre copie avant ce lancement.

## 2. Quand apparaît le premier worktree ?

Un _worktree_ est un dossier où un agent travaille sur une branche Git sans utiliser votre dossier de départ. Le ticket peut exister sans ce dossier. Celui-ci devient nécessaire au lancement de la première mission.

```mermaid
sequenceDiagram
    actor U as Vous
    participant S as Suivi
    participant A as Agent
    participant G as Dépôt local
    U->>S: Lancer le ticket
    opt Accès au dépôt manquant
        S-->>U: Afficher le chemin à confirmer
        U->>S: Autoriser ce dépôt
    end
    S->>A: Créer un agent au repos
    S->>G: Préparer sa copie de travail
    G-->>S: Dossier de la branche
    S->>S: Vérifier le dossier attribué et la session
    S->>A: Envoyer la mission
```

Le schéma montre un lancement autorisé. Si vous choisissez **Annuler**, le ticket reste disponible et aucun agent ne démarre. Si l’agent est déjà créé mais que son dossier ou le contrôle local ne peut plus être confirmé, la mission ne lui est pas envoyée.

## 3. Comment partager les agents entre deux tickets ?

Réglez **Spécialistes du cadrage** sur **4** et **Tâches simultanées** sur **2**, puis lancez les deux tickets en lot. Ici, aucun des deux ne dépend de l’autre. Si le 143 avait le 142 comme **Prérequis**, il faudrait attendre la fin de la revue du 142 avant de lancer le 143. Chaque contribution occupe une place. Un ticket peut avancer pendant que l’autre attend une réponse.

```mermaid
sequenceDiagram
    actor U as Vous
    participant S as Suivi
    participant A as Agents du 142
    participant B as Agents du 143
    U->>S: Lancer 2 tickets
    par Première mission du 142
        S->>A: Analyser le périmètre du 142
    and Première mission du 143
        S->>B: Analyser le périmètre du 143
    end
    B-->>S: Première contribution du 143
    S->>B: Confier la mission suivante sur une place libre
    A-->>S: Première contribution du 142
    S->>S: Répartir les autres missions selon les places
    S->>A: Après les quatre contributions du 142, demander sa synthèse
    A-->>U: Spécification du 142 à valider
```

L’ordre des réponses est donné à titre d’exemple. Chaque synthèse utilise uniquement les contributions de son ticket. Vous pouvez valider la spécification du 142 pendant que le 143 poursuit son cadrage. Le développement du 143 attend sa propre validation.

## 4. Où va le code quand un agent termine ?

Après validation de la spécification, le développeur travaille sur la branche du ticket. Le suivi doit confirmer un nouveau commit avant de confier cette version à un testeur. Le dossier du développeur et la branche ont des durées de vie différentes.

```mermaid
sequenceDiagram
    participant D as Développeur
    participant S as Suivi
    participant G as Dépôt local
    participant T as Testeur
    D-->>S: Rendre le bilan du développement
    S->>G: Vérifier le nouveau commit
    alt Résultat conservé et copie prête à être libérée
        S->>S: Vérifier la fin du tour et archiver la conversation
        S->>G: Retirer la copie propre et conserver la branche
        G-->>S: Branche libre
        S->>T: Créer un nouvel agent sur une place libre
        S->>G: Préparer sa copie sur la même branche
        S->>T: Confier les tests sur le commit vérifié
    else Fichiers à sauvegarder ou état incertain
        S->>S: Garder la copie et suspendre le passage de relais
    end
```

Avec quatre spécialistes, un ticket sans correction utilise huit agents. Les quatre spécialistes lisent la même version dans des copies séparées. La synthèse, le développement, les tests et la revue se succèdent sur la branche du ticket. Fermer l’onglet de l’agent ne libère pas sa copie. Si elle est conservée, [vérifiez ce qu’elle contient](suivi.md) avant d’intervenir.

## 5. Comment reprendre après un échec ou un long échange ?

Un test qui échoue sur le bon commit donne un constat à corriger. Si le rapport ne permet pas de vérifier la commande, la question est différente. Il faut d’abord établir ce qui s’est passé sur cette version.

```mermaid
sequenceDiagram
    actor U as Vous
    participant S as Suivi
    participant A as Agents du ticket
    S->>A: Tester le commit du développement
    alt Échec des tests confirmé et correction disponible
        A-->>S: Commande en échec sur le commit attendu
        S->>A: Corriger le code puis tester le nouveau commit
    else Rapport incomplet
        S-->>U: Afficher le blocage et le rapport
        U->>S: Reprendre pour refaire le contrôle
        S->>A: Retester le même commit si la reprise est possible
    else Tests réussis et vérifiés
        S->>A: Faire relire le même commit
        A-->>S: Revue favorable sur ce commit
        S-->>U: Travail terminé localement
    end
```

Une revue défavorable confirmée peut aussi renvoyer le ticket au développement. Chaque tâche admet trois corrections au maximum. Un envoi dont la réception reste incertaine ne déclenche pas de deuxième envoi automatique. Le suivi s’arrête à la revue locale. La fusion dans votre branche de départ attend votre commande **Intégrer**. Vous gardez la main sur la publication et la mise en production.

Dans un long échange, le suivi peut enregistrer un point de reprise quand le chat encadré est au repos et que l’usage connu atteint 75 % de son contexte. Il vérifie la sauvegarde avant de demander à Codex de raccourcir la conversation. Les preuves restent consultables dans le suivi.

[Revenir au premier ticket](index.md) · [Lire les preuves et débloquer une étape](suivi.md)
