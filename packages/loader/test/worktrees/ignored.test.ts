import { expect, setDefaultTimeout, test } from "bun:test"
import { chmod, lstat, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises"
import { join, sep } from "node:path"

import { executable, ready, repository, scope } from "./git-repository.ts"

setDefaultTimeout(60_000)

const real = test.skipIf(executable === null)
const target = { ...scope, agentId: "agent-one", key: "one" } as const
const dirty = { _tag: "Error", code: "Dirty" } as const

// npm install leaves node_modules, ignored by the project's .gitignore.
const installed = async (cwd: string, repo: Awaited<ReturnType<typeof repository>>) => {
  await writeFile(join(cwd, ".gitignore"), "node_modules/\n*.log\n")
  await repo.commit(cwd, ".gitignore", "node_modules/\n*.log\n")
  await mkdir(join(cwd, "node_modules", "left-pad"), { recursive: true })
  await writeFile(join(cwd, "node_modules", "left-pad", "index.js"), "module.exports = 1\n")
  await writeFile(join(cwd, "debug.log"), "trace\n")
}

real(
  "without parking, ignored files block saving, preflight and release until moved by hand",
  async () => {
    const repo = await repository()
    await using _ = repo
    const tree = ready(await repo.acquire("one"))
    await installed(tree.cwd, repo)
    expect(await repo.send({ ...target, _tag: "Shelve" })).toEqual(dirty)
    expect(await repo.send({ ...target, _tag: "Preflight" })).toEqual(dirty)
    expect(await repo.send({ ...target, _tag: "Release" })).toEqual(dirty)
    // Moving them out by hand was the only way to free the copy.
    await rename(join(tree.cwd, "node_modules"), join(repo.home, "node_modules"))
    await rename(join(tree.cwd, "debug.log"), join(repo.home, "debug.log"))
    expect(await repo.send({ ...target, _tag: "Release" })).toEqual({ _tag: "Released" })
  },
)

const parkedOf = async (repo: Awaited<ReturnType<typeof repository>>) => {
  const reply = await repo.send({ ...target, _tag: "ParkIgnored" })
  if (reply._tag !== "Parked") throw new Error(JSON.stringify(reply))
  return reply.parked
}
const present = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  )

real(
  "parking moves ignored entries beside the checkouts, then the copy saves and releases",
  async () => {
    const repo = await repository()
    await using _ = repo
    const tree = ready(await repo.acquire("one"))
    await installed(tree.cwd, repo)
    await writeFile(join(tree.cwd, "notes.md"), "draft\n")
    const parked = await parkedOf(repo)
    if (parked === null) throw new Error("Nothing parked")
    expect(parked.entries).toEqual(["debug.log", "node_modules/"])
    expect(parked.total).toBe(2)
    expect(
      parked.path.startsWith(join(repo.home, ".codex", "worktrees", "codex-mod-ignored")),
    ).toBe(true)
    expect(await readFile(join(parked.path, "node_modules", "left-pad", "index.js"), "utf8")).toBe(
      "module.exports = 1\n",
    )
    expect(await readFile(join(parked.path, "debug.log"), "utf8")).toBe("trace\n")
    expect(await present(join(tree.cwd, "node_modules"))).toBe(false)
    // The untracked file is untouched and saved as usual. The copy can then be released.
    expect(await readFile(join(tree.cwd, "notes.md"), "utf8")).toBe("draft\n")
    const shelved = await repo.send({ ...target, _tag: "Shelve" })
    expect(shelved._tag === "Shelved" && shelved.saved?.paths).toEqual(["notes.md"])
    expect(await repo.send({ ...target, _tag: "Release" })).toEqual({ _tag: "Released" })
    expect(await present(join(parked.path, "debug.log"))).toBe(true)
  },
)

real("a clean copy parks nothing and every request uses a new folder", async () => {
  const repo = await repository()
  await using _ = repo
  const tree = ready(await repo.acquire("one"))
  expect(await parkedOf(repo)).toBeNull()
  await writeFile(join(tree.cwd, ".gitignore"), "*.log\n")
  await repo.commit(tree.cwd, ".gitignore", "*.log\n")
  await writeFile(join(tree.cwd, "one.log"), "1\n")
  const first = await parkedOf(repo)
  await writeFile(join(tree.cwd, "one.log"), "2\n")
  const second = await parkedOf(repo)
  expect(first?.path).not.toBe(second?.path)
  expect(await readFile(join(first?.path ?? "", "one.log"), "utf8")).toBe("1\n")
  expect(await readFile(join(second?.path ?? "", "one.log"), "utf8")).toBe("2\n")
})

real("an ignored nested repository is moved intact", async () => {
  const repo = await repository()
  await using _ = repo
  const tree = ready(await repo.acquire("one"))
  await writeFile(join(tree.cwd, ".gitignore"), "vendor/\n")
  await repo.commit(tree.cwd, ".gitignore", "vendor/\n")
  await mkdir(join(tree.cwd, "vendor"))
  await repo.run(join(tree.cwd, "vendor"), "init", "--quiet", "--template=")
  await writeFile(join(tree.cwd, "vendor", "lib.js"), "lib\n")
  const parked = await parkedOf(repo)
  expect(parked?.entries).toEqual(["vendor/"])
  expect(await present(join(parked?.path ?? "", "vendor", ".git", "HEAD"))).toBe(true)
  expect(await repo.send({ ...target, _tag: "Release" })).toEqual({ _tag: "Released" })
})

// A rename refused by the file system stops the request. Nothing is lost on either side.
real.skipIf(sep === "\\")(
  "a refused move stops with Dirty and keeps each entry somewhere",
  async () => {
    const repo = await repository()
    await using _ = repo
    const tree = ready(await repo.acquire("one"))
    await writeFile(join(tree.cwd, ".gitignore"), "*.log\n")
    await repo.commit(tree.cwd, ".gitignore", "*.log\n")
    await writeFile(join(tree.cwd, "a.log"), "a\n")
    await mkdir(join(tree.cwd, "locked"))
    await writeFile(join(tree.cwd, "locked", "b.log"), "b\n")
    await chmod(join(tree.cwd, "locked"), 0o555)
    try {
      expect(await repo.send({ ...target, _tag: "ParkIgnored" })).toEqual(dirty)
      expect(await readFile(join(tree.cwd, "locked", "b.log"), "utf8")).toBe("b\n")
      const base = join(repo.home, ".codex", "worktrees", "codex-mod-ignored")
      const [folder] = await readdir(base)
      expect(await readFile(join(base, folder ?? "", "a.log"), "utf8")).toBe("a\n")
    } finally {
      await chmod(join(tree.cwd, "locked"), 0o755)
    }
    const parked = await parkedOf(repo)
    expect(parked?.entries).toEqual(["locked/b.log"])
  },
)
