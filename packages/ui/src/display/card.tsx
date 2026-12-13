import type { ReactNode } from "react"

import { UiStyles } from "../styles/index.tsx"

export interface CardProps {
  readonly title?: ReactNode | undefined
  readonly description?: ReactNode | undefined
  /** Buttons at the top right. */
  readonly actions?: ReactNode | undefined
  readonly children?: ReactNode | undefined
  /** "elevated" (default) or "flat" (border only). */
  readonly variant?: "elevated" | "flat" | undefined
}

/** Bordered surface grouping related content. */
export const Card = ({ title, description, actions, children, variant }: CardProps) => (
  <section className="cgm-card" data-variant={variant}>
    <UiStyles />
    {title === undefined && actions === undefined ? null : (
      <div className="cgm-card__header">
        <div className="cgm-card__titles">
          {title === undefined ? null : <h3 className="cgm-card__title">{title}</h3>}
          {description === undefined ? null : (
            <p className="cgm-card__description">{description}</p>
          )}
        </div>
        {actions}
      </div>
    )}
    {children}
  </section>
)
