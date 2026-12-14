import { expect, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, Layer } from "effect"

import { macStatus } from "../../src/distributions/macos/copy.ts"
import { MacLayoutLive } from "../../src/distributions/macos/layout.ts"
import { isMacOS } from "../../src/distributions/macos/source.ts"

const live = Bun.env["CHATGPT_MOD_LIVE"] === "1"
test.skipIf(!live || !isMacOS)("the installed macOS ASAR matches its bundle metadata", async () => {
  const { simulation } = await Effect.runPromise(
    macStatus.pipe(Effect.provide(MacLayoutLive.pipe(Layer.provideMerge(BunServices.layer)))),
  )
  expect(simulation.entry).toBe(".vite/build/early-bootstrap.js")
  expect(simulation.patchedHeaderHash).not.toBe(simulation.originalHeaderHash)
  expect(simulation.updaterDisabled).toBe(true)
})
