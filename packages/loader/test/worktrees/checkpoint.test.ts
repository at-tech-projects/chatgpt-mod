import { expect, setDefaultTimeout, test } from "bun:test"
import { lstat, readFile, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { Effect } from "effect"

import type { Git } from "../../src/main/worktrees/git.ts"
import { executable, ready, repository, scope } from "./git-repository.ts"

// Each scenario runs dozens of Git processes, which can exceed Bun’s default timeout on Windows CI.
setDefaultTimeout(60_000)

const real = test.skipIf(executable === null)
const target = { ...scope, agentId: "agent-one", key: "one" } as const
const present = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  )

real("a checkpoint records the copy on its branch and leaves its files untouched", async () => {
  const repo = await repository()
  await using _ = repo
  const tree = ready(await repo.acquire("one"))
  await writeFile(join(tree.cwd, "readme.txt"), "changed\n")
  await writeFile(join(tree.cwd, "notes.md"), "draft\n")
  await writeFile(join(tree.cwd, ".env"), "TOKEN=secret\n")
  const before = (await stat(join(tree.cwd, "notes.md"))).mtimeMs
  const reply = await repo.send({ ...target, _tag: "Checkpoint" })
  if (reply._tag !== "Checkpointed" || reply.saved === null) throw new Error(JSON.stringify(reply))
  expect(reply.skipped).toEqual([".env"])
  expect(reply.saved.base).toBe(tree.head)
  expect(reply.head).not.toBe(reply.saved.revision)
  expect((await repo.run(repo.root, "rev-parse", "refs/heads/" + tree.branch)).trim()).toBe(
    reply.head,
  )
  // The same files stay in place. Only the skipped path left, and it stays in the save.
  expect((await stat(join(tree.cwd, "notes.md"))).mtimeMs).toBe(before)
  expect(await readFile(join(tree.cwd, "readme.txt"), "utf8")).toBe("changed\n")
  expect(await present(join(tree.cwd, ".env"))).toBe(false)
  expect(await repo.run(repo.root, "show", reply.saved.revision + ":.env")).toBe("TOKEN=secret\n")
  expect(await repo.run(tree.cwd, "status", "--porcelain=v1", "--ignored", "-uall")).toBe("")
  expect(ready(await repo.send({ ...target, _tag: "Preflight" })).head).toBe(reply.head)
  // A lost reply: the same request returns the same result.
  expect(await repo.send({ ...target, _tag: "Checkpoint" })).toEqual(reply)
  // The host commits the next change for the agent from the new head.
  await writeFile(join(tree.cwd, "next.txt"), "next\n")
  const turn = { ...target, turnId: "turn-1" }
  const preview = ready(await repo.send({ ...turn, _tag: "PreviewCommit", base: reply.head }))
  if (!preview.commit) throw new Error(JSON.stringify(preview))
  const committed = ready(
    await repo.send({
      ...turn,
      _tag: "Commit",
      base: reply.head,
      fingerprint: preview.commit.fingerprint,
    }),
  )
  expect(committed.commit?.paths).toEqual(["next.txt"])
  expect((await repo.run(repo.root, "rev-parse", committed.head + "^")).trim()).toBe(reply.head)
})

real("a clean copy needs no checkpoint and ignored files refuse without change", async () => {
  const repo = await repository()
  await using _ = repo
  const tree = ready(await repo.acquire("one"))
  expect(await repo.send({ ...target, _tag: "Checkpoint" })).toEqual({
    _tag: "Checkpointed",
    saved: null,
    head: tree.head,
    skipped: [],
    skippedTotal: 0,
  })
  await writeFile(join(tree.cwd, ".gitignore"), "out.log\n")
  await writeFile(join(tree.cwd, "out.log"), "log\n")
  expect(await repo.send({ ...target, _tag: "Checkpoint" })).toEqual({
    _tag: "Error",
    code: "Dirty",
  })
  expect(await repo.run(repo.root, "for-each-ref", "refs/codex-mod/")).toBe("")
})

real("an interruption before the branch moves is completed by the repeated request", async () => {
  const state: { fail?: boolean } = {}
  const wrap =
    (run: Git): Git =>
    (args, options) =>
      state.fail === true &&
      args.includes("update-ref") &&
      args.some((arg) => arg.startsWith("refs/heads/"))
        ? Effect.fail("Unavailable" as const)
        : run(args, options)
  const repo = await repository(wrap)
  await using _ = repo
  const tree = ready(await repo.acquire("one"))
  await writeFile(join(tree.cwd, "notes.md"), "draft\n")
  state.fail = true
  expect(await repo.send({ ...target, _tag: "Checkpoint" })).toEqual({
    _tag: "Error",
    code: "Unconfirmed",
  })
  state.fail = false
  const reply = await repo.send({ ...target, _tag: "Checkpoint" })
  if (reply._tag !== "Checkpointed" || reply.saved === null) throw new Error(JSON.stringify(reply))
  expect(reply.head).toBe(reply.saved.revision)
  expect(await readFile(join(tree.cwd, "notes.md"), "utf8")).toBe("draft\n")
  expect(await repo.run(tree.cwd, "status", "--porcelain=v1", "-uall")).toBe("")
})
