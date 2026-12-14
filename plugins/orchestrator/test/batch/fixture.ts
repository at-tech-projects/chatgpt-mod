import {
  AGENT_PROVISION_PROMPT,
  type AgentWorktrees,
  openAgentEvidence,
  PluginContext,
  SessionError,
  type SessionProtection,
  Sessions,
  type SessionTurn,
  SessionWorkflow,
  Storage,
  type TrackerSource,
  type TrackerTicket,
} from "@chatgpt-mod/sdk"
import { fakeStorage, makeTestSessions, makeTestSessionWorkflow } from "@chatgpt-mod/sdk/testing"
import { Effect } from "effect"

import { openBatch } from "../../src/batch/batch.ts"
import type { TicketCheck } from "../../src/tracking/ticket-check.ts"
import { child, page, turn } from "../turns.ts"

export const ticket = (id: string): TrackerTicket => ({
  id,
  version: "v1",
  title: "Ticket " + id,
  body: "Objectif " + id,
  state: "open",
})

const lost = new SessionError({ reason: "unavailable", message: "lost reply" })
const spawn = (id: string, agent: string): SessionTurn => ({
  ...turn(id),
  status: "completed",
  items: [
    { kind: "user-message", id: "request", text: AGENT_PROVISION_PROMPT },
    {
      kind: "agent-call",
      id: "spawn",
      tool: "spawnAgent",
      status: "completed",
      senderThreadId: "A",
      receiverThreadIds: [agent],
      agentsStates: {},
    },
  ],
})

export const fixture = (storage = fakeStorage()) => {
  const calls: { agent: string; text: string; turn: SessionTurn }[] = []
  const provisions: SessionTurn[] = []
  const actions: string[][] = []
  const guard = { protection: 0, reservations: 0 }
  const options = {
    protected: true,
    authorized: true,
    parent: "A",
    child: "",
    lost: "",
    project: "project",
    revokeOnSpawn: false,
    unavailableTree: "",
    owner: "",
    head: "0000000",
  }
  const { service } = makeTestSessions({
    protection: () =>
      Effect.sync((): SessionProtection => {
        guard.protection++
        return {
          status: options.protected ? "protected" : "blocked",
          chatId: options.parent,
          reason: "",
        }
      }),
    requireDelegation: () =>
      Effect.sync(() => {
        guard.reservations++
      }),
    read: (id) =>
      Effect.succeed(
        child(id, {
          parentThreadId: id === "A" ? null : "A",
          projectId: options.project,
        }),
      ),
    requestAgent: (parent) =>
      Effect.gen(function* () {
        if (parent !== "A") return yield* lost
        const n = String(provisions.length + 1)
        const next = spawn("parent-" + n, options.child || "child-" + n)
        provisions.push(next)
        if (options.revokeOnSpawn) options.protected = false
        if (options.lost === "spawn") return yield* lost
        return next
      }),
    listTurns: (id) =>
      Effect.succeed(
        page(
          id === "A"
            ? provisions
            : calls.filter((entry) => entry.agent === id).map((entry) => entry.turn),
        ),
      ),
    startTurn: (agent, text) =>
      Effect.gen(function* () {
        const next = turn("turn-" + String(calls.length + 1))
        calls.push({ agent, text, turn: next })
        if (options.lost === "dispatch") return yield* lost
        return next
      }),
    steerTurn: (id, turnId, text) => {
      actions.push(["steer", id, turnId, text])
      return Effect.succeed(turnId)
    },
    interruptTurn: (id, turnId) => {
      actions.push(["stop", id, turnId])
      return Effect.void
    },
  })

  const bases = new Map<string, string>()
  const tree = (agentId: string, key: string) =>
    agentId === options.unavailableTree
      ? Effect.fail("Worktree indisponible")
      : Effect.succeed({
          _tag: "Ready" as const,
          cwd: "/worktrees/" + agentId,
          branch: key,
          head: options.head,
          base: bases.get(agentId) ?? options.head,
          origin: bases.get(agentId) ?? options.head,
        })
  const trees: AgentWorktrees = {
    available: Effect.sync(() => options.authorized),
    acquire: (id, key) => {
      bases.set(id, options.head)
      return tree(id, key)
    },
    check: tree,
    preflight: tree,
    finish: () => Effect.die("Unexpected archive"),
    previewCommit: () => Effect.die("Unexpected commit preview"),
    commit: () => Effect.die("Unexpected commit"),
    commitReceipt: () => Effect.die("Unexpected receipt"),
    owner: () => Effect.succeed(options.owner || undefined),
    retained: Effect.succeed([]),
    integrate: () => Effect.die("Unexpected integration"),
    shelve: () => Effect.succeed(null),
    features: Effect.succeed(new Set()),
    checkpoint: () => Effect.die("Unexpected checkpoint"),
    parkIgnored: () => Effect.succeed(null),
    inspectSaved: () => Effect.die("Unexpected inspection"),
    savedChanges: () => Effect.succeed([]),
    dropSaved: () => Effect.die("Unexpected removal"),
  }
  const open = (concurrency = 3, source?: TrackerSource, assertTickets?: TicketCheck) =>
    openAgentEvidence({ chatId: "A", projectId: options.project }).pipe(
      Effect.flatMap((evidence) =>
        openBatch(
          "A",
          source ?? { kind: "sqlite" },
          concurrency,
          { trees, evidence, ...(assertTickets && { assertTickets }) },
          options.project,
        ),
      ),
      Effect.provideService(Storage, storage),
      Effect.provideService(Sessions, service),
      Effect.provideService(SessionWorkflow, makeTestSessionWorkflow().service),
      Effect.provideService(PluginContext, {
        id: "orchestrator",
        name: "Orchestrator",
        publish: () => Effect.void,
      }),
      Effect.scoped,
    )
  const finish = (text: string, patch: Partial<SessionTurn> = {}, index = -1) => {
    const call = calls.at(index)
    if (!call) throw new Error("Missing child turn at " + String(index))
    call.turn = {
      ...call.turn,
      status: "completed",
      items: [{ kind: "agent-message", id: "msg", text }],
      ...patch,
    }
  }
  return { open, finish, guard, calls, provisions, actions, options, service }
}
