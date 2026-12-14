import { expect, test } from "bun:test"

import {
  AgentJobError,
  openStorage,
  PluginContext,
  type SessionProtection,
  type SessionThread,
  Storage,
} from "@chatgpt-mod/sdk"
import { fakeStorage, makeTestSessions } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { agentPlaces, notReloaded, rememberCapacity } from "../../src/batch/places.ts"
import { child } from "../turns.ts"

const scope = { projectId: "project", chatId: "A" }
const storage = () =>
  Effect.runSync(
    openStorage(scope).pipe(
      Effect.provideService(Storage, fakeStorage()),
      Effect.provideService(PluginContext, {
        id: "orchestrator",
        name: "Orchestrator",
        publish: () => Effect.void,
      }),
    ),
  )

// A root that refuses beyond its capacity until it is reloaded, like Codex.
const engine = (capacity: number, reload: SessionProtection["status"] = "guarded") => {
  const state = { used: 0, created: 0, reloads: 0, requests: [] as string[] }
  const recycleGuarded = (chatId: string) =>
    Effect.sync((): SessionProtection => {
      state.reloads++
      if (reload === "guarded") state.used = 0
      return { chatId, status: reload, reason: "test" }
    })
  const spawnAgent = (requestId: string, options: { readonly retryRefused: boolean }) =>
    Effect.suspend(() => {
      state.requests.push(requestId + (options.retryRefused ? " retry" : ""))
      if (state.used >= capacity) return Effect.fail(new AgentJobError({ reason: "SpawnRefused" }))
      state.used++
      state.created++
      return Effect.succeed<SessionThread>(child("agent-" + String(state.created)))
    })
  // The SDK checks the reservation. This fake engine only counts places.
  const sessions = { ...makeTestSessions().service, recycleGuarded }
  return { state, sessions, spawnAgent }
}

const failing = () => Effect.fail(new AgentJobError({ reason: "Unconfirmed" }))

const run = (
  places: ReturnType<typeof agentPlaces>,
  fake: ReturnType<typeof engine>,
  count: number,
  concurrency = 3,
) =>
  Effect.forEach(
    Array.from({ length: count }, (_, i) => "job-" + String(i)),
    (id) =>
      places.spawn(fake.spawnAgent, id, {
        sessions: fake.sessions,
        chatId: "A",
        retryRefused: false,
        concurrency,
      }),
  )

test("a refusal reloads the root once and renews the same request, then the observed capacity is kept", () => {
  const fake = engine(5)
  const places = agentPlaces(storage(), 48)
  Effect.runSync(run(places, fake, 6))
  expect(fake.state.reloads).toBe(1)
  expect(fake.state.requests.slice(5)).toEqual(["job-5", "job-5 retry"])
  // Learned limit 5 and three tasks at once: reload as soon as two agents exist.
  Effect.runSync(run(places, fake, 3))
  expect(fake.state.reloads).toBe(2)
  expect(fake.state.requests.filter((id) => id.endsWith("retry"))).toHaveLength(1)
})

test("a remembered capacity reloads before any refusal", () => {
  const client = storage()
  Effect.runSync(rememberCapacity(client, 6))
  const fake = engine(6)
  Effect.runSync(run(agentPlaces(client, 48), fake, 10, 2))
  expect(fake.state.requests.some((id) => id.endsWith("retry"))).toBe(false)
  expect(fake.state.reloads).toBe(2)
  expect(fake.state.used).toBeLessThanOrEqual(4)
})

test("a failed reload reports the refusal without a second request", () => {
  const fake = engine(1, "blocked")
  const places = agentPlaces(storage(), 48)
  const error = Effect.runSync(Effect.flip(run(places, fake, 2)))
  expect(error).toBe(notReloaded)
  expect(fake.state.requests).toEqual(["job-0", "job-1"])
})

test("other failures are returned unchanged and never reload the root", () => {
  const fake = engine(1)
  const places = agentPlaces(storage(), 48)
  const error = Effect.runSync(
    Effect.flip(
      places.spawn(failing, "job", {
        sessions: fake.sessions,
        chatId: "A",
        retryRefused: false,
        concurrency: 3,
      }),
    ),
  )
  expect(error).toMatchObject({ reason: "Unconfirmed" })
  expect(fake.state.reloads).toBe(0)
})
