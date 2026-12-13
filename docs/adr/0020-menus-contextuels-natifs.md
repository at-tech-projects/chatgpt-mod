# 0020 — Entrées de plugins dans les menus contextuels de l'app

- Statut : accepté (vérifié en direct sur Codex 26.1201.41126 le 2026-12-11)
- Date : 2026-12-11
- Complète : [0006](0006-regle-d-or.md), [0010](0010-pont-renderer-main.md), [0011](0011-interception-du-trafic.md)

## Contexte

Les plugins veulent ajouter des entrées au clic droit sur un message, un chat, un projet, un lien, du texte sélectionné ou le composer. Sur 26.1201, observé en direct, il n'existe pas un mais trois types de menus :

| Clic droit sur                       | Menu de l'app                                                          | Où il est construit                                                                                            |
| ------------------------------------ | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| ligne de chat, ligne de projet       | Radix `ContextMenu` rendu par la page (raccourcis d'une lettre)        | DOM de la page                                                                                                 |
| lien                                 | menu natif décrit par la page                                          | page → `electronBridge.showContextMenu(items, position)` → invoke `codex_desktop:show-context-menu` → `{ id }` |
| message, composer, texte sélectionné | menu `electron-context-menu` (Couper, Copier, Coller…) ou rien du tout | main process, dans son écouteur `context-menu` du webContents, puis `Menu.prototype.popup`                     |

Le composant de menu de l'app choisit le natif ou le rendu React selon des options internes ; une mise à jour peut faire passer une cible d'un type à l'autre.

## Décision

**API publique** (SDK) : `contextMenu.add({ target, label, icon?, when?, enabled?, order?, onSelect?, submenu? })` dans `setup`, ou `useContextMenuItem(item | null)` dans un composant. La cible est typée (`MenuTarget`) : `message { messageId, chatId, turnId, role, text }`, `chat { chatId, title }`, `project { projectId, name }`, `selection { text, editable }`, `link { url, text }`, `composer { draft, selection }`. Un clic droit donne toutes les cibles sous le pointeur, de la plus intérieure à la plus extérieure (un lien dans un message donne le lien et le message) ; une entrée reçoit la première de ses types, et `targets` les contient toutes. `label` et `enabled` peuvent dépendre du contexte ; l'icône est un nom d'icône du kit ; un sous-menu a un niveau. `onSelect` peut renvoyer un Effect.

Le SDK évalue lui-même une entrée en une forme neutre (`ResolvedMenuEntry` : libellé, icône, activée, `select`, sous-menu) : le cœur ne manipule ni génériques ni fonctions de plugin. Les entrées de tous les plugins sont regroupées dans une section **« Mods »** placée après les entrées de l'app (séparateur, titre, entrées triées par `order` puis par ordre d'enregistrement). Elles disparaissent à l'arrêt du plugin (scope).

**Cœur** (`packages/codex-adapter/src/context-menu`) : au clic droit, un écouteur en phase de capture lit les cibles sous le pointeur avec le profil (`profiles/26-1201/menus.ts` : `menus.targets`, et `menus.menuButton` pour les boutons « … » des lignes). Puis, selon le menu qui s'ouvre :

1. **Menu rendu par la page** : le cœur repère le contenu racine (`menus.react.content` ; `isRoot` écarte les sous-menus et la barre de menus de l'application), y ajoute la section rendue en React avec les classes de l'app relues dans le menu ouvert (`menus.react.classes`) et le referme comme l'utilisateur (Échap) après un choix. La vérification a lieu juste après le clic (puis à 120 ms), sans attendre l'image suivante : une fenêtre occultée n'en produit pas.
2. **Menu natif décrit par la page** : le preload ([0010](0010-pont-renderer-main.md)) transforme la requête (entrées ajoutées, ids `chatgpt-mod:<menu>:<chemin>`, icônes SVG que le main rastérise comme celles de l'app) et, nouveauté, **la réponse** (`interceptReply`) : quand l'id choisi est le nôtre, le cœur exécute l'entrée et rend `{ id: null }` à la page, qui ne fait rien.
3. **Menu construit par le main** : si la page laisse passer le clic droit (événement non annulé), le cœur envoie ses entrées au main (`chatgpt-mod:context-menu-prepare`, valables 2 s, consommées une fois). Le loader écoute `context-menu` de chaque webContents dès sa création, donc avant `electron-context-menu`, et enveloppe `Menu.prototype.popup` : le menu que l'app affiche pendant ce clic reçoit un séparateur et nos entrées (icônes en PNG dessinées par la page). Si l'app n'affiche rien, le main affiche un menu avec nos seules entrées. Le choix revient par `chatgpt-mod:context-menu-select`.

Le profil dit quel chemin sert chaque type de cible (`menus.paths`). `add` renvoie `Unsupported` seulement si aucun de ces chemins n'est disponible : sans preload, `link`, `message`, `selection` et `composer` ne le sont pas ; `chat` et `project` restent pris en charge.

## Conséquences

- Un plugin d'exemple de 40 lignes cite un message ou une sélection dans le composer et propose un sous-menu sur les chats ([plugins/examples/context-menu](../../plugins/examples/context-menu)). `testCore().contextMenu.open(...cibles)` donne les entrées que verrait l'utilisateur.
- Le contrôle de conformité ouvre pour de vrai le menu d'une ligne de chat avec une entrée temporaire (`menu.react`), vérifie l'interception des menus natifs de la page (`menu.page`) et le crochet du main (`menu.main`, avec des compteurs : menus préparés, menus de l'app complétés, menus propres, menus ouverts).
- Dans un menu rendu par la page, nos entrées ne font pas partie de la navigation au clavier de Radix (flèches) ; elles répondent au clic et à Entrée. Un sous-menu s'y déplie sur place plutôt qu'en panneau latéral.
- Changement du main process et du preload : la copie doit être redémarrée.

## Alternatives écartées

- Ne gérer que `show-context-menu` (piste initiale) : ne couvre ni les lignes de la barre latérale (rendues en React sur ce build) ni les messages et la sélection (menus du main).
- Réécrire le modèle du menu de l'app (React) : demanderait de connaître ses composants internes et casserait à chaque mise à jour.
- Envoyer les entrées au main de façon synchrone (`sendSync`) à chaque clic droit : bloque la page. L'envoi ordinaire arrive avant l'événement `context-menu` du main (vérifié en direct : menu de l'app complété).
