import type { ReactNode } from "react"

import { useSafeId } from "../internal/state.ts"
import { UiStyles } from "../styles/index.tsx"

export interface SettingsSectionProps {
  readonly title: ReactNode
  readonly description?: ReactNode | undefined
  /** SettingsRow elements. */
  readonly children: ReactNode
}

/** A titled group of settings rows, framed and separated like the Codex Settings page. */
export const SettingsSection = ({ title, description, children }: SettingsSectionProps) => {
  const id = useSafeId("cgm-settings")
  return (
    <section className="cgm-settings" aria-labelledby={id}>
      <UiStyles />
      <div className="cgm-settings__heading">
        <h3 id={id} className="cgm-settings__title">
          {title}
        </h3>
        {description === undefined ? null : (
          <p className="cgm-settings__description">{description}</p>
        )}
      </div>
      <div className="cgm-settings__group">{children}</div>
    </section>
  )
}

export interface SettingsRowProps {
  readonly label: ReactNode
  readonly description?: ReactNode | undefined
  /**
   * The control (Switch, Select, Button…). A function receives the ids of the label and the
   * description so the control can reference them (aria-labelledby / aria-describedby).
   */
  readonly control?:
    | ReactNode
    | ((ids: { readonly labelId: string; readonly descriptionId: string }) => ReactNode)
}

/** Label and description on the left, control on the right. */
export const SettingsRow = ({ label, description, control }: SettingsRowProps) => {
  const id = useSafeId("cgm-setting")
  const ids = { labelId: `${id}-label`, descriptionId: `${id}-description` }
  return (
    <div className="cgm-settings-row" role="group" aria-labelledby={ids.labelId}>
      <div className="cgm-settings-row__text">
        <div id={ids.labelId} className="cgm-settings-row__label">
          {label}
        </div>
        {description === undefined ? null : (
          <div id={ids.descriptionId} className="cgm-settings-row__description">
            {description}
          </div>
        )}
      </div>
      {control === undefined ? null : (
        <div className="cgm-settings-row__control">
          {typeof control === "function" ? control(ids) : control}
        </div>
      )}
    </div>
  )
}
