# Preuve d’exécution d’une commande

Lors d’un contrôle de révision, l’enfant peut citer la commande qu’il a saisie alors que
`thread/turns/list` enregistre aussi l’exécutable hôte. L’[adaptateur Codex](../../packages/codex-adapter/src/chat/items.ts)
conserve la chaîne brute et peut attester la saisie à partir du même élément `commandExecution`.

## Contrat du SDK

La variante `command` de [`ChatItem`](../../packages/sdk/src/chat/conversation.ts) expose les champs suivants.

```ts
type CommandItem = {
  readonly kind: "command"
  readonly id: string
  readonly command: string
  readonly logicalCommand?: string
  readonly status: string
  readonly exitCode: number | null
  readonly output: string | null
}
```

`command` reste la chaîne complète. `logicalCommand` est absent dès que la saisie exacte est
incertaine. Les consommateurs existants peuvent continuer à utiliser `command`. Une saisie attestée
ne prouve à elle seule ni la réussite de la commande ni la révision testée.

## Format reconnu par l’adaptateur

Exemple de commande PowerShell de la famille 0.177.1, après décodage JSON.
Chaque séparateur du chemin de cet exemple contient deux antislashs.

```text
"C:\\path\\pwsh.exe" -Command 'git diff --check HEAD~1 HEAD'
```

Pour obtenir `logicalCommand` égal à `git diff --check HEAD~1 HEAD`, il faut simultanément

- un chemin Windows absolu entre guillemets, terminé par `pwsh.exe`, avec des séparateurs
  simples ou doublés de façon uniforme,
- l’option exacte `-Command` suivie d’un unique argument entre apostrophes, sans argument
  supplémentaire, apostrophe interne, caractère de contrôle ou saut de ligne,
- exactement une entrée de `commandActions`, de type `unknown`, `read`, `listFiles` ou `search`,
  dont le champ `command` non vide reproduit intégralement cet argument, sans espace de bord.

Sous macOS, voici une forme observée avec le CLI `0.177.x`.

```text
/bin/zsh -lc '/Users/alex/.bun/bin/bun test'
```

Pour obtenir `logicalCommand` égal à `/Users/alex/.bun/bin/bun test`, il faut simultanément

- un chemin absolu dont le dernier segment est `zsh`, `bash` ou `sh`, dont les dossiers commencent par une lettre ASCII, un chiffre, `_` ou `-` et n’ajoutent à ces caractères que le point,
- l’option exacte `-lc` suivie d’un unique argument entre apostrophes, sans argument
  supplémentaire, apostrophe interne, caractère de contrôle ou saut de ligne,
- la même entrée unique de `commandActions` que sous Windows, qui reproduit intégralement l’argument.

Une saisie contenant une apostrophe est enregistrée entre guillemets doubles avec échappements.
Elle conserve seulement la commande brute. Si une saisie composée comme
`git status && bun test` produit une action partielle, la saisie ne peut pas être attestée.
Le [test de preuve](../../packages/codex-adapter/test/sessions/command-evidence.test.ts) couvre ces cas.

L’adaptateur vérifie le format du chemin sans ouvrir l’exécutable. Il ne modifie ni la casse,
ni les espaces, ni les échappements. Les autres formes et les versions dépourvues d’actions
exploitables conservent uniquement la commande brute. Aucun shell n’est invoqué pour la vérification.

## Conservation et relecture

[`openAgentEvidence(scope)`](../../packages/sdk/src/agents/agent-evidence.ts) conserve les deux chaînes
quand elles sont présentes, l’identifiant de l’élément, son état et son code de sortie.
La sortie de commande enregistrée reste `null`. Les contrôles du projet, du parent, du travail,
de l’enfant et du tour complet terminé restent obligatoires.

Le stockage `agent-evidence` reste en version 1. Une ancienne preuve sans `logicalCommand`
est comparée sur tous ses champs d’origine, dans le même ordre. Si une nouvelle lecture fournit
une saisie supplémentaire, la preuve restituée reste inchangée. Dès que la saisie fait partie
de la preuve enregistrée, sa disparition ou sa modification à la relecture entraîne
`AgentJobError` avec le motif `Unconfirmed`. Après retrait confirmé de l’enfant, seule
la preuve enregistrée est restituée. Aucune migration ni déduction rétroactive n’est nécessaire.

## Vérifier la dernière exécution

`lastPublicTurnCommand(turn, command)` renvoie la dernière commande du tour dont la chaîne brute ou la saisie attestée correspond exactement, ou `undefined`. La fonction ne vérifie ni l’origine du tour, ni son état, ni la réussite de la commande. Partez du reçu d’attribution et d’un tour complet. Comparez le statut et le code de sortie **sur le même élément**. Vérifiez séparément la révision de la copie avant de valider un résultat.

```ts
import { lastPublicTurnCommand, type SessionTurn } from "@chatgpt-mod/sdk"

export function succeeded(turn: SessionTurn, expected: string) {
  if (turn.status !== "completed" || turn.itemsView !== "full" || !expected.trim()) return false
  const item = lastPublicTurnCommand(turn, expected)
  return item?.status === "completed" && item.exitCode === 0
}
```

Voir les [projections publiques](../../packages/sdk/src/agents/public-turn-items.ts) et les [tests de conservation](../../packages/sdk/test/agents/agent-evidence.test.ts).
