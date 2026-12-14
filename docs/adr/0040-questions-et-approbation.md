# ADR 0040 · Clarifications, reprise et preuve de décision

Décision du 14 décembre 2026. Complète [les workflows](0025-sessions-et-workflows.md), [la délégation](0026-delegation.md) et [le routage](0037-session-racine-et-routage.md).

Un enfant peut terminer un tour sans avoir résolu sa mission. Traiter toute réponse non vide en tant que preuve permettait de transmettre une simple question au développement. Garder un tour ouvert indéfiniment immobiliserait une place et laisserait la reprise dépendre de la connexion.

Le SDK journalise la demande et la réponse avec l’attribution exacte. L’attente libère la place logique. Une réponse explicite rend la tâche à nouveau éligible sans consommer une correction. Le plugin conserve le bail de l’enfant, vérifie la provenance et réserve séparément chaque échange en lecture seule. La reprise produit un nouveau reçu. Les communications privées de l’enfant restent hors du résumé injecté à la racine. Une carte native de saisie ou d’autorisation garde son propre circuit.

Le plugin décide de la forme des rapports, des contrôles de complétude, des options de relecture et des conditions d’approbation. La décision automatique est attribuée à la politique choisie au lancement. Les décisions utilisateur restent liées à la version et à la tentative affichées. Les journaux antérieurs conservent leur contrat de preuve. Une version antérieure du plugin ne connaît pas les nouveaux événements. Conserver la version actuelle tant que des sessions utilisent ces événements.

La fiche de besoin et le plan de création appartiennent au chat, au projet et à la source. Une opération incertaine appelle une vérification de la source. La sauvegarde précède la demande de compactage, qui partage les protections du seuil automatique. La confirmation du moteur reste indépendante de l’acceptation de la demande.
