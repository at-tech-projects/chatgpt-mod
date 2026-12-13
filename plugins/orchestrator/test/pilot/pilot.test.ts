import { afterAll, afterEach, expect, test } from "bun:test"

import { GlobalRegistrator } from "@happy-dom/global-registrator"

import { checks, child, development, review, turn } from "../turns.ts"

// React detects input event support when its DOM renderer is imported.
GlobalRegistrator.register()
const { click, emit, fixture, required } = await import("../fixture.ts")
const { Anchors } = await import("@chatgpt-mod/sdk")
const { fakeStorage } = await import("@chatgpt-mod/sdk/testing")
const { act, within } = await import("@testing-library/react")
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

test("explicit child selection, spec correction, test and review loops on fresh revisions", async () => {
  const f = fixture()
  const a = await f.open()
  try {
    expect(within(a.view()).getByRole("listitem", { current: "step" }).textContent).toContain(
      "Spécification",
    )
    expect(a.button(/^Déléguer/u).hasAttribute("disabled")).toBe(true)
    await a.press("Importer l’objectif du chat")
    await a.delegate("writer")
    expect(f.last().text).toContain("Objectif A")
    await f.finish(a.core, "Proposition 1")
    await a.correct("Préciser le clavier")
    await a.delegate("writer")
    expect(f.last().text).toContain("Préciser le clavier")
    expect(f.last().text).toContain("Proposition 1")
    await f.finish(a.core, "Proposition 2")
    expect(a.view().textContent).toContain("Proposition 2")
    await a.press("Valider la spécification v2")
    expect(within(a.view()).getByRole("listitem", { current: "step" }).textContent).toContain(
      "Développement",
    )
    const candidate = async (revision: string, exitCode: number) => {
      await a.delegate("writer")
      expect(f.last().text).toContain("Proposition 2")
      if (revision === "bbbbbbb") expect(f.last().text).toContain("case 12")
      if (revision === "ccccccc") expect(f.last().text).toContain("focus")
      await f.finish(a.core, development(revision))
      await a.delegate("checker")
      expect(f.last().text).toContain(revision)
      await f.finish(a.core, "", checks(revision, exitCode))
    }
    await candidate("aaaaaaa", 1)
    await a.correct("Réparer le cas 12")
    await candidate("bbbbbbb", 0)
    await a.delegate("checker")
    expect(f.last().text).toContain("bbbbbbb")
    await f.finish(a.core, review("bbbbbbb", false))
    await a.correct("Conserver le focus")
    await candidate("ccccccc", 0)
    await a.delegate("checker")
    expect(f.last().text).toContain("ccccccc")
    await f.finish(a.core, review("ccccccc", true))
    expect(a.view().textContent).toContain("Terminé")
    expect(f.starts.map((item) => item.id)).toEqual([
      "writer",
      "writer",
      "writer",
      "checker",
      "writer",
      "checker",
      "checker",
      "writer",
      "checker",
      "checker",
    ])
    await a.press("Nouveau travail")
    a.edit("Objectif", "Nouvelle demande")
    await a.delegate("writer")
    expect(f.last().text).toContain("Nouvelle demande")
    expect(f.starts).toHaveLength(11)
  } finally {
    await a.close()
  }
})

test("a clarification follows the assigned turn and stale windows cannot steer a paused agent", async () => {
  const f = fixture()
  const a = await f.open()
  try {
    a.edit("Objectif", "Clarifier")
    await a.delegate("writer")
    const b = await f.open()
    try {
      a.edit("Précision pour writer", "Conserver le clavier")
      await a.press("Envoyer la précision")
      expect(a.view().textContent).toContain("Précision envoyée")
      expect(f.steering).toEqual([["writer", f.last().turn.id, "Conserver le clavier"]])
      await a.press("Pause")
      expect(within(a.view()).queryByText("Envoyer la précision")).toBeNull()
      b.edit("Précision pour writer", "Ne pas envoyer")
      await b.press("Envoyer la précision")
      expect(b.view().textContent).toContain("Journal modifié ailleurs")
      expect(f.steering).toHaveLength(1)
      expect(f.starts).toHaveLength(1)
    } finally {
      await b.close()
    }
  } finally {
    await a.close()
  }
})

test("switch A to B while paused, ignore unrelated turns, resume and confirm interruption", async () => {
  const f = fixture()
  const a = await f.open()
  try {
    a.edit("Objectif", "Local")
    await a.delegate("writer")
    await emit(a.core, "checker", { ...f.last().turn, status: "failed" })
    await emit(a.core, "writer", { ...turn("stale"), status: "failed" })
    expect(a.view().textContent).toContain("En attente du tour")
    await a.press("Pause")
    a.core.showChat("B")
    expect(a.core.surface.view()).toBeNull()
    await f.finish(a.core, "Contrat")
    await emit(a.core, "writer", f.last().turn)
    expect(a.core.surface.view()).toBeNull()
    await act(() => {
      a.core.showChat("A")
      return Promise.resolve()
    })
    expect(a.view().textContent).toContain("En pause")
    await a.press("Reprendre")
    await a.press("Valider la spécification v1")
    await a.delegate("writer")
    await a.press("Arrêter")
    expect(f.stops).toEqual([["writer", f.last().turn.id]])
    expect(a.view().textContent).toContain("Arrêt demandé")
    await f.finish(a.core, "", { status: "interrupted" })
    expect(a.view().textContent).toContain("Arrêté")
    await a.press("Classique")
    expect(a.core.surface.view()).toBeNull()
    expect(new Set(f.parents)).toEqual(new Set(["A"]))
    expect(f.starts.map((entry) => entry.id)).toEqual(["writer", "writer"])
  } finally {
    await a.close()
  }
})

test("two windows cannot claim the same revision and a remount reconciles the actual turn", async () => {
  const f = fixture()
  const a = await f.open()
  const other = await f.open()
  try {
    a.edit("Objectif", "Unique")
    other.edit("Objectif", "Concurrent")
    await a.delegate("writer")
    await other.delegate("checker")
    expect(other.view().textContent).toContain("Journal modifié ailleurs")
    expect(f.starts).toHaveLength(1)
    expect(f.last().id).toBe("writer")
  } finally {
    await a.close()
    await other.close()
  }
  await f.finish(a.core, "Proposition restaurée")
  const back = await f.open()
  try {
    expect(back.view().textContent).toContain("Proposition restaurée")
    expect(back.view().textContent).toContain("Unique")
    await back.press("Valider la spécification v1")
    expect(f.starts).toHaveLength(1)
  } finally {
    await back.close()
  }
})

const unloaded = (id: string) =>
  child(id, { status: { type: "notLoaded" }, canAcceptDirectInput: null })

test("reload only the selected stored child, then wait for a separate delegation", async () => {
  const f = fixture()
  f.options.agents = [unloaded("first"), unloaded("writer"), child("ready")]
  const a = await f.open()
  try {
    a.edit("Objectif", "Conserver le brouillon")
    await a.press("Actualiser")
    await a.choose("ready")
    expect(within(a.view()).queryByRole("button", { name: /Recharger/u })).toBeNull()
    await a.choose("writer.*à recharger")
    expect(within(a.view()).queryByRole("button", { name: /^Déléguer/u })).toBeNull()
    expect(f.resumes).toEqual([])
    await a.press("Recharger le sous-agent")
    expect(f.resumes).toEqual(["writer"])
    expect(f.starts).toEqual([])
    expect(within(a.view()).queryByRole("button", { name: /Recharger/u })).toBeNull()
    await a.press(/^Déléguer/u)
    expect(f.starts.map((request) => request.id)).toEqual(["writer"])
    expect(f.last().text).toContain("Conserver le brouillon")
  } finally {
    await a.close()
  }
})

test("a stale child cannot be reloaded and an uncertain resume is never retried", async () => {
  const f = fixture()
  f.options.agents = [unloaded("writer")]
  const a = await f.open()
  try {
    await a.choose("writer")
    f.options.agents = [{ ...unloaded("writer"), parentThreadId: "B" }]
    await a.press("Recharger le sous-agent")
    expect(a.view().textContent).toContain("conversation parente")
    expect(f.resumes).toEqual([])
    f.options.agents = [unloaded("writer")]
    f.options.lost = true
    await a.press("Actualiser")
    await a.press("Recharger le sous-agent")
    expect(a.view().textContent).toContain("Rechargement non confirmé")
    await a.press("Actualiser")
    expect(f.resumes).toEqual(["writer"])
    expect(f.starts).toEqual([])
  } finally {
    await a.close()
  }
})

test("a stale window cannot reload a child after another window delegates", async () => {
  const f = fixture()
  f.options.agents.push(unloaded("stored"))
  const a = await f.open()
  const b = await f.open()
  try {
    await a.choose("stored")
    b.edit("Objectif", "Autre fenêtre")
    await b.delegate("writer")
    await a.press("Recharger le sous-agent")
    expect(a.view().textContent).toContain("Journal modifié ailleurs")
    expect(f.resumes).toEqual([])
    expect(f.starts.map((request) => request.id)).toEqual(["writer"])
  } finally {
    await a.close()
    await b.close()
  }
})

test("no parent, unrelated session, busy or read-only child can receive a delegation", async () => {
  const f = fixture()
  f.options.agents = [
    child("A", { parentThreadId: null }),
    child("fork", { parentThreadId: null, forkedFromId: "A" }),
    child("other", { parentThreadId: "B" }),
    child("outside", { projectId: "unrelated" }),
    child("blocked", { canAcceptDirectInput: false }),
    { ...unloaded("temporary"), ephemeral: true },
    child("busy", { status: { type: "active", activeFlags: [] } }),
  ]
  const a = await f.open()
  try {
    expect(a.view().textContent).toContain("Aucun sous-agent disponible")
    expect(a.view().textContent).not.toContain("Recharger")
    expect(within(a.view()).queryByRole("combobox")).toBeNull()
    f.options.agents = [child("writer")]
    await a.press("Actualiser")
    a.edit("Objectif", "Local")
    await a.choose("writer")
    f.options.agents = []
    await a.press(/^Déléguer/u)
    expect(a.view().textContent).toContain("ne peut pas recevoir")
    expect(f.starts).toHaveLength(0)
  } finally {
    await a.close()
  }
})

test("a lost response remains unconfirmed after restart without another dispatch", async () => {
  const f = fixture()
  f.options.lost = true
  const a = await f.open()
  try {
    a.edit("Objectif", "Local")
    await a.delegate("writer")
    expect(a.view().textContent).toContain("non confirmé")
  } finally {
    await a.close()
  }
  const back = await f.open()
  try {
    await back.press("Actualiser")
    expect(back.view().textContent).toContain("non confirmé")
    expect(within(back.view()).queryByRole("combobox")).toBeNull()
    expect(f.starts).toHaveLength(1)
  } finally {
    await back.close()
  }
})

test("storage refusal prevents dispatch before any child or parent turn", async () => {
  const f = fixture(fakeStorage({ quotaBytes: 1 }))
  const a = await f.open()
  try {
    a.edit("Objectif", "Local")
    await a.delegate("writer")
    expect(a.view().textContent).toContain("QuotaExceeded")
    expect(f.starts).toHaveLength(0)
  } finally {
    await a.close()
  }
})

test("the author cannot certify the change and a claimed success needs matching command evidence", async () => {
  const f = fixture()
  const a = await f.open()
  try {
    a.edit("Objectif", "Local")
    await a.delegate("writer")
    await f.finish(a.core, "Proposition")
    await a.press("Valider la spécification v1")
    await a.delegate("writer")
    f.options.agents = [child("writer")]
    await f.finish(a.core, development("abc1234"))
    expect(within(a.view()).queryByRole("combobox")).toBeNull()
    f.options.agents.push(child("checker"))
    await a.press("Actualiser")
    await a.delegate("checker")
    await f.finish(
      a.core,
      JSON.stringify({ revision: "abc1234", command: "bun test", exitCode: 0, evidence: "ok" }),
    )
    expect(a.view().textContent).toContain("Commande réussie introuvable")
    await a.correct("Nouvelle version")
    await a.delegate("writer")
    await f.finish(a.core, development("def5678"))
    await a.delegate("checker")
    await f.finish(a.core, "", checks("abc1234", 0))
    expect(a.view().textContent).toContain("Tests sur une autre révision")
    expect(within(a.view()).queryByRole("combobox")).toBeNull()
  } finally {
    await a.close()
  }
})

test("a refusal before the reservation allows explicit reassignment only", async () => {
  const f = fixture()
  const a = await f.open()
  try {
    a.edit("Objectif", "Local")
    f.options.revoked = "writer"
    await a.delegate("writer")
    expect(a.view().textContent).toContain("Envoi refusé avant réservation")
    expect(f.starts).toHaveLength(0)
    await a.press("Réattribuer")
    await a.delegate("checker")
    expect(f.starts.map((entry) => entry.id)).toEqual(["checker"])
    await f.finish(a.core, "Nouvelle attribution")
    expect(a.view().textContent).toContain("Valider la spécification v2")
  } finally {
    await a.close()
  }
})

test("a review of a stale revision is rejected, and cancellation closes the correction form", async () => {
  const f = fixture()
  const a = await f.open()
  try {
    a.edit("Objectif", "Local")
    await a.delegate("writer")
    await f.finish(a.core, "Proposition")
    await a.press("Valider la spécification v1")
    await a.delegate("writer")
    await f.finish(a.core, development("abc1234"))
    await a.delegate("checker")
    await f.finish(a.core, "", checks("abc1234", 0))
    await a.delegate("checker")
    await f.finish(a.core, review("abc1235", true))
    expect(a.view().textContent).toContain("Revue sur une autre révision")
    await a.press("Arrêter")
    expect(within(a.view()).queryByRole("button", { name: /^Corriger/u })).toBeNull()
  } finally {
    await a.close()
  }
})

test("a child cannot become the coordinator", async () => {
  const f = fixture()
  const a = await f.open()
  try {
    a.core.showChat("writer")
    const bar = within(required(a.core.anchor(Anchors.Composer.Toolbar.id)))
    await click(bar.getByRole("button", { name: "Orchestrator" }))
    expect(a.core.surface.view()).toBeNull()
    expect(bar.getByRole("alert").textContent).toContain("parente")
    expect(f.starts).toHaveLength(0)
  } finally {
    await a.close()
  }
})
