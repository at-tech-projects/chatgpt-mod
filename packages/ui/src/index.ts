/**
 * Public UI kit for plugins: React components that look native in Codex. Components only read
 * the kit's own CSS variables (`--cgm-*`); the core maps them onto the running Codex build
 * (docs/adr/0007), so plugins never depend on Codex class names or markup.
 */
export { Badge, type BadgeProps } from "./badge.tsx"
export {
  Button,
  type ButtonProps,
  type ButtonSize,
  IconButton,
  type IconButtonProps,
} from "./button.tsx"
export { Card, type CardProps } from "./card.tsx"
export { Checkbox, type CheckboxProps } from "./checkbox.tsx"
export { Dialog, type DialogProps, Sheet, type SheetProps } from "./dialog.tsx"
export { TextArea, type TextAreaProps, TextField, type TextFieldProps } from "./field.tsx"
export { Icon, type IconGlyph, type IconProps } from "./icon.tsx"
export { type IconName, iconNames, icons } from "./icons.ts"
export {
  type KitDefaults,
  KitHost,
  type NativeButtonHost,
  type NativeButtonIsland,
  type NativeButtonProps,
} from "./internal/host.ts"
export type { Placement } from "./internal/popover.ts"
export { formatShortcut, Kbd, type KbdProps } from "./kbd.tsx"
export { ListRow, type ListRowProps } from "./list-row.tsx"
export { ContextMenu, type ContextMenuProps } from "./context-menu.tsx"
export {
  Menu,
  MenuItem,
  type MenuItemProps,
  MenuLabel,
  type MenuProps,
  MenuSeparator,
} from "./menu.tsx"
export { Popover, type PopoverProps } from "./popover.tsx"
export { SearchField, type SearchFieldProps } from "./search-field.tsx"
export { SectionHeader, type SectionHeaderProps } from "./section-header.tsx"
export {
  type SegmentOption,
  SegmentedControl,
  type SegmentedControlProps,
} from "./segmented-control.tsx"
export { Select, type SelectOption, type SelectProps } from "./select.tsx"
export {
  SettingsRow,
  type SettingsRowProps,
  SettingsSection,
  type SettingsSectionProps,
} from "./settings.tsx"
export { shortcutKeys, useShortcut } from "./shortcut.ts"
export { Spinner, type SpinnerProps } from "./spinner.tsx"
export { UI_STYLESHEET, UiStyles } from "./styles/index.tsx"
export { Switch, type SwitchProps } from "./switch.tsx"
export { type TabItem, Tabs, type TabsProps } from "./tabs.tsx"
export {
  INTENT_COLORS,
  INTENT_PARTS,
  type IntentColor,
  type IntentVariant,
} from "./theme/intents.ts"
export {
  cssVar,
  defaultThemeCss,
  type TokenName,
  tokenDefault,
  tokenNames,
  tokenProperty,
  tokens,
} from "./theme/tokens.ts"
export { toast, Toaster, type ToastOptions, type ToastTone } from "./toast.tsx"
export { Tooltip, type TooltipProps } from "./tooltip.tsx"
