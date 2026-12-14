import { type AppServer, SessionError, type Sessions } from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import * as coordination from "./coordination-models.ts"
import {
  blocked,
  canOpen,
  failed,
  guarded,
  installed,
  matchesOpen,
  matchesParent,
  opened,
  recheck,
  refused,
} from "./guard-checks.ts"
import { type GuardScope, type LocalGuard, sessionFlags } from "./guard-config.ts"
import { unchangedRoot } from "./protection.ts"

type Service = Sessions["Service"]

const unsubscribed = Schema.decodeUnknownEffect(
  Schema.Struct({ status: Schema.Literals(["unsubscribed", "notSubscribed"]) }),
)

// Codex counts every agent created since it loaded the root, archived ones included. Leaving the
// root, then resuming it with the full session flags, rebuilds that session and resets the count.
// Running children continue. Partial flags would drop the hook, hence the receipt and the recheck.
export const recycleParent =
  (
    server: AppServer["Service"],
    guard: LocalGuard,
    read: Service["read"],
    saved: NonNullable<GuardScope["saved"]>,
  ) =>
  (id: string) =>
    Effect.gen(function* () {
      const receipt = yield* saved(id)
      if (!receipt)
        return yield* refused("Réglages de la session non mémorisés. Aucun rechargement.")
      const source = yield* read(id)
      if (!canOpen(source, false) || !(yield* installed(server, guard, source)))
        return yield* refused("Racine occupée ou contrôle local absent. Aucun rechargement.")
      const choice = yield* Effect.result(
        coordination.coordinationModels(server, source.model, receipt.coordination),
      )
      if (!unchangedRoot(source, yield* read(id)))
        return yield* refused("Racine occupée ou contrôle local absent. Aucun rechargement.")
      const child = choice._tag === "Success" ? choice.success.child : undefined
      // Resume even after an uncertain reply, so this window keeps receiving the root's events.
      const left = yield* Effect.result(
        server.request("thread/unsubscribe", { threadId: id }).pipe(Effect.flatMap(unsubscribed)),
      )
      const raw = yield* server.request("thread/resume", {
        ...sessionFlags(guard, child, receipt.options),
        threadId: id,
        excludeTurns: true,
      })
      const { thread } = yield* opened(raw)
      if (!matchesOpen(source, thread, true)) return blocked(id)
      const parent = yield* read(id)
      if (!matchesParent(parent, source) || !(yield* recheck(server, guard, read, parent)))
        return blocked(id)
      if (left._tag === "Failure")
        return yield* refused("Rechargement non confirmé. Le contrôle local reste actif.")
      return guarded(id, choice)
    }).pipe(Effect.mapError((error) => (error instanceof SessionError ? error : failed())))
