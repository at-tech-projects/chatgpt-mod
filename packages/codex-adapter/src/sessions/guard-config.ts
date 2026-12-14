import type { GuardedSessionOptions, SessionError, Worktrees } from "@chatgpt-mod/sdk"
import { type Effect, Schema } from "effect"

import { developerInstructions } from "./root-instructions.ts"

// Only the dedicated thread receives these session flags. Never persist trust or accept a
// command, hash, path or allow-list from the plugin or a hooks/list response.

// The Windows CLI runs the command in PowerShell 7 when installed, else in Windows PowerShell 5.1.
// Its bytes and hash must not change. 5.1 autoloads ConvertFrom-Json through its module analysis
// cache. Without that cache it scanned every installed module for 12 to 21 s on a CI runner, beyond
// the 5 s timeout, and every call was blocked. Importing the module by name took 0.2 s.
const windowsCommand = String.raw`$ErrorActionPreference = 'Stop'
Import-Module Microsoft.PowerShell.Utility
$pass = $false
try {
  $c = [Console]::In.ReadToEnd() | ConvertFrom-Json
  if ($c.hook_event_name -ceq 'PreToolUse' -and !$c.tool_target_is_remote -and ($c.session_id -as [guid])) {
    if ($null -eq $c.agent_id) {
      $argsForSpawn = $c.tool_input
      $pass = $c.tool_name -ceq 'spawn_agent' -and $argsForSpawn.message -is [string] -and $argsForSpawn.message -ceq 'Reply READY only. Do not use any tools or do any work.' -and @($argsForSpawn.PSObject.Properties.Name).Count -eq 1
    } elseif (($c.agent_id -as [guid]) -and $c.agent_id -ne $c.session_id) {
      $base = [regex]::Escape([IO.Path]::Combine([IO.Path]::GetFullPath($env:USERPROFILE),'.codex','worktrees'))
      $pass = $c.cwd -match ('^'+$base+'\\[a-f0-9]{32}\\[^\\\/]+$') -and $c.tool_name -cne 'spawn_agent'
    }
  }
} catch { $pass = $false }
if ($pass) { Write-Output '{}' } else {
  @{hookSpecificOutput=@{hookEventName='PreToolUse';permissionDecision='deny';permissionDecisionReason='codex-mod-delegation-only'}} | ConvertTo-Json -Compress
}`

// The macOS CLI runs the command with the user's shell (`zsh -c` in the verified build). The
// whole script sits in one single-quoted argument without quotes or backslashes, so zsh, bash,
// sh and fish pass it unchanged. JavaScript for Automation ships with macOS and only parses the
// JSON read on standard input. Same rules as on Windows, with exact (case-sensitive) paths.
const macosScript = `ObjC.import("Foundation")
function run() {
  var pass = false
  try {
    var data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
    var c = JSON.parse($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js)
    var uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    var text = function (v) { return typeof v === "string" }
    if (c !== null && typeof c === "object" && c.hook_event_name === "PreToolUse" && !c.tool_target_is_remote && text(c.session_id) && uuid.test(c.session_id)) {
      if (c.agent_id === undefined || c.agent_id === null) {
        var i = c.tool_input
        pass = c.tool_name === "spawn_agent" && i !== null && typeof i === "object" && !Array.isArray(i) && Object.keys(i).length === 1 && i.message === "Reply READY only. Do not use any tools or do any work."
      } else if (text(c.agent_id) && uuid.test(c.agent_id) && c.agent_id !== c.session_id) {
        var home = $.NSProcessInfo.processInfo.environment.objectForKey("HOME").js
        var base = text(home) && /^[/][^/]/.test(home) ? home.replace(/[/]+$/, "") + "/.codex/worktrees/" : null
        var rest = base !== null && text(c.cwd) && c.cwd.indexOf(base) === 0 ? c.cwd.slice(base.length) : ""
        pass = /^[a-f0-9]{32}[/][^/]+$/.test(rest) && !/[/][.][.]?$/.test(rest) && c.tool_name !== "spawn_agent"
      }
    }
  } catch (e) { pass = false }
  return pass ? "{}" : JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "codex-mod-delegation-only" } })
}`
const macosCommand = `/usr/bin/osascript -l JavaScript -e '${macosScript}'`

const flagsFor = (command: string, key: string, hash: string) => ({
  sandbox: "read-only",
  approvalPolicy: "never",
  developerInstructions,
  config: {
    features: { multi_agent_v2: false },
    hooks: {
      PreToolUse: [
        { matcher: ".*", hooks: [{ type: "command", command, onFailure: "block", timeout: 5 }] },
      ],
      state: { [key]: { trusted_hash: hash } },
    },
  },
})

const expectedFor = (command: string, key: string, hash: string) =>
  Schema.is(
    Schema.Struct({
      key: Schema.Literal(key),
      eventName: Schema.Literal("preToolUse"),
      source: Schema.Literal("sessionFlags"),
      handlerType: Schema.Literal("command"),
      async: Schema.Literal(false),
      enabled: Schema.Literal(true),
      matcher: Schema.Literal(".*"),
      currentHash: Schema.Literal(hash),
      command: Schema.Literal(command),
      trustStatus: Schema.Literal("trusted"),
      environmentId: Schema.Null,
      pluginId: Schema.Null,
    }),
  )

/** Desktop platforms whose CLI was verified to run the session-local PreToolUse hook. */
export type LocalGuardPlatform = "windows" | "macos"

const windowsDrive = /^[a-z]:[\\/]/iu
// A single leading slash: excludes relative paths and `//host` network forms.
const posixRoot = /^\/(?!\/)/u

// Windows folders compare without case or separator style; the server may normalize either.
const windowsFolder = (path: string) => path.replaceAll("/", "\\").toLowerCase()

/** Everything that differs between platforms for the session-local guard. */
export interface LocalGuard {
  readonly platform: LocalGuardPlatform
  /** Absolute local folder that may host a guarded parent (no relative or network path). */
  readonly localFolder: RegExp
  /** Compares a requested folder with the one the server reports. */
  readonly sameFolder: (left: string, right: string) => boolean
  readonly flags: ReturnType<typeof flagsFor>
  /** Exactly the hook this adapter declared, as reported by hooks/list. */
  readonly installed: (hook: unknown) => boolean
}

const guardFor = (
  platform: LocalGuardPlatform,
  command: string,
  key: string,
  hash: string,
  localFolder: RegExp,
  sameFolder: LocalGuard["sameFolder"],
): LocalGuard => ({
  platform,
  localFolder,
  sameFolder,
  flags: flagsFor(command, key, hash),
  installed: expectedFor(command, key, hash),
})

export const localGuards: Readonly<Record<LocalGuardPlatform, LocalGuard>> = {
  windows: guardFor(
    "windows",
    windowsCommand,
    String.raw`C:\<session-flags>\config.toml:pre_tool_use:0:0`,
    "sha256:2e433349f77471e03c474a208c67721a9b1fca4dc81f95394c097f607929b0e7",
    windowsDrive,
    (left, right) => windowsFolder(left) === windowsFolder(right),
  ),
  macos: guardFor(
    "macos",
    macosCommand,
    "/<session-flags>/config.toml:pre_tool_use:0:0",
    "sha256:00ecfa2f2d2608b5245a4ce6854acc6281891d51706715f56ee85261721bd9a0",
    posixRoot,
    (left, right) => left === right,
  ),
}

/** The worktree host and the platform guard of a window allowed to scope worktree access. */
export interface GuardScope {
  readonly worktrees: Worktrees["Service"]
  readonly guard: LocalGuard
  /** Private receipt of a guarded root. Without it, the host never reloads a root. */
  readonly saved?: (chatId: string) => Effect.Effect<
    | {
        readonly options?: GuardedSessionOptions
        readonly coordination?: string
        readonly channel?: "instructions"
      }
    | undefined,
    SessionError
  >
}

export const sessionFlags = (
  guard: LocalGuard,
  child?: string,
  options?: GuardedSessionOptions,
) => {
  const { flags } = guard
  if (child === undefined && options === undefined) return flags
  const agents = {
    ...(child !== undefined && { default_subagent_model: child }),
    ...(options && { max_concurrent_threads_per_session: options.maxConcurrentThreads }),
  }
  return { ...flags, config: { ...flags.config, agents } }
}

const worktreeSandbox = (readOnly: boolean) =>
  readOnly
    ? { type: "readOnly", networkAccess: false }
    : {
        type: "workspaceWrite",
        writableRoots: [],
        networkAccess: false,
        excludeTmpdirEnvVar: true,
        excludeSlashTmp: true,
      }

export const worktreePolicy = (cwd: string, readOnly: boolean) => ({
  cwd,
  runtimeWorkspaceRoots: [cwd],
  approvalPolicy: "never",
  sandboxPolicy: worktreeSandbox(readOnly),
})
