# Afficher un bloc au-dessus du compositeur

`Anchors.Composer.Above` expose l’ancre `composer.above` sans props. Elle accueille un composant React dans la colonne de la conversation, immédiatement avant le compositeur natif. Elle convient notamment à une synthèse qui doit rester près du brouillon.

## Utilisation

Déclarer `Slots` dans `inject`. Si la contribution dépend du chat affiché, injecter aussi `ConversationState`. Dans cet exemple, le bloc disparaît à la fin du tour ou en quittant la conversation.

```tsx
import {
  Anchors,
  ConversationState,
  definePlugin,
  mount,
  Slots,
  useConversation,
} from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

const Activity = () => {
  const { chatId, running } = useConversation()
  return chatId !== null && running ? <p role="status">Tour en cours</p> : null
}

export const plugin = definePlugin({
  id: "sample-activity",
  inject: [Slots, ConversationState],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Composer.Above, Activity).pipe(Effect.asVoid),
})
```

`mount` renvoie `Mounted` si le profil connaît l’ancre, même si aucun fil n’est visible. Un profil sans résolveur renvoie `Unsupported` avec sa raison. L’hôte suit la cible lors des rendus de Codex et disparaît au déchargement du dernier composant.

Chaque contribution occupe la largeur utile du compositeur. Une contribution vide ne crée ni boîte ni espacement dans le pied du fil. Le contenu visible prend sa hauteur naturelle. Garder la synthèse courte et replier les détails pour laisser la saisie accessible sur les petits écrans. Ne pas prendre le focus à l’apparition du bloc.

## Placement et limites

- Sur `26.1209.22210`, le profil recherche un seul fil visible avec un pied distinct de la transcription, un compositeur de conversation actif et son éditeur natif. La contribution précède le conteneur du compositeur, hors de ses gestionnaires de saisie. Aucun message ni tour terminé n’est requis. L’accueil, un compositeur inerte et une cible ambiguë ne reçoivent aucun bloc.
- Sur `26.1201.*`, le profil reconnaît la disposition directe et unique du compositeur sous la zone principale. Les versions inconnues suivent le repli existant sans garantie de placement.
- L’ancre laisse en place les messages, le brouillon, l’éditeur et la barre d’outils. Elle ne demande pas le [remplacement de la surface agent](session-surfaces.md). Le diagnostic sur l’accueil classe ce contrôle contextuel comme ignoré.

## Vérification

`testCore()` fournit déjà une instance sans props, accessible par `core.anchor(Anchors.Composer.Above.id)`. Le test `bun test ./packages/codex-adapter/test/composer/composer-above.test.tsx` couvre les deux profils, l’insertion, le focus, le brouillon, le retour à `null`, la réinsertion et le nettoyage.

Le choix du résolveur dépend du build de Codex, sans branche Windows ou macOS pour cette ancre. Les tests DOM hors ligne ne mesurent pas la géométrie Chromium, le zoom ni la largeur effective avec un panneau ouvert.

## Choisir l’emplacement d’une commande

Sur les profils 26.1201 et 26.1209, `Anchors.Composer.Toolbar` exige une zone de commandes unique dans un compositeur multiligne, sans ancêtre masqué par `hidden` ou `inert`. L’adaptateur retire les contributions quand la saisie devient compacte. La colonne du bouton de pièce jointe peut alors rester à sa largeur native. Utilisez `Anchors.Window.TitleBar` pour une commande disponible dans les deux dispositions. Gardez les brouillons dans un état extérieur à la contribution, qui peut être démontée.

Les [tests de changement de disposition](../../packages/codex-adapter/test/composer/composer-above.test.tsx) vérifient la conservation du focus, du texte et du contenu natif.
