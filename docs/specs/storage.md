# Stockage métier des plugins

Un plugin injecte `Storage` pour enregistrer des documents qui doivent survivre au rechargement et à la fermeture de la copie. Les préférences de l’utilisateur restent dans [Settings](plugin-api.md). Aucun de ces espaces ne convient aux secrets.

## Un document par unité de travail

Le client renvoyé par `openStorage({ projectId, chatId })` expose en lecture `plugin`, l’identifiant fourni par le contexte du plugin. Le SDK s’en sert pour revérifier la propriété de la copie Git lors d’un [envoi encadré](parent-hooks.md). Cet identifiant seul ne vaut pas autorisation.

Le plugin choisit une clé stable, un numéro de version positif et un codec Effect Schema dont la forme encodée est compatible JSON. Il regroupe dans le même document les champs qui doivent changer ensemble. Par exemple, une transition d’état et son journal partagent une révision.

```ts
import { defineStore, openStorage } from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

const Draft = defineStore(
  "draft",
  1,
  Schema.Struct({ text: Schema.String, journal: Schema.Array(Schema.String) }),
)

// Dans le setup d’un plugin qui déclare inject: [Storage].
const edit = (projectId: string, chatId: string, text: string) =>
  Effect.gen(function* () {
    const db = yield* openStorage({ projectId, chatId })
    return yield* db.transaction(Draft, (previous) => ({
      text,
      journal: [...(previous?.journal ?? []), "edited"],
    }))
  })
```

Dans un composant React monté par le plugin, `useStorage({ projectId, chatId })` donne le même client. Le SDK prend l’identité dans `PluginContext`. Un changement d’onglet ne redirige aucune opération déjà liée à un client.

- `projectId` est obligatoire. Utiliser une identité de projet stable, qualifiée par l’hôte si plusieurs hôtes partagent le même profil.
- `chatId` est obligatoire. Une chaîne désigne une conversation précise. La valeur `null` réserve une clé au projet entier. Si un chat n’a pas encore d’identifiant, attendre sa création.
- Chaque identifiant de portée et chaque clé comporte de 1 à 512 unités UTF-16, sans espace en début ou fin. Le plugin suit `PluginId`, limité ici à 120 caractères. Les clés et identifiants de portée ne sont jamais interprétés comme des chemins.

## Opérations

Les opérations renvoient des Effects. La **version** identifie le schéma. La **révision** appartient à une clé dans sa portée et augmente à chaque écriture réussie, migration comprise.

| Appel                                      | Résultat et garantie                                                                                                                                                                                         |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `db.read(Draft)`                           | Renvoie `{ revision, value }`. L’absence donne `{ revision: 0, value: undefined }`. Une erreur de décodage reste une erreur.                                                                                 |
| `db.compareAndSet(Draft, revision, value)` | Exige la révision lue, ou zéro pour créer. Renvoie la nouvelle révision après publication.                                                                                                                   |
| `db.transaction(Draft, update)`            | Lit une copie, exécute une fois une fonction pure synchrone, valide et publie avec la révision lue. Renvoie la nouvelle révision.                                                                            |
| `db.migrate(ancien, suivant, convertir)`   | Exige la même clé et une version supérieure. Décode la version précédente, transforme une copie puis valide et relit le JSON cible avant le CAS.                                                             |
| `db.list({ after, limit })`                | Renvoie `{ keys, nextCursor }` pour cette portée, par ordre lexicographique UTF-16. Curseur exclusif, `null` en fin de liste. Taille par défaut de 50, de 1 à 100. Chaque page reflète une nouvelle lecture. |
| `db.usage`                                 | Effect facultatif qui renvoie `{ usedBytes, quotaBytes }` pour le plugin entier dans ce profil. Chaque exécution relit les compteurs.                                                                        |

La transaction couvre un document. Il faut regrouper les changements interdépendants avant de les publier. Les lectures ne réservent aucun verrou dans le renderer. Une autre fenêtre peut gagner pendant la transformation. Le client de stockage ne relance jamais une écriture ni une fonction de mise à jour.

Une migration rejetée avant publication laisse l’ancienne version lisible. Après succès, une ancienne version du plugin reçoit `VersionMismatch`. Prévoir une sauvegarde séparée avant une migration irréversible. Il n’y a ni restauration automatique ni suppression implicite à la désactivation.

## Mesurer la place disponible

`openStorage(scope)` et `useStorage(scope)` fournissent la propriété `usage`. Elle reste facultative dans `StorageClient` pour les clients existants.

```ts
readonly usage?: Effect.Effect<{
  readonly usedBytes: number
  readonly quotaBytes: number
}, StorageError>
```

Dans un générateur Effect, utiliser `const { usedBytes, quotaBytes } = yield* db.usage` si la propriété existe. La commande `Usage` passe par le même pont et vérifie la même portée et les mêmes droits que `read`. Elle mesure le fichier publié et validé du plugin, tous projets et chats confondus. Elle compte ses octets UTF-8 exacts, y compris les espaces et un éventuel marqueur d’ordre des octets. Un fichier absent donne zéro. La mesure ignore les fichiers temporaires et ne crée ni document ni révision.

`quotaBytes - usedBytes` indique la marge à cet instant. La mesure ne réserve rien. Une autre fenêtre peut écrire avant le prochain CAS. Le plafond renvoyé par le pont fait foi. Un client sans `usage` ou un pont qui répond `Unsupported` laisse la marge inconnue. Seul un `InvalidRequest` du pont sur `Usage` est converti en `Unsupported` pour les anciens loaders. Une portée invalide reste `InvalidRequest` et les autres erreurs sont propagées. Des compteurs incohérents donnent `Unavailable`.

### Compatibilité et rétrogradation

Le nouveau SDK et le nouveau loader portent le plafond partagé à **4 Mio (4 194 304 octets)**. Le protocole v1 et le format du fichier restent inchangés. Aucun changement de build Codex ni migration des données existantes ne sont nécessaires. Un ancien loader conserve son plafond de 1 Mio, même avec le nouveau SDK.

**Avant une rétrogradation**, vérifier la taille et sauvegarder le fichier. Un ancien loader refuse avec `Corrupt` un fichier de plus de 1 Mio (1 048 576 octets), même valide. Revenir au loader récent pour le relire. Aucune purge, troncature ou conversion automatique n’a lieu.

## Erreurs et reprise

Le SDK renvoie `StorageError` avec un champ `code`. Les erreurs du stockage n’incluent ni valeur, ni chemin, ni erreur brute du pont.

| Code               | Conduite à tenir                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `Conflict`         | Relire et comparer avec l’intention. Décider si une nouvelle écriture reste pertinente.                                              |
| `Unsupported`      | Le pont, son canal de stockage ou la commande `Usage` est absent. Désactiver l’action dépendante.                                    |
| `PermissionDenied` | Le plugin est désactivé dans la configuration. Suspendre les opérations.                                                             |
| `InvalidRequest`   | Corriger l’identité, la portée, la clé, la révision, la version ou la pagination.                                                    |
| `InvalidData`      | Vérifier le codec, la valeur et la fonction de transformation.                                                                       |
| `VersionMismatch`  | Relire avec la bonne version et migrer explicitement si nécessaire.                                                                  |
| `QuotaExceeded`    | Réduire les données à écrire. Le plafond du SDK `Storage.quotaBytes` vaut 4 Mio, enveloppe et échappement JSON UTF-8 compris.        |
| `Corrupt`          | Conserver le fichier et examiner une sauvegarde. La lecture refuse notamment les doublons, les formats inconnus et le JSON invalide. |
| `Unavailable`      | Accès disque, configuration ou réponse indisponible ou invalide. Après une écriture, relire avant toute décision.                    |

Après une perte de réponse, une annulation ou le délai de 10 secondes de l’adaptateur, une écriture a pu aboutir. Pour une opération externe, enregistrer une intention avec un identifiant stable avant l’envoi puis rapprocher l’état relu du résultat externe. Le stockage seul ne garantit pas une exécution unique de l’opération externe.

## Dimensionner les preuves d’Orchestrator

Le document JSON est lui-même une chaîne dans le fichier JSON. Un `é` coûte 2 octets en UTF-8 et un guillemet dans un message en coûte 4 après les deux échappements. Le SDK refuse avec `QuotaExceeded` une valeur qui dépasse déjà le plafond à elle seule. Une réponse de lecture aussi volumineuse est invalide et donne `Unavailable`. Le main vérifie la taille finale avec les autres documents, les clés et les révisions.

Dans le [test sur disque temporaire](../../packages/loader/test/persistence/storage.test.ts), **62 preuves archivées** contenant chacune un message ASCII de 16 Kio et une commande courte occupent **1 037 021 octets** avec des identifiants courts. Après ajout d’un autre document de 3 Mio dans une autre portée du plugin, la 63ᵉ capture échoue et laisse le fichier intact. Les reçus, les journaux et les autres chats partagent ce budget. Dans un journal, référencer la tâche et le tour pour éviter de recopier le message.

Avec `Sessions` et `Storage`, appeler `evidence.result(job, observed?)` avant l’archivage. Si la capture échoue, conserver le fil et traiter l’erreur. Le SDK ne tronque aucune preuve et n’évince aucun ancien tour. Après confirmation de l’archivage d’un succès, `evidence.retire(job)` rend la preuve autonome sans libérer sa place. Les arrêts et échecs suivent le [parcours de restitution](agent-retirement.md).

Les preuves d’un parent partagent la clé `agent-evidence` v1. Sur `Conflict` explicite, le service de preuves relit le document et peut refaire jusqu’à deux tentatives conditionnelles. Il réutilise le tour déjà lu, conserve les autres tâches et refuse une preuve concurrente divergente avec `Unconfirmed`. Il ne rejoue ni l’archivage ni une écriture au résultat incertain. Les [tests du SDK](../../packages/sdk/test/agents/agent-evidence.test.ts) vérifient la concurrence et la relecture hors ligne.

## Persistance et confiance

Le protocole v1 reçoit un canal facultatif `chatgpt-mod:storage`. Le main valide chaque requête, relit la configuration et le fichier du plugin sous un verrou commun aux fenêtres. Un fichier de configuration absent conserve le comportement v1 par défaut. Une configuration illisible ou invalide, y compris en UTF-8, bloque l’accès avec `Unavailable`. Seule la fenêtre qui appelle reçoit le résultat. Le contenu métier reste absent des réglages, du démarrage, des diffusions aux autres fenêtres et de `localStorage`.

La racine est `<configFile>.storage`. Deux copies utilisant le même chemin de configuration partagent donc les données. Fournir un chemin distinct par profil. Le main conserve `plugin-<id>.json` sous cette racine et valide l’enveloppe et le JSON. Le codec métier s’exécute dans le renderer. Le main écrit un fichier temporaire exclusif dans le même dossier, le synchronise, le ferme puis le renomme. Une annulation pendant la publication ne libère pas le verrou avant la fin de l’opération. À la reprise, seul le fichier publié fait foi. Un arrêt brutal peut laisser un fichier temporaire ignoré.

Le verrou couvre un processus main. Ne pas partager le même fichier entre processus écrivains indépendants. La reprise suppose un système de fichiers local avec renommage atomique. Elle ne garantit pas la survie à une panne matérielle. Les fichiers sont en clair, avec les droits du profil Windows. Le stockage cible les plugins locaux de confiance. Du JavaScript hostile dans la même page peut appeler le pont directement et usurper un identifiant. Le protocole v1 ne prouve ni l’identité de l’appelant ni ses droits sur le projet ou le chat.

## Tests sans application

`testCore()` possède un double en mémoire. Pour simuler deux fenêtres ou une reprise, passer `testCore({ storage: premier.storage })`. Un test peut aussi injecter `fakeStorage({ quotaBytes, failure })` depuis `@chatgpt-mod/sdk/testing`. Le double annonce le quota injecté et mesure la même enveloppe UTF-8 que le loader. La fonction `failure` renvoie un code à simuler ou `undefined` à chaque opération. Les [tests du client](../../packages/sdk/test/persistence/storage.test.ts) couvrent les anciens ponts et les réponses invalides. Les tests du main utilisent uniquement des dossiers temporaires. Voir aussi les [critères de compatibilité](compatibility.md) et le [contrat des plugins](plugin-platform.md).
