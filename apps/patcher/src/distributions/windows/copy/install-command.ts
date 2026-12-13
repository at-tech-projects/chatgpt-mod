import { Console, Effect, Option } from "effect"
import { Command, Flag } from "effect/cli"

import { Layout } from "../../../layout.ts"
import { readManifest } from "../manifest.ts"
import { DOCTOR_PORT, doctor } from "./doctor.ts"
import { install } from "./install.ts"

const print = (value: unknown) => Console.log(JSON.stringify(value, null, 2))

/** Install, then check the build when it is new (another Store version than the last install). */
const installAndCheck = (options: { readonly force: boolean; readonly skipDoctor: boolean }) =>
  Effect.gen(function* () {
    const previous = yield* readManifest((yield* Layout).manifestFile)
    const manifest = yield* install({ force: options.force })
    yield* print(manifest)
    const isNew = Option.match(previous, {
      onNone: () => true,
      onSome: (known) => known.storeVersion !== manifest.storeVersion,
    })
    if (!isNew || options.skipDoctor) return
    const report = yield* doctor({ port: DOCTOR_PORT, attach: false, dev: false, fidelity: false })
    yield* print(report)
  })

export const installCommand = Command.make(
  "install",
  {
    force: Flag.Boolean("force").pipe(
      Flag.withDescription("Copy the app folder again"),
      Flag.withDefault(false),
    ),
    skipDoctor: Flag.Boolean("skip-doctor").pipe(
      Flag.withDescription("Do not check a new Codex build after installing it"),
      Flag.withDefault(false),
    ),
  },
  installAndCheck,
).pipe(Command.withDescription("Create or refresh the patched copy for the current Store version"))
