#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { Command } from "effect/cli"
import { FetchHttpClient } from "effect/http"

import { cli } from "./cli.ts"
import { LayoutLive } from "./layout.ts"
import { AppProbeLive } from "./probe.ts"
import { AppProcessesLive } from "./processes.ts"
import { LivePipesLive } from "./shared-config.ts"
import { StoreAppLive } from "./store.ts"

const PatcherLive = Layer.mergeAll(
  LayoutLive,
  StoreAppLive,
  AppProcessesLive,
  LivePipesLive,
  AppProbeLive.pipe(Layer.provide(FetchHttpClient.layer)),
).pipe(Layer.provideMerge(BunServices.layer))

// Application entry point: every layer is composed and provided here, once.
// oxlint-disable-next-line effecttsgo/strict-effect-provide
BunRuntime.runMain(Command.run(cli, { version: "0.1.0" }).pipe(Effect.provide(PatcherLive)))
