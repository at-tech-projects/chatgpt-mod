# 0023 — Persistance des onglets de plugin hors des données partagées

- Statut : accepté (vérifié en direct sur Codex 26.1201.41126 le 2026-12-11)
- Date : 2026-12-11
- Complète : [0022](0022-onglets-de-plugin-dans-la-barre-de-codex.md), [0013](0013-reglages-persistes-et-page-parametres.md)

## Contexte

Un onglet de plugin doit retrouver son état et se rouvrir après un redémarrage. Codex sait le faire : il enregistre la disposition de chaque chat (routes des onglets) et la restaure par la `durableRoute` du type d'onglet. Mais il l'écrit dans `~/.codex/.codex-global-state.sqlite`, que la copie moddée partage avec l'app officielle ([recherche](../research/tabs/README.md)). Vérifié en direct : un onglet de plugin y apparaît sous `kind: "chatgpt-mod:tab"` ; l'app officielle, qui ne connaît pas ce type, montrerait « Onglet indisponible » dans ce chat. L'état interne d'un onglet de Codex (`tabState`) ne survit pas au rechargement.

## Décision

- **Pas de trace dans les données partagées** : le type `chatgpt-mod:tab` déclare `durableRoute.shouldPersist: () => false`. Codex ne l'écrit plus dans les dispositions enregistrées ; `serialize`/`restore` restent fournis pour « Rouvrir l'onglet fermé » pendant la session, et pour remplacer les onglets de remplacement d'une disposition déjà écrite (le cœur les rouvre dès que leur plugin a enregistré l'onglet).
- **Réouverture par le cœur** : le cœur retient, par chat, les onglets de plugin ouverts dans le stockage de la page de la copie (`localStorage`, clé `chatgpt-mod:open-tabs`, 200 chats au plus). Le profil de la copie est séparé de celui de l'app officielle. Le chat est identifié de façon stable par le profil (`identityKeys` : `routeConversationId`, sinon `pathname`, l'accueil changeant de `clientThreadId` à chaque chargement). À la première vue d'un chat, les onglets retenus sont rouverts en arrière-plan dès que leur plugin les enregistre ; un onglet dont le plugin est désactivé reste retenu.
- **État de l'onglet** : `defineTab({ state: defineSetting(clé, schéma, défaut) })` et `useTabState(tab)` : l'état passe par le service `Settings` (`config.json`, [0013](0013-reglages-persistes-et-page-parametres.md)), partagé par toutes les instances de l'onglet. Le kit de test le stocke en mémoire (`core.stored`).

## Conséquences

- Les nouveaux onglets de plugin ne sont plus ajoutés aux dispositions partagées. Les anciennes entrées peuvent encore être visibles dans l’application officielle.
- Les dispositions écrites avant cette décision (pendant la mise au point, brouillons de l'accueil) restent dans `.codex-global-state.sqlite` jusqu'à ce que Codex les réécrive ; le cœur les reprend proprement.
- L'ordre et la sélection des onglets de plugin ne sont pas restaurés à l'identique : ils se rouvrent en fin de barre, sans prendre le focus.
- L'état d'un onglet est par plugin et non par chat ; un plugin qui veut un état par chat l'indexe lui-même (`useConversation().chatId`).

## Alternatives écartées

- **Laisser Codex persister** : simple et fidèle (ordre, sélection), mais pollue les données de l'app officielle.
- **Persister la liste dans `config.json`** : visible et éditable, mais une écriture par changement d'onglet passe par le main process ; la liste est un détail d'interface, pas un réglage.
- **Utiliser `tabState` de Codex** : perdu au rechargement.
