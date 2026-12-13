# Surfaces React par conversation

La surface `"agent"` donne à un plugin le contrôle de la zone de saisie et des actions du compositeur dans la conversation affichée. L’historique, la navigation et les autres conversations restent natifs. Le choix appartient à une fenêtre et à un identifiant de chat. Il dure jusqu’à la désactivation ou à l’arrêt du plugin.

## Utilisation

Ajouter `SessionSurfaces` à `inject`. Dans `setup`, `yield* replaceSurface("agent", View)` enregistre une vue React pour la durée du scope Effect. Elle reçoit `SessionSurfaceProps` avec `chatId: string` et garde accès aux services injectés. L’enregistrement laisse le mode natif actif dans chaque chat.

Le sélecteur peut vivre sur une ancre extérieure au bloc remplacé. Un sélecteur sur `Anchors.Composer.Toolbar` disparaît avec les commandes natives pendant le remplacement. Dans ce cas, prévoir une commande de retour dans la vue.

```tsx
import {
  Anchors,
  definePlugin,
  mount,
  replaceSurface,
  type SessionSurfaceProps,
  SessionSurfaces,
  Slots,
  useSessionSurface,
} from "@chatgpt-mod/sdk"
import { Button, TextField } from "@chatgpt-mod/ui"
import { Effect, Schema } from "effect"
import { useState } from "react"

const Control = () => {
  const { status, enabled, enable, disable } = useSessionSurface("agent")
  return (
    <Button
      disabled={!enabled && (status === "unavailable" || status === "conflict")}
      onClick={() => {
        void (enabled ? disable() : enable())
      }}
    >
      {enabled ? "Revenir au chat" : "Ouvrir le brouillon"}
    </Button>
  )
}

const Draft = ({ chatId }: SessionSurfaceProps) => {
  const [text, setText] = useState("")
  return <TextField label={`Brouillon pour ${chatId}`} value={text} onChange={setText} />
}

export const plugin = definePlugin({
  id: "local-draft",
  inject: [Slots, SessionSurfaces],
  config: Schema.Struct({}),
  setup: () =>
    Effect.gen(function* () {
      yield* replaceSurface("agent", Draft)
      yield* mount(Anchors.Window.TitleBar, Control)
    }),
})
```

Le brouillon de cet exemple reste local au composant. Le démontage efface son état React. Un plugin qui veut le retrouver doit le conserver séparément par `chatId`. Le cœur conserve le nœud du compositeur natif et son brouillon tant que l’application elle-même les conserve.

## Propriété et cycle de vie

`useSessionSurface("agent")` expose `chatId: string | null`, `enabled: boolean`, `status`, `enable()` et `disable()`. Les deux actions renvoient `Promise<Support>`. Comme l’Effect d’enregistrement, elles retournent `Supported` en cas d’acceptation ou `Unsupported` avec une raison en cas de refus. Le rendu peut encore échouer après acceptation.

| État du hook  | Comportement                                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `native`      | La cible est identifiée et libre. Le premier plugin qui active sa vue la réserve.                                                                                  |
| `replaced`    | La vue du plugin occupe la zone. Une nouvelle activation conserve la même instance.                                                                                |
| `conflict`    | Un autre plugin détient la réservation. Les tentatives de prise de contrôle et de désactivation sont refusées.                                                     |
| `unavailable` | La preuve manque. Une réservation existante reste désactivable par son propriétaire, avec `enabled` à vrai.                                                        |
| `error`       | Une erreur de rendu a libéré la réservation. Le cœur restaure les commandes natives et affiche un avertissement. Une nouvelle activation explicite est nécessaire. |

- Les actions vérifient l’identifiant capturé au rendu. Une action de A reçue après passage à B est refusée. Le retour dans A remonte sa vue si sa réservation existe toujours et que la cible est de nouveau prouvée.
- Le changement de chat, la disparition de la cible ou un désaccord d’identité démontent la vue. Le retour de la cible peut la remonter. La fermeture du scope retire toutes les réservations du plugin, y compris celles des chats hors écran.
- Le service expose `current: Readable<SessionSurfaceState>` avec `chatId`, `status` et `owner`. Le hook déduit `enabled` et `conflict` pour l’appelant. L’exclusivité se décide dans le registre du cœur, commun à l’adaptateur et à son double.

## Preuves et limites

### Profil 26.1201

Le profil [26.1201](../../packages/codex-adapter/src/profiles/26-1201/index.ts) s’appuie sur la [fixture de fenêtre](../../packages/codex-adapter/test/fixtures/26-1201/codex.html). Il exige une seule ligne active locale, un identifiant stable concordant avec la conversation courante, un seul bloc de compositeur avec son éditeur modifiable et au moins une réponse dans le même `main`. Les réponses identifiées doivent toutes correspondre au même hôte local et au même chat. Un profil de repli, une clé client provisoire, un chat sans réponse identifiable ou une cible ambiguë laissent l’interface native disponible.

### Profil 26.1209.22210

Le [profil dérivé](../../packages/codex-adapter/src/profiles/26-1209/index.ts) hérite du profil 26.1201 tous les champs qu’il ne remplace pas. La sélection le choisit uniquement pour la version applicative `26.1209.22210`. Les versions `26.1201.*` correspondent au profil historique. Seules les versions qui ne correspondent à aucun des deux profils reçoivent ce dernier en repli avec `exact: false`. Le remplacement des surfaces et `sessions.localGuard` restent alors désactivés. Sur `26.1209.22210`, `sessions.localGuard` renvoie la garde Windows si la fenêtre annonce `Win32` et la garde macOS si elle annonce `MacIntel` ([ADR 0036](../adr/0036-controle-local-macos.md)). Le profil 26.1201 n’en renvoie jamais, et l’absence de fenêtre ou une autre plateforme donnent `null`. La [fixture de structure](../../packages/codex-adapter/test/fixtures/26-1209/codex.html) reprend les relations observées par CDP sur une copie de test. Les tests utilisent des identifiants fictifs pour exercer les contrôles de concordance.

1. Une seule ligne active visible doit porter un hôte et un type locaux. L’identifiant transmis au service doit correspondre à `data-sidebar-archive-thread-id`. Une clé stable de la ligne doit aussi concorder. Pour la forme provisoire `local:client-new-thread-…`, le profil confirme l’identifiant serveur en croisant l’archive et les réponses. La clé provisoire ne sert jamais de clé de réservation.
2. Une même région de défilement doit contenir l’historique et le pied de conversation dans deux branches distinctes. Il faut au moins une réponse finale dans un tour virtualisé. Chaque réponse identifiée doit porter un hôte local, un tour renseigné et le même identifiant de chat dans `data-response-update-thread` et `data-response-annotation-conversation`. Une contradiction suspend le remplacement.
3. Le pied doit contenir `data-thread-find-composer="true"` et une racine placée en mode `thread`. Dans la zone de dépôt, la cible est le bloc `data-composer-layout="multiline"` directement parent de `data-composer-body`. Elle doit contenir l’éditeur modifiable et la barre d’outils native. Les blocs de mise en page internes et la présence de `data-placeholder-is-label` sont normaux dans ce build. L’accueil reste exclu.

### Montage et restauration

L’adaptateur place une racine React à côté du bloc natif, le masque et le rend inerte. Il bloque les événements locaux de saisie, de clic et de soumission sur l’ancien bloc. Il vérifie encore l’identité avant les actions de la vue entre deux passages de l’observateur.

Si le focus était dans le compositeur, il passe à la région de remplacement. À la fermeture, le cœur vérifie que le même compositeur appartient toujours au même chat. Il rend le focus à l’élément d’origine s’il existe encore. Si React a supprimé ou recréé le bouton, le cœur revient à l’éditeur initial, à condition que ce nœud soit toujours dans le compositeur. Si le focus a quitté la vue avant le démontage ou si un autre élément le reçoit pendant le démontage, le cœur le laisse en place.

Cette exclusivité est locale à l’emplacement. Aucun filtrage des requêtes, des raccourcis globaux ou des envois issus d’autres vues ou fenêtres n’est garanti. L’activation ne vérifie pas les tours en cours. Pour les garanties de routage, de réservation et de contrôle des outils, consulter [le contrat des sessions](session-control.md).

## Vérification hors ligne

Le [double du SDK](../../packages/sdk/test/sessions/session-surfaces.test.tsx) suit `testCore().showChat(id)`. `core.surface.view()` renvoie le conteneur de la vue ou `null`, `core.surface.setAvailable(false)` simule une disparition et `true` son retour. `testCore({ unsupported: ["agent"] })` simule un profil incompatible.

Les [tests de l’adaptateur](../../packages/codex-adapter/test/sessions/surfaces.test.tsx) rejouent la fixture sous Happy DOM, avec des compteurs indépendants pour les actions natives et celles du plugin sur 50 cycles d’activation et de désactivation. Ils couvrent aussi la perte de preuve, le recyclage des nœuds, le focus, les conflits, l’erreur de rendu et le nettoyage. Ces résultats ne qualifient aucun build dans l’application réelle.

Les [tests 26.1209.22210](../../packages/codex-adapter/test/profiles/26-1209/surfaces.test.tsx) vérifient la sélection exacte, les clés provisoires et stables, les preuves manquantes ou contradictoires, les blocs imbriqués et le trajet A → B → A. La vue React est ouverte depuis la barre d’outils native. Les tests vérifient que l’historique reste disponible, que les commandes natives deviennent inertes et que le focus revient à l’éditeur après fermeture.

```powershell
bun test --parallel packages/sdk/test/sessions/session-surfaces.test.tsx packages/codex-adapter/test/sessions/surfaces.test.tsx packages/codex-adapter/test/profiles/26-1209/surfaces.test.tsx
```
