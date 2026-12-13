import { expect, mock, test } from "bun:test"

import { makeNewChatClaimState } from "@chatgpt-mod/shared"

test("a released claim cannot clear a new holder's draft or unlock its pending send", async () => {
  const state = makeNewChatClaimState<string>()
  const firstReply = Promise.withResolvers<boolean>()
  const secondReply = Promise.withResolvers<boolean>()
  const firstHandler = mock((_submission: string) => firstReply.promise)
  const secondHandler = mock((_submission: string) => secondReply.promise)
  let draft = "first draft"
  const prepare = mock(() => ({
    submission: draft,
    clear: () => {
      draft = ""
    },
  }))

  const releaseFirst = state.claim(firstHandler)
  expect(releaseFirst).not.toBeNull()
  expect(state.claim(secondHandler)).toBeNull()
  const first = state.send(prepare)
  expect(firstHandler).toHaveBeenCalledWith("first draft")
  const repeatedFirst = state.send(prepare)
  expect(firstHandler).toHaveBeenCalledTimes(1)
  expect(await repeatedFirst).toBe(false)

  releaseFirst?.()
  expect(state.send(prepare)).toBeNull()
  const releaseSecond = state.claim(secondHandler)
  expect(releaseSecond).not.toBeNull()
  releaseFirst?.()
  draft = "second draft"
  const second = state.send(prepare)
  expect(secondHandler).toHaveBeenCalledWith("second draft")

  firstReply.resolve(true)
  expect(await first).toBe(true)
  expect(draft).toBe("second draft")
  const repeatedSecond = state.send(prepare)
  expect(secondHandler).toHaveBeenCalledTimes(1)
  expect(prepare).toHaveBeenCalledTimes(2)
  expect(await repeatedSecond).toBe(false)

  secondReply.resolve(true)
  expect(await second).toBe(true)
  expect(draft).toBe("")
  releaseSecond?.()
  expect(state.send(prepare)).toBeNull()
})
