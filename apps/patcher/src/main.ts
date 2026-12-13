#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { Command } from "effect/cli"

import { cli } from "./cli.ts"
import { macCli } from "./mac-cli.ts"
import { MacLayoutLive } from "./mac-layout.ts"
import { isMacOS } from "./macos.ts"
import { WindowsLive } from "./windows.ts"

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
