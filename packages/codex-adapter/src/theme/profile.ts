/**
 * How the UI kit's semantic tokens (`--cgm-*`, @chatgpt-mod/ui) map onto one family of Codex
 * builds. A value starting with "--" names a Codex custom property (used with the kit default as
 * fallback); anything else is a CSS expression. Unmapped tokens keep the kit default.
 */
export interface ThemeProfile {
  readonly name: string
  /** Source file of the mapping, named in conformance reports. */
  readonly source: string
  readonly tokens: Readonly<Record<string, string>>
  /** Kit-specific rules applied after the token mapping. */
  readonly kitCss?: string
}
