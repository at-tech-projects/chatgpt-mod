/** The Windows baseline predates the macOS suite. Keep its file names unchanged. */
export const visualFiles = (platform: string) =>
  platform === "MacIntel"
    ? { theme: "codex-theme-macos.json", references: "references/macos", output: ".output/macos" }
    : { theme: "codex-theme.json", references: "references", output: ".output" }

export const files = visualFiles(navigator.platform)
