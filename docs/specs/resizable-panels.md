# Redimensionner la fenêtre et les panneaux de plugin

## Vérification dans une copie Windows

1. Rétablir la fenêtre principale si elle est agrandie et quitter le plein écran. Tirer un bord ou choisir **Taille** dans le menu système (Alt + Espace), puis utiliser les flèches et Entrée. Contrôler aussi le passage sur un autre écran.
2. Afficher une conversation avec un brouillon, puis ouvrir **Suivi** en vue fractionnée. À 1 280 px de largeur intérieure et avec une barre latérale de 260 px, viser **336 px pour Suivi et environ 684 px pour le chat** à la première ouverture. La capture de référence `106-resumed.png` donnait respectivement 668 et 352 px. Les bordures, le zoom et une préférence déjà mémorisée peuvent modifier la mesure.
3. Déplacer la séparation à la souris. Avec Tab, atteindre le séparateur vertical et essayer ←, →, Début et Fin. Sur une poignée à gauche du panneau, ← agrandit le panneau. Vérifier le focus, la saisie et le brouillon.
4. Basculer vers **Modifications**, puis revenir à **Suivi**. Essayer aussi la vue complète et un autre chat. Chaque onglet natif doit conserver sa propre disposition. Fermer puis rouvrir le panneau, recharger la copie et comparer à largeur de fenêtre identique.
5. Réduire puis agrandir la fenêtre, barre latérale ouverte et fermée, puis répéter à 150 % de zoom. Codex peut replier un volet au passage de ses seuils. Vérifier que le compositeur reste accessible et que la poignée ne se dédouble pas.

Dans la console de la **copie**, cette mesure en pixels CSS se limite à la géométrie des panneaux visibles et à la valeur des séparateurs. Elle ne modifie ni la fenêtre ni le chat.

```js
;({
  fenetre: [innerWidth, innerHeight],
  panneaux: [
    ...document.querySelectorAll(
      '[data-app-shell-tab-panel-controller="right"], [data-chatgpt-mod-panel]',
    ),
  ]
    .filter(
      (node) => !node.closest('[inert], [aria-hidden="true"]') && node.getClientRects().length,
    )
    .map((node) => Math.round(node.getBoundingClientRect().width)),
  separateurs: [
    ...document.querySelectorAll('[role="separator"][aria-orientation="vertical"]'),
  ].map((node) => [node.getAttribute("aria-label"), node.getAttribute("aria-valuenow")]),
})
```

## Contrats de l’adaptateur

Le SDK reste inchangé. `defineTab`, `useTab` et `usePanel(...).open("tab")` passent par le type unique `chatgpt-mod:tab` de l’[ADR 0022](../adr/0022-onglets-de-plugin-dans-la-barre-de-codex.md). Seul ce type déclare `paneWidth(props)`. Codex garde sa barre, sa poignée accessible, le calcul du rapport entre les volets, ses raccourcis et la vue complète. Une ouverture en arrière-plan ne sélectionne aucun onglet.

| Profil          | Largeur et mémorisation                                                                                                                                                                                                                                                                                                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `26.1209.22210` | `initialWidth(available)` reçoit la place hors barre latérale. La largeur initiale vise 336 px, ou le dernier choix local, avec 480 px réservés au chat quand les 320 px minimaux du panneau le permettent. Codex retient le rapport par identité de configuration, stable pendant l’enregistrement du panneau.                                                                                 |
| `26.1201.*`     | Forme historique `{ defaultWidth: 336, storageKey: "chatgpt-mod:inspector-width:v1" }`. Le séparateur natif mémorise un rapport commun aux onglets de plugin sous une clé distincte de celle des onglets ordinaires. Ce réglage numérique relève du stockage de Codex, potentiellement partagé avec l’application officielle. Il ne contient aucun identifiant de plugin, de chat ou de ticket. |

Sur 26.1209, le cœur lit `aria-valuenow` en fin de geste ou de commande clavier uniquement pour le volet droit du plugin actif en vue fractionnée. Il conserve le nombre de pixels dans le `localStorage` de la copie sous `chatgpt-mod:tab-width:<plugin>/<panneau>`. Le réglage est commun aux chats qui ouvrent ce panneau. Si la structure ne correspond plus au profil, le geste natif reste disponible sans cette mémorisation. La [persistance des routes](../adr/0023-persistance-des-onglets-de-plugin.md) reste désactivée pour les plugins.

### Panneau flottant

`usePanel(...).open("side")` utilise la largeur déclarée ou 336 px. La poignée nommée **Largeur de …** accepte le pointeur et les flèches par pas de 10 px. Début et Fin atteignent les bornes. Le minimum de 280 px cède si la fenêtre ne laisse pas cette place entre les marges de 12 px. Le maximum vaut la moitié de la place disponible, sans descendre sous le minimum.

La largeur est enregistrée séparément sous `chatgpt-mod:side-width:<plugin>/<panneau>`. Une annulation restaure la largeur précédente. Un changement de taille de la fenêtre borne l’affichage sans remplacer le choix enregistré. Un stockage refusé ou invalide laisse la poignée utilisable.

### Fenêtres Electron

- La fenêtre principale appartient à Codex. Sur les deux builds examinés, elle autorise le redimensionnement normal sous Windows et prévoit un minimum de 480 × 600, avec une hauteur adaptée à la zone de travail. Le pont de l’[ADR 0021](../adr/0021-controles-de-fenetre-et-raccourcis.md) conserve les cibles et les schémas existants. Une action `set-bounds` demandant une taille rétablit une fenêtre agrandie avant de l’appliquer, hors plein écran. Une demande de position seule ne déclenche pas ce rétablissement.
- `usePanel(...).open("window")` crée une fenêtre avec cadre système redimensionnable. La taille demandée, par défaut 960 × 720, est bornée à la zone de travail de l’écran de la fenêtre source. Le minimum est de 320 × 240, réduit si l’écran est plus petit. La taille normale de chaque panneau est retenue après redimensionnement manuel jusqu’à la fin du processus principal. Rouvrir une fenêtre encore présente la ramène au premier plan.

## Couverture hors ligne

Les tests Happy DOM vérifient le type enregistré, la lecture de la poignée, le retour aux onglets natifs, le clavier, le pointeur, les bornes et la conservation du composant. Le double Electron vérifie le passage par le pont, la taille et la notification de la fenêtre principale ainsi que la réouverture d’une fenêtre détachée. Le rendu Chromium, le comportement du cadre Windows et les seuils réels de Codex restent à vérifier dans la copie.

```powershell
bun test --parallel ./packages/codex-adapter/test/tabs/tabs.test.tsx ./packages/codex-adapter/test/surfaces/panels.test.tsx ./packages/codex-adapter/test/native/native-window.test.tsx ./packages/loader/test/electron/window.test.ts ./packages/loader/test/trackers/bridge.test.ts
```
