import { Button, type ButtonProps, colorTokens, cssVar } from "@chatgpt-mod/ui"

const tones = ["primary", "secondary", "ghost"] as const satisfies ReadonlyArray<
  NonNullable<ButtonProps["tone"]>
>

/** Catalogue of UI kit components and Codex tokens, rendered inside the preview panel. */
export const Gallery = () => (
  <section aria-label="chatgpt-mod design system" style={{ display: "grid", gap: 16 }}>
    <h2 style={{ margin: 0, fontSize: 15 }}>Buttons</h2>
    <div style={{ display: "flex", gap: 8 }}>
      {tones.map((tone) => (
        <Button key={tone} tone={tone}>
          {tone}
        </Button>
      ))}
    </div>
    <h2 style={{ margin: 0, fontSize: 15 }}>Color tokens</h2>
    <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 4 }}>
      {Object.entries(colorTokens).map(([name, token]) => (
        <li key={name} style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span
            style={{
              width: 16,
              height: 16,
              borderRadius: 4,
              background: cssVar(token),
              border: `1px solid ${cssVar(colorTokens.border)}`,
            }}
          />
          {name} <code>{token}</code>
        </li>
      ))}
    </ul>
  </section>
)
