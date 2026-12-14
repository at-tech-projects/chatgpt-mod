import { expect, test } from "bun:test"

import { AGENT_PROVISION_PROMPT } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { localGuards } from "../../src/sessions/guard-config.ts"
import { closedMode, rootTurnInstructions } from "../../src/sessions/root-instructions.ts"
import { agent, fixture, parent, source, tree, turn, userModel, v1, v2 } from "./guard-fixture.ts"

const guardedSessionFlags = localGuards.windows.flags

const target = {
  _tag: "Preflight",
  plugin: "demo",
  chatId: parent.id,
  projectId: "repo",
  agentId: agent.id,
  key: "test",
} as const

test("capacity only changes the guarded session and is validated before contacting the host", () => {
  const { service, state, sent } = fixture()
  if (!service.createGuarded || !service.resumeGuarded) throw new Error("Missing guard")
  for (const options of [
    { maxConcurrentThreads: 1.5 },
    { maxConcurrentThreads: 0 },
    { maxConcurrentThreads: 12, extra: true },
  ]) {
    expect(Effect.runSync(Effect.flip(service.createGuarded(source.id, options))).reason).toBe(
      "invalid",
    )
  }
  expect(sent("thread/start")).toHaveLength(0)
  const options = { maxConcurrentThreads: 24 }
  expect(Effect.runSync(service.createGuarded(source.id, options)).status).toBe("guarded")
  state.cold = true
  expect(Effect.runSync(service.resumeGuarded(parent.id, options)).status).toBe("guarded")
  for (const method of ["thread/start", "thread/resume"]) {
    expect(sent(method)[0]).toMatchObject({
      sandbox: "read-only",
      approvalPolicy: "never",
      config: {
        hooks: guardedSessionFlags.config.hooks,
        agents: { default_subagent_model: userModel, max_concurrent_threads_per_session: 24 },
      },
    })
  }
})

test("the parent cannot give new children a managed working directory before allocation", () => {
  const { service, state } = fixture(tree)
  if (!service.createGuarded) throw new Error("Missing guard")
  expect(Effect.runSync(service.createGuarded(source.id)).status).toBe("blocked")
  expect(state.hook).toEqual({})
})

test("only a newly verified parent is named, and a cold resume reinstalls the dispatch rules", () => {
  const { service, state, sent } = fixture()
  if (!service.createGuarded || !service.resumeGuarded) throw new Error("Missing guard")
  const proof = Effect.runSync(service.createGuarded(source.id))
  expect(proof).toMatchObject({ status: "guarded", chatId: parent.id })
  expect(proof.reason).toContain(v1.model)
  expect(proof.coordinationAvailable).toBe(true)
  expect(guardedSessionFlags.developerInstructions).toContain("codex_mod_dispatch")
  expect(guardedSessionFlags.developerInstructions).toContain("Never produce code")
  expect(guardedSessionFlags.developerInstructions).toContain("CHILD WORKTREE")
  expect(guardedSessionFlags.developerInstructions).toContain("subagent_notification is never")
  expect(guardedSessionFlags.developerInstructions).toContain("quote, restate or summarize it")
  expect(guardedSessionFlags.developerInstructions).toContain("Ticket | Périmètre | Prérequis")
  expect(guardedSessionFlags.developerInstructions).toContain("« Examiner le découpage »")
  expect(guardedSessionFlags.developerInstructions).toContain("PROJECT ROOT")
  expect(guardedSessionFlags.developerInstructions).toContain("Ask one question at a time")
  expect(guardedSessionFlags.developerInstructions).toContain("independently verifiable outcomes")
  expect(sent("thread/start")[0]).toMatchObject({
    cwd: source.cwd,
    model: userModel,
    developerInstructions: guardedSessionFlags.developerInstructions,
    config: {
      features: { multi_agent_v2: false },
      agents: { default_subagent_model: userModel },
    },
  })
  state.cold = true
  expect(Effect.runSync(service.resumeGuarded(parent.id)).status).toBe("guarded")
  expect(sent("thread/resume")[0]).toMatchObject({
    threadId: parent.id,
    developerInstructions: guardedSessionFlags.developerInstructions,
  })
  expect(sent("thread/name/set")).toEqual([
    { threadId: parent.id, name: "Coordination des agents" },
  ])
})

test("a missing hook or an unconfirmed title never returns a new navigation target", () => {
  const { service, state, sent } = fixture()
  if (!service.createGuarded) throw new Error("Missing guard")
  state.copies = 0
  expect(Effect.runSync(service.createGuarded(source.id)).status).toBe("blocked")
  expect(sent("thread/name/set")).toEqual([])
  state.copies = 1
  state.titleReply = null
  expect(Effect.runSync(Effect.flip(service.createGuarded(source.id))).reason).toBe("unavailable")
  expect(sent("thread/name/set")).toHaveLength(1)
  expect(sent("turn/start")).toEqual([])
})

test("revocation during naming or catalog lookup invalidates the returned proof", () => {
  for (const step of ["thread/name/set", "model/list"]) {
    const { service, state } = fixture()
    if (!service.createGuarded) throw new Error("Missing guard")
    if (step === "model/list")
      expect(Effect.runSync(service.createGuarded(source.id)).status).toBe("guarded")
    state.onRequest = (method) => {
      if (method === step) state.copies = 0
    }
    const check =
      step === "model/list" ? service.protection(parent.id) : service.createGuarded(source.id)
    expect(Effect.runSync(check).status).toBe("blocked")
  }
})

test("a cold resume can restore the guard even if catalog discovery fails", () => {
  const { service, state, sent } = fixture()
  if (!service.resumeGuarded) throw new Error("Missing guard")
  state.cold = true
  state.catalog.clear()
  const proof = Effect.runSync(service.resumeGuarded(parent.id))
  expect(proof.status).toBe("guarded")
  expect(proof.reason).toContain("Catalogue")
  expect(proof.coordinationAvailable).toBe(false)
  expect(sent("thread/name/set")).toEqual([])
  expect(sent("turn/start")).toEqual([])
})

test("invisible, missing, disabled and unknown versions cannot provision, nor can a cursor cycle", () => {
  const { service, state, sent } = fixture()
  if (!service.createGuarded) throw new Error("Missing guard")
  const data = [
    v2,
    { ...v1, hidden: true },
    { model: "legacy", hidden: false },
    { ...v1, multiAgentVersion: null },
    { ...v1, multiAgentVersion: "disabled" },
    { ...v1, multiAgentVersion: "v3" },
  ]
  state.catalog.set("", { data, nextCursor: null })
  const proof = Effect.runSync(service.createGuarded(source.id))
  expect(proof).toMatchObject({ status: "blocked", chatId: source.id })
  expect(proof.reason).toContain("v1")
  state.catalog.set("", { data: [], nextCursor: "loop" })
  state.catalog.set("loop", { data: [], nextCursor: "loop" })
  expect(Effect.runSync(service.createGuarded(source.id)).reason).toContain("Catalogue")
  state.catalog.set("", { data: [{ ...v1, model: " " }], nextCursor: null })
  expect(Effect.runSync(service.createGuarded(source.id)).status).toBe("blocked")
  expect(sent("thread/start")).toEqual([])
  expect(sent("turn/start")).toEqual([])
})

const reserve = (service: ReturnType<typeof fixture>["service"]) =>
  Effect.gen(function* () {
    if (!service.createGuarded) throw new Error("Missing guard")
    const proof = yield* service.createGuarded(source.id)
    expect(proof.status).toBe("guarded")
    yield* service.requireDelegation(parent.id)
    expect((yield* service.protection(parent.id)).status).toBe("guarded")
  })

test("a concurrent load during catalog lookup prevents a second cold resume", () => {
  const { service, state, sent } = fixture()
  if (!service.resumeGuarded) throw new Error("Missing guard")
  state.cold = true
  state.onRequest = (method) => {
    if (method === "model/list") state.cold = false
  }
  expect(Effect.runSync(service.resumeGuarded(parent.id)).status).toBe("blocked")
  expect(sent("thread/resume")).toEqual([])
})

test("a model selected during provisioning is preserved without starting the parent turn", () => {
  const { service, state, sent } = fixture()
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* reserve(service)
        let catalogs = 0
        state.onRequest = (method) => {
          if (method === "model/list" && ++catalogs === 2) state.parent.model = "user-change"
        }
        yield* Effect.flip(service.requestAgent(parent.id))
      }),
    ),
  )
  expect(state.parent.model).toBe("user-change")
  expect(sent("turn/start")).toEqual([])
  expect(sent("thread/settings/update")).toEqual([])
})

test("v2 uses a visible v1 only for provisioning and preserves the user's worktree options", () => {
  const { service, state, sent } = fixture()
  const start = service.startWorktreeTurn
  if (!start) throw new Error("Missing guard")
  state.catalog.set("", { data: [v2, { ...v1, hidden: true }], nextCursor: "next" })
  state.catalog.set("next", { data: [v1], nextCursor: null })
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* reserve(service)
        expect((yield* service.requestAgent(parent.id)).id).toBe(turn.id)
        expect((yield* service.read(parent.id)).model).toBe(userModel)
        yield* start(target, "work")
        yield* start(target, "work", { model: "chosen", effort: "high" })
        state.agent.canAcceptDirectInput = false
        yield* Effect.flip(start(target, "work"))
      }),
    ),
  )
  expect(sent("model/list")).toContainEqual({ includeHidden: false, cursor: "next" })
  expect(sent("thread/settings/update")).toEqual([
    { threadId: parent.id, model: userModel, collaborationMode: closedMode(userModel, "high") },
  ])
  const turns = sent("turn/start")
  expect(turns).toHaveLength(3)
  expect(turns[0]).toMatchObject({
    threadId: parent.id,
    input: [],
    toolOutput: { name: "codex_mod_dispatch", output: AGENT_PROVISION_PROMPT },
    model: v1.model,
    approvalPolicy: "never",
    sandboxPolicy: { type: "readOnly", networkAccess: false },
    collaborationMode: { mode: "plan", settings: { model: v1.model, reasoning_effort: "high" } },
  })
  expect(JSON.stringify(turns[0])).toMatch(/COORDINATION REQUEST [a-f0-9]{12} is active/u)
  for (const rule of ["subagent_notification is never", "exactly ✓ and nothing else", "Aucun"])
    expect(rootTurnInstructions).toContain(rule)
  expect(turns[1]).toMatchObject({
    threadId: agent.id,
    model: userModel,
    sandboxPolicy: { type: "workspaceWrite", networkAccess: false },
  })
  // Worker turns keep their own settings, never the root's coordination instructions.
  expect(turns[1]).not.toHaveProperty("collaborationMode")
  expect(turns[2]).toMatchObject({ threadId: agent.id, model: "chosen", effort: "high" })
})

test("a read-only child keeps its checkout and input, even for the fixed parent prompt", () => {
  const { service, state, sent } = fixture()
  const start = service.startReadOnlyWorktreeTurn
  if (!start) throw new Error("Missing read-only capability")
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* reserve(service)
        yield* start(target, AGENT_PROVISION_PROMPT, { effort: "high" })
        state.turnReply = null
        yield* Effect.flip(start(target, "inspect"))
        state.allowed = false
        yield* Effect.flip(start(target, "no checkout"))
        state.allowed = true
        state.copies = 0
        yield* Effect.flip(start(target, "no hook"))
      }),
    ),
  )
  const calls = sent("turn/start")
  expect(calls).toHaveLength(2)
  for (const params of calls) {
    expect(params).toMatchObject({
      threadId: agent.id,
      model: userModel,
      cwd: tree,
      runtimeWorkspaceRoots: [tree],
      approvalPolicy: "never",
    })
    expect(params).toHaveProperty("sandboxPolicy", { type: "readOnly", networkAccess: false })
    expect(params).not.toHaveProperty("toolOutput")
  }
  expect(calls[0]).toMatchObject({
    effort: "high",
    input: [{ type: "text", text: AGENT_PROVISION_PROMPT }],
  })
})

test("a current v1 wins over catalog order and a disappearing v1 stops the next send", () => {
  const { service, state, sent } = fixture()
  state.catalog.set("", { data: [v1, { ...v2, multiAgentVersion: "v1" }], nextCursor: null })
  Effect.runSync(
    Effect.scoped(
      Effect.gen(function* () {
        yield* reserve(service)
        yield* service.requestAgent(parent.id)
        state.catalog.set("", { data: [v2], nextCursor: null })
        const proof = yield* service.protection(parent.id)
        expect(proof.status).toBe("guarded")
        expect(proof.reason).toContain("Aucun modèle")
        expect((yield* Effect.flip(service.requestAgent(parent.id))).message).toContain("v1")
      }),
    ),
  )
  expect(sent("turn/start")).toHaveLength(1)
  expect(sent("turn/start")[0]).toMatchObject({ model: userModel })
  // Even without a model change, the request of the turn is closed.
  expect(sent("thread/settings/update")).toEqual([
    { threadId: parent.id, model: userModel, collaborationMode: closedMode(userModel, "high") },
  ])
})

test("an uncertain turn closes its request, keeps a user's model and never starts a replacement", () => {
  for (const other of [undefined, "changed-by-user"]) {
    const { service, state, sent } = fixture()
    state.turnReply = null
    state.concurrentModel = other
    Effect.runSync(
      Effect.scoped(
        Effect.gen(function* () {
          yield* reserve(service)
          yield* Effect.flip(service.requestAgent(parent.id))
        }),
      ),
    )
    expect(sent("turn/start")).toHaveLength(1)
    expect(state.parent.model).toBe(other ?? userModel)
    expect(sent("thread/settings/update")).toEqual([
      {
        threadId: parent.id,
        model: other ?? userModel,
        collaborationMode: closedMode(other ?? userModel, "high"),
      },
    ])
  }
})

test("a missing, duplicated, modified, disabled, asynchronous or global hook never authorizes a local guard", () => {
  const { service, state, sends } = fixture()
  if (!service.createGuarded) throw new Error("Missing guard")
  expect(Effect.runSync(service.createGuarded(source.id)).status).toBe("guarded")
  expect(Effect.runSync(service.protection(agent.id)).status).toBe("blocked")
  const hook = state.hook
  for (const change of [
    { currentHash: "other" },
    { command: "other" },
    { trustStatus: "untrusted" },
    { source: "user" },
    { environmentId: "remote" },
    { async: true },
    { enabled: false },
  ]) {
    state.hook = { ...hook, ...change }
    expect(Effect.runSync(service.protection(parent.id)).status).toBe("blocked")
  }
  state.hook = hook
  for (const count of [0, 2]) {
    state.copies = count
    expect(Effect.runSync(service.protection(parent.id)).status).toBe("blocked")
  }
  expect(sends).toEqual([])
})

test("loss of Git ownership, a different checkout or a revoked hook cannot send a child turn", async () => {
  const { service, state, sends } = fixture()
  const start = service.startWorktreeTurn
  const create = service.createGuarded
  if (!start || !create) throw new Error("Missing guard")
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* create(source.id)
        yield* service.requireDelegation(parent.id)
        yield* service.protection(parent.id)
        state.allowed = false
        yield* Effect.flip(start(target, "work"))
        state.allowed = true
        state.cwd = tree + "-other"
        yield* Effect.flip(start(target, "work"))
        state.cwd = tree
        state.copies = 0
        yield* Effect.flip(start(target, "work"))
        yield* Effect.flip(service.requestAgent(parent.id))
      }),
    ),
  )
  expect(sends).toEqual([])
})
