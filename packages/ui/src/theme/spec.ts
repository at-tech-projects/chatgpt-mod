/** Default value of a token: one value, or a light/dark pair resolved with light-dark(). */
export type TokenSpec =
  | { readonly kind: "raw"; readonly value: string }
  | { readonly kind: "color"; readonly light: string; readonly dark: string }

export const raw = (value: string): TokenSpec => ({ kind: "raw", value })

export const color = (light: string, dark: string): TokenSpec => ({ kind: "color", light, dark })

export const specValue = (spec: TokenSpec) =>
  spec.kind === "raw" ? spec.value : `light-dark(${spec.light}, ${spec.dark})`
