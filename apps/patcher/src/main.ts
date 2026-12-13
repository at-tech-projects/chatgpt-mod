#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { Command } from "effect/cli"

import { macCli } from "./distributions/macos/cli.ts"
import { MacLayoutLive } from "./distributions/macos/layout.ts"
import { isMacOS } from "./distributions/macos/source.ts"
import { cli } from "./distributions/windows/cli.ts"
import { WindowsLive } from "./distributions/windows/live.ts"

// Select the command set before resolving any platform-specific configuration.
const version = { version: "0.1.0" }
if (isMacOS) {
  const macLive = MacLayoutLive.pipe(Layer.provideMerge(BunServices.layer))
  // oxlint-disable-next-line effecttsgo/strict-effect-provide -- macOS CLI entry point.
  BunRuntime.runMain(Command.run(macCli, version).pipe(Effect.provide(macLive)))
} else {
  // oxlint-disable-next-line effecttsgo/strict-effect-provide -- Store CLI entry point.
  BunRuntime.runMain(Command.run(cli, version).pipe(Effect.provide(WindowsLive)))
}
