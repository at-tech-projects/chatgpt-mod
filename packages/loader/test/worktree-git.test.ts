import { expect, test } from "bun:test"
import { strict as assert } from "node:assert"
import { mkdir, readdir, unlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import { ConfigProvider, Effect } from "effect"

import {
  branchHead,
  clean,
  git,
  type Git,
  registration,
  repository,
  runGit,
} from "../src/main/worktrees/git.ts"
import { fixture } from "./worktree-fixture.ts"

const executable = Bun.which("git")

// A skeletal, unborn repository exercises Git's readers without an init, commit or worktree mutation.
test.skipIf(executable === null)(
  "Git reads a disposable directory with spaces using the Windows Path spelling",
  async () => {
    assert.ok(executable !== null)
    await using t = await fixture()
    const common = join(t.root, ".git")
    await mkdir(join(common, "objects"))
    await mkdir(join(common, "refs", "heads"), { recursive: true })
    await writeFile(join(common, "HEAD"), "ref: refs/heads/main\n")
    const config = ConfigProvider.fromUnknown({
      Path: dirname(executable),
      SYSTEMROOT: Bun.env["SystemRoot"] ?? "",
      TEMP: t.temp,
    })
    const run: Git = (args, options) => {
      const offset = args.indexOf("-C")
      assert.equal(args[offset + 1], t.root)
      const [cmd, sub] = args.slice(offset + 2)
      assert.ok(
        cmd === "worktree"
          ? sub === "list"
          : [
              "rev-parse",
              "ls-files",
              "for-each-ref",
              "status",
              "symbolic-ref",
              "config",
              "check-attr",
            ].includes(cmd ?? ""),
      )
      return runGit(args, options).pipe(
        Effect.provideService(ConfigProvider.ConfigProvider, config),
      )
    }
    const target = { run, root: t.root, cwd: t.root, branch: "main", common }
    const keys = await Effect.runPromise(git(run, t.root, "config", "--list", "--name-only", "-z"))
    expect(keys.split("\0").some((key) => key.startsWith("filter.lfs."))).toBe(false)
    await writeFile(join(t.root, "plain.js"), "export const value = 1\n")
    const feed: Git = (args) => run(args, { input: new TextEncoder().encode("plain.js\0") })
    expect(
      await Effect.runPromise(git(feed, t.root, "check-attr", "-z", "--stdin", "filter")),
    ).toBe("plain.js\0filter\0unspecified\0")
    expect(await Effect.runPromise(git(run, t.root, "status", "-z", "--porcelain=v1"))).toBe(
      "?? plain.js\0",
    )
    await unlink(join(t.root, "plain.js"))
    const head = await Effect.runPromise(git(run, t.root, "symbolic-ref", "--quiet", "HEAD"))
    expect(head.trim()).toBe("refs/heads/main")
    expect(await Effect.runPromise(branchHead(target))).toBeNull()
    await Effect.runPromise(clean(target, common))
    await mkdir(join(common, "info"))
    await writeFile(join(common, "info", "exclude"), "ignored.txt\n")
    await writeFile(join(t.root, "ignored.txt"), "keep")
    const ignored = git(
      run,
      t.root,
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--ignored",
      "--exclude-standard",
      "--",
      "ignored.txt",
    )
    expect(await Effect.runPromise(ignored)).toBe("ignored.txt\0")
    expect(await Effect.runPromise(Effect.flip(clean(target, common)))).toBe("Dirty")
    expect(await readdir(common)).not.toContain("index")
    // The implicit empty tree resolves as an object, but must never qualify as a commit.
    const tree = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
    await writeFile(join(common, "refs", "heads", "main"), tree + "\n")
    await Effect.runPromise(registration(target, tree))
    expect(await Effect.runPromise(Effect.flip(branchHead(target)))).toBe("Conflict")
    expect(await Effect.runPromise(Effect.flip(repository(run, t.root)))).toBe("Unavailable")
  },
)

test("incomplete or hidden entries cannot establish a clean index", async () => {
  await using t = await fixture()
  const target = {
    run: t.run,
    root: t.root,
    cwd: t.root,
    branch: "main",
    common: join(t.root, ".git"),
  }
  t.state.files = "H truncated"
  expect(await Effect.runPromise(Effect.flip(clean(target, target.common)))).toBe("Dirty")
  t.state.files = "H file\0h other\0"
  expect(await Effect.runPromise(Effect.flip(clean(target, target.common)))).toBe("Dirty")
  expect(t.commands("status")).toHaveLength(0)
})
