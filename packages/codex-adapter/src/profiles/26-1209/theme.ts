import type { ThemeProfile } from "../../theme/profile.ts"
import { codex26_1201Theme } from "../26-1201/theme.ts"

export const codex26_1209Theme: ThemeProfile = {
  // Missing-variable diagnostics still refer to the inherited token mapping.
  ...codex26_1201Theme,
  // Only the search input uses the sidebar text color. The tooltip has no ring.
  kitCss: `
.cgm-input.cgm-search { color: inherit; }
.cgm-search > .cgm-input__control { color: var(--cgm-text); }
.cgm-popover.cgm-tooltip { box-shadow: var(--cgm-shadow-tooltip); }
`,
}
