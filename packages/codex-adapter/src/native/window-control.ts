import {
  type AppWindow,
  type Loadable,
  type Support,
  type WindowState,
  type Writable,
  writable,
} from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"

import type { CoreBridge } from "../traffic/channel.ts"

/** What the main process reports (same shape as the protocol's WindowState). */
const State = Schema.NullOr(
  Schema.Struct({
    focused: Schema.Boolean,
    minimized: Schema.Boolean,
    maximized: Schema.Boolean,
    fullScreen: Schema.Boolean,
    alwaysOnTop: Schema.Boolean,
    bounds: Schema.Struct({
      x: Schema.Finite,
      y: Schema.Finite,
      width: Schema.Finite,
      height: Schema.Finite,
    }),
  }),
)
const Changed = Schema.Struct({ window: Schema.String, state: State })

const decodeState = Schema.decodeUnknownOption(State)
const decodeChanged = Schema.decodeUnknownOption(Changed)

const NO_PRELOAD = "the chatgpt-mod preload is not loaded"

/** "current" is the sender's own window for the main process. */
const target = (window: string) => (window === "current" ? "self" : window)
const keyOf = (window: string) => (window === "self" ? "current" : window)

const unsupported = (reason: string): Support => ({ _tag: "Unsupported", reason })

const withoutBridge: AppWindow["Service"] = {
  state: () =>
    writable<Loadable<WindowState | null>>({ status: "unsupported", reason: NO_PRELOAD }),
  control: () => Effect.succeed(unsupported(NO_PRELOAD)),
}

/**
 * Windows through the bridge (docs/adr/0021): states are read once then kept current by the main
 * process events; actions are the declared ones only.
 */
export const makeAppWindow = (bridge: CoreBridge | undefined) =>
  Effect.gen(function* () {
    if (bridge === undefined) return withoutBridge
    const states = new Map<string, Writable<Loadable<WindowState | null>>>()
    const runFork = Effect.runForkWith(yield* Effect.context())
    const settle = (window: string, raw: unknown) => {
      const state = decodeState(raw)
      if (Option.isSome(state)) states.get(window)?.set({ status: "ready", value: state.value })
      return state
    }
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        bridge.on(bridge.channels.windowStateChanged, (payload) => {
          const changed = decodeChanged(payload)
          if (Option.isSome(changed)) settle(keyOf(changed.value.window), changed.value.state)
        }),
      ),
      (off) => Effect.sync(off),
    )
    const ask = (channel: string, window: string, payload: object) =>
      Effect.tryPromise(() => bridge.invoke(channel, { window: target(window), ...payload }))
    const state = (window: string) => {
      const known = states.get(window)
      if (known !== undefined) return known
      const created = writable<Loadable<WindowState | null>>({ status: "loading" })
      states.set(window, created)
      runFork(
        ask(bridge.channels.windowState, window, {}).pipe(
          Effect.map((reply) => settle(window, reply)),
          Effect.catch((error) =>
            Effect.sync(() => {
              created.set({ status: "unsupported", reason: String(error.cause) })
            }),
          ),
        ),
      )
      return created
    }
    const control: AppWindow["Service"]["control"] = (window, action) =>
      ask(bridge.channels.windowControl, window, { action }).pipe(
        Effect.map((reply): Support => {
          const decoded = settle(window, reply)
          return Option.isSome(decoded) && decoded.value !== null
            ? { _tag: "Supported" }
            : unsupported(`window ${window} is not open`)
        }),
        Effect.catch((error) => Effect.succeed(unsupported(String(error.cause)))),
      )
    return { state, control } satisfies AppWindow["Service"]
  })
