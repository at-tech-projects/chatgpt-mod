import { describe, expect, spyOn, test } from "bun:test"

import { BunServices } from "@effect/platform-bun"
import { Effect, FileSystem, Layer } from "effect"

import { desktopLifecycle } from "../src/desktop.ts"
import { type LaunchOutput, Patcher, runCommand } from "../src/patcher.ts"
import { type DesktopSession, openDesktop } from "../src/run.ts"

const RUN = "chatgpt-mod-automation-test"

/** Runs `body` with a temporary folder removed afterwards. */
const withTemp = <A>(body: (dir: string) => Promise<A>) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const dir = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "chatgpt-mod-harness-" }),
        )
        return yield* Effect.promise(() => body(dir))
      }),
    ).pipe(Effect.provide(BunServices.layer)),
  )

const TEMP_VARIABLES = ["TMPDIR", "TMP", "TEMP"] as const

/**
 * Runs `body` with `dir` as the temp folder of this process, where the harness creates the seed
 * folder, then restores the variables. A seed folder created there belongs to this test only.
 */
const withTempRoot = async <A>(dir: string, body: () => Promise<A>) => {
  const saved = TEMP_VARIABLES.map((name) => [name, Bun.env[name]] as const)
  for (const name of TEMP_VARIABLES) Bun.env[name] = dir
  try {
    return await body()
  } finally {
    for (const [name, value] of saved)
      if (value === undefined) Reflect.deleteProperty(Bun.env, name)
      else Bun.env[name] = value
  }
}

/** The entries of a folder, hidden ones included. */
const entries = (dir: string) => [
  ...new Bun.Glob("*").scanSync({ cwd: dir, onlyFiles: false, dot: true }),
]

interface FakeOptions {
  /** Folder of the logs the fake launch writes. */
  readonly dir: string
  readonly launchDelay?: number
  /**
   * Writes the DevTools line of the copy in the launch log. Without it, the harness polls the log
   * for 5 s before it gives up attaching. Default: true.
   */
  readonly announce?: boolean
  /** Called once the launch has begun, with the seed folder the harness gave to it. */
  readonly onLaunch?: (seed: string) => Promise<void> | void
  /** Called when the harness stops the run. */
  readonly onStop?: () => Promise<void> | void
}

/** A patcher that records its calls and launches nothing. Nothing listens on its port. */
const fakePatcher = (events: Array<string>, options: FakeOptions) =>
  Layer.succeed(Patcher, {
    launch: (launch) =>
      Effect.gen(function* () {
        events.push("launch")
        yield* Effect.promise(async () => {
          await options.onLaunch?.(launch.seed)
        })
        yield* Effect.sleep(options.launchDelay ?? 0)
        const launched: LaunchOutput = {
          pid: 1,
          run: RUN,
          port: launch.port,
          profileDir: options.dir + "/" + RUN + "/home/profile",
          log: options.dir + "/launch.log",
          loaderLog: options.dir + "/loader.log",
          injected: 1,
        }
        yield* Effect.promise(async () => {
          // When announced, nothing listens on the endpoint all the same.
          const devtools =
            "DevTools listening on ws://127.0.0.1:" +
            String(launch.port) +
            "/devtools/browser/fake\n"
          await Bun.write(launched.log, options.announce === false ? "starting\n" : devtools)
          await Bun.write(launched.loaderLog, "injected in app://-/index.html\n")
        })
        return launched
      }),
    stop: (run) =>
      Effect.promise(async () => {
        await options.onStop?.()
        events.push("stop " + run)
      }),
  })

const outcome = (start: Promise<unknown>) =>
  start.then(
    () => "started",
    () => "failed",
  )

const present = (path: string) =>
  Bun.file(path)
    .stat()
    .then(
      () => true,
      () => false,
    )

/** True while the scripted model at `url` still answers. */
const answers = (url: string) =>
  fetch(url + "/responses").then(
    () => true,
    () => false,
  )

describe("desktop start", () => {
  test("a start cancelled during the launch stops the run once the patcher reports it", () =>
    withTemp(async (dir) => {
      const events: Array<string> = []
      const cancel = new AbortController()
      const started = Date.now()
      const start = openDesktop(
        {},
        {
          signal: cancel.signal,
          // Aborted once the fake launch has begun, which then runs 300 ms more. The copy never
          // announces its endpoint: an ignored signal would poll the log for 5 s.
          patcher: fakePatcher(events, {
            dir,
            launchDelay: 300,
            announce: false,
            onLaunch: () => {
              cancel.abort()
            },
          }),
          outputs: dir + "/outputs",
          onLaunch: (launched) => {
            events.push("reported " + launched.run)
          },
        },
      )
      expect(await outcome(start)).toBe("failed")
      expect(events).toEqual(["launch", "reported " + RUN, "stop " + RUN])
      expect(Date.now() - started).toBeLessThan(2500)
    }))

  test("keeps the logs of the run in the outputs before stopping it", () =>
    withTemp(async (dir) => {
      const events: Array<string> = []
      const logs = dir + "/outputs/logs/plugins-demo-test-playwright-smoke"
      const kept = () => Bun.file(logs + "/loader.log").exists()
      let keptBeforeStop = false
      const start = openDesktop(
        { name: "plugins/demo/test/playwright/smoke" },
        {
          patcher: fakePatcher(events, {
            dir,
            onStop: () => {
              keptBeforeStop = Bun.file(logs + "/launch.log").size > 0
            },
          }),
          outputs: dir + "/outputs",
        },
      )
      // Nothing listens on the port of the fake launch: attaching fails and the run stops.
      expect(await outcome(start)).toBe("failed")
      expect(events).toEqual(["launch", "stop " + RUN])
      expect(keptBeforeStop).toBe(true)
      expect(await kept()).toBe(true)
      expect(await Bun.file(logs + "/loader.log").text()).toContain("injected")
    }))
})

describe("desktop release", () => {
  test("stops the run, then removes the seed folder and closes the model", () =>
    withTemp(async (dir) => {
      const events: Array<string> = []
      let seed = ""
      let model = ""
      const start = openDesktop(
        { seed: { "notes.txt": "seeded" } },
        {
          patcher: fakePatcher(events, {
            dir,
            onLaunch: async (folder) => {
              seed = folder
              const config = await Bun.file(folder + "/config.toml").text()
              model = /openai_base_url = "(.+)"/u.exec(config)?.[1] ?? ""
            },
            onStop: async () => {
              const seeded = await present(seed + "/notes.txt")
              events.push("seed " + String(seeded), "model " + String(await answers(model)))
            },
          }),
          outputs: dir + "/outputs",
        },
      )
      // Nothing listens on the port of the fake launch: attaching fails.
      expect(await outcome(start)).toBe("failed")
      expect(events).toEqual(["launch", "seed true", "model true", "stop " + RUN])
      expect(await present(seed)).toBe(false)
      expect(await answers(model)).toBe(false)
    }))

  test("removes only the seeded files of a seed folder that gained an entry, and keeps it", () =>
    withTemp(async (dir) => {
      let seed = ""
      // The default logger of Effect writes through console.log.
      const log = spyOn(console, "log")
      const start = withTempRoot(dir, () =>
        openDesktop(
          { seed: { "notes.txt": "seeded" } },
          {
            patcher: fakePatcher([], {
              dir,
              onLaunch: async (folder) => {
                seed = folder
                await Bun.write(folder + "/added.txt", "added")
              },
            }),
            outputs: dir + "/outputs",
          },
        ),
      )
      // Nothing listens on the port of the fake launch: attaching fails.
      const result = await outcome(start)
      const logged = log.mock.calls.map((args) => args.map(String).join(" "))
      log.mockRestore()
      expect(result).toBe("failed")
      // In the temp folder of this test, which withTemp removes with what the release kept.
      expect(seed.startsWith(dir)).toBe(true)
      expect(entries(seed)).toEqual(["added.txt"])
      expect(logged.some((line) => line.includes("seed folder kept: " + seed))).toBe(true)
    }))

  test("refuses a seed file name with a path before creating or launching anything", () =>
    withTemp(async (dir) => {
      const events: Array<string> = []
      // A seed folder would be created in `dir`, which only this test uses.
      const failure = await withTempRoot(dir, () =>
        openDesktop(
          { seed: { "../config.toml": "model = 'other'" } },
          { patcher: fakePatcher(events, { dir }), outputs: dir + "/outputs" },
        ).then(
          () => "",
          (error: unknown) => (error instanceof Error ? error.message : String(error)),
        ),
      )
      expect(failure).toBe("seed files must be plain names: ../config.toml")
      expect(events).toEqual([])
      expect(entries(dir)).toEqual([])
    }))

  test.each(["config.toml", "auth.json"])(
    "refuses a seed %s, which would replace a file of the scripted model",
    (name) =>
      withTemp(async (dir) => {
        const events: Array<string> = []
        const failure = await openDesktop(
          { seed: { [name]: "replaced" } },
          { patcher: fakePatcher(events, { dir }), outputs: dir + "/outputs" },
        ).then(
          () => "",
          (error: unknown) => (error instanceof Error ? error.message : String(error)),
        )
        expect(failure).toBe(
          "seed files may not replace " + name + ", written for the scripted model",
        )
        expect(events).toEqual([])
      }),
  )

  test("lets a seed replace the onboarding state", () =>
    withTemp(async (dir) => {
      let state = ""
      const start = openDesktop(
        { seed: { ".codex-global-state.json": "{}" } },
        {
          patcher: fakePatcher([], {
            dir,
            onLaunch: async (folder) => {
              state = await Bun.file(folder + "/.codex-global-state.json").text()
            },
          }),
          outputs: dir + "/outputs",
        },
      )
      // Nothing listens on the port of the fake launch: attaching fails.
      expect(await outcome(start)).toBe("failed")
      expect(state).toBe("{}")
    }))
})

describe("end of a test file", () => {
  test("during the start, interrupts it and stops the run once the patcher reports it", () =>
    withTemp(async (dir) => {
      const events: Array<string> = []
      const lifecycle = desktopLifecycle<DesktopSession>()
      const launching = Promise.withResolvers<void>()
      const started = Date.now()
      const start = outcome(
        lifecycle.start((signal) =>
          openDesktop(
            {},
            {
              signal,
              // The file ends once the fake launch has begun, which then runs 300 ms more. Never
              // attaches: a start left running would poll the launch log for 5 s.
              patcher: fakePatcher(events, {
                dir,
                launchDelay: 300,
                announce: false,
                onLaunch: () => {
                  launching.resolve()
                },
              }),
              outputs: dir + "/outputs",
            },
          ),
        ),
      )
      await launching.promise
      await lifecycle.finish()
      expect(events).toEqual(["launch", "stop " + RUN])
      expect(await start).toBe("failed")
      expect(Date.now() - started).toBeLessThan(2500)
    }))

  test("after a start, stops its run", async () => {
    // The fake patcher cannot give a started session: nothing answers on its debug port.
    const events: Array<string> = []
    const lifecycle = desktopLifecycle()
    const session = {
      stop: () => {
        events.push("stop")
        return Promise.resolve()
      },
    }
    await lifecycle.start(() => Promise.resolve(session))
    await lifecycle.finish()
    expect(events).toEqual(["stop"])
  })

  test("after a failed start or without a start, stops nothing more", () =>
    withTemp(async (dir) => {
      await desktopLifecycle().finish()
      const events: Array<string> = []
      const lifecycle = desktopLifecycle<DesktopSession>()
      const start = lifecycle.start((signal) =>
        openDesktop(
          {},
          { signal, patcher: fakePatcher(events, { dir }), outputs: dir + "/outputs" },
        ),
      )
      expect(await outcome(start)).toBe("failed")
      expect(events).toEqual(["launch", "stop " + RUN])
      await lifecycle.finish()
      expect(events).toEqual(["launch", "stop " + RUN])
    }))
})

// Each test starts a Bun process, which a loaded runner can take seconds to start. The tests allow
// it 15 s, more than the 5 s a Bun test gets by default.
const COMMAND_TEST_TIMEOUT = 15_000

describe("patcher command", () => {
  test(
    "is stopped after its timeout",
    async () => {
      const started = Date.now()
      const result = await Effect.runPromise(
        runCommand([Bun.argv[0] ?? "bun", "-e", "setTimeout(() => {}, 20000)"], 200),
      )
      expect(result.timedOut).toBe(true)
      expect(Date.now() - started).toBeLessThan(10_000)
    },
    COMMAND_TEST_TIMEOUT,
  )

  test(
    "returns the output of a command that ends in time",
    async () => {
      const result = await Effect.runPromise(
        runCommand([Bun.argv[0] ?? "bun", "-e", "console.log('ready')"], 10_000),
      )
      expect(result).toMatchObject({ stdout: "ready\n", code: 0, timedOut: false })
    },
    COMMAND_TEST_TIMEOUT,
  )

  // Windows has no SIGTERM handler: Bun ends the command at once. The harness relies on this
  // grace only on macOS, the one platform with disposable launches.
  test.skipIf(navigator.platform.startsWith("Win"))(
    "keeps the report of a command that ends within the grace after SIGTERM",
    async () => {
      const script =
        "process.on('SIGTERM', () => setTimeout(() => { console.log('stopped'); process.exit(0) }, 300)); setTimeout(() => {}, 20000)"
      const result = await Effect.runPromise(
        runCommand([Bun.argv[0] ?? "bun", "-e", script], 200, 10_000),
      )
      expect(result).toMatchObject({ stdout: "stopped\n", code: 0, timedOut: true })
    },
    COMMAND_TEST_TIMEOUT,
  )

  test(
    "kills a command that ignores SIGTERM once the grace is over",
    async () => {
      const started = Date.now()
      const script = "process.on('SIGTERM', () => {}); setTimeout(() => {}, 20000)"
      const result = await Effect.runPromise(
        runCommand([Bun.argv[0] ?? "bun", "-e", script], 200, 300),
      )
      expect(result.timedOut).toBe(true)
      expect(result.code).not.toBe(0)
      expect(Date.now() - started).toBeLessThan(10_000)
    },
    COMMAND_TEST_TIMEOUT,
  )
})
