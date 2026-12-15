import { Console, Effect, Exit, FileSystem } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { checkDirectory, fileType } from "../../filesystem/paths.ts"
import { Layout } from "../../layout.ts"
import { automationMarker, automationRun, automationTemp, runPattern } from "./automation.ts"
import { stopHelpers, stopOrphanHelpers, stopRunHelpers } from "./helpers.ts"
import { MacCopyError, type UnconfirmedRunError } from "./layout.ts"
import { copyProcesses, macCommand, pollFor, requireStopped, stopMac } from "./processes.ts"
import {
  pruneIdleAutomation,
  pruneMacAutomation,
  pruneMacBundles,
  removeAutomationFolder,
} from "./prune.ts"
import {
  confirmCopy,
  type MacLaunch,
  prepareCopy,
  type PreparedCopy,
  type SpawnedChild,
  type StartedCopy,
} from "./start.ts"

/** Command lines by process id, from `ps -ww -axo pid=,args=`. */
const commandLines = (listing: string) =>
  new Map(
    listing.split("\n").flatMap((line) => {
      const match = /^\s*(\d+) (.*)$/u.exec(line)
      const id = Number(match?.[1])
      return match?.[2] !== undefined && Number.isSafeInteger(id) ? [[id, match[2]] as const] : []
    }),
  )

/**
 * The copies selected by their executable (`comm`), each with its command line. A copy that
 * left `ps` between both listings has no known command line.
 */
export const copyCommands = (root: string, comm: string, args: string) => {
  const lines = commandLines(args)
  return copyProcesses(root, comm).map(({ id, exe }) => ({ id, exe, args: lines.get(id) }))
}

/**
 * Running copies, each with its command line and the disposable run that owns it. `run` is
 * undefined for a persistent copy or an unreadable command line.
 */
export const runningMacRuns = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const { root } = yield* Layout
  const temp = yield* automationTemp
  const ps = (columns: string) =>
    spawner.string(ChildProcess.make("/bin/ps", ["-ww", "-axo", columns]))
  const comm = yield* ps("pid=,comm=")
  return copyCommands(root, comm, yield* ps("pid=,args=")).map(({ id, exe, args }) => ({
    id,
    exe,
    args,
    run: args === undefined ? undefined : automationRun(temp, args),
  }))
})

/**
 * Checks what a launch may touch before it starts. A disposable launch may run next to
 * other copies, and another launch may be preparing at the same time. Whether or not a copy
 * runs, it removes only the disposable profiles that no copy uses and that are not recent.
 * Full cleanup stays with stop and prune --yes. Any other launch requires every copy to be
 * stopped. `shared` tells whether other copies ran.
 */
export const prepareLaunch = (automation: boolean) =>
  Effect.gen(function* () {
    if (!automation) {
      yield* requireStopped
      // A helper left by an earlier copy could still hold the debug port. A disposable launch
      // started meanwhile keeps its helpers.
      yield* stopOrphanHelpers(runningMacRuns)
      return { shared: false }
    }
    const running = yield* runningMacRuns
    // The other copies, including those started since `running`, keep their helpers (computer
    // use, runtimes). Only orphans stop, before pruning, since they may run from the profiles
    // it removes. Both steps spare the same runs.
    yield* stopOrphanHelpers(runningMacRuns)
    yield* pruneIdleAutomation(running, Date.now())
    return { shared: running.length > 0 }
  })

/**
 * Retires older bundles after a confirmed start, only when the started copy runs alone.
 * Another copy may still execute an older bundle.
 */
export const retireAfterLaunch = (bundle: string, pid: number, shared: boolean) =>
  Effect.gen(function* () {
    if (shared) return []
    const running = yield* runningMacRuns
    if (running.some((copy) => copy.id !== pid)) return []
    return yield* pruneMacBundles(bundle, true)
  })

const refuse = (message: string) => new MacCopyError({ message })

/** The marked folder of a disposable run of this installation, or a refusal. */
const resolveRun = (run: string) =>
  Effect.gen(function* () {
    if (!runPattern.test(run)) return yield* refuse("Invalid run id")
    const fs = yield* FileSystem.FileSystem
    const { root } = yield* Layout
    const dir = (yield* automationTemp) + "/" + run
    yield* checkDirectory(dir).pipe(Effect.mapError(() => refuse("Unsafe run folder")))
    if ((yield* fileType(dir)) !== "Directory") return yield* refuse("Unknown run")
    if ((yield* fs.realPath(dir)) !== dir) return yield* refuse("Refusing a redirected run folder")
    if (
      (yield* fileType(dir + automationMarker)) !== "File" ||
      (yield* fs.readFileString(dir + automationMarker)) !== root
    )
      return yield* refuse("Run not owned by this installation")
    return dir
  })

const runCopies = (run: string) =>
  runningMacRuns.pipe(Effect.map((copies) => copies.filter((copy) => copy.run === run)))

/**
 * Stops the copies of one disposable run, then its helpers, and returns its folder. It waits
 * up to eight seconds for the copies, one second after they exit, then up to four seconds for
 * the helpers (docs/specs/patcher.md).
 */
const endRun = (run: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const dir = yield* resolveRun(run)
    const stopped: number[] = []
    for (const { id, exe } of yield* runCopies(run)) {
      if ((yield* fs.realPath(exe)) !== exe)
        return yield* refuse("Refusing a redirected executable")
      if (!(yield* runCopies(run)).some((copy) => copy.id === id && copy.exe === exe)) continue
      yield* macCommand("/bin/kill", ["-TERM", String(id)])
      stopped.push(id)
    }
    yield* runCopies(run).pipe(
      Effect.flatMap((left) =>
        left.length > 0 ? Effect.fail(refuse("The run is still running")) : Effect.void,
      ),
      Effect.retry({ schedule: pollFor("8 seconds") }),
    )
    if (stopped.length > 0) yield* Effect.sleep("1 second")
    const helpers = yield* stopRunHelpers(run)
    return { dir, stopped, helpers }
  })

/**
 * Stops only the copies of one disposable run, then removes its folder. Other copies,
 * including another run or a persistent development copy, keep running.
 */
export const stopMacRun = (run: string) =>
  Effect.gen(function* () {
    const { dir, stopped, helpers } = yield* endRun(run)
    return { run, stopped, helpers, automation: [yield* removeAutomationFolder(dir)] }
  })

/**
 * Stops a disposable run whose start was not confirmed or not reported, like stop --run, and
 * keeps its folder so that its loader log stays readable. Returns the outcome, naming the run
 * and that log.
 */
const endUnconfirmedRun = (run: string, loaderLog: string) =>
  endRun(run).pipe(
    Effect.as(
      "Stopped run " + run + ". Its folder stays so that " + loaderLog + " can be read. Remove it",
    ),
    Effect.catch((error) =>
      Effect.succeed(
        "Could not stop run " + run + " (" + error.message + "). See " + loaderLog + ". Stop it",
      ),
    ),
    Effect.map((outcome) => outcome + " with stop --run " + run),
  )

const stopUnconfirmedRun = ({ message, run, loaderLog }: UnconfirmedRunError) =>
  endUnconfirmedRun(run, loaderLog).pipe(
    Effect.flatMap((outcome) => Effect.fail(refuse(message + ". " + outcome))),
  )

/**
 * Spawns the copy of a prepared launch, confirms its start, then runs `report` with the started
 * copy, for instance to retire older bundles and print the result. Once its copy is spawned, a
 * disposable run is named on stderr. If its start is not confirmed, or if the launch is
 * interrupted (SIGINT, SIGTERM) before `report` ends, the run is stopped and keeps its folder.
 * `report` cannot fail, so once the start is confirmed only an interruption keeps it from
 * ending. A caller that got no report is thus never left with a running disposable copy.
 */
export const superviseStart = <A, R, R2>(
  copy: PreparedCopy,
  spawn: Effect.Effect<SpawnedChild, MacCopyError, R>,
  report: (started: StartedCopy) => Effect.Effect<A, never, R2>,
) => {
  const { run, loaderLog } = copy
  return Effect.acquireUseRelease(
    spawn,
    (child) =>
      (run === undefined
        ? confirmCopy(copy, child)
        : Console.error("Run " + run + " started, waiting for its window").pipe(
            Effect.andThen(confirmCopy(copy, child)),
          )
      ).pipe(Effect.catchTag("UnconfirmedRunError", stopUnconfirmedRun), Effect.flatMap(report)),
    (_child, exit) =>
      run !== undefined && Exit.hasInterrupts(exit)
        ? endUnconfirmedRun(run, loaderLog).pipe(
            Effect.flatMap((outcome) => Console.error("Launch interrupted. " + outcome)),
          )
        : Effect.void,
  )
}

/** Starts a copy, confirms its start and reports it while the launch still supervises it. */
export const launchMac = <A, R>(
  launch: MacLaunch,
  report: (started: StartedCopy) => Effect.Effect<A, never, R>,
) =>
  prepareCopy(launch).pipe(Effect.flatMap(({ copy, spawn }) => superviseStart(copy, spawn, report)))

/** Plain stop: every copy, the helpers they left and every unused disposable profile. */
export const stopEveryCopy = Effect.gen(function* () {
  const result = yield* stopMac
  const helpers = yield* stopHelpers
  return { ...result, helpers, automation: yield* pruneMacAutomation(true) }
})
