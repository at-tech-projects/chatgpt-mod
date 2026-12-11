import { afterAll, beforeAll, expect, test } from "bun:test"

import {
  Approval,
  type ApprovalDecision,
  type ApprovalRequest,
  Approvals,
  definePlugin,
  onApproval,
} from "@chatgpt-mod/sdk"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Schema } from "effect"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const request: ApprovalRequest = {
  id: "1",
  kind: "file-change",
  chatId: "c",
  turnId: "t",
  origin: "user",
  active: true,
  reason: null,
  summary: "a.ts",
  files: ["a.ts"],
  grantRoot: null,
}

const voter = (id: string, answer: () => ApprovalDecision | Promise<ApprovalDecision>) =>
  definePlugin({
    id,
    inject: [Approvals],
    config: Schema.Struct({}),
    setup: () => onApproval(answer),
  })

const outcome = async (
  ...answers: ReadonlyArray<() => ApprovalDecision | Promise<ApprovalDecision>>
) => {
  const core = testCore({ approvalTimeout: 30 })
  const { close } = await core.start(...answers.map((answer, index) => voter(`p${index}`, answer)))
  const record = await core.requestApproval(request)
  await close()
  return [record.outcome, record.decidedBy]
}

const say = (decision: ApprovalDecision) => () => decision
const late = () => Effect.runPromise(Effect.sleep("200 millis").pipe(Effect.as(Approval.deny())))
const failing = () => Promise.reject(new Error("boom"))

test("the most restrictive answer wins, whatever the plugin order", async () => {
  const { allow, allowForSession, ask, cancel, deny } = Approval
  expect(await outcome(say(allow()), say(deny()))).toEqual(["deny", "p1"])
  expect(await outcome(say(cancel()), say(deny()))).toEqual(["cancel", "p0"])
  expect(await outcome(say(allowForSession()), say(allow()))).toEqual(["allow", "p1"])
  expect(await outcome(say(ask()), say(allowForSession()))).toEqual(["allow-session", "p1"])
  expect(await outcome(say(ask()))).toEqual(["ask", null])
})

test("a handler that fails or misses the delay counts as ask", async () => {
  expect(await outcome(late, say(Approval.allow()))).toEqual(["allow", "p1"])
  expect(await outcome(failing, say(Approval.allow()))).toEqual(["allow", "p1"])
})

test("cancel is a denial for permission requests, which Codex cannot cancel", async () => {
  const core = testCore()
  const { close } = await core.start(voter("p", () => Approval.cancel("no network")))
  const record = await core.requestApproval({
    ...request,
    kind: "permissions",
    network: true,
    read: [],
    write: [],
  })
  expect([record.outcome, record.note]).toEqual(["deny", "no network"])
  expect(core.approvals.log.get()).toHaveLength(1)
  await close()
})
