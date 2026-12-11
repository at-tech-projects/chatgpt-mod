import { Effect } from "effect"

import type { RpcCalls } from "../rpc-port.ts"
import type { Traffic } from "../traffic.ts"

/** Traffic the core has decoded since it started: proof that its decoders match the build. */
export interface Observed {
  readonly rpc: Map<string, number>
  window: number
}

export const observeTraffic = (rpc: RpcCalls, traffic: Traffic) =>
  Effect.gen(function* () {
    const observed: Observed = { rpc: new Map(), window: 0 }
    yield* rpc.listen((method) => {
      observed.rpc.set(method, (observed.rpc.get(method) ?? 0) + 1)
    })
    const count = () => {
      observed.window += 1
    }
    yield* traffic.notifications(count)
    yield* traffic.results(count)
    return observed
  })
