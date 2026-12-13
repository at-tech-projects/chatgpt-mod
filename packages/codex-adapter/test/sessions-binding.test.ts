import { expect, test } from "bun:test"

import { AppServerError, SessionError, type SessionThread } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { makeSessions } from "../src/sessions/host.ts"
import { child, thread } from "./session-threads.ts"

const cwd = "C:\\trees\\work one"
const idle = { ...child, status: thread.status, canAcceptDirectInput: true }
const bound = { ...idle, cwd }
const read = ["thread/read", { threadId: idle.id }]
const update = ["thread/settings/update", { threadId: idle.id, cwd }]

const fixture = (reads: readonly SessionThread[], receipt: unknown = {}) => {
  const calls: unknown[] = []
  let index = 0
  const sessions = makeSessions({
    request: (method, params) => {
      calls.push([method, params])
      if (method === "thread/read")
        return Effect.succeed({ thread: reads[index++] ?? reads.at(-1) })
      if (method !== "thread/settings/update") return Effect.die("Unexpected method " + method)
      return receipt instanceof AppServerError ? Effect.fail(receipt) : Effect.succeed(receipt)
    },
    notifications: () => Effect.void,
    interceptRequests: () => Effect.die("Unexpected interceptor"),
  })
  if (!sessions.bindWorktree) throw new Error("Missing worktree binding")
  return { calls, bind: sessions.bindWorktree }
}

test("binding retries stale reads only and sends no turn, resume or other setting", async () => {
  const { calls, bind } = fixture([idle, idle, bound])
  const action = bind(idle.id, cwd)
  expect(calls).toEqual([])
  await Effect.runPromise(action)
  expect(calls).toEqual([read, update, read, read])
  await Effect.runPromise(action)
  expect(calls).toEqual([read, update, read, read, read])
})

test("invalid paths and ids never leave the adapter", () => {
  const { calls, bind } = fixture([idle])
  for (const path of [
    "",
    "  ",
    "relative",
    "C:agent",
    "C:/../a",
    "/a/./b",
    "\\\\host\\x",
    "/x\0",
  ]) {
    expect(Effect.runSync(Effect.flip(bind(idle.id, path))).reason).toBe("invalid")
  }
  for (const id of ["", " B", "B\n"]) {
    expect(Effect.runSync(Effect.flip(bind(id, cwd))).reason).toBe("invalid")
  }
  expect(calls).toEqual([])
})

test("root, fork, attachment, ambiguous identity and unavailable children never get an update", () => {
  for (const candidate of [
    { ...idle, parentThreadId: null },
    { ...idle, parentThreadId: idle.id },
    { ...idle, forkedFromId: "A" },
    { ...idle, attachedToThreadId: "A" },
    { ...idle, id: "other" },
    { ...idle, canAcceptDirectInput: false },
    { ...idle, canAcceptDirectInput: null },
    { ...idle, status: child.status },
    { ...idle, status: { type: "notLoaded" } },
  ] as const) {
    const { calls, bind } = fixture([candidate])
    expect(Effect.runSync(Effect.flip(bind(idle.id, cwd)))).toBeInstanceOf(SessionError)
    expect(calls).toEqual([read])
  }
})

test.each([
  { id: "other" },
  { sessionId: "replaced" },
  { parentThreadId: "other" },
  { status: child.status },
  { canAcceptDirectInput: false },
  { cwd: "C:\\elsewhere" },
])("binding fails immediately on a competing change %j", async (change) => {
  const { calls, bind } = fixture([idle, { ...bound, ...change }, bound])
  expect((await Effect.runPromise(Effect.flip(bind(idle.id, cwd)))).reason).toBe("incompatible")
  expect(calls).toEqual([read, update, read])
})

test("a failed or malformed update is never replayed", () => {
  for (const receipt of [
    new AppServerError({ method: "thread/settings/update", message: "lost reply" }),
    null,
    { changed: true },
  ]) {
    const { calls, bind } = fixture([idle, bound], receipt)
    expect(Effect.runSync(Effect.flip(bind(idle.id, cwd)))).toBeInstanceOf(SessionError)
    expect(calls).toEqual([read, update])
  }
})

test("an acknowledged update that never takes effect remains unconfirmed", async () => {
  const { calls, bind } = fixture([idle])
  const error = await Effect.runPromise(Effect.flip(bind(idle.id, cwd)))
  expect(error.reason).toBe("unavailable")
  expect(calls.slice(0, 3)).toEqual([read, update, read])
  expect(calls.slice(3)).toEqual(Array.from({ length: calls.length - 3 }, () => read))
})
