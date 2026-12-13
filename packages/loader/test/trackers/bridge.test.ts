import { expect, mock, test } from "bun:test"
import { EventEmitter } from "node:events"
import { mkdir, mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import {
  BRIDGE_GLOBAL,
  BridgeChannels,
  type TrackerReply,
  type TrackerRequest,
  type WorktreeReply,
  type WorktreeRequest,
} from "@chatgpt-mod/protocol"
import { openTracker, PluginContext, Trackers } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { type AppPage, injectInto } from "../../src/main/inject.ts"
import { readBridge } from "../../src/renderer/bridge.ts"

type Handler = (event: unknown, payload: unknown) => Promise<unknown>
const handlers = new Map<string, Handler>()
// Electron uses on(event, listener) with positional arguments for both app and WebContents.
// oxlint-disable-next-line unicorn/prefer-event-target
const electronEvents = () => new EventEmitter()
const app = electronEvents()
await mock.module("electron", () => ({
  app,
  ipcMain: { handle: (name: string, handler: Handler) => handlers.set(name, handler) },
  BrowserWindow: {},
  Menu: {},
  MenuItem: {},
  nativeImage: {},
  webContents: {},
}))
const { installBridge } = await import("../../src/main/bridge.ts")
const { onAppPage } = await import("../../src/main/electron/bridge.ts")

const target = { plugin: "demo", projectId: "project", source: { kind: "sqlite" } } as const
const list = { ...target, _tag: "List", cursor: null } satisfies TrackerRequest
const input = { title: "Work", body: "Notes", requestId: "r1" }
const create = { ...target, ...input, _tag: "Create" } satisfies TrackerRequest
const ticket = {
  id: "1",
  title: input.title,
  body: input.body,
  version: "v1",
  state: "open",
} as const
const saved = { _tag: "Saved", ticket } as const
const page = { _tag: "Page", tickets: [ticket], nextCursor: null } as const
const denied = { _tag: "Error", code: "PermissionDenied" }
const unavailable = { _tag: "Error", code: "Unavailable" }
const top = { url: "app://-/index.html", parent: null }

const openWindow = () => {
  const sender = Object.assign(electronEvents(), {
    getURL: () => top.url,
    executeJavaScript: () => Promise.resolve(),
  })
  const pages: AppPage[] = []
  app.removeAllListeners()
  onAppPage((loaded) => {
    pages.push(loaded)
  })
  app.emit("web-contents-created", {}, sender)
  sender.emit("dom-ready")
  const current = pages[0]
  const handler = handlers.get(BridgeChannels.tracker)
  const worktree = handlers.get(BridgeChannels.worktree)
  if (current === undefined || handler === undefined || worktree === undefined)
    throw new Error("Missing bridge")
  return {
    current,
    navigate: () => sender.emit("did-navigate"),
    send: (payload: unknown, senderFrame: unknown = top) =>
      handler({ sender, senderFrame }, payload),
    worktree: (payload: WorktreeRequest) => worktree({ sender, senderFrame: top }, payload),
  }
}

const fixture = async (
  respond: (request: TrackerRequest) => Effect.Effect<TrackerReply>,
  worktrees?: () => Effect.Effect<WorktreeReply>,
) => {
  const root = await mkdtemp(join(tmpdir(), "chatgpt-mod-bridge-"))
  const configFile = join(root, "config.json")
  const hostFile = join(root, "renderer-host.js")
  const plugin = join(root, "demo")
  const manifest = join(plugin, "plugin.json")
  const bundle = join(plugin, "renderer.js")
  await mkdir(plugin)
  await writeFile(hostFile, "")
  await writeFile(manifest, JSON.stringify({ id: "demo", name: "Demo", version: "1", protocol: 1 }))
  await writeFile(bundle, "")
  await writeFile(configFile, "{}")
  const requests: TrackerRequest[] = []
  installBridge(
    configFile,
    Effect.runPromise,
    (file, request) => {
      expect(file).toBe(configFile)
      requests.push(request)
      return respond(request)
    },
    worktrees,
  )
  const load = async () => {
    const window = openWindow()
    await Effect.runPromise(
      injectInto(window.current, {
        appVersion: "test",
        pluginsDir: root,
        hostFile,
        configFile,
      }),
    )
    return window
  }
  return {
    ...(await load()),
    load,
    configFile,
    requests,
    async [Symbol.asyncDispose]() {
      await Promise.all([configFile, hostFile, manifest, bundle].map((file) => unlink(file)))
      await rmdir(plugin)
      await rmdir(root)
    },
  }
}

test("the renderer advertises only the installed tracker channel and carries the SDK contract", async () => {
  await using f = await fixture((request) => Effect.succeed(request._tag === "List" ? page : saved))
  const raw = {
    invoke: (channel: string, payload: unknown) => {
      expect(channel).toBe(BridgeChannels.tracker)
      return f.send(payload)
    },
    on: mock(),
    intercept: mock(),
  }
  const read = (tracker?: string) => readBridge({ [BRIDGE_GLOBAL]: { ...raw, tracker } })
  expect(read()?.channels).not.toHaveProperty("tracker")
  expect(read("untrusted")?.channels).not.toHaveProperty("tracker")
  const bridge = read(BridgeChannels.tracker)
  if (bridge === undefined) throw new Error("Missing renderer bridge")
  expect(bridge.channels).toHaveProperty("tracker", BridgeChannels.tracker)
  const service = Trackers.fromHost((request) =>
    Effect.promise(() => bridge.invoke(BridgeChannels.tracker, request satisfies TrackerRequest)),
  )
  const client = Effect.runSync(
    openTracker(target.projectId, target.source).pipe(
      Effect.provideService(Trackers, service),
      Effect.provideService(PluginContext, {
        id: "demo",
        name: "Demo",
        publish: () => Effect.void,
      }),
    ),
  )
  expect(await Effect.runPromise(client.create(input))).toEqual(ticket)
  expect(await Effect.runPromise(client.list())).toEqual({ tickets: [ticket], nextCursor: null })
  expect(await Effect.runPromise(client.update(ticket))).toEqual(ticket)
  expect(f.requests).toEqual([create, list, { ...target, _tag: "Update", ...ticket }])
})

test("untrusted frames, malformed requests and inactive owners never reach the backend", async () => {
  await using f = await fixture(() => Effect.succeed(saved))
  const rejected = await Promise.allSettled([
    f.send(list, { ...top, parent: {} }),
    f.send(list, { ...top, url: "https://example.invalid" }),
  ])
  expect(rejected.map((result) => result.status)).toEqual(["rejected", "rejected"])
  const invalid = [
    { ...create, extra: true },
    { ...create, body: "x".repeat(65_537) },
    { ...list, source: { kind: "github", repo: "../other" } },
    { ...list, source: { kind: "sqlite", extra: true } },
  ]
  expect(await Promise.all(invalid.map((payload) => f.send(payload)))).toEqual(
    invalid.map(() => ({ _tag: "Error", code: "InvalidRequest" })),
  )
  expect(await f.send({ ...list, plugin: "other" })).toEqual(denied)
  expect(await openWindow().send(create)).toEqual(denied)
  await writeFile(f.configFile, '{"plugins":{"demo":{"enabled":false}}}')
  expect(await f.send(create)).toEqual(denied)
  expect(await f.send(list)).toEqual(denied)
  await writeFile(f.configFile, "{")
  expect(await f.send(create)).toEqual(unavailable)
  await writeFile(f.configFile, "{}")
  f.navigate()
  expect(await f.send(create)).toEqual(denied)
  expect(f.requests).toEqual([])
})

test("an outstanding mutation blocks competing writes across windows without queuing reads", async () => {
  const started = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<TrackerReply>()
  await using f = await fixture((request) => {
    if (request._tag === "List") return Effect.succeed(page)
    started.resolve()
    return Effect.promise(() => finish.promise)
  })
  const other = await f.load()
  const pending = f.send(create)
  await started.promise
  try {
    expect(await other.send({ ...target, _tag: "Update", ...ticket })).toEqual(unavailable)
    expect(await other.send(list)).toEqual(page)
  } finally {
    finish.resolve(saved)
  }
  expect(await pending).toEqual(saved)
  expect(f.requests).toEqual([create, list])
  expect(await other.send(create)).toEqual(saved)
})

test("backend defects and undeclared response fields cannot cross IPC", async () => {
  const unsafe = { ...saved, ticket: { ...ticket, extra: "private" } }
  await using f = await fixture((request) =>
    request._tag === "List" ? Effect.die("private") : Effect.succeed(unsafe),
  )
  expect(await f.send(list)).toEqual(unavailable)
  expect(await f.send(create)).toEqual({ _tag: "Error", code: "Unconfirmed" })
  expect(f.requests).toEqual([list, create])
})

test("tracker mutations use the current plugin permission independently of a busy worktree", async () => {
  const started = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<WorktreeReply>()
  await using f = await fixture(
    () => Effect.succeed(saved),
    () => {
      started.resolve()
      return Effect.promise(() => finish.promise)
    },
  )
  const root = dirname(f.configFile)
  const ready = {
    _tag: "Ready",
    cwd: join(root, "checkout"),
    branch: "ticket",
    head: "abc",
  } as const
  await writeFile(f.configFile, JSON.stringify({ worktreeProjects: { [target.projectId]: root } }))
  const other = await f.load()
  const pending = f.worktree({
    _tag: "Acquire",
    plugin: target.plugin,
    projectId: target.projectId,
    chatId: "chat",
    agentId: "child",
    key: "ticket",
  })
  await started.promise
  try {
    await writeFile(f.configFile, "{}")
    expect(await other.send(create)).toEqual(saved)
    await writeFile(f.configFile, '{"plugins":{"demo":{"enabled":false}}}')
    expect(await other.send(create)).toEqual(denied)
    expect(f.requests).toEqual([create])
  } finally {
    finish.resolve(ready)
  }
  expect(await pending).toEqual(ready)
})
