import { expect, mock, test } from "bun:test"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  BRIDGE_GLOBAL,
  BridgeChannels,
  WorktreeReply,
  type WorktreeRequest,
} from "@chatgpt-mod/protocol"
import { WorktreeReply as SdkReply, WorktreeRequest as SdkRequest } from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { git, runGit } from "../src/main/worktrees/git.ts"
import { readBridge } from "../src/renderer/bridge.ts"
import { ask, fixture, openWindow, top } from "./bridge-worktree-fixture.ts"
import { fixture as checkout } from "./worktree-fixture.ts"

const acquire = {
  _tag: "Acquire",
  plugin: "demo",
  projectId: "project",
  chatId: "chat",
  agentId: "child",
  key: "run",
} satisfies WorktreeRequest
const check = { ...acquire, _tag: "Check" } satisfies WorktreeRequest
const preflight = { ...acquire, _tag: "Preflight" } satisfies WorktreeRequest
const probe = {
  ...acquire,
  _tag: "Available",
  agentId: "available",
  key: "available",
} satisfies WorktreeRequest
const release = { ...acquire, _tag: "Release" } satisfies WorktreeRequest
const receipt = { ...acquire, _tag: "CommitReceipt", turnId: "turn" } satisfies WorktreeRequest
const previewCommit = {
  ...receipt,
  _tag: "PreviewCommit",
  base: "a".repeat(40),
} satisfies WorktreeRequest
const commit = {
  ...previewCommit,
  _tag: "Commit",
  fingerprint: "b".repeat(64),
} satisfies WorktreeRequest
const ready = {
  _tag: "Ready",
  cwd: join(tmpdir(), "fake-checkout"),
  branch: "ticket",
  head: "abc",
} as const
const released = { _tag: "Released" } as const
const denied = { _tag: "Error", code: "PermissionDenied" } as const
const unavailable = { _tag: "Error", code: "Unavailable" } as const
const uncertain = { _tag: "Error", code: "Unconfirmed" } as const

test("preload capabilities are independent and both worktree contracts round-trip", async () => {
  await using f = await fixture((request) =>
    Effect.succeed(request._tag === "Release" ? released : ready),
  )
  const raw = {
    invoke: (channel: string, payload: unknown) => {
      expect(channel).toBe(BridgeChannels.worktree)
      return f.send(payload)
    },
    on: mock(),
    intercept: mock(),
  }
  const read = (capabilities: object) =>
    readBridge({ [BRIDGE_GLOBAL]: { ...raw, ...capabilities } })
  expect(read({ tracker: BridgeChannels.tracker })?.channels).not.toHaveProperty("worktree")
  expect(read({ worktree: "other" })?.channels).not.toHaveProperty("worktree")
  expect(read({ worktree: BridgeChannels.worktree })?.channels).not.toHaveProperty("tracker")
  expect(read({ worktreeAccess: BridgeChannels.worktreeAccess })?.channels).not.toHaveProperty(
    "worktreeAccess",
  )
  expect(read({ worktree: BridgeChannels.worktree })?.channels).not.toHaveProperty("worktreeAccess")
  expect(read(BridgeChannels)?.channels.worktreeAccess).toBe(BridgeChannels.worktreeAccess)
  const bridge = read({ tracker: BridgeChannels.tracker, worktree: BridgeChannels.worktree })
  const channel = bridge?.channels.worktree
  if (bridge === undefined || channel === undefined) throw new Error("Missing worktree capability")
  expect(bridge.channels).toHaveProperty("tracker", BridgeChannels.tracker)
  const send = async (request: SdkRequest): Promise<SdkReply> => {
    const input: WorktreeRequest = Schema.decodeSync(SdkRequest)(request)
    const result: SdkReply = Schema.decodeUnknownSync(WorktreeReply)(
      await bridge.invoke(channel, input),
    )
    return Schema.decodeSync(SdkReply)(result)
  }
  expect(await send(probe)).toEqual({ _tag: "Available" })
  expect(f.calls).toEqual([])
  expect(await send(preflight)).toEqual(ready)
  expect(await send(acquire)).toEqual(ready)
  expect(await send(check)).toEqual(ready)
  expect(await send(release)).toEqual(released)
  expect(f.calls).toEqual(
    [preflight, acquire, check, release].map((request) => ({ root: f.root, request })),
  )
  expect(f.scripts.join("")).not.toContain("private-repository")
})

test.each([probe, preflight, previewCommit, commit, receipt])(
  "read request %# checks both sender membership and live configuration",
  async (input) => {
    await using f = await fixture(() => Effect.die("unexpected backend call"))
    expect(await openWindow().send(input)).toEqual(denied)
    expect(await f.send({ ...input, plugin: "other" })).toEqual(denied)
    expect(await f.send({ ...input, projectId: "constructor" })).toEqual(denied)
    expect(await f.send({ ...input, root: f.root })).toEqual({
      _tag: "Error",
      code: "InvalidRequest",
    })
    await f.configure({ ...f.config, plugins: { demo: { enabled: false } } })
    expect(await f.send(input)).toEqual(denied)
    await f.configure(f.config)
    f.navigate()
    expect(await f.send(input)).toEqual(denied)
    expect(f.calls).toEqual([])
  },
)

test("only a loaded, enabled owner on the current top-level app page can use its mapping", async () => {
  await using f = await fixture(() => Effect.succeed(ready))
  const blocked = await Promise.allSettled([
    f.send(acquire, { ...top, parent: {} }),
    f.send(check, { ...top, url: "https://example.invalid" }),
  ])
  expect(blocked.map((result) => result.status)).toEqual(["rejected", "rejected"])
  expect(await openWindow().send(acquire)).toEqual(denied)
  expect(await f.send({ ...acquire, plugin: "unknown" })).toEqual(denied)
  expect(await f.send({ ...acquire, projectId: f.root })).toEqual(denied)
  expect(await f.send({ ...acquire, projectId: "constructor" })).toEqual(denied)
  expect(await f.send({ ...acquire, root: f.root })).toEqual({
    _tag: "Error",
    code: "InvalidRequest",
  })
  await f.configure({ ...f.config, plugins: { demo: { enabled: false } } })
  expect(await f.send(release)).toEqual(denied)
  await f.configure(f.config)
  f.navigate()
  expect(await f.send(check)).toEqual(denied)
  expect(f.calls).toEqual([])
})

test.each([
  {},
  { worktreeProjects: { project: "relative" } },
  { worktreeProjects: { project: "//server/share" } },
])("an absent, relative or remote mapping (case %#) grants no access", async (config) => {
  await using f = await fixture(() => Effect.succeed(ready))
  await f.configure(config)
  expect(await f.send(acquire)).toEqual(denied)
  expect(await f.send(probe)).toEqual(denied)
  expect(await f.send(preflight)).toEqual(denied)
  expect(f.calls).toEqual([])
})

test("queued requests across windows recheck permissions after the current operation", async () => {
  const started = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<WorktreeReply>()
  await using f = await fixture((request) => {
    if (request._tag !== "Acquire") return Effect.succeed(released)
    started.resolve()
    return Effect.promise(() => finish.promise)
  })
  const other = await f.load()
  const pending = f.send(acquire)
  await started.promise
  const next = other.send(release)
  const availability = other.send(probe)
  const preview = other.send(preflight)
  try {
    await f.configure({})
    expect(f.calls).toEqual([{ root: f.root, request: acquire }])
  } finally {
    finish.resolve(ready)
  }
  expect(await pending).toEqual(ready)
  expect(await next).toEqual(denied)
  expect(await availability).toEqual(denied)
  expect(await preview).toEqual(denied)
  expect(f.calls).toHaveLength(1)
  await f.configure(f.config)
  expect(await other.send(release)).toEqual(released)
})

test("backend defects and undeclared response fields never cross IPC or cause retries", async () => {
  const unsafe = { ...ready, extra: "private" }
  await using f = await fixture((request) =>
    request._tag === "Acquire" ? Effect.succeed(unsafe) : Effect.die("private"),
  )
  expect(await f.send(acquire)).toEqual(uncertain)
  expect(await f.send(check)).toEqual(unavailable)
  expect(await f.send(preflight)).toEqual(unavailable)
  expect(await f.send(release)).toEqual(uncertain)
  expect(f.calls).toHaveLength(4)
})

test("only the bridge can confirm availability and preflight accepts only Ready or Error", async () => {
  const replies: WorktreeReply[] = [
    { _tag: "Available" },
    released,
    { _tag: "Error", code: "Conflict" },
  ]
  await using f = await fixture(() => Effect.succeed(replies.shift() ?? unavailable))
  expect(await f.send(preflight)).toEqual(unavailable)
  expect(await f.send(preflight)).toEqual(unavailable)
  expect(await f.send(preflight)).toEqual({ _tag: "Error", code: "Conflict" })
  expect(await f.send(probe)).toEqual({ _tag: "Available" })
  expect(f.calls).toHaveLength(3)
})

test("the project bridge agrees with the SDK on the bounded commit request and receipt", async () => {
  const head = "c".repeat(40)
  const saved = {
    ...ready,
    head,
    commit: {
      turnId: "turn",
      base: previewCommit.base,
      fingerprint: commit.fingerprint,
      paths: ["file.txt"],
      revision: head,
    },
  }
  await using f = await fixture(() => Effect.succeed(saved))
  await Promise.all(
    [commit, receipt].map(async (input) => {
      const request = Schema.decodeSync(SdkRequest)(input)
      expect(Schema.decodeUnknownSync(SdkReply)(await f.send(request))).toEqual(saved)
    }),
  )
  const invalid = [
    { paths: ["file.txt"] },
    { branch: "main" },
    { message: "x" },
    { command: "add" },
    { base: "HEAD" },
    { fingerprint: "" },
  ]
  const answers = await Promise.all(invalid.map((extra) => f.send({ ...commit, ...extra })))
  for (const answer of answers) expect(answer).toEqual({ _tag: "Error", code: "InvalidRequest" })
  expect(f.calls).toHaveLength(2)
})

const initRepository = async (cwd: string) => {
  await Effect.runPromise(git(runGit, cwd, "init", "--quiet", "--template="))
  await Effect.runPromise(
    git(
      runGit,
      cwd,
      "-c",
      "user.name=Tester",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "-m",
      "Fixture",
    ),
  )
  return { plugin: "demo", projectId: "project", chatId: "chat", cwd }
}

test("a native grant binds one real repository once, keeps settings and respects revocation", async () => {
  await using f = await fixture(() => Effect.succeed(ready))
  await using repo = await checkout()
  const request = await initRepository(repo.root)
  const original = {
    extra: 1,
    plugins: { demo: { enabled: true } },
    worktreeProjects: { other: f.root },
  }
  await f.configure(original)
  ask.mockClear()
  expect(await f.send(probe)).toEqual(denied)
  expect(ask).not.toHaveBeenCalled()
  expect(await f.access(request)).toBe("Cancelled")
  expect(ask.mock.calls[0]?.[1]).toMatchObject({ defaultId: 0, cancelId: 0 })
  expect(ask.mock.calls[0]?.[1].detail).toContain(repo.root)
  expect(await f.readConfig()).toEqual(original)
  ask.mockResolvedValueOnce({ response: 1 })
  expect(await f.access(request)).toBe("Available")
  expect(await f.readConfig()).toEqual({
    ...original,
    worktreeProjects: { other: f.root, project: repo.root },
  })
  expect(await f.access(request)).toBe("Available")
  expect(await f.access({ ...request, projectId: "other" })).toBe("Conflict")
  expect(ask).toHaveBeenCalledTimes(2)
  expect(await f.send(probe)).toEqual({ _tag: "Available" })
  expect(await f.send(acquire)).toEqual(ready)
  expect(f.calls).toEqual([{ root: repo.root, request: acquire }])
  await f.configure(original)
  expect(await f.send(probe)).toEqual(denied)
  expect(await f.send(acquire)).toEqual(denied)
  expect(ask).toHaveBeenCalledTimes(2)
})

test("invalid roots and unknown senders cannot open the grant dialog", async () => {
  await using f = await fixture(() => Effect.succeed(ready))
  await using repo = await checkout()
  const request = { plugin: "demo", projectId: "fresh", chatId: "chat", cwd: repo.root }
  ask.mockClear()
  const invalid = ["relative", "//server/share", repo.home, repo.root, repo.root + "/../a repo"]
  await Effect.runPromise(
    Effect.forEach(invalid, (cwd) =>
      Effect.promise(async () => {
        expect(await f.access({ ...request, cwd })).toBe("NotRepository")
      }),
    ),
  )
  expect(await f.access({ ...request, plugin: "other" })).toBe("Unavailable")
  expect(await f.access({ ...request, root: repo.root })).toBe("Unavailable")
  expect(await f.access({ ...request, projectId: "__proto__" })).toBe("Unavailable")
  expect(await f.readConfig()).toEqual(f.config)
  expect(ask).not.toHaveBeenCalled()
})

test("redirected Git metadata is refused before native consent", async () => {
  await using f = await fixture(() => Effect.succeed(ready))
  await using repo = await checkout()
  const request = await initRepository(repo.root)
  const config = join(repo.root, ".git", "config")
  ask.mockClear()
  await Bun.write(config, '[core]\nbare = false\n[includeIf "x"]\npath = other\n')
  expect(await f.access(request)).toBe("NotRepository")
  await Bun.write(config, "[core]\nbare = false\n")
  await Bun.write(join(repo.root, ".git", "objects", "info", "http-alternates"), "other")
  expect(await f.access(request)).toBe("NotRepository")
  expect(ask).not.toHaveBeenCalled()
  expect(await f.readConfig()).toEqual(f.config)
})

test("an outstanding native dialog cannot queue another grant or restore a stale mapping", async () => {
  await using f = await fixture(() => Effect.succeed(ready))
  await using repo = await checkout()
  const request = await initRepository(repo.root)
  await f.configure({})
  const started = Promise.withResolvers<void>()
  const answer = Promise.withResolvers<{ response: number }>()
  ask.mockImplementationOnce(() => {
    started.resolve()
    return answer.promise
  })
  const pending = f.access(request)
  await started.promise
  expect(await (await f.load()).access(request)).toBe("Conflict")
  await f.configure(f.config)
  answer.resolve({ response: 1 })
  expect(await pending).toBe("Conflict")
  expect(await f.readConfig()).toEqual(f.config)
  await f.configure({})
  ask.mockImplementationOnce(() => {
    f.navigate()
    return Promise.resolve({ response: 1 })
  })
  expect(await f.access(request)).toBe("Conflict")
  expect(await f.readConfig()).toEqual({})
})
