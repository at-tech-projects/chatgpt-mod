import { expect, test } from "bun:test"

import { AppServerError, type SessionThread } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { makeSessions } from "../../src/sessions/host.ts"

const agent = (id: string, parentThreadId: string | null): SessionThread => ({
  id,
  parentThreadId,
  sessionId: `session-${id}`,
  forkedFromId: null,
  agentRole: null,
  agentNickname: null,
  ephemeral: false,
  historyMode: "paginated",
  name: null,
  preview: "",
  cwd: "C:/sample",
  updatedAt: 1,
  model: null,
  reasoningEffort: null,
  status: { type: "idle" },
  turns: [],
})

const fixture = (data: readonly SessionThread[], parents: readonly SessionThread[] = []) => {
  const page = { data, nextCursor: "next", backwardsCursor: "previous" }
  const calls: unknown[] = []
  let reads = 0
  const sessions = makeSessions({
    request: (method, params) => {
      calls.push([method, params])
      if (method === "thread/list") return Effect.succeed(page)
      const thread = parents[reads++]
      return method === "thread/read" && thread !== undefined
        ? Effect.succeed({ thread })
        : Effect.fail(new AppServerError({ method, message: "missing" }))
    },
    notifications: () => Effect.void,
    interceptRequests: () => Effect.die("unexpected interception"),
  })
  return { sessions, page, calls }
}

const sourceKinds = [
  "subAgent",
  "subAgentReview",
  "subAgentCompact",
  "subAgentThreadSpawn",
  "subAgentOther",
]

test("children require a direct parent and exclude forks regardless of session id", () => {
  const child = agent("B", "A")
  const fork = { ...agent("F", null), forkedFromId: "A", sessionId: "session-A" }
  const { sessions, calls, page } = fixture([child])
  expect(Effect.runSync(sessions.children("A", { cursor: "p" }))).toEqual(page)
  expect(calls).toEqual([["thread/list", { parentThreadId: "A", cursor: "p", sourceKinds }]])
  for (const unrelated of [
    fork,
    { ...fork, parentThreadId: "A" },
    agent("C", null),
    agent("D", "B"),
  ]) {
    const bad = fixture([child, unrelated])
    expect(Effect.runSync(Effect.flip(bad.sessions.children("A"))).reason).toBe("incompatible")
  }
})

test("descendants use the page and read each missing parent once per execution", () => {
  const parent = agent("B", "A")
  const data = [agent("D", "C"), agent("E", "C"), parent]
  const { sessions, page, calls } = fixture(data, [agent("C", "B"), agent("C", null)])
  const options = { cursor: "after", limit: 3, archived: true }
  const action = sessions.descendants("A", options)
  expect(Effect.runSync(action)).toEqual(page)
  expect(calls).toEqual([
    ["thread/list", { ...options, ancestorThreadId: "A", sourceKinds }],
    ["thread/read", { threadId: "C" }],
  ])
  expect(Effect.runSync(Effect.flip(action)).reason).toBe("incompatible")
  expect(calls).toHaveLength(4)
})

test("one unrelated, cyclic or forked entry invalidates the entire page", () => {
  const child = agent("B", "A")
  for (const invalid of [
    [agent("A", "B")],
    [agent("C", "C")],
    [agent("C", "D"), agent("D", "C")],
    [{ ...agent("C", null), sessionId: "session-A", attachedToThreadId: "A" }],
    [{ ...agent("C", "A"), forkedFromId: "B" }],
    [agent("C", "A"), agent("C", "B")],
  ]) {
    const { sessions, calls } = fixture([child, ...invalid])
    expect(Effect.runSync(Effect.flip(sessions.descendants("A"))).reason).toBe("incompatible")
    expect(calls).toHaveLength(1)
  }
})

test("an off-page parent must match its requested id and lead to the ancestor", () => {
  for (const parent of [
    agent("wrong", "A"),
    agent("B", null),
    agent("B", "C"),
    { ...agent("B", "A"), forkedFromId: "other" },
  ]) {
    const { sessions } = fixture([agent("C", "B")], [parent])
    expect(Effect.runSync(Effect.flip(sessions.descendants("A"))).reason).toBe("incompatible")
  }
  const { sessions } = fixture([agent("C", "B")])
  expect(Effect.runSync(Effect.flip(sessions.descendants("A"))).reason).toBe("unavailable")
})

test("the parent read budget is shared by the page, even across disjoint paths", () => {
  const parents = Array.from({ length: 65 }, (_, i) => agent(String(i), "A"))
  const { sessions, calls } = fixture(
    parents.map(({ id }) => agent("child-" + id, id)),
    parents,
  )
  expect(Effect.runSync(Effect.flip(sessions.descendants("A"))).reason).toBe("incompatible")
  expect(calls).toHaveLength(65)
})

test("the ancestor and filters are validated before any request", () => {
  const { sessions, calls } = fixture([])
  const ambiguous = { cursor: "after", parentThreadId: "B" }
  for (const query of [sessions.descendants(" "), sessions.descendants("A", ambiguous)]) {
    expect(Effect.runSync(Effect.flip(query)).reason).toBe("invalid")
  }
  expect(calls).toHaveLength(0)
})
