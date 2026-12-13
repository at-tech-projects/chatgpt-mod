# Spec — Développer des plugins complexes

État et cible du 12 décembre 2026. La [référence publique](plugin-api.md) et [l’ADR 0025](../adr/0025-sessions-et-workflows.md) décrivent la séparation entre les primitives du cœur et les parcours métier.

Le premier cas d’usage est [Orchestrator](orchestrator/index.md). Un utilisateur doit pouvoir piloter un travail sur plusieurs jours, changer de conversation, fermer Codex et reprendre au même point. Un autre plugin, par exemple une bibliothèque de prompts, doit pouvoir utiliser le stockage et la recherche sans embarquer l’orchestration.

## Répartition des responsabilités

[La règle d’or](../adr/0006-regle-d-or.md) vaut aussi pour un plugin de plusieurs milliers de lignes. Son auteur déclare des capacités, compose des vues React avec le kit et écrit son métier en TypeScript et Effect. Le cœur possède les sélecteurs, le protocole Codex, les transports, les chemins locaux, les secrets et la compatibilité des builds. Un plugin ne reçoit ni nœud DOM, ni canal IPC, ni objet Electron, ni accès brut à l’app-server pour implémenter ces nouvelles capacités.

| Besoin                     | Disponible dans le dépôt                                                                                    | Étape ultérieure                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Interface par conversation | [Remplacement React réversible](session-surfaces.md), ancres, onglets et panneaux                           | Qualifier les nouveaux builds et étendre les surfaces        |
| Données                    | [Documents versionnés](storage.md), migrations explicites et écritures conditionnelles                      | Portabilité et restauration des données                      |
| Durée de vie               | [Tâches déléguées](session-control.md), reçus durables, réservation par scope, observation et rapprochement | Supervision indépendante de la page pour tous les travaux    |
| Réseau et fichiers         | Appels Codex couverts par des services typés                                                                | Connecteurs, accès bornés et révocables                      |
| Dépendances                | React, Effect, SDK et kit partagés                                                                          | Bibliothèques métier après validation                        |
| Agents                     | [Sessions et tours](sessions.md), [coordination ordinaire, filiation et reçus](session-control.md)          | Qualifier les autres profils Desktop et versions du serveur  |
| Workflows                  | [Graphe générique](workflows.md), preuves, corrections, pause, reprise et annulation                        | Intégrations de livraison propres à chaque projet            |
| Distribution               | [Registre local signé](registry.md) et ajout atomique par nom                                               | Isolation, révocation à l’exécution et distribution distante |

Un plugin choisit ses étapes, ses rôles et ses conditions. Le cœur n’impose aucune séquence de travail. Un éditeur de prompts peut employer le stockage seul, un explorateur d’agents peut se limiter à la lecture des sessions et un autre plugin peut construire un parcours entièrement différent.

## Exemple de plugin de relecture terminologique

Le plugin « Glossaire » recherche les termes ambigus d’un extrait choisi. Il exige un parent protégé et la création d’un enfant sans tour du parent. Il utilise `inject: [Sessions, Storage]` sans dépendre d’un gestionnaire de tickets, d’un graphe de livraison ni d’une copie Git.

**Cet exemple vise un hôte compatible simulé avec `@chatgpt-mod/sdk/testing`.** Sur le service officiel, la preuve reste `blocked` ou [`guarded`](parent-hooks.md) et `spawnChild` est absent. L’exemple s’arrête au premier contrôle, avant de prendre un verrou ou d’envoyer du texte. `createProtected` renvoie également `blocked` sans créer de chat. Le plugin peut toujours afficher ses résultats enregistrés, indépendamment de l’ouverture du mode de relecture.

La fonction reçoit l’identifiant du parent choisi. Elle vérifie la protection pour cette cible précise, réserve le parent puis vérifie de nouveau avant chaque envoi. Un plugin qui autorise un tour de coordination ordinaire doit recueillir l’accord de l’utilisateur pour ce mode distinct. Le refus du mode strict ne déclenche jamais cette opération.

```ts
import { openAgentJobs, rootAgentScope, SessionError, Sessions } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

export const openGlossary = (parentId: string) =>
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const verify = Effect.gen(function* () {
      const proof = yield* sessions.protection(parentId)
      if (proof.chatId !== parentId || proof.status !== "protected" || !sessions.spawnChild) {
        return yield* new SessionError({
          reason: "unavailable",
          message: "La relecture exige un parent protégé et la création directe d’un enfant.",
        })
      }
    })

    yield* verify
    yield* sessions.requireDelegation(parentId)
    yield* verify
    const scope = yield* rootAgentScope(sessions, parentId)
    const jobs = yield* openAgentJobs(scope)

    return (attemptId: string, excerpt: string) =>
      Effect.gen(function* () {
        const jobId = "glossary/" + attemptId
        if (yield* jobs.read(jobId)) return yield* jobs.reconcile(jobId)
        yield* verify
        const child = yield* jobs.spawnAgent("reader/" + attemptId)
        yield* verify
        return yield* jobs.dispatch(jobId, child.id, "Relève les termes ambigus.\n" + excerpt)
      })
  })
```

Ouvrir `yield* openGlossary(parentId)` une fois dans la portée du mode de relecture. Conserver cette portée tant que la fonction retournée est utilisée. Le plugin choisit une clé de tentative stable et non vide pour un extrait et sa révision. Il l’enregistre avant l’envoi et appelle la fonction sur demande. Une correction de l’extrait constitue une nouvelle tentative. Un délai dépassé conserve la clé existante.

La première lecture cherche une tâche déjà attribuée. Cela permet de reprendre son suivi même si l’enfant travaille encore. Une création confirmée sans attribution peut être retrouvée grâce à la clé `reader/<attemptId>`. Une réponse perdue avant confirmation du reçu impose de suspendre l’envoi. Une absence de réponse ne permet pas de savoir si l’opération a eu lieu.

Pour suivre plusieurs extraits, conserver l’association entre `job.id`, `job.agentId` et `job.turnId`. Filtrer les notifications `Sessions.onEvent` selon ces identifiants, indépendamment du chat affiché. Après `completed`, le plugin peut conserver le résultat via [openAgentEvidence](plugin-api.md) et décider lui-même quels termes retenir. La fermeture d’une vue ne confirme aucune interruption.

### Vérifications à reproduire

Suivre le guide [Tester les plugins](testing-plugins.md) et distinguer les scénarios suivants.

- Avec `makeTestSessions()` sans surcharge, vérifier que le refus laisse la lecture disponible, sans réservation, création ni envoi.
- Pour simuler un hôte compatible, fournir un contrôle `protection` positif pour le parent exact, un `spawnChild` qui rend un identifiant distinct et un `read` qui confirme la filiation, le projet et les états libres. Faire échouer le test si `requestAgent` est appelé ou si `startTurn` vise le parent.
- Retirer la protection entre la création et l’attribution. L’enfant ne doit recevoir aucun extrait. Partager `fakeStorage()` entre deux ouvertures pour vérifier qu’une même tentative ne crée pas un deuxième lecteur.
- Avec `testCore`, changer de chat pendant la création et simuler une [navigation](plugin-api.md) indisponible. Conserver la cible initiale, sans relancer la création ni envoyer de texte au chat visible.

Ces tests établissent le comportement du plugin face aux réponses simulées. Sur un chat libre, même si le SDK adresse correctement la consigne à un enfant, une action du parent peut encore écrire dans le projet. Voir les [limites par opération](session-control.md).

## Un même contrat du manifeste à l’exécution

Conserver `definePlugin` et ses dépendances `inject`. Distinguer une dépendance technique d’une autorisation donnée par l’utilisateur. Le build produit un manifeste déterministe à partir d’une déclaration unique. Exemple **proposé** pour le lot local, sans réseau ni droits GitHub.

```json
{
  "id": "orchestrator",
  "name": "Orchestrator",
  "version": "0.1.0",
  "protocol": 2,
  "capabilities": {
    "required": [
      "agent.view.replace",
      "turn.route",
      "agents.delegate",
      "storage.private",
      "jobs.local"
    ],
    "optional": ["repository.read", "pullRequest.create", "pullRequest.merge", "deployment.request"]
  },
  "storageVersion": 1
}
```

Le `2` illustre une évolution incompatible du protocole actuel. Le contrat final incrémente `PROTOCOL_VERSION` lors de sa livraison. Un ancien chargeur doit refuser ce manifeste. Le nouveau chargeur conserve le comportement des plugins locaux v1 de confiance sans leur attribuer les nouveaux droits. Un identifiant en double, un protocole inconnu ou un manifeste invalide empêchent toute évaluation du bundle concerné.

1. Le cœur compare le manifeste, les capacités prouvées pour ce build et les autorisations accordées pour ce plugin et ce projet. L’écran Mods explique chaque besoin et ce qui sera envoyé à l’extérieur.
2. Un droit obligatoire absent laisse le plugin inactif avec un motif. Un droit optionnel absent masque ou désactive uniquement l’action concernée. Toute extension de droits exige un nouvel accord.
3. Le cœur attache l’identité du plugin à chaque opération. Il vérifie portée, schéma, taille et droit au moment de l’effet, y compris pour un travail repris. Le plugin ne choisit jamais son identité d’appelant. Une révocation annule les opérations annulables, suspend les suivantes et signale les effets déjà partis.
4. Les retours distinguent `Unsupported`, `PermissionDenied`, `Conflict`, `QuotaExceeded` et `Unavailable`. Le SDK expose les mêmes résultats dans `testCore`. Aucun échec silencieux ni répétition automatique d’une écriture externe ambiguë.

**Limite de confiance.** Un bundle JavaScript dans la page de Codex partage son environnement. Les règles de lint et les contrôles du pont ne suffisent pas à contenir du code hostile. Cette étape reste réservée aux plugins locaux de confiance. Avant toute distribution de code tiers, démontrer l’isolation de l’exécution et du rendu, avec médiation de chaque accès privilégié. Un test doit prouver qu’un bundle malveillant ne peut pas lire la page, appeler le pont hors droit ou usurper un autre plugin.

## Capacités à construire à la demande

### Données et exécution

- `Storage` fournit lecture, écriture conditionnelle par révision, liste paginée et transaction sur des données validées par Schema. Espace privé par profil, plugin et projet, clés de conversation explicites. Le cœur choisit le moteur local. Les réglages restent dans `Settings`. Aucun secret dans les deux espaces.
- Fixer un quota affiché dans Mods. Une migration s’applique sur une copie, vérifie le nouveau schéma puis bascule atomiquement. En cas d’échec, conserver l’état lisible par l’ancienne version et proposer une restauration. Désactiver conserve les données. Effacer est une action distincte et confirmée.
- `openAgentJobs(scope)` réserve les demandes de création et d’attribution par écriture conditionnelle, y compris entre deux fenêtres. La réservation du parent par `requireDelegation` reste locale à l’hôte. Un service général d’exécution en arrière-plan avec reprise de bail reste à concevoir. Au redémarrage, rapprocher les intentions des résultats déjà produits avant tout nouvel essai.
- La durée de vie maximale est celle de la copie ouverte. Fermer une vue détache son abonnement. Quitter la copie enregistre la progression et libère les ressources. Aucun démon permanent. Le cœur exécute les opérations privilégiées définies par le SDK, aucun code de plugin ne se charge dans le processus principal.
- `Files` donne accès aux seuls fichiers sélectionnés ou à une racine autorisée, avec droits de lecture et d’écriture distincts. Refuser toute sortie de portée, y compris via jonction Windows, lien ou changement de cible. Préférer un accès structuré au dépôt pour les changements de code.

### Connecteurs et dépendances

- Commencer par des opérations métier typées de lecture des contrôles, création de PR, fusion et demande de déploiement. Chaque écriture a son propre droit. La configuration du projet ne peut accorder aucun droit. Les secrets restent chez le connecteur du cœur.
- Pour un besoin hors connecteur, `Http` prend un identifiant de destination déclaré, une méthode autorisée, un chemin relatif et des données validées. Le cœur contrôle l’origine HTTPS, la résolution, chaque redirection, les délais et la taille. Refuser par défaut les destinations locales ou privées, les cookies de Codex et les redirections hors périmètre. Annulation par scope et journaux sans corps, jetons ni URL sensible.
- Autoriser au cas par cas les bibliothèques métier pures compatibles avec le navigateur. Versions exactes, verrouillage des dépendances transitives et analyse du bundle. Refuser modules natifs, scripts d’installation et chargement de code distant. React, Effect, le SDK et le kit gardent une instance partagée. Tester l’échec du build si un plugin contourne les imports autorisés.

### Rendu et conversations

Le cœur prend en charge les [contrats de session](orchestrator/index.md) et la restauration de la vue native. Une page secondaire doit recevoir le thème courant et les données filtrées de son propriétaire. Si ce dernier disparaît, elle passe en lecture seule. La restauration des onglets préserve leur ordre. Le focus, les raccourcis et les menus au clavier font partie du contrat. Pour une conversation sans identifiant stable, afficher l’état indisponible jusqu’à création du chat.

Toute capacité suit le même chemin. Définir le contrat public dans `packages/sdk` et son double dans `@chatgpt-mod/sdk/testing`, puis implémenter la partie propre à Codex dans `packages/codex-adapter`. Le pont validé relève de `packages/protocol` et `packages/loader`. Garder `packages/runtime` indépendant du DOM et des détails de Codex. L’hôte ferme les scopes Effect à la désactivation. L’adaptation d’un nouveau build doit laisser le code du plugin inchangé.

## Ordre de livraison et critères de sortie

| Lot               | Démonstration requise avant de passer au suivant                                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0. Compatibilité  | [Qualification du build](compatibility.md) sur profil jetable, absence d’écriture dans la configuration partagée, erreur détectée pour chaque mutation témoin                                                                              |
| 1. Faisabilité    | Sur deux chats synthétiques, une vue React remplace la zone agent du premier, un envoi est consommé une seule fois et un véritable enfant est suivi. Si le contrôle des outils du parent est impossible, le mode strict reste indisponible |
| 2. Continuité     | Manifeste, droits, stockage et exécution locale. Rejouer un arrêt entre intention et réponse, une ouverture dans deux fenêtres, une migration ratée et une révocation                                                                      |
| 3. Plugin pilote  | Parcours spécification → développement → tests → revue, avec une correction, un arrêt et une reprise. La session classique reste intacte                                                                                                   |
| 4. Intégrations   | Simuler PR, contrôles, fusion et déploiement avec les doubles du SDK. Vérifier les refus, la perte d’autorisation et les réponses ambiguës. Valider chaque connecteur réel séparément sur un projet de test autorisé                       |
| 5. Généralisation | Éprouver stockage et dépendances avec un second plugin. Ajouter HTTP et fichiers à mesure qu’un usage justifie chaque droit. Prouver l’isolation avant d’ouvrir la distribution                                                            |

## Installation depuis le registre

La commande du [registre local signé](registry.md) est `codex-mod add <plugin_name>`. Le patcher conserve le nom `chatgpt-mod`.

```powershell
codex-mod add orchestrator
```

Le contrat cible inclut également les droits étendus et mises à jour du protocole suivant. Les plugins v1 sont réservés au code local de confiance.

1. Résoudre le nom exact dans le registre de confiance. Refuser les chemins, URL et identifiants invalides avant tout accès au disque ou au réseau. Une entrée absente ou révoquée laisse le profil intact.
2. Choisir la dernière version compatible avec le protocole et les capacités qualifiées du cœur. Vérifier l’éditeur, la signature, l’empreinte du contenu et la correspondance entre l’identifiant demandé et le manifeste.
3. Présenter les droits nécessaires avant activation. Conserver un éventuel refus déjà enregistré dans Mods. Une installation ne doit jamais réactiver silencieusement un plugin désactivé.
4. Préparer le bundle hors du dossier parcouru par le chargeur puis le publier par renommage atomique. Un second ajout du même contenu est sans effet. Un contenu différent, une collision ou une installation interrompue ne doivent écraser ni l’installation active ni ses données.
5. Afficher l’identifiant, la version, l’état d’activation et le moment de prise en compte. Vérifier le chargement dans un profil de test. Une mise à jour ultérieure doit permettre de restaurer la version précédente et ses données.
