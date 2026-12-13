# Orchestrator · Recettes historiques Windows et macOS

Cette archive distingue les critères décidés le 12 décembre 2026 des observations sur les copies de démonstration. Les SHA, mesures d’écran et nombres de tours ci-dessous proviennent des comptes rendus historiques. Les dépôts de démonstration et les captures privées ne constituent pas des fixtures de la suite locale. Voir [le contrat des sessions](../../specs/session-control.md), [les contrôles locaux](../../specs/parent-hooks.md) et [le plan de validation](testing.md).

## Cible retenue après le premier essai

1. **Conversation.** Un clic sur Lancer ne doit pas écrire une instruction de recrutement dans la conversation comme si l’utilisateur l’avait tapée. Conserver les messages humains, les réponses, le compositeur, les brouillons et les traces natives d’outils. Le chat source reste inchangé. Le parent dédié porte un titre intelligible et peut être ouvert dès sa création. Ne jamais effacer ou réécrire un tour pour masquer du bruit.
2. **Protection.** L’identité du parent et du projet, le hook de session et la réservation sont revérifiés avant l’envoi. Une reprise depuis le chat d’origine doit fonctionner même si Codex restaure d’abord la session encadrée. Aucun tour de rattrapage si la protection reste incertaine. Ne jamais modifier les options des autres conversations ni le profil officiel.
3. **Modèles.** Vérifier les capacités natives disponibles sur le poste, sans figer un nom de modèle. Pour un modèle dont les enfants ne peuvent pas recevoir de travail direct, proposer un chemin de coordination compatible ou expliquer le refus avant toute modification. Aucune filiation simulée et aucune réduction de la protection du parent.
4. **Relais.** Sur le chemin encadré, une fois le résultat et l’identité de l’enfant confirmés, préserver la preuve, vérifier que le dernier tour est effectivement terminé et que le worktree est propre. Archiver uniquement la conversation enfant affectée par ce flux puis libérer sa copie sans effacer l’historique. Une preuve absente, un travail concurrent ou une modification non autorisée impose l’arrêt du relais. Conserver la branche et valider son SHA à chaque changement d’agent.
5. **Git.** Un enfant ne reçoit aucune autorisation générale d’écriture dans le dépôt principal. L’enregistrement local de son diff est une opération du gestionnaire de worktrees, bornée au projet autorisé et à la branche réservée. Aucune publication, fusion ni action de production. Vérifier le commit réel avant d’afficher un succès et avant de lancer les tests.
6. **Présentation.** Laisser la priorité au dialogue à 1 280 px. La fenêtre et le panneau de suivi doivent être redimensionnables. Tester la poignée et le clavier, les bornes, le plein écran et la restauration. Le suivi doit rester lisible en largeur réduite. Les résultats, erreurs et actions priment sur les identifiants techniques.
7. **Récupération.** Une preuve de tests ou revue incomplète peut être recommencée sur le même SHA. Un échec vérifié impose une correction. Un envoi incertain ne doit jamais provoquer une seconde création implicite.

## Méthode de qualification prévue

- Utiliser le simulateur sans IA pour les transitions, les doublons, les changements de chat, les interruptions, les preuves et les droits révoqués.
- Utiliser le moteur officiel et un fournisseur local déterministe pour la filiation et le refus effectif des écritures du parent.
- Vérifier le rendu et le chemin complet sur un dépôt de démonstration isolé. Compter séparément les actions manuelles, les tours de modèle et les décisions du plugin. Contrôler le statut Git de la racine, la conservation de chaque preuve, l’absence de nouveaux messages utilisateur de coordination et la reprise après restauration.
- Les captures réelles peuvent contenir des données personnelles et restent privées. Les références visuelles versionnées doivent être reproductibles hors ligne.

Les opérations liées à la version de Codex appartiennent à l’adaptateur. Les contrats et les protections réutilisables appartiennent au SDK. Le plugin décide des étapes, de leurs critères, de leur rendu et du moment où une copie peut être rendue.

## Observations Windows des 12 et 13 décembre 2026

Essai sur la copie du paquet Store Windows `26.1209.2770.0` avec un profil de test distinct, un dépôt local jetable et des modèles réels. Le pilote a appelé les actions du plugin dans la fenêtre et enregistré le rendu. Le test du clavier et du survol a été effectué séparément sur la page locale de démonstration. Les captures réelles restent hors dépôt.

- **Conversation.** Le chat source est conservé. Le parent dédié affiche les temps d’activité natifs, sans consigne de coordination attribuée à l’utilisateur. Le [résumé au-dessus de la saisie](../../specs/composer-above.md) présente le ticket sélectionné et renvoie à sa preuve. Il ne lance aucun tour.
- **Un cycle complet.** Après validation de la spécification, un complément envoyé pendant le développement a demandé un test nommé `somme-négative`. Le commit local `9ab789f` du dépôt de démonstration contient ce troisième test. Les étapes Tests et Revue portent sur le même SHA. Le [gestionnaire de worktrees](../../specs/worktree-commits.md) a enregistré les chemins autorisés après le refus d’écriture de l’index Git par l’environnement de l’enfant. La racine de démonstration est propre.
- **Deux sujets en parallèle.** Après le premier cycle, deux nouvelles spécifications ont progressé sur deux branches et deux copies distinctes. Les deux décisions sont restées en attente séparément. Après restitution des copies, seule la racine du dépôt figure dans `git worktree list`. Ces deux premières propositions ont été laissées en attente.
- **Reprise.** Deux redémarrages de la copie ont retrouvé les trois tickets, le contrôle local actif et le modèle de travail GPT-6.3 Astra. Le modèle v1 du catalogue a servi à la création native. La [restauration](../../specs/coordination-models.md) exige le reçu et la confirmation de la protection. Les résultats concernent le mode local expérimental. Ces noms de modèles identifient cet essai uniquement.
- **Interaction.** Le titre ouvre l’inspecteur. Le chevron déplie les étapes sans seconde pastille. Vérifier les thèmes clair et sombre, le focus visible et sa conservation après repli, ainsi que l’absence de débordement à 390 px. Les longues preuves défilent derrière une barre d’actions opaque en bas du panneau.

### Deux cycles avec spécialistes

Le 13 décembre, deux tickets supplémentaires ont partagé deux places. Chacun a mobilisé deux spécialistes, un agent de synthèse, un développeur, un testeur et un relecteur. Les [missions de cadrage](parallel-stages.md) sont parties de la même base `5465bea`. Les deux validations de spécification ont été déclenchées par le pilote après lecture. Aucune validation des tickets précédents.

| Ticket de démonstration | Commit local vérifié en développement, tests et revue | Commande contrôlée        |
| ----------------------- | ----------------------------------------------------- | ------------------------- |
| Carré d’un entier       | `6cf2c75`                                             | `bun test carre.test.js`  |
| Doubler un entier       | `6abd953`                                             | `bun test double.test.js` |

Chaque branche n’ajoute que son module et son fichier de tests. Les douze agents ont rendu leur copie. Le dépôt principal de démonstration était propre et seul inscrit dans Git. Deux incidents ont nécessité une reprise.

- Windows a conservé un dossier vide après désinscription. Le [contrôle de libération](../../specs/worktree-release.md) a rapproché le reçu après redémarrage, sans suppression forcée.
- Codex a refusé la création des deux relecteurs. Les deux messages d’erreur natifs sont restés dans le parent. Après redémarrage de la copie et contrôle de la session, **Reprendre** a demandé chaque relecteur une fois. Le SDK distingue [un refus explicite d’un résultat inconnu](../../specs/session-control.md). Le plafond du moteur reste indépendant de la limite du plugin.

### Un cycle avec quatre spécialistes et huit enfants

Le 13 décembre, le pilote a choisi une capacité de **12** pour une nouvelle session encadrée et limité le projet à **3** tâches simultanées. Sur « Médiane de mesures », quatre spécialistes ont fourni leurs contributions. Un cinquième agent a cité les quatre versions dans sa synthèse. Après lecture et validation, le développeur, le testeur et le relecteur ont terminé sans relance du moteur ni nouvelle tentative.

Le pilote a affiché le développeur en plein écran et lui a demandé en cours de travail de vérifier `Object.freeze([12, 3, 4])`. Le commit local `2fdc379` du dépôt de démonstration vérifie le résultat 4 et la conservation des valeurs. Le diff depuis `5465bea` ajoute uniquement `mediane.js` et `mediane.test.js`. L’agent de tests a rapporté 8 tests réussis et 26 assertions avec `bun test mediane.test.js`. La revue vise le même commit. Le reste du dépôt de démonstration contient volontairement un test en échec, exclu de cette commande.

Le journal contient huit départs et huit réussites. Les huit preuves restent accessibles après retrait des enfants. Le registre de worktrees est vide et Git ne liste que la racine propre. Après fermeture et réouverture de la copie, le même parent est au repos avec le contrôle local actif, les quatre contributions et le ticket terminé. Le fichier de configuration du profil officiel conserve sa date de modification.

### Saisie compacte

Le raccourci du suivi est dans la barre de titre. En plein écran à 1 330 × 815, la colonne de pièce jointe contient le seul bouton natif de 28 px. Le centre du bouton et celui de l’éditeur sont à 777 px du haut de la fenêtre. La vue partagée a été contrôlée à 1 330 et 930 px. Le parent ne reçoit aucun message utilisateur technique. Les durées et les erreurs des tours de délégation restent visibles dans l’historique natif.

Le recadrage est déclenché par l’opérateur. La décision autonome de recadrer et les actions externes restent hors de ce résultat.

## Observation macOS du 13 décembre 2026

L’[ADR 0036](../../adr/0036-controle-local-macos.md) consigne un cycle dans une copie de développement connectée sur Apple Silicon, Desktop `26.1209.22210`, build `38863`. Depuis Nouveau chat, le ticket « Convertir les accents dans slugify » a atteint la revue locale après validation de la spécification. Le compte rendu rapporte un commit sur la branche du ticket, trois tests ajoutés et une copie principale intacte. Ce cycle ne qualifie pas les huit enfants du scénario Windows sur Mac.

Un premier passage avait bloqué au stade des tests. Le rapport de l’enfant annonçait la commande, mais sa saisie n’était pas attestée dans l’enveloppe du shell macOS. Le [test de l’adaptateur](../../../packages/codex-adapter/test/sessions/command-evidence.test.ts) distingue une enveloppe de connexion reconnue des formes ambiguës. Le [test du verdict](../../../plugins/orchestrator/test/batch/command-evidence.test.ts) vérifie séparément la commande, sa révision et son code de sortie. Ces tests permettent de reproduire le critère d’acceptation hors ligne, indépendamment du dépôt de démonstration.
