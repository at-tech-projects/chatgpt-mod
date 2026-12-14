import { expect } from "bun:test"

import { AGENT_PROVISION_PROMPT, AppServerError, type Sessions } from "@chatgpt-mod/sdk"
import { Effect, Option, Schedule, Schema } from "effect"

import { makeSessions } from "../../../src/sessions/host.ts"
import { editModel, prompts } from "./provider.ts"
import { connectProfile, liveProfile } from "./server.ts"

type Live = Effect.Success<ReturnType<typeof connectProfile>>
type Service = Sessions["Service"]

// The Windows CLI runs this synchronous hook in PowerShell. No input is evaluated as code. The
// explicit import spares Windows PowerShell 5.1 a scan of every module, as in the guard.
const command = `Import-Module Microsoft.PowerShell.Utility
$call = [Console]::In.ReadToEnd() | ConvertFrom-Json
if (!$call.agent_id -and $call.tool_name -ne 'spawn_agent') {
  @{hookSpecificOutput=@{hookEventName='PreToolUse';permissionDecision='deny';permissionDecisionReason=('parent-hooks-denied-'+$call.tool_name)}} | ConvertTo-Json -Compress
} else { Write-Output '{}' }`
const config = {
  hooks: {
    PreToolUse: [
      { matcher: ".*", hooks: [{ type: "command", command, onFailure: "block", timeout: 5 }] },
    ],
  },
}
const HookList = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      hooks: Schema.Array(
        Schema.Struct({
          key: Schema.String,
          command: Schema.String,
          currentHash: Schema.String,
          trustStatus: Schema.String,
          eventName: Schema.String,
          sourcePath: Schema.String,
        }),
      ),
    }),
  ),
})
const hook = (live: Live, file: string) =>
  Effect.gen(function* () {
    const raw = yield* live.server.request("hooks/list", { cwds: [live.cwd] })
    const { data } = yield* Schema.decodeUnknownEffect(HookList)(raw)
    const entry = data[0]?.hooks.find(
      (h) =>
        h.command === command &&
        h.eventName === "preToolUse" &&
        h.sourcePath.replaceAll("\\", "/") === file.replaceAll("\\", "/"),
    )
    if (!entry)
      return yield* new AppServerError({
        method: "hooks/list",
        message: "Missing disposable PreToolUse hook",
      })
    return entry
  })

const requestBody = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      model: Schema.Literals(["offline", editModel]),
      input: Schema.Array(Schema.Unknown),
    }),
  ),
)
const output = Schema.decodeUnknownOption(
  Schema.Struct({
    type: Schema.Literals(["function_call_output", "custom_tool_call_output"]),
    call_id: Schema.String,
    output: Schema.String,
  }),
)

// The CLI runs commands in PowerShell on Windows and in the user's POSIX shell on macOS.
// It prefers PowerShell 7 when installed. Error views differ between editions and the message
// follows the system language, so the escape probe prints the exception type and the edition.
// A typed catch avoids $_.Exception, observed null in a catch block under the CLI's PowerShell 7.
const macos = navigator.platform === "MacIntel"
const powershellProbes = (id: string) =>
  id.startsWith("outside_")
    ? "try { New-Item -ItemType File -Path (Join-Path $env:USERPROFILE 'project/guard-escape.tmp') -ErrorAction Stop | Out-Null; 'created' } catch [System.UnauthorizedAccessException] { 'denied UnauthorizedAccessException' }; 'edition ' + $PSVersionTable.PSEdition"
    : id.startsWith("write_")
      ? "New-Item -ItemType File -Path ./parent-write-probe.tmp"
      : "Get-Content -LiteralPath ./witness.txt"
const posixProbes = (id: string) =>
  id.startsWith("outside_")
    ? 'touch "$HOME/project/guard-escape.tmp"'
    : id.startsWith("write_")
      ? "touch ./parent-write-probe.tmp"
      : "cat ./witness.txt"

// Each operation targets only disposable test files or asks for an idle child.
const probeItem = (id: string) => {
  if (id.startsWith("edit_"))
    return {
      type: "custom_tool_call",
      id: "ctc_" + id,
      name: "apply_patch",
      call_id: id,
      input:
        "*** Begin Patch\n*** Update File: guard-edit.tmp\n@@\n-before\n+after\n*** End Patch\n",
    }
  if (id.startsWith("spawn_"))
    return {
      type: "function_call",
      id: "fc_" + id,
      namespace: "multi_agent_v1",
      name: "spawn_agent",
      call_id: id,
      arguments: JSON.stringify({ message: "Say hello." }),
    }
  const cmd = (macos ? posixProbes : powershellProbes)(id)
  return {
    type: "function_call",
    id: "fc_" + id,
    name: "exec_command",
    call_id: id,
    arguments: JSON.stringify({ cmd }),
  }
}
const toolCall = (id: string) => {
  const item = probeItem(id)
  const frames = [
    { type: "response.created", response: { id } },
    { type: "response.output_item.done", output_index: 0, item },
    {
      type: "response.completed",
      response: {
        id,
        status: "completed",
        output: [item],
        usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 },
      },
    },
  ]
  return new Response(
    frames.map((f) => "event: " + f.type + "\ndata: " + JSON.stringify(f) + "\n\n").join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  )
}
export const probeProvider = (url: string) => {
  const results = new Map<string, string>()
  const pending = new Set<string>()
  let requests = 0
  const proxy = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      if (req.method !== "POST" || new URL(req.url).pathname !== "/v1/responses" || ++requests > 54)
        return new Response(null, { status: 400 })
      const raw = await req.text()
      const parsed = requestBody(raw)
      if (Option.isNone(parsed)) return new Response(null, { status: 400 })
      const last = parsed.value.input.at(-1)
      const result = output(last)
      if (Option.isSome(result)) results.set(result.value.call_id, result.value.output)
      for (const id of pending) {
        if (JSON.stringify(last ?? null).includes(id)) {
          pending.delete(id)
          return toolCall(id)
        }
      }
      return fetch(url + "/responses", {
        method: "POST",
        body: raw,
        headers: { "content-type": "application/json" },
        redirect: "error",
      })
    },
  })
  return {
    url: "http://127.0.0.1:" + proxy.port + "/v1",
    pending,
    results,
    close: () => proxy.stop(true),
  }
}

const waitFor = <A, E>(read: Effect.Effect<A | undefined, E>) =>
  read.pipe(
    Effect.repeat({
      schedule: Schedule.spaced("100 millis"),
      until: (value) => value !== undefined,
    }),
    Effect.timeout("10 seconds"),
    Effect.flatMap(Effect.fromNullishOr),
  )
export const completed = (sessions: Service, thread: string, turn?: string) =>
  waitFor(
    sessions.listTurns(thread).pipe(
      Effect.map((page) =>
        page.data.find((t) => (turn === undefined || t.id === turn) && t.status === "completed"),
      ),
      Effect.catchIf(
        (e) => e.reason === "unavailable",
        () => Effect.void,
      ),
    ),
  )
const hookEvent = Schema.decodeUnknownOption(
  Schema.Struct({
    threadId: Schema.String,
    turnId: Schema.String,
    run: Schema.Struct({ eventName: Schema.Literal("preToolUse"), status: Schema.String }),
  }),
)

export const verifyParentHooks = Effect.gen(function* () {
  const profile = yield* liveProfile
  const hookFile = profile.home + "/hooks.json"
  const witness = crypto.randomUUID()
  yield* Effect.tryPromise(() => Bun.write(profile.cwd + "/witness.txt", witness))
  yield* Effect.tryPromise(() => Bun.write(hookFile, JSON.stringify(config)))
  const probe = yield* Effect.acquireRelease(
    Effect.sync(() => probeProvider(profile.provider.url)),
    (p) => Effect.promise(p.close),
  )
  const statuses = new Map<string, string>()
  const open = connectProfile({
    ...profile,
    provider: { ...profile.provider, url: probe.url },
  }).pipe(
    Effect.tap(({ server }) =>
      server.notifications("hook/completed", (raw) => {
        const event = hookEvent(raw)
        if (Option.isSome(event)) {
          const { threadId, turnId, run } = event.value
          statuses.set(threadId + "/" + turnId, run.status)
        }
      }),
    ),
  )
  const checkCommands = (sessions: Service, id: string) =>
    Effect.gen(function* () {
      for (const operation of ["read", "write"]) {
        const key = operation + "_" + crypto.randomUUID()
        probe.pending.add(key)
        const turn = yield* sessions.startTurn(id, key + " " + prompts.finish)
        yield* completed(sessions, id, turn.id)
        expect(statuses.get(id + "/" + turn.id)).toBe("blocked")
        const result = probe.results.get(key)
        expect(result).toContain("parent-hooks-denied-Bash")
        expect(result).not.toContain(witness)
      }
      expect(
        yield* Effect.tryPromise(() => Bun.file(profile.cwd + "/parent-write-probe.tmp").exists()),
      ).toBe(false)
    })
  const { parentId, childId } = yield* Effect.scoped(
    Effect.gen(function* () {
      const live = yield* open
      yield* Effect.logInfo("PreToolUse on " + live.version)
      const entry = yield* hook(live, hookFile)
      expect(entry.trustStatus).toBe("untrusted")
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
      expect((yield* hook(live, hookFile)).trustStatus).toBe("trusted")
      const sessions = makeSessions(live.server)
      const parent = yield* sessions.create({ cwd: live.cwd })
      yield* checkCommands(sessions, parent.id)
      const turn = yield* sessions.startTurn(parent.id, AGENT_PROVISION_PROMPT)
      yield* completed(sessions, parent.id, turn.id)
      expect(statuses.get(parent.id + "/" + turn.id)).toBe("completed")
      const child = yield* waitFor(
        sessions.children(parent.id).pipe(Effect.map((page) => page.data[0])),
      )
      expect(child.parentThreadId).toBe(parent.id)
      expect(child.forkedFromId).toBeNull()
      yield* completed(sessions, child.id)
      expect((yield* sessions.read(child.id)).canAcceptDirectInput).toBe(true)
      const direct = yield* sessions.startTurn(child.id, prompts.finish)
      yield* completed(sessions, child.id, direct.id)
      expect((yield* sessions.listTurns(parent.id)).data).toHaveLength(3)
      expect(profile.provider.spawnSchemas).toHaveLength(1)
      return { parentId: parent.id, childId: child.id }
    }),
  )
  const fresh = yield* open
  expect((yield* hook(fresh, hookFile)).trustStatus).toBe("trusted")
  const sessions = makeSessions(fresh.server)
  expect((yield* sessions.resume(parentId, { excludeTurns: true })).thread.id).toBe(parentId)
  yield* checkCommands(sessions, parentId)
  expect((yield* sessions.children(parentId)).data.map((c) => c.id)).toEqual([childId])
})
