import { expect, test, setDefaultTimeout } from "bun:test"
import { strict as assert } from "node:assert"
import { mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { WorktreeReply, WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect } from "effect"

import { git, runGit } from "../../src/main/worktrees/git.ts"
import { makeWorktreeHandler } from "../../src/main/worktrees/worktree.ts"
import { cleanup } from "./fixture.ts"

// Each scenario runs several Git processes, which can exceed Bun’s default timeout on Windows CI.
setDefaultTimeout(30_000)

const executable = Bun.which("git")
const scope = { plugin: "demo", projectId: "project", chatId: "chat" } as const
const identity = ["-c", "user.name=Tester", "-c", "user.email=test@example.invalid"]
const run = (cwd: string, ...args: string[]) => Effect.runPromise(git(runGit, cwd, ...args))
const ready = (reply: WorktreeReply) => {
  assert.equal(reply._tag, "Ready", JSON.stringify(reply))
  return reply
}

const repository = async () => {
  const temp = await realpath(await mkdtemp(join(tmpdir(), "codex-worktree-bases-")))
  const home = join(temp, "home")
  const root = join(temp, "main repo")
  await mkdir(home)
  await mkdir(root)
  const commit = async (cwd: string, file: string, text: string) => {
    await writeFile(join(cwd, file), text)
    await run(cwd, "add", "--", file)
    await run(cwd, ...identity, "commit", "--quiet", "--no-gpg-sign", "-m", "Edit " + file)
    return (await run(cwd, "rev-parse", "HEAD")).trim()
  }
  await run(root, "init", "--quiet", "--template=", "--initial-branch=main")
  const first = await commit(root, "readme.txt", "start\n")
  const handler = makeWorktreeHandler(home, runGit)
  const send = (request: WorktreeRequest) => Effect.runPromise(handler(root, request))
  const acquire = (key: string, bases?: string[]) =>
    send({ _tag: "Acquire", ...scope, agentId: "agent-" + key, key, ...(bases && { bases }) })
  // A ticket whose agent committed one file on its dedicated branch.
  const ticket = async (key: string, file: string, text: string, bases?: string[]) => {
    const tree = ready(await acquire(key, bases))
    const revision = await commit(tree.cwd, file, text)
    return { ...tree, revision }
  }
  const main = async () => ({
    head: (await run(root, "rev-parse", "HEAD")).trim(),
    status: await run(root, "status", "--porcelain=v1", "--untracked-files=all"),
    branches: (await run(root, "for-each-ref", "--format=%(refname)", "refs/heads/codex-mod/"))
      .trim()
      .split("\n")
      .filter(Boolean),
  })
  const integrate = (key: string, revision: string) =>
    send({ _tag: "Integrate", ...scope, key, revision })
  return {
    root,
    first,
    run,
    commit,
    acquire,
    ready,
    ticket,
    main,
    integrate,
    [Symbol.asyncDispose]: () => cleanup(temp),
  }
}

const conflict = { _tag: "Error", code: "Conflict" } as const
const invalid = { _tag: "Error", code: "InvalidRequest" } as const
const dirty = { _tag: "Error", code: "Dirty" } as const
const real = test.skipIf(executable === null)

real(
  "a single reviewed prerequisite becomes the base without touching the main checkout",
  async () => {
    await using repo = await repository()
    const one = await repo.ticket("one", "period.js", "export const period = 1\n")
    const before = await repo.main()
    const two = ready(await repo.acquire("two", [one.revision]))
    expect(two.head).toBe(one.revision)
    expect(await readFile(join(two.cwd, "period.js"), "utf8")).toBe("export const period = 1\n")
    const after = await repo.main()
    expect(after.head).toBe(repo.first)
    expect(after.status).toBe("")
    expect(after.branches).toHaveLength(before.branches.length + 1)
  },
)

real(
  "two prerequisites are merged once into the same commit for every key of a ticket",
  async () => {
    await using repo = await repository()
    const one = await repo.ticket("one", "period.js", "period\n")
    const two = await repo.ticket("two", "price.js", "price\n", [one.revision])
    const three = await repo.ticket("three", "stock.js", "stock\n", [one.revision])
    const bases = [three.revision, one.revision, two.revision]
    const four = ready(await repo.acquire("four", bases))
    const mission = ready(await repo.acquire("four/scope", bases.toReversed()))
    expect(mission.head).toBe(four.head)
    const parents = await repo.run(repo.root, "show", "-s", "--format=%P%n%an <%ae>", four.head)
    const [line, author] = parents.trim().split("\n")
    expect(line?.split(" ").toSorted()).toEqual([two.revision, three.revision].toSorted())
    expect(author).toBe("Codex Mod <codex-mod@localhost>")
    const files = ["period.js", "price.js", "stock.js", "readme.txt"]
    const texts = await Promise.all(files.map((file) => readFile(join(four.cwd, file), "utf8")))
    expect(texts).toEqual(["period\n", "price\n", "stock\n", "start\n"])
    const main = await repo.main()
    expect(main.head).toBe(repo.first)
    expect(main.status).toBe("")
  },
)

real("a prerequisite already in the main branch is ignored", async () => {
  await using repo = await repository()
  const one = await repo.ticket("one", "period.js", "period\n")
  expect(await repo.integrate("one", one.revision)).toEqual({
    _tag: "Integrated",
    branch: "main",
    head: one.revision,
  })
  const extra = await repo.commit(repo.root, "notes.txt", "later\n")
  const two = ready(await repo.acquire("two", [one.revision]))
  expect(two.head).toBe(extra)
})

real("a conflict between prerequisites creates no branch and no checkout", async () => {
  await using repo = await repository()
  const one = await repo.ticket("one", "shared.js", "one\n")
  const two = await repo.ticket("two", "shared.js", "two\n")
  const before = await repo.main()
  expect(await repo.acquire("three", [one.revision, two.revision])).toEqual(conflict)
  const after = await repo.main()
  expect(after).toEqual(before)
  const listed = await repo.run(repo.root, "worktree", "list", "--porcelain")
  expect(listed.match(/^worktree /gmu)).toHaveLength(3)
})

real("foreign, missing and non-commit revisions are refused", async () => {
  await using repo = await repository()
  await repo.run(repo.root, "switch", "--quiet", "--create", "other")
  const foreign = await repo.commit(repo.root, "other.txt", "other\n")
  await repo.run(repo.root, "switch", "--quiet", "main")
  const tree = (await repo.run(repo.root, "rev-parse", "HEAD^{tree}")).trim()
  const before = await repo.main()
  // The handler serializes requests. Each refusal leaves nothing behind.
  const replies = await Promise.all(
    [foreign, "1".repeat(40), tree].map((revision) => repo.acquire("two", [revision])),
  )
  expect(replies).toEqual([invalid, invalid, invalid])
  expect(await repo.main()).toEqual(before)
})

real("a merge driver configured in the repository blocks the merge", async () => {
  await using repo = await repository()
  const one = await repo.ticket("one", "a.js", "a\n")
  const two = await repo.ticket("two", "b.js", "b\n")
  await repo.run(repo.root, "config", "merge.custom.driver", "true")
  expect(await repo.acquire("three", [one.revision, two.revision])).toEqual({
    _tag: "Error",
    code: "PermissionDenied",
  })
})

real("integration needs a clean main checkout and refuses any change", async () => {
  await using repo = await repository()
  const one = await repo.ticket("one", "period.js", "period\n")
  await writeFile(join(repo.root, "readme.txt"), "edited\n")
  expect(await repo.integrate("one", one.revision)).toEqual(dirty)
  await repo.run(repo.root, "checkout", "--", "readme.txt")
  await writeFile(join(repo.root, "draft.txt"), "draft\n")
  expect(await repo.integrate("one", one.revision)).toEqual(dirty)
  const after = await repo.main()
  expect(after.head).toBe(repo.first)
  expect(after.status).toBe("?? draft.txt\n")
})

real("integration refuses a diverged branch, a stale revision and a detached head", async () => {
  await using repo = await repository()
  const one = await repo.ticket("one", "period.js", "period\n")
  const later = await repo.commit(one.cwd, "period.js", "period 2\n")
  expect(await repo.integrate("one", one.revision)).toEqual(conflict)
  expect(await repo.integrate("missing", later)).toEqual(conflict)
  const manual = await repo.commit(repo.root, "readme.txt", "manual\n")
  expect(await repo.integrate("one", later)).toEqual(conflict)
  expect((await repo.main()).head).toBe(manual)
  await repo.run(repo.root, "switch", "--quiet", "--detach", "HEAD")
  await repo.run(repo.root, "reset", "--quiet", "--hard", repo.first)
  expect(await repo.integrate("one", later)).toEqual(conflict)
})

real("integration fast-forwards once and repeats without change", async () => {
  await using repo = await repository()
  const one = await repo.ticket("one", "period.js", "period\n")
  const done = { _tag: "Integrated", branch: "main", head: one.revision } as const
  expect(await repo.integrate("one", one.revision)).toEqual(done)
  expect(await repo.integrate("one", one.revision)).toEqual(done)
  const main = await repo.main()
  expect(main.head).toBe(one.revision)
  expect(main.status).toBe("")
  expect(await readFile(join(repo.root, "period.js"), "utf8")).toBe("period\n")
})
