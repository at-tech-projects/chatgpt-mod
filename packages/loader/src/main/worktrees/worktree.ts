import { randomBytes } from "node:crypto"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"

import { type WorktreeReply, WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect, Schema, Semaphore } from "effect"

import { localPath } from "../persistence/local-path.ts"
import { integrate, ticketBase } from "./branches.ts"
import { worktreeCommit } from "./commit.ts"
import {
  absent,
  canonical,
  conflict,
  createDirectory,
  ownerDigest,
  readReceipt,
  type Receipt,
  remainingDirectory,
  saveReceipt,
  stillOwned,
  storage,
  ticketDigest,
  unavailable,
} from "./files.ts"
import {
  branchHead,
  clean,
  git,
  type Git,
  registration,
  repository,
  type Target,
  verify,
} from "./git.ts"
import { shelve } from "./shelve.ts"

const decode = Schema.decodeUnknownEffect(WorktreeRequest, { onExcessProperty: "error" })
const invalid = () => "InvalidRequest" as const
const uncertain = () => "Unconfirmed" as const
const released = { _tag: "Released" } as const
const lock = Semaphore.makeUnsafe(1)

interface Lease extends Target {
  readonly file: string
  readonly receipt: Receipt
}

const unregistered = (lease: Lease, head: string | null) =>
  Effect.gen(function* () {
    yield* registration(lease, null)
    if ((yield* branchHead(lease)) !== head) return yield* Effect.fail(conflict())
  })

const acquire = (lease: Lease, previous: Receipt | null) =>
  Effect.gen(function* () {
    const { cwd, branch, file, receipt, run, root } = lease
    if (!(yield* absent(dirname(cwd))) || !(yield* absent(cwd)))
      return yield* Effect.fail(conflict())
    yield* unregistered(lease, previous?.head ?? null)
    yield* createDirectory(dirname(cwd), true)
    yield* saveReceipt(file, previous, receipt)
    const args = previous === null ? ["-b", branch, "--", cwd, receipt.head] : ["--", cwd, branch]
    return yield* Effect.gen(function* () {
      yield* git(run, root, "worktree", "add", "--no-guess-remote", ...args)
      const { proof, ready } = yield* verify(lease, null)
      if (ready.head !== receipt.head) return yield* Effect.fail(conflict())
      yield* saveReceipt(file, receipt, { ...receipt, phase: "active", proof })
      return ready
    }).pipe(Effect.mapError(uncertain))
  })

// A lost removal reply can be reconciled by observation alone. Never repeat the removal.
const confirmRemoval = (lease: Lease) =>
  Effect.gen(function* () {
    const { cwd, receipt, file } = lease
    const { directory: prior, ...record } = receipt
    // Older pending receipts only have a combined proof that requires the now missing gitfile.
    const expected = receipt.phase === "released" ? (prior ?? null) : prior
    const directory = yield* remainingDirectory(cwd, expected)
    yield* unregistered(lease, receipt.head)
    if ((yield* remainingDirectory(cwd, directory)) !== directory)
      return yield* Effect.fail(conflict())
    if (receipt.phase === "released") yield* stillOwned(file, receipt)
    else
      yield* saveReceipt(file, receipt, {
        ...record,
        phase: "released",
        ...(directory === null ? {} : { directory }),
      })
    return released
  }).pipe(Effect.mapError(lease.receipt.phase === "released" ? conflict : uncertain))

const inspectActive = (lease: Lease, requireClean: boolean) =>
  Effect.gen(function* () {
    const { receipt } = lease
    if (receipt.proof === null) return yield* Effect.fail(conflict())
    const verified = yield* verify(lease, receipt.proof)
    if (requireClean) {
      yield* clean(lease, verified.admin)
      const current = yield* verify(lease, receipt.proof)
      if (current.ready.head !== verified.ready.head || current.directory !== verified.directory)
        return yield* Effect.fail(conflict())
    }
    return verified
  })

// A rejected command can leave the same clean checkout in use on Windows.
const restoreAfterRefusal = (lease: Lease, removing: Receipt) =>
  Effect.gen(function* () {
    const current = yield* inspectActive(lease, true)
    if (current.ready.head !== removing.head || current.directory !== removing.directory)
      return yield* Effect.fail(conflict())
    yield* saveReceipt(lease.file, removing, lease.receipt)
  })

const active = (lease: Lease, request: WorktreeRequest) =>
  Effect.gen(function* () {
    const { receipt, file, cwd, run, root } = lease
    const { ready, directory } = yield* inspectActive(
      lease,
      request._tag === "Release" || request._tag === "Preflight",
    )
    if (request._tag !== "Release") {
      yield* stillOwned(file, receipt)
      return ready
    }
    const removing = { ...receipt, phase: "removing", head: ready.head, directory } as const
    yield* saveReceipt(file, receipt, removing)
    const result = yield* Effect.result(git(run, root, "worktree", "remove", "--", cwd))
    if (result._tag === "Failure") {
      if (result.failure === "Unconfirmed" || (yield* absent(cwd).pipe(Effect.mapError(uncertain))))
        return yield* Effect.fail(uncertain())
      const restored = yield* Effect.result(restoreAfterRefusal(lease, removing))
      if (restored._tag === "Success") return yield* Effect.fail(unavailable())
    }
    return yield* confirmRemoval({ ...lease, receipt: removing })
  })

const resume = (lease: Lease, request: WorktreeRequest) =>
  Effect.gen(function* () {
    switch (lease.receipt.phase) {
      case "active":
        return yield* active(lease, request)
      case "released":
        if (request._tag !== "Release") return yield* Effect.fail(conflict())
        return yield* confirmRemoval(lease)
      case "removing":
        if (request._tag === "Release") return yield* confirmRemoval(lease)
        return yield* Effect.fail(uncertain())
      case "adding":
        return yield* Effect.fail(uncertain())
    }
  })

type Repository = Effect.Success<ReturnType<typeof repository>>

// Prerequisites only shape the first checkout. A later lease resumes the branch.
const startAt = (
  repo: Repository,
  request: Extract<WorktreeRequest, { _tag: "Acquire" }>,
  previous: Receipt | null,
) => {
  if (previous !== null) return Effect.succeed(previous.head)
  return request.bases === undefined ? Effect.succeed(repo.head) : ticketBase(repo, request.bases)
}

// Integration is not bound to an agent. Only a branch created for this ticket qualifies.
const integrateTicket = (repo: Repository, branch: string, previous: Receipt | null, to: string) =>
  previous === null ? Effect.fail(conflict()) : integrate(repo, branch, to)

const execute = (home: string, run: Git, root: string, request: WorktreeRequest) =>
  Effect.gen(function* () {
    const repo = yield* repository(run, root)
    const { base, records } = yield* storage(home, request._tag === "Acquire")
    const ticket = ticketDigest(root, request)
    const branch = "codex-mod/" + ticket.slice(0, 32)
    const file = join(records, ticket + ".json")
    const previous = yield* readReceipt(file)
    if (previous !== null && (previous.ticket !== ticket || previous.repository !== repo.id))
      return yield* Effect.fail(conflict())
    if (request._tag === "Integrate")
      return yield* integrateTicket(repo, branch, previous, request.revision)
    const owner = ownerDigest(ticket, request.agentId)
    const lease = (receipt: Receipt): Lease => ({
      ...repo,
      receipt,
      file,
      branch,
      cwd: join(base, receipt.slot, basename(root)),
    })
    if (request._tag === "Acquire" && (previous === null || previous.phase === "released")) {
      const head = yield* startAt(repo, request, previous)
      return yield* acquire(
        lease({
          ticket,
          owner,
          repository: repo.id,
          slot: randomBytes(16).toString("hex"),
          phase: "adding",
          proof: null,
          head,
        }),
        previous,
      )
    }
    if (previous === null) return yield* Effect.fail(conflict())
    if ("turnId" in request) return yield* worktreeCommit(lease(previous), owner, request)
    if (previous.owner !== owner) return yield* Effect.fail(conflict())
    if (request._tag === "Shelve") return yield* shelve(lease(previous))
    return yield* resume(lease(previous), request)
  })

export const makeWorktreeHandler =
  (home: string, run: Git) =>
  (root: string, request: WorktreeRequest): Effect.Effect<WorktreeReply> =>
    Effect.gen(function* () {
      const input = yield* decode(request).pipe(Effect.mapError(invalid))
      if (input._tag === "Available") return yield* Effect.fail(invalid())
      if (!localPath(root) || !localPath(home) || basename(resolve(root)) === "")
        return yield* Effect.fail(invalid())
      const base = join(home, ".codex", "worktrees")
      const path = relative(root, base)
      if (!isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep))
        return yield* Effect.fail(conflict())
      return yield* execute(yield* canonical(home), run, yield* canonical(root), input)
    }).pipe(
      Effect.uninterruptible,
      Semaphore.withPermit(lock),
      Effect.catch((code) => Effect.succeed({ _tag: "Error", code } as const)),
      Effect.catchDefect(() =>
        Effect.succeed({
          _tag: "Error",
          code:
            request._tag === "Acquire" ||
            request._tag === "Release" ||
            request._tag === "Commit" ||
            request._tag === "Integrate" ||
            request._tag === "Shelve"
              ? uncertain()
              : unavailable(),
        } as const),
      ),
    )
