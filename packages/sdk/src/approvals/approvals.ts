import { PluginContext } from "@chatgpt-mod/runtime"
import { Context, Effect } from "effect"
import type { Scope } from "effect"

import type { Support } from "../composer/service.ts"
import { useService } from "../react/react-services.tsx"
import type { ChatScoped } from "../reactivity/events.ts"
import { type Readable, useReadable } from "../reactivity/readable.ts"

interface ApprovalBase extends ChatScoped {
  /** Unique per request in this window. */
  readonly id: string
  readonly chatId: string
  readonly turnId: string
  /** Why the agent asks, when it says so. */
  readonly reason: string | null
  /** One line for a log or a notification: command, files, permissions or question. */
  readonly summary: string
}

/** A request the agent is waiting on, that a plugin may answer (docs/adr/0018). */
export type ApprovalRequest =
  | (ApprovalBase & {
      readonly kind: "command"
      /** As Codex shows it (parsed commands joined with &&). */
      readonly command: string
      /** Full command line, shell included. */
      readonly commandLine: string
      readonly cwd: string | null
    })
  | (ApprovalBase & {
      readonly kind: "file-change"
      /** Files of the change, when the core saw it start (may be empty). */
      readonly files: ReadonlyArray<string>
      /** Folder the agent asks to write under for the session, if any. */
      readonly grantRoot: string | null
    })
  | (ApprovalBase & {
      /** Extra sandbox permissions. Codex has no cancel for these: cancel = deny. */
      readonly kind: "permissions"
      readonly network: boolean
      readonly read: ReadonlyArray<string>
      readonly write: ReadonlyArray<string>
    })

/** What Conversation.ApprovalRequested carries: answerable requests and questions to the user. */
export type ApprovalInfo =
  | ApprovalRequest
  | (ApprovalBase & { readonly kind: "user-input"; readonly questions: ReadonlyArray<string> })

/** A plugin's answer. `note` is shown in the log and the core's notification. */
export type ApprovalDecision =
  | { readonly _tag: "Allow"; readonly scope: "once" | "session"; readonly note: string | null }
  | { readonly _tag: "Deny"; readonly note: string | null }
  | { readonly _tag: "Cancel"; readonly note: string | null }
  | { readonly _tag: "Ask" }

export const Approval = {
  /** Approve this request only. */
  allow: (note?: string): ApprovalDecision => ({
    _tag: "Allow",
    scope: "once",
    note: note ?? null,
  }),
  /** Approve this request and similar ones for the rest of the session. */
  allowForSession: (note?: string): ApprovalDecision => ({
    _tag: "Allow",
    scope: "session",
    note: note ?? null,
  }),
  /** Refuse; the agent continues without it. */
  deny: (note?: string): ApprovalDecision => ({ _tag: "Deny", note: note ?? null }),
  /** Refuse and stop the turn (deny for permissions). */
  cancel: (note?: string): ApprovalDecision => ({ _tag: "Cancel", note: note ?? null }),
  /** Let Codex ask the user, as without plugins. */
  ask: (): ApprovalDecision => ({ _tag: "Ask" }),
} as const

export type ApprovalOutcome = "allow" | "allow-session" | "deny" | "cancel" | "ask"

export interface ApprovalVote {
  readonly plugin: string
  readonly outcome: ApprovalOutcome
  readonly note: string | null
}

/** One request handled by plugins, as journaled by the core. */
export interface ApprovalRecord {
  readonly request: ApprovalRequest
  /** What was applied; "ask" = handed to Codex's own approval card. */
  readonly outcome: ApprovalOutcome
  /** Plugin whose answer was applied, or null for "ask". */
  readonly decidedBy: string | null
  readonly note: string | null
  readonly votes: ReadonlyArray<ApprovalVote>
  /** Unix time in milliseconds. */
  readonly at: number
}

export type ApprovalHandler = (request: ApprovalRequest) => Promise<ApprovalDecision>

export class Approvals extends Context.Service<
  Approvals,
  {
    /** Adds the handler until the scope closes; Unsupported when this build cannot answer. */
    readonly register: (
      plugin: string,
      handler: ApprovalHandler,
    ) => Effect.Effect<Support, never, Scope.Scope>
    /** Requests decided by plugins in this window, newest first. */
    readonly log: Readable<ReadonlyArray<ApprovalRecord>>
  }
>()("@chatgpt-mod/sdk/Approvals") {}

/**
 * Answers approval requests until the plugin stops: return Approval.allow(), deny(), cancel()
 * or ask() (plain value, Promise or Effect). The most restrictive answer of all plugins wins;
 * no answer within the core's delay counts as ask.
 */
export const onApproval = <E = never, R = never>(
  handler: (
    request: ApprovalRequest,
  ) => ApprovalDecision | Promise<ApprovalDecision> | Effect.Effect<ApprovalDecision, E, R>,
) =>
  Effect.gen(function* () {
    const approvals = yield* Approvals
    const plugin = yield* PluginContext
    const context = yield* Effect.context<R>()
    return yield* approvals.register(plugin.id, (request) => {
      const result = handler(request)
      return Effect.isEffect(result)
        ? Effect.runPromiseWith(context)(result)
        : Promise.resolve(result)
    })
  })

/** Requests decided by plugins in this window, newest first (inject Approvals). */
export const useApprovalLog = () => useReadable(useService(Approvals).log)
