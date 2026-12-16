import { expect, test } from "bun:test"

import { collectFeedback } from "../src/review.ts"

const dashboard = (failure?: string) => {
  const events: string[] = []
  const browser = {
    bind: (name: string) => {
      events.push("bind " + name)
      return Promise.resolve({ endpoint: "local" })
    },
    unbind: () => {
      events.push("unbind")
      return Promise.resolve()
    },
  }
  const command = (...args: string[]) => {
    events.push(args.join(" "))
    if (failure !== undefined && args.includes(failure)) return Promise.reject(new Error(failure))
    return Promise.resolve(args.includes("--annotate") ? "Two notes" : "")
  }
  return { events, run: () => collectFeedback(browser, "review-test", "local.json", command) }
}

test("a review returns the notes and releases only its named session", async () => {
  const { run, events } = dashboard()
  expect(await run()).toBe("Two notes")
  expect(events).toEqual([
    "bind review-test",
    "attach review-test --config=local.json",
    "-s=review-test show --annotate",
    "-s=review-test detach",
    "unbind",
  ])
})
test("a failed attachment releases the binding without detaching another session", async () => {
  const { run, events } = dashboard("attach")
  expect(await run().catch(String)).toContain("Error: attach")
  expect(events).toEqual(["bind review-test", "attach review-test --config=local.json", "unbind"])
})
test("an interrupted review detaches before releasing the binding", async () => {
  const { run, events } = dashboard("show")
  expect(await run().catch(String)).toContain("Error: show")
  expect(events.slice(-2)).toEqual(["-s=review-test detach", "unbind"])
})
