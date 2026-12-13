# ADR 0039 · Éditeur Markdown du kit

Décision du 14 décembre 2026. Complète [la règle d’or](0006-regle-d-or.md).

## Besoin

Le texte d’un document doit rester éditable dans sa présentation finale. Le collage, la sélection, l’annulation et les commandes de mise en forme demandent un modèle de document et un accès à la fenêtre que les plugins ne possèdent pas.

## Décision

Le kit encapsule Tiptap 3.35.2 et ProseMirror dans [MarkdownEditor](../specs/ui-kit.md). Le contrat React transporte du Markdown et un rappel facultatif pour les fichiers. Le kit possède l’éditeur, la sélection et la fenêtre de commandes. Les plugins gardent les règles de stockage, de quota et de confirmation. Aucune nouvelle dépendance entre espaces de travail.

## Conséquences

Le rendu et la sérialisation dépendent des extensions choisies. Les marqueurs peuvent être normalisés après modification. Les références aux images distantes ne déclenchent aucun téléchargement. Le collage ne confie pas de HTML au navigateur. Les [tests du champ](../../packages/ui/test/fields/markdown-editor.test.tsx) couvrent notamment le rendu, la sélection et le collage. Les versions des dépendances sont fixées dans le manifeste et le verrou Bun.
