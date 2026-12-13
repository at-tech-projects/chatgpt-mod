import { afterAll, beforeAll, expect, test } from "bun:test"

import {
  definePlugin,
  openTracker,
  PluginContext,
  type TrackerError,
  Trackers,
  TrackerSource,
  trackerSourceKey,
  TrackerTicket,
} from "@chatgpt-mod/sdk"
import { fakeTrackers, testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"
import type { Effect as Operation } from "effect/Effect"

const source = { kind: "sqlite" } as const
const input = { title: "First", body: "Notes", requestId: "r1" }
const connect = (
  service: Trackers["Service"],
  target: TrackerSource = source,
  project = "project",
  id = "demo",
) =>
  Effect.runSync(
    openTracker(project, target).pipe(
      Effect.provideService(Trackers, service),
      Effect.provideService(PluginContext, { id, name: "Demo", publish: () => Effect.void }),
    ),
  )

test("tracker source identity is case-insensitive within a GitHub repository", () => {
  const mixed = { kind: "github", repo: "Demo/Release_One" } as const
  expect(trackerSourceKey(mixed)).toBe("github/demo/release_one")
  expect(trackerSourceKey({ ...mixed, repo: "demo/release_one" })).toBe(trackerSourceKey(mixed))
  expect(trackerSourceKey({ ...mixed, repo: "other/Release_One" })).not.toBe(
    trackerSourceKey(mixed),
  )
  expect(trackerSourceKey({ kind: "sqlite" })).toBe("sqlite")
  expect(trackerSourceKey({ kind: "markdown" })).toBe("markdown")
  expect(mixed.repo).toBe("Demo/Release_One")
})

test("public schemas round-trip a stored preference and an optional GitHub ticket URL", () => {
  const preferences = Schema.fromJsonString(
    Schema.Struct({ source: TrackerSource, ticket: TrackerTicket }),
  )
  const value = {
    source: { kind: "github", repo: "owner/name" },
    ticket: {
      id: "4",
      title: "First",
      body: "",
      version: "v1",
      state: "open",
      url: "https://github.com/owner/name/issues/4",
    },
  } as const
  const json = Schema.encodeSync(preferences)(value)
  expect(Schema.decodeSync(preferences)(json)).toEqual(value)
  expect(Schema.is(TrackerSource)({ kind: "github", repo: "../other" })).toBe(false)
})

test("owners, projects and sources stay isolated after changing the selected repository", () => {
  const service = fakeTrackers()
  const github = { kind: "github" as const, repo: "owner/first" }
  const client = connect(service, github)
  github.repo = "owner/second"
  const create: Operation<TrackerTicket, TrackerError> = client.create(input)
  const created = Effect.runSync(create)
  const original = { ...github, repo: "owner/first" }
  expect(Effect.runSync(connect(service, original).list()).tickets).toEqual([created])
  for (const other of [
    connect(service),
    connect(service, { kind: "markdown" }),
    connect(service, github),
    connect(service, original, "other"),
    connect(service, original, "project", "other"),
  ]) {
    expect(Effect.runSync(other.list(null))).toEqual({ tickets: [], nextCursor: null })
  }
})

test("idempotent creates, paging and conditional updates survive a second client", () => {
  const service = fakeTrackers({ pageSize: 1 })
  const a = connect(service)
  const b = connect(service)
  const first = Effect.runSync(a.create(input))
  expect(Effect.runSync(b.create(input))).toEqual(first)
  expect(Effect.runSync(Effect.flip(a.create({ ...input, body: "changed" }))).code).toBe("Conflict")
  const second = Effect.runSync(b.create({ ...input, requestId: "r2" }))
  const page = Effect.runSync(a.list())
  expect(page.tickets).toEqual([first])
  expect(Effect.runSync(b.list(page.nextCursor))).toEqual({ tickets: [second], nextCursor: null })
  expect(Effect.runSync(Effect.flip(a.list("missing"))).code).toBe("InvalidRequest")
  const saved = Effect.runSync(a.update({ ...first, state: "closed" }))
  expect(saved.version).not.toBe(first.version)
  expect(saved.state).toBe("closed")
  expect(Effect.runSync(Effect.flip(b.update(first))).code).toBe("Conflict")
  expect(Effect.runSync(b.create(input))).toEqual(saved)
  expect(Effect.runSync(b.list()).tickets).toEqual([saved])
})

test("byIds rereads only necessary pages, preserves request order and skips missing IDs", () => {
  let calls = 0
  const service = fakeTrackers({
    pageSize: 1,
    failure: (): undefined => {
      calls += 1
    },
  })
  const client = connect(service)
  const first = Effect.runSync(client.create(input))
  const second = Effect.runSync(client.create({ ...input, requestId: "r2" }))
  Effect.runSync(client.create({ ...input, requestId: "r3" }))
  const ids = [second.id, first.id, second.id]
  const lookup: Operation<readonly TrackerTicket[], TrackerError> = client.byIds(ids)
  ids.length = 0
  expect(Effect.runSync(lookup)).toEqual([second, first])
  const fresh = Effect.runSync(connect(service).update({ ...second, state: "closed" }))
  calls = 0
  expect(Effect.runSync(client.byIds([]))).toEqual([])
  expect(Effect.runSync(Effect.flip(client.byIds([first.id, " "]))).code).toBe("InvalidRequest")
  expect(calls).toBe(0)
  expect(Effect.runSync(lookup)).toEqual([fresh, first])
  expect(calls).toBe(2)
  expect(Effect.runSync(client.byIds([first.id, "absent"]))).toEqual([first])
  expect(calls).toBe(5)
})

const ticket = { id: "1", title: "Work", body: "", version: "v1", state: "open" } as const

test("byIds traverses empty and overlapping pages, without returning partial data on error", () => {
  const updated = { ...ticket, version: "v2" }
  const other = { ...ticket, id: "2" }
  const pages = [
    { _tag: "Page", tickets: [ticket], nextCursor: "a" },
    { _tag: "Page", tickets: [], nextCursor: "b" },
    { _tag: "Page", tickets: [updated, other], nextCursor: "c" },
    { _tag: "Page", tickets: [ticket], nextCursor: "a" },
    { _tag: "Error", code: "PermissionDenied" },
  ]
  const client = connect(Trackers.fromHost(() => Effect.sync(() => pages.shift())))
  const lookup = client.byIds(["1", "2"])
  expect(Effect.runSync(lookup)).toEqual([updated, other])
  expect(Effect.runSync(Effect.flip(lookup)).code).toBe("PermissionDenied")
  expect(pages).toHaveLength(0)
})

test.each([
  { cycle: true, size: 0, expected: 3 },
  { cycle: false, size: 0, expected: 200 },
  { cycle: false, size: 100, expected: 100 },
])("byIds bounds cursor loops and volume even for empty pages #%#", ({ cycle, size, expected }) => {
  let calls = 0
  const service = Trackers.fromHost(() =>
    Effect.sync(() => {
      calls += 1
      if (calls > expected) throw new Error("Unbounded traversal")
      return {
        _tag: "Page",
        tickets: Array.from({ length: size }, (_, i) => ({ ...ticket, id: String(i) })),
        nextCursor: String(cycle ? calls % 2 : calls),
      }
    }),
  )
  expect(Effect.runSync(Effect.flip(connect(service).byIds(["missing"]))).code).toBe("Unavailable")
  expect(calls).toBe(expected)
})

test("the fake requires a usable page size", () => {
  for (const pageSize of [0, -1, 0.5, 101, Number.NaN]) {
    expect(() => fakeTrackers({ pageSize })).toThrow(RangeError)
  }
})

test("fake versions cannot update a namesake in another project, source or plugin", () => {
  const service = fakeTrackers()
  const original = Effect.runSync(connect(service).create(input))
  for (const other of [
    connect(service, source, "second"),
    connect(service, { kind: "markdown" }),
    connect(service, source, "project", "second"),
  ]) {
    const own = Effect.runSync(other.create({ ...input, title: "Keep" }))
    expect(Effect.runSync(Effect.flip(other.update(original))).code).toBe("Conflict")
    expect(Effect.runSync(other.byIds([own.id]))).toEqual([own])
  }
  const github = connect(service, { kind: "github", repo: "Owner/Notes" })
  const same = connect(service, { kind: "github", repo: "owner/notes" })
  expect(Effect.runSync(github.create(input))).toEqual(Effect.runSync(same.create(input)))
  expect(Effect.runSync(same.list()).tickets).toHaveLength(1)
})

test("the SDK rejects ambiguous pages and inconsistent mutation confirmations", () => {
  const github = { kind: "github", repo: "owner/name" } as const
  for (const tickets of [
    [ticket, { ...ticket, version: "v2" }],
    [{ ...ticket, url: "https://github.com/owner/other/issues/1" }],
    [{ ...ticket, url: "https://github.com/owner/name/issues/2" }],
    [{ ...ticket, body: "\uD800" }],
  ]) {
    const service = Trackers.fromHost(() =>
      Effect.succeed({ _tag: "Page", tickets, nextCursor: null }),
    )
    expect(Effect.runSync(Effect.flip(connect(service, github).list())).code).toBe("Unavailable")
  }
  const service = Trackers.fromHost(() => Effect.succeed({ _tag: "Saved", ticket }))
  const edit = connect(service).update({ ...ticket, body: "edited" })
  expect(Effect.runSync(Effect.flip(edit)).code).toBe("Unconfirmed")
})

test("validation precedes transport and faults never cause a local fallback", () => {
  let calls = 0
  const service = fakeTrackers({
    failure: () => {
      calls += 1
      return "PermissionDenied"
    },
  })
  const client = connect(service)
  const extra = { kind: "sqlite" as const, extra: "unexpected" }
  const invalid: Operation<
    TrackerTicket | { readonly tickets: readonly TrackerTicket[] },
    TrackerError
  >[] = [
    connect(service, extra).list(),
    connect(service, source, "").list(),
    client.list(""),
    client.create({ ...input, requestId: " " }),
    client.create({ ...input, title: "\uD800" }),
    client.update({ ...ticket, body: "\uDFFF" }),
    connect(service, { kind: "github", repo: "owner/name" }).update({
      ...ticket,
      url: "https://github.com/owner/other/issues/1",
    }),
    connect(service, source, "\uD800").list(),
    client.create({ ...input, body: "b".repeat(65_537) }),
  ]
  for (const operation of invalid) {
    expect(Effect.runSync(Effect.flip(operation)).code).toBe("InvalidRequest")
  }
  expect(calls).toBe(0)
  expect(Effect.runSync(Effect.flip(client.create(input))).code).toBe("PermissionDenied")
  expect(calls).toBe(1)
})

beforeAll(() => {
  GlobalRegistrator.register()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("testCore publishes the fake during plugin setup and accepts a shared service", async () => {
  const first = testCore()
  const clients: ReturnType<typeof connect>[] = []
  const plugin = definePlugin({
    id: "demo",
    config: Schema.Struct({}),
    inject: [Trackers],
    setup: () =>
      Effect.gen(function* () {
        clients.push(yield* openTracker("project", source))
      }),
  })
  const firstRun = await first.start(plugin)
  await firstRun.close()
  const secondRun = await testCore({ trackers: first.trackers }).start(plugin)
  await secondRun.close()
  const [a, b] = clients
  if (a === undefined || b === undefined) throw new Error("Missing tracker client")
  const created = Effect.runSync(a.create(input))
  expect(Effect.runSync(b.list()).tickets).toEqual([created])
})
