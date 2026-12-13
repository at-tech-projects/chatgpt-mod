# Protocole app-server (Codex 26.1201, moteur 0.174.0-alpha.17)

Les nombres de fichiers, enveloppes et mentions de stabilité ci-dessous concernent le CLI Windows indiqué dans le titre. Pour distinguer le protocole du moteur, le transport de la fenêtre et les capacités facultatives d’un profil, voir l’[ADR 0025](../../adr/0025-sessions-et-workflows.md) et les [tests de sélection de profil](../../../packages/codex-adapter/test/profiles/profile-selection.test.ts).

Le renderer parle au moteur Codex par le protocole JSON-RPC « app-server » (relayé par le main process, voir [README.md](README.md)). Le schéma se génère depuis le binaire du paquet, en lecture seule :

```powershell
$codex = "C:\Program Files\WindowsApps\OpenAI.Codex_26.1201.5006.0_x64__2p2nqsd0c76g0\app\resources\codex.exe"
& $codex app-server generate-ts --out work/appserver-ts                    # 806 fichiers .ts (ts-rs)
& $codex app-server generate-ts --experimental --out work/appserver-ts-exp # 981 fichiers, méthodes expérimentales incluses
& $codex app-server generate-json-schema --out work/appserver-schema        # JSON Schema (332 fichiers)
```

Les fichiers générés restent hors dépôt (`work/`). Le SDK n'en reprend qu'un sous-ensemble, écrit en Effect Schema (`packages/sdk/src/chat/app-server.ts` : `Thread`, `Model`, `Project`, `ThreadSettings`, pages ; `packages/codex-adapter/src/traffic/protocol.ts` : enveloppes, `Turn`, notifications utilisées). Les champs inconnus sont ignorés au décodage, ce qui tolère les ajouts du moteur.

## Enveloppes vues par la page

```ts
// page → main (sendMessageFromView)
{ type: "mcp-request", hostId: "local", request: { id, method, params } }
// main → page (MessageEvent sur window)
{ type: "mcp-notification", hostId, method, params }
{ type: "mcp-response", hostId, message: { id, result } | { id, error: { message } } }
{ type: "mcp-request", hostId, request: { id, method, params } } // requête du serveur (approbation)
```

Les ids des requêtes du cœur sont `chatgpt-mod-<n>-<horodatage>` : l'app ignore les réponses qu'elle ne connaît pas.

## Types utiles

- `Turn { id, status: "inProgress" | "completed" | "interrupted" | "failed", error, durationMs, items }`
- `ThreadItem` : union par `type` (`userMessage`, `agentMessage`, `reasoning`, `commandExecution`, `fileChange`, `mcpToolCall`, `dynamicToolCall`, `webSearch`, `imageView`, `contextCompaction`…)
- `UserInput` : `{type:"text", text, text_elements}`, `image`, `localImage`, `skill`, `mention`…
- `ThreadSettings { model, effort, serviceTier, approvalPolicy, sandboxPolicy, collaborationMode, … }`
- `TurnStartParams { threadId, input, model?, effort?, serviceTier?, approvalPolicy?, sandboxPolicy?, … }`

## Notifications du serveur (89)

error, thread/started, thread/status/changed, thread/readState/changed, thread/archived, thread/deleted, thread/unarchived, thread/closed, thread/reverted, skills/changed, thread/name/updated, thread/section/changed, thread/attachment/updated, thread/goal/updated, thread/prediction/updated, thread/goal/cleared, thread/queue/changed, project/changed, thread/project/updated, thread/environment/connected, thread/environment/disconnected, thread/settings/updated, thread/tokenUsage/updated, turn/started, hook/started, turn/completed, hook/completed, turn/diff/updated, turn/plan/updated, item/started, item/autoApprovalReview/started, item/autoApprovalReview/completed, autoApprovalReview/strictReviewRequired, item/completed, rawResponseItem/completed, rawResponse/completed, item/agentMessage/delta, item/plan/delta, command/exec/outputDelta, process/outputDelta, thread/search/partial, process/exited, item/commandExecution/outputDelta, item/commandExecution/terminalInteraction, item/fileChange/outputDelta, item/fileChange/patchUpdated, serverRequest/resolved, item/mcpToolCall/progress, mcpServer/oauthLogin/completed, mcpServer/startupStatus/updated, mcpServer/event/stream/notification, account/updated, account/gatewayOAuth/changed, account/rateLimits/updated, app/list/updated, remoteControl/status/changed, externalAgentConfig/import/progress, externalAgentConfig/import/completed, fs/changed, item/reasoning/summaryTextDelta, item/reasoning/summaryPartAdded, item/reasoning/textDelta, thread/compacted, model/rerouted, model/verification, modelProvider/authRecoveryStarted, modelProvider/authRecoveryCompleted, turn/moderationMetadata, model/safetyBuffering/updated, warning, guardianWarning, deprecationNotice, configWarning, fuzzyFileSearch/sessionUpdated, fuzzyFileSearch/sessionCompleted, thread/realtime/started, thread/realtime/itemAdded, thread/realtime/item/started, thread/realtime/item/transcript/delta, thread/realtime/item/completed, thread/realtime/transcript/delta, thread/realtime/transcript/done, thread/realtime/outputAudio/delta, thread/realtime/sdp, thread/realtime/error, thread/realtime/closed, windows/worldWritableWarning, windowsSandbox/setupCompleted, account/login/completed

## Requêtes du serveur vers le client (10)

item/commandExecution/requestApproval, item/fileChange/requestApproval, item/tool/requestUserInput, mcpServer/elicitation/request, item/permissions/requestApproval, item/tool/call, account/chatgptAuthTokens/refresh, attestation/generate, applyPatchApproval, execCommandApproval

## Requêtes du client utilisées par le cœur

| Méthode                  | Usage                                             | Statut       |
| ------------------------ | ------------------------------------------------- | ------------ |
| `thread/list`            | `Workspace.chats`                                 | stable       |
| `thread/read`            | paramètres d'agent d'un chat ouvert avant le cœur | stable       |
| `model/list`             | `AgentSettings.models`                            | stable       |
| `project/list`           | racines des projets                               | expérimental |
| `thread/settings/update` | `AgentSettings.update`                            | expérimental |

`thread/name/set` et `thread/archive` ont servi à renommer puis archiver les chats de test « [chatgpt-mod test] ».
