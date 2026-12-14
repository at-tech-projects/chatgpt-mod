import { expect, test } from "bun:test"

import { createdChild } from "@chatgpt-mod/shared"

const request = { kind: "request" }
const isRequest = ({ kind }: { readonly kind: string }) => kind === "request"
const spawn = {
  kind: "agent-call",
  tool: "spawnAgent",
  status: "completed",
  senderThreadId: "parent",
  receiverThreadIds: ["child"],
}

test("commentary can surround the request and its single completed creation call", () => {
  const items = [
    { kind: "reasoning" },
    request,
    { kind: "agent-message" },
    spawn,
    { kind: "agent-activity" },
  ]
  expect(createdChild(items, "parent", isRequest)).toBe("child")
})

test.each([
  ["missing request", [spawn]],
  ["unrecognized request", [{ kind: "other-request" }, spawn]],
  ["missing call", [request, { kind: "agent-message" }]],
  ["call before request", [spawn, request]],
  ["second call", [request, spawn, spawn]],
  ["unrelated action", [request, spawn, { kind: "other-action" }]],
  ["other tool", [request, { ...spawn, tool: "otherTool" }]],
  ["failed call", [request, { ...spawn, status: "failed" }]],
  ["foreign sender", [request, { ...spawn, senderThreadId: "other" }]],
  [
    "missing recipient field",
    [
      request,
      { kind: "agent-call", tool: "spawnAgent", status: "completed", senderThreadId: "parent" },
    ],
  ],
  ["no recipient", [request, { ...spawn, receiverThreadIds: [] }]],
  ["empty recipient", [request, { ...spawn, receiverThreadIds: [""] }]],
  ["parent as recipient", [request, { ...spawn, receiverThreadIds: ["parent"] }]],
  ["multiple recipients", [request, { ...spawn, receiverThreadIds: ["child", "other"] }]],
  ["repeated recipient", [request, { ...spawn, receiverThreadIds: ["child", "child"] }]],
] as const)("creation proof rejects %s", (_reason, items) => {
  expect(createdChild(items, "parent", isRequest)).toBeNull()
})

test("a request known to the caller lets the single creation call stand alone", () => {
  expect(createdChild([{ kind: "reasoning" }, spawn], "parent", isRequest, true)).toBe("child")
  expect(createdChild([request, spawn], "parent", isRequest, true)).toBe("child")
  for (const items of [
    [{ kind: "user-message" }, spawn],
    [spawn, spawn],
    [spawn, request],
    [{ ...spawn, receiverThreadIds: ["parent"] }],
    [],
  ])
    expect(createdChild(items, "parent", isRequest, true)).toBeNull()
})
