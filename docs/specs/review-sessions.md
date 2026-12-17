# Atelier · Sessions, historique et stockage

## Périmètre et frontières

Atelier fonctionne dans ce dépôt. Le cœur TypeScript de `tools/review` traite des identifiants opaques, des commandes et des documents versionnés. Il ne lit ni le navigateur, ni le disque, ni les conventions de chemins du dépôt. Le lecteur de rapports traduit les fichiers Playwright en captures. Le serveur local gère les transactions et les images. React et le stockage du navigateur forment le client. L’exporteur lit les décisions de la session choisie. Une extraction ultérieure peut remplacer chaque adaptateur sans modifier la sémantique des commandes.

Un projet regroupe les captures d’une même collection (le plugin dans cet adaptateur). Une session appartient à un seul projet. Une vue désigne un état, un thème et un mode de rendu. Le composant regroupe ses états, thèmes et modes par fichier de test dans cet adaptateur. Une empreinte identifie les pixels de référence. Deux vues peuvent réutiliser le même PNG et conserver des décisions indépendantes.

## Cycle de vie

- Au premier démarrage, créer une session initiale par projet. Rattacher les anciennes révisions dans l’ordre chronologique en une transaction. Ne jamais les importer deux fois. Les lignes sans correspondance restent disponibles pour un futur catalogue.
- Créer une session vide conserve le catalogue et les autres revues. Le nom est modifiable, sans espaces superflus, de 1 à 80 caractères. Un identifiant immuable distingue les sessions. Dupliquer reprend l’état courant avec ses exclusions dans une nouvelle branche indépendante, sans copier la pile d’annulation.
- Sélectionner une session restaure les notes, les décisions et la dernière vue. Le choix reste local au navigateur. Les archives restent consultables, duplicables et exportables. Les restaurer avant de les modifier. La suppression définitive porte sur la session désignée et son journal. Toujours conserver une session active par projet.
- Un nouveau rapport met à jour le catalogue commun. Seules les sessions des projets présents sont proposées. Un lien vers une session inconnue ou indisponible reçoit un code 404 et le navigateur ouvre la première revue active disponible. Les sessions masquées redeviennent accessibles au retour du projet. Une ancienne décision reste liée à ses pixels. Le récapitulatif signale les retours devenus obsolètes. Les consulter dans l’historique avant de les réappliquer. Une vue absente du catalogue ne doit jamais transférer ses notes à une autre.

## Contrôle des retours

Le récapitulatif couvre toute la session indépendamment des filtres de navigation. Présenter les compteurs par décision, le nombre de commentaires, la progression et les variantes. Rechercher un texte, filtrer, ouvrir une vue, réinitialiser une ou plusieurs vues et inclure ou exclure des retours de l’export. L’exclusion conserve les notes. Retirer le dernier retour d’une vue efface son exclusion. Cette règle vaut aussi à la lecture des anciennes révisions. Une annotation sans décision reste à revoir. Les décisions et leurs commentaires sont conservés ensemble.

Chaque opération éditoriale réussie crée une étape. Les saisies successives dans le même commentaire sont regroupées. Annuler et rétablir déplacent le curseur du journal de la session, y compris après un redémarrage. Modifier après une annulation coupe la branche de rétablissement. Une opération sans changement ne crée pas d’étape. Les raccourcis Cmd ou Ctrl + Z et Cmd ou Ctrl + Maj + Z laissent les champs de saisie gérer leur propre historique. Le changement de session, le renommage, l’archivage, les exports et les opérations de stockage sont hors pile.

Une remise à zéro efface décisions, notes et exclusions des vues visées dans la session courante. Distinguer une variante, une sélection, toutes les variantes du composant et toute la revue. Confirmer le périmètre et les compteurs avant exécution. Le lot est une seule étape atomique annulable. Une suppression de session ou la purge de toutes les revues est définitive et nécessite une confirmation séparée.

## Persistance et reprise

Le document v1 contient une base, une liste ordonnée de changements et un curseur. L’état visible résulte de la base et des changements avant le curseur. La révision de concurrence est indépendante du curseur et augmente aussi lors d’une annulation. Le serveur valide les entrées, la session, la révision, le projet et les empreintes. Une requête répétée après une réponse perdue ne doit pas appliquer deux fois la même modification. Une écriture périmée échoue sans écraser les autres modifications. Les brouillons non confirmés sont isolés par session dans le navigateur. Les effacer explicitement permet de reprendre la version du serveur en cas de conflit. Ne jamais vider le stockage complet de l’origine.

## Stockage et confidentialité

Afficher les volumes de la base, des PNG, des exports et de la mémoire navigateur d’Atelier. Distinguer les tailles logiques de la place physique. Prévoir une sauvegarde de la base, le nettoyage des ZIP générés, la suppression des images devenues inutiles et la purge des sessions. Conserver les images courantes, les références de comparaison et celles des révisions encore accessibles, y compris les archives et la pile de rétablissement. Ne jamais toucher aux autres fichiers du projet, aux téléchargements de la personne ni aux préférences d’autres applications. Les opérations définitives ne sont pas annulables. Le nettoyage local ne peut pas effacer les copies déjà partagées.

## Recette minimale

Vérifier la migration et sa répétition, l’isolation des projets et sessions, la duplication, le cycle archive/restauration, les conflits entre fenêtres, le rejeu après réponse perdue, l’annulation après réouverture et la coupure de branche. Contrôler les resets sur plusieurs modes, la conservation de la revue voisine et le nettoyage des images. Dans un navigateur, vérifier les raccourcis, la reprise après rechargement, les filtres, les confirmations, le passage du récapitulatif à la vue exacte et le contenu du ZIP.

## Contrats de la version 1

Le modèle de session vit dans [core/session.ts](../../tools/review/src/core/session.ts), les opérations dans [core/timeline.ts](../../tools/review/src/core/timeline.ts) et la validation dans [core/contracts.ts](../../tools/review/src/core/contracts.ts). Le serveur fournit les identifiants et les horodatages UTC. Le cœur ne dépend d’aucun paquet du dépôt. Le navigateur et le serveur utilisent les mêmes schémas. Le code Playwright reste dans l’adaptateur de rapport.

| Objet              | Champs et invariants                                                                                                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session            | `id`, `scope`, `name`, `archived`, `revision`, `updated`. Le projet et l’identifiant sont immuables.                                                                                                       |
| Document           | `version = 1`, `base`, `steps`, `cursor`. Le curseur est compris entre zéro et la longueur de la liste. Une étape conserve uniquement les vues modifiées.                                                  |
| Entrée de vue      | `hash`, `revision`, `time`, `review`. Le contenu rassemble décision, notes et exclusion facultative. Une note contient son identifiant, son texte, sa priorité, la portée et une zone normalisée ou nulle. |
| Requête éditoriale | `session`, `revision`, `token`, `action`. La réponse confirme l’état complet, la révision actuelle et les libellés disponibles pour annuler et rétablir.                                                   |
| État de reprise    | La clé de session du navigateur sert de préférence. Le paramètre `session` du lien est prioritaire. Les clés des brouillons et des vues mémorisées sont propres à la session.                              |

### API locale

Les requêtes d’écriture viennent de la même origine avec `X-Review: 1`. Elles utilisent du JSON hors export. Les identifiants et noms ne sont jamais interprétés comme des chemins. Le serveur lit uniquement les fichiers du dossier de sortie prévu.

| Méthode et route                             | Utilisation                                                                                                                                                       |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /data?session=<id>`                     | Catalogue, liste de sessions, état actif. Sans identifiant, première revue active du projet demandé par `plugin`, ou première revue active disponible.            |
| `GET /feedback?plugin=<projet>&session=<id>` | Retours courants inclus dans le dossier agent. Les entrées exclues ou liées à d’anciens pixels restent consultables dans le récapitulatif.                        |
| `GET /history/<vue>?session=<id>`            | Révisions encore restaurables pour la vue, y compris les étapes rétablissables.                                                                                   |
| `GET /image/<empreinte>`                     | Octets PNG dédupliqués.                                                                                                                                           |
| `POST /save`                                 | `edit` avec `save` pour une vue, `include`, `exclude` ou `reset` avec `ids`, ou `undo`, `redo`, `resetAll`. La comparaison de révision concerne toute la session. |
| `POST /sessions`                             | `session`, `revision`, `kind` parmi `create`, `rename`, `duplicate`, `archive`, `restore`, `delete` et, si nécessaire, `name`. Renvoie la session à ouvrir.       |
| `GET /usage`                                 | Compteurs et empreintes de contrôle des sessions et des ZIP.                                                                                                      |
| `GET /backup`                                | Image SQLite cohérente des données confirmées, y compris les historiques et PNG.                                                                                  |
| `POST /clean`                                | `kind` parmi `images`, `exports`, `purge`, avec `stamp` et `files` issus de l’aperçu. Vérification du périmètre avant suppression.                                |
| `POST /export`                               | ZIP produit côté client. Le serveur choisit un nom unique. Le manifeste et le prompt identifient la session.                                                      |

Les codes 400, 403, 404 et 409 signalent respectivement une requête invalide, une origine refusée, un objet indisponible et un conflit ou une opération interdite. Une réponse incertaine peut être rejouée avec le même jeton tant que l’opération reste la dernière validée. Les demandes émises par le même client sont sérialisées. Une nouvelle saisie ne remplace jamais silencieusement une version plus récente du serveur.

### Historique et limites

Deux changements consécutifs du texte seul dans la même note forment une étape si moins de 1,2 seconde les sépare. Un changement de vue modifiée, de priorité ou de décision rompt le regroupement. La création d’une note reste distincte. Un reset multiple englobe le lot en entier, indépendamment de la vue affichée. Restaurer une révision depuis l’historique crée une modification courante. L’export enregistre les données sélectionnées au moment de son ouverture.

Le récapitulatif compte les rendus, donc deux thèmes et deux modes peuvent représenter quatre lignes pour le même état. Il regroupe les retours actifs et permet de rechercher les vues sans retour. Seules les décisions explicites sur les images courantes avancent la progression. Le compteur de navigation concerne le thème et le mode affichés. Un filtre réduit la portée de la sélection multiple. Le reset complet inclut aussi les retours masqués ou absents du catalogue.

Un seul serveur Atelier peut ouvrir le catalogue d’une base, même sur des ports différents. Le verrou est pris avant la lecture ou la régénération du rapport. Un second lancement avec `--refresh` échoue sans lancer les tests ni remplacer `tests.json`. Arrêter le serveur avant de le relancer. SQLite libère le verrou à la fermeture du processus. Laisser le fichier auxiliaire `reviews.sqlite.lock` en place. Après un changement de catalogue ou un redémarrage, renouveler l’aperçu du nettoyage.

SQLite garde les revues et l’historique local sans expiration automatique. Le nettoyage des images réorganise la base et conserve les versions référencées. Les tailles ne s’additionnent pas toutes, les images sont comprises dans la base. Les fichiers de diagnostic, les sauvegardes téléchargées, les anciennes copies et les autres navigateurs restent hors périmètre. Avant une purge, fermer les autres onglets et télécharger une sauvegarde. Pour une récupération manuelle, arrêter le serveur, mettre à l’abri la base et les éventuels fichiers WAL et SHM ensemble, puis installer une copie de la sauvegarde dans un dossier de données sans ancien journal et redémarrer avec le rapport correspondant. Ne jamais associer la sauvegarde au WAL d’une autre base.

## Validation

Les tests de [sessions](../../tools/review/test/sessions.test.ts) vérifient le journal, les groupes de frappes, la migration transactionnelle, la réouverture, les restrictions de cycle de vie, les exclusions, la conservation des images et le nettoyage. Les [tests de revue](../../tools/review/test/review.test.ts) vérifient les frontières HTTP, les captures et la génération du dossier. Pour les essais manuels destructifs, utiliser une base et des exports de démonstration isolés.
