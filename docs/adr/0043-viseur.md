# 0043 · Déléguer la revue graphique à Viseur

Décision du 17 décembre 2026. Complète les ADR 0001 et 0042.

Le dépôt conserve les scénarios, les montages en contexte et isolés et les métadonnées Playwright. Le rapport JSON et ses pièces jointes constituent le contrat avec Viseur. La commande de revue appelle le binaire externe lié localement. Le lanceur, le serveur, SQLite, l’éditeur, les exports, MCP et leurs tests vivent dans le dépôt Viseur.

Le paquet de développement se lie avec Bun sans entrée locale dans le lockfile. L’installation standard et la CI de rendu restent autonomes. Le stockage de revue est ignoré sous `.viseur/`. Les clés de vue et les empreintes des captures sont conservées pour reprendre les sessions enregistrées. Les [instructions de migration](../specs/review.md) décrivent la sauvegarde et le renouvellement des captures.
