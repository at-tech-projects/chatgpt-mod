import { test } from "@playwright/test"

import { keepStyledSnapshots } from "./host.ts"
import { commandBound, LAUNCH_TIMEOUT_MS, STOP_TIMEOUT_MS } from "./patcher.ts"
import { desktopRunName, skipReason } from "./platform.ts"
import { type DesktopOptions, type DesktopRun, type DesktopSession, openDesktop } from "./run.ts"

const START_TIMEOUT = 240_000
// Covers a launch still in progress when beforeAll gave up, then the stop of its run, each with
// the grace of a command interrupted at its timeout.
const END_TIMEOUT = commandBound(LAUNCH_TIMEOUT_MS) + commandBound(STOP_TIMEOUT_MS) + 30_000

/**
 * The start and the end of the copy of one test file, apart from the Playwright hooks. `finish`
 * interrupts a start still in progress, waits for it, and stops a run that started. A failed
 * start has already released what it acquired, so nothing is left to stop.
 */
export const desktopLifecycle = <S extends { readonly stop: () => Promise<void> }>() => {
  const cancel = new AbortController()
  let starting: Promise<S> | undefined
  return {
    start: (open: (signal: AbortSignal) => Promise<S>) => {
      const start = open(cancel.signal)
      starting = start
      return start
    },
    finish: async () => {
      cancel.abort()
      const [started] = await Promise.allSettled(starting === undefined ? [] : [starting])
      if (started?.status === "fulfilled") await started.value.stop()
    },
  }
}

/**
 * Declares, for the calling test file, one disposable copy shared by its tests in order. The copy
 * starts before the first test and stops after the last one (stop --run, other copies stay
 * open). Where the patcher has no disposable launch, the file is skipped with the reason.
 */
export const useDesktop = (options: DesktopOptions = {}): (() => DesktopRun) => {
  const reason = skipReason()
  test.describe.configure({ mode: "serial" })
  test.skip(reason !== undefined, reason)
  let session: DesktopSession | undefined
  const lifecycle = desktopLifecycle<DesktopSession>()
  // oxlint-disable-next-line no-empty-pattern -- Playwright reads the fixtures from this pattern
  test.beforeAll(async ({}, info) => {
    info.setTimeout(START_TIMEOUT)
    // Named after the path of the file: two plugins may have test files of the same name.
    const name = desktopRunName(info.file)
    session = await lifecycle.start((signal) =>
      openDesktop(
        { name, ...options },
        {
          signal,
          // Shown on every test of the file, and in the logs if this hook times out.
          onLaunch: (launched) => {
            info.annotations.push({ type: "desktop run", description: launched.run })
          },
        },
      ),
    )
  })
  // The trace of the file started in beforeAll, and the per-test trace of UI mode before this hook:
  // from here the snapshots of the test keep the copy's styles, after a reload of the window too.
  test.beforeEach(async () => {
    if (session !== undefined) await keepStyledSnapshots(session.page)
  })
  // oxlint-disable-next-line no-empty-pattern -- Playwright reads the fixtures from this pattern
  test.afterAll(async ({}, info) => {
    info.setTimeout(END_TIMEOUT)
    // A start that outlived the beforeAll timeout is interrupted. What it acquired is released,
    // and a run the patcher already reported is stopped.
    await lifecycle.finish()
  })
  return () => {
    if (session === undefined) throw new Error("desktop run not started")
    return session
  }
}
