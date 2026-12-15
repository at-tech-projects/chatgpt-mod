# 0035 — Règles de comportement communes au SDK et à l’adaptateur

- Statut : accepté
- Date : 2026-12-13
- Complète les ADR [0001](0001-stack-et-monorepo.md), [0006](0006-regle-d-or.md) et [0034](0034-partage-et-isolation.md)

## Contexte

Le double et l’adaptateur appliquent l’exclusivité de la prise d’envoi sur Nouveau chat. Ils ont aussi besoin d’interpréter une preuve de création d’agent à partir d’éléments normalisés d’un tour. Deux implémentations de chaque règle permettent au simulateur d’accepter un comportement que l’adaptateur refuse.

## Décision

`packages/sdk` et `packages/codex-adapter` dépendent de l’entrée de `@chatgpt-mod/shared`. Le module `new-chat.ts` possède l’exclusivité de la prise et de l’envoi en cours. `agent-creation.ts` reconnaît l’appel de création terminé et son unique destinataire à partir d’éléments normalisés et d’un prédicat de requête fourni par l’appelant. `surface.ts` définit la grammaire des cibles que lisent `testCore().locate` et `__chatgptMod.locate` ([ADR 0042](0042-tests-sur-la-copie-reelle.md)). Le SDK conserve ses contrats et ses doubles génériques. L’adaptateur conserve l’interception de la page, la restauration du compositeur et la traduction des événements du build.

## Conséquences

Les plugins accèdent aux capacités par les entrées publiques du SDK. Le renderer fournit les mêmes instances de React, du runtime JSX, d’Effect, du SDK et du kit UI aux bundles. `@chatgpt-mod/shared` est une dépendance interne du cœur et reste absent de la table des modules du renderer exposés aux plugins. Les signatures SDK et le protocole installé conservent leur compatibilité.

Le [test d’isolation](../../tools/devtools/test/isolation.test.ts) protège les frontières d’import et le partage des modules du renderer. Les [preuves attendues](../specs/compatibility.md#contrats-communs-au-sdk-et-a-l-adaptateur) décrivent les garanties observables de ces règles.
