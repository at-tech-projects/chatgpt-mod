import type { ReactNode } from "react"

import { UiStyles } from "../styles/index.tsx"
import { Icon } from "./icon.tsx"

export interface SectionHeaderProps {
  readonly title: ReactNode
  /** Buttons on the right (IconButton size "2xs"…). */
  readonly actions?: ReactNode | undefined
  /** Makes the title a disclosure button controlling `controls` (id of the section body). */
  readonly expanded?: boolean | undefined
  readonly onExpandedChange?: ((expanded: boolean) => void) | undefined
  readonly controls?: string | undefined
}

/** Small tertiary heading of a list section ("Projets", "Récents"), optionally collapsible. */
export const SectionHeader = ({
  title,
  actions,
  expanded,
  onExpandedChange,
  controls,
}: SectionHeaderProps) => (
  <div className="cgm-section-header">
    <UiStyles />
    {expanded === undefined ? (
      <h3 className="cgm-section-header__title">{title}</h3>
    ) : (
      <button
        type="button"
        className="cgm-section-header__toggle"
        aria-expanded={expanded}
        aria-controls={controls}
        onClick={() => onExpandedChange?.(!expanded)}
      >
        <span className="cgm-section-header__title">{title}</span>
        <Icon name="chevron-down" />
      </button>
    )}
    {actions}
  </div>
)
