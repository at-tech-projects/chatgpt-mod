# 0033 — Copie de développement macOS et portabilité du patcher

- Statut expérimental, essayé le 13 décembre 2026 sur Apple Silicon
- Complète les ADR [0002](0002-strategie-de-patch.md), [0004](0004-deux-runtimes-et-pont.md), [0017](0017-regression-visuelle-du-kit.md) et [0024](0024-config-codex-partagee.md)

## Décision

Le point d’entrée choisit les commandes et les couches Effect avant de lire les variables de la plateforme. Chaque distribution prend en charge la détection, la publication de la copie et les processus. Les deux utilisent la transformation ASAR, le bootstrap du loader, le contrat `Layout`, le registre signé et le même cœur. Windows conserve ses commandes et son manifeste v1.

| Responsabilité       | Windows                             | macOS                                                                              |
| -------------------- | ----------------------------------- | ---------------------------------------------------------------------------------- |
| Détection            | `Get-AppxPackage OpenAI.Codex`      | `Info.plist`, identifiant `com.openai.codex`                                       |
| Identité de la copie | Version MSIX                        | Empreinte de la source, du build, de l’en-tête transformé et de l’identité locale  |
| Archive              | `app/resources/app.asar`            | `Contents/Resources/app.asar`                                                      |
| Intégrité            | Ressource de `ChatGPT.exe`          | Dictionnaire des archives, empreinte du framework et signatures de développement   |
| Démarrage            | PowerShell, profil Chromium séparé  | Exécutable direct, environnement privé et vérification du chargement dans une page |
| Configuration        | Garde TOML et canaux nommés Windows | `HOME`, préférences, `CODEX_HOME`, SQLite et profil Chromium dédiés                |

## Publication et protection de l’original

Sur macOS, chaque copie est préparée dans un dossier neuf à côté de la destination. Le patcher vérifie la signature de la source, copie le bundle complet avec ses liens internes, contrôle la copie avant écriture et lui attribue l’identifiant `local.chatgpt-mod.desktop`. Les associations de fichiers et de liens de l’app officielle ne sont pas revendiquées. Le bootstrap refuse de démarrer Codex sans les chemins privés.

La copie ne se met pas à jour elle-même. Une version officielle plus récente passe par `detect` et `install`, qui publient un nouveau bundle vérifié. Le bootstrap donne la valeur `false` à `CODEX_SPARKLE_ENABLED`, que Codex lit avant de démarrer Sparkle. Ce réglage laisse intacts le plist, le framework Sparkle et la signature de la copie. Le patcher mesure la présence de ce contrôle dans l’entrée principale du build et refuse d’installer ou de lancer un build qui ne le contient plus ([guide d’exploitation](../specs/patcher.md#données-et-limites-du-profil-mac)).

Le premier essai a échoué dans `OwlPackagedAsar`. Outre [le dictionnaire ElectronAsarIntegrity](https://www.electronjs.org/docs/latest/tutorial/asar-integrity), ce build vérifie [l’empreinte du dictionnaire entier](https://github.com/electron/electron/blob/main/shell/common/asar/integrity_digest.mm). Le patcher contrôle les deux avant et après transformation, en conservant la référence à `webview.asar`. Les helpers du framework, le framework et le bundle de développement reçoivent une signature ad hoc locale. Le patcher vérifie la signature et l’archive avant le renommage final et à chaque lancement. Une signature ad hoc ne confère pas les droits de l’éditeur.

Le contrôle de démarrage attend une nouvelle trace d’injection et revérifie le PID avec le chemin exact. Un processus présent quelques secondes pouvait encore s’arrêter avant le chargement du renderer. Le lanceur conserve le sandbox natif du navigateur. Une tentative d’empiler un second sandbox autour de l’application a empêché le démarrage des processus de rendu.

## Identité de stockage et modes de lancement

En usage normal, le mod doit conserver la session du système et les données de l’utilisateur, avec un profil de fenêtre distinct. Windows garde la garde du fichier partagé de l’ADR 0024. Sur les deux plateformes, `--dev` redirige les données Codex, SQLite, le profil de fenêtre et la configuration du mod. Les plugins viennent de `dist/`.

Sur macOS, les [exigences de signature Apple](https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements/) d’un bundle ad hoc varient avec son empreinte. Les reconstructions ont demandé une autorisation pour la même clé du trousseau privé. La copie continue de demander le service `Codex Storage Key` et le compte `Codex`. Une identité de bundle différente ne garantit donc pas des [identifiants de stockage distincts](https://developer.apple.com/documentation/security/ksecclassgenericpassword). Le lancement normal reste fermé pour cette distribution expérimentale. Il faudra démontrer des entrées propres au mod avant d’utiliser le trousseau de session.

Le développement interactif utilise un trousseau persistant créé à la demande. L’automatisation utilise [un trousseau temporaire créé par Security.framework](https://developer.apple.com/documentation/security/seckeychaincreate%28_%3A_%3A_%3A_%3A_%3A_%3A%29) et supprimé à la sortie du processus. Les [préférences de recherche](https://github.com/apple-oss-distributions/Security/blob/main/OSX/libsecurity_keychain/lib/DLDBListCFPref.cpp) sont écrites exclusivement dans le profil neuf et vérifiées via `security` avant de lancer la copie. Aucun changement de la liste de recherche de la session ni de la politique d’accès des clés.

## Rétention des copies

Une modification du renderer ou d’un plugin réutilise le bundle signé. Une nouvelle empreinte produit une copie distincte. La suppression des versions précédentes attend l’injection d’au moins un plugin dans la fenêtre principale et la vérification du PID. Le nettoyage contrôle l’identité de signature, exclut les dossiers occupés et inventorie les fichiers sans suivre les liens. Il retire les fichiers listés puis les dossiers vides. La commande manuelle `prune --yes` retire seulement les profils automatisés inactifs. Elle conserve les anciennes copies signées et les liste avec la raison de leur conservation, car seule la preuve de démarrage du lancement autorise leur suppression. Son résumé JSON garde `bytes` pour le total listé et ajoute `removedBytes` (effectivement supprimé) et `keptBytes` (conservé). Les profils automatisés portent un marqueur lié à la racine du patcher.

Sur Windows, `install` et `stop` valident les destinations configurées, leurs ancêtres existants (liens résolus) et le dossier du Store avant d'écrire. `stop` exclut les exécutables du Store et relit le chemin de chaque PID juste avant l'arrêt. Un refus est une erreur typée sans écriture. Le profil de développement persistant reste hors du nettoyage.

## Résultats et limites

Sur `26.1209.22210`, build `38863`, la copie a atteint l’écran de connexion avec le pont, l’adaptateur, Orchestrator et 51 glyphes sur 51. Avec `--examples`, la galerie et les treize exemples portent le total à quinze plugins en plus de l’adaptateur. L’application officielle est restée en marche. Ses fichiers principaux ont conservé leurs empreintes. Le trousseau de développement et les cycles automatisés ont été vérifiés. Cet essai initial s’arrêtait avant authentification. Un parcours connecté a ensuite abouti sur ce même build ([ADR 0036](0036-controle-local-macos.md)). Il ne qualifie pas les autres parcours ni le lancement normal. Voir [le guide d’exploitation](../specs/patcher.md#essai-sur-macos).

Le contrôle local d’Orchestrator est disponible sur cette copie depuis l’[ADR 0036](0036-controle-local-macos.md). Les deux scénarios de sessions avec fournisseur simulé passent avec le CLI autonome 0.175.0 et avec une copie de `CodexCLI.app` 0.177.1 dont le binaire a été comparé à la source. Copier le seul exécutable embarqué a conduit à une absence de réponse à `initialize`. Le hook encadré par fil passe aussi sur macOS. L’expérience initiale avec un hook de profil PowerShell reste propre à Windows.

Le [test Electron](../../packages/loader/test/electron/electron.test.ts) vérifie séparément le démarrage sur une page locale. Les [références visuelles](../specs/fidelity.md#références-macos) sont propres à chaque plateforme. Les tests de compatibilité sur une session connectée restent nécessaires avant de qualifier le build. La CI construit et teste le dépôt sur les deux OS sans installation officielle.
