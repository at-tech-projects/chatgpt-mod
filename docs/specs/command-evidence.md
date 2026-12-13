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

Sous macOS, le CLI `0.177.x` enregistre la commande dans le shell de connexion de l’utilisateur.

```text
/bin/zsh -lc '/Users/arthur/.bun/bin/bun test'
```

Pour obtenir `logicalCommand` égal à `/Users/arthur/.bun/bin/bun test`, il faut simultanément

- un chemin absolu dont le dernier segment est `zsh`, `bash` ou `sh`, sans segment `.` ou `..`,
- l’option exacte `-lc` suivie d’un unique argument entre apostrophes, sans argument
  supplémentaire, apostrophe interne, caractère de contrôle ou saut de ligne,
- la même entrée unique de `commandActions` que sous Windows, qui reproduit intégralement l’argument.

Une saisie contenant une apostrophe est enregistrée entre guillemets doubles avec échappements.
Elle conserve seulement la commande brute. Une saisie composée, par exemple
`git status && bun test`, reçoit une action partielle et ne fournit pas de saisie attestée.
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

## Décision d’Orchestrator

[Orchestrator](../../plugins/orchestrator/src/progress/reports.ts) retient dans le tour de la tentative
courante la dernière exécution dont `command` ou `logicalCommand` est exactement égal à la
commande déclarée. Il vérifie la révision attendue et le code de sortie de cette même exécution.
Un code zéro exige `completed`. Un code non nul exige `completed` ou `failed` pour déclencher
une correction automatique. Un rapport sans exécution concordante ne peut valider la tâche.

Les tests couvrent le [format Desktop](../../packages/codex-adapter/test/sessions/command-evidence.test.ts),
la [compatibilité du stockage](../../packages/sdk/test/agents/agent-evidence.test.ts) et le
[rattachement à la tentative](../../plugins/orchestrator/test/batch/command-evidence.test.ts).
