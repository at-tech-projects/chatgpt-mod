# Piloter un ticket avec Orchestrator

Orchestrator permet de suivre plusieurs tickets depuis une conversation Codex. Vous décidez du périmètre de chaque ticket. Un agent propose une spécification, puis d’autres agents prennent en charge le développement, les tests et la revue. Chaque résultat reste rattaché à sa tentative.

**Disponibilité actuelle.** Votre chat habituel garde ses droits. Vous pouvez y préparer les tickets. Sur la version Windows compatible, vous pouvez créer une conversation dédiée avec un contrôle local expérimental. Ce mode limite les outils du parent et réserve les écritures dans les copies de travail aux enfants. Il ne garantit pas une protection complète depuis tous les clients Codex.

## Faire un premier essai

1. Installez le plugin avec `codex-mod add orchestrator` depuis le registre local du mod. Relancez la copie moddée de Codex.
2. Ouvrez un chat du projet et cliquez sur **Orchestrator**. Le panneau **Suivi** s’ouvre à côté du chat. **Ouvrir le suivi** donne une vue plus large.
3. Ouvrez **Paramètres › Mods › Orchestrator** et vérifiez le **Projet**. Pour un essai local, gardez **SQLite local** comme **Source** et réglez **Tâches simultanées** sur 1. Cliquez sur **Enregistrer**.
4. Cliquez sur **Ajouter** puis **Nouveau ticket**. Donnez-lui le titre « Retrouver mon brouillon » et décrivez le résultat attendu. Par exemple, « Quand je passe du chat A au chat B puis reviens au chat A, je retrouve le texte non envoyé. Le chat B conserve son propre brouillon. »
5. Dans le chat d’origine au repos, dépliez **Session distincte avec contrôle local**. Lisez les limites puis cliquez sur **Créer la session encadrée**. Vérifiez la mention **Contrôle local actif** dans le nouveau chat. Vous y retrouvez les tickets du projet. Si l’option manque ou que le contrôle échoue, le suivi reste disponible et le lancement est bloqué.
6. Sélectionnez le ticket et cliquez sur **Lancer**. Si le projet n’a pas encore [accès au dépôt Git](projet.md), vérifiez le dossier affiché dans la fenêtre de confirmation. Autorisez l’accès uniquement si vous reconnaissez le dépôt. Le lancement continue aussitôt et chaque agent reçoit sa propre copie de travail. Vous pouvez aussi annuler et garder le ticket pour plus tard.
7. Dans **Spécification**, dépliez **Preuve**. Si la proposition oublie le cas du chat B, utilisez **Demander une correction**. Cliquez sur **Valider** lorsque les deux cas sont couverts.

## Suivre plusieurs sujets

Dans **Ajouter**, choisissez **Préparer un lot** et cochez les tickets voulus. Pour en faire avancer deux ensemble, réglez **Tâches simultanées** sur 2 ou plus. Chaque ticket a sa propre branche et demande sa propre validation. Dans les [paramètres du projet](projet.md), vous pouvez confier le cadrage de chaque nouveau ticket à **2, 3 ou 4 spécialistes**. Ils partagent les places disponibles avec les autres tickets. Un agent rassemble ensuite leurs contributions en une seule spécification à valider. Le développement, les tests et la revue restent successifs sur chaque ticket.

Pour deux tickets avec quatre spécialistes chacun, prévoyez seize créations d’agents avant les corrections. À la création de la session encadrée, une [capacité de 24](projet.md) laisse une marge pour les reprises. Vous pouvez garder deux tâches simultanées pour le projet.

Le [guide du suivi](interface.md) explique comment déplier une ligne, redimensionner le panneau, ouvrir un agent en plein écran et lui envoyer un complément sans l’écrire dans le chat principal.

## Que se passe-t-il après ma validation sur un moteur compatible ?

La validation autorise le passage au développement. Le prochain agent attend une place disponible et la libération de la branche du ticket. Les tests et la revue portent ensuite sur le même commit. Le suivi s’arrête à la revue locale. La création d’une pull request, la fusion et la mise en production restent à votre charge.

- [Préparer le projet et choisir la source des tickets](projet.md)
- [Suivre les agents, comprendre les preuves et débloquer une étape](suivi.md)
