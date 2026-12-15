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

/** A name usable as a file name in the outputs. Never empty, "." or "..": those name folders. */
export const slug = (value: string) => {
  const name = value
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .replaceAll(/[^a-zA-Z0-9._-]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "")
    .toLowerCase()
  return /^\.*$/u.test(name) ? "run" : name
}

/**
 * Path of a file relative to the repository root, with forward slashes. Two plugins may hold
 * test files of the same name: their outputs are named after this path.
 */
export const repositoryPath = (file: string) => {
  const root = Bun.fileURLToPath(new URL("../../../", import.meta.url)).replaceAll("\\", "/")
  const normalized = file.replaceAll("\\", "/")
  return normalized.startsWith(root) ? normalized.slice(root.length) : normalized
}

/**
 * Name of the run of a desktop test file: its path from the repository root, without the
 * .desktop.pw.ts suffix. The outputs of the file are named after its slug.
 */
export const desktopRunName = (file: string) =>
  repositoryPath(file).replace(/\.desktop\.pw\.ts$/u, "")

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
