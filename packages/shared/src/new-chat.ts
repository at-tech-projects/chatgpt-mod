interface Draft<Submission> {
  readonly submission: Submission
  readonly clear: () => void
}

/** Owns one claim at a time, with at most one pending submission per claim. */
export const makeNewChatClaimState = <Submission>() => {
  type Handler = (submission: Submission) => Promise<boolean>
  interface Claim {
    readonly handle: Handler
    sending: boolean
  }
  let holder: Claim | null = null

  /** Returns the release for this claim, or null if another claim holds the composer. */
  const claim = (handle: Handler) => {
    if (holder !== null) return null
    const claimed: Claim = { handle, sending: false }
    holder = claimed
    return () => {
      if (holder === claimed) holder = null
    }
  }

  const submit = async (
    claimed: Claim,
    prepare: () => Draft<Submission> | null,
  ): Promise<boolean> => {
    try {
      const draft = prepare()
      if (draft === null || !(await claimed.handle(draft.submission))) return false
      if (holder === claimed) draft.clear()
      return true
    } catch {
      return false
    } finally {
      claimed.sending = false
    }
  }

  /** Returns null for native sending, otherwise whether this submission was accepted. */
  const send = (prepare: () => Draft<Submission> | null): Promise<boolean> | null => {
    if (holder === null) return null
    if (holder.sending) return Promise.resolve(false)
    holder.sending = true
    return submit(holder, prepare)
  }

  return { claim, send }
}
