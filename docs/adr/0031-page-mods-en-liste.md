# ADR 0031 · Page Mods en liste, une page par mod

Décision du 13 décembre 2026. Remplace la présentation de la page « Mods » décrite dans [0013](0013-reglages-persistes-et-page-parametres.md). Le stockage des réglages dans `config.json` ne change pas.

## Contexte

La page empilait une section par plugin, que le cœur titrait et entourait d’une bordure. Avec cinquante mods, elle devenait une colonne sans fin, et chaque section montait son composant React dès l’ouverture des Paramètres, même hors de l’écran. Le cadre n’avait pas de marge intérieure : le contenu des plugins riches touchait la bordure, et leurs propres titres se retrouvaient à l’intérieur d’une carte.

## Décision

- La page « Mods » affiche d’abord la section du cœur sous **Général**, puis **Réglages par mod** : les plugins qui montent `Anchors.Settings.Section`, triés par nom (sans tenir compte de la casse, nombres dans l’ordre naturel). À partir de 8 mods, un champ filtre la liste par nom ou identifiant, sans tenir compte des accents. Entrée ouvre le premier résultat, les flèches passent du champ aux lignes.
- Choisir un mod ouvre sa page : un bouton **Mods** pour revenir, le nom du plugin en titre, puis ses composants. Le retour restaure le défilement et remet le focus sur la ligne du mod. Le contenu glisse dans le sens de la navigation, et un fondu le remplace quand le système demande moins d’animations. L’entrée **Mods** de la navigation ramène toujours à la liste et vide la recherche.
- Le composant d’un plugin n’est monté que pendant que sa page est ouverte. La section du cœur reste montée pendant toute la visite et se masque sur la page d’un mod, pour que la liste revienne exactement comme elle était.
- Le cœur ne dessine plus ni cadre ni titre autour d’un composant. La page porte le nom du plugin et le composant gère sa mise en page. `settingsSection` rend des lignes séparées par un filet, comme les réglages de Codex. Un plugin riche compose `SettingsSection` et `SettingsRow` du kit.

## Conséquences

- Un composant de réglages démarre à l’ouverture de sa page et s’arrête au retour à la liste. Un plugin ne doit pas y placer de travail de fond : ce travail reste dans `setup`.
- Un plugin qui comptait sur la bordure du cœur doit grouper ses lignes lui-même.
- Un mod sans réglages n’apparaît pas dans la liste.
- La page reste hors du routeur de l’app ([0013](0013-reglages-persistes-et-page-parametres.md)) : aucun lien direct vers la page d’un mod.
- Le kit de test (`testCore`) monte toujours la section, sans liste ni page. Les tests de plugin ne reproduisent donc pas le montage différé. Le [scénario de l’adaptateur](../../packages/codex-adapter/test/mods-settings/mods-page.test.tsx) vérifie que les réglages se montent à l’ouverture de la page du mod.

## Alternatives écartées

- Une entrée par mod dans la navigation des Paramètres : cinquante entrées allongent la barre latérale de Codex au lieu de la page.
- Des sections repliables sur une seule page : la page reste longue, et chaque section dépliée monte son composant.
