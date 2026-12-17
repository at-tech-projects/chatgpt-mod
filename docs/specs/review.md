# Atelier · Revue graphique locale

Depuis la racine du dépôt, lancer `bun run review` et ouvrir [Atelier](http://127.0.0.1:4176). Au premier lancement, l’outil joue le projet Playwright `components` dans Chromium, puis conserve son rapport. Il charge uniquement les images des tests réussis. Une relance réutilise le dernier rapport. Pour changer le port, lancer `REVIEW_PORT=4177 bun run review`.

## Gérer ses revues

Cliquer sur le nom de la revue dans l’en-tête. **Nouvelle revue** démarre une session vierge sans perdre la précédente. **Dupliquer** conserve les retours comme point de départ. Renommer, archiver et restaurer depuis le même panneau. Une archive reste disponible en lecture seule. La suppression d’une session est définitive.

**Récapitulatif** rassemble les retours de la session sur tous les thèmes et modes. Rechercher une note, cliquer sur un titre pour ouvrir la bonne variante ou sélectionner plusieurs lignes pour les exclure de l’export, les réintégrer ou les effacer. Les flèches d’annulation de l’en-tête, Cmd ou Ctrl + Z et Cmd ou Ctrl + Maj + Z agissent dans la revue en dehors des champs de saisie.

- **Effacer la vue** réinitialise uniquement le rendu affiché.
- **Réinitialiser le composant** réinitialise ses variantes dans cette session.
- **Réinitialiser toute la revue**, dans le récapitulatif, inclut les vues filtrées. Ces trois actions peuvent être annulées.
- **Stockage local**, accessible par l’icône de disque, donne les volumes, la sauvegarde SQLite et les nettoyages définitifs. **Effacer toutes les revues** concerne tous les projets. Les ZIP se nettoient séparément.

Consulter la [spécification des sessions et du stockage](review-sessions.md) pour les règles de migration, de concurrence et de récupération.

## Parcourir et annoter

1. Choisir le plugin et le thème. Rechercher un nom de composant, de dossier ou de vue. Les flèches gauche et droite parcourent la liste filtrée. Le lien avec `#` permet de retrouver une capture.
2. Le cadre bleu **Cible** montre le repère du test dans son contexte. Il peut désigner une partie du composant. Activer **Composant seul** pour ouvrir le second rendu React créé par Playwright. Cliquer à nouveau pour revenir au contexte. Chaque rendu garde ses notes, ses décisions et son historique. Ouvrir **Fiche technique** pour le nom React, la source, le test, le localisateur, les styles et l’arbre ARIA. Masquer le cadre avec **Cible** pour voir les couleurs originales. Si le bouton est désactivé sur un ancien rapport, régénérer les captures. Cliquer sur un point ou tracer un rectangle. Saisir le résultat attendu dans le commentaire numéroté. Pour un retour global, choisir **Commenter la vue**. Définir la priorité et cocher **Deux thèmes** si nécessaire. Les images sont statiques. Utiliser **Taille réelle** et la main pour examiner les détails. Les contrôles représentés dans l’image ne sont pas interactifs.
3. Choisir **Validé**, **Modifier**, **Retirer** ou **Discuter**. Cliquer à nouveau pour annuler une décision. Une décision concerne une variante. **Retirer** enregistre une intention et ne supprime aucun fichier.
4. Attendre **Sauvegardé** avant de quitter. Une copie temporaire dans le navigateur protège les modifications en cours d’enregistrement. La base SQLite garde les révisions. En cas de conflit entre fenêtres, choisir **Télécharger le brouillon**. Vérifier que le fichier local `brouillon.json` contient les modifications en attente, puis choisir **Recharger** et confirmer leur abandon pour retrouver la version du serveur. Comparer les décisions et les notes du fichier avec l’historique de chaque vue (identifiant `action.save.id` pour une modification) et reporter manuellement les changements à conserver. **Exporter** reste désactivé tant que la sauvegarde est en attente. Une erreur de sauvegarde nécessite de vérifier le serveur et l’espace disponible.

## Préparer le dossier pour un agent

**Exporter** rassemble les décisions et les commentaires inclus de la session sélectionnée dans tous les thèmes, indépendamment du filtre. Relire le prompt puis choisir **Créer le ZIP**. L’archive reste dans `tools/review/.output/exports/`. Copier l’instruction pour un agent local avec accès au dépôt, ou joindre l’archive à un agent distant et lui demander de lire `PROMPT.md`. Vérifier les captures et commentaires avant tout partage.

- `PROMPT.md` donne les priorités, le périmètre, les attentes et les vérifications, avec les chemins des tests et les modules probables.
- `manifest.json` associe les dossiers numérotés aux tests, thèmes, dimensions, empreintes et décisions. Les coordonnées sont des fractions de l’image originale depuis le coin supérieur gauche.
- Le ZIP joint aussi le rendu associé (`isole.png` ou `contexte.png`) et ses métadonnées quand il existe. Chaque dossier contient `cible.png` si les limites du repère sont connues, puis `original.png`, `annote.png`, un détail par repère et, si disponibles et pertinents, `avant.png` et `autre-theme.png`. Les notes globales ne produisent pas de recadrage.

Le serveur écoute sur la boucle locale. Il n’envoie rien à un agent. Un agent local peut lire les retours courants via `GET /feedback?plugin=<id-plugin>&session=<id>`. Remplacer `<id-plugin>` par la valeur de `plugin` dans `GET /data`. Les archives sont limitées à 128 Mio par requête. Le rapport, les exports et la base `reviews.sqlite` se trouvent dans `tools/review/.output/`, ignoré par Git. Conserver ce dossier pour reprendre la revue.

## Comparer après correction

Arrêter le serveur après sauvegarde puis lancer `bun run review --refresh`. Recharger le navigateur. Si la capture a changé, **Comparer** affiche la précédente à côté de la nouvelle. L’ancienne décision reste dans **Historique**. La restauration reprend le texte et les coordonnées relatives de la révision choisie. Vérifier les repères si la composition a changé. Un échec des tests conserve le rapport précédent.

## Brancher un autre plugin

Le [test de composant](playwright-components.md) doit joindre un PNG en mémoire via le second argument du test. Un titre stable par fichier, terminé par ` · dark` ou ` · light`, réunit deux variantes. Sans suffixe, le rendu est classé sous **Standard**. Les images jointes par chemin et les captures d’échec sont exclues. La pièce JSON facultative `review-bounds` indique le rectangle en pixels dans la page complète. Utiliser `reviewBounds(target)` de `@chatgpt-mod/playwright` pour tenir compte du défilement. Les pièces texte facultatives `review-target` et `review-aria` indiquent le repère et un extrait accessible du contrôle ciblé.

```ts
await info.attach("review-bounds", {
  body: JSON.stringify(await reviewBounds(target)),
  contentType: "application/json",
})
await info.attach("review-target", { body: target.toString(), contentType: "text/plain" })
await info.attach("review-aria", {
  body: (await target.ariaSnapshot()).slice(0, 1800),
  contentType: "text/plain",
})
await info.attach(info.title, {
  body: await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide" }),
  contentType: "image/png",
})
```

La commande ne modifie ni les références visuelles, ni la configuration de Codex. Voir le skill de revue `.agents/skills/playwright-review/SKILL.md`.
