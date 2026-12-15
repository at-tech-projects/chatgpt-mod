import { describe, expect, test } from "bun:test"

import { Effect, Logger, type Scope } from "effect"

import { devtoolsEndpoint, hostFailure, mainWindow, recordTrace } from "../src/attach.ts"
import { hostStateIn } from "../src/host.ts"
import { lastJsonObject, launchTimeoutError } from "../src/patcher.ts"
import { desktopRunName, repositoryPath, skipReason, slug } from "../src/platform.ts"
import { surfaceEngine, surfaceSelector } from "../src/surface.ts"

describe("launch output", () => {
  test("reads the last indented JSON object after log lines", () => {
    const stdout =
      'timestamp=… level=INFO message="copy ready"\n{\n  "pid": 4,\n  "run": "chatgpt-mod-automation-a1"\n}\n'
    expect(lastJsonObject(stdout)).toEqual({ pid: 4, run: "chatgpt-mod-automation-a1" })
  })

  test("returns undefined without a complete object", () => {
    expect(lastJsonObject("Run chatgpt-mod stop first")).toBeUndefined()
    expect(lastJsonObject('{\n  "pid": ')).toBeUndefined()
  })

  test("an interrupted launch names the run the patcher printed on stderr", () => {
    // The two lines of an interrupted disposable launch (docs/specs/patcher.md).
    const run = "chatgpt-mod-automation-a1"
    const error = launchTimeoutError({
      stderr:
        "Run " +
        run +
        " started, waiting for its window\n" +
        "Launch interrupted. Stopped run " +
        run +
        ". Its folder stays so that /tmp/run/loader.log can be read. Remove it with stop --run " +
        run +
        "\n",
      stdout: 'level=INFO message="waiting for the window"\n',
    })
    expect(error.message).toContain("stop --run <id>")
    expect(error.message).toContain("Run " + run + " started")
    expect(error.message).toContain("Launch interrupted. Stopped run " + run)
    expect(error.message).toContain("waiting for the window")
  })
})

describe("availability", () => {
  test("runs where the patcher has a disposable launch", () => {
    expect(skipReason({}, "macos")).toBeUndefined()
    expect(skipReason({}, "windows")).toBe("disposable copy not available on windows")
    expect(skipReason({}, "linux")).toBe("disposable copy not available on linux")
  })

  test("can be skipped on request", () => {
    expect(skipReason({ CHATGPT_MOD_DESKTOP_SKIP: "1" }, "macos")).toBe(
      "CHATGPT_MOD_DESKTOP_SKIP=1",
    )
  })
})

const line = (port: number, id: string) =>
  "DevTools listening on ws://127.0.0.1:" + String(port) + "/devtools/browser/" + id + "\n"

describe("debug endpoint", () => {
  test("is the one the copy announced on its own port", () => {
    const log = "starting\n" + line(9401, "0d4c-11") + "[main] ready\n"
    expect(devtoolsEndpoint(log, 9401)).toBe("ws://127.0.0.1:9401/devtools/browser/0d4c-11")
  })

  test("is missing when the copy could not listen on the port it was given", () => {
    // Another process took the port: Chromium prints an error instead of the line.
    expect(devtoolsEndpoint("Cannot start http server for devtools.\n", 9401)).toBeUndefined()
    expect(devtoolsEndpoint(line(9555, "aa"), 9401)).toBeUndefined()
  })
})

describe("output names", () => {
  test("follow the path of the test file, so that plugins do not overwrite each other", () => {
    const root = Bun.fileURLToPath(new URL("../../../", import.meta.url))
    const name = (plugin: string) =>
      slug(desktopRunName(root + "plugins/" + plugin + "/test/playwright/panneau.desktop.pw.ts"))
    // The example of docs/specs/desktop-testing.md: traces/<name>.zip, captures/<name>/, logs/<name>/.
    expect(name("demo")).toBe("plugins-demo-test-playwright-panneau")
    expect(name("a")).not.toBe(name("b"))
    expect(desktopRunName(root + "plugins/demo/test/playwright/panneau.desktop.pw.ts")).toBe(
      "plugins/demo/test/playwright/panneau",
    )
    expect(repositoryPath("/elsewhere/smoke.desktop.pw.ts")).toBe("/elsewhere/smoke.desktop.pw.ts")
  })

  test("never name the outputs folder or its parent", () => {
    for (const value of ["", "/", ".", "..", "/../", "..."]) expect(slug(value)).toBe("run")
    expect(slug("../a")).toBe("..-a")
  })
})

describe("surface selector", () => {
  test("delegates a valid target to the surface engine", () => {
    expect(surfaceSelector("anchor:new-chat.setup")).toBe("surface=anchor:new-chat.setup")
    expect(surfaceSelector("panel:demo/board")).toBe("surface=panel:demo/board")
  })

  test("refuses a CSS selector or an unknown kind", () => {
    expect(() => surfaceSelector(".composer textarea")).toThrow("invalid surface target")
    expect(() => surfaceSelector("button:Send")).toThrow("invalid surface target")
  })
})

/** Runs `run` with a fake host under the global name the engine below reads. */
const withHost = (host: unknown, run: () => void) => {
  Reflect.set(globalThis, "__surfaceTestHost", host)
  try {
    run()
  } finally {
    Reflect.deleteProperty(globalThis, "__surfaceTestHost")
  }
}

const texts = (found: ReadonlyArray<Element>) => found.map((element) => element.textContent)

describe("surface engine", () => {
  const page = { ownerDocument: null, contains: () => true }
  const inside = { textContent: "inside" } as const
  const outside = { textContent: "outside" } as const
  const engine = surfaceEngine("__surfaceTestHost")

  test("waits while the loader has not booted", () => {
    expect(engine.queryAll(page, "anchor:new-chat.setup")).toEqual([])
  })

  test("fails at once with the stale loader diagnostic when the host has no locate", () => {
    withHost({ status: () => [] }, () => {
      expect(() => engine.queryAll(page, "anchor:new-chat.setup")).toThrow("host without locate")
    })
  })

  test("returns what the host resolves, limited to the searched subtree", () => {
    withHost({ locate: () => [inside, outside] }, () => {
      expect(texts(engine.queryAll(page, "anchor:new-chat.setup"))).toEqual(["inside", "outside"])
      const subtree = {
        ownerDocument: { documentElement: {} },
        contains: (element: unknown) => element === inside,
      }
      expect(texts(engine.queryAll(subtree, "anchor:new-chat.setup"))).toEqual(["inside"])
      expect(engine.query(subtree, "anchor:new-chat.setup")?.textContent).toBe("inside")
    })
  })
})

describe("host check at start", () => {
  test("tells a window without host from a host built before locate", () => {
    expect(hostStateIn("__surfaceTestHost")).toBe("none")
    withHost({ status: () => [] }, () => {
      expect(hostStateIn("__surfaceTestHost")).toBe("without locate")
    })
    withHost({ locate: () => [] }, () => {
      expect(hostStateIn("__surfaceTestHost")).toBe("ready")
    })
  })

  test("points a missing host to the loader log and an old host to the build", () => {
    expect(hostFailure("ready")).toBeUndefined()
    expect(hostFailure("none")?.message).toStartWith("no host in the window")
    expect(hostFailure("none")?.message).toContain("loader.log")
    expect(hostFailure("without locate")?.message).toContain("run bun run build")
  })
})

/** Runs `effect` in a scope and returns the warnings it logged. */
const warnings = (effect: Effect.Effect<unknown, never, Scope.Scope>) => {
  const logged: Array<unknown> = []
  const capture = Logger.make(({ logLevel, message }) => {
    if (logLevel === "Warn") logged.push(message)
  })
  return Effect.runPromise(
    Effect.scoped(effect).pipe(Effect.provide(Logger.layer([capture])), Effect.as(logged)),
  )
}

describe("trace of a test file", () => {
  test("is written to its file when the scope closes", async () => {
    const calls: Array<string> = []
    const tracing = {
      start: (options: { title?: string }) => {
        calls.push("start " + String(options.title))
        return Promise.resolve()
      },
      stop: (options: { path?: string }) => {
        calls.push("stop " + String(options.path))
        return Promise.resolve()
      },
    }
    const logged = await warnings(
      recordTrace({ tracing }, { title: "smoke", traceFile: "/out/traces/smoke.zip" }).pipe(
        Effect.andThen(Effect.sync(() => calls.push("test"))),
      ),
    )
    expect(calls).toEqual(["start smoke", "test", "stop /out/traces/smoke.zip"])
    expect(logged).toEqual([])
  })

  test("says so when Playwright already traces the window", async () => {
    let stopped = false
    const tracing = {
      start: () => Promise.reject(new Error("Tracing has been already started\nCall log:")),
      stop: () => {
        stopped = true
        return Promise.resolve()
      },
    }
    const logged = await warnings(
      recordTrace({ tracing }, { title: "smoke", traceFile: "/out/traces/smoke.zip" }),
    )
    expect(stopped).toBe(false)
    expect(logged).toHaveLength(1)
    expect(String(logged[0])).toContain("no trace of the whole file")
    expect(String(logged[0])).toContain("Tracing has been already started)")
    expect(String(logged[0])).not.toContain("Call log")
  })
})

/** URL of the page the harness takes as the main window among pages at these URLs. */
const chosen = (...urls: ReadonlyArray<string>) =>
  mainWindow(urls.map((url) => ({ url: () => url })))?.url()

describe("main window", () => {
  test("is the plain index.html page, whatever the order of the pages", () => {
    const dot = "app://-/index.html?initialRoute=%2Fdots%2Fabc"
    expect(chosen(dot, "app://-/index.html")).toBe("app://-/index.html")
    expect(chosen("app://-/index.html", dot)).toBe("app://-/index.html")
  })

  test("may carry another query, such as restoreLastRoute", () => {
    const restored = "app://-/index.html?restoreLastRoute=1"
    expect(chosen("app://-/index.html?initialRoute=%2Fdots%2Fabc", restored)).toBe(restored)
    expect(chosen(restored, "app://-/index.html")).toBe("app://-/index.html")
  })

  test("is never a Dot window, a detached window or another page", () => {
    expect(
      chosen(
        "app://-/index.html?initialRoute=%2Fdots%2Fabc",
        "app://-/detached-window.html?initialRoute=%2Fdetached-window",
        "app://-/graphics-prewarmer.html",
        "app://-/index.html.map",
        "devtools://devtools/bundled/inspector.html",
        "about:blank",
      ),
    ).toBeUndefined()
  })
})
