import { open } from "node:fs/promises"
import { basename, dirname, join } from "node:path"

import type { WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect, Schema } from "effect"

import { digest } from "./persistence/digest.ts"
import { publishStorageFile, readStorageFile } from "./storage-files.ts"
import { safePaths, snapshot, type WriteRequest } from "./worktree-changes.ts"
import { conflict, fileVersion, oid, type Receipt, stillOwned } from "./worktree-files.ts"
import { branchHead, git, type Target, verify } from "./worktree-git.ts"
import { prepare, publish, unchanged, withIndex } from "./worktree-index.ts"

type Lease = Target & { readonly file: string; readonly receipt: Receipt }
type Lookup = Extract<WorktreeRequest, { _tag: "CommitReceipt" }>
const uncertain = () => "Unconfirmed" as const
const Hash = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u))
const Revision = Schema.String.check(Schema.isPattern(oid))
const Record = Schema.Struct({
  id: Hash,
  repository: Hash,
  slot: Schema.String.check(Schema.isPattern(/^[a-f0-9]{32}$/u)),
  base: Revision,
  revision: Revision,
  fingerprint: Hash,
  paths: Schema.Array(Schema.String.check(Schema.isBetweenLength(1, 512))).check(
    Schema.isBetweenLength(1, 32),
  ),
  confirmed: Schema.Boolean,
})
type Record = typeof Record.Type
const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Record), {
  onExcessProperty: "error",
})

const read = (file: string, id: string, repository: string) =>
  Effect.gen(function* () {
    const raw = yield* readStorageFile(file)
    if (raw === undefined) return null
    const saved = yield* decode(raw)
    if (
      saved.id !== id ||
      saved.repository !== repository ||
      saved.base === saved.revision ||
      !safePaths(saved.paths)
    )
      return yield* Effect.fail(conflict())
    return saved
  }).pipe(Effect.mapError(uncertain))

// This reservation survives timeout, process loss, worktree release and assignment to a successor.
const reserve = (file: string, record: Record) =>
  Effect.tryPromise({
    try: async () => {
      const handle = await open(file, "wx", 0o600)
      try {
        await handle.writeFile(JSON.stringify(record))
        await handle.sync()
      } finally {
        await handle.close()
      }
    },
    catch: uncertain,
  })

const confirm = (file: string, record: Record) =>
  publishStorageFile(file, new TextEncoder().encode(JSON.stringify({ ...record, confirmed: true })))

const message = ({
  id,
  repository,
  slot,
  base,
  fingerprint,
  paths,
}: Omit<Record, "revision" | "confirmed">) =>
  "Record authorized worktree changes " + digest(id, repository, slot, base, fingerprint, ...paths)

const reply = (lease: Lease, turnId: string, saved: Record) => {
  const { base, revision, fingerprint, paths, slot } = saved
  return {
    _tag: "Ready",
    cwd: join(dirname(dirname(lease.cwd)), slot, basename(lease.cwd)),
    branch: lease.branch,
    head: revision,
    commit: { base, revision, fingerprint, paths, turnId },
  } as const
}

const recover = (lease: Lease, file: string, turnId: string, saved: Record) =>
  Effect.gen(function* () {
    const { run, root } = lease
    const head = yield* branchHead(lease)
    if (head === null) return yield* Effect.fail(uncertain())
    const commit = yield* git(run, root, "cat-file", "commit", saved.revision)
    const parents = commit
      .split("\n\n")[0]
      ?.split("\n")
      .filter((line) => line.startsWith("parent "))
    if (
      parents?.join("\n") !== "parent " + saved.base ||
      commit.slice(commit.indexOf("\n\n")) !== "\n\n" + message(saved) + "\n"
    )
      return yield* Effect.fail(uncertain())
    if (head !== saved.revision)
      yield* git(run, root, "merge-base", "--is-ancestor", saved.revision, head)
    if (!saved.confirmed) yield* confirm(file, saved)
    return reply(lease, turnId, saved)
  }).pipe(Effect.mapError(uncertain))

const current = (lease: Lease, request: WriteRequest) =>
  Effect.gen(function* () {
    const { receipt, file } = lease
    if (receipt.phase !== "active" || receipt.proof === null || request.base !== receipt.head)
      return yield* Effect.fail(conflict())
    const result = yield* verify(lease, receipt.proof)
    if (result.ready.head !== receipt.head) return yield* Effect.fail(conflict())
    yield* stillOwned(file, receipt)
    return result
  })

const write = (
  lease: Lease,
  request: Extract<WriteRequest, { _tag: "Commit" }>,
  file: string,
  id: string,
  admin: string,
  proof: string,
) =>
  withIndex(admin, (lock) =>
    Effect.gen(function* () {
      const { base, fingerprint } = request
      const { repository, slot } = lease.receipt
      const binding = digest(proof, id)
      const data = yield* snapshot(lease, admin, request, binding, true)
      const proposal = { id, repository, slot, base, fingerprint, paths: data.paths }
      const revision = yield* prepare(lease, lock, base, data, message(proposal))
      const record = { ...proposal, revision, confirmed: false }
      yield* snapshot(lease, admin, request, binding, true)
      yield* current(lease, request)
      yield* unchanged(lock)
      for (const { path, version } of data.entries) {
        if ((yield* fileVersion(join(lease.cwd, path))) !== version)
          return yield* Effect.fail(conflict())
      }
      yield* reserve(file, record)
      yield* publish(lease, lock, base, revision).pipe(Effect.mapError(uncertain))
      return record
    }),
  ).pipe(
    Effect.flatMap((record) =>
      Effect.gen(function* () {
        const { ready } = yield* verify(lease, proof)
        if (ready.head !== record.revision) return yield* Effect.fail(uncertain())
        yield* stillOwned(lease.file, lease.receipt)
        yield* confirm(file, record)
        return reply(lease, request.turnId, record)
      }).pipe(Effect.mapError(uncertain)),
    ),
  )

export const worktreeCommit = (lease: Lease, owner: string, request: WriteRequest | Lookup) =>
  Effect.gen(function* () {
    const { receipt, cwd, branch } = lease
    const { turnId } = request
    const id = digest(owner, turnId)
    const file = join(dirname(lease.file), "commit-" + id + ".json")
    const saved = yield* read(file, id, receipt.repository)
    if (request._tag === "CommitReceipt" && saved) return yield* recover(lease, file, turnId, saved)
    if (receipt.owner !== owner) return yield* Effect.fail(conflict())
    if (request._tag === "CommitReceipt")
      return { _tag: "Ready", cwd, branch, head: receipt.head, commit: null } as const
    if (saved) return yield* Effect.fail(saved.confirmed ? conflict() : uncertain())
    const { ready, proof, admin } = yield* current(lease, request)
    if (request._tag === "Commit") return yield* write(lease, request, file, id, admin, proof)
    const { paths, fingerprint } = yield* snapshot(lease, admin, request, digest(proof, id))
    yield* current(lease, request)
    return { ...ready, commit: { turnId, base: request.base, fingerprint, paths, revision: null } }
  })
