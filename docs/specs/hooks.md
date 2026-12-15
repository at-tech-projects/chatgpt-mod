# Surfaces et services disponibles dans une fenêtre Codex

La [référence du SDK](plugin-api.md) donne les signatures. Ici, le point de départ est l’écran où une extension veut agir. La version utilisée pour choisir un profil est celle de l’application (`app.getVersion()`). Le numéro du paquet Store et la plateforme du poste ne suffisent pas à identifier ce profil.

## Profils Windows et macOS

| Version applicative | Sélection et limites                                                                                                                                                                                                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `26.1201.*`         | Le [profil historique](../../packages/codex-adapter/src/profiles/26-1201/index.ts) reconnaît toute la famille. Il définit notamment les ancres de fenêtre, de projet et de compositeur, ainsi que la surface agent. Aucune garde locale ni prise de l’envoi du nouveau chat. |
| `26.1209.22210`     | Le [profil dérivé](../../packages/codex-adapter/src/profiles/26-1209/index.ts) hérite du profil historique et adapte notamment la surface agent, le pied de conversation, les onglets et l’écran Nouveau chat. La garde locale dépend aussi de la plateforme de la fenêtre.  |
| Autre version       | La [sélection](../../packages/codex-adapter/src/profiles.ts) renvoie le profil historique avec `exact: false`. Certaines ancres peuvent encore être résolues. La navigation programmée entre chats et le remplacement exclusif de la surface agent sont refusés.             |

Sur le build exact `26.1209.22210`, l’adaptateur sélectionne la garde macOS pour `MacIntel` et la garde Windows pour `Win32`. Sans fenêtre ou sur une autre plateforme, il ne sélectionne aucune garde. Les [tests macOS de l’adaptateur](../../packages/codex-adapter/test/sessions/macos-guard.test.ts) vérifient les chemins POSIX locaux, la concordance exacte du dossier renvoyé et le refus d’une preuve Windows. Cette sélection concerne le [contrôle local des outils](parent-hooks.md). Elle ne qualifie ni le rendu de chaque surface ni les gestes du système sur les deux plateformes.

## Choisir une surface

| Emplacement ou besoin        | Contrat et condition observable                                                                                                                                                                                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fenêtre et en-tête de page   | `Anchors.App.Overlay`, `Anchors.Window.CaptionBar` et `Anchors.Window.TitleBar`. Les deux barres ont des cibles différentes. Pour agir sur la fenêtre ou enregistrer un raccourci, utiliser `AppWindow` ou `Shortcuts`. Ces opérations nécessitent le pont natif.                             |
| Projets de la barre latérale | `Anchors.Sidebar.ProjectsHeader` et `Anchors.Sidebar.ProjectRow`, avec `projectId` pour chaque ligne de projet. `Workspace` expose projets et chats. `Sidebar` fournit les filtres.                                                                                                           |
| Conversation affichée        | `ConversationState` identifie le chat. `Events` permet de suivre ses tours. `Anchors.Message.Actions` reçoit le rôle et les identifiants du message. Pour répondre à une demande de permission, utiliser `Approvals`.                                                                         |
| Saisie                       | `Composer` lit et modifie le brouillon et peut transformer le prompt. `Anchors.Composer.Toolbar` exige la disposition multiligne. [Composer.Above](composer-above.md) ajoute un bloc avant la saisie. Le [remplacement de la surface](session-surfaces.md) demande une preuve supplémentaire. |
| Nouveau chat                 | `Anchors.NewChat.Setup` reçoit le dossier local ou `null`. `Composer.claimNewChat` peut prendre l’envoi de cet écran sur le build exact 26.1209.22210. Voir [le contrat de prise](plugin-api.md#écran-nouveau-chat).                                                                          |
| Menus contextuels            | `ContextMenu` accepte les cibles chat, projet, message, sélection, lien et compositeur. Leur disponibilité dépend de l’élément visé et du chemin de menu exposé par le profil.                                                                                                                |
| Vue secondaire               | `Panels` ouvre un panneau flottant, une fenêtre ou un onglet. `Tabs` suit les onglets du chat affiché et leurs destinations. Voir [le dimensionnement](resizable-panels.md).                                                                                                                  |
| Préférences et notifications | `Anchors.Settings.Section` accueille la page de réglages, `Settings` conserve les valeurs et `Notifications` affiche un message dans la fenêtre.                                                                                                                                              |
| Modèle et appels Codex       | `AgentSettings` expose les réglages du chat affiché. `AppServer` expose les requêtes, notifications et interceptions prévues par son contrat. La disponibilité du transport dépend de la fenêtre concernée.                                                                                   |

## Architecture du cœur

Les flèches décrivent le chargement, la publication des services et le trajet d’un appel natif. Les accès au DOM de Codex et au pont restent dans le cœur.

```mermaid
flowchart LR
  subgraph Main[Processus principal]
    L[Chargeur]
    B[Gestionnaires du pont Electron]
    L -->|installe| B
  end
  subgraph Page[Fenêtre de la copie]
    P[Preload isolé]
    H[Hôte du renderer]
    A[Adaptateur du profil]
    S[Services injectés]
    X[Extension React et Effect]
    D[Interface de Codex]
    H -->|démarre| A
    A -->|publie| S
    X -->|utilise| S
    A -->|résout les surfaces| D
    A -->|appels natifs| P
  end
  L -->|enregistre| P
  L -->|charge et configure| H
  L -->|charge le bundle| X
  P -->|IPC| B
```

Le [chargeur principal](../../packages/loader/src/main/index.ts) installe les ponts. L’[injection](../../packages/loader/src/main/inject.ts) précède l’enregistrement des extensions. L’[hôte de fenêtre](../../packages/loader/src/renderer/index.ts) construit l’adaptateur, lit le pont et publie les diagnostics.

## Diagnostics

Une ancre inconnue rend `Unsupported`. Une ancre connue peut rester sans instance jusqu’à l’affichage de sa cible. `__chatgptMod.diagnostics()` indique notamment le profil, la présence du pont, la fenêtre de panneau, les ancres et les sondes enregistrées. Pour les différences entre preuve de structure, mesure de rendu et vérification dans l’application, consulter [la fidélité par build](fidelity.md).

### Retrouver une surface montée

`__chatgptMod.locate(cible)` renvoie un tableau d’éléments `HTMLElement`, dans l’ordre du document. Il contient les éléments que le cœur a montés pour des plugins et qui correspondent à la cible. Un test peut ainsi atteindre une surface sans écrire de sélecteur sur le DOM de Codex ([ADR 0006](../adr/0006-regle-d-or.md)). Une cible mal formée, d’un type inconnu ou sans élément monté donne un tableau vide.

| Cible                      | Éléments renvoyés                                                                                                                                                                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `anchor:<ancre>`           | Chaque hôte de l’ancre, par exemple `anchor:new-chat.setup`. Une ancre avec props en compte un par instance, par ligne de projet ou par message.                                                                                                      |
| `panel:<plugin>/<panneau>` | Le panneau latéral ouvert dans cette fenêtre, ou le panneau affiché dans la fenêtre ouverte pour lui.                                                                                                                                                 |
| `tab:<plugin>/<onglet>`    | Le contenu de chaque onglet de plugin ouvert, y compris un panneau ouvert avec le placement `"tab"`. Un contenu que Codex affiche comme non visible porte l’attribut `hidden`. Codex choisit de garder monté ou non le contenu d’un onglet inactif.   |
| `section:<plugin>`         | La section du plugin dans la page Mods des réglages. Elle existe seulement pendant l’affichage de la page du plugin. La section du cœur porte l’id `codex-adapter`. Elle reste dans le résultat, masquée, pendant l’affichage de la page d’un plugin. |

Les identifiants de plugin, de panneau et d’onglet sont ceux déclarés par le plugin. Seules les surfaces montées pour des plugins sont trouvées. Aucun élément natif de Codex n’est renvoyé, qu’il s’agisse d’un bouton, d’un champ ou d’une ligne de la barre latérale. Pour agir dans une surface, chercher ensuite par rôle et nom accessible à l’intérieur de l’élément renvoyé. Le résultat inclut les éléments masqués. Leur visibilité se vérifie à part. Codex garde un onglet de plugin ouvert après le déchargement du plugin ([ADR 0023](../adr/0023-persistance-des-onglets-de-plugin.md)). `tab:` renvoie alors toujours son contenu, qui signale que le plugin n’est pas actif.

Le harnais qui pilote la copie réelle enregistre un moteur de sélecteurs Playwright `surface=` qui appelle `locate` dans la page. Voir [les tests sur la copie réelle](desktop-testing.md). Dans les tests sans fenêtre, `testCore().locate` applique la même grammaire ([tester un plugin](testing-plugins.md)). Un hôte installé avant cet ajout n’expose pas `locate`. L’ajout ne modifie pas `PROTOCOL_VERSION`.

Le [test de la grammaire](../../packages/shared/test/surface.test.ts) fixe les cibles acceptées et refusées. Le [test de l’adaptateur](../../packages/codex-adapter/test/surfaces/locate.test.tsx) monte une ancre, un panneau, un onglet et une section de réglages. Il vérifie les éléments trouvés, les cibles sans résultat et la disparition des ancres et des panneaux au déchargement. Il vérifie aussi qu’un onglet que Codex affiche comme non visible, parce qu’il est inactif ou que son volet est masqué, reste trouvé avec `hidden`. L’application simulée du test garde monté l’onglet inactif. Le test vérifie enfin que l’onglet demeure après le déchargement. Le [test de l’hôte](../../packages/loader/test/host-api.test.ts) vérifie que la cible parvient au cœur avant et après le démarrage.
