/** Sanitized 26.1209 new-chat screen: DOM and React props read by the profile (2026-12-13). */
export const FOLDER = "C:\\Users\\arthur\\project"
export const fiber = (memoizedProps: object, parent: object | null = null) => ({
  memoizedProps,
  return: parent,
})
export const attach = <E extends Element>(element: E | null, value: object): E => {
  if (element === null) throw new Error("fixture changed")
  Object.assign(element, { __reactFiber$test: value })
  return element
}

/** The emitter of the app's composer controller: listeners keyed by event, emit on the prototype. */
export class Emitter {
  readonly listeners = new Map<string, Set<(payload: unknown) => unknown>>()
  addListener(event: string, listener: (payload: unknown) => unknown) {
    this.listeners.set(event, (this.listeners.get(event) ?? new Set()).add(listener))
  }
  emit(event: string, payload?: unknown) {
    let handled = false
    for (const listener of this.listeners.get(event) ?? []) handled = listener(payload) !== false
    return handled
  }
}

/** The 26.1209 new-chat composer (sanitized), with the React props the profile reads. */
export const newChatScreen = () => {
  const root = document.createElement("div")
  root.dataset["codexComposerRoot"] = ""
  root.dataset["composerPlacement"] = "home"
  root.innerHTML = `
    <div data-composer-rail data-composer-rail-placement="above">
      <div data-composer-utility-bar-scroll-area role="group"><div id="row">
        <button type="button" aria-label="Emplacement">Sur cet ordinateur</button>
        <div data-clear-selector-available><button type="button" data-composer-navigation-target="workspace-project">project</button><button type="button" data-clear-selector-button>x</button></div>
        <button type="button" id="more">…</button>
      </div></div>
    </div>
    <div data-composer-body>
      <div id="editor-host"><div contenteditable="true" data-codex-composer="true"><p>Retrouver mon brouillon</p></div></div>
      <div data-composer-trailing-controls="true">
        <button type="button" data-selected-reasoning-effort="high">model</button>
        <button type="button" data-dictation-button>dicter</button>
        <button type="button" id="send">Envoyer</button>
      </div>
    </div>`
  document.body.append(root)
  const query = (selector: string) => root.querySelector<HTMLElement>(selector)
  const emitter = new Emitter()
  const native = { submits: 0, clicks: 0 }
  emitter.addListener("submit", () => {
    native.submits++
  })
  attach(
    query('[data-composer-navigation-target="workspace-project"]'),
    fiber(
      {},
      fiber({ worktreeEnvironmentWorkspaceRoot: FOLDER, worktreeEnvironmentHostId: "local" }),
    ),
  )
  attach(
    query("[data-selected-reasoning-effort]"),
    fiber({}, fiber({ selectedLabelCandidate: { model: "gpt-test" } })),
  )
  attach(query("#editor-host"), fiber({ composerController: { eventEmitter: emitter } }))
  const send = attach(
    query("#send"),
    fiber({}, fiber({ supportsMorphing: true, onPreviewClick: () => null })),
  )
  send.addEventListener("click", () => {
    native.clicks++
  })
  const editor = query("[data-codex-composer]")
  const row = query("#row")
  if (editor === null || row === null) throw new Error("fixture changed")
  return { emitter, native, send, editor, row }
}
