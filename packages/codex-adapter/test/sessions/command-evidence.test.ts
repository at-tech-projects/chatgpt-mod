import { expect, test } from "bun:test"

import { Effect } from "effect"

import { makeSessions } from "../../src/sessions/host.ts"

const input = "git diff --check HEAD~1 HEAD"
const host = '"C:\\path\\pwsh.exe"'
const raw = host + " -Command '" + input + "'"
const action = { type: "unknown", command: input }
const recorded = {
  kind: "command",
  id: "cmd",
  command: raw,
  status: "completed",
  exitCode: 0,
  output: "log",
} as const

const read = (command: string, commandActions: unknown, status = "completed", exitCode = 0) => {
  const item = {
    type: "commandExecution",
    id: "cmd",
    command,
    commandActions,
    status,
    exitCode,
    aggregatedOutput: "log",
  }
  const turn = {
    id: "T",
    rootTurnId: null,
    status: "completed",
    itemsView: "full",
    error: null,
    startedAt: null,
    completedAt: null,
    durationMs: null,
    items: [item],
  }
  const sessions = makeSessions({
    request: (method, params) => {
      expect(method).toBe("thread/turns/list")
      expect(params).toEqual({ threadId: "child", itemsView: "full" })
      return Effect.succeed({ data: [turn], nextCursor: null, backwardsCursor: null })
    },
    notifications: () => Effect.void,
    interceptRequests: () => Effect.die("Unexpected interceptor"),
  })
  return Effect.runSync(sessions.listTurns("child", { itemsView: "full" })).data[0]?.items[0]
}

test("Desktop preserves doubled separators in the raw runtime path", () => {
  const command = String.raw`"C:\\Users\\arthur\\.cache\\codex-runtimes\\codex-primary-runtime\\dependencies\\native\\powershell\\pwsh.exe" -Command 'git diff --check HEAD~1 HEAD'`
  expect(read(command, [action])).toEqual({ ...recorded, command, logicalCommand: input })
  for (const path of [
    String.raw`"C:\\path\pwsh.exe"`,
    String.raw`"C:\path\\pwsh.exe"`,
    String.raw`"C:\\\path\\\pwsh.exe"`,
  ]) {
    const mixed = raw.replace(host, path)
    expect(read(mixed, [action])).toEqual({ ...recorded, command: mixed })
  }
})

test("turn history keeps the full host command and the one exact logical input", () => {
  expect(read(raw, [action])).toEqual({ ...recorded, logicalCommand: input })
  const other = "\"D:\\Program Files\\PowerShell\\7\\pwsh.exe\" -Command 'bun test --bail'"
  expect(read(other, [{ ...action, command: "bun test --bail" }], "failed", 1)).toEqual({
    ...recorded,
    command: other,
    logicalCommand: "bun test --bail",
    status: "failed",
    exitCode: 1,
  })
})

test("the entire unfiltered action array must corroborate one literal argument", () => {
  for (const actions of [
    undefined,
    null,
    [],
    {},
    [action, action],
    [null, action],
    [action, "extra"],
    [{ command: input }],
    [{ type: "unknown", command: 4 }],
    [{ ...action, command: "git diff" }],
    [{ ...action, command: input.toUpperCase() }],
    [{ ...action, command: input + " " }],
  ]) {
    expect(read(raw, actions)).toEqual(recorded)
  }
})

test("only a complete recognized wrapper can provide logical command evidence", () => {
  for (const command of [
    input,
    raw.replace(host, "pwsh"),
    raw.replace(host, '"pwsh.exe"'),
    raw.replace(host, '"C:\\path\\fakepwsh.exe"'),
    raw.replace(host, '"C:\\path\\pwsh.exe.bak"'),
    raw.replace(host, '"C:\\path\\..\\pwsh.exe"'),
    raw.replace(host, '"C:\\path\\cmd.exe"'),
    raw.replace("-Command", "-NoProfile -Command"),
    raw.replace("-Command", "-File"),
    raw.replace(input, "echo " + input),
    raw.replace(input, input + " && echo more"),
    raw.replace(input, " " + input),
    raw.replace(input, input.replace("diff ", "diff  ")),
    raw.replaceAll("'", '"'),
    "prefix " + raw,
    raw + " extra",
    raw + "\n",
    raw + " ",
    raw + "; echo more",
  ]) {
    expect(read(command, [action])).toEqual({ ...recorded, command })
  }
  for (const script of ["one' 'two", "one\nsecond", "one' ; 'second", " padded "]) {
    const command = raw.replace(input, script)
    expect(read(command, [{ ...action, command: script }])).toEqual({ ...recorded, command })
  }
})

test("macOS turns attest the input of a login shell wrapper with one exact action", () => {
  const typed = "/Users/arthur/.bun/bin/bun test"
  const shell = "/bin/zsh -lc '" + typed + "'"
  const actions = [{ type: "unknown", command: typed }]
  expect(read(shell, actions)).toEqual({ ...recorded, command: shell, logicalCommand: typed })
  for (const login of ["/bin/bash", "/bin/sh", "/opt/homebrew/bin/bash"]) {
    const command = shell.replace("/bin/zsh", login)
    expect(read(command, actions)).toEqual({ ...recorded, command, logicalCommand: typed })
  }
  for (const command of [
    typed,
    "zsh -lc '" + typed + "'",
    "/bin/../tmp/zsh -lc '" + typed + "'",
    "/usr/local/bin/fish -lc '" + typed + "'",
    "/bin/zshx -lc '" + typed + "'",
    shell.replace("-lc", "-c"),
    shell.replace("-lc", "-l -c"),
    shell.replaceAll("'", '"'),
    shell + " extra",
    shell + "\n",
    '/bin/zsh -lc "echo \\"it\'s\\" && ls -a"',
  ])
    expect(read(command, actions)).toEqual({ ...recorded, command })
  // A compound input is parsed into a partial action, which never corroborates the whole input.
  const compound = "/bin/zsh -lc 'git status && bun test'"
  expect(read(compound, [{ type: "unknown", command: "bun test" }])).toEqual({
    ...recorded,
    command: compound,
  })
})
