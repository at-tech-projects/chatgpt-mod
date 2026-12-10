import { type IconName, icons } from "./icons.ts"
import { cx, withVars } from "./internal/cx.ts"
import { UiStyles } from "./styles/index.tsx"

/** A custom glyph: one or more SVG path data strings drawn on a 20×20 grid. */
export interface IconGlyph {
  readonly paths: ReadonlyArray<string>
}

export interface IconProps {
  readonly name: IconName | IconGlyph
  /** Pixel size; defaults to the surrounding font size (or the control's icon size). */
  readonly size?: number | undefined
  /** Accessible name; without it the icon is decorative (aria-hidden). */
  readonly label?: string | undefined
  readonly className?: string | undefined
}

/** An icon from the kit registry (`<Icon name="search" />`) or a custom glyph. */
export const Icon = ({ name, size, label, className }: IconProps) => {
  const paths = typeof name === "string" ? [icons[name]] : name.paths
  const style = withVars({ "--_icon-size": size === undefined ? undefined : `${size}px` })
  return (
    <>
      <UiStyles />
      <svg
        className={cx("cgm-icon", className)}
        style={style}
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        role={label === undefined ? undefined : "img"}
        aria-label={label}
        aria-hidden={label === undefined ? true : undefined}
        focusable="false"
        data-icon={typeof name === "string" ? name : undefined}
      >
        {paths.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    </>
  )
}
