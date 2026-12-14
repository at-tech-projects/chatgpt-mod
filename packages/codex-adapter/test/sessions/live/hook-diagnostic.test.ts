import { expect, test } from "bun:test"

import { Effect, Schedule, Schema } from "effect"

import { makeSessions } from "../../../src/sessions/host.ts"
import { probeProvider } from "./parent-hooks.ts"
import { prompts } from "./provider.ts"
import { connectProfile, enabled, liveProfile } from "./server.ts"

// Temporary: records how the Windows CLI starts a PreToolUse hook and where its time goes.
const command = String.raw`$start = [Diagnostics.Process]::GetCurrentProcess().StartTime.ToUniversalTime().ToString('o')
$entered = [DateTime]::UtcNow.ToString('o')
$raw = [Console]::In.ReadToEnd()
$read = [DateTime]::UtcNow.ToString('o')
$call = $raw | ConvertFrom-Json
$parsed = [DateTime]::UtcNow.ToString('o')
$lines = @('start ' + $start, 'entered ' + $entered, 'read ' + $read, 'parsed ' + $parsed, 'edition ' + $PSVersionTable.PSEdition, 'tool ' + $call.tool_name, 'line ' + [Environment]::CommandLine, 'modules ' + $env:PSModulePath)
[IO.File]::WriteAllLines((Join-Path $env:USERPROFILE 'hook-diagnostic.txt'), $lines)
Write-Output '{}'`

const Hooks = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      hooks: Schema.Array(
        Schema.Struct({ key: Schema.String, command: Schema.String, currentHash: Schema.String }),
      ),
    }),
  ),
})

const diagnose = Effect.gen(function* () {
  const profile = yield* liveProfile
  const hooks = {
    PreToolUse: [{ matcher: ".*", hooks: [{ type: "command", command, timeout: 60 }] }],
  }
  yield* Effect.promise(() => Bun.write(profile.home + "/hooks.json", JSON.stringify({ hooks })))
  const probe = yield* Effect.acquireRelease(
    Effect.sync(() => probeProvider(profile.provider.url)),
    (p) => Effect.promise(p.close),
  )
  const live = yield* connectProfile({
    ...profile,
    provider: { ...profile.provider, url: probe.url },
  })
  const listed = yield* Schema.decodeUnknownEffect(Hooks)(
    yield* live.server.request("hooks/list", { cwds: [live.cwd] }),
  )
  const entry = listed.data[0]?.hooks.find((h) => h.command === command)
  if (entry === undefined) throw new Error("Missing diagnostic hook")
  yield* live.server.request("config/batchWrite", {
    edits: [
      {
        keyPath: "hooks.state",
        value: { [entry.key]: { trusted_hash: entry.currentHash } },
        mergeStrategy: "upsert",
      },
    ],
    reloadUserConfig: true,
  })
  const sessions = makeSessions(live.server)
  const parent = yield* sessions.create({ cwd: live.cwd })
  for (const round of [1, 2]) {
    const reportFile = Bun.file(profile.home + "/hook-diagnostic.txt")
    if (yield* Effect.promise(() => reportFile.exists()))
      yield* Effect.promise(() => reportFile.delete())
    const key = "read_" + crypto.randomUUID()
    probe.pending.add(key)
    const sent = Date.now()
    yield* sessions.startTurn(parent.id, key + " " + prompts.finish)
    const report = yield* Effect.promise(async () =>
      (await reportFile.exists()) ? reportFile.text() : undefined,
    ).pipe(
      Effect.repeat({ schedule: Schedule.spaced("250 millis"), until: (v) => v !== undefined }),
      Effect.timeout("70 seconds"),
    )
    yield* Effect.logInfo(
      `Hook round ${round}, sent ${new Date(sent).toISOString()}, report after ${Date.now() - sent} ms\n${report ?? ""}`,
    )
    yield* Effect.sleep("2 seconds")
  }
})

test.skipIf(!enabled || Bun.env["CHATGPT_MOD_HOOK_DIAGNOSTIC"] !== "1")(
  "diagnostic: how the Windows CLI starts a PreToolUse hook",
  async () => {
    await Effect.runPromise(diagnose.pipe(Effect.scoped))
    expect(true).toBe(true)
  },
  200_000,
)
