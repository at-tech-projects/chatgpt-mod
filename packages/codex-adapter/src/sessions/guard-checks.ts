import {
  type AppServer,
  SessionError,
  sessionAtRest,
  type Sessions,
  type SessionThread,
} from "@chatgpt-mod/sdk"
import { Effect, type Result, Schema } from "effect"

import type { LocalGuard } from "./guard-config.ts"
import { guardableRoot, unchangedRoot } from "./protection.ts"
import { Thread } from "./protocol.ts"

// Checks shared by the creation, resume and reload of a guarded root.
type Service = Sessions["Service"]

const list = Schema.decodeUnknownEffect(
  Schema.Struct({
    data: Schema.Tuple([
      Schema.Struct({
        cwd: Schema.String,
        hooks: Schema.Array(Schema.Unknown),
        errors: Schema.Tuple([]),
        warnings: Schema.Tuple([]),
      }),
    ]),
  }),
)
export const opened = Schema.decodeUnknownEffect(
  Schema.Struct({
    thread: Thread,
    sandbox: Schema.Struct({
      type: Schema.Literal("readOnly"),
      networkAccess: Schema.Literal(false),
    }),
    approvalPolicy: Schema.Literal("never"),
  }),
)
export const failed = () =>
  new SessionError({ reason: "unavailable", message: "Contrôle local non confirmé." })

export const installed = (server: AppServer["Service"], guard: LocalGuard, thread: SessionThread) =>
  server.request("hooks/list", { threadId: thread.id }).pipe(
    Effect.flatMap(list),
    Effect.map(
      ({ data: [entry] }) =>
        entry.cwd === thread.cwd && entry.hooks.filter(guard.installed).length === 1,
    ),
    Effect.orElseSucceed(() => false),
  )

export const blocked = (
  chatId: string,
  reason = "Contrôle local absent ou non vérifié. Ce chat garde ses permissions.",
) => ({
  chatId,
  status: "blocked" as const,
  reason,
})

// Catalog availability and the installed guard are independent, especially on cold resume.
export const guarded = (
  chatId: string,
  choice: Result.Result<{ model: string }, SessionError>,
  channel?: "instructions",
) => ({
  chatId,
  status: "guarded" as const,
  coordinationAvailable: choice._tag === "Success",
  reason:
    choice._tag === "Failure"
      ? choice.failure.message
      : `Le parent ne peut utiliser ses outils locaux que pour créer des agents. La coordination utilise ${choice.success.model} (v1). ${channel === undefined ? "" : "La demande passe par les consignes du tour. "}Le travail conserve votre choix de modèle.`,
})

// A loaded root is at rest when idle, or in systemError after a failed provider turn.
export const canOpen = (t: SessionThread, resume: boolean) =>
  guardableRoot(t) && (resume ? t.status.type === "notLoaded" : sessionAtRest(t.status))

export const recheck = (
  server: AppServer["Service"],
  guard: LocalGuard,
  read: Service["read"],
  parent: SessionThread,
) =>
  Effect.gen(function* () {
    const current = yield* read(parent.id)
    return unchangedRoot(parent, current) && (yield* installed(server, guard, current))
  })

export const matchesOpen = (source: SessionThread, thread: typeof Thread.Type, resume: boolean) =>
  guardableRoot(thread) &&
  thread.cwd === source.cwd &&
  (resume ? thread.id === source.id : thread.id !== source.id && thread.turns.length === 0)

export const matchesParent = (parent: SessionThread, source: SessionThread) =>
  canOpen(parent, false) && parent.cwd === source.cwd

export const refused = (message = "Contrôle local non confirmé.") =>
  Effect.fail(new SessionError({ reason: "unavailable", message }))
