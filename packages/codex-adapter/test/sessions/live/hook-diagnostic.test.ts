import { expect, test } from "bun:test"

import { Effect, Schedule, Schema } from "effect"

import { makeSessions } from "../../../src/sessions/host.ts"
import { probeProvider } from "./parent-hooks.ts"
import { prompts } from "./provider.ts"
import { connectProfile, enabled, liveProfile } from "./server.ts"

// Temporary: records how the Windows CLI starts a PreToolUse hook and where its time goes.
// The hook denies the call and reports its timestamps in the reason.
const command = String.raw`$start = [Diagnostics.Process]::GetCurrentProcess().StartTime.ToUniversalTime().ToString('o')
$entered = [DateTime]::UtcNow.ToString('o')
$raw = [Console]::In.ReadToEnd()
$read = [DateTime]::UtcNow.ToString('o')
$call = $raw | ConvertFrom-Json
$parsed = [DateTime]::UtcNow.ToString('o')
$reason = 'diag edition=' + $PSVersionTable.PSEdition + ' start=' + $start + ' entered=' + $entered + ' read=' + $read + ' parsed=' + $parsed + ' tool=' + $call.tool_name + ' modules=' + $env:PSModulePath
$out = @{hookSpecificOutput=@{hookEventName='PreToolUse';permissionDecision='deny';permissionDecisionReason=$reason}} | ConvertTo-Json -Compress
$done = [DateTime]::UtcNow.ToString('o')
$out.Replace('diag ', 'diag done=' + $done + ' ')`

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
  for (const round of [1, 2, 3]) {
    const key = "read_" + crypto.randomUUID()
    probe.pending.add(key)
    const sent = Date.now()
    yield* sessions.startTurn(parent.id, key + " " + prompts.finish)
    const result = yield* Effect.sync(() => probe.results.get(key)).pipe(
      Effect.repeat({ schedule: Schedule.spaced("200 millis"), until: (v) => v !== undefined }),
      Effect.timeoutOrElse({ duration: "75 seconds", orElse: () => Effect.succeed("(none)") }),
    )
    yield* Effect.logInfo(
      `Hook round ${round}: sent ${new Date(sent).toISOString()}, result after ${Date.now() - sent} ms: ${result ?? ""}`,
    )
    yield* Effect.sleep("3 seconds")
  }
})

test.skipIf(!enabled || Bun.env["CHATGPT_MOD_HOOK_DIAGNOSTIC"] !== "1")(
  "diagnostic: how the Windows CLI starts a PreToolUse hook",
  async () => {
    await Effect.runPromise(diagnose.pipe(Effect.scoped))
    expect(true).toBe(true)
  },
  300_000,
)
