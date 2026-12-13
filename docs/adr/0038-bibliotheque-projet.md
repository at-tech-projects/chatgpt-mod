# ADR 0038 · Bibliothèque de projet et suivi des sessions

Décision du 13 décembre 2026. Complète [les menus](0020-menus-contextuels-natifs.md), [les copies de travail](0027-projets-et-worktrees.md) et [la racine](0037-session-racine-et-routage.md).

Le menu du projet ouvre sa bibliothèque sans exiger une conversation. Le plugin réutilise la cible projet, un onglet et un panneau de repli. La source conserve ses titres, descriptions et états. Les relations, pièces jointes locales et retraits du suivi restent dans le profil du mod, isolés par projet et source. La parenté structure la fiche. Une arête de dépendance impose une livraison vérifiable. La fermeture ou le retrait ne valide jamais le travail.

Une réservation conditionnelle du projet départage les sessions. Le journal de chaque session reste la preuve des étapes. Les dépendances sont relues à partir de ces journaux et de la source avant délégation. Une incohérence bloque le travail. La sélection du tableau n’accorde aucune permission. Les sources distantes ne partagent pas de transaction avec le profil local.

Le SDK expose un inventaire des baux pour les conversations connues d’un projet. Son observation n’installe aucun observateur de libération. Seule une restitution déjà demandée et propre peut être reprise après vérification, avec le même contrôle du loader que la restitution automatique. Un dossier inconnu ou une simple absence d’activité ne justifie aucun retrait.
