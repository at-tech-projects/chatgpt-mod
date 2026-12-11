import { Effect, Schema } from "effect"

import { ThreadFlags } from "../protocol.ts"
import type { RpcCalls } from "../rpc-port.ts"
import type { Traffic } from "../traffic.ts"

/** Traffic the core has decoded since it started: proof that its decoders match the build. */
export interface Observed {
  readonly rpc: Map<string, number>
  window: number
  /** thread/started notifications whose flags (ephemeral, parent) decoded. */
  threads: number
}

const isThreadFlags = Schema.is(ThreadFlags)

export const observeTraffic = (rpc: RpcCalls, traffic: Traffic) =>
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
