import { afterAll, afterEach, expect, test } from "bun:test"

import type { SessionEvent } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

import { specification } from "../turns.ts"

GlobalRegistrator.register()
const { createCodexSimulator } = await import("@chatgpt-mod/sdk/testing")
const { openTracker, PluginContext, Storage, Trackers } = await import("@chatgpt-mod/sdk")
const { open } = await import("../orchestrator-driver.ts")

afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const high = (threadId: string): SessionEvent => {
  const counts = {
    totalTokens: 75,
    inputTokens: 75,
    outputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteInputTokens: 0,
    reasoningOutputTokens: 0,
  }
  return {
    kind: "token-usage",
    threadId,
    turnId: "high",
    modelContextWindow: 100,
    last: counts,
    total: counts,
  }
}

test.each(["missing", "changed", "superseded", "revoked"] as const)(
  "a %s checkpoint or protection blocks compaction after the write",
  async (fault) => {
    let entry: { json: string; version: number; revision: number } | null = null
    const writes: string[] = []
    const storage = Storage.fromHost((request) =>
      Effect.sync(() => {
        if (request._tag === "Read") {
          return { _tag: "Read", entry: request.key === "context-checkpoint" ? entry : null }
        }
        if (request._tag !== "CompareAndSet" || request.key !== "context-checkpoint")
          return { _tag: "Error", code: "Unavailable" }
        writes.push(request.chatId ?? "")
        if (fault === "revoked") sim.server.revoke(request.chatId ?? "")
        if (fault !== "missing") {
          entry = {
            version: request.version,
            revision: fault === "superseded" ? 2 : 1,
            json: fault === "changed" ? request.json.replace("high", "another") : request.json,
          }
        }
        return { _tag: "Written", revision: 1 }
      }),
    )
    const sim = createCodexSimulator({ storage, allowProtectedSession: true, allowWorktrees: true })
    const ui = await open(sim)
    try {
      const parent = await ui.protect()
      await ui.emit(high(parent))
      expect(writes).toEqual([parent])
      expect(sim.server.compactions).toEqual([])
      expect(sim.server.turns).toEqual([])
    } finally {
      await ui.close()
    }
  },
)

test("confirmation recovers the missed child result once and it survives a restart", async () => {
  const sim = createCodexSimulator({ allowProtectedSession: true, allowWorktrees: true })
  const ui = await open(sim)
  const answer = "Conserver les annotations du document."
  let parent: string
  try {
    const tracker = Effect.runSync(
      openTracker("project", { kind: "sqlite" }).pipe(
        Effect.provideService(Trackers, ui.core.trackers),
        Effect.provideService(PluginContext, {
          id: "orchestrator",
          name: "Orchestrator",
          publish: () => Effect.void,
        }),
      ),
    )
    await Effect.runPromise(
      tracker.create({ title: "Synchroniser le document", body: "", requestId: "ticket" }),
    )
    parent = await ui.protect()
    await ui.press("Lancer")
    const [job] = sim.server.turns
    if (!job) throw new Error("Missing simulated child")
    await ui.emit(high(job.threadId))
    await ui.emit(high(parent))
    expect(sim.server.compactions).toEqual([parent])
    // Finish on the fake server without notifying the plugin.
    const result = sim.server.finish(job.threadId, specification(answer))
    const done = { kind: "compacted", threadId: parent, turnId: "native" } as const
    await ui.emit({ ...done, threadId: job.threadId })
    expect(ui.panel().textContent).not.toContain(answer)
    await ui.emit(done)
    expect(ui.find("Relire la spécification")).toBeDefined()
    await ui.emit(done)
    await ui.emit(result)
    expect(sim.server.turns).toHaveLength(1)
    expect(ui.core.composer.draft.get()).toBe("Brouillon intact")
  } finally {
    await ui.close()
  }
  const next = await open(sim, parent)
  try {
    expect(next.find("Relire la spécification")).toBeDefined()
    await next.press("Valider")
    const [job] = sim.server.turns
    if (!job) throw new Error("Missing simulated child")
    await next.destroy(job.threadId)
    expect(sim.server.turns).toHaveLength(2)
    expect(sim.server.turns[1]?.text).toContain(answer)
    expect(sim.server.thread(parent).turns).toEqual([])
  } finally {
    await next.close()
  }
})
