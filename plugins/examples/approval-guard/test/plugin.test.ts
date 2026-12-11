import { afterAll, beforeAll, expect, test } from "bun:test"

import { plugin } from "@chatgpt-mod/plugin-example-approval-guard"
import type { ApprovalRequest } from "@chatgpt-mod/sdk"
import { testCore } from "@chatgpt-mod/sdk/testing"
import { GlobalRegistrator } from "@happy-dom/global-registrator"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const command = (line: string): ApprovalRequest => ({
  id: line,
  kind: "command",
  chatId: "c1",
  turnId: "t1",
  origin: "user",
  active: true,
  reason: null,
  summary: line,
  command: line,
  commandLine: `powershell -Command '${line}'`,
  cwd: "C:/work",
})

test("safe commands are approved, denied ones refused, the rest left to Codex", async () => {
  const core = testCore()
  const { close } = await core.start(plugin)
  const outcome = async (line: string) => (await core.requestApproval(command(line))).outcome
  expect(await outcome("echo chatgpt-mod")).toBe("allow")
  expect(await outcome("git status")).toBe("allow")
  expect(await outcome("echo a > out.txt")).toBe("ask")
  expect(await outcome("npm install")).toBe("ask")
  expect(await outcome("Remove-Item build -Recurse")).toBe("deny")
  expect(core.approvals.log.get()[0]).toMatchObject({
    decidedBy: "example-approval-guard",
    outcome: "deny",
    note: "commande de la liste des refus",
  })
  await close()
})

test("the lists come from the plugin's settings", async () => {
  const core = testCore()
  core.stored.set("example-approval-guard/denied", JSON.stringify("echo chatgpt-mod"))
  const { close } = await core.start(plugin)
  expect((await core.requestApproval(command("echo chatgpt-mod"))).outcome).toBe("deny")
  core.approvals.setAutoApprove(false)
  const muted = await core.requestApproval(command("git status"))
  expect([muted.outcome, muted.note]).toEqual(["ask", "auto-approval disabled"])
  await close()
})
