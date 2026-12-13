# Redimensionner la fenêtre et les panneaux de plugin

Trois emplacements ont des règles différentes. Un onglet partage la largeur disponible avec le chat. Un panneau flottant se superpose à la fenêtre. Une fenêtre détachée dispose de son propre cadre système. L’emplacement demandé à `usePanel(panel).open(...)` détermine laquelle de ces règles s’applique.

## Onglet en vue fractionnée

`defineTab`, `useTab` et `usePanel(...).open("tab")` passent par le type unique `chatgpt-mod:tab` de l’[ADR 0022](../adr/0022-onglets-de-plugin-dans-la-barre-de-codex.md). Codex gère le bandeau, la poignée accessible, les raccourcis et la vue complète. Une ouverture en arrière-plan conserve la sélection. Sélectionner un onglet dans le bandeau garde la disposition courante. Une ouverture explicite avec `fullView: true` demande la vue complète et `fullView: false` la vue fractionnée.

### Profil 26.1209.22210

Les onglets de plugin et « Nouvel onglet » partagent la largeur native du volet droit. Sur ce build, Codex associe le rapport entre les volets à l’identité de la configuration de largeur. Une configuration par panneau faisait changer ensemble la largeur du volet et la place du bandeau à chaque sélection. Le type de plugin laisse donc `paneWidth` indéfini, y compris lors du rechargement du cœur dans une page qui connaît déjà ce type.

À largeur de fenêtre et nombre d’onglets constants, passer d’un onglet de plugin à un autre ou à un onglet ordinaire ne doit pas déplacer le séparateur ni redimensionner les titres. Ajouter un onglet peut réduire la place de chaque titre dans le même bandeau. Codex garde la main sur les limites en fenêtre étroite et sur le redimensionnement à la souris ou au clavier. Un réglage manuel s’applique au volet partagé. Un type natif qui demande sa propre largeur reste libre de le faire.

Le cœur n’impose plus les 336 px initiaux et ne lit, ne remplace ni ne supprime les anciennes préférences `chatgpt-mod:tab-width:<plugin>/<panneau>` dans le stockage local de la copie. Elles restent disponibles en cas de retour à une version précédente. La [mémorisation des onglets ouverts par chat](../adr/0023-persistance-des-onglets-de-plugin.md) reste indépendante de la largeur.

### Profil 26.1201 et profil de repli

Le type conserve `paneWidth(props)` et la forme historique `{ defaultWidth: 336, storageKey: "chatgpt-mod:inspector-width:v1" }`. Le séparateur natif mémorise un rapport commun aux onglets de plugin sous une clé distincte de celle des onglets ordinaires. Ce réglage numérique relève du stockage de Codex, potentiellement partagé avec l’application officielle. Il ne contient aucun identifiant de plugin ou de chat.

## Panneau flottant

`usePanel(...).open("side")` utilise la largeur déclarée ou 336 px. La poignée nommée **Largeur de …** accepte le pointeur et les flèches par pas de 10 px. Début et Fin atteignent les bornes. Le minimum de 280 px cède si la fenêtre ne laisse pas cette place entre les marges de 12 px. Le maximum vaut la moitié de la place disponible, sans descendre sous le minimum.

La largeur est enregistrée séparément sous `chatgpt-mod:side-width:<plugin>/<panneau>`. Une annulation restaure la largeur précédente. Un changement de taille de la fenêtre borne l’affichage sans remplacer le choix enregistré. Un stockage refusé ou invalide laisse la poignée utilisable.

## Fenêtres Electron

- La fenêtre principale appartient à Codex. Les dimensions minimales de son cadre dépendent de l’application et du système. Le pont de l’[ADR 0021](../adr/0021-controles-de-fenetre-et-raccourcis.md) conserve les cibles et les schémas existants. Une action `set-bounds` demandant une taille rétablit une fenêtre agrandie avant de l’appliquer, hors plein écran. Une demande de position seule ne déclenche pas ce rétablissement.
- `usePanel(...).open("window")` crée une fenêtre avec cadre système redimensionnable. La taille demandée, par défaut 960 × 720, est bornée à la zone de travail de l’écran de la fenêtre source. Le minimum est de 320 × 240, réduit si l’écran est plus petit. La taille normale de chaque panneau est retenue après redimensionnement manuel jusqu’à la fin du processus principal. Rouvrir une fenêtre encore présente la ramène au premier plan.

## Couverture hors ligne

Les tests Happy DOM vérifient le type enregistré et les changements de sélection entre deux onglets de plugin et un onglet natif. La fixture fournit les dimensions du bandeau et du volet. Les tests simulent les mesures après un geste et en fenêtre étroite, puis vérifient que le cœur ne substitue aucune largeur et préserve les anciens réglages. Pour le panneau flottant, ils vérifient la poignée, le clavier, le pointeur, les bornes et la conservation du composant. Le double Electron vérifie le passage par le pont, la taille et la notification de la fenêtre principale ainsi que la réouverture d’une fenêtre détachée. Happy DOM ne calcule pas le rendu Chromium. Dans la copie, comparer le bord gauche du bandeau et du volet, puis la largeur de chaque titre à nombre d’onglets constant, pendant les allers-retours. Répéter après un déplacement de la poignée puis après réduction et agrandissement de la fenêtre. Vérifier séparément la pleine vue explicite et le retour en vue fractionnée.

```powershell
bun test --parallel ./packages/codex-adapter/test/tabs/tabs.test.tsx ./packages/codex-adapter/test/surfaces/panels.test.tsx ./packages/codex-adapter/test/native/native-window.test.tsx ./packages/loader/test/electron/window.test.ts ./packages/loader/test/trackers/bridge.test.ts
```
