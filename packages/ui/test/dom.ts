import { afterAll, afterEach, beforeAll } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { cleanup } from "@testing-library/react"
import { userEvent } from "@testing-library/user-event"

/** Registers Happy DOM for the calling test file and cleans React trees between tests. */
export const useDom = () => {
  beforeAll(() => {
    GlobalRegistrator.register()
  })
  afterEach(() => {
    cleanup()
    document.body.replaceChildren()
  })
  afterAll(async () => {
    await GlobalRegistrator.unregister()
  })
}

export const user = () => userEvent.setup({ document })
