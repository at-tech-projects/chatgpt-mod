import { expect, test } from "bun:test"

import { createCodexSimulator } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { client } from "./client.ts"

const failed = <A>(effect: Effect.Effect<A, string>) => Effect.flip(effect).pipe(Effect.orDie)

// One attempt leaves files and its copy is released with a save, like a failed attempt.
const savedAttempt = (sim: ReturnType<typeof createCodexSimulator>) =>
  client(sim.trees.service.execute).run((trees) =>
    Effect.gen(function* () {
      const first = yield* trees.acquire("one", "142")
      sim.trees.write("one", "src/quote.js", "export const quote = 1\n")
      sim.trees.write("one", ".env", "TOKEN=secret\n")
      const saved = yield* trees.shelve("one", "142")
      if (saved === null) return yield* Effect.fail("Missing save")
      return { first, saved }
    }),
  )

test("a restore brings the saved files into the new copy without any action of its agent", async () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const { first, saved } = await savedAttempt(sim)
  sim.trees.ignoredFiles("one", false)
  const { run } = client(sim.trees.service.execute)
  // The first lease is released by its owner. A new agent restores the save.
  await release(sim, "one")
  const result = await run((trees) =>
    Effect.gen(function* () {
      expect([...(yield* trees.features)].toSorted()).toEqual([
        "checkpoint",
        "park-ignored",
        "restore",
        "saved-changes",
      ])
      const tree = yield* trees.acquire("two", "142", { restore: saved.revision })
      const ready = yield* trees.preflight("two", "142")
      return { tree, ready }
    }),
  )
  expect(sim.trees.files("two")).toEqual({ "src/quote.js": "export const quote = 1\n" })
  expect(result.tree.restored).toMatchObject({
    saved: saved.revision,
    from: first.head,
    merged: false,
    paths: ["src/quote.js"],
    skipped: [".env"],
    skippedTotal: 1,
  })
  expect(result.tree.base).toBe(result.tree.head)
  expect(result.tree.origin).toBe(first.head)
  expect(result.ready).toMatchObject({ base: result.tree.head, origin: first.head })
  expect(sim.trees.contents(saved.revision)[".env"]).toBe("TOKEN=secret\n")
})

const release = (sim: ReturnType<typeof createCodexSimulator>, agentId: string) =>
  Effect.runPromise(sim.trees.service.execute({ _tag: "Release", ...target, agentId, key: "142" }))
const target = { plugin: "pilot", projectId: "project", chatId: "parent" } as const

test("without the capability a restore fails locally and claims nothing", async () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const { saved } = await savedAttempt(sim)
  await release(sim, "one")
  sim.trees.capabilities({ restore: false })
  const before = sim.trees.acquisitions.length
  const { run } = client(sim.trees.service.execute)
  const outcome = await run((trees) =>
    Effect.gen(function* () {
      const error = yield* failed(trees.acquire("two", "142", { restore: saved.revision }))
      return { error, owner: yield* trees.owner("142") }
    }),
  )
  expect(outcome).toEqual({ error: "Worktree · Unsupported", owner: undefined })
  expect(sim.trees.acquisitions).toHaveLength(before)
  sim.trees.legacyHost()
  const features = await run((trees) => trees.features)
  expect(features.size).toBe(0)
})

test("an overlapping branch answers Diverged and the inspection says conflict", async () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const { saved } = await savedAttempt(sim)
  await release(sim, "one")
  sim.trees.divergeBranch("142", ["src/quote.js"])
  const { run } = client(sim.trees.service.execute)
  const outcome = await run((trees) =>
    Effect.gen(function* () {
      const view = yield* trees.inspectSaved("142", saved.revision)
      const error = yield* failed(trees.acquire("two", "142", { restore: saved.revision }))
      return { applies: view.applies, error, files: view.files.map(({ path }) => path) }
    }),
  )
  expect(outcome).toEqual({
    applies: "conflict",
    error: "Worktree · Diverged",
    files: [".env", "src/quote.js"],
  })
})

test("a checkpoint keeps the files in place and moves the base of later commits", async () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const { run } = client(sim.trees.service.execute)
  const result = await run((trees) =>
    Effect.gen(function* () {
      const first = yield* trees.acquire("one", "142")
      sim.trees.write("one", "src/quote.js", "draft\n")
      sim.trees.write("one", ".env", "TOKEN=secret\n")
      const done = yield* trees.checkpoint("one", "142")
      const ready = yield* trees.preflight("one", "142")
      const again = yield* trees.checkpoint("one", "142")
      return { first, done, ready, again }
    }),
  )
  expect(sim.trees.files("one")).toEqual({ "src/quote.js": "draft\n" })
  expect(result.done?.skipped).toEqual([".env"])
  expect(result.ready.head).toBe(result.done?.head ?? "")
  expect(result.ready.base).toBe(result.ready.head)
  expect(result.ready.origin).toBe(result.first.head)
  expect(result.again).toBeNull()
})

test("ignored files are parked, then the copy can be saved and released", async () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const { run } = client(sim.trees.service.execute)
  const result = await run((trees) =>
    Effect.gen(function* () {
      yield* trees.acquire("one", "142")
      sim.trees.write("one", "notes.md", "draft\n")
      sim.trees.ignoredFiles("one")
      const refused = yield* failed(trees.shelve("one", "142"))
      const parked = yield* trees.parkIgnored("one", "142")
      const saved = yield* trees.shelve("one", "142")
      return { refused, parked, saved, none: yield* trees.parkIgnored("one", "142") }
    }),
  )
  expect(result.refused).toBe("Worktree · Dirty")
  expect(result.parked).toEqual({
    path: "/virtual/ignored/one-1",
    entries: ["node_modules/"],
    total: 1,
  })
  expect(result.saved?.paths).toEqual(["notes.md"])
  expect(result.none).toBeNull()
  expect(await release(sim, "one")).toEqual({ _tag: "Released" })
})

test("a lost shelve reply is recovered by the listing and the repeated request", async () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const { run } = client(sim.trees.service.execute)
  const result = await run((trees) =>
    Effect.gen(function* () {
      yield* trees.acquire("one", "142")
      sim.trees.write("one", "notes.md", "draft\n")
      sim.trees.loseNextReply("Shelve")
      const lost = yield* failed(trees.shelve("one", "142"))
      const listed = yield* trees.savedChanges("142")
      const repeated = yield* trees.shelve("one", "142")
      yield* trees.dropSaved("142", listed[0]?.revision ?? "")
      return { lost, listed, repeated, after: yield* trees.savedChanges("142") }
    }),
  )
  expect(result.lost).toBe("Worktree · Unconfirmed")
  expect(result.listed).toHaveLength(1)
  expect(result.repeated).toEqual(result.listed[0] ?? null)
  expect(result.after).toEqual([])
  expect(sim.trees.dropped).toEqual([result.repeated?.revision ?? ""])
})

test("assembling the service and a plain acquire never ask the host for its capabilities", async () => {
  const sim = createCodexSimulator({ allowWorktrees: true })
  const tags: string[] = []
  const { run } = client((request) => {
    // A host that does its work when called, before the effect runs.
    tags.push(request._tag)
    return sim.trees.service.execute(request)
  })
  await run((trees) => trees.acquire("one", "142"))
  expect(tags).toEqual(["Acquire"])
  await run((trees) => trees.features)
  expect(tags).toEqual(["Acquire", "Capabilities"])
})

