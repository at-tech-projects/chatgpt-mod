import type { Page } from "@playwright/test"

/** Disables what makes two captures of the same state differ. */
const FREEZE_STYLE =
  "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important}"

// Two frames so that the frozen styles are painted.
const TWO_FRAMES =
  "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))"

export const freezePage = async (page: Page) => {
  await page.addStyleTag({ content: FREEZE_STYLE })
  await page.evaluate(TWO_FRAMES)
}
