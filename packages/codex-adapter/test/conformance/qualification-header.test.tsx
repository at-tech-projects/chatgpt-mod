import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test"

import { Anchors, type Slots } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

import { witnessChecks } from "../../src/conformance/behavior.ts"
import { observeHeaderWitness } from "../../src/conformance/header-witness.tsx"
import { watchDom } from "../../src/page/dom.ts"
import { makeSlots } from "../../src/page/slots.ts"
import { selectProfile } from "../../src/profiles.ts"

const { profile } = selectProfile("26.1201.41126")
let page = ""
beforeAll(async () => {
  GlobalRegistrator.register()
  page = await Bun.file(new URL("../fixtures/codex-26.1201.html", import.meta.url)).text()
})
beforeEach(() => {
  document.body.innerHTML = page
})
afterEach(() => {
  document.body.replaceChildren()
  document.head.replaceChildren()
})
afterAll(async () => {
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      resolve()
    })
  })
  await GlobalRegistrator.unregister()
})

const realSlots = Effect.gen(function* () {
  const watcher = yield* watchDom(document, profile.watchedAttributes)
  return yield* makeSlots(document, profile, watcher)
})
const runHeader = (slots: Slots["Service"]) => observeHeaderWitness(document, profile, slots)
const marker = "[data-chatgpt-mod-header-witness]"
const host = '[data-chatgpt-mod-anchor="sidebar.projects-header"]'
const existing = () => document.querySelector<HTMLButtonElement>(`${host} button`)

test("the header probe observes real React effects twice and releases every root", async () => {
  const list = document.querySelector("#project-list")
  const before = document.body.innerHTML
  const native = document.querySelector("button")
  native?.focus()
  let nativeClicks = 0
  native?.addEventListener("click", () => {
    nativeClicks += 1
  })
  const header = await Effect.runPromise(realSlots.pipe(Effect.flatMap(runHeader), Effect.scoped))
  expect(header?.actions).toEqual([0, 1, 2, 2])
  expect(header?.nativeRestored).toBe(true)
  if (header === undefined) throw new Error("Missing observed header")
  const checks = witnessChecks({ source: "observed", header }, profile)
  expect(checks.filter(({ status }) => status === "ok").map(({ id }) => id)).toEqual([
    "behavior.sidebar.placement",
    "behavior.sidebar.click",
    "behavior.sidebar.cleanup",
  ])
  expect(document.querySelector(host)).toBeNull()
  expect(document.querySelector("#project-list")).toBe(list)
  expect(document.body.innerHTML).toBe(before)
  expect(document.activeElement).toBe(native)
  expect(nativeClicks).toBe(0)
})

test("a shared header keeps the existing plugin button and its listener", async () => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const slots = yield* realSlots
      let clicks = 0
      const Other = () => (
        <button
          type="button"
          onClick={() => {
            clicks += 1
          }}
        >
          Existing
        </button>
      )
      yield* slots.mount(Anchors.Sidebar.ProjectsHeader.id, Other, { id: "other", name: "Other" })
      for (let poll = 0; poll < 30 && existing() === null; poll += 1)
        yield* Effect.sleep("10 millis")
      const button = existing()
      expect(button).not.toBeNull()
      const before = document.body.innerHTML
      const header = yield* runHeader(slots)
      expect(header?.nativeRestored).toBe(true)
      expect(header?.unloaded.hosts).toBe(0)
      expect(document.body.innerHTML).toBe(before)
      expect(existing()).toBe(button)
      expect(clicks).toBe(0)
      button?.click()
      expect(clicks).toBe(1)
    }).pipe(Effect.scoped),
  )
})

test("no project list means no attempted mount and no invented observations", async () => {
  document.body.replaceChildren()
  const header = await Effect.runPromise(runHeader({ mount: () => Effect.die("unexpected mount") }))
  expect(header).toBeUndefined()
})

test("a second host cannot be hidden by the baseline or receive a witness click", async () => {
  const duplicate = document.createElement("div")
  duplicate.dataset["chatgptModAnchor"] = Anchors.Sidebar.ProjectsHeader.id
  document.body.append(duplicate)
  const header = await Effect.runPromise(realSlots.pipe(Effect.flatMap(runHeader), Effect.scoped))
  expect(header?.mounted.hosts).toBe(2)
  expect(header?.actions).toEqual([0, 0, 0, 0])
  expect(document.querySelector(host)).toBe(duplicate)
})

test("an identical-looking replacement of a native control fails cleanup", async () => {
  const before = document.body.innerHTML
  const native = document.querySelector("#project-list button")
  if (!native) throw new Error("Missing native control")
  document.addEventListener(
    "click",
    () => {
      native.replaceWith(native.cloneNode(true))
    },
    {
      capture: true,
      once: true,
    },
  )
  const header = await Effect.runPromise(realSlots.pipe(Effect.flatMap(runHeader), Effect.scoped))
  expect(header?.nativeRestored).toBe(false)
  expect(document.body.innerHTML).toBe(before)
})

test("an interrupted slot registration still releases the temporary React root", async () => {
  const before = document.body.innerHTML
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const slots = yield* realSlots
      return yield* runHeader({
        mount: (...args) => slots.mount(...args).pipe(Effect.andThen(Effect.never)),
      }).pipe(Effect.timeoutOption("80 millis"))
    }).pipe(Effect.scoped),
  )
  expect(result._tag).toBe("None")
  expect(document.querySelector(marker)).toBeNull()
  expect(document.body.innerHTML).toBe(before)
})
