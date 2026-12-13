# Stockage de documents avec Storage

Un plugin injecte `Storage` pour enregistrer des documents qui doivent survivre au rechargement et à la fermeture de la copie. Les préférences de l’utilisateur restent dans [Settings](plugin-api.md). Aucun de ces espaces ne convient aux secrets.

## Un document par unité de travail

Le client renvoyé par `openStorage({ projectId, chatId })` expose en lecture `plugin`, l’identifiant fourni par le contexte du plugin. Avec `projectId`, `chatId` et la clé du document, cet identifiant détermine quelle valeur sera lue ou écrite. Il ne vaut pas autorisation.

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

Dans un composant React monté par le plugin, `useStorage({ projectId, chatId })` donne un client de même portée. Le SDK prend l’identité dans `PluginContext`. Un changement d’onglet ne redirige aucune opération déjà liée à un client.

- `projectId` est obligatoire. Utiliser une identité de projet stable, qualifiée par l’hôte si plusieurs hôtes partagent le même profil.
- `chatId` est obligatoire. Une chaîne désigne une conversation précise. La valeur `null` réserve une clé au projet entier. Si un chat n’a pas encore d’identifiant, attendre sa création.
- Chaque identifiant de portée et chaque clé comporte de 1 à 512 unités UTF-16, sans espace en début ou fin. L’identifiant du plugin suit `[a-z][a-z0-9-]*` et compte au plus 120 caractères. Les clés et identifiants de portée ne sont jamais interprétés comme des chemins.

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

La transaction couvre un document. Il faut regrouper les changements interdépendants avant de les publier. Les lectures ne réservent aucun verrou dans le renderer. Une autre fenêtre peut gagner pendant la transformation. Le client de stockage ne relance jamais une écriture ni une fonction de mise à jour. Une réponse `Written` doit confirmer exactement `revision + 1` pour que le client signale un succès.

Une migration exige un document existant à la version source. Un document absent donne `VersionMismatch`. Une fonction de transformation qui lève une exception ou produit une valeur que le codec cible ne peut pas relire donne `InvalidData`. Pour créer directement à la nouvelle version, utiliser `compareAndSet` avec la révision zéro.

Une migration rejetée avant publication laisse l’ancienne version lisible. Après succès, une ancienne version du plugin reçoit `VersionMismatch`. Prévoir une sauvegarde séparée avant une migration irréversible. Il n’y a ni restauration automatique ni suppression implicite à la désactivation.

## Mesurer la place disponible

`openStorage(scope)` et `useStorage(scope)` fournissent la propriété `usage`. Elle reste facultative dans `StorageClient` pour les clients existants.

```ts
import type { StorageClient } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

export const remainingBytes = (db: StorageClient) =>
  Effect.gen(function* () {
    if (!db.usage) return undefined
    const { usedBytes, quotaBytes } = yield* db.usage
    return quotaBytes - usedBytes
  })
```

Dans un générateur Effect, utiliser `const { usedBytes, quotaBytes } = yield* db.usage` si la propriété existe. La commande `Usage` passe par le même pont et vérifie la même portée et les mêmes droits que `read`. Elle mesure le fichier publié et validé du plugin, tous projets et chats confondus. Elle compte ses octets UTF-8 exacts, y compris les espaces et un éventuel marqueur d’ordre des octets. Un fichier absent donne zéro. La mesure ignore les fichiers temporaires et ne crée ni document ni révision.

`quotaBytes - usedBytes` indique la marge à cet instant. La mesure ne réserve rien. Une autre fenêtre peut écrire avant le prochain CAS. Le plafond renvoyé par le pont fait foi. Un client sans `usage` ou un pont qui répond `Unsupported` laisse la marge inconnue. Seul un `InvalidRequest` du pont sur `Usage` est converti en `Unsupported` pour les anciens loaders. Une portée invalide reste `InvalidRequest` et les autres erreurs sont propagées. Des compteurs incohérents donnent `Unavailable`.

### Compatibilité et rétrogradation

Le SDK et le loader de cette version fixent le plafond partagé à **4 Mio (4 194 304 octets)**. Le protocole v1 et le format du fichier restent inchangés. Aucun changement de build Codex ni migration des données existantes ne sont nécessaires. Installer ce SDK ne relève pas le plafond d’un loader limité à 1 Mio.

**Avant une rétrogradation**, vérifier la taille et sauvegarder le fichier. Un loader dont la limite de lecture est de 1 Mio (1 048 576 octets) ne peut pas relire un fichier plus grand, même valide. Revenir au loader récent pour le relire. Aucune purge, troncature ou conversion automatique n’a lieu.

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

## Taille du document publié

Le SDK encode la valeur avec le codec, vérifie que la forme encodée est du JSON, la sérialise et la décode à nouveau avant l’envoi. Le fichier conserve ce JSON dans une chaîne. Le budget inclut donc aussi les guillemets, leur échappement, les identifiants et les autres documents du même plugin. Compter les caractères de la valeur ne suffit pas.

Le SDK peut refuser une valeur trop grosse avant le transport. Le loader mesure le fichier complet avant publication. Un dépassement de quota laisse la dernière révision publiée intacte. Aucune donnée n’est évincée automatiquement. Pour réduire la taille, réécrire un document existant avec une valeur plus petite compatible avec son codec. Le client ne propose pas de suppression de clé. Les [tests sur disque temporaire](../../packages/loader/test/persistence/storage.test.ts) couvrent le dernier octet disponible et la relecture après un dépassement.

## Persistance et confiance

Le protocole v1 reçoit un canal facultatif `chatgpt-mod:storage`. Le main valide chaque requête, relit la configuration et le fichier du plugin sous un verrou commun aux fenêtres. Un fichier de configuration absent conserve le comportement v1 par défaut. Une configuration illisible ou invalide, y compris en UTF-8, bloque l’accès avec `Unavailable`. Seule la fenêtre qui appelle reçoit le résultat. Le contenu métier reste absent des réglages, du démarrage, des diffusions aux autres fenêtres et de `localStorage`.

Sous Windows et macOS, la racine est `<configFile>.storage`, à côté de la configuration **du mod**. En lancement utilisateur standard, `configFile` vaut `%APPDATA%\chatgpt-mod\config.json` sous Windows et `~/Library/Application Support/chatgpt-mod/config.json` sous macOS. Le loader suit `CHATGPT_MOD_CONFIG` lorsqu’il est fourni, notamment pour les profils de développement. Voir la [résolution du loader](../../packages/loader/src/main/settings.ts) et les [environnements macOS](../../apps/patcher/src/distributions/macos/processes.ts). Deux copies utilisant le même chemin de configuration partagent donc les données. Fournir un chemin distinct par profil. Le main conserve `plugin-<id>.json` sous cette racine et valide l’enveloppe et le JSON. Le codec métier s’exécute dans le renderer. Le main écrit un fichier temporaire exclusif dans le même dossier, le synchronise, le ferme puis le renomme. Une annulation pendant la publication ne libère pas le verrou avant la fin de l’opération. À la reprise, seul le fichier publié fait foi. Un arrêt brutal peut laisser un fichier temporaire ignoré.

Le verrou couvre un processus main. Ne pas partager le même fichier entre processus écrivains indépendants. La reprise suppose un système de fichiers local avec renommage atomique. Elle ne garantit pas la survie à une panne matérielle. Les fichiers sont en clair. Leur confidentialité dépend des droits du compte et du système de fichiers. Le stockage cible les plugins locaux de confiance. Du JavaScript hostile dans la même page peut appeler le pont directement et usurper un identifiant. Le pont accepte les appels de la frame principale d’une page `app://`. Dans cette page, le canal de stockage ne prouve ni l’identité du code appelant ni ses droits sur le projet ou le chat.

## Tests sans application

`testCore()` possède un double en mémoire. Pour simuler deux fenêtres ou une reprise, passer `testCore({ storage: premier.storage })`. Un test peut aussi injecter `fakeStorage({ quotaBytes, failure })` depuis `@chatgpt-mod/sdk/testing`. Le double annonce le quota injecté et mesure la même enveloppe UTF-8 que le loader. La fonction `failure` renvoie un code à simuler ou `undefined` à chaque opération. Les [tests du client](../../packages/sdk/test/persistence/storage.test.ts) couvrent les anciens ponts et les réponses invalides. Les tests du main utilisent uniquement des dossiers temporaires. Voir aussi les [critères de compatibilité](compatibility.md) et le [contrat des plugins](plugin-platform.md).
