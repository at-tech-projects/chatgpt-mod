/**
 * ~/.codex/config.toml is shared by the official app and every patched copy. At startup Codex
 * desktop writes its own install paths there (the turn-ended notify helper and the node_repl MCP
 * server with its computer-use pipe). A copy must never leave its paths behind: the official app
 * and the codex CLI would keep using them after the copy is stopped, updated or deleted
 * (docs/adr/0024). These helpers rewrite a copy's paths to the official install.
 */

/** The three ways a Windows path appears in TOML: literal string, basic string, forward slashes. */
const FORMS = [
  { sep: "\\", source: String.raw`\\` },
  { sep: "\\\\", source: String.raw`\\\\` },
  { sep: "/", source: "/" },
] as const

/** One path segment: no separator, quote, line break, drive colon or list separator. */
const SEGMENT = String.raw`[^\\/'":;\r\n]`

/** A folder ends at a separator, a closing quote or the end of the text. */
const END = String.raw`(?=[\\/'"]|$)`

/** A patched copy lives in <home>/app-<version>, under a folder whose name starts chatgpt-mod. */
const copyDirPattern = (sep: string) =>
  String.raw`[A-Za-z]:${sep}(?:${SEGMENT}+${sep})*?chatgpt-mod${SEGMENT}*${sep}app-\d${SEGMENT}*`

/** The official MSIX install: C:\Program Files\WindowsApps\OpenAI.Codex_<id>\app. */
const officialDirPattern = (sep: string) =>
  String.raw`[A-Za-z]:${sep}Program Files${sep}WindowsApps${sep}OpenAI\.Codex_${SEGMENT}+${sep}app` +
  END

const PIPE_LINE =
  /^([ \t]*SKY_CUA_NATIVE_PIPE_DIRECTORY[ \t]*=[ \t]*)('[^'\r\n]*'|"(?:[^"\\\r\n]|\\.)*")/mu

const escapeRegExp = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&")

/** Back to the single-backslash form used to compare and rebuild paths. */
const canonical = (path: string) => path.replaceAll("\\\\", "\\").replaceAll("/", "\\")

const inForm = (path: string, sep: string) => canonical(path).replaceAll("\\", sep)

const dirRegExp = (dir: string, sep: string, flags: string) =>
  new RegExp(escapeRegExp(inForm(dir, sep)) + END, flags)

const findAll = (text: string, pattern: (sep: string) => string) =>
  FORMS.flatMap((form) =>
    [...text.matchAll(new RegExp(pattern(form.source), "giu"))].map((match) => canonical(match[0])),
  )

/** Whether the config names this folder (or something inside it), in any TOML path form. */
export const mentionsPath = (text: string, dir: string) =>
  FORMS.some((form) => dirRegExp(dir, form.sep, "iu").test(text))

/** Copy folders referenced by the config: the given ones plus any chatgpt-mod.../app-... one. */
export const findCopyDirs = (text: string, known: ReadonlyArray<string> = []) => {
  const found = new Map<string, string>()
  for (const dir of [...known.map(canonical), ...findAll(text, copyDirPattern)]) {
    if (mentionsPath(text, dir)) found.set(dir.toLowerCase(), dir)
  }
  return [...found.values()]
}

/** The official app folder the config points at, when the official app wrote it last. */
export const findOfficialAppDir = (text: string) => findAll(text, officialDirPattern)[0]

/** Raw TOML value (quotes included) of the computer-use pipe of the node_repl server. */
export const findComputerUsePipe = (text: string) => PIPE_LINE.exec(text)?.[2]

export interface SharedConfigRepair {
  /** Copy folders to remove, in addition to any chatgpt-mod.../app-... folder in the text. */
  readonly copyDirs?: ReadonlyArray<string>
  /** App folder of the official install (C:\Program Files\WindowsApps\OpenAI.Codex_...\app). */
  readonly officialAppDir: string
  /** Raw TOML value of the official computer-use pipe, restored over a copy's pipe. */
  readonly officialPipe?: string | undefined
}

export interface SharedConfigResult {
  readonly text: string
  /** Copy folders that were referenced and have been replaced. */
  readonly replaced: ReadonlyArray<string>
  /** Whether the pipe of a copy was replaced by the official one. */
  readonly pipeRestored: boolean
}

const replaceDir = (text: string, dir: string, official: string) =>
  FORMS.reduce(
    (current, form) =>
      current.replace(dirRegExp(dir, form.sep, "giu"), () => inForm(official, form.sep)),
    text,
  )

/**
 * Rewrites every path of a patched copy to the same path in the official install. The pipe is
 * per instance (a fresh UUID at each start): when copy paths were rewritten and the official
 * pipe is known, it is restored too. Text without copy paths is returned unchanged.
 */
export const repairSharedConfig = (
  text: string,
  options: SharedConfigRepair,
): SharedConfigResult => {
  const replaced = findCopyDirs(text, options.copyDirs)
  if (replaced.length === 0) return { text, replaced, pipeRestored: false }
  const rewritten = replaced.reduce(
    (current, dir) => replaceDir(current, dir, options.officialAppDir),
    text,
  )
  const pipe = options.officialPipe
  const current = findComputerUsePipe(rewritten)
  const pipeRestored = pipe !== undefined && current !== undefined && current !== pipe
  return {
    text: pipeRestored
      ? rewritten.replace(PIPE_LINE, (_line, key: string) => key + pipe)
      : rewritten,
    replaced,
    pipeRestored,
  }
}
