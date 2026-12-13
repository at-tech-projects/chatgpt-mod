# Compactage automatique et reprise des résultats

Le compactage réduit le contexte d’une conversation. Pour retrouver le travail d’un enfant, Orchestrator utilise le journal du projet, le reçu d’attribution et les preuves du tour enfant. Le résumé du parent peut être incomplet ou absent.

## Contrat du SDK

`yield* watchAutoCompaction({ chatId, threshold, rearmBelow, guard, save, resume, onError })` installe un observateur dans le scope courant. Il faut fournir [Sessions](sessions.md) et les services utilisés par les callbacks. L’installation renvoie un Effect de résultat `void`. Les appels existants restent valides.

- `chatId` est une chaîne non vide sans espaces en bordure. Le chat affiché ne change jamais la cible.
- Les seuils sont des fractions finies avec `0 < rearmBelow <= threshold <= 1`. Par défaut, `rearmBelow` vaut `threshold`. Une configuration invalide échoue avec `SessionError` de motif `invalid` avant tout abonnement.
- `guard(thread, stage)` est facultatif. Il reçoit un `SessionThread` relu au repos et l’étape `"save"` ou `"compact"`. Son Effect renvoie un booléen. Un refus reporte la tentative. Une erreur empêche l’envoi.
- `save(turnId)` renvoie un Effect de résultat `void` pour le tour qui a fourni la mesure. Le plugin doit échouer si la sauvegarde durable reste incertaine. Le SDK ne peut pas vérifier son stockage.
- `resume(turnId)` renvoie un Effect de résultat `void` pour le tour **confirmé**, éventuellement différent du tour mesuré. Ce callback doit pouvoir rapprocher les données durables même après un compactage natif sans sauvegarde préalable.
- `onError(error)` est facultatif. Son Effect sans erreur reçoit les erreurs typées de session et des callbacks. Par défaut, le SDK journalise un avertissement générique. Une reprise en échec ne sera pas rejouée sur une notification en double.

## Déclenchement et concurrence

Seule la dernière mesure `last.totalTokens / modelContextWindow` compte. Le cumul de la conversation est ignoré. Une mesure exige un tour identifié, un nombre entier sûr de jetons positif ou nul et une fenêtre entière sûre strictement positive. Une mesure inexploitable annule la candidature courante sans réarmer le seuil.

1. À partir du seuil inclus, attendre la fin du tour observé et la levée de tout statut occupé, notamment une demande d’approbation. Après fermeture, archivage ou suppression, attendre une réouverture et une nouvelle mesure.
2. Relire le chat exact avec `includeTurns: true` avant la sauvegarde puis avant l’envoi. Les deux lectures doivent retrouver le même `sessionId`, un statut `idle` et aucun tour `inProgress`. Un changement de tour, une baisse sous le seuil ou un compactage natif pendant les vérifications invalide la tentative.
3. Demander `Sessions.compact(chatId)`. L’accusé de réception, un délai dépassé ou une réponse perdue ne prouvent pas la fin. La demande reste bloquée jusqu’à confirmation. Un début natif identifié attend sa propre fin.
4. L’adaptateur convertit la fin de `contextCompaction` ou `thread/compacted` en `compacted`. Chaque abonnement présent reprend une fois par tour confirmé. Attendre ensuite une mesure **strictement sous** `rearmBelow`, puis une nouvelle hausse.

Les observateurs d’une même instance de `Sessions` partagent par chat la réservation, les demandes en attente et la mémoire des confirmations et du réarmement. Une seule sauvegarde à la fois peut conduire à un envoi. Chaque plugin reste responsable de sa politique. Fermer le scope interrompt le travail local et libère une préparation non envoyée. Une demande déjà partie reste incertaine.

Ces garanties s’arrêtent à l’instance de service. Deux fenêtres indépendantes ou un nouvel hôte ne partagent pas ce verrou. L’appel de départ ne fournit aucun identifiant de tour à corréler. Sans notification de début, seule une nouvelle confirmation du même chat permet de lever l’attente. Les lectures, le contrôle des droits et l’envoi ne forment pas une opération atomique. La disponibilité des mesures, de la commande et des confirmations dépend de l’adaptateur et du build.

## Orchestrator

Le seuil est de 75 % et le réarmement exige moins de 55 %. Le plugin vérifie deux fois le projet, la racine, la stabilité du suivi et le niveau de contrôle du chat réservé (`protected` ou `guarded`). Une vue occupée, en erreur ou modifiée pendant la sauvegarde bloque l’envoi. Le [contrôle local](parent-hooks.md) conserve ses limites.

Le document `context-checkpoint` v1 est propre au plugin, au projet et au chat. Il contient le tour, la synthèse, les phases, états et affectations des tickets et les tentatives des missions. La révision du ticket et son `jobId` sont facultatifs pour relire les anciens documents. Après écriture conditionnelle, le plugin relit et compare révision et contenu. Conflit, quota dépassé, document absent ou divergent interrompent la tentative. Voir le [stockage](storage.md) pour les limites de persistance et de confidentialité.

### Retrouver la réponse d’un enfant

À la confirmation, le suivi demande une synchronisation. Il rapproche le journal `batch` des reçus et des tours encore accessibles. Il ne restaure jamais une ancienne synthèse par-dessus un résultat plus récent. Si une notification manque, rouvrir le suivi du même projet et du même parent puis actualiser. La reprise reste soumise aux contrôles de la session et des worktrees.

- Pour une attribution connue, `openAgentJobs(scope)` expose `read(jobId)` et `reconcile(jobId)`. Vérifier le parent, l’enfant et le tour de la tentative. Une notification résumée peut nécessiter la relecture du tour complet de cet enfant.
- Pour un travail terminé, ouvrir `const evidence = yield* openAgentEvidence(scope)` puis appeler `yield* evidence.result(job)`. Le SDK conserve les messages publics et les commandes avec leur statut et code de sortie. Les consignes, le raisonnement et la sortie des commandes sont exclus. Jusqu’au retrait confirmé de l’enfant, le SDK confronte la copie à son historique lors des relectures.
- Après capture et retrait confirmé, la preuve enregistrée reste exploitable si l’enfant disparaît. Sans capture préalable ou sans confirmation du retrait, un historique inaccessible peut bloquer la validation. Le compactage du parent ne garantit ni la conservation de l’historique enfant ni sa récupération intégrale.

Le compactage ne publie aucun résultat dans le parent. L’insertion de la synthèse dans le brouillon reste explicite. La réconciliation peut poursuivre les travaux déjà autorisés selon les règles du [workflow](orchestrator/sequences.md).

## Vérification sans moteur

Les [tests SDK](../../packages/sdk/test/sessions/compaction-safety.test.ts) couvrent les sauvegardes concurrentes, l’annulation, les seuils, les notifications tardives et la réouverture. Les [tests du plugin](../../plugins/orchestrator/test/batch/compaction.test.ts) simulent un faux reçu, une perte de contrôle et une réponse enfant manquée puis retrouvée après compactage et redémarrage. Les [tests des preuves](../../packages/sdk/test/agents/agent-evidence.test.ts) vérifient la reprise hors historique. Ces tests utilisent des doubles en mémoire.
