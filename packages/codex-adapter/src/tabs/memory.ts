import { Option, Schema } from "effect"

const STORAGE_KEY = "chatgpt-mod:open-tabs"
const MAX_CHATS = 200

const Stored = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Array(Schema.String)))

/** Storage of the page, or undefined when the page denies it. */
export const pageStorage = (doc: Document): Storage | undefined => {
  try {
    return doc.defaultView?.localStorage
  } catch {
    return undefined
  }
}

/**
 * Plugin tabs open in each chat, kept in the copy's own storage (its separate profile): the app
 * is told not to save plugin tabs in the chat layouts it shares with the official app
 * (docs/adr/0023). On the first sight of a chat, its remembered tabs are reopened as soon as
 * their plugin registered them; a tab whose plugin is gone stays remembered.
 */
export const makeTabMemory = (storage: Storage | undefined) => {
  const read = () =>
    Option.getOrElse(
      Schema.decodeOption(Stored)(storage?.getItem(STORAGE_KEY) ?? "{}"),
      (): Readonly<Record<string, ReadonlyArray<string>>> => ({}),
    )
  const write = (chat: string, keys: ReadonlyArray<string>) => {
    const { [chat]: _previous, ...others } = read()
    const kept = Object.entries(others).slice(-(MAX_CHATS - 1))
    const next = Object.fromEntries(keys.length === 0 ? kept : [...kept, [chat, keys]])
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Storage full or denied: tabs are simply not reopened next time.
    }
  }
  const seen = new Set<string>()
  const pending = new Map<string, Set<string>>()
  /**
   * Records the plugin tabs `open` in `chat`; returns the remembered ones to reopen now (their
   * plugin registered them, `registered`).
   */
  const sync = (
    chat: string,
    open: ReadonlyArray<string>,
    registered: (key: string) => boolean,
  ): ReadonlyArray<string> => {
    if (!seen.has(chat)) {
      seen.add(chat)
      pending.set(chat, new Set((read()[chat] ?? []).filter((key) => !open.includes(key))))
    }
    const waiting = pending.get(chat) ?? new Set<string>()
    const reopen = [...waiting].filter(registered)
    for (const key of reopen) waiting.delete(key)
    write(chat, [...new Set([...open, ...reopen, ...waiting])])
    return reopen
  }
  return { sync }
}

export type TabMemory = ReturnType<typeof makeTabMemory>
