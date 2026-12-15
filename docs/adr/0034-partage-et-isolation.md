# 0034 — Partage du code du cœur et isolation des plugins

Décision du 13 décembre 2026. Complète le [graphe des workspaces](0001-stack-et-monorepo.md) et la [règle d’or](0006-regle-d-or.md).

## Contexte

La commande d’autorisation du patcher et le dialogue natif du loader examinent les mêmes métadonnées Git. Deux listes de redirections et deux lectures des règles de configuration pouvaient diverger, alors que les deux parcours écrivent dans la même table de projets.

## Décision

`@chatgpt-mod/shared` regroupe des règles pures identiques dans plusieurs workspaces du cœur. Ce workspace privé ne déclare aucune dépendance et ne lit ni le disque ni le DOM. Chaque règle porte le nom de la capacité concernée. Le patcher et le loader l’utilisent pour les métadonnées Git. Le [SDK et l’adaptateur](0035-regles-de-comportement-partagees.md) l’utilisent pour Nouveau chat et la preuve de création d’un agent. Ils partagent aussi avec le harnais Playwright la grammaire des cibles de surface ([ADR 0042](0042-tests-sur-la-copie-reelle.md)).

Le module de [métadonnées Git](../../packages/shared/src/repository-metadata.ts) désigne les dossiers attendus, les entrées interdites et les configurations refusées. La CLI garde l’inspection de HEAD sans exécuter Git. Le loader garde la confirmation native, le contrôle d’identité et la vérification du commit après accord, conformément à [l’ADR 0030](0030-acces-depot.md).

Les schémas des messages installés restent dans `protocol`. Le format et la version du protocole restent inchangés. Le calcul des empreintes des tickets et des reçus reste dans le processus principal du loader, seul consommateur de cette logique Node.

Les workspaces sous `packages/` et `apps/` ne peuvent importer aucun plugin de `plugins/`. Chaque plugin, exemples compris, peut utiliser ses propres fichiers et ne peut importer ni un autre plugin ni `shared`. La découverte des manifestes, la génération des guides et le chargement des bundles restent indépendants de ces imports. Une capacité destinée aux plugins suit le parcours SDK, adaptateur et double de test.

## Vérification

Oxlint combine le graphe par nom de paquet et la [règle d’isolation](../../isolation.config.ts). Le graphe s’applique aux déclarations, aux réexports et aux imports dynamiques littéraux. Un type d’un autre workspace passe par une déclaration `import type` pour être soumis au même graphe. La règle d’isolation résout les chemins depuis le fichier appelant. Elle distingue les dossiers des exemples et autorise les déplacements internes quel que soit le niveau d’imbrication. Les tests chargent leur propre entrée par chemin relatif. Les imports dynamiques exigent une cible littérale. L’exception documentée concerne la lecture du runtime déjà chargé par Codex dans `codex-react/modules.ts` (ADR 0016).

Le [test d’isolation](../../tools/devtools/test/isolation.test.ts) lance Oxlint sur des workspaces temporaires. Il vérifie aussi les dépendances des plugins, recherche leurs noms et identifiants dans le SDK, y compris les doubles, tests et commentaires, et construit un bundle témoin. Il utilise la même découverte de manifestes que le build et le portail. Les [tests du patcher](../../apps/patcher/test/worktrees.test.ts) et du [pont natif](../../packages/loader/test/worktrees/bridge.test.ts) vérifient le refus des redirections sur des dépôts temporaires. Le [test des tickets locaux](../../packages/loader/test/trackers/local.test.ts) fixe les identifiants SQLite et Markdown d’une même demande pour détecter une rupture à la mise à jour.
