/**
 * Public UI kit for plugins: React components that look native in Codex. Components only read
 * the kit's own CSS variables (`--cgm-*`); the core maps them onto the running Codex build
 * (docs/adr/0007), so plugins never depend on Codex class names or markup.
 */
export { Badge, type BadgeProps } from "./display/badge.tsx"
export {
  Button,
  type ButtonProps,
  type ButtonSize,
  IconButton,
  type IconButtonProps,
} from "./controls/button.tsx"
export { Card, type CardProps } from "./display/card.tsx"
export { Checkbox, type CheckboxProps } from "./controls/checkbox.tsx"
export { Dialog, type DialogProps, Sheet, type SheetProps } from "./overlays/dialog.tsx"
export { TextArea, type TextAreaProps, TextField, type TextFieldProps } from "./fields/field.tsx"
export { Icon, type IconGlyph, type IconProps } from "./display/icon.tsx"
export { type IconName, iconNames, icons } from "./display/icons.ts"
export {
  type KitDefaults,
  KitHost,
  type NativeButtonHost,
  type NativeButtonIsland,
  type NativeButtonProps,
} from "./internal/host.ts"
export type { Placement } from "./internal/popover.ts"
export { formatShortcut, Kbd, type KbdProps } from "./display/kbd.tsx"
export { ListRow, type ListRowProps } from "./display/list-row.tsx"
export { ContextMenu, type ContextMenuProps } from "./overlays/context-menu.tsx"
export {
  Menu,
  MenuItem,
  type MenuItemProps,
  MenuLabel,
  type MenuProps,
  MenuSeparator,
} from "./overlays/menu.tsx"
export { Popover, type PopoverProps } from "./overlays/popover.tsx"
export { SearchField, type SearchFieldProps } from "./fields/search-field.tsx"
export { SectionHeader, type SectionHeaderProps } from "./display/section-header.tsx"
export {
  type SegmentOption,
  SegmentedControl,
  type SegmentedControlProps,
} from "./controls/segmented-control.tsx"
export { Select, type SelectOption, type SelectProps } from "./fields/select.tsx"
export {
  SettingsRow,
  type SettingsRowProps,
  SettingsSection,
  type SettingsSectionProps,
} from "./display/settings.tsx"
export { shortcutKeys, useShortcut } from "./controls/shortcut.ts"
export { Spinner, type SpinnerProps } from "./display/spinner.tsx"
export { UI_STYLESHEET, UiStyles } from "./styles/index.tsx"
export { Switch, type SwitchProps } from "./controls/switch.tsx"
export { type TabItem, Tabs, type TabsProps } from "./controls/tabs.tsx"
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
export { toast, Toaster, type ToastOptions, type ToastTone } from "./overlays/toast.tsx"
export { Tooltip, type TooltipProps } from "./overlays/tooltip.tsx"
export { MarkdownEditor, type MarkdownEditorProps } from "./markdown/editor.tsx"
