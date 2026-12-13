import { type CdpSession, openSession, pageTargets } from "@chatgpt-mod/cdp"
import { Config, Effect, FileSystem, Option, Path, Schema } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

class BrowserError extends Schema.TaggedError<BrowserError, { readonly brand: unique symbol }>()(
  "BrowserError",
  { message: Schema.String },
) {}

/** Prefer the reference Chromium build on Apple Silicon. CHATGPT_MOD_BROWSER wins everywhere. */
const candidates = (localAppData: string) => [
  ...(navigator.platform === "MacIntel"
    ? [
        import.meta.dir +
          "/../../.output/browser/chrome-headless-shell/mac_arm-159.0.8154.59/chrome-headless-shell-mac-arm64/chrome-headless-shell",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
      ]
    : []),
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  `${localAppData}/Google/Chrome/Application/chrome.exe`,
]

export const findBrowser = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const configured = yield* Config.option(Config.String("CHATGPT_MOD_BROWSER"))
  if (Option.isSome(configured)) return configured.value
  const localAppData = yield* Config.String("LOCALAPPDATA").pipe(Config.withDefault(""))
  for (const candidate of candidates(localAppData)) {
    if (yield* fs.exists(candidate)) return candidate
  }
  return yield* new BrowserError({
    message: "no Edge or Chrome found: set CHATGPT_MOD_BROWSER to a Chromium executable",
  })
})

const ARGS = [
  "--headless=new",
  "--remote-debugging-port=0",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-extensions",
  "--disable-gpu",
  "--hide-scrollbars",
  "--mute-audio",
  "--force-device-scale-factor=1",
  "--force-color-profile=srgb",
  "--allow-file-access-from-files",
  "about:blank",
]

/** Waits for the port the browser picked (written to DevToolsActivePort in its profile). */
const activePort = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    for (let poll = 0; poll < 100; poll += 1) {
      const text = yield* fs.readFileString(file).pipe(Effect.orElseSucceed(() => ""))
      const port = Math.trunc(Number(text.split("\n")[0] ?? ""))
      if (Number.isInteger(port) && port > 0) return port
      yield* Effect.sleep("100 millis")
    }
    return yield* new BrowserError({ message: `the browser did not open a debugging port` })
  })

/**
 * A headless Chromium with its own profile in `profileDir` (kept between runs, never deleted),
 * stopped when the scope closes; returns a CDP session on its page.
 */
export const launchBrowser = (exe: string, profileDir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    yield* fs.makeDirectory(profileDir, { recursive: true })
    const portFile = path.join(profileDir, "DevToolsActivePort")
    if (yield* fs.exists(portFile)) yield* fs.remove(portFile)
    yield* spawner.spawn(
      ChildProcess.make(exe, [`--user-data-dir=${profileDir}`, ...ARGS], {
        stdout: "ignore",
        stderr: "ignore",
      }),
    )
    const port = yield* activePort(portFile)
    const [page] = yield* pageTargets(port)
    if (page === undefined) return yield* new BrowserError({ message: "no page in the browser" })
    const session: CdpSession = yield* openSession(page)
    return session
  })
