import { test } from "@playwright/test"

import { STYLED_SNAPSHOTS } from "./host.ts"
import { skipReason } from "./platform.ts"
import { type DesktopOptions, type DesktopRun, type DesktopSession, startDesktop } from "./run.ts"

const START_TIMEOUT = 240_000
const STOP_TIMEOUT = 60_000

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
  // oxlint-disable-next-line no-empty-pattern -- Playwright reads the fixtures from this pattern
  test.beforeAll(async ({}, info) => {
    info.setTimeout(START_TIMEOUT)
    const name = info.file.split(/[\\/]/u).at(-1) ?? "desktop"
    session = await startDesktop({ trace: name.replace(/\.desktop\.pw\.ts$/u, ""), ...options })
  })
  // The trace of each test starts before this hook: from here its snapshots keep the copy's styles.
  test.beforeEach(async () => {
    await session?.page.evaluate(STYLED_SNAPSHOTS)
  })
  // oxlint-disable-next-line no-empty-pattern -- Playwright reads the fixtures from this pattern
  test.afterAll(async ({}, info) => {
    info.setTimeout(STOP_TIMEOUT)
    await session?.stop()
  })
  return () => {
    if (session === undefined) throw new Error("desktop run not started")
    return session
  }
}
