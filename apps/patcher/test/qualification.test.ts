import { expect, test } from "bun:test"

import { DateTime, Effect, FileSystem, Schema } from "effect"

import { doctor } from "../src/distributions/windows/copy/doctor.ts"
import { DoctorError } from "../src/errors.ts"
import { AppProbe } from "../src/qualification/probe.ts"
import { qualify } from "../src/qualification/qualify.ts"
import { scenario } from "./support/world.ts"

const identity = { appVersion: "1.2.3", profile: "fixture" }
const diagnostics = { ...identity, exact: true, bridge: true }
const startedAt = "2026-12-10T09:00:00.000Z"
const finishedAt = "2026-12-10T09:01:00.000Z"
const generatedAt = "2026-12-10T09:00:10.000Z"
const check = (id: string, status = "ok") => ({ id, status, detail: "fixture", source: "observed" })

const checks = [
  "build.profile",
  "bridge.preload",
  "traffic.app-server",
  "traffic.page-sender",
  "rpc.message-port",
  "anchor.app.overlay",
  "anchor.window.title-bar",
  "anchor.window.caption-bar",
  "window.caption-bar.region",
  "anchor.sidebar.projects-header",
  "anchor.sidebar.project-row",
  "sidebar.projects",
  "anchor.message.actions",
  "behavior.session.agent",
  "behavior.sidebar.placement",
  "behavior.sidebar.click",
  "behavior.sidebar.cleanup",
  "anchor.composer.toolbar",
  "composer.editor",
  "router",
  "settings.nav",
  "settings.nav-item",
  "settings.panel",
  "settings.mods-entry",
  "anchor.settings.section",
  "behavior.settings.open",
  "chat.active",
  "chat.listed",
  "chat.origin",
  "behavior.chat.routing",
  "approvals.answer",
  "approvals.requests",
  "tabs.controller",
  "tabs.registry",
  "tabs.scope",
  "tabs.layout",
  "navigation.destinations",
  "menu.react",
  "menu.page",
  "menu.main",
  "window.state",
  "shortcuts.main",
  "theme.variables",
  "react.runtime",
  "react.button",
  "react.tooltip",
  "react.icons",
  "react.native-button",
].map((id) => check(id))

const shown = { hosts: 1, beforeList: true, buttons: 1, focusable: true }
const absent = { hosts: 0, beforeList: false, buttons: 0, focusable: false }
const witness = {
  source: "observed",
  testChat: "A",
  message: { chat: "A", id: "M", hosts: 1, actions: [0, 1], remaining: 0 },
  agent: { chat: "A", views: [0, 1, 0], nativeVisible: [true, false, true] },
  header: {
    mounted: shown,
    rendered: shown,
    absent,
    restored: shown,
    unloaded: absent,
    nativeRestored: true,
    actions: [0, 1, 2, 2],
  },
  turns: [
    { chat: "A", turn: 1, active: true, origin: "user" },
    { chat: "A", turn: 2, active: false, origin: "user" },
    { chat: "B", turn: 3, active: true, origin: "user" },
    { chat: "child", turn: 4, active: false, origin: "auxiliary" },
  ],
}
const conformance = {
  ...identity,
  kind: "conformance",
  exact: true,
  ok: true,
  summary: ["fixture"],
  generatedAt,
  checks,
  witness,
  fidelityPlan: [{ id: "menu", scene: "menu", parts: ["surface", "item"] }],
}
const pair = {
  id: "menu",
  scene: "menu",
  status: "match",
  theme: "dark",
  parts: [
    { part: "surface", differences: [] },
    { part: "item", differences: [] },
  ],
}
const light = { ...pair, theme: "light" }
const fidelity = {
  ...identity,
  kind: "fidelity",
  generatedAt,
  summary: ["fixture"],
  themes: ["light", "dark"],
  pairs: [pair, light],
}
const run = { conformance, diagnostics, fidelity, startedAt, finishedAt }
const changed = (id: string, status: string) => ({
  ...conformance,
  checks: checks.map((item) => (item.id === id ? check(id, status) : item)),
})

test("only complete, current, observed evidence qualifies", () => {
  const valid = qualify(run)
  expect(valid.summary).toEqual(["Strict qualification: passed"])
  expect(valid.ok).toBe(true)
  expect(valid.capabilities.every((capability) => capability.ok)).toBe(true)
  for (const proof of checks) {
    const partial = { ...conformance, checks: checks.filter((entry) => entry.id !== proof.id) }
    const result = qualify({ ...run, conformance: partial })
    expect(result.ok).toBe(false)
    const issues = result.capabilities.flatMap((item) => item.issues)
    expect(issues.find((item) => item.id === proof.id)?.status).toBe("missing")
  }
})

test("a required skip, degradation or broken scenario blocks its own capability despite ok=true", () => {
  for (const [id, capability, status] of [
    ["anchor.message.actions", "message.actions", "skipped"],
    ["behavior.session.agent", "session.agent", "skipped"],
    ["approvals.requests", "approvals", "skipped"],
    ["tabs.registry", "tabs", "degraded"],
    ["behavior.sidebar.placement", "sidebar.projects-header", "broken"],
    ["behavior.sidebar.click", "sidebar.projects-header", "broken"],
    ["behavior.chat.routing", "conversation", "broken"],
  ] as const) {
    const result = qualify({ ...run, conformance: changed(id, status) })
    expect(result.ok).toBe(false)
    expect(result.capabilities.find((entry) => entry.id === capability)).toMatchObject({
      ok: false,
      issues: [expect.objectContaining({ id, status })],
    })
    if (status !== "broken")
      expect(result.capabilities.find((entry) => entry.id === "fidelity")?.ok).toBe(true)
  }
})

test("duplicates, old probes, unknown checks and malformed or stale evidence fail closed", () => {
  for (const candidate of [
    null,
    { ok: true, summary: [] },
    { ...conformance, checks: [] },
    { ...conformance, source: "replayed" },
    { ...conformance, exact: false },
    { ...conformance, ok: false },
    { ...conformance, checks: [...checks, check("bridge.preload")] },
    { ...conformance, checks: [...checks, check("unknown", "broken")] },
    { ...conformance, checks: [...checks, check("unknown")] },
    changed("chat.origin", "unknown"),
    { ...conformance, generatedAt: "yesterday" },
    { ...conformance, generatedAt: "2026-12-10T08:59:59.999Z" },
    { ...conformance, generatedAt: "2026-12-10T10:00:00.000Z" },
    { ...conformance, fidelityPlan: [] },
    { ...conformance, witness: null },
    { ...conformance, witness: { ...witness, source: "replayed" } },
    { ...conformance, witness: { ...witness, turns: [] } },
  ]) {
    expect(qualify({ ...run, conformance: candidate }).ok).toBe(false)
  }
  for (const incomplete of [
    null,
    { ...diagnostics, bridge: false },
    { ...diagnostics, profile: "other" },
  ]) {
    expect(qualify({ ...run, diagnostics: incomplete }).ok).toBe(false)
  }
  for (const source of ["replayed", "simulated", undefined]) {
    const evidence = checks.filter((item) => item.id !== "behavior.chat.routing")
    const routing = { ...check("behavior.chat.routing"), source }
    expect(
      qualify({ ...run, conformance: { ...conformance, checks: [...evidence, routing] } }).ok,
    ).toBe(false)
  }
})

test("a core or integrity failure disables every capability, a local failure stays local", () => {
  for (const candidate of [
    { ...conformance, exact: false },
    { ...conformance, generatedAt: "stale" },
    { ...changed("bridge.preload", "broken"), ok: false },
    changed("build.profile", "degraded"),
  ]) {
    const result = qualify({ ...run, conformance: candidate })
    expect(result.blockers.length).toBeGreaterThan(0)
    expect(result.capabilities.some((entry) => entry.ok)).toBe(false)
  }
  const local = qualify({ ...run, conformance: { ...changed("menu.main", "broken"), ok: false } })
  expect(local.blockers).toEqual([])
  expect(local.capabilities.filter((entry) => !entry.ok).map((entry) => entry.id)).toEqual([
    "context-menu",
  ])
})

test("a green summary cannot override a contradictory witness trace", () => {
  for (const trace of [
    { ...witness, header: { ...witness.header, mounted: { ...shown, beforeList: false } } },
    { ...witness, header: { ...witness.header, actions: [0, 0, 0, 0] } },
    { ...witness, header: { ...witness.header, unloaded: shown } },
    { ...witness, turns: witness.turns.toReversed() },
  ]) {
    const result = qualify({ ...run, conformance: { ...conformance, witness: trace } })
    expect(result.ok).toBe(false)
    expect(result.summary.join("\n")).toContain("invalid behavior.")
  }
})

const blocked = (trace: unknown) =>
  qualify({ ...run, conformance: { ...conformance, witness: trace } })
    .capabilities.filter(({ ok }) => !ok)
    .map(({ id }) => id)

test("the three chat capabilities require an identified target and independent observed traces", () => {
  const { message, agent, turns } = witness
  for (const testChat of [undefined, "", "B", "other"]) {
    expect(blocked({ ...witness, testChat })).toEqual([
      "message.actions",
      "session.agent",
      "conversation",
    ])
  }
  for (const source of ["simulated", "replayed", undefined]) {
    expect(blocked({ ...witness, source })).toEqual([
      "sidebar.projects-header",
      "message.actions",
      "session.agent",
      "conversation",
    ])
  }
  for (const invalid of [
    undefined,
    { ...message, id: "other" },
    { ...message, chat: "B" },
    { ...message, hosts: 2 },
    { ...message, actions: [0, 0] },
    { ...message, actions: [0, 2] },
    { ...message, remaining: 1 },
  ]) {
    expect(blocked({ ...witness, message: invalid })).toEqual(["message.actions"])
  }
  for (const invalid of [
    undefined,
    { ...agent, chat: "B" },
    { ...agent, views: [0, 1] },
    { ...agent, views: [0, 2, 0] },
    { ...agent, nativeVisible: [true, true, true] },
    { ...agent, nativeVisible: [true, false, false] },
  ]) {
    expect(blocked({ ...witness, agent: invalid })).toEqual(["session.agent"])
  }
  for (const invalid of [undefined, turns.slice(0, 1), [...turns, turns[0]], turns.toReversed()]) {
    expect(blocked({ ...witness, turns: invalid })).toEqual(["conversation"])
  }
  expect(blocked({ ...witness, header: undefined })).toEqual(["sidebar.projects-header"])
})

test("fidelity needs one complete match per expected scene and theme", () => {
  const partial = qualify({ ...run, fidelity: { ...fidelity, pairs: [pair] } })
  expect(partial.summary.join("\n")).toContain("missing fidelity — menu / menu [light]")
  expect(partial.capabilities.find((entry) => entry.id === "ui")?.ok).toBe(false)
  for (const invalid of [
    null,
    { summary: ["ok"] },
    { ...fidelity, pairs: [] },
    { ...fidelity, source: "simulated" },
    { ...fidelity, themes: ["light"] },
    { ...fidelity, pairs: [pair, pair, light] },
    { ...fidelity, appVersion: "2.0.0" },
    { ...fidelity, profile: "other" },
    { ...fidelity, generatedAt: startedAt },
  ]) {
    const result = qualify({ ...run, fidelity: invalid })
    expect(result.ok).toBe(false)
    expect(result.capabilities.find((entry) => entry.id === "fidelity")?.ok).toBe(false)
  }
  for (const change of [
    { status: "drift" },
    { status: "incomplete" },
    { status: "no-reference" },
    { scene: "other" },
    { parts: [] },
    { parts: pair.parts.slice(0, 1) },
    { parts: [{ part: "surface", differences: [{ property: "width" }] }, pair.parts[1]] },
    { parts: [{ part: "surface", missing: "kit", differences: [] }, pair.parts[1]] },
  ]) {
    const invalid = { ...fidelity, pairs: [{ ...pair, ...change }, light] }
    expect(qualify({ ...run, fidelity: invalid }).ok).toBe(false)
  }
})

const options = { port: 9400, dev: false, attach: true, fidelity: true }
const probe = (report: typeof conformance, calls: string[] = []): AppProbe["Service"] => ({
  ready: () => Effect.void,
  diagnostics: () => Effect.succeed(diagnostics),
  run: (_port, name) =>
    Effect.map(DateTime.now, (now) => {
      calls.push(name)
      return {
        ...(name === "fidelity" ? fidelity : report),
        generatedAt: DateTime.formatIso(now),
      }
    }),
})

test("strict doctor refuses to start a copy, archives separate diagnostics and never reuses fidelity", async () => {
  await scenario((world) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const strict = { ...options, strict: true }
      const refusal = yield* Effect.flip(doctor({ ...strict, attach: false }))
      expect(refusal._tag).toBe("DoctorError")
      expect(world.probes).toEqual([])
      const calls: string[] = []
      const complete = probe(conformance, calls)
      const missing = yield* Effect.flip(
        doctor(strict).pipe(
          Effect.provideService(AppProbe, {
            ...complete,
            run: (_port, name) => {
              expect(name).toBe("conformance-strict")
              return Effect.fail(new DoctorError({ message: `unknown probe ${name}` }))
            },
          }),
        ),
      )
      expect(missing.message).toContain("disposable")
      const valid = yield* doctor(strict).pipe(Effect.provideService(AppProbe, complete))
      expect(valid.ok).toBe(true)
      expect(calls).toEqual(["conformance-strict", "fidelity"])
      const saved = yield* fs.readFileString(`${valid.reports}/conformance.json`)
      const savedFidelity = yield* fs.readFileString(`${valid.reports}/fidelity.json`)
      const archive = yield* Schema.decodeEffect(
        Schema.fromJsonString(
          Schema.Struct({
            diagnostics: Schema.Unknown,
            report: Schema.Unknown,
          }),
        ),
      )(saved)
      expect(
        qualify({
          ...valid.qualification,
          conformance: archive.report,
          diagnostics: archive.diagnostics,
          fidelity: JSON.parse(savedFidelity),
        }),
      ).toEqual(valid.qualification)
      const partial = yield* doctor({ ...strict, fidelity: false }).pipe(
        Effect.provideService(AppProbe, complete),
      )
      expect(partial.ok).toBe(false)
      expect(partial.reports).not.toBe(valid.reports)
      expect(yield* fs.exists(`${valid.reports}/fidelity.json`)).toBe(true)
      expect(yield* fs.exists(`${partial.reports}/fidelity.json`)).toBe(false)
      expect(yield* fs.readFileString(`${partial.reports}/summary.md`)).toContain(
        "fidelity not measured",
      )
      const json = yield* fs.readFileString(`${partial.reports}/qualification.json`)
      expect(JSON.parse(json)).toEqual(partial.qualification)
      expect(world.started).toEqual([])
      expect(world.stopped).toEqual([])
    }),
  )
})

test("diagnostic mode preserves conformance and explains why strict qualification is unavailable", async () => {
  await scenario(() =>
    Effect.gen(function* () {
      const calls: string[] = []
      const skipped = probe(changed("anchor.message.actions", "skipped"), calls)
      const info = yield* doctor(options).pipe(Effect.provideService(AppProbe, skipped))
      expect(calls).toEqual(["conformance", "fidelity"])
      expect(info.ok).toBe(true)
      expect(info.qualification.ok).toBe(false)
      const strict = yield* doctor({ ...options, strict: true }).pipe(
        Effect.provideService(AppProbe, skipped),
      )
      expect(strict.ok).toBe(false)
      expect(strict.summary.join("\n")).toContain("skipped anchor.message.actions")
      const legacy = yield* doctor(options)
      expect(legacy.ok).toBe(true)
      expect(legacy.qualification.ok).toBe(false)
    }),
  )
})
