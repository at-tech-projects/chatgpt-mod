import { expect, test } from "bun:test"
import { strict as assert } from "node:assert"
import { link, readFile, readdir, rename, writeFile } from "node:fs/promises"
import { join } from "node:path"

import type { WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect } from "effect"

import type { Git } from "../src/main/worktrees/git.ts"
import { makeWorktreeHandler } from "../src/main/worktrees/worktree.ts"
import { fixture, preflight, ready, release, request } from "./worktree-fixture.ts"

const base = "a".repeat(40)
const revision = "b".repeat(40)
const blob = "c".repeat(40)
const tree = "d".repeat(40)
const addition = ":000000 100644 " + "0".repeat(40) + " " + blob + " A\0plain.js\0"
const lookup = { ...request, _tag: "CommitReceipt", turnId: "turn-1" } as const
const preview = { ...lookup, _tag: "PreviewCommit", base } as const
const conflict = { _tag: "Error", code: "Conflict" } as const
const uncertain = { _tag: "Error", code: "Unconfirmed" } as const
const denied = { _tag: "Error", code: "PermissionDenied" } as const

const setup = async (t: Awaited<ReturnType<typeof fixture>>) => {
  const first = ready(await t.send(request))
  const policy = join(t.root, ".git", "codex-mod-commits.json")
  const index = join(t.admin, "index")
  const path = join(first.cwd, "plain.js")
  await writeFile(index, "original")
  await writeFile(path, "export const n = 1\n")
  t.state.status = "?? plain.js\0"
  const state = {
    keys: "core.hookspath\0",
    ignored: "",
    filter: "unspecified",
    mode: "100644",
    entries: "100644 " + blob + " 0\ttracked\0",
    diff: addition,
    message: "",
    lose: false,
    reject: false,
    updates: 0,
    onPrepared: () => Promise.resolve(),
  }
  const run: Git = (args, options) =>
    Effect.gen(function* () {
      const offset = args.indexOf("-C")
      const cmd = args.slice(offset + 2)
      if (cmd[0] === "config") return state.keys
      if (cmd.includes("--ignored") && cmd[0] === "ls-files") {
        assert.deepEqual(cmd.slice(1, -1), [
          "-z",
          "--cached",
          "--others",
          "--ignored",
          "--exclude-standard",
          "--",
        ])
        assert.equal(args[offset + 1], first.cwd)
        return state.ignored
      }
      if (cmd[0] === "check-attr") return "plain.js\0filter\0" + state.filter + "\0"
      if (cmd.includes("--stage")) return state.entries
      if (cmd[0] === "cat-file")
        return "tree " + tree + "\nparent " + base + "\n\n" + state.message + "\n"
      if (cmd[0] === "merge-base") return yield* ancestor()
      if (!options) return yield* t.run(args)
      assert.equal(args[0], "--git-dir=" + t.admin)
      assert.equal(args[1], "--work-tree=" + first.cwd)
      assert.equal(args[offset + 1], first.cwd)
      assert.ok(args.includes("core.hooksPath=/dev/null"))
      assert.ok(!args.includes(request.key))
      if (cmd[0] !== "update-ref") return yield* build(cmd, options)
      assert.deepEqual(cmd, [
        "update-ref",
        "--no-deref",
        "refs/heads/" + first.branch,
        revision,
        base,
      ])
      state.updates++
      if (state.reject) return yield* Effect.fail("Unavailable" as const)
      t.state.head = revision
      t.state.status = ""
      if (state.lose) return yield* Effect.fail("Unconfirmed" as const)
      return ""
    })
  const ancestor = () =>
    t.state.head === base ? Effect.fail("Unavailable" as const) : Effect.succeed("")
  const build: Git = (cmd, options) =>
    Effect.gen(function* () {
      assert.equal(options?.index, index + ".lock")
      const input = new TextDecoder().decode(options.input)
      switch (cmd[0] ?? "") {
        case "read-tree":
          assert.equal(cmd.at(-1), base)
          return ""
        case "hash-object":
          assert.deepEqual(cmd, ["hash-object", "--no-filters", "-w", "--stdin"])
          assert.equal(input, "export const n = 1\n")
          return blob + "\n"
        case "update-index":
          assert.equal(input, state.mode + " " + blob + "\tplain.js\0")
          yield* Effect.promise(() => writeFile(index + ".lock", "prepared"))
          return ""
        case "write-tree":
          return tree + "\n"
        case "diff-tree":
          assert.ok(
            cmd.includes("--raw") && cmd.includes("--no-abbrev") && cmd.includes("--no-renames"),
          )
          return state.diff
        case "-c":
          assert.ok(cmd.includes("commit-tree") && cmd.includes("--no-gpg-sign"))
          assert.equal(cmd[cmd.indexOf("-p") + 1], base)
          state.message = String(cmd.at(-1))
          yield* Effect.promise(state.onPrepared)
          return revision + "\n"
        default:
          assert.fail("Unexpected Git operation")
      }
    })
  // Each request uses a new handler, with the same disk state.
  const send = (input: WorktreeRequest) =>
    Effect.runPromise(makeWorktreeHandler(t.home, run)(t.root, input))
  const proposal = async () => {
    const { commit } = ready(await send(preview))
    assert.ok(commit)
    expect(commit).toMatchObject({ base, revision: null, paths: ["plain.js"] })
    return { ...preview, _tag: "Commit", fingerprint: commit.fingerprint } as const
  }
  return { send, proposal, state, policy, path, index }
}

test("a mapped project can record an exact change on its existing lease and retain proof across successors", async () => {
  await using t = await fixture()
  const f = await setup(t)
  expect(ready(await f.send(lookup)).commit).toBeNull()
  const input = await f.proposal()
  expect(f.state.updates).toBe(0)
  const rootIndex = join(t.root, ".git", "index")
  const rootFile = join(t.root, "plain.js")
  await writeFile(rootIndex, "main")
  await writeFile(rootFile, "local edit")
  const saved = ready(await f.send(input))
  expect(await readFile(rootIndex, "utf8")).toBe("main")
  expect(await readFile(rootFile, "utf8")).toBe("local edit")
  expect(saved.commit).toEqual({
    base,
    revision,
    fingerprint: input.fingerprint,
    paths: ["plain.js"],
    turnId: lookup.turnId,
  })
  expect(await readFile(f.index, "utf8")).toBe("prepared")
  expect(ready(await t.send(preflight)).head).toBe(revision)
  expect(await f.send(input)).toEqual(conflict)
  expect(await t.send(release)).toEqual({ _tag: "Released" })
  expect(await f.send(lookup)).toEqual(saved)
  ready(await t.send({ ...request, agentId: "new" }))
  t.state.head = "e".repeat(40)
  expect(await f.send(lookup)).toEqual(saved)
  expect(await f.send({ ...lookup, agentId: "alien" })).toEqual(conflict)
  expect(f.state.updates).toBe(1)
})

test("tracked edits keep their mode and a substituted receipt cannot prove a different path", async () => {
  await using t = await fixture()
  const f = await setup(t)
  t.state.status = " M plain.js\0"
  f.state.mode = "100755"
  f.state.diff = ":100755 100755 " + base + " " + blob + " M\0plain.js\0"
  f.state.entries = "100755 " + base + " 0\tplain.js\0"
  const input = await f.proposal()
  expect(ready(await f.send(input)).head).toBe(revision)
  const dir = join(t.base, ".codex-mod")
  const name = (await readdir(dir)).find((item) => item.startsWith("commit-"))
  assert.ok(name !== undefined)
  const file = join(dir, name)
  await writeFile(file, (await readFile(file, "utf8")).replace("plain.js", "other.js"))
  expect(await f.send(lookup)).toEqual(uncertain)
})

test("stale bytes, changed turn, other owner, branch or base never publish an index or ref", async () => {
  await using t = await fixture()
  const f = await setup(t)
  const input = await f.proposal()
  const wrong = [{ agentId: "other" }, { turnId: "other" }, { base: tree }]
  const results = await Promise.all(wrong.map((patch) => f.send({ ...input, ...patch })))
  for (const reply of results) expect(reply).toEqual(conflict)
  t.state.otherBranch = true
  expect(await f.send(input)).toEqual(conflict)
  t.state.otherBranch = false
  t.state.head = revision
  expect(await f.send(input)).toEqual(conflict)
  t.state.head = base
  await writeFile(f.path, "other")
  expect(await f.send(input)).toEqual(conflict)
  expect(await readFile(f.index, "utf8")).toBe("original")
  expect(f.state.updates).toBe(0)
})

test("the prepared index cannot overwrite a concurrent edit or touch the primary checkout", async () => {
  await using t = await fixture()
  const f = await setup(t)
  const primary = join(t.root, ".git", "index")
  const original = join(t.root, "plain.js")
  await writeFile(primary, "primary")
  await writeFile(original, "untouched")
  const input = await f.proposal()
  f.state.onPrepared = () => writeFile(f.index, "concurrent")
  expect(await f.send(input)).toEqual(conflict)
  expect(f.state.updates).toBe(0)
  expect(await readFile(f.index, "utf8")).toBe("concurrent")
  expect(await readFile(primary, "utf8")).toBe("primary")
  expect(await readFile(original, "utf8")).toBe("untouched")
})

test("a substituted index lock is neither published nor deleted", async () => {
  await using t = await fixture()
  const f = await setup(t)
  const input = await f.proposal()
  const lock = f.index + ".lock"
  f.state.onPrepared = () => writeFile(lock, "foreign index")
  expect(await f.send(input)).toEqual(conflict)
  expect(f.state.updates).toBe(0)
  expect(await readFile(lock, "utf8")).toBe("foreign index")
  expect(await readFile(f.index, "utf8")).toBe("original")
})

test("the optional policy restricts an authorized project and is rechecked before publication", async () => {
  await using t = await fixture()
  const f = await setup(t)
  const allow = (paths: string[], projectId: string = request.projectId) =>
    writeFile(f.policy, JSON.stringify({ plugin: request.plugin, projectId, paths }))
  await allow(["plain.js"], "other")
  expect(await f.send(preview)).toEqual(denied)
  await allow(["other.js"])
  expect(await f.send(preview)).toEqual(denied)
  await allow(["plain.js"])
  const input = await f.proposal()
  f.state.onPrepared = () => allow(["elsewhere.js"])
  expect(await f.send(input)).toEqual(denied)
  expect(f.state.updates).toBe(0)
  expect(await readFile(f.index, "utf8")).toBe("original")
})

test.each([
  "",
  "?? .env\0",
  "?? keys.pem\0",
  "!! plain.js\0",
  "A  plain.js\0",
  " D tracked\0",
  " D tracked\0?? plain.js\0",
  "R  plain.js\0tracked\0",
  " R plain.js\0tracked\0",
  "?? plain.js\0!! ignored.js\0",
  "?? plain.js\0?? PLAIN.js\0",
  "?? plain.js:stream\0",
  "?? C:/plain.js\0",
  "?? dir\\plain.js\0",
  "?? ../plain.js\0",
  "?? plain.js\0?? .git/config\0",
  "?? plain.js",
])(
  "no partial commit for hidden, ignored, staged, unsafe or ambiguous changes %#",
  async (status) => {
    await using t = await fixture()
    const f = await setup(t)
    t.state.status = status
    expect((await f.send(preview))._tag).toBe("Error")
    expect(f.state.updates).toBe(0)
  },
)

test.each(["filter.lfs.process", "hook.arbitrary.event", "hook.custom.command", "include.path"])(
  "external driver %s blocks inspection before status",
  async (key) => {
    await using t = await fixture()
    const f = await setup(t)
    f.state.keys = key + "\0"
    expect(await f.send(preview)).toEqual(denied)
    expect(t.commands("status")).toHaveLength(0)
  },
)

test("a tracked edit that becomes ignored after preview cannot be recorded", async () => {
  await using t = await fixture()
  const f = await setup(t)
  t.state.status = " M plain.js\0"
  f.state.entries = "100644 " + base + " 0\tplain.js\0"
  const input = await f.proposal()
  f.state.ignored = "plain.js\0"
  expect(await f.send(input)).toEqual(denied)
  expect(f.state.updates).toBe(0)
  expect(await readFile(f.index, "utf8")).toBe("original")
})

test.each(["con .txt", "dir/LPT1  .md", "aux .js", "NUL .backup", "src./ok"])(
  "reject ambiguous Windows name %s anywhere in the policy",
  async (path) => {
    await using t = await fixture()
    const f = await setup(t)
    const paths = ["plain.js", path]
    await writeFile(
      f.policy,
      JSON.stringify({ plugin: request.plugin, projectId: request.projectId, paths }),
    )
    expect(await f.send(preview)).toEqual(denied)
  },
)

test("a case-only alias of a tracked file is not an addition", async () => {
  await using t = await fixture()
  const f = await setup(t)
  f.state.entries = "100644 " + base + " 0\tPlain.js\0"
  expect(await f.send(preview)).toEqual(conflict)
})

test("replacing a file with identical bytes invalidates its preview", async () => {
  await using t = await fixture()
  const f = await setup(t)
  const input = await f.proposal()
  const original = join(t.temp, "original")
  await rename(f.path, original)
  await writeFile(f.path, await readFile(original))
  expect(await f.send(input)).toEqual(conflict)
  expect(f.state.updates).toBe(0)
})

test("a file marked for LFS cannot be stored as a plain blob", async () => {
  await using t = await fixture()
  const f = await setup(t)
  f.state.filter = "lfs"
  expect(await f.send(preview)).toEqual(denied)
  expect(f.state.updates).toBe(0)
})

test.each([new Uint8Array([0]), new Uint8Array(512 * 1024 + 1)])(
  "binary and oversized content %# is denied",
  async (bytes) => {
    await using t = await fixture()
    const f = await setup(t)
    await writeFile(f.path, bytes)
    expect(await f.send(preview)).toEqual(denied)
    expect(f.state.updates).toBe(0)
  },
)

test("hard links cannot include external content", async () => {
  await using t = await fixture()
  const f = await setup(t)
  await link(f.path, join(t.temp, "alias"))
  expect(await f.send(preview)).toEqual(conflict)
  expect(f.state.updates).toBe(0)
})

test.each([
  addition.replace("plain.js", "sensitive"),
  addition.replace(blob, tree),
  addition.replace("100644", "100755"),
  addition.replace(" A\0", " R\0"),
])("a different path, blob, mode or status prevents publication %#", async (diff) => {
  await using t = await fixture()
  const f = await setup(t)
  const input = await f.proposal()
  f.state.diff = diff
  expect(await f.send(input)).toEqual(conflict)
  expect(f.state.message).toBe("")
  expect(f.state.updates).toBe(0)
})

test("edits during preparation prevent publication", async () => {
  await using t = await fixture()
  const f = await setup(t)
  const input = await f.proposal()
  f.state.onPrepared = () => writeFile(f.path, "changed")
  expect(await f.send(input)).toEqual(conflict)
  expect(f.state.updates).toBe(0)
})

test.each([true, false])(
  "a lost publish reply is observed, never replayed (rejected %s)",
  async (reject) => {
    await using t = await fixture()
    const f = await setup(t)
    const input = await f.proposal()
    f.state.lose = true
    f.state.reject = reject
    expect(await f.send(input)).toEqual(uncertain)
    expect(await f.send(input)).toEqual(uncertain)
    const result = await f.send(lookup)
    if (reject) expect(result).toEqual(uncertain)
    else expect(ready(result).commit?.revision).toBe(revision)
    const dir = join(t.base, ".codex-mod")
    const name = (await readdir(dir)).find((item) => item.startsWith("commit-"))
    assert.ok(name !== undefined)
    await writeFile(join(dir, name), "{}")
    expect(await f.send(lookup)).toEqual(uncertain)
    expect(f.state.updates).toBe(1)
  },
)
