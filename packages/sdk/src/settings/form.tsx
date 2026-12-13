import { Effect } from "effect"
import type { ChangeEvent, CSSProperties } from "react"

import { Anchors } from "../surfaces/anchors.ts"
import { mount } from "../surfaces/slots.tsx"
import { type Setting, useSetting } from "./settings.ts"

/** Settings of any value type are listed together; each row decodes its own value. */
type AnySetting = Setting<unknown>

/** Rows of the Codex Settings page: no frame, a hairline between rows. */
const row = (last: boolean): CSSProperties => ({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 24,
  padding: "12px 0",
  borderBottom: last ? undefined : "1px solid var(--color-border, currentColor)",
  fontSize: "var(--text-sm, 13px)",
  lineHeight: "var(--text-sm--line-height, 18px)",
})
const label: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 4,
  minWidth: 0,
  fontWeight: "var(--font-weight-medium, 500)",
}
const hint: CSSProperties = {
  color: "var(--color-text-secondary)",
  fontWeight: "var(--font-weight-normal, 400)",
}
const field: CSSProperties = {
  font: "inherit",
  color: "inherit",
  background: "transparent",
  border: "1px solid var(--color-border, currentColor)",
  borderRadius: 8,
  padding: "4px 8px",
  minWidth: 160,
}

const track: CSSProperties = {
  position: "relative",
  width: 34,
  height: 20,
  padding: 0,
  border: 0,
  borderRadius: 999,
  cursor: "pointer",
  flexShrink: 0,
}
const knob: CSSProperties = {
  position: "absolute",
  top: 3,
  left: 3,
  width: 14,
  height: 14,
  borderRadius: 999,
  background: "var(--color-surface, Canvas)",
  transition: "transform 120ms ease",
}

interface ControlProps {
  readonly setting: AnySetting
  readonly id: string
  readonly describedBy: string | undefined
}

const SelectControl = ({ setting, id, describedBy }: ControlProps) => {
  const [value, setValue] = useSetting(setting)
  const options = setting.ui?.options ?? []
  const index = options.findIndex((option) => Object.is(option.value, value))
  return (
    <select
      id={id}
      aria-describedby={describedBy}
      style={field}
      value={String(index)}
      onChange={(event: ChangeEvent<HTMLSelectElement>) => {
        const chosen = options[Number(event.target.value)]
        if (chosen !== undefined) setValue(chosen.value)
      }}
    >
      {options.map((option, i) => (
        <option key={option.label} value={String(i)}>
          {option.label}
        </option>
      ))}
    </select>
  )
}

const SwitchControl = ({ setting, id, describedBy }: ControlProps) => {
  const [value, setValue] = useSetting(setting)
  const on = value === true
  return (
    <button
      id={id}
      aria-describedby={describedBy}
      type="button"
      role="switch"
      aria-checked={on}
      style={{ ...track, background: on ? "var(--color-text)" : "var(--color-border, GrayText)" }}
      onClick={() => {
        setValue(!on)
      }}
    >
      <span style={{ ...knob, transform: on ? "translateX(14px)" : "none" }} />
    </button>
  )
}

const FieldControl = ({ setting, id, describedBy }: ControlProps) => {
  const [value, setValue] = useSetting(setting)
  const numeric = typeof setting.fallback === "number"
  return (
    <input
      id={id}
      aria-describedby={describedBy}
      style={field}
      type={numeric ? "number" : "text"}
      value={typeof value === "string" || typeof value === "number" ? String(value) : ""}
      onChange={(event) => {
        setValue(numeric ? Number(event.target.value) : event.target.value)
      }}
    />
  )
}

/** Control chosen from the setting: options → select, boolean → switch, else a field. */
const Control = (props: ControlProps) => {
  if (props.setting.ui?.options !== undefined) return <SelectControl {...props} />
  if (typeof props.setting.fallback === "boolean") return <SwitchControl {...props} />
  return <FieldControl {...props} />
}

/** Generated form: one row per setting, labelled from its `ui` metadata, like Codex's rows. */
export const SettingsForm = ({ settings }: { readonly settings: ReadonlyArray<AnySetting> }) => (
  <div>
    {settings.map((setting, index) => {
      const id = `chatgpt-mod-setting-${setting.key}`
      const description = setting.ui?.description
      const describedBy = description === undefined ? undefined : `${id}-description`
      return (
        <div key={setting.key} style={row(index === settings.length - 1)}>
          <div style={label}>
            <label htmlFor={id}>{setting.ui?.label ?? setting.key}</label>
            {describedBy === undefined ? null : (
              <span id={describedBy} style={hint}>
                {description}
              </span>
            )}
          </div>
          <Control setting={setting} id={id} describedBy={describedBy} />
        </div>
      )
    })}
  </div>
)

/**
 * Gives the plugin a page in the Mods settings page, titled with its name, with one control per
 * setting (inject `Slots` and `Settings`).
 */
export const settingsSection = (settings: ReadonlyArray<AnySetting>) =>
  mount(Anchors.Settings.Section, () => <SettingsForm settings={settings} />).pipe(
    Effect.tap((result) =>
      result._tag === "Unsupported"
        ? Effect.logWarning(`[chatgpt-mod] ${result.reason}`)
        : Effect.void,
    ),
  )
