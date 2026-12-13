# Feuille de route du projet

## En cours · Primitives de délégation

Le SDK expose des opérations indépendantes pour vérifier les capacités d’un hôte, demander une session protégée, créer un enfant, lui affecter une copie de travail et suivre ses résultats. Chaque plugin choisit ses étapes et ses règles de validation. Sur les versions officielles, la délégation stricte reste bloquée tant que la protection du parent n’est pas garantie. Le [simulateur sans IA](specs/testing-plugins.md) permet d’éprouver les parcours hors ligne. Les [scénarios d’Orchestrator](engineering/orchestrator/testing.md) distinguent ces essais des garanties réelles de l’hôte. Voir [la règle d’or](adr/0006-regle-d-or.md) et [l’API du SDK](specs/plugin-api.md).

## Cadrage parallèle et prochaines étapes

Le [cadrage parallèle](engineering/orchestrator/parallel-stages.md) permet à deux à quatre spécialistes de préparer une spécification commune. Deux tickets ont atteint la revue sur des branches distinctes dans la copie de test. La limite native de création d’agents peut imposer une reprise manuelle. Reste à étudier la libération des places côté moteur, les sous-workflows configurables dans les autres étapes et une intégration contrôlée des modifications concurrentes sur un même ticket.

## Portail de documentation

**Base disponible.** `apps/docs/` génère le site statique avec Bun, TypeScript et React. Ouvrir le portail local avec `bun run docs:dev` et vérifier la génération avec `bun run docs:build`. La navigation s’adapte aux écrans mobiles et au thème clair ou sombre. Les exemples sont copiables et restent inertes. Les futures démonstrations interactives appartiendront au code testé de l’application. Voir le [contrat du portail](specs/documentation.md).

### Parcours à publier

1. **Premier plugin**. Compléter le [premier bouton](specs/plugin-api.md#un-plugin) avec un test d’interaction du composant et un diagnostic de chargement pas à pas.
2. **Galerie Codex**. Réutiliser `@chatgpt-mod/ui` et les tokens du thème Codex. Présenter les composants en clair et sombre, leurs propriétés, les états vides, indisponibles et en erreur, le clavier et l’accessibilité. Chaque démo ouvre son code copiable.
3. **Référence du SDK**. Documenter chaque export public, les services Effect à injecter, les erreurs, les permissions, le cycle de vie, les événements, les versions compatibles et les limites observées. Relier chaque capacité à un exemple testé et à son double hors ligne.
4. **Recettes indépendantes**. Filtrage de projets, paramètres, menus, commandes, onglets, messages, requêtes, approbations, stockage, tickets, sessions, agents, compactage et worktrees. Le [parcours de composition](sdk/composition.md) relie les services pour une analyse parallèle. Compléter les exemples indépendants au fil des capacités.
5. **Maintenance**. Expliquer le registre, les mises à jour, les migrations du SDK, les diagnostics et les tests de régression visuels et comportementaux.

### Recherche et utilisation par les agents

- La recherche globale se filtre par rubrique et indexe les titres et le contenu des sections, exemples compris. Elle propose une navigation clavier et des liens directs.
- Le générateur publie [trois exports](specs/documentation.md#lire-le-portail-depuis-un-agent). `/llms.txt` sert d’index, `/llms-sdk.txt` rassemble les contrats génériques et `/llms-full.txt` réunit toutes les rubriques.
- Vérifier en CI la couverture des exports, les liens, le typage des exemples, la recherche, la génération des fichiers texte et les captures de la galerie dans les deux thèmes.

### Portail des plugins officiels

Séparer les guides d’utilisation des plugins et la référence technique du SDK. Chaque plugin publie son guide à partir de `plugins/<id>/docs/index.md` et de ses sous-pages. Le catalogue du site découvre les manifestes du monorepo à la construction. Ajouter ou retirer un plugin met à jour le portail, les liens de navigation, la recherche et les fichiers pour agents sans changer de liste centrale. La découverte lit les fichiers sans importer le JavaScript des plugins.

Le site lit le [catalogue](specs/documentation.md) produit par `bun run docs:catalog` à chaque génération. `bun run docs:check` contrôle les guides et la présence d’une mise à jour des références lors d’un changement du SDK.

La fiche d’un plugin officiel présente son usage, son installation, ses réglages et ses limites. Le [guide d’Orchestrator](../plugins/orchestrator/docs/index.md) explique en particulier le parcours d’un ticket, les validations humaines, le rôle de chaque agent et les raisons possibles d’une attente.

### Critère de livraison

Un développeur et un agent partant uniquement du site ou de `llms.txt` doivent chacun pouvoir créer, tester et installer un plugin original, sans lire les sources du framework ni dépendre d’Orchestrator. Le plugin doit utiliser les seules API publiques, sans sélecteur Codex, manipulation directe du DOM ou connaissance du protocole interne.
