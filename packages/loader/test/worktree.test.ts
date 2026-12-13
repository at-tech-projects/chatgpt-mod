import { expect, test } from "bun:test"
import {
  link,
  mkdir,
  readFile,
  readdir,
  rename,
  rmdir,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises"
import { basename, dirname, join, sep } from "node:path"

import { check, fixture, preflight, ready, release, request } from "./worktree-fixture.ts"

const conflict = { _tag: "Error", code: "Conflict" } as const
const dirty = { _tag: "Error", code: "Dirty" } as const
const invalid = { _tag: "Error", code: "InvalidRequest" } as const
const uncertain = { _tag: "Error", code: "Unconfirmed" } as const
const released = { _tag: "Released" } as const

test("durable ownership, new checkout and conserved branch at the last verified agent head", async () => {
  await using t = await fixture()
  const first = ready(await t.send(request))
  expect(t.commands("rev-parse")[0]).toContain("HEAD^{commit}")
  expect(dirname(dirname(first.cwd))).toBe(t.base)
  expect(basename(first.cwd)).toBe("a repo")
  expect(first.branch).toMatch(/^codex-mod\/[a-f0-9]{32}$/u)
  expect(t.commands("add")[0]?.slice(-8)).toEqual([
    "worktree",
    "add",
    "--no-guess-remote",
    "-b",
    first.branch,
    "--",
    first.cwd,
    first.head,
  ])
  expect(await t.send(request)).toEqual(first)
  expect(t.commands("add")).toHaveLength(1)
  t.state.head = "b".repeat(40)
  expect(await t.send(check)).toEqual({ ...first, head: t.state.head })
  expect(await t.send(release)).toEqual(released)
  expect(await t.send(release)).toEqual(released)
  expect(await t.send(check)).toEqual(conflict)
  expect(t.commands("remove")).toHaveLength(1)
  expect(t.commands("remove")[0]?.slice(-4)).toEqual(["worktree", "remove", "--", first.cwd])
  const second = ready(await t.send({ ...request, agentId: "next" }))
  expect(second.cwd).not.toBe(first.cwd)
  expect(second.branch).toBe(first.branch)
  expect(second.head).toBe(t.state.head)
  expect(t.commands("add")[1]?.slice(-6)).toEqual([
    "worktree",
    "add",
    "--no-guess-remote",
    "--",
    second.cwd,
    first.branch,
  ])
  expect(t.commands("add")[1]).not.toContain("-b")
  expect(await t.send(release)).toEqual(conflict)
  expect(await t.send(preflight)).toEqual(conflict)
  expect(await t.send({ ...preflight, agentId: "next" })).toEqual(second)
  expect(t.commands("remove")).toHaveLength(1)
  expect(t.calls.every((args) => args.includes("core.hooksPath=/dev/null"))).toBe(true)
  expect(t.calls.flat()).not.toContain(request.key)
  expect(
    t.calls
      .flat()
      .filter((arg) => ["-f", "--force", "-D", "-B", "prune", "unlock", "branch"].includes(arg)),
  ).toEqual([])
})

test("missing records and other agents, scopes or tickets cannot claim a managed checkout", async () => {
  await using t = await fixture()
  expect(await t.send(preflight)).toEqual(conflict)
  expect(await readdir(t.home)).toEqual([])
  expect(await t.send(release)).toEqual(conflict)
  expect(await t.send(check)).toEqual(conflict)
  const first = ready(await t.send(request))
  const mismatches = [
    { agentId: "different" },
    { plugin: "other" },
    { projectId: "else" },
    { chatId: "else" },
    { key: first.cwd },
  ]
  const attempts = await Promise.all(
    mismatches.flatMap((patch) => [
      t.send({ ...check, ...patch }),
      t.send({ ...preflight, ...patch }),
      t.send({ ...release, ...patch }),
    ]),
  )
  expect(attempts.every((result) => result._tag === "Error" && result.code === "Conflict")).toBe(
    true,
  )
  expect(await t.send({ ...request, agentId: "other" })).toEqual(conflict)
  expect(await t.send(check)).toEqual(first)
  expect(t.commands("remove")).toHaveLength(0)
  expect(t.commands("add")).toHaveLength(1)
})

test("unknown fields, malformed inputs and nonlocal roots do not reach Git", async () => {
  await using t = await fixture()
  const withPath = { ...release, cwd: t.root }
  expect(await t.send(withPath)).toEqual(invalid)
  expect(await t.send({ ...request, plugin: "../x" })).toEqual(invalid)
  expect(await t.send({ ...request, agentId: "" })).toEqual(invalid)
  expect(await t.send({ ...request, key: "a".repeat(513) })).toEqual(invalid)
  expect(await t.send(request, "../repo")).toEqual(invalid)
  expect(await t.send(request, "//example.invalid/share/repo")).toEqual(invalid)
  expect(t.calls).toHaveLength(0)
})

test("existing and subsequently redirected branches are never attached", async () => {
  await using t = await fixture()
  t.state.existing = true
  expect(await t.send(request)).toEqual(conflict)
  expect(t.commands("add")).toHaveLength(0)
  t.state.existing = false
  ready(await t.send(request))
  expect(await t.send(release)).toEqual(released)
  t.state.head = "c".repeat(40)
  expect(await t.send({ ...request, agentId: "next" })).toEqual(conflict)
  expect(t.commands("add")).toHaveLength(1)
})

test.each([" M tracked\0", "A  staged\0", "?? untracked\0", "!! cache/ignored\0"])(
  "dirty status #%# prevents removal",
  async (status) => {
    await using t = await fixture()
    const initial = ready(await t.send(request))
    t.state.status = status
    expect(await t.send(preflight)).toEqual(dirty)
    expect(t.commands("remove")).toHaveLength(0)
    expect(await t.send(release)).toEqual(dirty)
    const command = t.commands("status")[0]
    expect(command).toContain("--ignored")
    expect(command).toContain("--untracked-files=all")
    expect(command).toContain("--ignore-submodules=none")
    expect(t.commands("remove")).toHaveLength(0)
    expect(await t.send(check)).toEqual(initial)
    t.state.status = ""
    expect(await t.send(release)).toEqual(released)
  },
)

test("skip-worktree, assume-unchanged and an index lock fail closed", async () => {
  await using t = await fixture()
  ready(await t.send(request))
  t.state.files = "S partial\0"
  expect(await t.send(preflight)).toEqual(dirty)
  expect(await t.send(release)).toEqual(dirty)
  t.state.files = "h hidden\0"
  expect(await t.send(release)).toEqual(dirty)
  t.state.files = ""
  await writeFile(join(t.admin, "index.lock"), "")
  expect(await t.send(preflight)).toEqual(conflict)
  expect(await t.send(release)).toEqual(conflict)
  expect(t.commands("remove")).toHaveLength(0)
})

test.each([
  { extra: "locked user lock\0" },
  { extra: "locked\0" },
  { extra: "prunable missing\0" },
  { foreign: true },
  { otherBranch: true },
  { refHead: "c".repeat(40) },
  { symref: "refs/heads/not-ours" },
  { wrongTop: true },
  { duplicate: true },
  { truncated: true },
])(
  "changed Git ownership or ambiguous registration #%# blocks checks and removal",
  async (patch) => {
    await using t = await fixture()
    ready(await t.send(request))
    Object.assign(t.state, patch)
    expect(await t.send(check)).toEqual(conflict)
    expect(await t.send(preflight)).toEqual(conflict)
    expect(await t.send(release)).toEqual(conflict)
    expect(t.commands("remove")).toHaveLength(0)
  },
)

test("a replacement at the same path cannot inherit the original proof", async () => {
  await using t = await fixture()
  const first = ready(await t.send(request))
  await rename(first.cwd, join(t.temp, "original"))
  await mkdir(first.cwd)
  await writeFile(join(first.cwd, ".git"), await readFile(join(t.temp, "original", ".git")))
  expect(await t.send(check)).toEqual(conflict)
  expect(await t.send(release)).toEqual(conflict)
  expect(t.commands("remove")).toHaveLength(0)
})

test("an in-place gitfile redirect cannot cause a command in the replaced checkout", async () => {
  await using t = await fixture()
  const { cwd } = ready(await t.send(request))
  await writeFile(join(cwd, ".git"), "gitdir: " + join(t.temp, "foreign") + "\n")
  t.calls.length = 0
  expect(await t.send(release)).toEqual(conflict)
  expect(t.calls.flat()).not.toContain(cwd)
  expect(t.commands("remove")).toHaveLength(0)
})

test("a junction substituted for the checkout is rejected before running Git in it", async () => {
  await using t = await fixture()
  const { cwd } = ready(await t.send(request))
  const original = join(t.temp, "original")
  await rename(cwd, original)
  await symlink(original, cwd, "junction")
  try {
    t.calls.length = 0
    expect(await t.send(release)).toEqual(conflict)
    expect(t.calls.flat()).not.toContain(cwd)
    expect(t.commands("remove")).toHaveLength(0)
  } finally {
    if (sep === "\\") await rmdir(cwd)
    else await unlink(cwd)
  }
})

test("hard-linked, malformed and missing ownership records cannot authorize removal", async () => {
  await using t = await fixture()
  ready(await t.send(request))
  const file = await t.record()
  const original = await readFile(file, "utf8")
  const alias = join(t.temp, "duplicate")
  await link(file, alias)
  expect(await t.send(release)).toEqual(conflict)
  await unlink(alias)
  await writeFile(file, original.replace(/"slot":"[^"]+"/u, '"slot":"../not-owned"'))
  expect(await t.send(release)).toEqual(conflict)
  await unlink(file)
  expect(await t.send(release)).toEqual(conflict)
  expect(await t.send(request)).toEqual(conflict)
  expect(t.commands("remove")).toHaveLength(0)
  expect(t.commands("add")).toHaveLength(1)
})

test("failed creation after a possible effect never authorizes adoption or cleanup", async () => {
  await using t = await fixture()
  t.state.fail = "add"
  expect(await t.send(request)).toEqual(uncertain)
  t.state.fail = ""
  expect(await t.send(request)).toEqual(uncertain)
  expect(await t.send(check)).toEqual(uncertain)
  expect(await t.send(release)).toEqual(uncertain)
  expect(t.commands("add")).toHaveLength(1)
  expect(t.commands("remove")).toHaveLength(0)
})

test("a successful add pointing to the wrong start commit is not accepted or removed", async () => {
  await using t = await fixture()
  t.state.head = "d".repeat(40)
  expect(await t.send(request)).toEqual(uncertain)
  expect(await t.send(preflight)).toEqual(uncertain)
  expect(await t.send(release)).toEqual(uncertain)
  expect(t.commands("remove")).toHaveLength(0)
})

test.skipIf(sep !== "\\")("Windows root aliases address the same durable ticket", async () => {
  await using t = await fixture()
  const first = ready(await t.send(request))
  const alias = t.root.toUpperCase().replaceAll("\\", "/")
  expect(await t.send(preflight, alias)).toEqual(first)
  expect(await t.send(request, alias)).toEqual(first)
  expect(t.commands("add")).toHaveLength(1)
})

test("a lost removal reply can be reconciled from the missing directory, registration and intact branch", async () => {
  await using t = await fixture()
  ready(await t.send(request))
  t.state.fail = "remove"
  expect(await t.send(release)).toEqual(uncertain)
  expect(await t.send(release)).toEqual(released)
  expect(await t.send(release)).toEqual(released)
  expect(t.commands("remove")).toHaveLength(1)
})

test.each([
  { fail: "remove", headAfter: "c".repeat(40) },
  { keep: true, headAfter: "a".repeat(40) },
])("uncertain removal #%# is not repeated or handed to a successor", async (patch) => {
  await using t = await fixture()
  ready(await t.send(request))
  Object.assign(t.state, patch)
  expect(await t.send(release)).toEqual(uncertain)
  t.state.head = patch.headAfter
  expect(await t.send(release)).toEqual(uncertain)
  expect(await t.send({ ...request, agentId: "other" })).toEqual(conflict)
  expect(t.commands("remove")).toHaveLength(1)
  expect(t.commands("add")).toHaveLength(1)
})

test("an unavailable status cannot be interpreted as clean", async () => {
  await using t = await fixture()
  ready(await t.send(request))
  t.state.fail = "status"
  expect(await t.send(preflight)).toEqual({ _tag: "Error", code: "Unavailable" })
  expect(await t.send(release)).toEqual({ _tag: "Error", code: "Unavailable" })
  expect(t.commands("remove")).toHaveLength(0)
})

test("Preflight checks the live commit on both sides of clean without writing the lease", async () => {
  await using t = await fixture()
  const initial = ready(await t.send(request))
  const record = await t.record()
  const snapshot = async () => {
    const data = await stat(record, { bigint: true })
    return [data.ino, data.mtimeNs, await readFile(record, "utf8")]
  }
  const before = await snapshot()
  t.calls.length = 0
  t.state.head = "c".repeat(40)
  expect(await t.send(preflight)).toEqual({ ...initial, head: t.state.head })
  expect(await snapshot()).toEqual(before)
  expect(t.commands("add")).toHaveLength(0)
  expect(t.commands("remove")).toHaveLength(0)
  expect(t.commands("status")).toHaveLength(1)
  expect(t.commands("symbolic-ref")).toHaveLength(2)
  expect(t.commands("for-each-ref")).toHaveLength(2)
  expect(t.calls.every((args) => args.includes("--no-optional-locks"))).toBe(true)
})

test.each([preflight, release])(
  "a changing HEAD during status blocks operation %#",
  async (input) => {
    await using t = await fixture()
    ready(await t.send(request))
    t.state.afterStatus = () => {
      t.state.head = "b".repeat(40)
      return Promise.resolve()
    }
    expect(await t.send(input)).toEqual(conflict)
    expect(t.commands("remove")).toHaveLength(0)
  },
)

test.each([preflight, release])(
  "another owner taking over during status blocks operation %#",
  async (input) => {
    await using t = await fixture()
    ready(await t.send(request))
    const file = await t.record()
    const original = await readFile(file, "utf8")
    const next = original.replace(/"owner":"[a-f0-9]+"/u, '"owner":"' + "f".repeat(64) + '"')
    t.state.afterStatus = () => writeFile(file, next)
    expect(await t.send(input)).toEqual(conflict)
    expect(t.commands("remove")).toHaveLength(0)
    expect(await readFile(file, "utf8")).toBe(next)
  },
)

test("a confirmed removal failure on an intact checkout allows a later explicit request", async () => {
  await using t = await fixture()
  const first = ready(await t.send(request))
  t.state.keep = true
  t.state.fail = "remove"
  expect(await t.send(release)).toEqual({ _tag: "Error", code: "Unavailable" })
  expect(await t.send(preflight)).toEqual(first)
  expect(t.commands("remove")).toHaveLength(1)
  t.state.keep = false
  t.state.fail = ""
  expect(await t.send(release)).toEqual(released)
  expect(t.commands("remove")).toHaveLength(2)
  await rmdir(dirname(first.cwd))
  expect(await t.send(release)).toEqual(released)
  const next = ready(await t.send({ ...request, agentId: "next" }))
  expect(next.branch).toBe(first.branch)
})

test("a timeout retains the pending removal until its effect can be established", async () => {
  await using t = await fixture()
  ready(await t.send(request))
  t.state.keep = true
  t.state.timedOut = true
  expect(await t.send(release)).toEqual(uncertain)
  expect(await t.send(preflight)).toEqual(uncertain)
  expect(await t.send(release)).toEqual(uncertain)
  expect(t.commands("remove")).toHaveLength(1)
})
