import { expect, test } from "bun:test"
// oxlint-disable-next-line import/no-nodejs-modules -- runs the generated bootstrap in a sandbox
import { runInNewContext } from "node:vm"

import { BunServices } from "@effect/platform-bun"
import { Effect } from "effect"

import { digestOffset, macDigest } from "../../src/distributions/macos/integrity.ts"
import { privateKeychainSelected } from "../../src/distributions/macos/keychain.ts"
import { macBootstrap } from "../../src/distributions/macos/layout.ts"
import {
  copyProcesses,
  injectedCount,
  macEnvironment,
  macUserEnvironment,
} from "../../src/distributions/macos/processes.ts"
import {
  inspectMacArchive,
  readMacMetadata,
  readsUpdaterSwitch,
} from "../../src/distributions/macos/source.ts"
import { makeAsar } from "../support/fixtures.ts"

const root = "/Users/demo/Library/Application Support/chatgpt-mod"
const transform = macBootstrap(root, root + "/loader/loader.cjs")
const archive = makeAsar({
  "package.json": JSON.stringify({ main: "./main.js" }),
  "main.js": '"use strict";start()',
})
const metadata = {
  CFBundleIdentifier: "com.openai.codex",
  CFBundleShortVersionString: "26.1209.22210",
  CFBundleVersion: "38863",
  ElectronAsarIntegrity: {
    "Resources/app.asar": { algorithm: "SHA256", hash: archive.headerHash },
    "Resources/webview.asar": { algorithm: "SHA256", hash: "0".repeat(64) },
  },
}

test("the macOS probe checks the app archive in memory and leaves the input intact", async () => {
  const before = archive.bytes.slice()
  const info = await Effect.runPromise(readMacMetadata(JSON.stringify(metadata)))
  expect(info).toEqual({ version: "26.1209.22210", build: "38863", headerHash: archive.headerHash })
  const result = await Effect.runPromise(
    inspectMacArchive(archive.bytes, info.headerHash, transform).pipe(
      Effect.provide(BunServices.layer),
    ),
  )
  expect(result.entry).toBe("main.js")
  expect(result.originalHeaderHash).toBe(archive.headerHash)
  expect(result.patchedHeaderHash).not.toBe(archive.headerHash)
  expect(archive.bytes).toEqual(before)
})

test("a stale plist hash fails the macOS probe", async () => {
  const failure = await Effect.runPromise(
    inspectMacArchive(archive.bytes, "0".repeat(64), transform).pipe(
      Effect.flip,
      Effect.provide(BunServices.layer),
    ),
  )
  expect(failure.message).toContain("Info.plist")
})

// Excerpt of .vite/build/early-bootstrap.js in 26.1209.22210 (build 38863).
const sparkleGate =
  'c=(e,t,n,a)=>"false"!==a.CODEX_SPARKLE_ENABLED&&s.includes(e)&&t===n,' +
  'shouldIncludeSparkle:(e,t,n=process.env)=>c(e,t,"darwin",n)'

const probeUpdater = (main: string) => {
  const app = makeAsar({ "package.json": JSON.stringify({ main: "main.js" }), "main.js": main })
  return Effect.runPromise(
    inspectMacArchive(app.bytes, app.headerHash, transform).pipe(
      Effect.map((result) => result.updaterDisabled),
      Effect.provide(BunServices.layer),
    ),
  )
}

test("the macOS probe reports whether the build still reads the updater switch", async () => {
  expect(await probeUpdater('"use strict";' + sparkleGate)).toBe(true)
  expect(await probeUpdater('"use strict";start()')).toBe(false)
  expect(readsUpdaterSwitch("env.CODEX_SPARKLE_ENABLED !== 'false'")).toBe(true)
  expect(readsUpdaterSwitch('"true"!==a.CODEX_SPARKLE_ENABLED')).toBe(false)
  expect(readsUpdaterSwitch('"false"!==a.CODEX_SPARKLE_ENABLED_V2')).toBe(false)
})

const home = "/Users/demo"
test.each([
  {
    launch: "development",
    env: {
      CHATGPT_MOD_MODE: "development",
      HOME: root + "/home",
      CFFIXED_USER_HOME: root + "/home",
      CODEX_HOME: root + "/home/.codex",
      CODEX_SQLITE_HOME: root + "/home/.codex",
      CODEX_ELECTRON_USER_DATA_PATH: root + "/home/profile",
    },
  },
  {
    launch: "Finder",
    env: {
      CHATGPT_MOD_MODE: "production",
      HOME: home,
      CODEX_HOME: home + "/.codex",
      CODEX_ELECTRON_USER_DATA_PATH: root + "/user-profile",
    },
  },
])("the bootstrap turns the app updater off before Codex runs ($launch)", ({ env }) => {
  const main = '"use strict";seen(process.env.CODEX_SPARKLE_ENABLED)'
  const source = new TextDecoder().decode(transform(new TextEncoder().encode(main)))
  const fakeProcess = {
    env: { ...env, CODEX_SPARKLE_ENABLED: "true" } as Record<string, string>,
    argv: ["ChatGPT", "--user-data-dir=" + env.CODEX_ELECTRON_USER_DATA_PATH],
    exit: (code: number) => {
      throw new Error("exit " + String(code))
    },
  }
  const app = { setPath: () => null }
  const fakeRequire = (id: string) => (id === "electron" ? { app } : { start: () => null })
  const seen: Array<string | undefined> = []
  runInNewContext(source, {
    process: fakeProcess,
    require: fakeRequire,
    seen: (value: string | undefined) => {
      seen.push(value)
    },
  })
  expect(seen).toEqual(["false"])
  expect(fakeProcess.env["CODEX_SPARKLE_ENABLED"]).toBe("false")
})

test.each([
  "not a plist",
  JSON.stringify({ ...metadata, CFBundleIdentifier: "com.example.chatgpt" }),
  JSON.stringify({ ...metadata, ElectronAsarIntegrity: {} }),
  JSON.stringify({
    ...metadata,
    ElectronAsarIntegrity: {
      "Resources/app.asar": { algorithm: "SHA256", hash: "bad" },
    },
  }),
])("rejects foreign bundles and incomplete integrity metadata", async (input) => {
  expect(await Effect.runPromise(readMacMetadata(input).pipe(Effect.isFailure))).toBe(true)
})

test("macOS process selection excludes the official app, helpers, partial copies and siblings", () => {
  const path = "/app-" + "a".repeat(64) + "/ChatGPT Mods.app/Contents/MacOS/ChatGPT"
  const listing = [
    " 1 " + root + path,
    " 21 /Applications/ChatGPT.app/Contents/MacOS/ChatGPT",
    " 22 " + root + path,
    " 23 " + root + "-test" + path,
    " 24 " + root + "/.prepare-temporary" + path,
    " 25 " + root + path + " Helper",
    " 26 " + root + path.replace("/app-", "/app-../"),
  ].join("\n")
  expect(copyProcesses(root, listing)).toEqual([{ id: 22, exe: root + path }])
})

test("macOS uses a private home for Codex, SQLite, preferences, Chromium and mods", () => {
  const env = macEnvironment(root, "demo")
  expect(env.CODEX_HOME).toBe(root + "/home/.codex")
  expect(env.CODEX_SQLITE_HOME).toBe(env.CODEX_HOME)
  expect(env.CFFIXED_USER_HOME).toBe(env.HOME)
  expect(env.CODEX_ELECTRON_USER_DATA_PATH).toBe(root + "/home/profile")
  expect(env.CHATGPT_MOD_CONFIG).toBe(root + "/home/config.json")
  expect(env.CHATGPT_MOD_PLUGINS).toBe(root + "/plugins")
  expect(env).not.toHaveProperty("CHATGPT_MOD_LOADER")
  expect(env).not.toHaveProperty("OPENAI_API_KEY")
})

test("the digest seals all archive entries in sorted order", async () => {
  const app = "a".repeat(64)
  const webview = "b".repeat(64)
  const reference = new Bun.CryptoHasher("sha256")
    .update("Resources/app.asarSHA256" + app + "Resources/webview.asarSHA256" + webview)
    .digest("hex")
  const actual = await Effect.runPromise(
    macDigest({
      "Resources/webview.asar": { algorithm: "SHA256", hash: webview },
      "Resources/app.asar": { algorithm: "SHA256", hash: app },
    }).pipe(Effect.provide(BunServices.layer)),
  )
  expect(actual).toBe(reference)
})

test("refuses ambiguous or unsupported integrity sections", () => {
  const section =
    "sectname __asar_integrity\n   segname __DATA_CONST\n addr 0x1234\n size 0x00000042\n offset 4096\n"
  expect(digestOffset(section)).toBe(4128n)
  expect(digestOffset(section + section)).toBeUndefined()
  expect(digestOffset(section.replace("42", "41"))).toBeUndefined()
  expect(digestOffset("")).toBeUndefined()
})

test("startup requires a new main page injection even when the graphics prewarmer is ready", () => {
  const prewarm = "15 plugin(s) injected into app://-/graphics-prewarmer.html"
  expect(injectedCount(prewarm)).toBeUndefined()
  expect(injectedCount("loader started")).toBeUndefined()
  expect(
    injectedCount(prewarm + "\n15 plugin(s) injected into app://-/index.html?restoreLastRoute=1"),
  ).toBe(15)
  expect(injectedCount("0 plugin(s) injected into app://-/index.html")).toBe(0)
})

test("normal macOS layout uses the session environment, not the development home", () => {
  const env = macUserEnvironment(
    root,
    "/Users/demo",
    "/Users/demo/.codex",
    "/Applications/ChatGPT.app",
  )
  expect(env.HOME).toBe("/Users/demo")
  expect(env.CODEX_HOME).toBe("/Users/demo/.codex")
  expect(env.CODEX_ELECTRON_USER_DATA_PATH).toBe(root + "/user-profile")
  expect(env).not.toHaveProperty("CFFIXED_USER_HOME")
  expect(env).not.toHaveProperty("CODEX_SQLITE_HOME")
  expect(env).not.toHaveProperty("CHATGPT_MOD_LOADER")
})

test("development rejects a missing, shared or redirected keychain", () => {
  const expected = root + "/home/Library/Keychains/ChatGPT Mods.keychain-db"
  const local = "    " + JSON.stringify(expected) + "\n"
  const shared = '    "/Users/demo/Library/Keychains/login.keychain-db"\n'
  expect(privateKeychainSelected(expected, local, local)).toBe(true)
  expect(privateKeychainSelected(expected, "", local)).toBe(false)
  expect(privateKeychainSelected(expected, shared, local)).toBe(false)
  expect(privateKeychainSelected(expected, local, shared)).toBe(false)
  expect(privateKeychainSelected(expected, local, local + shared)).toBe(false)
})
