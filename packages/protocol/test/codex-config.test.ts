import { expect, test } from "bun:test"

import { findComputerUsePipe, findOfficialAppDir, repairSharedConfig } from "@chatgpt-mod/protocol"

const OFFICIAL = String.raw`C:\Program Files\WindowsApps\OpenAI.Codex_26.1201.5006.0_x64__2p2nqsd0c76g0\app`
const COPY = String.raw`C:\Users\me\AppData\Local\chatgpt-mod\app-26.1201.5006.0`
const OFFICIAL_PIPE = String.raw`'\\.\pipe\codex-computer-use-1111'`
const COPY_PIPE = String.raw`'\\.\pipe\codex-computer-use-2222'`

/** The shape Codex desktop 26.1201 writes: literal strings, a basic-string notify, the app exe. */
const config = (app: string, pipe: string) => {
  const doubled = app.replaceAll("\\", "\\\\")
  return [
    `model = "gpt-6.2-sol"`,
    String.raw`notify = [ "${doubled}\\resources\\cua_node\\bin\\codex-computer-use.exe", "turn-ended" ]`,
    "",
    "[mcp_servers.node_repl]",
    String.raw`command = '${app}\resources\cua_node\bin\node_repl.exe'`,
    "",
    "[mcp_servers.node_repl.env]",
    String.raw`NODE_REPL_NODE_PATH = '${app}\resources\cua_node\bin\node.exe'`,
    String.raw`NODE_REPL_TRUSTED_CODE_PATHS = 'C:\Users\me\.codex;${app}\resources\cua_node\bin\node_modules'`,
    String.raw`SKY_CUA_NATIVE_PIPE_DIRECTORY = ${pipe}`,
    String.raw`CODEX_CLI_PATH = '${app}\resources\codex.exe'`,
    "",
    "[mcp_servers.cua_repl]",
    String.raw`command = '${app}\ChatGPT.exe'`,
    "enabled = false",
    "",
    "[mcp_servers.comfyui]",
    String.raw`command = 'C:\Users\me\Documents\Devs\chatgpt-mod\apps\patcher\run.exe'`,
    "",
  ].join("\r\n")
}

test("a copy's paths and pipe are rewritten to the official install, nothing else moves", () => {
  const result = repairSharedConfig(config(COPY, COPY_PIPE), {
    officialAppDir: OFFICIAL,
    officialPipe: OFFICIAL_PIPE,
  })
  expect(result.text).toBe(config(OFFICIAL, OFFICIAL_PIPE))
  expect(result.replaced).toEqual([COPY])
  expect(result.pipeRestored).toBe(true)
})

test("what the official app wrote is left as is and tells its folder and pipe", () => {
  const text = config(OFFICIAL, OFFICIAL_PIPE)
  const result = repairSharedConfig(text, { officialAppDir: OFFICIAL, officialPipe: COPY_PIPE })
  expect(result).toEqual({ text, replaced: [], pipeRestored: false })
  expect(findOfficialAppDir(text)).toBe(OFFICIAL)
  expect(findComputerUsePipe(text)).toBe(OFFICIAL_PIPE)
})

test("without a known official pipe the paths are still fixed and the pipe is kept", () => {
  const result = repairSharedConfig(config(COPY, COPY_PIPE), { officialAppDir: OFFICIAL })
  expect(result.text).toBe(config(OFFICIAL, COPY_PIPE))
  expect(result.pipeRestored).toBe(false)
})

test("copies of any chatgpt-mod home and copies given explicitly are found, in any case", () => {
  const testCopy = String.raw`C:\Users\me\AppData\Local\chatgpt-mod-tabs\app-26.1201.5006.0`
  const custom = String.raw`D:\Mods\codex\app-27.1.0.0`
  const text = [
    config(testCopy.toUpperCase(), OFFICIAL_PIPE),
    String.raw`extra = '${custom}\resources\codex.exe'`,
  ].join("\r\n")
  const result = repairSharedConfig(text, { officialAppDir: OFFICIAL, copyDirs: [custom] })
  expect(result.replaced.map((dir) => dir.toLowerCase()).toSorted()).toEqual(
    [custom, testCopy].map((dir) => dir.toLowerCase()).toSorted(),
  )
  expect(result.text).not.toMatch(/chatgpt-mod-tabs|D:\\Mods/iu)
  expect(result.text).toContain(String.raw`Devs\chatgpt-mod\apps\patcher\run.exe`)
})
