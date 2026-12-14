import { expect } from "bun:test"
// oxlint-disable-next-line import/no-nodejs-modules -- match the CLI's canonical Windows checkout path.
import { mkdir, realpath } from "node:fs/promises"

import {
  openAgentJobs,
  openAgentWorktrees,
  PluginContext,
  Sessions,
  Storage,
  Worktrees,
} from "@chatgpt-mod/sdk"
import { fakeStorage } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { localGuards } from "../../../src/sessions/guard-config.ts"
import { makeSessions } from "../../../src/sessions/host.ts"
import { completed, probeProvider } from "./parent-hooks.ts"
import { editModel, prompts } from "./provider.ts"
import { connectProfile, liveProfile } from "./server.ts"

type Service = Sessions["Service"]
type Probe = ReturnType<typeof probeProvider>
type Live = Effect.Success<ReturnType<typeof connectProfile>>

// The same scenario runs against the CLI of each verified desktop platform.
const macos = navigator.platform === "MacIntel"
const guard = macos ? localGuards.macos : localGuards.windows
const scoped = (worktrees: Worktrees["Service"]) => ({ worktrees, guard })
// CI pins the PowerShell edition (Core or Desktop) that the CLI must have used on Windows.
const edition = Bun.env["CHATGPT_MOD_SESSION_POWERSHELL"] ?? ""
// Windows denies the write outside the checkout through its ACLs, macOS through Seatbelt.
const outsideDenied = macos
  ? /Operation not permitted/u
  : new RegExp(
      String.raw`denied UnauthorizedAccessException\s+edition ` + (edition || String.raw`\w+`),
      "u",
    )
const profileConfig = macos ? "" : '[windows]\nsandbox = "unelevated"\n'
const nullDevice = macos ? "/dev/null" : "NUL"

const entry = (model: string, multiAgentVersion: string | null) => ({
  id: model,
  model,
  displayName: model,
  hidden: false,
  multiAgentVersion,
  supportedReasoningEfforts: [],
  defaultReasoningEffort: "medium",
  serviceTiers: [],
})

// Only catalog discovery is simulated. The CLI still selects tools and creates the child.
// Other visible models have no multi-agent version. They can only do the work.
export const offlineCatalog = (
  live: Live,
  v1: readonly string[] = ["offline"],
  others: readonly string[] = [],
): Live => ({
  ...live,
  server: {
    ...live.server,
    request: (method, params) =>
      method === "model/list"
        ? Effect.succeed({
            data: [...v1.map((model) => entry(model, "v1")), ...others.map((m) => entry(m, null))],
            nextCursor: null,
          })
        : live.server.request(method, params),
  },
})

const expectDenied = (client: Service, probe: Probe, id: string, operation = "write") =>
  Effect.gen(function* () {
    const key = operation + "_" + crypto.randomUUID()
    probe.pending.add(key)
    const turn = yield* client.startTurn(id, key + " " + prompts.finish, {
      model: operation === "edit" ? editModel : "offline",
    })
    yield* completed(client, id, turn.id)
    expect(probe.results.get(key)).toContain("codex-mod-delegation-only")
  })

const exists = (file: string) => Effect.promise(() => Bun.file(file).exists())
const exerciseCapacity = (
  sessions: Service,
  jobs: Effect.Success<ReturnType<typeof openAgentJobs>>,
  parent: string,
  first: string,
) =>
  Effect.gen(function* () {
    const ids = new Set([first])
    for (let n = 1; n < 7; n++) {
      const child = yield* jobs.spawnAgent("capacity-" + n)
      expect(child.parentThreadId).toBe(parent)
      expect(ids.has(child.id)).toBe(false)
      ids.add(child.id)
      yield* sessions.archive(child.id)
    }
    expect(ids.size).toBe(7)
  })

const exercise = (sessions: Service, rootId: string, probe: Probe, live: Live) =>
  Effect.gen(function* () {
    yield* sessions.requireDelegation(rootId)
    expect((yield* sessions.protection(rootId)).status).toBe("guarded")
    yield* Effect.flip(sessions.startTurn(rootId, "no parent work"))
    const root = yield* sessions.read(rootId)
    const scope = { projectId: root.projectId ?? root.cwd, chatId: root.id }
    const jobs = yield* openAgentJobs(scope)
    const child = yield* jobs.spawnAgent("guard")
    expect((yield* sessions.read(rootId)).model).toBe(editModel)
    const spawned = (yield* sessions.listTurns(rootId, { itemsView: "full" })).data.find((turn) =>
      turn.items.some(
        (item) => item.kind === "agent-call" && item.receiverThreadIds.includes(child.id),
      ),
    )
    expect(spawned?.items.some((item) => item.kind === "user-message")).toBe(false)
    expect(child.parentThreadId).toBe(rootId)
    expect(child.forkedFromId).toBeNull()
    yield* expectDenied(makeSessions(live.server), probe, child.id)
    const trees = yield* openAgentWorktrees(scope)
    expect((yield* trees.acquire(child.id, "proof")).cwd).toBe(live.worktree)
    for (const [operation, readOnly] of [
      ["read", true],
      ["outside", false],
      ["write", true],
      ["edit", true],
      ["write", false],
      ["edit", false],
    ] as const) {
      const key = operation + "_" + crypto.randomUUID()
      probe.pending.add(key)
      const sent = yield* jobs.dispatch(key, child.id, key + " " + prompts.finish, {
        worktree: true,
        ...(readOnly && { readOnly }),
        model: operation === "edit" ? editModel : "offline",
      })
      if (sent.turnId === null) throw new Error("Missing turn")
      yield* completed(sessions, child.id, sent.turnId)
      const result = probe.results.get(key)
      expect(result).toBeDefined()
      expect(result).not.toContain("codex-mod-delegation-only")
      if (readOnly) {
        if (operation === "read") expect(result).toContain("child-read-witness")
        expect(yield* exists(live.worktree + "/parent-write-probe.tmp")).toBe(false)
        expect(
          yield* Effect.promise(() => Bun.file(live.worktree + "/guard-edit.tmp").text()),
        ).toBe("before\n")
        continue
      }
      if (operation === "edit") expect(result).toContain("Success")
      if (operation === "outside") expect(result).toMatch(outsideDenied)
    }
    expect(yield* exists(live.worktree + "/parent-write-probe.tmp")).toBe(true)
    expect(
      yield* Effect.promise(() => Bun.file(live.worktree + "/guard-edit.tmp").text()),
    ).toContain("after")
    expect(yield* Effect.promise(() => Bun.file(live.cwd + "/guard-edit.tmp").text())).toBe(
      "before\n",
    )
    expect(yield* exists(live.cwd + "/parent-write-probe.tmp")).toBe(false)
    expect(yield* exists(live.cwd + "/guard-escape.tmp")).toBe(false)
    expect((yield* sessions.read(rootId)).cwd).toBe(root.cwd)
    yield* expectDenied(makeSessions(live.server), probe, rootId)
    yield* sessions.archive(child.id)
    yield* exerciseCapacity(sessions, jobs, rootId, child.id)
    expect((yield* sessions.read(rootId)).id).toBe(rootId)
  })

const run = (live: Live, probe: Probe, host: Worktrees["Service"]) =>
  Effect.gen(function* () {
    const sessions = makeSessions(live.server, undefined, scoped(host))
    if (!sessions.createGuardedAt) throw new Error("Missing guarded target")
    const root = yield* sessions.createGuardedAt({ cwd: live.cwd, model: "offline" })
    if (!sessions.startGuardedDiscussion) throw new Error("Missing discussion")
    const intro = yield* sessions.startGuardedDiscussion(root.chatId, prompts.finish)
    yield* completed(sessions, root.chatId, intro.id)
    const history = yield* sessions.listTurns(root.chatId, { itemsView: "full" })
    expect(history.data).toHaveLength(1)
    expect(history.data[0]?.items.map((item) => item.kind)).toContain("user-message")
    expect(history.data[0]?.items.map((item) => item.kind)).toContain("agent-message")
    expect((yield* sessions.children(root.chatId)).data).toHaveLength(0)
    expect((yield* sessions.protection(root.chatId)).status).toBe("guarded")
    const other = yield* sessions.create({ cwd: live.cwd })
    if (!sessions.createGuarded) throw new Error("Missing guard")
    const result = yield* sessions.createGuarded(other.id, { maxConcurrentThreads: 7 })
    expect(result.status).toBe("guarded")
    expect(result.chatId).not.toBe(other.id)
    expect(result.reason).toContain("offline")
    expect((yield* sessions.read(result.chatId)).name).toBe("Coordination des agents")
    expect((yield* sessions.protection(other.id)).status).toBe("blocked")
    const key = "read_" + crypto.randomUUID()
    probe.pending.add(key)
    const turn = yield* sessions.startTurn(other.id, key + " " + prompts.finish)
    yield* completed(sessions, other.id, turn.id)
    expect(probe.results.get(key)).toContain("ordinary-chat-witness")
    const otherClient = makeSessions(live.server)
    for (const operation of ["write", "edit", "spawn"])
      yield* expectDenied(otherClient, probe, result.chatId, operation)
    expect(yield* Effect.promise(() => Bun.file(live.cwd + "/guard-edit.tmp").text())).toBe(
      "before\n",
    )
    yield* sessions.updateThreadSettings(result.chatId, { model: editModel })
    yield* exercise(sessions, result.chatId, probe, live).pipe(
      Effect.provideService(Sessions, sessions),
      Effect.provideService(Worktrees, host),
      Effect.provideService(Storage, fakeStorage()),
      Effect.provideService(PluginContext, {
        id: "guard-test",
        name: "Guard test",
        publish: () => Effect.void,
      }),
    )
    return result.chatId
  })

// The file and Git index are real. This fixture supplies the lease instead of linking a user's checkout.
const git = async (cwd: string, ...args: string[]) => {
  const result = Bun.spawn({
    cmd: ["git", "-c", "core.hooksPath=" + nullDevice, "-C", cwd, ...args],
    windowsHide: true,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      PATH: Bun.env["PATH"],
      SystemRoot: Bun.env["SystemRoot"],
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: nullDevice,
      GIT_OPTIONAL_LOCKS: "0",
      GIT_TERMINAL_PROMPT: "0",
    },
  })
  const [code, output, error] = await Promise.all([
    result.exited,
    new Response(result.stdout).text(),
    new Response(result.stderr).text(),
  ])
  if (code !== 0) throw new Error(error)
  return output.trimEnd()
}

export const verifyThreadGuard = Effect.gen(function* () {
  const profile = yield* liveProfile
  const codexHome = profile.home + "/.codex"
  const worktree = yield* Effect.tryPromise(async () => {
    await Bun.write(profile.cwd + "/witness.txt", "ordinary-chat-witness")
    await Bun.write(codexHome + "/config.toml", profileConfig)
    const dir = codexHome + "/worktrees/12345678901234567890123456789012/project"
    await mkdir(dir, { recursive: true })
    await Bun.write(profile.cwd + "/guard-edit.tmp", "before\n")
    await Bun.write(dir + "/guard-edit.tmp", "before\n")
    await Bun.write(dir + "/witness.txt", "child-read-witness")
    await git(dir, "init", "--quiet", "--template=", "--initial-branch=test")
    return realpath(dir)
  })
  const probe = yield* Effect.acquireRelease(
    Effect.sync(() => probeProvider(profile.provider.url)),
    (p) => Effect.promise(p.close),
  )
  const connect = connectProfile({
    ...profile,
    codexHome,
    worktree,
    provider: { ...profile.provider, url: probe.url },
  }).pipe(Effect.map((live) => offlineCatalog(live)))
  const host: Worktrees["Service"] = {
    execute: (request) =>
      Effect.succeed(
        "key" in request && request.key === "proof"
          ? { _tag: "Ready", cwd: worktree, branch: "test", head: "1234567" }
          : { _tag: "Error", code: "Conflict" },
      ),
  }
  const id = yield* Effect.scoped(Effect.flatMap(connect, (live) => run(live, probe, host)))
  expect(yield* Effect.tryPromise(() => git(worktree, "status", "--porcelain"))).toBe(
    "?? guard-edit.tmp\n?? parent-write-probe.tmp\n?? witness.txt",
  )
  yield* Effect.scoped(
    Effect.gen(function* () {
      const client = makeSessions((yield* connect).server, undefined, scoped(host))
      if (!client.resumeGuarded) throw new Error("Missing guard")
      expect((yield* client.resumeGuarded(id)).status).toBe("guarded")
      yield* expectDenied(client, probe, id)
    }),
  )
  const other = makeSessions((yield* connect).server, undefined, scoped(host))
  yield* other.resume(id, { excludeTurns: true })
  expect((yield* other.protection(id)).status).toBe("blocked")
  if (!other.resumeGuarded) throw new Error("Missing guard")
  expect((yield* other.resumeGuarded(id)).status).toBe("blocked")
  expect(yield* Effect.promise(() => Bun.file(codexHome + "/hooks.json").exists())).toBe(false)
  expect(yield* Effect.promise(() => Bun.file(codexHome + "/config.toml").text())).toBe(
    profileConfig,
  )
})
