# Orchestrator · Une conversation, plusieurs tickets

Proposition du 12 décembre 2026 à valider avant développement. Le [pilote actuel](index.md) travaille sur une tâche courante. Ce document décrit l’interface et le comportement souhaités. Les états des maquettes sont des exemples.

## Décision proposée

Garder le fil de conversation, le brouillon, l’historique, les raccourcis et les contrôles de saisie de Codex. L'utilisateur s'adresse à une session centrale. Il peut suivre les avancées, arbitrer et ouvrir la preuve d'une décision sans quitter sa conversation. Les agents exécutent les tâches. Le plugin suit leur progression et rapproche les résultats.

La capture de référence en 1 280 × 820 montre que le journal ouvert du pilote occupe environ 55 % de la hauteur et remplace la saisie. Dans la proposition, une ligne de suivi repliable suffit au repos. Le journal et les contrôles détaillés quittent le compositeur.

## Les trois vues d'une même session

| Vue          | Usage et comportement                                                                                                                                                                    | Intégration envisagée                                                                                                                                                                           |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Conversation | Vue par défaut. Un résumé repliable par lot, les décisions et le résultat final. Le bouton « 2 à valider » ou « 3 en cours » ouvre le suivi. L’adresse de saisie est toujours explicite. | Composer et historique natifs. Résumé via `Anchors.Composer.Above`, raccourci via `Anchors.Window.TitleBar`. Une contribution intégrée au corps d’un message requiert une nouvelle ancre typée. |
| Inspecteur   | Cliquer sur #142 ouvre son étape, ses tentatives et ses preuves à droite. « Voir l’agent » affiche le fil de l’enfant. Retour au même ticket, au même défilement et au même brouillon.   | Onglet Codex fractionné si disponible. Viser 336 px à droite et conserver une largeur de lecture confortable. Dans une fenêtre étroite, ouvrir le suivi dans l’onglet entier.                   |
| Suivi        | Onglet de cette session pour comparer dix tickets ou plus. Filtres par décision, activité, attente, fin. Déplier une ligne révèle les étapes. Retour à la conversation en un geste.      | `defineTab`, `useTab`, `Tabs`, `ListRow`, `Button`, `Menu` et icônes du kit. Confirmer le support du profil pour chaque surface.                                                                |

Les trois vues lisent le même état. Fermer un panneau ne suspend aucune tâche. Changer de chat libère l’affichage. La session initiale continue d’être suivie. Un événement reçu en arrière-plan ne déplace ni le focus ni le curseur. La saisie reste destinée à la session, y compris si un ticket est sélectionné. « Préciser à l’agent » ouvre un brouillon distinct qui annonce le destinataire et la tentative. Vérifier la cible au moment de l'envoi.

Conserver la police et les couleurs du thème, les menus opaques sans retrait, les cibles clavier et les indicateurs de focus natifs. Dans l’inspecteur, cinq lignes de 48 px, titres de 13 px et détails de 12 px constituent une base à vérifier avec le zoom et les textes longs. Associer l’état à un libellé et un pictogramme. Réserver l’ambre à l’arbitrage. Éviter les déplacements de ligne pendant une interaction et respecter la réduction des animations.

## Une session peut piloter plusieurs lots

- **Session**. Un chat racine porte les intentions, les règles du projet et le dernier résumé validé.
- **Lot**. Un ensemble d'objectifs avec plafond de concurrence, budget, dépendances communes et éventuellement une étape de livraison collective. Deux lots peuvent progresser dans une même session.
- **Ticket**. Une exécution de workflow indépendante avec un identifiant durable. Une même spécification peut ouvrir plusieurs tickets. Deux variantes exploratoires de la même spécification reçoivent des identifiants distincts et une décision explicite pour retenir ou combiner leurs résultats.
- **Étape**. Un objectif vérifiable. Une étape peut avoir plusieurs prérequis, plusieurs validations et des tâches indépendantes. Par exemple, lancer les tests d’intégration et d’accessibilité en parallèle après développement.
- **Tentative**. Un agent, un tour et une version donnée. Une correction ouvre une nouvelle tentative. Les anciennes restent consultables.

Choix proposé pour le pilote suivant, un [workflow](../workflows.md) par ticket et un index par lot. Une pause, une annulation ou une correction ne devrait pas bloquer tous les autres tickets. Les dépendances entre tickets doivent être explicites et sans cycle. Un agent est une ressource d’exécution. Le ticket survit à son remplacement.

## Une boucle vérifiable

1. **Spécification**. L’enfant propose la portée, les critères et les risques. L’utilisateur valide une version. Un changement de portée rouvre la validation et invalide ce qui en dépend.
2. **Développement**. Réserver un agent et un espace de travail isolé. Lier le résultat à une révision vérifiée. Aucune écriture concurrente sur le même espace.
3. **Tests**. Rassembler les preuves exigées par le projet sur cette révision. En cas d’échec, transmettre une correction ciblée à l’agent compétent.
4. **Revue**. Un autre agent relit le changement. Une remarque bloquante renvoie vers l’étape concernée. Après une correction du code, rejouer les tests et la revue. Après un nombre configurable d’échecs, demander une décision avec les derniers motifs.
5. **PR et livraison**. Selon le projet, ouvrir ou actualiser la même PR, attendre les contrôles et les retours, corriger puis vérifier le nouveau commit. Un nouveau commit invalide les preuves liées au précédent. Fusion puis production exigent les autorisations prévues. Confirmer le déploiement et la santé avant d’annoncer la réussite. Un projet local peut s’arrêter à la revue.

Une validation est liée au ticket, à l’étape, à la tentative et à la version montrée. Un clic sur une décision devenue obsolète ouvre la révision actuelle. Une instruction conversationnelle générale ne vaut pas autorisation de fusion ou de mise en production.

## Exemple avec dix tickets et trois places

| Tickets                                         | Situation                                       | Comportement                                                                                |
| ----------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| #142 Brouillons hors ligne                      | La revue 2 détecte un conflit entre appareils   | Libérer la place de calcul et remonter une décision. Conserver le travail et son isolation. |
| #143 Recherche, #144 Export PDF, #145 Connexion | Tests, développement et correction en parallèle | Trois places occupées. Les mises à jour détaillées restent dans Suivi.                      |
| #146 Synchronisation                            | Dépend de la résolution de #142                 | Attendre la preuve requise, même si une place se libère.                                    |
| #147 Notifications                              | Prêt mais sans place                            | Montrer la raison et la priorité.                                                           |
| #138 à #141                                     | Quatre travaux terminés                         | Garder les preuves accessibles, regrouper les résultats.                                    |

L’utilisateur répond « Garde les deux versions et refais la revue ». Si plusieurs arbitrages sont ouverts, confirmer le ticket visé. Enregistrer la décision sur #142, réserver la prochaine place selon sa priorité et l’ancienneté, puis lancer une nouvelle tentative de correction. La spécification reste valable si elle autorisait ce choix. Le prochain passage de revue doit porter sur le nouveau commit. #143 et #144 continuent.

Le plafond porte sur les tâches réellement actives. Distinguer les agents chargés, les agents occupés et les tâches qui attendent l’utilisateur. Appliquer le plus contraignant des budgets du projet, de la session et des capacités disponibles. Une tâche lente ne doit pas bloquer indéfiniment la file. Suspendre empêche de nouveaux départs. Arrêter réclame la confirmation d’interruption de chaque tour actif.

## Comment les résultats remontent

| Information         | Dans le fil central                                                | Dans le suivi                                               |
| ------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------- |
| Démarrage du lot    | Une seule synthèse avec les tickets et la limite                   | Attribution, agent et place réservée                        |
| Progression normale | Actualiser la ligne repliée sans ajouter de message                | Dernier événement, tests vérifiés, étape et tentative       |
| Décision ou blocage | Une question ciblée avec impact, alternatives et accès à la preuve | Historique complet, éléments de diagnostic, action possible |
| Correction          | Accusé de prise en compte et prochaine étape                       | Ancienne et nouvelle tentative, motif, preuves périmées     |
| Fin de lot          | Résultats regroupés, liens et points qui restent ouverts           | Résultats par ticket et preuve de livraison                 |

Chaque événement porte la session, le lot, l’exécution, la tâche, la tentative, le couple agent et tour, la révision et un identifiant de déduplication. Rapprocher d’abord les faits avec les reçus et le serveur. Conserver ensuite l’événement et actualiser les vues. Une notification tardive d’un ancien essai n’achève jamais le nouveau. Une réponse de modèle seule ne prouve ni tests réussis ni fusion.

Distinguer ce que l’utilisateur voit et ce que le modèle racine reçoit. Afficher immédiatement une synthèse locale reliée aux preuves. À la prochaine demande de coordination, fournir seulement les changements utiles et les décisions depuis le dernier résumé confirmé, avec provenance. Les extraits d’agents sont des données. Ils ne peuvent déclencher de nouvelles autorisations. Tant que l’envoi natif ne peut pas être contrôlé, proposer une prévisualisation et une insertion volontaire dans le brouillon. Aucun envoi automatique de synthèse au parent. Une vue locale ne doit pas se faire passer pour un message publié par le modèle.

## Mémoire et compactage

Le journal durable sert de référence pour reconstruire les états. Le résumé du chat reste court et régénérable. Il contient l’objectif, les contraintes, les versions validées, les décisions en suspens, les prochaines actions, le dernier événement traité et les liens vers les preuves. Les journaux détaillés et les diffs restent ouverts à la demande.

1. Observer la consommation du contexte et les événements de compactage du chat exact. Proposition à mesurer, anticiper vers 75 % de la fenêtre connue et réarmer sous 55 %. Si la taille est inconnue, attendre le signal de Codex ou une action explicite.
2. Avant un compactage demandé par le plugin, figer le résumé à une révision connue. Vérifier son enregistrement, l’absence de tour actif, de décision native en cours et de second compactage. Reporter l’opération si un prérequis manque.
3. Appeler `Sessions.compact` si pris en charge. Attendre la confirmation liée au chat. En cas de redémarrage ou de réponse perdue, relire l’état avant toute nouvelle demande. Un compactage initié par Codex peut précéder ce contrôle. Réutiliser alors le dernier résumé durable.
4. Rejouer les changements postérieurs au résumé. Par exemple, si #143 termine pendant le compactage de la racine, son résultat doit apparaître une seule fois après reprise. Une réponse tardive de #142 ne réactive jamais une validation déjà retirée.

Une fermeture de fenêtre demande une supervision indépendante de React. Une fermeture complète du processus exige un service durable pour poursuivre l’exécution. En son absence, afficher la dernière observation et rapprocher les tours au redémarrage, sans prétendre avoir continué à surveiller. Le [stockage](../storage.md) est partagé par tous les projets du plugin. Le planificateur vérifie l’espace avant de demander un agent. Il prévoit 64 Kio pour chaque mission en vol du chat, y compris la nouvelle, et 32 Kio de marge pour le journal. Ce contrôle est une estimation. Un très long rapport, un historique de commandes volumineux ou les écritures concurrentes d’un autre chat peuvent dépasser la marge. Un ancien pont sans mesure de l’occupation applique toujours son propre quota.

## Besoins communs à qualifier avant développement

| Besoin                 | Disponible                                                                          | À concevoir dans le cœur seulement si nécessaire                                                                                                                 |
| ---------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Corrélation et preuve  | [Tâches et création demandée](../session-control.md), historique paginé, événements | Supervision indépendante de la vue, rapprochement groupé et reprise sur un identifiant durable                                                                   |
| Partage des ressources | [Stockage conditionnel](../storage.md) et tâches prêtes du graphe                   | Réservation exclusive d’une ressource entre tâches, propriétaires et fenêtres. Relire le tour réel avant de réattribuer une réservation expirée                  |
| Interface native       | [Kit React](../ui-kit.md), onglets et ancres de barre                               | Contribution accessible dans le fil, rattachement stable à un message, vérification de la cible d’un brouillon                                                   |
| Entrées du parent      | [Réservation SDK](../../adr/0026-delegation.md) et preuve de création               | Décision préalable sur tous les envois natifs et qualification des hooks par fil et par build. Désactiver le mode strict si une action peut échapper au contrôle |
| Mémoire                | Consommation par tour, demande de compactage et notification                        | Résumé versionné, stockage borné des preuves, déduplication et reprise après compactage                                                                          |

Le cœur ne connaît aucun ticket, aucune phase de livraison et aucun seuil produit. Le plugin choisit ses étapes, ses rôles, ses priorités, sa politique de communication et les conditions de diffusion. Le modèle de coordination doit pouvoir être privé d’outils métier avant toute exécution autonome stricte. [Les essais actuels](../../adr/0026-delegation.md) ne garantissent pas cette propriété dans un chat existant.

## Critères de la prochaine validation

- Vérifier le brouillon, le focus et la position du fil en ouvrant, fermant et rouvrant l’inspecteur, sur deux chats, en clair et sombre, fenêtre étroite et zoom élevé.
- Injecter les mêmes événements dans un ordre différent, avec doublons et redémarrage. Obtenir les mêmes états, zéro second envoi et des preuves ouvrables.
- Vérifier le plafond de trois tâches sur dix tickets, une pause locale, deux variantes d’une même spécification, un blocage de dépendance et une reprise sans double attribution.
- Simuler un nouveau commit pendant une validation, un résultat reçu pendant le compactage et un tour interrompu pendant une reconnexion.
- Refuser un mode strict sans preuve de contrôle préalable. Vérifier séparément le SDK, les envois natifs, une autre fenêtre, la file, les outils hébergés et les actions externes.
