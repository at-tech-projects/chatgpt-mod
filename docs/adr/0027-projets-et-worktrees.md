# ADR 0027 · Données de projet et durée de vie des worktrees

Décision du 12 décembre 2026. Complète [la délégation](0026-delegation.md) et le [contrat des sessions](0025-sessions-et-workflows.md).

## Décision

Un plugin consomme les services React et Effect du SDK. La résolution des identités Codex, la validation des échanges IPC, les accès au disque, Git et GitHub relèvent du framework. Les décisions de parcours et la présentation des tickets appartiennent au plugin. L’installation d’un plugin dans la page partagée reste une décision de confiance.

### Deux périmètres pour les données

- Le projet possède ses préférences et ses tickets. La clé inclut le plugin et le projet. Un ticket est identifié dans sa source. Un numéro identique dans deux dépôts ne relie pas leurs historiques.
- La conversation possède les tentatives, reçus, preuves, points de reprise et associations aux agents. Le journal de suivi est local même pour GitHub. Les écritures comparent leur révision à celle du disque. Un autre client ne doit jamais pouvoir approuver la tentative suivante avec un ancien affichage.

Pour les chats locaux, l’adaptateur complète un identifiant de projet absent dans `thread/read` en utilisant le même chat du workspace ou une racine non ambiguë. Un identifiant explicite du serveur est prioritaire. La divergence du dossier entre deux lectures empêche de reprendre une identité de la liste des chats.

Le loader conserve SQLite et Markdown sous `<configFile>.trackers/plugin-<id>/project-<empreinte>/` dans `sqlite/tickets.sqlite` ou `markdown/`. Les dossiers suivent la configuration du mod. Les fichiers Markdown sont lisibles et modifiables selon leur format. Le connecteur GitHub appelle `gh api` sans shell. Le plugin reçoit des tickets versionnés et des erreurs typées. Le connecteur réserve une mutation avant envoi et n’en rejoue pas une dont la confirmation manque. La protection contre une modification distante simultanée dépend également du support de la précondition HTTP par le serveur.

### Un worktree d’agent, une branche de travail

Le fichier de configuration du mod peut contenir `worktreeProjects`, une table explicite associant un identifiant de projet à la racine absolue d’un dépôt local autorisé. Une table absente n’autorise aucun dépôt. Le [dialogue natif](0030-acces-depot.md) peut enregistrer une association au premier lancement. Le processus principal contrôle la présence du plugin dans la page et la configuration active. Le SDK ne choisit aucun chemin de suppression.

Pour une même clé de travail, la branche Git garde les commits entre agents. Le framework crée un worktree sous `~/.codex/worktrees/<identifiant>/<dépôt>`. L’adaptateur applique `thread/settings/update` sur l’enfant direct au repos puis confirme le dossier, la session et la filiation via `thread/read`. Le SDK mémorise le dossier, la branche et le commit de départ. Si l’identité de projet disparaît après déplacement, seule la correspondance exacte avec cette affectation permet de continuer. Un identifiant de projet contraire interdit la suite. Chaque contrôle de propriété tient compte de l’identité Git et du système de fichiers. Le répertoire du parent ne doit jamais servir de solution de repli.

L’observateur du SDK réagit à `thread/deleted` pour l’enfant exact, y compris si un autre chat est visible. Il marque d’abord la suppression demandée puis demande au loader de libérer la copie. Le loader vérifie sa preuve de création, la branche, les verrous, les fichiers suivis, non suivis et ignorés. Il emploie `git worktree remove` sans forçage et conserve la branche. Une libération incertaine exige un contrôle de l’état Git. Aucune commande de suppression récursive.

La fin du tour seule ne supprime aucun agent. Dans une session encadrée, Orchestrator peut [archiver explicitement l’enfant et restituer sa copie](../specs/agent-retirement.md) après enregistrement de sa tentative. Une destruction reçue pendant l’absence de tout observateur ne peut pas être déduite d’un agent déchargé. Un nettoyage déjà enregistré reprend à la prochaine ouverture. L’entrée du worktree reste conservée face à une ambiguïté.

## Conséquences

Un agent sur un dossier non vérifiable bloque le travail. Un autre agent ne peut reprendre la même branche tant que son worktree précédent la détient. `openAgentEvidence` conserve les messages de résultat et les commandes avec leur statut et code de sortie. Il exclut les entrées utilisateur, le raisonnement et les sorties des commandes. Après disparition confirmée de l’enfant, les preuves enregistrées sont relues localement. Un tour manquant avant la capture, une divergence ou une panne sans confirmation bloquent la suite. La libération de la branche déclenche un nouvel examen des étapes prêtes. Voir les [séquences](../engineering/orchestrator/sequences.md).
