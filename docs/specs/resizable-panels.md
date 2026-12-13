# Redimensionner la fenêtre et les panneaux de plugin

Trois emplacements ont des règles différentes. Un onglet partage la largeur disponible avec le chat. Un panneau flottant se superpose à la fenêtre. Une fenêtre détachée dispose de son propre cadre système. L’emplacement demandé à `usePanel(panel).open(...)` détermine laquelle de ces règles s’applique.

## Onglet en vue fractionnée

`defineTab`, `useTab` et `usePanel(...).open("tab")` passent par le type unique `chatgpt-mod:tab` de l’[ADR 0022](../adr/0022-onglets-de-plugin-dans-la-barre-de-codex.md). Seul ce type déclare `paneWidth(props)`. Codex garde sa barre, sa poignée accessible, le calcul du rapport entre les volets, ses raccourcis et la vue complète. Une ouverture en arrière-plan ne sélectionne aucun onglet.

| Profil          | Largeur et mémorisation                                                                                                                                                                                                                                                                                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `26.1209.22210` | `initialWidth(available)` reçoit la place hors barre latérale. La largeur initiale vise 336 px, ou le dernier choix local, avec 480 px réservés au chat quand les 320 px minimaux du panneau le permettent. Codex retient le rapport par identité de configuration, stable pendant l’enregistrement du panneau.                                                                      |
| `26.1201.*`     | Forme historique `{ defaultWidth: 336, storageKey: "chatgpt-mod:inspector-width:v1" }`. Le séparateur natif mémorise un rapport commun aux onglets de plugin sous une clé distincte de celle des onglets ordinaires. Ce réglage numérique relève du stockage de Codex, potentiellement partagé avec l’application officielle. Il ne contient aucun identifiant de plugin ou de chat. |

Sur 26.1209, le cœur lit `aria-valuenow` en fin de geste ou de commande clavier uniquement pour le volet droit du plugin actif en vue fractionnée. Il conserve le nombre de pixels dans le `localStorage` de la copie sous `chatgpt-mod:tab-width:<plugin>/<panneau>`. Le réglage est commun aux chats qui ouvrent ce panneau. Si la structure ne correspond plus au profil, le geste natif reste disponible sans cette mémorisation. Codex exclut ces onglets de ses dispositions partagées. Le cœur [mémorise séparément les onglets ouverts par chat](../adr/0023-persistance-des-onglets-de-plugin.md) dans la copie.

### Panneau flottant

`usePanel(...).open("side")` utilise la largeur déclarée ou 336 px. La poignée nommée **Largeur de …** accepte le pointeur et les flèches par pas de 10 px. Début et Fin atteignent les bornes. Le minimum de 280 px cède si la fenêtre ne laisse pas cette place entre les marges de 12 px. Le maximum vaut la moitié de la place disponible, sans descendre sous le minimum.

La largeur est enregistrée séparément sous `chatgpt-mod:side-width:<plugin>/<panneau>`. Une annulation restaure la largeur précédente. Un changement de taille de la fenêtre borne l’affichage sans remplacer le choix enregistré. Un stockage refusé ou invalide laisse la poignée utilisable.

### Fenêtres Electron

- La fenêtre principale appartient à Codex. Les dimensions minimales de son cadre dépendent de l’application et du système. Le pont de l’[ADR 0021](../adr/0021-controles-de-fenetre-et-raccourcis.md) conserve les cibles et les schémas existants. Une action `set-bounds` demandant une taille rétablit une fenêtre agrandie avant de l’appliquer, hors plein écran. Une demande de position seule ne déclenche pas ce rétablissement.
- `usePanel(...).open("window")` crée une fenêtre avec cadre système redimensionnable. La taille demandée, par défaut 960 × 720, est bornée à la zone de travail de l’écran de la fenêtre source. Le minimum est de 320 × 240, réduit si l’écran est plus petit. La taille normale de chaque panneau est retenue après redimensionnement manuel jusqu’à la fin du processus principal. Rouvrir une fenêtre encore présente la ramène au premier plan.

## Couverture hors ligne

Les tests Happy DOM vérifient le type enregistré, la lecture de la poignée, le retour aux onglets natifs, le clavier, le pointeur, les bornes et la conservation du composant. Le double Electron vérifie le passage par le pont, la taille et la notification de la fenêtre principale ainsi que la réouverture d’une fenêtre détachée. Le rendu Chromium, le comportement des cadres Windows et macOS et les seuils réels de Codex restent à vérifier dans la copie.

```powershell
bun test --parallel ./packages/codex-adapter/test/tabs/tabs.test.tsx ./packages/codex-adapter/test/surfaces/panels.test.tsx ./packages/codex-adapter/test/native/native-window.test.tsx ./packages/loader/test/electron/window.test.ts ./packages/loader/test/trackers/bridge.test.ts
```
