import { expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect } from "effect"

import { openMenu } from "../../src/fidelity/scenes.ts"
import { selectProfile } from "../../src/profiles.ts"

test("the keyboard menu belongs to its trigger, closes on release and leaves an existing menu alone", async () => {
  GlobalRegistrator.register()
  try {
    const { profile } = selectProfile("26.1209.22210")
    document.body.innerHTML = `<nav><div data-sidebar-nav-list>
      <button data-sidebar-destination="builtin:skills"></button>
      <button id="more" aria-expanded="false" aria-haspopup="menu"></button>
    </div></nav>
    <div role="menu" id="unrelated"></div>
    <div id="target" role="menu" aria-labelledby="more" data-radix-menu-content data-state="open"></div>`
    const more = document.querySelector(profile.fidelity.menuTrigger)
    const menu = document.querySelector<HTMLElement>("#target")
    if (!(more instanceof HTMLElement) || !menu) throw new Error("Missing test controls")
    const keys: string[] = []
    more.addEventListener("keydown", (event) => {
      keys.push(event.key)
      more.setAttribute("aria-expanded", "true")
      more.setAttribute("aria-controls", menu.id)
    })
    menu.addEventListener("keydown", (event) => {
      keys.push(event.key)
    })
    const probe = () => Effect.runPromise(Effect.scoped(openMenu(document, profile)))
    expect((await probe()) === menu).toBe(true)
    expect(await probe()).toBeNull()
    expect(keys).toEqual(["ArrowDown", "Escape"])
  } finally {
    await GlobalRegistrator.unregister()
  }
})
