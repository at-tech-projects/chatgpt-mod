import { BunServices } from "@effect/platform-bun"
import { Layer } from "effect"
import { FetchHttpClient } from "effect/http"

import { AppProbeLive } from "../../qualification/probe.ts"
import { WindowsLayoutLive } from "./layout.ts"
import { AppProcessesLive } from "./processes.ts"
import { LivePipesLive } from "./shared-config.ts"
import { StoreAppLive } from "./store.ts"

export const WindowsLive = Layer.mergeAll(
  WindowsLayoutLive,
  StoreAppLive,
  AppProcessesLive,
  LivePipesLive,
  AppProbeLive.pipe(Layer.provide(FetchHttpClient.layer)),
).pipe(Layer.provideMerge(BunServices.layer))
