import { expect, test, setDefaultTimeout } from "bun:test"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { Effect } from "effect"

import type { Git } from "../../src/main/worktrees/git.ts"
import { executable, ready, repository, scope } from "./git-repository.ts"

// Each scenario runs several Git processes, which can exceed Bun’s default timeout on Windows CI.
setDefaultTimeout(30_000)

const real = test.skipIf(executable === null)
const target = { ...scope, agentId: "agent-one", key: "one" } as const
const shelve = { ...target, _tag: "Shelve" } as const

const setup = async () => {
  const repo = await repository()
  const tree = ready(await repo.acquire("one"))
  const status = () => repo.run(tree.cwd, "status", "--porcelain=v1", "--untracked-files=all")
  return { repo, tree, status }
}

real(
  "untracked and modified files are saved on a dedicated ref, then the copy is clean",
  async () => {
    const { repo, tree, status } = await setup()
    await using _ = repo
    await mkdir(join(tree.cwd, "src"))
    await writeFile(join(tree.cwd, "src", "quote.js"), "export const quote = 1\n")
    await writeFile(join(tree.cwd, "notes.md"), "draft\n")
    await writeFile(join(tree.cwd, "readme.txt"), "changed\n")
    const reply = await repo.send(shelve)
    if (reply._tag !== "Shelved" || reply.saved === null) throw new Error(JSON.stringify(reply))
    const { saved } = reply
    expect(saved.base).toBe(tree.head)
    expect(saved.paths.toSorted()).toEqual(["notes.md", "readme.txt", "src/quote.js"])
    expect(saved.total).toBe(3)
    expect(saved.ref).toStartWith("refs/codex-mod/saved/" + tree.branch.slice("codex-mod/".length))
    expect((await repo.run(repo.root, "rev-parse", saved.ref)).trim()).toBe(saved.revision)
    expect(await repo.run(repo.root, "show", saved.revision + ":src/quote.js")).toBe(
      "export const quote = 1\n",
    )
    expect(await status()).toBe("")
    expect(await readFile(join(tree.cwd, "readme.txt"), "utf8")).toBe("start\n")
    expect((await repo.run(tree.cwd, "rev-parse", "HEAD")).trim()).toBe(tree.head)
    expect((await repo.main()).status).toBe("")
    // The copy is clean again. A repeated request, after a lost reply, returns the same save.
    expect(await repo.send(shelve)).toEqual({ _tag: "Shelved", saved })
    expect(await status()).toBe("")
    expect(await repo.send({ ...target, _tag: "Release" })).toEqual({ _tag: "Released" })
    // The next agent starts from the branch head and can apply the saved changes itself.
    const next = ready(
      await repo.send({ ...scope, _tag: "Acquire", agentId: "agent-two", key: "one" }),
    )
    const patch = await repo.run(next.cwd, "diff", "--binary", saved.base, saved.revision)
    expect(patch).toContain("src/quote.js")
  },
)

real("ignored files keep the copy intact and nothing is saved", async () => {
  const { repo, tree, status } = await setup()
  await using _ = repo
  await writeFile(join(tree.cwd, ".gitignore"), "build/\n")
  await mkdir(join(tree.cwd, "build"))
  await writeFile(join(tree.cwd, "build", "out.js"), "built\n")
  const before = await status()
  expect(await repo.send(shelve)).toEqual({ _tag: "Error", code: "Dirty" })
  expect(await status()).toBe(before)
  const refs = await repo.run(repo.root, "for-each-ref", "refs/codex-mod/")
  expect(refs).toBe("")
  expect(await readFile(join(tree.cwd, "build", "out.js"), "utf8")).toBe("built\n")
})

real("only the agent holding the lease can save its copy", async () => {
  const { repo, tree, status } = await setup()
  await using _ = repo
  await writeFile(join(tree.cwd, "notes.md"), "draft\n")
  expect(await repo.send({ ...shelve, agentId: "intruder" })).toEqual({
    _tag: "Error",
    code: "Conflict",
  })
  expect(await status()).toBe("?? notes.md\n")
  await repo.run(repo.root, "config", "filter.secret.clean", "cat")
  expect(await repo.send(shelve)).toEqual({ _tag: "Error", code: "PermissionDenied" })
  expect(await status()).toBe("?? notes.md\n")
})

// Run a hook before the host's command, or fail it, to reproduce a concurrent write or a crash.
const faults = () => {
  const state: {
    before?: ((args: readonly string[]) => Promise<void>) | undefined
    fail?: ((args: readonly string[]) => boolean) | undefined
  } = {}
  const wrap =
    (run: Git): Git =>
    (args, options) =>
      Effect.gen(function* () {
        if (state.before) yield* Effect.promise(() => state.before?.(args) ?? Promise.resolve())
        if (state.fail?.(args) === true) return yield* Effect.fail("Unavailable" as const)
        return yield* run(args, options)
      })
  return { state, wrap }
}
const twoTrees = (args: readonly string[]) => args.includes("read-tree") && args.includes("-u")
const saves = (repo: Awaited<ReturnType<typeof repository>>) =>
  repo
    .run(repo.root, "for-each-ref", "--format=%(objectname)", "refs/codex-mod/saved/")
    .then((out) => out.trim().split("\n").filter(Boolean))

real(
  "a file rewritten during cleaning keeps its new content and the copy keeps its files",
  async () => {
    const { state, wrap } = faults()
    const repo = await repository(wrap)
    await using _ = repo
    const tree = ready(await repo.acquire("one"))
    await writeFile(join(tree.cwd, "readme.txt"), "first\n")
    await writeFile(join(tree.cwd, "notes.md"), "draft\n")
    state.before = async (args) => {
      if (twoTrees(args)) await writeFile(join(tree.cwd, "readme.txt"), "late\n")
    }
    expect(await repo.send(shelve)).toEqual({ _tag: "Error", code: "Dirty" })
    state.before = undefined
    expect(await readFile(join(tree.cwd, "readme.txt"), "utf8")).toBe("late\n")
    expect(await readFile(join(tree.cwd, "notes.md"), "utf8")).toBe("draft\n")
    // The index is back on the head. Nothing was staged or removed.
    expect(await repo.run(tree.cwd, "diff", "--cached", "--name-only")).toBe("")
    const [first] = await saves(repo)
    expect(await repo.run(repo.root, "show", first + ":readme.txt")).toBe("first\n")
    const reply = await repo.send(shelve)
    if (reply._tag !== "Shelved" || reply.saved === null) throw new Error(JSON.stringify(reply))
    expect(reply.saved.revision).not.toBe(first)
    expect(await repo.run(repo.root, "show", reply.saved.revision + ":readme.txt")).toBe("late\n")
    expect((await saves(repo)).toSorted()).toEqual([first ?? "", reply.saved.revision].toSorted())
    expect(await repo.run(tree.cwd, "status", "--porcelain=v1", "--untracked-files=all")).toBe("")
  },
)

real("a file created during cleaning is never removed and stays visible", async () => {
  const { state, wrap } = faults()
  const repo = await repository(wrap)
  await using _ = repo
  const tree = ready(await repo.acquire("one"))
  await writeFile(join(tree.cwd, "notes.md"), "draft\n")
  state.before = async (args) => {
    if (twoTrees(args)) await writeFile(join(tree.cwd, "extra.txt"), "late\n")
  }
  expect(await repo.send(shelve)).toEqual({ _tag: "Error", code: "Dirty" })
  state.before = undefined
  expect(await readFile(join(tree.cwd, "extra.txt"), "utf8")).toBe("late\n")
  const [first] = await saves(repo)
  expect(await repo.run(repo.root, "show", first + ":notes.md")).toBe("draft\n")
  const reply = await repo.send(shelve)
  if (reply._tag !== "Shelved" || reply.saved === null) throw new Error(JSON.stringify(reply))
  expect(reply.saved.paths).toEqual(["extra.txt"])
  expect(await repo.run(tree.cwd, "status", "--porcelain=v1", "--untracked-files=all")).toBe("")
})

real.each([false, true])(
  "an interrupted cleaning resumes from the registry and returns the same save (partly reverted %p)",
  async (partly) => {
    const { state, wrap } = faults()
    const repo = await repository(wrap)
    await using _ = repo
    const tree = ready(await repo.acquire("one"))
    await writeFile(join(tree.cwd, "readme.txt"), "changed\n")
    await writeFile(join(tree.cwd, "notes.md"), "draft\n")
    // The checkout index holds the save, then the host stops before touching any file.
    state.fail = (args) => args.includes("--refresh")
    expect(await repo.send(shelve)).toEqual({ _tag: "Error", code: "Unconfirmed" })
    state.fail = undefined
    const [first] = await saves(repo)
    if (partly) await writeFile(join(tree.cwd, "readme.txt"), "start\n")
    const reply = await repo.send(shelve)
    if (reply._tag !== "Shelved" || reply.saved === null) throw new Error(JSON.stringify(reply))
    expect(reply.saved.revision).toBe(first ?? "")
    expect(await repo.run(tree.cwd, "status", "--porcelain=v1", "--untracked-files=all")).toBe("")
    expect(await saves(repo)).toEqual([reply.saved.revision])
  },
)
