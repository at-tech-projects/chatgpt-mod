import { cssVar } from "@chatgpt-mod/ui"
import type { CSSProperties, ReactNode } from "react"

/** A titled block of the gallery. */
export const Section = ({
  title,
  description,
  children,
}: {
  readonly title: string
  readonly description?: string
  readonly children: ReactNode
}) => (
  <section aria-label={title} style={{ display: "grid", gap: 12, marginBottom: 28 }}>
    <div style={{ display: "grid", gap: 2 }}>
      <h3
        style={{
          margin: 0,
          fontSize: cssVar("text-base"),
          fontWeight: cssVar("font-weight-semibold"),
        }}
      >
        {title}
      </h3>
      {description === undefined ? null : (
        <p style={{ margin: 0, color: cssVar("text-secondary") }}>{description}</p>
      )}
    </div>
    {children}
  </section>
)

/** Items on one wrapping line. */
export const Row = ({
  children,
  gap = 8,
  style,
}: {
  readonly children: ReactNode
  readonly gap?: number
  readonly style?: CSSProperties
}) => (
  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap, ...style }}>
    {children}
  </div>
)

/** Responsive grid of equal cells. */
export const Grid = ({
  min,
  children,
  gap = 8,
}: {
  readonly min: number
  readonly children: ReactNode
  readonly gap?: number
}) => (
  <div
    style={{
      display: "grid",
      gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))`,
      gap,
    }}
  >
    {children}
  </div>
)

/** Small tertiary text under a sample. */
export const Caption = ({ children }: { readonly children: ReactNode }) => (
  <span
    style={{
      color: cssVar("text-tertiary"),
      fontSize: cssVar("text-xs"),
      fontFamily: cssVar("font-mono"),
    }}
  >
    {children}
  </span>
)

/** Fixed-width label at the start of a matrix row. */
export const RowLabel = ({ children }: { readonly children: ReactNode }) => (
  <span style={{ width: 84, color: cssVar("text-secondary"), fontSize: cssVar("text-xs") }}>
    {children}
  </span>
)
