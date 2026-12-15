import { expect, test } from "bun:test"

import {
  CONFIG_ENV,
  EXAMPLES_ENV,
  LOADER_ENV,
  LOADER_LOG_ENV,
  OFFICIAL_APP_ENV,
  PLUGINS_ENV,
  PRIVATE_CODEX_HOME_ENV,
} from "@chatgpt-mod/protocol"

test("the launch variables shared by the patcher and the loader are distinct", () => {
  const names = [
    LOADER_ENV,
    LOADER_LOG_ENV,
    PLUGINS_ENV,
    EXAMPLES_ENV,
    CONFIG_ENV,
    OFFICIAL_APP_ENV,
    PRIVATE_CODEX_HOME_ENV,
  ]
  expect(new Set(names).size).toBe(names.length)
  for (const name of names) expect(name).toMatch(/^CHATGPT_MOD_[A-Z_]+$/u)
  expect(LOADER_LOG_ENV).toBe("CHATGPT_MOD_LOADER_LOG")
})
