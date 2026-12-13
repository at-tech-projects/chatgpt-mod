# ADR 0028 · Contrôle local des outils sur une seule conversation

Décision du 12 décembre 2026. Complète [la délégation stricte](0026-delegation.md) et [l’isolation par worktree](0027-projets-et-worktrees.md). La garde macOS est décrite dans l’[ADR 0036](0036-controle-local-macos.md).

## Décision

Une application peut créer, à la demande de l’utilisateur, un chat dédié avec une règle locale de délégation. Le SDK distingue trois résultats. Un plugin qui exige `protected` continue de refuser `guarded` et `blocked`. Le choix du niveau acceptable appartient au plugin. Orchestrator présente le mode local comme une option séparée, avec ses limites, avant l’activation.

Le chat initial garde son historique et ses permissions. La règle est attachée à la nouvelle racine par les options de session du serveur officiel. Aucun fichier du moteur, du projet ou du profil partagé n’est modifié pour installer le hook. Aucun changement de politique ne dépend de la sélection d’un onglet, de la visibilité d’un panneau ou du texte produit par le modèle.

## Pourquoi deux contrôles

Le [hook officiel PreToolUse](https://developers.openai.com/codex/hooks/) voit l’identité de session du parent et un identifiant supplémentaire pour l’enfant. La [racine pilote la discussion et le routage](0037-session-racine-et-routage.md). Parmi les appels locaux contrôlés par ce hook, seul celui qui crée un agent avec un message initial fixe est admis sur la racine. Le premier tour de l’enfant ne reçoit aucun objectif métier. La configuration de la racine demande une sandbox en lecture seule. La consigne de coordination ne tient lieu ni de contrôle d’accès ni de preuve de création.

La sandbox du tour enfant autorise l’écriture dans la copie confirmée. L’adaptateur contrôle à nouveau le parent, la filiation directe, l’état de l’enfant, le hook des deux fils et le reçu du gestionnaire Git. Il ne déduit jamais la propriété du dossier de son seul chemin. Le plugin ne transmet ni commande PowerShell, ni configuration native, ni chemin inscriptible.

Le serveur charge les options au premier démarrage du fil. Une reprise ordinaire peut les perdre. Le SDK propose donc une reprise explicite à froid. Il refuse de rééquiper à chaud un chat chargé sans la règle. Une vérification refusée ou indécidable interdit l’envoi via le parcours encadré. Aucun repli automatique sur un tour ordinaire, un fork ou une session indépendante.

## Conséquences

Un modèle peut toujours produire du texte libre, refuser de déléguer ou échouer. Un autre client peut appliquer des options différentes et certaines actions hébergées ne passent pas par le hook. Le contrôle porte sur les outils locaux couverts pendant le chargement courant. La fermeture du panneau ne retire pas ce contrôle. Un agent enfant qui travaille déjà conserve son tour jusqu’à sa fin ou son interruption confirmée.

La commande et son empreinte sont fixes, vérifiées sur les deux CLI de référence et limitées au fil. Tout changement exige une relecture du code, une qualification du nouveau comportement et les [tests de contrat](../specs/parent-hooks.md). L’adaptateur refuse les empreintes inattendues. Il ne copie jamais une empreinte de confiance annoncée par le serveur dans le profil utilisateur.
