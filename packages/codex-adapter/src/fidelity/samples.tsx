import {
  Button,
  type ButtonSize,
  INTENT_COLORS,
  type IntentColor,
  type IntentVariant,
  ListRow,
  Menu,
  MenuItem,
  SearchField,
  SectionHeader,
  Select,
  SettingsRow,
  Switch,
  Tooltip,
} from "@chatgpt-mod/ui"
import type { ReactElement } from "react"

import type { SampleName } from "./types.ts"

const noop = () => {
  // samples are never used
}

const OPTIONS = [{ value: "a", label: "Option" }] as const

/** Kit compositions mirroring app elements; they know nothing of the app (build independent). */
export const SAMPLES = {
  "settings-row": () => (
    <SettingsRow
      label="Label"
      description="Description"
      control={<Switch defaultChecked aria-label="Toggle" />}
    />
  ),
  switch: (checked = true) => <Switch defaultChecked={checked} aria-label="Toggle" />,
  select: () => <Select label="Select" defaultValue="a" options={OPTIONS} />,
  search: () => <SearchField value="" onChange={noop} placeholder="Search" label="Search" />,
  menu: () => (
    <Menu open trigger={<Button>Menu</Button>} label="Menu">
      <MenuItem icon="folder">Item</MenuItem>
      <MenuItem>Item</MenuItem>
    </Menu>
  ),
  "list-row": () => <ListRow label="Row" onClick={noop} />,
  "emphasized-row": () => <ListRow label="Row" onClick={noop} emphasis />,
  "section-header": () => <SectionHeader title="Section" />,
  tooltip: () => (
    <Tooltip content="Tooltip">
      <button type="button">Trigger</button>
    </Tooltip>
  ),
} as const satisfies Readonly<Record<SampleName, () => ReactElement>>

const VARIANTS: ReadonlyArray<IntentVariant> = ["solid", "soft", "outline", "ghost"]
const SIZES: ReadonlyArray<ButtonSize> = ["3xs", "2xs", "xs", "sm", "md", "lg", "xl", "2xl", "3xl"]

/** A button variant measured against the app's own Button; undefined = the component default. */
export interface ButtonSample {
  readonly id: string
  readonly color: IntentColor
  readonly variant: IntentVariant
  readonly size: ButtonSize
  readonly pill?: boolean
  readonly uniform?: boolean
}

const sample = (
  color: IntentColor,
  variant: IntentVariant,
  size: ButtonSize,
  shape: { readonly pill?: boolean; readonly uniform?: boolean } = {},
): ButtonSample => {
  const suffix = `${shape.uniform === true ? ".icon" : ""}${shape.pill === undefined ? "" : `.pill-${String(shape.pill)}`}`
  return { id: `button.${color}.${variant}.${size}${suffix}`, color, variant, size, ...shape }
}

/**
 * Every color × variant at the default size and shape, every size of the most common variant,
 * both explicit shapes, and the icon-only toolbar button.
 */
export const BUTTON_MATRIX: ReadonlyArray<ButtonSample> = [
  ...INTENT_COLORS.flatMap((color) => VARIANTS.map((variant) => sample(color, variant, "md"))),
  ...SIZES.filter((size) => size !== "md").map((size) => sample("secondary", "soft", size)),
  sample("secondary", "soft", "md", { pill: true }),
  sample("secondary", "soft", "md", { pill: false }),
  sample("secondary", "ghost", "md", { uniform: true, pill: true }),
]

/** Props shared by the kit and the app Button for a sample (the two APIs use the same names). */
export const buttonProps = (button: ButtonSample) => ({
  color: button.color,
  variant: button.variant,
  size: button.size,
  ...(button.pill === undefined ? {} : { pill: button.pill }),
  ...(button.uniform === true ? { uniform: true, iconSize: "sm" as const } : {}),
})

export const renderButton = (button: ButtonSample) =>
  button.uniform === true ? (
    <Button {...buttonProps(button)} icon="sidebar" aria-label="Icon" />
  ) : (
    <Button {...buttonProps(button)}>Label</Button>
  )
