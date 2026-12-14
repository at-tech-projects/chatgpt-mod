import { expect, setDefaultTimeout, test } from "bun:test"
import { readFile, writeFile } from "node:fs/promises"
import { join, sep } from "node:path"

import { executable, ready, repository, scope } from "./git-repository.ts"

// Windows-only checks. They run on the windows-latest CI and are skipped elsewhere.
setDefaultTimeout(120_000)

const windows = test.skipIf(executable === null || sep !== "\\")
const target = { ...scope, agentId: "agent-one", key: "one" } as const

const systemSetting = async (key: string) => {
  const child = Bun.spawn(["git", "config", "--system", "--get", key], { stdout: "pipe" })
  const text = await new Response(child.stdout).text()
  await child.exited
  return text.trim().toLowerCase()
}

// PowerShell keeps the file open for reading only, as a running server would. Git can read it
// but cannot replace, remove or rename it.
const lockFile = async (path: string) => {
  const script =
    "$f = [System.IO.File]::Open('" +
    path.replaceAll("'", "''") +
    "', 'Open', 'Read', 'Read'); Write-Output locked; Start-Sleep -Seconds 60"
  const child = Bun.spawn(["powershell", "-NoProfile", "-Command", script], { stdout: "pipe" })
  const reader = child.stdout.getReader()
  await reader.read()
  return child
}

windows(
  "Git for Windows line endings from the system configuration reach the saved blob",
  async () => {
    const repo = await repository(undefined, true)
    await using _ = repo
    const autocrlf = await systemSetting("core.autocrlf")
    const tree = ready(await repo.acquire("one"))
    await writeFile(join(tree.cwd, "notes.txt"), "one\r\ntwo\r\n")
    const reply = await repo.send({ ...target, _tag: "Shelve" })
    if (reply._tag !== "Shelved" || reply.saved === null) throw new Error(JSON.stringify(reply))
    const blob = await repo.run(repo.root, "cat-file", "-p", reply.saved.revision + ":notes.txt")
    const converted = autocrlf === "true" || autocrlf === "input"
    expect(blob).toBe(converted ? "one\ntwo\n" : "one\r\ntwo\r\n")
  },
)

windows(
  "a file locked during cleaning loses nothing and the repeated request completes",
  async () => {
    const repo = await repository()
    await using _ = repo
    const tree = ready(await repo.acquire("one"))
    const path = join(tree.cwd, "readme.txt")
    await writeFile(path, "changed\n")
    await writeFile(join(tree.cwd, "notes.md"), "draft\n")
    const lock = await lockFile(path)
    let first
    try {
      first = await repo.send({ ...target, _tag: "Shelve" })
      expect(first._tag).toBe("Error")
    } finally {
      lock.kill()
      await lock.exited
    }
    const saved = await repo.run(
      repo.root,
      "for-each-ref",
      "--format=%(objectname)",
      "refs/codex-mod/saved/",
    )
    const [revision] = saved.trim().split("\n")
    expect(await repo.run(repo.root, "show", revision + ":readme.txt")).toBe("changed\n")
    const reply = await repo.send({ ...target, _tag: "Shelve" })
    if (reply._tag !== "Shelved" || reply.saved === null) throw new Error(JSON.stringify(reply))
    expect(reply.saved.revision).toBe(revision ?? "")
    expect(await readFile(path, "utf8")).toBe("start\n")
    expect(await repo.run(tree.cwd, "status", "--porcelain=v1", "-uall")).toBe("")
  },
)

windows("a locked ignored file stops the move and stays in the copy", async () => {
  const repo = await repository()
  await using _ = repo
  const tree = ready(await repo.acquire("one"))
  await writeFile(join(tree.cwd, ".gitignore"), "*.log\n")
  await repo.commit(tree.cwd, ".gitignore", "*.log\n")
  const path = join(tree.cwd, "server.log")
  await writeFile(path, "running\n")
  const lock = await lockFile(path)
  try {
    expect(await repo.send({ ...target, _tag: "ParkIgnored" })).toEqual({
      _tag: "Error",
      code: "Dirty",
    })
  } finally {
    lock.kill()
    await lock.exited
  }
  expect(await readFile(path, "utf8")).toBe("running\n")
  const reply = await repo.send({ ...target, _tag: "ParkIgnored" })
  expect(reply._tag === "Parked" && reply.parked?.entries).toEqual(["server.log"])
})
