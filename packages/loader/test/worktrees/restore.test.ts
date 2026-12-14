import { expect, setDefaultTimeout, test } from "bun:test"
import { chmod, lstat, mkdir, readFile, rename, symlink, unlink, writeFile } from "node:fs/promises"
import { join, sep } from "node:path"

import type { WorktreeReply, WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect } from "effect"

import type { Git } from "../../src/main/worktrees/git.ts"
import { runGit } from "../../src/main/worktrees/git.ts"
import { restorePlan } from "../../src/main/worktrees/operations.ts"
import { executable, ready, repository, scope } from "./git-repository.ts"

// Each scenario runs dozens of Git processes, which can exceed Bun’s default timeout on Windows CI.
setDefaultTimeout(60_000)

const real = test.skipIf(executable === null)
const windows = sep === "\\"
type Repo = Awaited<ReturnType<typeof repository>>
const agent = (name: string) => ({ ...scope, agentId: name, key: "one" }) as const

const saved = (reply: WorktreeReply) => {
  if (reply._tag !== "Shelved" || reply.saved === null) throw new Error(JSON.stringify(reply))
  return reply.saved
}

// One attempt writes files, the host saves them and the lease is released.
const failedAttempt = async (repo: Repo, name: string, write: (cwd: string) => Promise<void>) => {
  const tree = ready(await repo.send({ ...agent(name), _tag: "Acquire" }))
  await write(tree.cwd)
  const save = saved(await repo.send({ ...agent(name), _tag: "Shelve" }))
  expect(await repo.send({ ...agent(name), _tag: "Release" })).toEqual({ _tag: "Released" })
  return { tree, save }
}

type Acquire = Extract<WorktreeRequest, { _tag: "Acquire" }>
const present = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  )
const restoring = (name: string, revision: string): Acquire => ({
  ...agent(name),
  _tag: "Acquire",
  restore: revision,
})
const status = (repo: Repo, cwd: string) =>
  repo.run(cwd, "status", "--porcelain=v1", "--untracked-files=all", "--ignored")
const branchHead = async (repo: Repo, branch: string) =>
  (await repo.run(repo.root, "rev-parse", "refs/heads/" + branch)).trim()
const parents = async (repo: Repo, revision: string) =>
  (await repo.run(repo.root, "rev-list", "--parents", "-n", "1", revision))
    .trim()
    .split(" ")
    .slice(1)

real(
  "a save on an unchanged branch is fast-forwarded byte for byte into the next copy",
  async () => {
    const repo = await repository()
    await using _ = repo
    const before = await repo.main()
    const binary = new Uint8Array([0, 1, 2, 255, 0, 10, 13])
    const { tree, save } = await failedAttempt(repo, "agent-one", async (cwd) => {
      await mkdir(join(cwd, "src"))
      await writeFile(join(cwd, "src", "quote.js"), "export const quote = 1\n")
      await writeFile(join(cwd, "data.bin"), binary)
      await writeFile(join(cwd, "windows.txt"), "one\r\ntwo\r\n")
      await writeFile(join(cwd, "run.sh"), "#!/bin/sh\necho run\n")
      if (!windows) await chmod(join(cwd, "run.sh"), 0o755)
      await writeFile(join(cwd, "readme.txt"), "changed\n")
    })
    const reply = ready(await repo.send(restoring("agent-two", save.revision)))
    expect(reply.head).toBe(save.revision)
    expect(reply.restored).toEqual({
      saved: save.revision,
      from: tree.head,
      merged: false,
      paths: ["data.bin", "readme.txt", "run.sh", "src/quote.js", "windows.txt"],
      total: 5,
      skipped: [],
      skippedTotal: 0,
    })
    // The files are present before any turn of the new agent, and the copy is clean.
    expect(new Uint8Array(await readFile(join(reply.cwd, "data.bin")))).toEqual(binary)
    expect(await readFile(join(reply.cwd, "windows.txt"), "utf8")).toBe("one\r\ntwo\r\n")
    expect(await readFile(join(reply.cwd, "src", "quote.js"), "utf8")).toBe(
      "export const quote = 1\n",
    )
    expect(await readFile(join(reply.cwd, "readme.txt"), "utf8")).toBe("changed\n")
    if (!windows) expect((await lstat(join(reply.cwd, "run.sh"))).mode & 0o111).not.toBe(0)
    expect(await status(repo, reply.cwd)).toBe("")
    expect(await branchHead(repo, reply.branch)).toBe(save.revision)
    const main = await repo.main()
    expect([main.head, main.status]).toEqual([before.head, before.status])
    const view = await repo.send({
      ...scope,
      _tag: "InspectSaved",
      key: "one",
      revision: save.revision,
    })
    expect(view._tag === "SavedChanges" && view.applies).toBe("contained")
    // The receipt follows the branch. Preflight and release accept the restored head.
    expect(ready(await repo.send({ ...agent("agent-two"), _tag: "Preflight" })).head).toBe(
      save.revision,
    )
    // A lost reply: the same request returns the same result without a new commit.
    expect(await repo.send(restoring("agent-two", save.revision))).toEqual(reply)
    expect(await repo.send({ ...agent("agent-two"), _tag: "Release" })).toEqual({
      _tag: "Released",
    })
  },
)

real(
  "removals and renames are restored and the moved branch is combined the same way twice",
  async () => {
    const repo = await repository()
    await using _ = repo
    await repo.commit(repo.root, "notes.txt", "notes\n")
    const { tree, save } = await failedAttempt(repo, "agent-one", async (cwd) => {
      await unlink(join(cwd, "notes.txt"))
      await rename(join(cwd, "readme.txt"), join(cwd, "guide.txt"))
    })
    // Another agent commits an unrelated file on the ticket branch meanwhile.
    const other = ready(await repo.send({ ...agent("agent-two"), _tag: "Acquire" }))
    const moved = await repo.commit(other.cwd, "other.txt", "other\n")
    expect(await repo.send({ ...agent("agent-two"), _tag: "Release" })).toEqual({
      _tag: "Released",
    })
    const ticket = {
      run: runGit,
      root: repo.root,
      common: join(repo.root, ".git"),
      branch: tree.branch,
    }
    const plan = () => Effect.runPromise(restorePlan(ticket, scope, moved, save.revision))
    const first = await plan()
    expect(await plan()).toEqual(first)
    const reply = ready(await repo.send(restoring("agent-three", save.revision)))
    expect(reply.head).toBe(first.target)
    expect(reply.restored?.merged).toBe(true)
    expect(await parents(repo, reply.head)).toEqual([moved])
    expect(await readFile(join(reply.cwd, "other.txt"), "utf8")).toBe("other\n")
    expect(await readFile(join(reply.cwd, "guide.txt"), "utf8")).toBe("start\n")
    expect(await present(join(reply.cwd, "readme.txt"))).toBe(false)
    expect(await present(join(reply.cwd, "notes.txt"))).toBe(false)
    expect(reply.restored?.paths).toEqual(["guide.txt", "notes.txt", "readme.txt"])
    expect(await status(repo, reply.cwd)).toBe("")
  },
)

real("an overlapping branch answers Diverged and changes nothing", async () => {
  const repo = await repository()
  await using _ = repo
  const { tree, save } = await failedAttempt(repo, "agent-one", async (cwd) => {
    await writeFile(join(cwd, "readme.txt"), "mine\n")
  })
  const other = ready(await repo.send({ ...agent("agent-two"), _tag: "Acquire" }))
  const moved = await repo.commit(other.cwd, "readme.txt", "theirs\n")
  expect(await repo.send({ ...agent("agent-two"), _tag: "Release" })).toEqual({ _tag: "Released" })
  const worktrees = await repo.run(repo.root, "worktree", "list", "--porcelain")
  expect(await repo.send(restoring("agent-three", save.revision))).toEqual({
    _tag: "Error",
    code: "Diverged",
  })
  expect(await branchHead(repo, tree.branch)).toBe(moved)
  expect(await repo.run(repo.root, "worktree", "list", "--porcelain")).toBe(worktrees)
  // Nothing was leased: the same agent can still start without the save.
  expect(ready(await repo.send({ ...agent("agent-three"), _tag: "Acquire" })).head).toBe(moved)
})

real("a foreign revision or a key without a branch is refused", async () => {
  const repo = await repository()
  await using _ = repo
  const { tree } = await failedAttempt(repo, "agent-one", async (cwd) => {
    await writeFile(join(cwd, "notes.md"), "draft\n")
  })
  // A commit that imitates a save but has no saved ref.
  const fake = (
    await repo.run(
      repo.root,
      "-c",
      "user.name=Codex Mod",
      "-c",
      "user.email=codex-mod@localhost",
      "commit-tree",
      tree.head + "^{tree}",
      "-p",
      tree.head,
      "-m",
      "Save uncommitted changes of a ticket attempt",
    )
  ).trim()
  const invalid = { _tag: "Error", code: "InvalidRequest" } as const
  expect(await repo.send(restoring("agent-two", fake))).toEqual(invalid)
  expect(await repo.send(restoring("agent-two", repo.first))).toEqual(invalid)
  expect(await repo.send({ ...restoring("agent-x", fake), key: "other" })).toEqual(invalid)
  expect(await branchHead(repo, tree.branch)).toBe(tree.head)
})

real("paths the host would not commit stay in the save and are listed as skipped", async () => {
  const repo = await repository()
  await using _ = repo
  const { tree, save } = await failedAttempt(repo, "agent-one", async (cwd) => {
    await writeFile(join(cwd, ".env"), "TOKEN=secret\n")
    await mkdir(join(cwd, "node_modules"))
    await writeFile(join(cwd, "node_modules", "x.js"), "module\n")
    await writeFile(join(cwd, ".gitattributes"), "secret.bin filter=lfs\n")
    await writeFile(join(cwd, "secret.bin"), "raw\n")
    if (!windows) await symlink("readme.txt", join(cwd, "link.txt"))
    await writeFile(join(cwd, "kept.txt"), "kept\n")
  })
  const reply = ready(await repo.send(restoring("agent-two", save.revision)))
  const skipped = [".env", ".gitattributes", ...(windows ? [] : ["link.txt"]), "node_modules/x.js"]
  expect(reply.restored?.paths).toEqual(["kept.txt"])
  expect(reply.restored?.skipped).toEqual([...skipped, "secret.bin"].toSorted())
  expect(reply.head).not.toBe(save.revision)
  expect(await parents(repo, reply.head)).toEqual([tree.head])
  expect(await readFile(join(reply.cwd, "kept.txt"), "utf8")).toBe("kept\n")
  expect(await present(join(reply.cwd, ".env"))).toBe(false)
  expect(await present(join(reply.cwd, "secret.bin"))).toBe(false)
  expect(await status(repo, reply.cwd)).toBe("")
  // The save keeps every skipped path. Nothing reaches the branch.
  expect(await repo.run(repo.root, "show", save.revision + ":.env")).toBe("TOKEN=secret\n")
  expect(await repo.run(repo.root, "ls-tree", "-r", "--name-only", reply.head)).toBe(
    "kept.txt\nreadme.txt\n",
  )
})

real("three failed attempts chain their saves on the ticket branch", async () => {
  const repo = await repository()
  await using _ = repo
  const one = await failedAttempt(repo, "agent-one", async (cwd) => {
    await writeFile(join(cwd, "a.txt"), "a\n")
  })
  const two = ready(await repo.send(restoring("agent-two", one.save.revision)))
  await writeFile(join(two.cwd, "b.txt"), "b\n")
  const second = saved(await repo.send({ ...agent("agent-two"), _tag: "Shelve" }))
  expect(second.base).toBe(one.save.revision)
  expect(await repo.send({ ...agent("agent-two"), _tag: "Release" })).toEqual({ _tag: "Released" })
  const three = ready(await repo.send(restoring("agent-three", second.revision)))
  expect(three.head).toBe(second.revision)
  expect(await readFile(join(three.cwd, "a.txt"), "utf8")).toBe("a\n")
  expect(await readFile(join(three.cwd, "b.txt"), "utf8")).toBe("b\n")
  expect(await parents(repo, second.revision)).toEqual([one.save.revision])
  expect(await parents(repo, one.save.revision)).toEqual([one.tree.head])
  const list = await repo.send({ ...scope, _tag: "ListSaved", key: "one" })
  if (list._tag !== "SavedList") throw new Error(JSON.stringify(list))
  expect(list.entries.map(({ revision }) => revision).toSorted()).toEqual(
    [one.save.revision, second.revision].toSorted(),
  )
})

const failing =
  (state: { fail?: ((args: readonly string[]) => "before" | "after" | undefined) | undefined }) =>
  (run: Git): Git =>
  (args, options) =>
    Effect.gen(function* () {
      const when = state.fail?.(args)
      if (when === "before") return yield* Effect.fail("Unavailable" as const)
      const output = yield* run(args, options)
      if (when === "after") return yield* Effect.fail("Unavailable" as const)
      return output
    })

real.each(["before", "after"] as const)(
  "a failure %s the branch update is completed by the repeated request",
  async (when) => {
    const state: Parameters<typeof failing>[0] = {}
    const repo = await repository(failing(state))
    await using _ = repo
    const { tree, save } = await failedAttempt(repo, "agent-one", async (cwd) => {
      await writeFile(join(cwd, "notes.md"), "draft\n")
    })
    state.fail = (args) =>
      args.includes("update-ref") && args.includes("refs/heads/" + tree.branch) ? when : undefined
    expect(await repo.send(restoring("agent-two", save.revision))).toEqual({
      _tag: "Error",
      code: "Unconfirmed",
    })
    state.fail = undefined
    const reply = ready(await repo.send(restoring("agent-two", save.revision)))
    expect(reply.head).toBe(save.revision)
    expect(await readFile(join(reply.cwd, "notes.md"), "utf8")).toBe("draft\n")
    expect(await status(repo, reply.cwd)).toBe("")
    expect(ready(await repo.send({ ...agent("agent-two"), _tag: "Preflight" })).head).toBe(
      save.revision,
    )
    expect(await repo.send({ ...agent("agent-two"), _tag: "Release" })).toEqual({
      _tag: "Released",
    })
  },
)

real("saves can be inspected, listed and dropped on request only", async () => {
  const repo = await repository()
  await using _ = repo
  const { tree, save } = await failedAttempt(repo, "agent-one", async (cwd) => {
    await writeFile(join(cwd, "readme.txt"), "start\nmore\n")
    await writeFile(join(cwd, ".env"), "TOKEN=secret\n")
    await writeFile(join(cwd, "data.bin"), new Uint8Array([0, 1, 2]))
  })
  const inspect = { ...scope, _tag: "InspectSaved", key: "one", revision: save.revision } as const
  const view = await repo.send(inspect)
  if (view._tag !== "SavedChanges") throw new Error(JSON.stringify(view))
  expect(view.base).toBe(tree.head)
  expect(view.applies).toBe("direct")
  expect(view.total).toBe(3)
  expect(view.files).toEqual([
    {
      path: ".env",
      change: "added",
      binary: false,
      added: 1,
      removed: 0,
      restorable: false,
      atHead: "missing",
    },
    {
      path: "data.bin",
      change: "added",
      binary: true,
      added: null,
      removed: null,
      restorable: true,
      atHead: "missing",
    },
    {
      path: "readme.txt",
      change: "modified",
      binary: false,
      added: 1,
      removed: 0,
      restorable: true,
      atHead: "changed",
    },
  ])
  expect(view.patch).toContain("+more")
  expect(view.patch).not.toContain("TOKEN")
  expect(view.truncated).toBe(false)
  // After a restore and a commit that deletes a restored file, the view reports it missing.
  const next = ready(await repo.send(restoring("agent-two", save.revision)))
  await repo.run(next.cwd, "rm", "--quiet", "--", "data.bin")
  await repo.run(
    next.cwd,
    "-c",
    "user.name=T",
    "-c",
    "user.email=t@example.invalid",
    "commit",
    "--quiet",
    "--no-gpg-sign",
    "-m",
    "Drop data",
  )
  const after = await repo.send(inspect)
  if (after._tag !== "SavedChanges") throw new Error(JSON.stringify(after))
  expect(after.files.map(({ path, atHead }) => [path, atHead])).toEqual([
    [".env", "missing"],
    ["data.bin", "missing"],
    ["readme.txt", "saved"],
  ])
  // The filtered restore left the save itself outside the branch.
  expect(after.applies).toBe("merge")
  const drop = { ...scope, _tag: "DropSaved", key: "one", revision: save.revision } as const
  // A ref moved by someone else is never removed.
  await repo.run(repo.root, "update-ref", save.ref, tree.head)
  expect(await repo.send(drop)).toEqual({ _tag: "Error", code: "Conflict" })
  await repo.run(repo.root, "update-ref", save.ref, save.revision)
  expect(await repo.send(drop)).toEqual({ _tag: "Dropped" })
  expect(await repo.send(drop)).toEqual({ _tag: "Dropped" })
  expect(await repo.run(repo.root, "for-each-ref", "refs/codex-mod/saved/")).toBe("")
  expect(await repo.send({ ...scope, _tag: "ListSaved", key: "one" })).toEqual({
    _tag: "SavedList",
    entries: [],
  })
})

real("the host announces its capabilities and a key without a branch has no save", async () => {
  const repo = await repository()
  await using _ = repo
  ready(await repo.acquire("other"))
  const capabilities = await repo.send({ ...scope, _tag: "Capabilities" })
  expect(capabilities).toEqual({
    _tag: "Capabilities",
    features: ["restore", "checkpoint", "saved-changes", "park-ignored"],
  })
  expect(await repo.send({ ...scope, _tag: "ListSaved", key: "none" })).toEqual({
    _tag: "SavedList",
    entries: [],
  })
  expect(
    await repo.send({ ...scope, _tag: "InspectSaved", key: "none", revision: repo.first }),
  ).toEqual({ _tag: "Error", code: "InvalidRequest" })
})
