import { GALLERY_TAB_IDS } from "@chatgpt-mod/preview/gallery"

export interface Scenario {
  readonly name: string
  readonly tab: string
  readonly theme: "dark" | "light"
  /** Script run in the page before the capture (opening a menu…). */
  readonly action?: string
}

/** Every gallery tab in both themes, plus the open states of the floating layers. */
export const SCENARIOS: ReadonlyArray<Scenario> = [
  ...(["dark", "light"] as const).flatMap((theme) =>
    GALLERY_TAB_IDS.map((tab) => ({ name: `${tab}-${theme}`, tab, theme })),
  ),
  {
    name: "menu-open-dark",
    tab: "overlays",
    theme: "dark",
    action: 'document.querySelector("button[aria-haspopup=menu]").click()',
  },
  {
    name: "select-open-light",
    tab: "forms",
    theme: "light",
    action: 'document.querySelector("[role=combobox]").click()',
  },
  {
    name: "tooltip-dark",
    tab: "buttons",
    theme: "dark",
    action: 'document.querySelector(".cgm-button[data-uniform]").focus()',
  },
]
