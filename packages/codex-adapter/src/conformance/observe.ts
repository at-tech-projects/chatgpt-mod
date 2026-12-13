import { Effect, Schema } from "effect"

import type { makeCodexServices } from "../codex-services.ts"
import type { BuildProfile } from "../profiles.ts"
import type { Traffic } from "../traffic/channel.ts"
import { ThreadFlags } from "../traffic/protocol.ts"
import type { RpcCalls } from "../traffic/rpc-port.ts"
import { makeScenes } from "./scenes.ts"

/** Traffic the core has decoded since it started: proof that its decoders match the build. */
export interface Observed {
  readonly rpc: Map<string, number>
  window: number
  /** thread/started notifications whose flags (ephemeral, parent) decoded. */
  threads: number
}

const isThreadFlags = Schema.is(ThreadFlags)

const observeTraffic = (rpc: RpcCalls, traffic: Traffic) =>
  Effect.gen(function* () {
    const observed: Observed = { rpc: new Map(), window: 0, threads: 0 }
    yield* rpc.listen((method) => {
      observed.rpc.set(method, (observed.rpc.get(method) ?? 0) + 1)
    })
    const count = () => {
      observed.window += 1
    }
    yield* traffic.notifications(count)
    yield* traffic.notifications((method, params) => {
      if (method === "thread/started" && isThreadFlags(params)) observed.threads += 1
    })
    yield* traffic.results(count)
    return observed
  })

export type ProbeServices = Effect.Success<ReturnType<typeof makeCodexServices>>

/** Subscribe once at setup. The read-only request stays lazy until the probe actually runs. */
export const observeCore = (doc: Document, profile: BuildProfile, core: ProbeServices) =>
  Effect.gen(function* () {
    const observed = yield* observeTraffic(core.rpc, core.traffic)
    const request = core.traffic.request(profile.conformance.request, {}).pipe(
      Effect.as(null),
      Effect.catch((error) => Effect.succeed(error.message)),
      Effect.timeoutOrElse({
        duration: "5 seconds",
        orElse: () => Effect.succeed("no response in 5 s"),
      }),
    )
    return { observed, request, scenes: makeScenes(doc, profile), approvals: core.approvals.seen }
  })
