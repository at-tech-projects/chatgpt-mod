import {
  type SessionProtection,
  type Sessions,
  type SessionThread,
  withSessionProtection,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { Thread } from "./protocol.ts"
import type { toolGuard } from "./tool-guard.ts"

export const managedWorktree = /[\\/]\.codex[\\/]worktrees[\\/][a-f0-9]{32}[\\/][^\\/]+[\\/]?$/iu
// An absolute local folder on either desktop platform: a drive letter, or one leading slash
// (never relative, never `\\host` or `//host`). The CLI only reports its own platform's form, and
// the window's guard checks a requested folder against that platform alone (guard-config.ts).
export const localFolder = /^(?:[a-z]:[\\/]|\/(?![\\/]))/iu
export const guardableRoot = (t: SessionThread | typeof Thread.Type) =>
  t.parentThreadId === null &&
  t.id === t.sessionId &&
  !t.ephemeral &&
  t.forkedFromId === null &&
  (t.attachedToThreadId === undefined || t.attachedToThreadId === null) &&
  localFolder.test(t.cwd) &&
  !managedWorktree.test(t.cwd)

export const unchangedRoot = (before: SessionThread, after: SessionThread) =>
  guardableRoot(after) &&
  after.id === before.id &&
  after.cwd === before.cwd &&
  after.model === before.model &&
  after.status.type === before.status.type

type Operations = Pick<Sessions["Service"], "protection" | "createProtected" | "spawnChild">

const blocked = (reason: string) => (chatId: string) =>
  Effect.succeed<SessionProtection>({ status: "blocked", chatId, reason })

// ADR 0026. Local hooks cannot certify a per-thread policy across all clients and tools.
const unsupported: Operations = {
  protection: blocked("Codex peut encore autoriser l’agent principal à modifier vos fichiers."),
  createProtected: blocked(
    "Aucun chat créé. Cette version ne peut pas réserver les modifications aux sous-agents.",
  ),
}

export const protectSessions = (
  sessions: Omit<Sessions["Service"], keyof Operations>,
  guard?: ReturnType<typeof toolGuard>,
) =>
  withSessionProtection(
    {
      ...sessions,
      ...unsupported,
      ...guard?.operations,
      ...(guard && { startGuardedDiscussion: guard.discussion(sessions.startTurn) }),
    },
    undefined,
    guard?.provision,
  )
