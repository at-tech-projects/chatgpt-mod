import { keysOf } from "../internal/cx.ts"
import { colorTokens, effectTokens, scaleTokens } from "./core-tokens.ts"
import { intentDefaults } from "./intent-defaults.ts"
import { specValue } from "./spec.ts"

/**
 * Every CSS variable the kit reads, with its default. Components only use `var(--cgm-<name>)`;
 * the core maps these names onto the running Codex build (theme profile, docs/adr/0007).
 */
export const tokens = { ...colorTokens, ...scaleTokens, ...effectTokens, ...intentDefaults }

export type TokenName = keyof typeof tokens

const TOKEN_PREFIX = "--cgm-"

/** `--cgm-<name>`, the custom property behind a token. */
export const tokenProperty = (name: TokenName) => `${TOKEN_PREFIX}${name}`

/** `var(--cgm-<name>)`, for inline styles. */
export const cssVar = (name: TokenName) => `var(${tokenProperty(name)})`

export const tokenNames: ReadonlyArray<TokenName> = keysOf(tokens)

/** Default value of a token, as CSS (colors use light-dark()). */
export const tokenDefault = (name: TokenName) => specValue(tokens[name])

/**
 * Default theme in a low-priority cascade layer: any theme profile declared outside layers
 * overrides it, and the kit still renders sensibly without one (tests, unknown hosts).
 */
export const defaultThemeCss = () =>
  `@layer cgm-defaults{:root{${tokenNames.map((name) => `${tokenProperty(name)}:${tokenDefault(name)};`).join("")}}}`
