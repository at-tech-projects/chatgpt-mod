import { expect, setDefaultTimeout, test } from "bun:test"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { Effect } from "effect"

import type { Git } from "../../src/main/worktrees/git.ts"
import { lineEndingSettings } from "../../src/main/worktrees/line-endings.ts"
import { executable, ready, repository, scope } from "./git-repository.ts"

setDefaultTimeout(60_000)

const real = test.skipIf(executable === null)
const target = { ...scope, agentId: "agent-one", key: "one" } as const

test("only valid line-ending settings are read", () => {
  const parsed = lineEndingSettings(
    "core.autocrlf TRUE\ncore.eol weird\ncore.eol crlf\ncore.editor vim\ncore.autocrlf\n",
  )
  expect([...parsed]).toEqual([
    ["core.autocrlf", "true"],
    ["core.eol", "crlf"],
  ])
})

// The person's system configuration asks Git to store LF and check out CRLF.
const systemCrlf =
  (run: Git): Git =>
  (args, options) =>
    options?.user === true
      ? Effect.succeed(args.includes("--system") ? "core.autocrlf true\n" : "")
      : run(args, options)

const savedText = async (repo: Awaited<ReturnType<typeof repository>>, local?: string) => {
  const tree = ready(await repo.acquire("one"))
  if (local !== undefined) await repo.run(repo.root, "config", "core.autocrlf", local)
  await writeFile(join(tree.cwd, "notes.txt"), "one\r\ntwo\r\n")
  const reply = await repo.send({ ...target, _tag: "Shelve" })
  if (reply._tag !== "Shelved" || reply.saved === null) throw new Error(JSON.stringify(reply))
  const blob = await repo.run(repo.root, "cat-file", "-p", reply.saved.revision + ":notes.txt")
  return { blob, saved: reply.saved }
}

real("the person's core.autocrlf applies to saved and restored files", async () => {
  const repo = await repository(systemCrlf, true)
  await using _ = repo
  const { blob, saved } = await savedText(repo)
  expect(blob).toBe("one\ntwo\n")
  expect(await repo.send({ ...target, _tag: "Release" })).toEqual({ _tag: "Released" })
  const next = ready(
    await repo.send({ ...target, agentId: "agent-two", _tag: "Acquire", restore: saved.revision }),
  )
  expect(await readFile(join(next.cwd, "notes.txt"), "utf8")).toBe("one\r\ntwo\r\n")
})

real("a setting of the repository wins over the person's setting", async () => {
  const repo = await repository(systemCrlf, true)
  await using _ = repo
  const { blob } = await savedText(repo, "false")
  expect(blob).toBe("one\r\ntwo\r\n")
})

real("without any setting, bytes are stored as written", async () => {
  const repo = await repository(
    (run) => (args, options) => (options?.user === true ? Effect.succeed("") : run(args, options)),
    true,
  )
  await using _ = repo
  const { blob } = await savedText(repo)
  expect(blob).toBe("one\r\ntwo\r\n")
})
