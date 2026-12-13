import { cx, withVars } from "../internal/cx.ts"
import { useIconOverride } from "../internal/host.ts"
import { UiStyles } from "../styles/index.tsx"
import { type IconName, icons } from "./icons.ts"

/**
 * A custom glyph: one or more SVG path data strings, stroked on a 20×20 grid by default, or
 * filled (`filled`) on their own `viewBox`.
 */
export interface IconGlyph {
  readonly paths: ReadonlyArray<string>
  readonly viewBox?: string | undefined
  readonly filled?: boolean | undefined
  readonly fillRule?: "nonzero" | "evenodd" | undefined
}

export interface IconProps {
  readonly name: IconName | IconGlyph
  /** Pixel size; defaults to the surrounding font size (or the control's icon size). */
  readonly size?: number | undefined
  /** Accessible name; without it the icon is decorative (aria-hidden). */
  readonly label?: string | undefined
  readonly className?: string | undefined
}

const paint = (glyph: IconGlyph) =>
  glyph.filled === true
    ? { fill: "currentColor", fillRule: glyph.fillRule, clipRule: glyph.fillRule }
    : {
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.5,
        strokeLinecap: "round" as const,
        strokeLinejoin: "round" as const,
      }

/**
 * An icon from the kit registry (`<Icon name="search" />`) or a custom glyph. Inside Codex the
 * core may draw registry names with the app's own glyph (same name, same size).
 */
export const Icon = ({ name, size, label, className }: IconProps) => {
  const override = useIconOverride(typeof name === "string" ? name : "")
  const glyph = typeof name === "string" ? (override ?? { paths: [icons[name]] }) : name
  const style = withVars({ "--_icon-size": size === undefined ? undefined : `${size}px` })
  return (
    <>
      <UiStyles />
      <svg
        className={cx("cgm-icon", className)}
        style={style}
        viewBox={glyph.viewBox ?? "0 0 20 20"}
        {...paint(glyph)}
        role={label === undefined ? undefined : "img"}
        aria-label={label}
        aria-hidden={label === undefined ? true : undefined}
        focusable="false"
        data-icon={typeof name === "string" ? name : undefined}
        data-glyph={override === undefined ? undefined : "host"}
      >
        {glyph.paths.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    </>
  )
}
