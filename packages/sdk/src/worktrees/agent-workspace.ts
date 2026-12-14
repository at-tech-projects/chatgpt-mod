import { Effect, Schema } from "effect"

import { defineStore, type StorageClient } from "../persistence/storage.ts"

const Lease = Schema.Struct({
  agentId: Schema.NonEmptyString,
  key: Schema.NonEmptyString,
  deleting: Schema.Boolean,
  reason: Schema.String,
  binding: Schema.optionalKey(
    Schema.Struct({
      cwd: Schema.NonEmptyString,
      branch: Schema.NonEmptyString,
      base: Schema.NonEmptyString,
      // Head of the checkout before a restore. Older bindings lack it and use `base`.
      origin: Schema.optionalKey(Schema.NonEmptyString),
    }),
  ),
})
export type Lease = typeof Lease.Type
export const leases = defineStore("agent-worktrees", 1, Schema.Array(Lease))

export const leaseOf = (storage: StorageClient, agentId: string) =>
  storage
    .read(leases)
    .pipe(Effect.map(({ value = [] }) => value.find((item) => item.agentId === agentId)))

const bound = (binding: NonNullable<Lease["binding"]>) => ({
  base: binding.base,
  origin: binding.origin ?? binding.base,
})

/** Bind the first checkout of a lease. Later calls return the recorded base and origin. */
export const remember = (
  storage: StorageClient,
  agentId: string,
  key: string,
  checkout: { cwd: string; branch: string; head: string },
  origin = checkout.head,
) =>
  Effect.gen(function* () {
    const { value = [], revision } = yield* storage.read(leases)
    const previous = value.find((item) => item.agentId === agentId)
    if (!previous || previous.key !== key || previous.deleting)
      return yield* Effect.fail("Worktree · Conflict")
    const { cwd, branch, head: base } = checkout
    if (previous.binding) {
      if (previous.binding.cwd !== cwd || previous.binding.branch !== branch)
        return yield* Effect.fail("Worktree · Conflict")
      return bound(previous.binding)
    }
    const next = { ...previous, binding: { cwd, branch, base, origin } }
    yield* storage.compareAndSet(leases, revision, value.with(value.indexOf(previous), next))
    return { base, origin }
  })

/** After the host moved the branch of a lease, its commits start from the new head. */
export const rebase = (storage: StorageClient, agentId: string, key: string, head: string) =>
  storage.transaction(leases, (current = []) =>
    current.map((item) =>
      item.agentId === agentId && item.key === key && item.binding
        ? { ...item, binding: { ...item.binding, ...bound(item.binding), base: head } }
        : item,
    ),
  )
