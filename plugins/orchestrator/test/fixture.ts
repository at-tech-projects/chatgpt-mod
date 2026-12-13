import {
  Anchors,
  SessionError,
  type Sessions,
  type SessionTurn,
  type Storage,
} from "@chatgpt-mod/sdk"
import { fakeStorage, testCore } from "@chatgpt-mod/sdk/testing"
import { act, fireEvent, within } from "@testing-library/react"
import { Effect } from "effect"

// Preserve the original single-ticket UI as a regression fixture only.
import { plugin } from "./pilot/entry.tsx"
import { child, page, turn } from "./turns.ts"

const unavailable = new SessionError({ reason: "unavailable", message: "lost reply" })

export const fixture = (storage: Storage["Service"] = fakeStorage()) => {
  const starts: { id: string; text: string; turn: SessionTurn }[] = []
  const stops: string[][] = []
  const steering: string[][] = []
  const resumes: string[] = []
  const parents: string[] = []
  const options = { agents: [child("writer"), child("checker")], lost: false, revoked: "" }
  const open = async (overrides: Partial<Sessions["Service"]> = {}) => {
    const core = testCore({
      storage,
      sessions: {
        read: (id) =>
          Effect.succeed(
            id === options.revoked
              ? child(id, { canAcceptDirectInput: false })
              : (options.agents.find((agent) => agent.id === id) ??
                  child(id, { parentThreadId: null })),
          ),
        children: (id) => {
          parents.push(id)
          return Effect.succeed(page(options.agents))
        },
        resume: (id) => {
          resumes.push(id)
          const agent = options.agents.find((item) => item.id === id)
          if (agent === undefined || options.lost) return Effect.fail(unavailable)
          const thread = child(id, {
            ...agent,
            status: { type: "idle" },
            canAcceptDirectInput: true,
          })
          options.agents = options.agents.map((item) => (item.id === id ? thread : item))
          return Effect.succeed({
            thread,
            turnsBackwardsCursor: null,
            itemsBackwardsCursor: null,
            collaborationMode: null,
          })
        },
        startTurn: (id, text) => {
          const next = turn("opaque-" + String(starts.length + 17))
          starts.push({ id, text, turn: next })
          return options.lost ? Effect.fail(unavailable) : Effect.succeed(next)
        },
        listTurns: (id) =>
          Effect.succeed(page(starts.filter((item) => item.id === id).map((item) => item.turn))),
        steerTurn: (id, turnId, text) => {
          steering.push([id, turnId, text])
          return Effect.succeed(turnId)
        },
        interruptTurn: (id, turnId) => {
          stops.push([id, turnId])
          return Effect.void
        },
        ...overrides,
      },
      sessionWorkflow: (threadId) => ({
        goal: {
          read: () =>
            Effect.succeed({
              threadId,
              objective: "Objectif " + threadId,
              status: "active",
              tokenBudget: null,
              tokensUsed: 0,
              timeUsedSeconds: 0,
              createdAt: 1,
              updatedAt: 1,
            }),
        },
      }),
    })
    const { close } = await core.start(plugin)
    core.showChat("A")
    const toolbar = required(core.anchor(Anchors.Composer.Toolbar.id))
    await click(within(toolbar).getByRole("button", { name: "Orchestrator" }))
    return { core, close, ...actions(core) }
  }
  const last = () => {
    const request = starts.at(-1)
    if (request === undefined) throw new Error("Missing delegation")
    return request
  }
  const finish = async (core: Core, report: string, extra: Partial<SessionTurn> = {}) => {
    const request = last()
    request.turn = {
      ...request.turn,
      status: "completed",
      items: [{ kind: "agent-message", id: "message", text: report }],
      ...extra,
    }
    await emit(core, request.id, request.turn)
  }
  return { open, last, starts, stops, steering, resumes, options, parents, finish }
}

type Core = ReturnType<typeof testCore>
export const required = (element: HTMLElement | null) => {
  if (element === null) throw new Error("Missing plugin view")
  return element
}
export const click = async (element: HTMLElement) => {
  await act(() => {
    fireEvent.click(element)
    return Promise.resolve()
  })
}
export const emit = async (core: Core, threadId: string, value: SessionTurn) => {
  await act(() => {
    core.sessions.emit({ kind: "turn-completed", threadId, turn: value })
    return Promise.resolve()
  })
}
const actions = (core: Core) => {
  const view = () => required(core.surface.view())
  const button = (name: string | RegExp) => within(view()).getByRole("button", { name })
  const press = async (name: string | RegExp) => {
    await click(button(name))
  }
  const edit = (name: string, value: string) => {
    fireEvent.input(within(view()).getByRole("textbox", { name }), { target: { value } })
  }
  const choose = async (agent: string) => {
    await click(within(view()).getByRole("combobox"))
    await click(within(document.body).getByRole("option", { name: new RegExp(agent, "u") }))
  }
  const delegate = async (agent: string) => {
    await choose(agent)
    await press(/^Déléguer/u)
  }
  const correct = async (reason: string) => {
    edit("Correction demandée", reason)
    await press(/^Corriger/u)
  }
  return { view, press, edit, choose, delegate, correct, button }
}
