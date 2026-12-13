# ADR 0030 · Autoriser le dépôt au premier lancement

Décision du 13 décembre 2026. Complète [les projets et les worktrees](0027-projets-et-worktrees.md).

## Décision

Le bouton **Lancer** suffit pour démarrer depuis une session encadrée ouverte à la racine d’un dépôt local avec un premier commit. La première fois, le processus principal demande de confirmer le chemin du dépôt dans une fenêtre native. L’accord porte sur ce projet pour les plugins actifs du mod. Les accès Git des agents, le contrôle du parent et la validation de la spécification sont trois décisions indépendantes.

[Le SDK](../specs/plugin-api.md) prend les identifiants du projet et du chat. Il vérifie la racine active et relit son dossier à la réponse. La sonde `worktreesAvailable` ne demande rien. Le canal facultatif `worktreeAccess` transporte une proposition de dossier. Les commandes de travail et de retrait utilisent toujours l’association enregistrée par le processus principal. Un ancien chargeur sans ce canal conserve les autorisations existantes.

## Contrôles

Le [pont](../../packages/loader/src/main/projects/repository-access.ts) vérifie la page et le plugin, les métadonnées et le chemin local. Il refuse les redirections et ne cherche pas de dépôt dans les dossiers parents. Il affiche la racine résolue dans la fenêtre active. **Annuler** est le choix par défaut. La page partagée ne constitue pas une attestation du chemin par le moteur. La confirmation native reste donc nécessaire avant tout nouveau droit.

Le processus principal vérifie à nouveau le dossier et le dépôt, puis la présence d’un commit avec Git. Le loader et la CLI publient les autorisations et les réglages au moyen de la même réservation exclusive, `config.json.worktrees.partial`. Un réglage lit la configuration sous cette réservation. Chaque publication vérifie que le contenu de départ est toujours courant. Une réservation occupée ou une révision divergente entraîne un échec et laisse la configuration en place. L’association dans `config.json` survit au redémarrage. Une révocation arrête les nouvelles utilisations du dépôt. Un nouveau consentement exige une nouvelle action de l’utilisateur. Le profil officiel et `config.toml` ne servent jamais à enregistrer cet accord.

La réservation commune actuelle est un fichier créé de façon exclusive. Elle ne porte ni délai d’expiration ni détection de processus disparu, et elle ne couvre pas d’autres écrivains que le loader et la CLI. Si un arrêt brutal laisse `config.json.worktrees.partial`, les publications échouent tant qu’il existe. La récupération reste manuelle et prudente. Vérifier d’abord qu’aucun loader ni aucune commande de la CLI ne tourne encore, puis relire `config.json`, qui reste la référence publiée, et ne retirer que ce fichier précis, de sa propre main. Aucune suppression automatique ni récursive n’est conseillée.

## Vérification

Les [tests du pont](../../packages/loader/test/worktrees/bridge.test.ts) utilisent un dépôt Git temporaire et un dialogue simulé. Ils contrôlent le refus, la conservation des paramètres, les conflits entre fenêtres, la révocation et les entrées invalides. Le [guide du projet](../../plugins/orchestrator/docs/projet.md) décrit le parcours de lancement.
