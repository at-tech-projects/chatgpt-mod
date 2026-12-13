import { expect, test } from "bun:test"

import { Effect } from "effect"

import { type LocalGuard, localGuards } from "../../src/sessions/guard-config.ts"
import { fixture, macTree, parent, source, userModel } from "./guard-fixture.ts"

const folder = "/Users/me/project"
const mac = localGuards.macos
const commandOf = (guard: LocalGuard) => {
  const [hook] = guard.flags.config.hooks.PreToolUse.flatMap((entry) => entry.hooks)
  if (!hook) throw new Error("Missing hook")
  return hook.command
}
const macCommand = commandOf(mac)

const macFixture = () => {
  const setup = fixture(folder, mac)
  setup.state.parent.cwd = folder
  setup.state.agent.cwd = macTree
  return setup
}

test("a macOS window declares the JavaScript for Automation hook under the POSIX session key", () => {
  const { service, sent } = macFixture()
  if (!service.createGuarded) throw new Error("Missing guard")
  expect(Effect.runSync(service.createGuarded(source.id)).status).toBe("guarded")
  expect(sent("thread/start")[0]).toMatchObject({
    cwd: folder,
    sandbox: "read-only",
    approvalPolicy: "never",
    config: { hooks: mac.flags.config.hooks },
  })
  expect(macCommand.startsWith("/usr/bin/osascript -l JavaScript -e '")).toBe(true)
  // One single-quoted argument: no other quote and no backslash for any POSIX shell or fish.
  expect(macCommand.match(/'/gu)).toHaveLength(2)
  expect(macCommand.includes("\\")).toBe(false)
  expect(Object.keys(mac.flags.config.hooks.state)).toEqual([
    "/<session-flags>/config.toml:pre_tool_use:0:0",
  ])
})

test("a macOS window never accepts the Windows hook as its guard, nor the reverse", () => {
  const { service, state } = macFixture()
  if (!service.createGuarded) throw new Error("Missing guard")
  expect(Effect.runSync(service.createGuarded(source.id)).status).toBe("guarded")
  const windows = localGuards.windows.flags.config.hooks
  const [key] = Object.keys(windows.state)
  state.hook = {
    ...state.hook,
    key,
    command: commandOf(localGuards.windows),
    currentHash: key === undefined ? undefined : windows.state[key]?.trusted_hash,
  }
  expect(Effect.runSync(service.protection(parent.id)).status).toBe("blocked")
  expect(localGuards.windows.installed(state.hook)).toBe(true)
  expect(mac.installed(state.hook)).toBe(false)
})

test("a new chat on macOS needs an absolute POSIX folder, compared exactly with the server's", () => {
  const { service, sent } = macFixture()
  const create = service.createGuardedAt
  if (!create) throw new Error("Missing guard")
  expect(Effect.runSync(create({ cwd: folder, model: userModel })).status).toBe("guarded")
  expect(sent("thread/start")).toHaveLength(1)
  for (const cwd of ["C:\\Users\\me\\project", "project", "//host/share", macTree])
    expect(Effect.runSync(Effect.flip(create({ cwd, model: null }))).reason).toBe("unavailable")
  expect(sent("thread/start")).toHaveLength(1)
  // APFS may ignore case, the guard does not: the reported folder must be the requested one.
  expect(
    Effect.runSync(Effect.flip(create({ cwd: "/users/me/PROJECT", model: null }))).reason,
  ).toBe("unavailable")
  expect(sent("thread/name/set")).toHaveLength(1)
})

test("a Windows window still refuses a POSIX folder for a new guarded chat", () => {
  const { service, sent } = fixture()
  const create = service.createGuardedAt
  if (!create) throw new Error("Missing guard")
  expect(Effect.runSync(Effect.flip(create({ cwd: folder, model: null }))).reason).toBe(
    "unavailable",
  )
  expect(sent("thread/start")).toEqual([])
})

const S = "01a26fa3-6bf0-7cd3-a61f-410aabbc41ad"
const A = "01a26fa3-6bf0-7cd3-a61f-410aabbc41ae"
const home = "/Users/x y/home"
const slot = home + "/.codex/worktrees/0123456789abcdef0123456789abcdef"
const ready = "Reply READY only. Do not use any tools or do any work."
const call = { session_id: S, hook_event_name: "PreToolUse" }
const child = { ...call, agent_id: A }
const decisions: ReadonlyArray<readonly [string, unknown, boolean]> = [
  ["parent command", { ...call, tool_name: "Bash", tool_input: { command: "ls" } }, false],
  [
    "parent fixed spawn",
    { ...call, tool_name: "spawn_agent", tool_input: { message: ready } },
    true,
  ],
  [
    "parent null agent",
    { ...call, agent_id: null, tool_name: "spawn_agent", tool_input: { message: ready } },
    true,
  ],
  [
    "parent extra field",
    { ...call, tool_name: "spawn_agent", tool_input: { message: ready, x: 1 } },
    false,
  ],
  [
    "parent other message",
    { ...call, tool_name: "spawn_agent", tool_input: { message: "Hi" } },
    false,
  ],
  [
    "remote target",
    {
      ...call,
      tool_name: "spawn_agent",
      tool_target_is_remote: true,
      tool_input: { message: ready },
    },
    false,
  ],
  [
    "other event",
    {
      ...call,
      hook_event_name: "PostToolUse",
      tool_name: "spawn_agent",
      tool_input: { message: ready },
    },
    false,
  ],
  [
    "invalid session",
    { ...call, session_id: "x", tool_name: "spawn_agent", tool_input: { message: ready } },
    false,
  ],
  ["child in checkout", { ...child, tool_name: "Bash", cwd: slot + "/project" }, true],
  ["child edit", { ...child, tool_name: "apply_patch", cwd: slot + "/project" }, true],
  ["child spawn", { ...child, tool_name: "spawn_agent", cwd: slot + "/project" }, false],
  ["child outside", { ...child, tool_name: "Bash", cwd: "/Users/x y/project" }, false],
  ["child nested", { ...child, tool_name: "Bash", cwd: slot + "/project/src" }, false],
  ["child parent folder", { ...child, tool_name: "Bash", cwd: slot + "/.." }, false],
  [
    "child other home",
    {
      ...child,
      tool_name: "Bash",
      cwd: "/Users/other/.codex/worktrees/0123456789abcdef0123456789abcdef/p",
    },
    false,
  ],
  [
    "child same identity",
    { ...child, agent_id: S, tool_name: "Bash", cwd: slot + "/project" },
    false,
  ],
  ["not an object", [], false],
  ["not JSON", "{", false],
]

const denied = JSON.stringify({
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "deny",
    permissionDecisionReason: "codex-mod-delegation-only",
  },
})

const decide = async (shell: string, input: unknown) => {
  const run = Bun.spawn([shell, "-c", macCommand], {
    stdin: new TextEncoder().encode(typeof input === "string" ? input : JSON.stringify(input)),
    stdout: "pipe",
    stderr: "ignore",
    env: { HOME: home, PATH: "/usr/bin:/bin" },
  })
  const [output, code] = await Promise.all([new Response(run.stdout).text(), run.exited])
  return { code, output: output.trim() }
}

test.skipIf(navigator.platform !== "MacIntel")(
  "the macOS hook admits only the fixed delegation and a child's work in its own checkout",
  async () => {
    const cases = ["/bin/zsh", "/bin/bash"].flatMap((shell) =>
      decisions.map(([name, input, allowed]) => ({ shell, name, input, allowed })),
    )
    const results = await Promise.all(cases.map(({ shell, input }) => decide(shell, input)))
    expect(results.map((result, n) => [cases[n]?.shell, cases[n]?.name, result])).toEqual(
      cases.map(({ shell, name, allowed }) => [
        shell,
        name,
        { code: 0, output: allowed ? "{}" : denied },
      ]),
    )
  },
  30000,
)
