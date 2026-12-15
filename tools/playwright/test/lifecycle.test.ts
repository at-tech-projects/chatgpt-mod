import { describe, expect, spyOn, test } from "bun:test"

import { desktopLifecycle } from "../src/desktop.ts"
import { DesktopError } from "../src/errors.ts"
import { type DesktopSession, openDesktop } from "../src/run.ts"
import { fakePatcher, RUN, withTemp } from "./fake-patcher.ts"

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

const outcome = (start: Promise<unknown>) =>
  start.then(
    () => "started",
    () => "failed",
  )

/** The error a promise rejects with, or "resolved". */
const rejection = (promise: Promise<unknown>) =>
  promise.then(
    () => "resolved",
    (error: unknown) => error,
  )

const STILL_RUNNING = "stop --run " + RUN + " failed (1)\nThe run is still running"

/** The message of a run left open: the run, how to stop it, then the output of the patcher. */
const NOT_STOPPED =
  "desktop run " +
  RUN +
  " not stopped, its copy may still be open with its debug port. If bun run codex-mod status" +
  " still lists it, stop it with bun run codex-mod stop --run " +
  RUN +
  ".\n" +
  STILL_RUNNING

/** Checks that `error` names the run left open, how to stop it and the output of the patcher. */
const expectNotStopped = (error: unknown) => {
  expect(error).toBeInstanceOf(DesktopError)
  expect(error instanceof Error ? error.message : "").toStartWith(NOT_STOPPED)
}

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

  test("fails once the logs, the seed folder and the model are released when the run does not stop", () =>
    withTemp(async (dir) => {
      const events: Array<string> = []
      let seed = ""
      let model = ""
      const start = openDesktop(
        { name: "kept" },
        {
          patcher: fakePatcher(events, {
            dir,
            onLaunch: async (folder) => {
              seed = folder
              const config = await Bun.file(folder + "/config.toml").text()
              model = /openai_base_url = "(.+)"/u.exec(config)?.[1] ?? ""
            },
            stopFailure: STILL_RUNNING,
          }),
          outputs: dir + "/outputs",
        },
      )
      // Nothing listens on the port of the fake launch: attaching fails, then the stop fails.
      const error = await rejection(start)
      expect(events).toEqual(["launch", "stop " + RUN])
      expectNotStopped(error)
      expect(error instanceof Error ? error.message : "").toContain("The start had failed first: ")
      expect(await Bun.file(dir + "/outputs/logs/kept/loader.log").exists()).toBe(true)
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

  test("after a start, fails with the error of a run that does not stop", async () => {
    const failure = new DesktopError({ message: "desktop run " + RUN + " not stopped" })
    const lifecycle = desktopLifecycle()
    await lifecycle.start(() => Promise.resolve({ stop: () => Promise.reject(failure) }))
    expect(await rejection(lifecycle.finish())).toBe(failure)
  })

  test("during the start, fails when the run it launched does not stop", () =>
    withTemp(async (dir) => {
      const events: Array<string> = []
      const lifecycle = desktopLifecycle<DesktopSession>()
      const launching = Promise.withResolvers<void>()
      const start = rejection(
        lifecycle.start((signal) =>
          openDesktop(
            {},
            {
              signal,
              // Never attaches: a start left running would poll the launch log for 5 s.
              patcher: fakePatcher(events, {
                dir,
                launchDelay: 300,
                announce: false,
                onLaunch: () => {
                  launching.resolve()
                },
                stopFailure: STILL_RUNNING,
              }),
              outputs: dir + "/outputs",
            },
          ),
        ),
      )
      await launching.promise
      const error = await rejection(lifecycle.finish())
      expect(events).toEqual(["launch", "stop " + RUN])
      // The start did not fail: finish interrupted it.
      expect(error).toBeInstanceOf(DesktopError)
      expect(error instanceof Error ? error.message : "").toBe(
        NOT_STOPPED + "\nThe start had been interrupted first, at the end of the test file.",
      )
      expect(await start).toBe(error)
    }))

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
