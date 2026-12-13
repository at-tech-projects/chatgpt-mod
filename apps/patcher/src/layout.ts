import { Context, type Path } from "effect"

/**
 * Where the patcher reads builds and writes installed copies (docs/specs/patcher.md). Each
 * distribution provides its own implementation, chosen by main.ts before reading configuration.
 */
export class Layout extends Context.Service<
  Layout,
  {
    /** %LOCALAPPDATA%/chatgpt-mod: patched copies, loader, profile and install manifest. */
    readonly root: string
    readonly appDir: (storeVersion: string) => string
    readonly profileDir: string
    readonly loaderDir: string
    readonly manifestFile: string
    /** Conformance and fidelity reports, one folder per Codex app version. */
    readonly reportsDir: string
    /** ~/.codex/config.toml (or CODEX_HOME), shared with the official app: see docs/adr/0024. */
    readonly codexConfigFile: string
    /** %LOCALAPPDATA% and %APPDATA%: where test homes chatgpt-mod-<name> live (prune). */
    readonly localDataDir: string
    readonly roamingDataDir: string
    /** %APPDATA%/chatgpt-mod/plugins, read by the loader at every page load. */
    readonly pluginsDir: string
    /** Output of `bun run build` in this repository. */
    readonly distLoaderDir: string
    readonly distPluginsDir: string
  }
>()("@chatgpt-mod/patcher/Layout") {}

/** `dist/` at the repository root, the output of `bun run build`, located from this file. */
export const repositoryDist = (path: Path.Path) =>
  path.resolve(import.meta.dir, "..", "..", "..", "dist")
