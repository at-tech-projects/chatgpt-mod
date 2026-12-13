# 0025 — Sessions, agents et workflows accessibles à tous les plugins

Décision du 12 décembre 2026. Complète [la règle d’or](0006-regle-d-or.md) et [la portée des événements](0019-chat-courant-et-filtrage-des-evenements.md).

## Contexte

Un plugin peut gérer un parcours de livraison, afficher des conversations en cours ou proposer un autre compositeur. Ces usages demandent les mêmes opérations sur les sessions et les agents, mais définissent des rôles et des étapes différents. Une opération différée doit rester attachée à la bonne conversation quand l’utilisateur navigue.

## Décision

- `Sessions` contrôle les conversations, les tours, les paramètres, les modes de collaboration et les événements. `SessionWorkflow` pilote les objectifs, la file, les plans et les revues du [serveur d’application officiel](https://developers.openai.com/codex/app-server/). Les opérations expérimentales peuvent être refusées par le serveur. Les détails réseau et les schémas de transport restent dans l’adaptateur.
- L’identifiant transmis au départ reste la cible de l’opération. Un sous-agent se reconnaît par sa filiation directe. Un fork, un autre thread, un nom de rôle ou un événement auxiliaire ne prouvent pas cette relation. Pour une revue, le reçu désigne une racine dont le tour actif peut avoir un autre identifiant.
- Le profil de build choisit le transport **avant** l’envoi. Sur `26.1209.22210`, le processus Electron refuse l’enveloppe historique `mcp-request`. L’adaptateur résout le client local à chaque appel dans le contexte de la fenêtre. Si ce contexte disparaît ou si l’appel échoue, l’adaptateur renvoie une erreur typée. Réessayer sur un autre canal risquerait de lancer deux tours. Les notifications entrantes restent indépendantes de ce choix.
- Le SDK fournit des [tâches déléguées](../specs/session-control.md), un [moteur de transitions](../specs/workflows.md), des [documents versionnés](../specs/storage.md) et des [surfaces React réversibles](../specs/session-surfaces.md). Ces modules sont utilisables séparément. Le cœur ne contient aucun nom de métier, phase de livraison, instruction d’agent, seuil de revue ou règle liée à un plugin précis.
- Le plugin choisit son graphe de tâches, sa stratégie d’attribution et ses exigences de preuve. Le cœur assure l’identité des instances, l’adaptation au build, la corrélation des événements et la persistance conditionnelle. Un statut ou un résultat produit par le modèle seul ne prouve pas une action externe.
- L’ajout d’un canal de stockage est compatible avec les manifests locaux v1 existants. Un pont ancien retourne une indisponibilité. Les plugins s’exécutent toujours dans une page partagée de confiance. La séparation logique des données ne fournit aucune isolation contre du code hostile.

## Conséquences

Un plugin peut suivre des sous-agents créés par Codex, déléguer à un enfant disponible, préciser une consigne et demander un arrêt. Si le serveur ne permet pas de créer directement un enfant ou si une surface est ambiguë, la fonction correspondante reste indisponible. Le cœur ne contourne ni les permissions natives ni les choix de l’utilisateur. La preuve d’arrêt vient du résultat du tour.

Les contrats d’un nouveau build doivent être exercés contre le serveur local et les fixtures de page. Les doubles du SDK servent aux tests métier. La conformité d’un client en ligne de commande et celle de l’application desktop sont validées séparément.
