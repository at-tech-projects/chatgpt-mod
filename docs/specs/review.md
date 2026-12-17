# Revue graphique avec Viseur

ChatGPT Mod produit les captures avec le [projet Playwright de composants](playwright-components.md). Viseur fournit l’interface de revue, les sessions, l’export et MCP. Les deux dépôts se développent et se testent séparément.

## Installer le lien local

Avec les deux dépôts côte à côte, depuis la racine de ChatGPT Mod, exécuter une fois les commandes suivantes. Adapter le chemin de Viseur si nécessaire.

```sh
bun install --frozen-lockfile
(cd ../viseur && bun install --frozen-lockfile && cd apps/review && bun link)
bun run review:install
bun run review
```

La commande `bun run review:install` exécute `bun link --no-save @viseur/review`. Le lien reste local et ne modifie pas les dépendances du dépôt. Si une réinstallation retire le lien, réexécuter la commande de liaison depuis ChatGPT Mod. Pour les captures, Chromium doit être installé comme pour `bun run test:components`. Les contrôles ordinaires et la CI de ChatGPT Mod ne nécessitent pas Viseur.

## Ouvrir et reprendre

Ouvrir [Viseur](http://127.0.0.1:4176). Au premier lancement, le lanceur exécute le projet Playwright `components` avec quatre workers et le rapport JSON. Les démarrages suivants relisent `.viseur/tests.json`. La base `.viseur/reviews.sqlite`, ses fichiers associés et les ZIP dans `.viseur/exports/` restent locaux. Pour changer le port, lancer `REVIEW_PORT=4177 bun run review`. Le navigateur conserve ses brouillons par origine. Attendre la sauvegarde avant de fermer ou de changer de port.

Lors d’une migration depuis l’ancienne interface, attendre « Sauvegardé », télécharger la sauvegarde SQLite puis arrêter le serveur. Conserver intégralement l’ancien dossier de données. Si `.viseur/` n’existe pas, y copier la sauvegarde sous le nom `reviews.sqlite`, le rapport `tests.json` et les exports. Ne pas écraser une autre base. Les brouillons non synchronisés de l’ancien navigateur ne sont pas importés. Vérifier les sessions et l’historique avant de reprendre.

## Annoter et corriger

Sélectionner le plugin, la session, la vue et le thème. Le cadre **Cible** indique le repère du test. **Composant seul** ouvre le second montage quand il existe. Cliquer ou tracer un rectangle, décrire la correction et vérifier le récapitulatif. Les retours des deux rendus sont distincts.

**Exporter** crée un ZIP local. **MCP** propose une configuration temporaire pour un agent local. Relire le périmètre et les données avant partage. Le lancement par `bun run review` autorise la recapture du projet de tests local pour les soumissions explicitement autorisées. Le rapport courant reste en place pendant la comparaison. Les fichiers JSON ouverts seuls dans le dashboard restent des imports statiques.

Pour publier les nouveaux rendus du catalogue après validation, attendre la sauvegarde, arrêter le serveur de ce dépôt, puis lancer `bun run review --refresh`. Recharger la page. Les tests ne mettent pas à jour les références visuelles. En cas d’échec, le dernier rapport valide reste disponible. Consulter **Comparer** et **Historique** avant de restaurer un ancien retour.

Voir le [skill de revue](../../.agents/skills/playwright-review/SKILL.md) et le [contrat des pièces jointes](playwright-components.md#revue-graphique).
