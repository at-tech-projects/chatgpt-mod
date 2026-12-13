# Plusieurs agents pour une même étape

**Cadrage parallèle disponible.** Le [suivi multi-ticket](orchestrator-multi-ticket.md) propose un cadrage simple par défaut, ou deux à quatre spécialistes par projet. Le choix est enregistré au lancement de chaque ticket. Une modification ultérieure s’applique aux nouveaux tickets. Le graphe du SDK permet à d’autres plugins de définir leurs propres dépendances. Dans Orchestrator, le développement, les tests et la revue restent séquentiels par ticket.

## Exemple de cadrage

Un ticket de synchronisation hors ligne demande une seule spécification. Quatre agents étudient le modèle de données, l’interface, les cas de perte de connexion et les tests. Ils lisent la même révision. Chacun rend un résultat court et une preuve consultable. Un cinquième agent rapproche ces résultats et signale les désaccords. L’utilisateur valide une seule version de la synthèse. Aucune modification du produit ne démarre avant cette décision.

Si l’interface change, l’opérateur peut redemander la contribution Expérience avec une note avant validation. La synthèse attend alors cette nouvelle version. Un résultat tardif de l’ancienne tentative reste dans l’historique. Il ne valide ni la nouvelle tentative ni un autre ticket.

## Responsabilités

| Couche       | Décisions et garanties attendues                                                                                                                                                                                                                                                        |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex        | Crée les enfants natifs, exécute leurs tours et fournit les événements. L’adaptateur confirme le parent, le modèle et la protection avant chaque lancement.                                                                                                                             |
| SDK          | Représente des travaux avec dépendances sans cycle. Propose les affectations selon le budget, réserve les copies, rapproche les reçus, rejoue les transitions et expose l’état, l’interruption et le recadrage ciblé. Aucune notion de ticket, de test ou de revue dans ces primitives. |
| Orchestrator | Choisit les spécialistes, les entrées, les dépendances, les conditions de synthèse et les validations. Une boucle de correction crée une nouvelle tentative bornée.                                                                                                                     |
| Interface    | Affiche le nombre de contributions reçues dans la ligne de l’étape. Déplier révèle les missions, leur état et la preuve de chacune. Le détail plein écran cible un agent et un tour. Le résumé du chat montre la décision et les blocages.                                              |

## Invariants

- Une clé stable relie le projet, le plugin, le parent, l’exécution du ticket, l’étape, la tentative et la mission. Les reçus ajoutent l’agent et le tour confirmés. Un redémarrage, une seconde fenêtre ou une réponse perdue ne créent aucun doublon. Une création ambiguë suspend la mission jusqu’au rapprochement.
- Les dépendances sont logiques. Le parent contrôlé délègue directement chaque mission. Aucun descendant ne reçoit le droit de créer une autre génération d’agents. L’absence de preuve du contrôle requis bloque le lancement. Le parent ne produit ni fichiers ni commits.
- Chaque mission consomme une place du budget commun aux sources de la même conversation. Les [règles du SDK](workflows.md) privilégient les tickets ayant le moins de missions en cours. Avec deux places et deux tickets, le premier cadrage ne doit pas monopoliser les deux. Une validation en attente libère sa place.
- Chaque agent part du SHA enregistré, avec une copie distincte et des droits adaptés. Les spécialistes et la synthèse du cadrage parallèle exigent [un tour en lecture seule](readonly-worktrees.md). Des écritures parallèles exigeraient des branches isolées puis un seul agent d’intégration. Toute divergence ou tout conflit bloque le relais. Les tests et la revue doivent porter sur le résultat intégré.
- La pause empêche les nouveaux départs. L’arrêt se propage à toutes les missions actives du périmètre et attend leur confirmation. Après sauvegarde du résultat, la destruction confirmée libère uniquement la copie propre associée. Conserver les données en cas de doute.
- La synthèse cite les versions des contributions requises. Une modification invalide les résultats qui en dépendent et la validation correspondante. Le journal conserve les preuves complètes. Le point de reprise conserve les références de mission, l’état et le passage. Le journal conserve les versions et les décisions.

## Validation

Le [scénario sans IA](../../plugins/orchestrator/test/parallel.e2e.test.ts) vérifie la répartition des missions, le redémarrage, la correction ciblée, la pause et l’arrêt. L’[essai Windows](orchestrator-corrections.md) a conduit deux tickets de deux spécialistes chacun jusqu’à la revue locale. Le redémarrage et la reprise manuelle ont été nécessaires après deux refus explicites de création d’agent.

## Matrice de vérification

1. Dans le simulateur, faire avancer deux tickets avec quatre spécialistes chacun et deux places. Vérifier la répartition, l’ordre variable des réponses, les doublons, la perte d’une fenêtre et une pause en plein cadrage.
2. Relancer un seul spécialiste. Rejeter une ancienne preuve, une validation périmée et un recadrage visant l’ancien tour. Vérifier la synthèse et la sélection au clavier dans les deux thèmes.
3. Sur un dépôt jetable, confirmer les filiations et l’isolation des copies. Interrompre un agent et vérifier que les autres continuent. Reprendre à froid, comparer le SHA et les preuves et vérifier le nettoyage.
4. Avant toute écriture parallèle, provoquer une collision, refuser une intégration incertaine et vérifier la reprise après résolution explicite. Aucun envoi vers un dépôt distant ni déploiement dans ce scénario.
