# 0013 — Réglages persistés dans config.json et page « Mods » des Paramètres

- Statut : accepté ; présentation de la page remplacée par [0031](0031-page-mods-en-liste.md)
- Date : 2026-12-10

## Contexte

`useSetting` écrivait dans le `localStorage` du profil de la copie : invisible, perdu avec le profil, et différent de `config.json` que l'utilisateur édite déjà. Les plugins veulent aussi des réglages visibles dans la vraie page Paramètres.

## Décision

**Stockage** : `config.json` → `plugins.<id>.settings.<clé>` (valeur JSON). Le loader envoie au boot un instantané (`HostBoot.settings`, texte JSON par clé) : la lecture reste synchrone. Une écriture met la fenêtre à jour aussitôt, puis passe par le pont ([0010](0010-pont-renderer-main.md)) ; le main relit le fichier, remplace la seule clé (le reste du fichier, y compris les clés inconnues, est conservé), écrit de façon atomique (renommage après réservation exclusive de `config.json.worktrees.partial`, [ADR 0030](0030-acces-depot.md)), sérialise les écritures et diffuse `settings-changed` à toutes les fenêtres. Un fichier illisible ou invalide n'est jamais écrasé : l'écriture échoue avec un diagnostic. `json: null` supprime la valeur. Sans pont, repli sur `localStorage`.

**Page Paramètres** : l'adaptateur ajoute un groupe « chatgpt-mod » avec une entrée « Mods » à la navigation de la page Paramètres officielle (classes recopiées d'une entrée native). La sélectionner masque le contenu natif du panneau et affiche une page « Mods » ; cliquer une entrée native rend le contenu et la sélection d'origine. `Anchors.Settings.Section` se résout dans cette page ; le cœur encadre chaque composant monté d'un titre au nom du plugin. `settingsSection([Setting...])` génère la section depuis les `defineSetting(clé, schéma, défaut, { label, description, options })` : interrupteur pour un booléen, liste pour `options`, champ pour le reste.

## Conséquences

- Les réglages survivent à une réinstallation de la copie et se lisent dans un seul fichier.
- Le formulaire généré vit dans le SDK, qui ne dépend pas du kit UI : il est sobre (styles en ligne sur les variables de Codex). Le rendre avec les composants du kit (via un service du cœur) est un point ouvert.
- La page « Mods » n'est pas une route de l'app : elle disparaît quand on quitte les Paramètres, et la recherche des Paramètres ne la trouve pas.

## Alternatives écartées

- Écrire `config.json` depuis le renderer : impossible sans Node.
- Ajouter une vraie route de Paramètres : demanderait de connaître le routeur interne de l'app.
