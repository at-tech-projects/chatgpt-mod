import { expect, test, setDefaultTimeout } from "bun:test"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { executable, ready, repository } from "./git-repository.ts"

// Each scenario runs several Git processes, which can exceed Bun’s default timeout on Windows CI.
setDefaultTimeout(30_000)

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
