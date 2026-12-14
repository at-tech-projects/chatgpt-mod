import { LOADER_FILE, PRELOAD_FILE, RENDERER_HOST_FILE } from "@chatgpt-mod/protocol"
import { Effect, FileSystem, Path } from "effect"

import { checkDirectory, fileType, readFile } from "../../filesystem/paths.ts"
import { Layout } from "../../layout.ts"
import { installationBuild, seedPlugins } from "../../registry/index.ts"
import { macInventory, removeInventory } from "./files.ts"
import { bundleSeal, signCopy } from "./integrity.ts"
import {
  bundleName,
  deliveryKey,
  macBootstrap,
  MacCopyError,
  macId,
  updaterSwitch,
} from "./layout.ts"
import { macCommand, requireStopped } from "./processes.ts"
import { detectMac, inspectMacArchive } from "./source.ts"

const signedSource =
  'anchor apple generic and identifier "com.openai.codex" and certificate leaf[subject.OU] = "2DC432GLL2"'
const verify = (bundle: string, requirement: string) =>
  macCommand("/usr/bin/codesign", ["--verify", "--deep", "--strict", "-R=" + requirement, bundle])

const archive = (bundle: string) => bundle + "/Contents/Resources/app.asar"

export const prepareMac = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const layout = yield* Layout
  const source = yield* detectMac
  const { location, headerHash } = source
  if (
    (yield* fs.realPath(location)) !== location ||
    layout.root.startsWith(location + "/") ||
    location.startsWith(layout.root + "/") ||
    location === layout.root
  )
    return yield* new MacCopyError({
      message: "Source and mod home must be separate, canonical directories",
    })
  yield* verify(location, signedSource)
  const stub = macBootstrap(layout.root, layout.loaderDir + "/" + LOADER_FILE)
  yield* bundleSeal(location)
  const patched = yield* inspectMacArchive(yield* readFile(archive(location)), headerHash, stub)
  const key = yield* deliveryKey(source, patched.patchedHeaderHash)
  return { source, patched, bundle: layout.appDir(key) }
})

type Plan = Effect.Success<typeof prepareMac>

/** The bootstrap turns Sparkle off only if the build still reads the switch. */
export const requireDisabledUpdater = (plan: Plan) =>
  plan.patched.updaterDisabled
    ? Effect.void
    : Effect.fail(
        new MacCopyError({
          message:
            "This build no longer reads " +
            updaterSwitch +
            ". The copy could start the official updater. Update the patcher for this build.",
        }),
      )

const verifyCopy = (bundle: string, plan: Plan) =>
  Effect.gen(function* () {
    yield* checkDirectory(bundle + "/Contents/Resources")
    const seal = yield* bundleSeal(bundle)
    if (seal.entries["Resources/app.asar"]?.hash !== plan.patched.patchedHeaderHash)
      return yield* new MacCopyError({
        message: "Installed header hash differs from the planned copy",
      })
    yield* verify(bundle, 'identifier "' + macId + '"')
    if (!Bun.deepEquals(yield* readFile(archive(bundle)), plan.patched.bytes))
      return yield* new MacCopyError({ message: "Installed ASAR differs from the planned copy" })
  })

export const verifyInstalledMac = (plan: Plan) =>
  Effect.gen(function* () {
    if ((yield* fileType(plan.bundle)) !== "Directory")
      return yield* new MacCopyError({ message: "Run chatgpt-mod install for this build first" })
    yield* verifyCopy(plan.bundle, plan)
  })

export const macStatus = Effect.gen(function* () {
  const plan = yield* prepareMac
  const { location, version, build } = plan.source
  const { entry, originalHeaderHash, patchedHeaderHash, updaterDisabled } = plan.patched
  const installed = (yield* fileType(plan.bundle)) !== undefined
  if (installed) yield* verifyInstalledMac(plan)
  return {
    location,
    version,
    build,
    installed: installed ? plan.bundle : null,
    simulation: { entry, originalHeaderHash, patchedHeaderHash, updaterDisabled },
  }
})

const copyBundle = (plan: Plan) =>
  Effect.gen(function* () {
    const { bundle } = plan
    const path = yield* Path.Path
    const fs = yield* FileSystem.FileSystem
    const { root } = yield* Layout
    if ((yield* fileType(path.dirname(bundle))) !== undefined)
      return yield* verifyInstalledMac(plan)
    const stage = yield* fs.makeTempDirectory({ directory: root, prefix: ".prepare-" })
    yield* publishBundle(plan, stage).pipe(
      Effect.onError(() =>
        macInventory(stage).pipe(
          Effect.flatMap(removeInventory),
          Effect.catch((error) => Effect.logWarning(error.message)),
        ),
      ),
    )
  })

const publishBundle = (plan: Plan, stage: string) =>
  Effect.gen(function* () {
    const { bundle, source, patched } = plan
    const path = yield* Path.Path
    const fs = yield* FileSystem.FileSystem
    const copy = path.join(stage, bundleName)
    yield* Effect.logInfo("Preparing isolated macOS bundle in " + stage)
    yield* macCommand("/usr/bin/ditto", [source.location, copy])
    yield* verify(copy, signedSource)
    yield* checkDirectory(copy + "/Contents/Resources")
    const seal = yield* bundleSeal(copy)
    yield* fs.writeFile(archive(copy), patched.bytes)
    const edits = [
      "Set :CFBundleIdentifier " + macId,
      "Set :CrProductDirName " + macId,
      "Set :CFBundleName ChatGPT Mods",
      "Set :CFBundleDisplayName ChatGPT Mods",
      "Delete :CFBundleURLTypes",
      "Delete :CFBundleDocumentTypes",
      "Set :ElectronAsarIntegrity:Resources/app.asar:hash " + patched.patchedHeaderHash,
    ]
    yield* macCommand("/usr/libexec/PlistBuddy", [
      ...edits.flatMap((edit) => ["-c", edit]),
      copy + "/Contents/Info.plist",
    ])
    yield* signCopy(copy, seal, patched.patchedHeaderHash)
    yield* verifyCopy(copy, plan)
    yield* fs.rename(stage, path.dirname(bundle))
  })

export const installMac = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const { root, loaderDir, distLoaderDir, pluginsDir } = yield* Layout
  yield* requireStopped
  yield* checkDirectory(loaderDir)
  yield* checkDirectory(pluginsDir)
  const dist = (yield* Path.Path).dirname(distLoaderDir)
  if ((yield* fileType(dist + "/registry.json")) !== "File")
    return yield* new MacCopyError({ message: "Run bun run build to create the signed registry" })
  const { bundles } = yield* installationBuild
  const files = yield* Effect.forEach([LOADER_FILE, RENDERER_HOST_FILE, PRELOAD_FILE], (name) =>
    readFile(distLoaderDir + "/" + name).pipe(Effect.map((bytes) => ({ name, bytes }))),
  )
  const plan = yield* prepareMac
  yield* requireDisabledUpdater(plan)
  yield* fs.makeDirectory(root, { recursive: true, mode: 0o700 })
  yield* copyBundle(plan)
  yield* fs.makeDirectory(loaderDir, { recursive: true, mode: 0o700 })
  for (const { name, bytes } of files) {
    const temp = loaderDir + "/." + crypto.randomUUID()
    yield* fs.writeFile(temp, bytes, { flag: "wx" })
    yield* fs.rename(temp, loaderDir + "/" + name)
  }
  const seeded = yield* seedPlugins(bundles)
  return {
    bundle: plan.bundle,
    version: plan.source.version,
    build: plan.source.build,
    seeded,
    pluginsDir,
  }
})
