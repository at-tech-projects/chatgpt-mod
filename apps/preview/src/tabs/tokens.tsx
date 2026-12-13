import { cssVar, INTENT_COLORS, type TokenName, tokenNames, tokens } from "@chatgpt-mod/ui"

import { Caption, Grid, Row, RowLabel, Section } from "../layout.tsx"

const COLOR_GROUPS: ReadonlyArray<readonly [string, (name: string) => boolean]> = [
  ["Texte", (name) => name.startsWith("text")],
  ["Surfaces", (name) => name.startsWith("surface") || name === "codeblock-bg"],
  ["Bordures et focus", (name) => name.startsWith("border") || name === "ring"],
  ["Remplissages", (name) => name.startsWith("fill") || name === "backdrop"],
  ["Champs", (name) => name.startsWith("input")],
  ["Contrôles", (name) => /^(switch|checkbox|segmented|tooltip|menu-bg|menu-item)/u.test(name)],
]

const colorNames = tokenNames.filter(
  (name) =>
    tokens[name].kind === "color" &&
    !/^(primary|secondary|danger|success|warning|info|discovery|caution)-/u.test(name),
)

const Swatch = ({ name }: { readonly name: TokenName }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
    <span
      style={{
        flexShrink: 0,
        width: 28,
        height: 28,
        borderRadius: cssVar("radius-md"),
        background: cssVar(name),
        boxShadow: `inset 0 0 0 1px ${cssVar("border")}`,
      }}
    />
    <Caption>{name}</Caption>
  </div>
)

const IntentTable = () => (
  <div style={{ display: "grid", gap: 6 }}>
    {INTENT_COLORS.map((color) => (
      <Row key={color} gap={6}>
        <RowLabel>{color}</RowLabel>
        {(
          [
            "solid-bg",
            "solid-text",
            "soft-bg",
            "soft-text",
            "outline-border",
            "ghost-text",
            "text",
          ] as const
        ).map((part) => (
          <span
            key={part}
            title={`${color}-${part}`}
            style={{
              width: 40,
              height: 22,
              borderRadius: cssVar("radius-sm"),
              background: `var(--cgm-${color}-${part})`,
            }}
          />
        ))}
      </Row>
    ))}
    <Caption>
      solid-bg · solid-text · soft-bg · soft-text · outline-border · ghost-text · text
    </Caption>
  </div>
)

const TYPE_SCALE = [
  "text-xs",
  "text-sm",
  "text-base",
  "text-lg",
  "heading-sm",
  "heading-md",
  "heading-lg",
] as const
const RADII = [
  "radius-xs",
  "radius-sm",
  "radius-md",
  "radius-lg",
  "radius-xl",
  "radius-2xl",
  "radius-full",
] as const
const SHADOWS = [
  "shadow-sm",
  "shadow-md",
  "shadow-lg",
  "shadow-xl",
  "shadow-card",
  "shadow-overlay",
  "shadow-dialog",
  "shadow-tooltip",
] as const
const MOTION = [
  "duration-fast",
  "duration-moderate",
  "duration-slow",
  "ease-basic",
  "ease-out",
  "ease-enter",
  "ease-exit",
  "ease-move",
] as const

const Typography = () => (
  <div style={{ display: "grid", gap: 6 }}>
    {TYPE_SCALE.map((name) => (
      <Row key={name} gap={12}>
        <RowLabel>{name}</RowLabel>
        <span
          style={{
            fontSize: cssVar(name),
            fontWeight: name.startsWith("heading") ? cssVar("font-weight-semibold") : undefined,
          }}
        >
          Réglages de l’agent Codex
        </span>
      </Row>
    ))}
    <Row gap={12}>
      <RowLabel>font-mono</RowLabel>
      <code style={{ fontFamily: cssVar("font-mono"), fontSize: cssVar("text-sm") }}>
        bun run check
      </code>
    </Row>
  </div>
)

/** Every token of the kit, as seen through the theme profile of the running Codex build. */
const TokensPart1 = () => (
  <>
    {COLOR_GROUPS.map(([title, test]) => (
      <Section key={title} title={title}>
        <Grid min={210}>
          {colorNames.filter(test).map((name) => (
            <Swatch key={name} name={name} />
          ))}
        </Grid>
      </Section>
    ))}
  </>
)

const TokensPart2 = () => (
  <Section
    title="Intentions"
    description="Couleurs des boutons, badges et toasts (data-color de Codex)."
  >
    <IntentTable />
  </Section>
)

const TokensPart3 = () => (
  <Section title="Typographie">
    <Typography />
  </Section>
)

const TokensPart4 = () => (
  <Section title="Rayons">
    <Row gap={12}>
      {RADII.map((name) => (
        <div key={name} style={{ display: "grid", gap: 4, justifyItems: "center" }}>
          <span
            style={{
              width: 48,
              height: 48,
              borderRadius: cssVar(name),
              background: cssVar("fill-active"),
            }}
          />
          <Caption>{name}</Caption>
        </div>
      ))}
    </Row>
  </Section>
)

const TokensPart5 = () => (
  <Section title="Ombres">
    <Grid min={130} gap={16}>
      {SHADOWS.map((name) => (
        <div
          key={name}
          style={{
            display: "grid",
            placeItems: "center",
            height: 64,
            borderRadius: cssVar("radius-xl"),
            background: cssVar("surface-elevated"),
            boxShadow: cssVar(name),
          }}
        >
          <Caption>{name}</Caption>
        </div>
      ))}
    </Grid>
  </Section>
)

const TokensPart6 = () => (
  <Section title="Mouvement">
    <Grid min={180}>
      {MOTION.map((name) => (
        <Caption key={name}>{name}</Caption>
      ))}
    </Grid>
  </Section>
)

export const TokensGallery = () => (
  <>
    <TokensPart1 />
    <TokensPart2 />
    <TokensPart3 />
    <TokensPart4 />
    <TokensPart5 />
    <TokensPart6 />
  </>
)
