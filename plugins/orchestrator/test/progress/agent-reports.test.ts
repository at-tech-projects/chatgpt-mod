import { expect, test } from "bun:test"

import type { SessionTurn, WorkflowTask } from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { questionsOf } from "../../src/batch/clarification.ts"
import { advance, Entry, entry, restore, type Run } from "../../src/batch/workflow.ts"
import { feedback, outcome, prompt, requestedPaths } from "../../src/progress/reports.ts"
import { isCompleteSpecification } from "../../src/progress/specification.ts"
import { keepScope } from "../../src/tracking/board.ts"
import { checks, development, review, turn } from "../turns.ts"

const spec = {
  objective: "Restaurer le texte",
  scope: "Éditeur local",
  criteria: ["Le texte revient au démarrage"],
  tasks: ["Sauvegarder le texte"],
  risks: [],
  openQuestions: [],
}
const message = (text: string): SessionTurn => ({
  ...turn("reply"),
  status: "completed",
  items: [{ kind: "agent-message", id: "message", text }],
})
const task = (run: Run, id: string): WorkflowTask => {
  const found = run.flow.tasks.find((item) => item.id === id)
  if (!found) throw new Error("Missing task " + id)
  return found
}
const fresh = (runId: string, specialists: 0 | 4 = 0): Run =>
  Effect.runSync(
    restore(0, [], { runId, specialists, objective: "Éditer", events: [], structured: true }),
  )
const run = fresh("ticket-A", 4)
const respond = (id: string, text: string, current = run) =>
  outcome(current, { ...task(current, id), attempt: 2 }, "child", message(text))

const doubt = "Ticket incomplet. Faut-il restaurer le texte après redémarrage ?"
test.each(["scope", "quality", "design", "risks", "spec", "dev", "tests", "review"])(
  "%s can request input, propose scope changes and report a blocker without certifying work",
  (taskId) => {
    const assignment = { taskId, attempt: 2, assignee: "child" }
    const result = { turnId: "reply", question: doubt, context: "", scopeChange: false }
    const instructions = prompt(run, task(run, taskId))
    for (const status of ["needs_input", "scope_change", "blocked"])
      expect(instructions).toContain(status)
    for (const raw of [doubt, JSON.stringify({ status: "needs_input", question: doubt })])
      expect(respond(taskId, raw)).toEqual([{ ...assignment, type: "ask", result }])
    const change = { status: "scope_change", question: doubt, context: "Nouveau besoin" }
    expect(respond(taskId, "```json\n" + JSON.stringify(change) + "\n```")).toEqual([
      {
        ...assignment,
        type: "ask",
        result: { ...result, context: change.context, scopeChange: true },
      },
    ])
    const reason = "Dépôt inaccessible"
    expect(respond(taskId, JSON.stringify({ status: "blocked", reason }))).toMatchObject([
      { ...assignment, type: "fail", result: { turnId: "reply", error: reason } },
    ])
    expect(respond(taskId, JSON.stringify({ status: "needs_input", question: " " }))[0]?.type).toBe(
      "fail",
    )
  },
)

test("only complete specifications produce readable, verifiable results with contribution versions", () => {
  const current = Effect.runSync(
    advance(run, [
      { type: "start", taskId: "scope", assignee: "analyst" },
      {
        type: "succeed",
        taskId: "scope",
        attempt: 1,
        assignee: "analyst",
        version: "v1",
        result: { evidence: "local" },
      },
    ]),
  )
  const instructions = prompt(current, task(current, "spec"))
  expect(instructions).toContain("spécification unique")
  expect(instructions).toContain("openQuestions")
  expect(instructions).not.toContain("Réponds en texte")
  const [event] = respond("spec", JSON.stringify(spec), current)
  if (event?.type !== "succeed") throw new Error("Expected specification")
  expect(event.version).toBe("v2")
  expect(event.result).toMatchObject({ specification: spec, turnId: "reply" })
  if (event.result === null || typeof event.result !== "object" || !("evidence" in event.result))
    throw new Error("Missing evidence")
  expect(event.result["evidence"]).toContain("Le texte revient au démarrage")
  expect(event.result["inputs"]).toContainEqual({ id: "scope", version: "v1", attempt: 1 })
  expect(isCompleteSpecification(event.result, true)).toBe(true)
  expect(isCompleteSpecification({ specification: spec, evidence: "edited" }, true)).toBe(false)
  expect(isCompleteSpecification(null, true)).toBe(false)
})

test("missing, empty, mistyped or extra fields cannot be approved", () => {
  for (const patch of [
    { scope: " " },
    { objective: "" },
    { tasks: [] },
    { criteria: [] },
    { tasks: [""] },
    { criteria: [42] },
    { risks: undefined },
    { risks: [" "] },
    { openQuestions: undefined },
    { openQuestions: "" },
    { untrusted: true },
    { status: "done" },
  ]) {
    const [event] = respond("spec", JSON.stringify({ ...spec, ...patch }))
    expect(event?.type).toBe("fail")
  }
  expect(respond("spec", "Spécification complète.")[0]?.type).toBe("fail")
})

test("questions inside an otherwise valid specification lead to one decision, never approval", () => {
  for (const patch of [
    { openQuestions: ["Quel format ?", "Quel support ?"] },
    { scope: doubt },
    { criteria: ["Durée à confirmer"] },
  ]) {
    const specification = { ...spec, ...patch }
    expect(respond("spec", JSON.stringify(specification))).toMatchObject([
      { type: "ask", result: { context: spec.objective, scopeChange: false } },
    ])
    expect(isCompleteSpecification({ specification, evidence: "proposition" }, true)).toBe(false)
  }
})

test("specialists keep prose, legacy runs replay exactly and fresh runs require the schema", () => {
  const prose = "Les brouillons restent locaux."
  expect(respond("scope", prose)[0]?.type).toBe("succeed")
  expect(respond("quality", "Merci de confirmer le délai.")[0]?.type).toBe("ask")
  const legacy = Effect.runSync(restore(0, [], { runId: "old", objective: "Éditer", events: [] }))
  const [event] = respond("spec", prose, legacy)
  if (event?.type !== "succeed") throw new Error("Expected legacy specification")
  expect(event.result).toEqual({ revision: "v2", turnId: "reply", evidence: prose })
  expect(isCompleteSpecification(event.result, legacy.structured)).toBe(true)
  expect(isCompleteSpecification(event.result, true)).toBe(false)
  expect(isCompleteSpecification({ evidence: doubt }, false)).toBe(false)
  expect(respond("spec", doubt, legacy)[0]?.type).toBe("ask")
  const oldReport = JSON.stringify({ revision: "abc1234", evidence: "diff a.ts", summary: "local" })
  expect(respond("dev", oldReport, legacy)[0]).toMatchObject({
    type: "succeed",
    result: { revision: "abc1234", evidence: "diff a.ts", turnId: "reply" },
  })
})

test.each([
  ["Restaurer le brouillon local.", true],
  [doubt, false],
] as const)(
  "legacy text replays, with approval restricted to complete reports (%s)",
  (evidence, allowed) => {
    const assignment = { runId: "old", taskId: "spec", assignee: "analyst" }
    const result = { revision: "v1", turnId: "reply", evidence }
    const journal: typeof Entry.Type = {
      runId: "old",
      objective: "Éditer",
      events: [
        { ...assignment, id: "0", revision: 0, type: "start" },
        { ...assignment, id: "1", revision: 1, type: "succeed", attempt: 1, version: "v1", result },
      ],
    }
    for (const saved of [journal, { ...journal, structured: false }]) {
      const restored = Effect.runSync(restore(2, [], Schema.decodeSync(Entry)(saved)))
      const proposal = task(restored, "spec")
      expect(entry(restored)).toEqual(saved)
      expect(proposal.status).toBe("waiting")
      expect(isCompleteSpecification(proposal.result, restored.structured)).toBe(allowed)
      const next = Effect.runSync(
        advance(restored, [{ type: "correct", attempt: 1, reason: "Préciser", taskId: "spec" }]),
      )
      expect(task(next, "spec").status).toBe("pending")
      expect(outcome(restored, proposal, "analyst", message(result.evidence))).toEqual([
        { type: "succeed", taskId: "spec", assignee: "analyst", attempt: 1, version: "v1", result },
      ])
      expect(questionsOf(restored)).toEqual({})
    }
  },
)

test("reopening a scope discussion restores its exchanges without deciding or resuming", () => {
  const start = { type: "start" as const, taskId: "spec", assignee: "analyst" }
  const running = Effect.runSync(advance(fresh("ticket"), [start]))
  const change = { status: "scope_change", question: "Synchroniser ?", context: "Autre appareil" }
  const reply = message(JSON.stringify(change))
  const pending = Effect.runSync(
    advance(running, outcome(running, task(running, "spec"), "analyst", reply)),
  )
  const job = { jobId: "ticket/spec/1", agentId: "analyst" }
  const dialogue = { prompt: "Quel impact ?", reply: "Serveur requis." }
  const saved = {
    ...entry(pending),
    exchanges: [
      { ...job, id: "first", ...dialogue },
      { ...job, id: "next", prompt: "Et hors ligne ?" },
    ],
  }
  const restored = Effect.runSync(restore(3, [], Schema.decodeSync(Entry)(saved)))
  expect(entry(restored)).toEqual(saved)
  expect(questionsOf(restored)).toEqual({
    questions: [
      {
        ...job,
        taskId: "spec",
        attempt: 1,
        scopeChange: true,
        question: change.question,
        context: change.context,
        dialogue: [dialogue],
        discussing: true,
      },
    ],
  })
  const waiting = task(restored, "spec")
  expect(waiting.status).toBe("input")
  expect(outcome(restored, waiting, "analyst", reply)).toMatchObject([
    { type: "ask", result: waiting.result },
  ])
  const instructions = prompt(restored, task(restored, "dev"))
  expect(instructions).not.toContain(change.question)
  expect(instructions).not.toContain(dialogue.reply)
})

test("keeping the current scope carries the explicit decision into the next attempt after replay", () => {
  const assignment = { taskId: "spec", assignee: "analyst" }
  const start = { type: "start" as const, ...assignment }
  const running = Effect.runSync(advance(fresh("ticket"), [start]))
  const change = { status: "scope_change", question: "Synchroniser les brouillons ?" }
  const reply = message(JSON.stringify(change))
  const resumed = Effect.runSync(
    advance(running, [
      ...outcome(running, task(running, "spec"), "analyst", reply),
      { type: "answer", ...assignment, attempt: 1, answer: keepScope },
      start,
    ]),
  )
  const restored = Effect.runSync(restore(3, [], entry(resumed)))
  const next = task(restored, "spec")
  expect(next).toMatchObject({ status: "running", attempt: 2, clarifications: 1 })
  expect(questionsOf(restored)).toEqual({
    answers: [{ agentId: "analyst", jobId: "ticket/spec/1", answer: keepScope }],
  })
  const instructions = prompt(restored, next)
  expect(instructions).toContain(change.question)
  expect(instructions).toContain(keepScope)
})

test("only paired decisions from this ticket reach later prompts after replay", () => {
  const scope = { taskId: "scope", assignee: "a" }
  const quality = { taskId: "quality", assignee: "b" }
  const current = Effect.runSync(
    advance(run, [
      { type: "start", ...scope },
      { type: "start", ...quality },
      { type: "ask", ...scope, attempt: 1, result: { question: "Stockage ?" } },
      { type: "ask", ...quality, attempt: 1, result: { question: "Question sans réponse" } },
      { type: "answer", ...scope, attempt: 1, answer: "Disque local" },
      { type: "start", ...scope },
      { type: "ask", ...scope, attempt: 2, result: { question: "Durée ?" } },
      { type: "answer", ...scope, attempt: 2, answer: "Trois jours" },
    ]),
  )
  const replay = Effect.runSync(restore(1, [], entry(current)))
  for (const id of ["scope", "spec", "dev", "tests", "review"]) {
    const text = prompt(replay, task(replay, id))
    expect(text).toContain("Stockage ?")
    expect(text).toContain("Disque local")
    expect(text).toContain("Durée ?")
    expect(text).toContain("Trois jours")
    expect(text).not.toContain("Question sans réponse")
  }
  const other = fresh("ticket-B")
  const separate = { ...other, history: [entry(current)] }
  expect(prompt(separate, task(other, "spec"))).not.toContain("Disque local")
})

test("the actual ask and answer survive replay, then a new specification can be approved", () => {
  const assignment = { taskId: "spec", assignee: "analyst" }
  const start = { type: "start" as const, ...assignment }
  const running = Effect.runSync(advance(fresh("ticket"), [start]))
  const actions = outcome(running, task(running, "spec"), "analyst", message(doubt))
  const pending = Effect.runSync(advance(running, actions))
  const waiting = task(pending, "spec")
  expect(waiting.status).toBe("input")
  expect(isCompleteSpecification(waiting.result, true)).toBe(false)
  const resumed = Effect.runSync(
    advance(pending, [
      { type: "answer", ...assignment, attempt: waiting.attempt, answer: "Oui, au démarrage." },
      start,
    ]),
  )
  const current = Effect.runSync(restore(1, [], entry(resumed)))
  const next = task(current, "spec")
  expect(prompt(current, next)).toContain("Oui, au démarrage.")
  const reply = message(JSON.stringify(spec))
  const finished = Effect.runSync(advance(current, outcome(current, next, "analyst", reply)))
  const replay = Effect.runSync(restore(2, [], entry(finished)))
  const proposal = task(replay, "spec")
  expect(proposal.status).toBe("waiting")
  expect(proposal.version).toBe("v2")
  expect(isCompleteSpecification(proposal.result, replay.structured)).toBe(true)
  expect(outcome(replay, proposal, "analyst", reply)[0]).toMatchObject({
    type: "succeed",
    result: proposal.result,
  })
})

test("commit requests still need a valid path list, a null revision and an unambiguous report", () => {
  const request = {
    revision: null,
    evidence: "Index Git inaccessible",
    commitPaths: ["src/editor.ts"],
  }
  const valid = message(JSON.stringify(request))
  expect(requestedPaths(valid)).toEqual(request.commitPaths)
  expect(prompt(run, task(run, "dev"), true)).toContain("commitPaths")
  expect(outcome(run, task(run, "dev"), "dev", valid)[0]?.type).toBe("fail")
  expect(
    outcome(run, task(run, "dev"), "dev", valid, "abc1234").map((event) => event.type),
  ).toEqual(["succeed", "prove"])
  for (const patch of [
    { revision: "abc1234" },
    { commitPaths: [] },
    { commitPaths: [" "] },
    { commitPaths: Array.from({ length: 33 }, (_, i) => String(i)) },
    { status: "needs_input", question: doubt },
    { status: "scope_change", question: doubt },
    { status: "blocked", reason: "Stop" },
    { evidence: doubt },
    { question: doubt },
  ])
    expect(requestedPaths(message(JSON.stringify({ ...request, ...patch })))).toBeUndefined()
})

test("a question cannot request a commit or certify a saved revision", () => {
  const request = {
    revision: null,
    evidence: "Index Git inaccessible",
    commitPaths: ["src/editor.ts"],
  }
  for (const patch of [
    { openQuestions: ["Quel format ?"] },
    { context: "Quel format ?" },
    { evidence: "Quel format ?!" },
    { evidence: "Quel format ?…" },
    { status: "scope_change", question: "Étendre l’export" },
    { status: "needs_input", question: "Choisir le format" },
  ]) {
    const reply = message("```json\n" + JSON.stringify({ ...request, ...patch }) + "\n```")
    expect(requestedPaths(reply)).toBeUndefined()
    const actions = outcome(run, task(run, "dev"), "child", reply, "abc1234")
    expect(actions).toHaveLength(1)
    expect(actions[0]?.type).toBe("evidence" in patch ? "ask" : "fail")
  }
})

test("only matching command evidence and verdicts on the current revision can advance or request a fix", () => {
  const revision = "abc1234"
  const specRun = fresh("delivery")
  const started = Effect.runSync(
    advance(specRun, [{ type: "start", taskId: "spec", assignee: "analyst" }]),
  )
  const ready = Effect.runSync(
    advance(started, [
      ...outcome(started, task(started, "spec"), "analyst", message(JSON.stringify(spec))),
      {
        type: "prove",
        taskId: "spec",
        version: "v1",
        attempt: 1,
        gate: "approval",
        by: "user",
        evidence: "receipt",
      },
      { type: "start", taskId: "dev", assignee: "developer" },
    ]),
  )
  const built = Effect.runSync(
    advance(ready, outcome(ready, task(ready, "dev"), "developer", message(development(revision)))),
  )
  expect(respond("dev", development(revision), built)[0]?.type).toBe("fail")
  const verify = (version: string, code: number) =>
    outcome(built, task(built, "tests"), "tester", { ...turn("checks"), ...checks(version, code) })
  expect(verify(revision, 0).map((event) => event.type)).toEqual(["succeed", "prove"])
  const ambiguous = { revision, evidence: "ok", openQuestions: ["Quel format ?"] }
  const tests = JSON.stringify({ ...ambiguous, command: "bun test", exitCode: 0 })
  const checked = { ...turn("checks"), ...checks(revision, 0) }
  const mixed = { ...checked, items: [...checked.items, ...message(tests).items] }
  expect(outcome(built, task(built, "tests"), "tester", mixed)[0]?.type).toBe("fail")
  const verdict = JSON.stringify({ ...ambiguous, approved: true })
  expect(respond("review", verdict, built)[0]?.type).toBe("fail")
  const missing = JSON.stringify({ revision, command: "bun test", exitCode: 0, evidence: "ok" })
  expect(respond("tests", missing, built)[0]?.type).toBe("fail")
  for (const [event] of [
    verify("abc1235", 1),
    respond("review", review("abc1235", false), built),
  ]) {
    if (event?.type !== "fail") throw new Error("Expected revision mismatch")
    expect(feedback(event)).toBe(false)
  }
  for (const [event] of [verify(revision, 1), respond("review", review(revision, false), built)]) {
    if (event?.type !== "fail") throw new Error("Expected negative verdict")
    expect(feedback(event)).toBe(true)
  }
  expect(respond("review", review(revision, true), built).map((event) => event.type)).toEqual([
    "succeed",
    "prove",
  ])
})
