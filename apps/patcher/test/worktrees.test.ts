import { expect, test } from "bun:test"

import { CONFIG_ENV } from "@chatgpt-mod/protocol"
import { ConfigProvider, Effect, FileSystem, Path } from "effect"
import { Command } from "effect/cli"

import { cli } from "../src/distributions/windows/cli.ts"
import { Layout } from "../src/layout.ts"
import { changeProject, listProjects } from "../src/worktrees/projects.ts"
import { scenario } from "./support/world.ts"

const config = (file?: string) =>
  Effect.provide(
    ConfigProvider.layer(
      ConfigProvider.fromUnknown(file === undefined ? {} : { [CONFIG_ENV]: file }),
    ),
  )

const command = (...args: string[]) =>
  Command.runWith(cli, { version: "test" })(["worktrees", ...args])

const gitConfig = "[core]\n\trepositoryformatversion = 0\n\tbare = false\n"
const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { root, roamingDataDir, codexConfigFile } = yield* Layout
  const create = (name: string) =>
    Effect.gen(function* () {
      const repo = path.join(root, name)
      const git = path.join(repo, ".git")
      yield* fs.makeDirectory(path.join(git, "objects", "info"), { recursive: true })
      yield* fs.makeDirectory(path.join(git, "refs", "heads"), { recursive: true })
      yield* fs.writeFileString(path.join(git, "HEAD"), "ref: refs/heads/main\n")
      yield* fs.writeFileString(path.join(git, "config"), gitConfig)
      return repo
    })
  const repo = yield* create("example project")
  const git = path.join(repo, ".git")
  const file = path.join(root, "custom.json")
  const defaultFile = path.join(roamingDataDir, "chatgpt-mod", "config.json")
  return { fs, path, create, repo, git, file, defaultFile, codexConfigFile }
})

test("the public CLI lists by default without creating anything and uses the mod config only", () =>
  scenario(() =>
    Effect.gen(function* () {
      const { fs, path, repo, defaultFile, codexConfigFile } = yield* fixture
      yield* command()
      yield* command("list")
      yield* command("revoke", "absent")
      expect(yield* fs.exists(path.dirname(defaultFile))).toBe(false)
      yield* command("allow", "workspace/project", repo)
      expect(yield* listProjects).toEqual({ "workspace/project": repo })
      const text = yield* fs.readFileString(defaultFile)
      yield* command("list")
      yield* command("allow", "workspace/project", repo)
      expect(yield* fs.readFileString(defaultFile)).toBe(text)
      yield* command("revoke", "workspace/project")
      expect(yield* listProjects).toEqual({})
      expect(yield* fs.exists(codexConfigFile)).toBe(false)
      expect(yield* fs.exists(repo)).toBe(true)
    }).pipe(config()),
  ))

test("a custom config retains unknown properties and preferences, changing roots requires revocation", () =>
  scenario(() =>
    Effect.gen(function* () {
      const { fs, file, create, repo, defaultFile } = yield* fixture
      const other = yield* create("other")
      const original = {
        plugins: { demo: { settings: { answer: 42 }, config: { nested: true }, extra: [1, null] } },
        unknown: { enabled: false },
        worktreeProjects: { previous: other },
      }
      yield* fs.writeFileString(file, JSON.stringify(original))
      const run = (...args: string[]) => command(...args).pipe(config(file))
      yield* run("allow", "p", repo)
      const before = yield* fs.readFileString(file)
      expect(JSON.parse(before)).toEqual({
        ...original,
        worktreeProjects: { previous: other, p: repo },
      })
      const failure = yield* Effect.flip(run("allow", "p", other))
      expect(failure.message).toContain("revoke")
      expect(yield* fs.readFileString(file)).toBe(before)
      yield* run("revoke", "p")
      expect(JSON.parse(yield* fs.readFileString(file))).toEqual(original)
      yield* run("allow", "p", other)
      expect(yield* listProjects.pipe(config(file))).toEqual({ previous: other, p: other })
      expect(yield* fs.exists(defaultFile)).toBe(false)
    }),
  ))

test("invalid identifiers and non-local, missing or redirected repositories cannot be authorized", () =>
  scenario(() =>
    Effect.gen(function* () {
      const { fs, path, repo, git, file, codexConfigFile } = yield* fixture
      for (const id of ["", " blank", "a\nb", "p".repeat(513), "__proto__"]) {
        yield* Effect.flip(changeProject(id, repo).pipe(config(file)))
      }
      for (const root of [
        "relative",
        "//server/share",
        "\\\\?\\C:\\device",
        repo + ":stream",
        repo + "/../example project",
        path.join(repo, "absent"),
        git,
        path.join(git, "objects"),
      ]) {
        yield* Effect.flip(changeProject("p", root).pipe(config(file)))
      }
      yield* Effect.flip(changeProject("p", repo).pipe(config(codexConfigFile)))
      expect(yield* fs.exists(codexConfigFile)).toBe(false)
      yield* fs.rename(git, path.join(repo, "redirect"))
      yield* fs.writeFileString(git, "gitdir: redirect\n")
      yield* Effect.flip(changeProject("p", repo).pipe(config(file)))
      expect(yield* fs.exists(file)).toBe(false)
    }),
  ))

test("Git redirections, a malformed HEAD and bare repositories are refused without running Git", () =>
  scenario(() =>
    Effect.gen(function* () {
      const { fs, path, repo, git, file } = yield* fixture
      const allow = changeProject("p", repo).pipe(config(file))
      const branch = path.join(git, "refs", "heads", "main")
      yield* fs.writeFileString(branch, "ref: refs/heads/another\n")
      yield* Effect.flip(allow)
      yield* fs.writeFileString(branch, "1".repeat(40) + "\n")
      for (const name of [
        "commondir",
        "gitdir",
        "objects/info/alternates",
        "objects/info/http-alternates",
        "config.worktree",
      ]) {
        const pointer = path.join(git, name)
        yield* fs.writeFileString(pointer, "elsewhere")
        yield* Effect.flip(allow)
        yield* fs.remove(pointer)
      }
      for (const extra of [
        "worktree = elsewhere",
        "bare = true",
        '[includeIf "x"]\n path = other',
      ]) {
        yield* fs.writeFileString(path.join(git, "config"), gitConfig + extra)
        yield* Effect.flip(allow)
      }
      yield* fs.writeFileString(path.join(git, "config"), gitConfig)
      yield* fs.writeFileString(path.join(git, "HEAD"), "ref: refs/heads/../../outside")
      yield* Effect.flip(allow)
      expect(yield* fs.exists(file)).toBe(false)
      yield* fs.writeFileString(path.join(git, "HEAD"), "ref: refs/heads/main\n")
      expect(yield* allow).toEqual({ p: repo })
    }),
  ))

test("links on either side are rejected before following them, including hard-linked config files", () =>
  scenario(() =>
    Effect.gen(function* () {
      const { fs, path, repo, git, file } = yield* fixture
      yield* fs.writeFileString(file, "{}")
      const allow = changeProject("p", repo).pipe(config(file))
      for (const link of [
        path.dirname(repo),
        repo,
        git,
        path.join(git, "HEAD"),
        path.join(git, "objects"),
        file,
      ]) {
        const linked = FileSystem.FileSystem.of({
          ...fs,
          lstat: (name) =>
            fs
              .lstat(name)
              .pipe(
                Effect.map((info) =>
                  name === link ? { ...info, type: "SymbolicLink" as const } : info,
                ),
              ),
        })
        yield* Effect.flip(allow.pipe(Effect.provideService(FileSystem.FileSystem, linked)))
      }
      yield* fs.link(file, file + ".other")
      yield* Effect.flip(allow)
      expect(yield* fs.readFileString(file)).toBe("{}")
    }),
  ))

test("invalid config, an active writer and a concurrent edit all leave the current file intact", () =>
  scenario(() =>
    Effect.gen(function* () {
      const { fs, repo, file } = yield* fixture
      const allow = changeProject("p", repo).pipe(config(file))
      for (const text of ["{", "[]", '{"plugins":false}', '{"worktreeProjects":{"p":1}}']) {
        yield* fs.writeFileString(file, text)
        yield* Effect.flip(allow)
        expect(yield* fs.readFileString(file)).toBe(text)
      }
      yield* fs.writeFileString(file, "{}")
      for (const suffix of [".partial", ".worktrees.partial"]) {
        yield* fs.writeFileString(file + suffix, "other")
        yield* Effect.flip(allow)
        expect(yield* fs.readFileString(file + suffix)).toBe("other")
        expect(yield* fs.readFileString(file)).toBe("{}")
        yield* fs.remove(file + suffix)
      }
      const changed = '{"preferences":{"latest":true}}'
      const concurrent = FileSystem.FileSystem.of({
        ...fs,
        open: (name, options) =>
          fs.open(name, options).pipe(Effect.tap(() => fs.writeFileString(file, changed))),
      })
      yield* Effect.flip(allow.pipe(Effect.provideService(FileSystem.FileSystem, concurrent)))
      expect(yield* fs.readFileString(file)).toBe(changed)
      expect(yield* fs.exists(file + ".worktrees.partial")).toBe(false)
    }),
  ))

test("failed publication preserves the original, cleans only its own stage and allows a retry", () =>
  scenario(() =>
    Effect.gen(function* () {
      const { fs, path, repo, file } = yield* fixture
      const original = '{"plugins":{"demo":{"settings":{"theme":"dark"}}}}'
      yield* fs.writeFileString(file, original)
      const interrupted = FileSystem.FileSystem.of({
        ...fs,
        rename: (from, to) => fs.rename(path.join(from, "missing"), to),
      })
      const allow = changeProject("p", repo).pipe(config(file))
      yield* Effect.flip(allow.pipe(Effect.provideService(FileSystem.FileSystem, interrupted)))
      expect(yield* fs.readFileString(file)).toBe(original)
      expect(yield* fs.exists(file + ".worktrees.partial")).toBe(false)
      expect(yield* allow).toEqual({ p: repo })
    }),
  ))
