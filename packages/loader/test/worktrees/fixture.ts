import { strict as assert } from "node:assert"
import {
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rename,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, dirname, join, relative, sep } from "node:path"

import { WorktreeReply, type WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect, Schema } from "effect"

import type { Git } from "../../src/main/worktrees/git.ts"
import { makeWorktreeHandler } from "../../src/main/worktrees/worktree.ts"

export const cleanup = async (dir: string): Promise<void> => {
  const entries = await readdir(dir, { withFileTypes: true })
  await Promise.all(
    entries.map((entry) => {
      const path = join(dir, entry.name)
      return entry.isDirectory() && !entry.isSymbolicLink() ? cleanup(path) : unlink(path)
    }),
  )
  await rmdir(dir)
}

export const request = {
  _tag: "Acquire",
  plugin: "notes",
  projectId: "C:\\work\\project",
  chatId: "parent",
  agentId: "agent-1",
  key: "../../ticket/--other",
} as const
export const check = { ...request, _tag: "Check" } as const
export const preflight = { ...request, _tag: "Preflight" } as const
export const release = { ...request, _tag: "Release" } as const
export const ready = (reply: WorktreeReply) => {
  assert.equal(reply._tag, "Ready", JSON.stringify(reply))
  return reply
}
const baseHead = "a".repeat(40)
const slash = (path: string) => path.replaceAll(sep, "/")

export const fixture = async () => {
  const temp = await realpath(await mkdtemp(join(tmpdir(), "codex-worktree-fixture-")))
  const home = join(temp, "home")
  const root = join(temp, "a repo")
  const base = join(home, ".codex", "worktrees")
  const common = join(root, ".git")
  const admin = join(common, "worktrees", "stub")
  await mkdir(home)
  await mkdir(common, { recursive: true })
  const calls: string[][] = []
  const state = {
    cwd: "",
    branch: "",
    head: baseHead,
    extra: "",
    status: "",
    files: "H tracked\0",
    foreign: false,
    wrongTop: false,
    otherBranch: false,
    duplicate: false,
    truncated: false,
    fail: "",
    timedOut: false,
    existing: false,
    keep: false,
    leaveEmpty: false,
    refHead: "",
    symref: "",
    afterStatus: () => Promise.resolve(),
    afterList: () => Promise.resolve(),
  }
  const registry = () => {
    const main = "worktree " + slash(root) + "\0HEAD " + baseHead + "\0branch refs/heads/main\0\0"
    if (state.cwd === "") return main
    const entry =
      "worktree " +
      slash(state.cwd) +
      "\0HEAD " +
      state.head +
      "\0branch refs/heads/" +
      state.branch +
      "\0" +
      state.extra +
      "\0"
    return main + (state.truncated ? entry.slice(0, -1) : entry) + (state.duplicate ? entry : "")
  }
  const add = async (args: readonly string[]) => {
    const cwd = args.at(-2)
    assert.ok(cwd !== undefined)
    assert.match(relative(base, dirname(cwd)), /^[0-9a-f]{32}$/u)
    assert.equal(basename(cwd), basename(root))
    const branch = args.includes("-b") ? args[args.indexOf("-b") + 1] : args.at(-1)
    assert.ok(branch !== undefined)
    await mkdir(cwd)
    await mkdir(admin, { recursive: true })
    await writeFile(join(cwd, ".git"), "gitdir: " + slash(admin) + "\n")
    state.cwd = cwd
    state.branch = branch
  }
  const remove = async (args: readonly string[]) => {
    assert.notEqual(state.cwd, "")
    assert.equal(args.at(-1), state.cwd)
    if (state.keep) return
    if (state.leaveEmpty) await unlink(join(state.cwd, ".git"))
    else await rename(state.cwd, join(temp, "retired-" + basename(dirname(state.cwd))))
    state.cwd = ""
  }
  const inspect = (cwd: string) => {
    const child = cwd !== root
    const paths = [
      state.wrongTop ? root : cwd,
      child && state.foreign ? temp : common,
      child ? admin : common,
    ]
    return [...paths.map(slash), child ? state.head : baseHead, ""].join("\n")
  }
  const refLine = (ref: string) =>
    ref +
    " " +
    (state.refHead === "" ? state.head : state.refHead) +
    " commit " +
    state.symref +
    "\n"
  const reply = (cwd: string, args: readonly string[]) => {
    const ref = "refs/heads/" + state.branch
    switch (args[0] ?? "") {
      case "rev-parse":
        return inspect(cwd)
      case "symbolic-ref":
        return (state.otherBranch ? "refs/heads/other" : ref) + "\n"
      case "for-each-ref":
        if (state.existing) return refLine(String(args.at(-1)))
        return ref === args.at(-1) ? refLine(ref) : ""
      case "worktree":
        return args[1] === "list" ? registry() : ""
      case "status":
        return state.status
      case "ls-files":
        return state.files
      default:
        assert.fail("unexpected simulated git command")
    }
  }
  const run: Git = (args) =>
    Effect.gen(function* () {
      calls.push([...args])
      const offset = args.indexOf("-C")
      const cwd = args[offset + 1]
      assert.ok(cwd !== undefined)
      const cmd = args.slice(offset + 2)
      if (cmd[0] === "worktree" && cmd[1] === "add") yield* Effect.promise(() => add(cmd))
      if (cmd[0] === "worktree" && cmd[1] === "remove") yield* Effect.promise(() => remove(cmd))
      if (cmd[1] === "remove" && state.timedOut) return yield* Effect.fail("Unconfirmed" as const)
      if (cmd[0] === "status") yield* Effect.promise(state.afterStatus)
      if (cmd[1] === "list") yield* Effect.promise(state.afterList)
      if (cmd.includes(state.fail)) return yield* Effect.fail("Unavailable" as const)
      return reply(cwd, cmd)
    })
  return {
    root,
    run,
    home,
    temp,
    base,
    admin,
    state,
    calls,
    commands: (verb: string) => calls.filter((args) => args.includes(verb)),
    record: async () => {
      const folder = join(base, ".codex-mod")
      const [name] = await readdir(folder)
      assert.ok(name !== undefined)
      return join(folder, name)
    },
    send: async (input: WorktreeRequest, repo = root) => {
      const result = await Effect.runPromise(makeWorktreeHandler(home, run)(repo, input))
      assert.ok(Schema.is(WorktreeReply)(result))
      return result
    },
    [Symbol.asyncDispose]: () => cleanup(temp),
  }
}
