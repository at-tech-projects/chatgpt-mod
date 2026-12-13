import { expect, test } from "bun:test"
import {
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
import { dirname, join, sep } from "node:path"

import { fixture, preflight, ready, release, request } from "./worktree-fixture.ts"

const released = { _tag: "Released" } as const
const uncertain = { _tag: "Error", code: "Unconfirmed" } as const
const conflict = { _tag: "Error", code: "Conflict" } as const

test.each(["success", "refusal", "timeout"])(
  "an unregistered checkout can leave its original empty directory after %s",
  async (outcome) => {
    await using t = await fixture()
    const first = ready(await t.send(request))
    const { ino } = await stat(first.cwd, { bigint: true })
    t.state.head = "b".repeat(40)
    t.state.leaveEmpty = true
    if (outcome === "refusal") t.state.fail = "remove"
    if (outcome === "timeout") {
      t.state.timedOut = true
      expect(await t.send(release)).toEqual(uncertain)
      expect(await t.send(preflight)).toEqual(uncertain)
    }
    expect(await t.send(release)).toEqual(released)
    const file = await t.record()
    const receipt = await readFile(file, "utf8")
    const saved = await stat(file, { bigint: true })
    expect(receipt).toContain('"phase":"released"')
    expect(await t.send(release)).toEqual(released)
    expect((await stat(file, { bigint: true })).ino).toBe(saved.ino)
    expect(await readFile(file, "utf8")).toBe(receipt)
    const next = ready(await t.send({ ...request, agentId: "next" }))
    expect(dirname(next.cwd)).not.toBe(dirname(first.cwd))
    expect(next.branch).toBe(first.branch)
    expect(next.head).toBe(t.state.head)
    expect(await t.send(release)).toEqual(conflict)
    expect(t.commands("remove")).toHaveLength(1)
    expect(t.commands("remove")[0]?.slice(-4)).toEqual(["worktree", "remove", "--", first.cwd])
    expect((await stat(first.cwd, { bigint: true })).ino).toBe(ino)
    expect(await readdir(first.cwd)).toEqual([])
  },
)

test("release after disappearance never accepts a newly created empty directory", async () => {
  await using t = await fixture()
  const { cwd } = ready(await t.send(request))
  expect(await t.send(release)).toEqual(released)
  const file = await t.record()
  const receipt = await readFile(file, "utf8")
  expect(receipt).not.toContain('"directory"')
  await mkdir(cwd)
  expect(await t.send(release)).toEqual(conflict)
  expect(await readFile(file, "utf8")).toBe(receipt)
  expect(await readdir(cwd)).toEqual([])
  expect(t.commands("remove")).toHaveLength(1)
})

const pending = async (t: Awaited<ReturnType<typeof fixture>>) => {
  const first = ready(await t.send(request))
  t.state.leaveEmpty = true
  t.state.timedOut = true
  expect(await t.send(release)).toEqual(uncertain)
  const file = await t.record()
  const receipt = await readFile(file, "utf8")
  expect(receipt).toContain('"phase":"removing"')
  return { ...first, file, receipt }
}

test("a legacy removing receipt requires a stable empty directory across Git observations", async () => {
  await using t = await fixture()
  const { cwd, file, receipt } = await pending(t)
  const legacy = receipt.replace(/,"directory":"[a-f0-9]{64}"/u, "")
  expect(legacy).not.toBe(receipt)
  await writeFile(file, legacy)
  t.state.afterList = async () => {
    await rename(cwd, join(t.temp, "original"))
    await mkdir(cwd)
  }
  expect(await t.send(release)).toEqual(uncertain)
  expect(await readFile(file, "utf8")).toBe(legacy)
  t.state.afterList = () => Promise.resolve()
  expect(await t.send(release)).toEqual(released)
  expect(await t.send(release)).toEqual(released)
  expect(await readdir(cwd)).toEqual([])
  expect(t.commands("remove")).toHaveLength(1)
})

test.each(["moved", "same path", "missing branch", "changed head", "symref", "unreadable list"])(
  "an empty directory cannot hide an unsafe Git state (%s)",
  async (change) => {
    await using t = await fixture()
    const { cwd, file, receipt } = await pending(t)
    if (change === "moved") t.state.cwd = join(t.temp, "moved")
    if (change === "same path") {
      t.state.cwd = cwd
      t.state.existing = true
      t.state.branch = "other"
    }
    if (change === "missing branch") t.state.branch = "other"
    if (change === "changed head") t.state.head = "c".repeat(40)
    if (change === "symref") t.state.symref = "refs/heads/other"
    if (change === "unreadable list") t.state.fail = "list"
    expect(await t.send(release)).toEqual(uncertain)
    expect(await t.send({ ...request, agentId: "next" })).toEqual(conflict)
    expect(await readFile(file, "utf8")).toBe(receipt)
    expect(await readdir(cwd)).toEqual([])
    expect(t.commands("remove")).toHaveLength(1)
  },
)

test.each([".git", ".hidden", "subfolder"])(
  "any remaining entry blocks release (%s)",
  async (name) => {
    await using t = await fixture()
    const { cwd, file, receipt } = await pending(t)
    const path = join(cwd, name)
    if (name === "subfolder") await mkdir(path)
    else await writeFile(path, "keep")
    expect(await t.send(release)).toEqual(uncertain)
    expect(await readFile(file, "utf8")).toBe(receipt)
    expect(await readdir(cwd)).toEqual([name])
    expect(t.commands("remove")).toHaveLength(1)
  },
)

test.each(["checkout", "slot"])("a junction at the %s blocks observation", async (part) => {
  await using t = await fixture()
  const { cwd, file, receipt } = await pending(t)
  const path = part === "slot" ? dirname(cwd) : cwd
  const original = join(t.temp, "original")
  await rename(path, original)
  await symlink(original, path, "junction")
  try {
    expect(await t.send(release)).toEqual(uncertain)
    expect(await readFile(file, "utf8")).toBe(receipt)
    expect(t.commands("remove")).toHaveLength(1)
  } finally {
    if (sep === "\\") await rmdir(path)
    else await unlink(path)
  }
})

test.each(["removing", "released"])("an empty replacement is rejected while %s", async (phase) => {
  await using t = await fixture()
  const { cwd } = await pending(t)
  if (phase === "released") expect(await t.send(release)).toEqual(released)
  await rename(cwd, join(t.temp, "original"))
  await mkdir(cwd)
  expect(await t.send(release)).toEqual(phase === "released" ? conflict : uncertain)
  expect(await readdir(cwd)).toEqual([])
  expect(t.commands("remove")).toHaveLength(1)
})

test("content arriving during Git observation is preserved and blocks confirmation", async () => {
  await using t = await fixture()
  const { cwd, file, receipt } = await pending(t)
  const path = join(cwd, ".late")
  t.state.afterList = () => writeFile(path, "keep")
  expect(await t.send(release)).toEqual(uncertain)
  expect(await readFile(file, "utf8")).toBe(receipt)
  expect(await readFile(path, "utf8")).toBe("keep")
  expect(t.commands("remove")).toHaveLength(1)
})

test("replacing the slot around the original directory invalidates the removal proof", async () => {
  await using t = await fixture()
  const { cwd, file, receipt } = await pending(t)
  const original = join(t.temp, "original")
  await rename(cwd, original)
  await rename(dirname(cwd), join(t.temp, "slot"))
  await mkdir(dirname(cwd))
  await rename(original, cwd)
  expect(await t.send(release)).toEqual(uncertain)
  expect(await readFile(file, "utf8")).toBe(receipt)
  expect(await readdir(cwd)).toEqual([])
  expect(t.commands("remove")).toHaveLength(1)
})

test("observation cannot overwrite another owner or release its checkout", async () => {
  await using t = await fixture()
  const { file, receipt } = await pending(t)
  const other = receipt.replace(/"owner":"[a-f0-9]+"/u, '"owner":"' + "f".repeat(64) + '"')
  t.state.afterList = () => writeFile(file, other)
  expect(await t.send(release)).toEqual(uncertain)
  expect(await readFile(file, "utf8")).toBe(other)
  expect(await t.send(release)).toEqual(conflict)
  expect(t.commands("remove")).toHaveLength(1)
})
