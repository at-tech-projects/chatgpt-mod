/**
 * A chat started in this window keeps a client key in the sidebar ("client-new-thread:<uuid>")
 * after the server created its thread (seen live on 2026-12-11).
 */
export const CLIENT_THREAD = "client-new-thread:"

export const agentComposer = (doc: Document) => {
  const layouts = doc.querySelectorAll<HTMLElement>("[data-composer-layout]")
  const layout = layouts[0]
  if (layouts.length !== 1 || layout?.matches("main > [data-composer-layout]") !== true) return null
  const editors = doc.querySelectorAll<HTMLElement>("[data-codex-composer]")
  const editor = editors[0]
  if (
    editors.length !== 1 ||
    editor?.matches('[contenteditable="true"][data-codex-composer="true"]') !== true
  )
    return null
  if (editor.dataset["placeholderIsLabel"] !== undefined) return null
  return editor.closest("[data-composer-body]")?.parentElement === layout ? layout : null
}

/** Only the local, single-composer scene in test/fixtures/26-1201/codex.html has independent thread evidence. */
export const agentSurface = (doc: Document, chatId: string) => {
  const rows = doc.querySelectorAll<HTMLElement>('[data-app-action-sidebar-thread-active="true"]')
  if (rows.length !== 1 || rows[0]?.dataset["appActionSidebarThreadId"] !== `local:${chatId}`) {
    return null
  }
  const layout = agentComposer(doc)
  const main = layout?.parentElement
  if (!main || chatId.startsWith(CLIENT_THREAD)) return null
  const messages = main.querySelectorAll<HTMLElement>("[data-response-update-thread]")
  const matches = [...messages].every(
    (message) =>
      message.dataset["responseUpdateHost"] === "local" &&
      message.dataset["responseUpdateThread"] === chatId &&
      message.closest("[data-turn-key]")?.parentElement === main,
  )
  return messages.length > 0 && matches ? layout : null
}
