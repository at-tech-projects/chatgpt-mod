/** Folder name of the current platform in outputs. */
export const platformName = () =>
  navigator.platform.startsWith("Mac")
    ? "macos"
    : navigator.platform.startsWith("Win")
      ? "windows"
      : "linux"

/** Root of the repository, where the patcher CLI and dist/ live. */
export const repositoryRoot = import.meta.dir + "/../../.."

/** Outputs of the harness (captures, traces), ignored by Git. */
export const outputDir = import.meta.dir + "/../.output"

/** Platforms whose patcher offers disposable launches with stop --run. */
const DISPOSABLE = new Set(["macos"])

/**
 * Why the desktop suite cannot run here, or undefined when it can. It needs the disposable
 * launch of the patcher (docs/specs/desktop-testing.md). CHATGPT_MOD_DESKTOP_SKIP forces a skip.
 */
export const skipReason = (
  environment: Readonly<Record<string, string | undefined>> = Bun.env,
  name: string = platformName(),
): string | undefined =>
  environment["CHATGPT_MOD_DESKTOP_SKIP"] === "1"
    ? "CHATGPT_MOD_DESKTOP_SKIP=1"
    : DISPOSABLE.has(name)
      ? undefined
      : "disposable copy not available on " + name
