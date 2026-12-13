import type { ReactNode } from "react"

import { flag } from "../internal/cx.ts"
import { UiStyles } from "../styles/index.tsx"
import type { IntentColor } from "../theme/intents.ts"
import { Icon, type IconGlyph } from "./icon.tsx"
import type { IconName } from "./icons.ts"

export interface BadgeProps {
  readonly children: ReactNode
  readonly color?: IntentColor | undefined
  readonly variant?: "soft" | "solid" | "outline" | undefined
  readonly size?: "sm" | "md" | "lg" | undefined
  readonly pill?: boolean | undefined
  readonly icon?: IconName | IconGlyph | undefined
}

/** Short status or count label (soft secondary by default). */
export const Badge = ({
  children,
  color = "secondary",
  variant = "soft",
  size = "md",
  pill,
  icon,
}: BadgeProps) => (
  <span
    className="cgm-badge cgm-intent"
    data-color={color}
    data-variant={variant}
    data-size={size}
    data-pill={flag(pill)}
  >
    <UiStyles />
    {icon === undefined ? null : <Icon name={icon} />}
    {children}
  </span>
)
