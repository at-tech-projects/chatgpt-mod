import { BunServices } from "@effect/platform-bun"
import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"

import { LayoutLive } from "./layout.ts"
import { AppProbeLive } from "./probe.ts"
import { AppProcessesLive } from "./processes.ts"
import { LivePipesLive } from "./shared-config.ts"
import { StoreAppLive } from "./store.ts"

export const WindowsLive = Layer.mergeAll(
  LayoutLive,
  StoreAppLive,
  AppProcessesLive,
  LivePipesLive,
  AppProbeLive.pipe(Layer.provide(FetchHttpClient.layer)),
).pipe(Layer.provideMerge(BunServices.layer))
