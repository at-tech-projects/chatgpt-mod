import { shortcutKeys } from "../controls/shortcut.ts"
import { UiStyles } from "../styles/index.tsx"

export interface KbdProps {
  /** A shortcut such as "mod+shift+f", rendered with the platform's key names. */
  readonly keys: string
}

/** Keyboard keys, e.g. in menus and tooltips. */
export const Kbd = ({ keys }: KbdProps) => (
  <>
    <UiStyles />
    <span className="cgm-kbd-group" aria-label={shortcutKeys(keys).join("+")}>
      {shortcutKeys(keys).map((key) => (
        <kbd key={key} className="cgm-kbd" aria-hidden="true">
          {key}
        </kbd>
      ))}
    </span>
  </>
)

/** Plain-text form of a shortcut ("Ctrl+Shift+F"), for placeholders and labels. */
export const formatShortcut = (keys: string) => shortcutKeys(keys).join("+")
