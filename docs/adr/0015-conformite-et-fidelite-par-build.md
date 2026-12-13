# 0015 — Conformité de l'adaptateur et fidélité du kit, mesurées par build

- Statut : accepté (vérifié en direct sur Codex 26.1201.41126 le 2026-12-11)
- Date : 2026-12-11
- Complète : [0006](0006-regle-d-or.md) (tests de contrat), [0007](0007-theme-du-kit-ui.md) (profil de thème)

## Contexte

Les fixtures HTML de l'adaptateur vérifient le profil contre une structure figée : elles ne voient pas qu'une nouvelle version Store a changé un attribut, un canal ou une variable. Le kit, lui, réimplémente les composants de Codex sur ses jetons : rien ne dit aujourd'hui de combien il s'en écarte, ni dans quel thème. Les instantanés DOM ne répondent à aucune des deux questions : ils figent notre propre sortie, pas celle de Codex.

## Décision

Le cœur porte deux **sondes** exécutées dans la page réelle, à la demande, par `__chatgptMod.probe(nom)` (nouvelle entrée de l'hôte, à côté de `diagnostics()`) :

1. **`conformance`** : tout ce dont l'adaptateur dépend sur ce build, vérifié en naviguant avec le routeur de l'app (accueil, Paramètres, page « Mods ») sans rien modifier : profil exact ou de repli, variables du thème toutes définies, requête app-server en lecture seule (`model/list`) décodée, appels RPC décodés sur le `MessagePort`, envoi page → main, pont preload, ancres attendues sur chaque écran, éditeur du composer, projets lus dans la barre latérale, navigation et panneau des Paramètres, React de l'app, `Button`, `Tooltip` et glyphes trouvés ([0016](0016-composants-codex-reutilises.md)). Chaque contrôle est `ok`, `degraded` (le cœur se dégrade), `broken` (une capacité publique ne marche plus) ou `skipped` (contexte absent : une ancre de message demande un chat ouvert) et nomme le fichier et la clé du profil à mettre à jour.
2. **`fidelity`** : des paires « élément Codex réel ↔ échantillon du kit », comparées par styles calculés dans les deux thèmes (`data-theme` posé puis retiré). L'échantillon est rendu dans le même parent que la référence, pour hériter des mêmes variables. Les boutons sont comparés à une matrice rendue par le `Button` de Codex lui-même (8 couleurs × 4 variantes, 9 tailles, formes) : les boutons à l'écran portent des surcharges de contexte qui fausseraient la mesure. Tolérances : 0,5 px, 3/255 par canal, couches d'ombre transparentes ignorées.

Les sélecteurs des références, les routes, la requête de contrôle et les ancres attendues vivent dans le profil du build (`packages/codex-adapter/src/profiles/26-1201/ui.ts`) ; les échantillons du kit vivent dans l'adaptateur et ne connaissent pas Codex. Les tests des plugins n'y touchent pas.

**`chatgpt-mod doctor`** (distribution Windows du patcher) lance la copie avec un port de débogage (9339 par défaut), attend que l'app soit rendue, collecte `diagnostics()` et les deux rapports, écrit `<racine>/reports/<version de l'app>/{conformance.json, fidelity.json, summary.md}` et arrête la copie. `--attach` contrôle une copie déjà lancée sans l'arrêter. Le code de sortie est non nul si un contrôle est `broken`. `install` et `launch` le lancent après l'installation d'une nouvelle version Store (`--skip-doctor` pour s'en passer) ; un échec ne bloque jamais le lancement. Le patcher parle à la page par un service `AppProbe` (CDP en vrai, faux en test) et le client CDP partagé `packages/cdp`.

## Conséquences

- Une mise à jour Store produit, au premier lancement, un rapport qui dit ce qui est cassé et quel profil modifier, avant que l'utilisateur ne le découvre.
- La fidélité devient un chiffre par build et par thème (26.1201 : 92 mesures identiques sur 100 lors d’une étape intermédiaire, puis 94 sur 100 dans le [rapport archivé](../research/fidelity/reports/26.1201.41126/summary.md), détail dans [la recherche](../research/fidelity/README.md)) ; un écart du kit se corrige à la source (jeton, défaut, CSS) et se revérifie avec la même commande.
- Les sondes pilotent l'interface de la copie (navigation, thème temporaire, ouverture d'un menu, rendu caché d'échantillons) : on les lance sur la copie isolée, pas pendant qu'on y travaille. Elles n'écrivent dans aucun chat.
- `doctor` arrête la copie qu'il a lancée, jamais l'app officielle (même ciblage que `stop`).

## Alternatives écartées

- **Snapshots DOM** du kit : figent notre sortie, ne voient ni Codex ni le rendu.
- **Captures comparées à Codex** : l'image dépend du contenu de l'utilisateur (chats, projets, fond d'écran) ; les styles calculés isolent ce qui relève du design system.
- **Sondes dans le patcher via CDP** (sélecteurs envoyés depuis le CLI) : déplacerait la connaissance du build hors de l'adaptateur, contre [0006](0006-regle-d-or.md).
