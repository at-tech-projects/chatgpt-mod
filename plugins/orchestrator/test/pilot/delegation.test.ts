import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Deferred, Effect } from "effect"

import { child } from "../turns.ts"

GlobalRegistrator.register()
const { fixture } = await import("../fixture.ts")
const { act } = await import("@testing-library/react")
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const release = async (gate: Deferred.Deferred<void>) => {
  await act(async () => {
    await Effect.runPromise(Deferred.completeWith(gate, Effect.void))
  })
}

test("the parent stays reserved across navigation and is released on Classic or shutdown", async () => {
  const f = fixture()
  const a = await f.open()
  const direct = (id: string) =>
    Effect.runSync(Effect.result(a.core.sessions.service.startTurn(id, "direct")))
  try {
    expect(direct("A")._tag).toBe("Failure")
    a.core.showChat("B")
    expect(direct("A")._tag).toBe("Failure")
    expect(direct("B")._tag).toBe("Success")
    await act(() => {
      a.core.showChat("A")
      return Promise.resolve()
    })
    expect(a.button("Classique").hasAttribute("disabled")).toBe(false)
    await a.press("Classique")
    expect(a.core.surface.view()).toBeNull()
    expect(direct("A")._tag).toBe("Success")
  } finally {
    await a.close()
  }
  const back = await f.open()
  const turn = back.core.sessions.service.startTurn("A", "direct")
  try {
    back.core.showChat("B")
    expect(Effect.runSync(Effect.flip(turn)).reason).toBe("invalid")
  } finally {
    await back.close()
  }
  expect(Effect.runSync(turn).status).toBe("inProgress")
})

test("losing the surface during activation releases the reservation", async () => {
  const gate = Deferred.makeUnsafe<void>()
  const a = await fixture().open({
    read: (id) => Deferred.await(gate).pipe(Effect.as(child(id, { parentThreadId: null }))),
  })
  try {
    a.core.surface.setAvailable(false)
    await release(gate)
    expect(a.core.surface.view()).toBeNull()
    expect(Effect.runSync(a.core.sessions.service.startTurn("A", "direct")).status).toBe(
      "inProgress",
    )
  } finally {
    await a.close()
  }
})
