import type { SharedModule } from "@chatgpt-mod/protocol"
import * as sdk from "@chatgpt-mod/sdk"
import * as ui from "@chatgpt-mod/ui"
import * as effect from "effect"
import * as react from "react"
import * as reactJsxRuntime from "react/jsx-runtime"

/** Single instances shared with plugin bundles; the build replaces these imports by lookups. */
export const sharedModules = {
  effect,
  react,
  "react/jsx-runtime": reactJsxRuntime,
  "@chatgpt-mod/sdk": sdk,
  "@chatgpt-mod/ui": ui,
} satisfies Record<SharedModule, unknown>
