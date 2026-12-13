import { expect, test } from "bun:test"

import { type AppServer, AppServerError, type WorkflowChange } from "@chatgpt-mod/sdk"
import { Effect, Exit, Scope } from "effect"

import { makeSessionWorkflow } from "../../src/sessions/workflow.ts"

const goal = {
  threadId: "A",
  objective: "Spec",
  status: "paused" as const,
  tokenBudget: 10,
  tokensUsed: 1,
  timeUsedSeconds: 2,
  createdAt: 1,
  updatedAt: 2,
}
const item = {
  id: "q",
  clientUserMessageId: "m",
  input: [{ type: "text", text: "hello", text_elements: [] }],
}
const fixture = (answers: Record<string, unknown> = {}) => {
  const calls: Array<{ method: string; params: unknown }> = []
  const listeners = new Map<string, (data: unknown) => void>()
  const server: AppServer["Service"] = {
    request: (method, params) => {
      calls.push({ method, params })
      return Object.hasOwn(answers, method)
        ? Effect.succeed(answers[method])
        : Effect.fail(new AppServerError({ method, message: "unsupported" }))
    },
    notifications: (method, listener) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          listeners.set(method, listener)
        }),
        () =>
          Effect.sync(() => {
            listeners.delete(method)
          }),
      ),
    interceptRequests: () => Effect.succeed({ _tag: "Unsupported", reason: "unused" }),
  }
  return { calls, listeners, chat: makeSessionWorkflow(server).forChat("A") }
}

test("goals retain their owner, budget and automatic origin", async () => {
  const { chat, calls } = fixture({
    "thread/goal/set": { goal },
    "thread/goal/get": { goal: { ...goal, threadId: "B" } },
    "thread/goal/clear": { cleared: true },
  })
  expect(await Effect.runPromise(chat.goal.change({ status: "paused", tokenBudget: 10 }))).toEqual(
    goal,
  )
  expect(calls[0]?.params).toEqual({
    threadId: "A",
    origin: "automatic",
    status: "paused",
    tokenBudget: 10,
  })
  expect((await Effect.runPromise(Effect.flip(chat.goal.read()))).reason).toBe("incompatible")
  expect(await Effect.runPromise(chat.goal.clear())).toBe(true)
  expect(calls[2]?.params).toEqual({ threadId: "A", origin: "automatic" })
  expect((await Effect.runPromise(Effect.flip(chat.goal.change({ tokenBudget: -5 })))).reason).toBe(
    "invalid",
  )
  expect(calls).toHaveLength(3)
})

test("queue actions preserve submission identity, pagination and explicit turn id", async () => {
  const { chat, calls } = fixture({
    "thread/queue/add": { queuedSubmission: item },
    "thread/queue/list": { data: [item], nextCursor: "2" },
    "thread/queue/update": { queuedSubmission: item },
    "thread/queue/reorder": {},
    "thread/queue/delete": { deleted: true },
    "thread/queue/start": { turn: { id: "turn" } },
  })
  const prompt = await Effect.runPromise(chat.queue.add("hello", "m"))
  expect(calls[0]?.params).toEqual({ threadId: "A", clientUserMessageId: "m", input: item.input })
  expect(await Effect.runPromise(chat.queue.list("1"))).toEqual({
    items: [prompt],
    nextCursor: "2",
  })
  expect(await Effect.runPromise(chat.queue.edit(prompt, "hello"))).toEqual(prompt)
  await Effect.runPromise(chat.queue.reorder(["q", "other"]))
  expect(await Effect.runPromise(chat.queue.remove("other"))).toBe(true)
  expect(await Effect.runPromise(chat.queue.start("q"))).toBe("turn")
  expect(calls.at(-1)?.params).toEqual({ threadId: "A", queuedSubmissionId: "q" })
})

test("a rich queued item, duplicate id or unsupported build cannot silently lose work", async () => {
  const { chat, calls } = fixture({
    "thread/queue/list": {
      data: [{ ...item, input: [...item.input, { type: "image" }] }],
      nextCursor: null,
    },
  })
  const [rich] = (await Effect.runPromise(chat.queue.list())).items
  if (rich === undefined) throw new Error("Missing test item")
  expect((await Effect.runPromise(Effect.flip(chat.queue.edit(rich, "oops")))).reason).toBe(
    "invalid",
  )
  expect((await Effect.runPromise(Effect.flip(chat.queue.reorder(["q", "q"])))).reason).toBe(
    "invalid",
  )
  expect(calls).toHaveLength(1)
  expect((await Effect.runPromise(Effect.flip(chat.queue.start("q")))).reason).toBe("unavailable")
  expect(calls).toHaveLength(2)
})

test("prepare a plan without sending it and review the exact requested commit", async () => {
  const { chat, calls } = fixture({
    "thread/prepareApprovedPlan": { prompt: "draft" },
    "review/start": { reviewThreadId: "A", turn: { id: "review" } },
  })
  expect(await Effect.runPromise(chat.preparePlan("plan"))).toBe("draft")
  expect(await Effect.runPromise(chat.review({ type: "commit", sha: "abc" }))).toEqual({
    chatId: "A",
    rootTurnId: "review",
  })
  expect(calls).toEqual([
    { method: "thread/prepareApprovedPlan", params: { threadId: "A", markdown: "plan" } },
    {
      method: "review/start",
      params: { threadId: "A", target: { type: "commit", sha: "abc", title: null } },
    },
  ])
})

test("review rejects a missing target and never follows a receipt from a different conversation", async () => {
  const { chat, calls } = fixture({
    "review/start": { reviewThreadId: "B", turn: { id: "foreign" } },
  })
  expect(
    (await Effect.runPromise(Effect.flip(chat.review({ type: "baseBranch", branch: "  " }))))
      .reason,
  ).toBe("invalid")
  expect(calls).toHaveLength(0)
  expect(
    (await Effect.runPromise(Effect.flip(chat.review({ type: "uncommittedChanges" })))).reason,
  ).toBe("incompatible")
  expect(calls).toHaveLength(1)
})

test("workflow observers reject crossed chats and dispose every subscription", async () => {
  const { chat, listeners } = fixture()
  const scope = Scope.makeUnsafe()
  const events: WorkflowChange[] = []
  await Effect.runPromise(
    Scope.provide(
      chat.watch((event) => {
        events.push(event)
      }),
      scope,
    ),
  )
  listeners.get("thread/goal/updated")?.({ threadId: "B", goal })
  listeners.get("thread/goal/updated")?.({ threadId: "A", goal: { ...goal, threadId: "B" } })
  listeners.get("thread/goal/updated")?.({ threadId: "A", goal })
  listeners.get("thread/queue/changed")?.({ threadId: "B" })
  listeners.get("thread/queue/changed")?.({ threadId: "A" })
  listeners.get("thread/goal/cleared")?.({ threadId: "A" })
  expect(events).toEqual([
    { kind: "goal", value: goal },
    { kind: "queue" },
    { kind: "goal", value: null },
  ])
  await Effect.runPromise(Scope.close(scope, Exit.void))
  expect(listeners.size).toBe(0)
})
