import { Config, Effect, Path, Schema } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { patchMainEntry } from "../../archive/patch-entry.ts"
import { AsarFormatError } from "../../errors.ts"
import { updaterSwitch } from "./layout.ts"

// Bun reports MacIntel on both Apple Silicon and Intel Macs.
export const isMacOS = navigator.platform === "MacIntel"

const decoder = new TextDecoder()
// Build 26.1209 minifies the gate to "false"!==a.CODEX_SPARKLE_ENABLED in its main entry.
const switchGate = new RegExp(
  String.raw`(["'])false\1\s*!==?\s*[\w$.?]*\b${updaterSwitch}\b|\b${updaterSwitch}\s*!==?\s*(["'])false\2`,
  "u",
)

/** True when the main entry still compares the updater switch with "false". */
export const readsUpdaterSwitch = (entry: string) => switchGate.test(entry)

class MacBundleError extends Schema.TaggedError<
  MacBundleError,
  { readonly brand: unique symbol }
>()("MacBundleError", { message: Schema.String }) {}

const Metadata = Schema.fromJsonString(
  Schema.Struct({
    CFBundleIdentifier: Schema.Literal("com.openai.codex"),
    CFBundleShortVersionString: Schema.NonEmptyString,
    CFBundleVersion: Schema.NonEmptyString,
    ElectronAsarIntegrity: Schema.Struct({
      "Resources/app.asar": Schema.Struct({
        algorithm: Schema.Literal("SHA256"),
        hash: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/iu)),
      }),
    }),
  }),
)

export const readMacMetadata = (json: string) =>
  Schema.decodeEffect(Metadata)(json).pipe(
    Effect.mapError(
      () =>
        new MacBundleError({
          message:
            "Expected com.openai.codex with a version and SHA256 for Resources/app.asar in Info.plist",
        }),
    ),
    Effect.map((info) => ({
      version: info.CFBundleShortVersionString,
      build: info.CFBundleVersion,
      headerHash: info.ElectronAsarIntegrity["Resources/app.asar"].hash.toLowerCase(),
    })),
  )

export const detectMac = Effect.gen(function* () {
  const path = yield* Path.Path
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const bundle = yield* Config.String("CHATGPT_MOD_BUNDLE").pipe(
    Config.withDefault("/Applications/ChatGPT.app"),
  )
  const location = path.resolve(bundle)
  const plist = path.join(location, "Contents", "Info.plist")
  const command = ChildProcess.make("/usr/bin/plutil", ["-convert", "json", "-o", "-", plist])
  const info = yield* spawner.string(command).pipe(
    Effect.flatMap(readMacMetadata),
    Effect.mapError(
      (error) =>
        new MacBundleError({
          message: `${plist}: ${error.message}. Set CHATGPT_MOD_BUNDLE to the Codex .app path.`,
        }),
    ),
  )
  return { location, ...info }
})

export const inspectMacArchive = (
  bytes: Uint8Array,
  headerHash: string,
  transform: (entry: Uint8Array) => Uint8Array,
) =>
  Effect.gen(function* () {
    let entry: Uint8Array = new Uint8Array()
    const patched = yield* patchMainEntry(bytes, (source) => {
      entry = source
      return transform(source)
    })
    if (patched.originalHeaderHash !== headerHash) {
      return yield* new AsarFormatError({ message: "app.asar header does not match Info.plist" })
    }
    return { ...patched, updaterDisabled: readsUpdaterSwitch(decoder.decode(entry)) }
  })
