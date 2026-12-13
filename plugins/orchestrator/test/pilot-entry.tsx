import {
  Anchors,
  ConversationState,
  definePlugin,
  mount,
  PluginContext,
  replaceSurface,
  Sessions,
  SessionSurfaces,
  SessionWorkflow,
  Slots,
  Storage,
  useConversation,
  useSessionSurface,
} from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"
import { Effect, Schema } from "effect"
import { useState } from "react"

import { controller, type Controller, explain, type Launch } from "./pilot-controller.ts"
import { openPilot } from "./pilot-jobs.ts"
import { Panel } from "./pilot-panel.tsx"

interface SwitchProps {
  readonly open: (id: string) => Effect.Effect<void, Effect.Error<ReturnType<typeof activatePilot>>>
  readonly launch: Launch
}

const Toggle = ({ open, launch }: SwitchProps) => {
  const { chatId, enabled, status } = useSessionSurface("agent")
  const { running } = useConversation()
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  if (chatId === null || enabled) return null
  const activate = () => {
    setBusy(true)
    launch(
      Effect.gen(function* () {
        const result = yield* Effect.result(open(chatId))
        if (result._tag === "Failure") setMessage(explain(result.failure))
        setBusy(false)
      }),
    )
  }
  const reason = running
    ? "Un tour est en cours."
    : status === "native"
      ? ""
      : "Zone agent indisponible."
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        color="primary"
        disabled={reason !== ""}
        title={reason}
        loading={busy}
        onClick={activate}
      >
        Orchestrator
      </Button>
      {message !== "" && <span role="alert">{message}</span>}
    </>
  )
}

const activatePilot = (id: string, pilots: Map<string, Controller>, launch: Launch) =>
  Effect.gen(function* () {
    const surfaces = yield* SessionSurfaces
    const owner = yield* PluginContext
    const api = yield* openPilot(id)
    if (pilots.has(id)) return yield* Effect.fail("Orchestrator est déjà actif.")
    pilots.set(id, controller(api, launch))
    yield* Effect.addFinalizer(() => Effect.sync(() => pilots.delete(id)))
    const support = yield* surfaces.setEnabled("agent", owner, id, true)
    if (support._tag === "Unsupported") return yield* Effect.fail(support.reason)

    // The reservation outlives React mounts, including navigation away from this chat.
    yield* Effect.callback<void>((resume) => {
      const unsubscribe = surfaces.current.subscribe(() => {
        const state = surfaces.current.get()
        if (state.chatId === id && state.owner !== owner.id) resume(Effect.sync(unsubscribe))
      })
      return Effect.sync(unsubscribe)
    })
  }).pipe(Effect.scoped)

export const plugin = definePlugin({
  id: "orchestrator",
  name: "Orchestrator",
  inject: [Slots, ConversationState, SessionSurfaces, Sessions, SessionWorkflow, Storage],
  config: Schema.Struct({}),
  setup: () =>
    Effect.gen(function* () {
      const scope = yield* Effect.scope
      const services = yield* Effect.context<
        Sessions | SessionWorkflow | Storage | PluginContext | SessionSurfaces
      >()
      const sessions = yield* Sessions
      const pilots = new Map<string, Controller>()
      const launch: Launch = (work) => {
        Effect.runForkWith(services)(Effect.forkIn(scope)(work))
      }
      const open = (id: string) =>
        activatePilot(id, pilots, launch).pipe(Effect.provideContext(services))
      yield* sessions.onEvent((event) => {
        if (event.kind !== "turn-completed") return
        for (const pilot of pilots.values()) pilot.observe(event.threadId, event.turn)
      })
      yield* replaceSurface("agent", ({ chatId }) => {
        const pilot = pilots.get(chatId)
        return pilot === undefined ? null : <Panel key={chatId} pilot={pilot} />
      })
      yield* mount(Anchors.Composer.Toolbar, () => {
        const { chatId } = useConversation()
        return <Toggle key={chatId} open={open} launch={launch} />
      })
    }),
})
