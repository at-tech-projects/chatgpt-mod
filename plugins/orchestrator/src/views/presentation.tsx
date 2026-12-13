import { Button, cssVar, Icon, SegmentedControl } from "@chatgpt-mod/ui"
import { type CSSProperties, useState } from "react"

import { canDelegate, type TicketProgress, type TicketState, type TrackingView } from "../board.ts"
import { executionBlock, type PanelProps } from "./model.ts"

export const border = "1px solid " + cssVar("border-strong")
export const muted = cssVar("text-secondary")
export const secondary = { color: muted, fontSize: cssVar("text-xs") }
export const heading = {
  margin: 0,
  fontSize: cssVar("text-base"),
  fontWeight: cssVar("font-weight-semibold"),
  letterSpacing: "-0.01em",
}
export const line = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 8,
} satisfies CSSProperties
export const between = { ...line, justifyContent: "space-between" }
export const stack = { display: "grid", gap: 12, gridTemplateColumns: "minmax(0, 1fr)" }
export const surface = {
  fontFamily: cssVar("font-sans"),
  fontSize: cssVar("text-sm"),
  lineHeight: cssVar("leading-sm"),
  color: cssVar("text"),
  minWidth: 0,
  overflowWrap: "anywhere",
  boxSizing: "border-box",
} satisfies CSSProperties
export const pane = {
  ...surface,
  height: "100%",
  overflow: "auto",
  overscrollBehavior: "contain",
} satisfies CSSProperties
export const truncate = {
  minWidth: 0,
  whiteSpace: "nowrap",
  textOverflow: "ellipsis",
  overflow: "hidden",
} satisfies CSSProperties

const Mark = ({ state }: { readonly state: TicketState }) => {
  if (state === "blocked") return <Icon name="lock" size={14} />
  if (state === "cancelled") return <Icon name="close" size={14} />
  if (state === "paused") return <Icon name="clock" size={14} />
  const active = state === "active"
  return (
    <span
      aria-hidden
      style={{
        display: "inline-block",
        flexShrink: 0,
        borderRadius: "50%",
        width: active ? 13 : 10,
        height: active ? 13 : 10,
        boxSizing: "border-box",
        background: active
          ? undefined
          : cssVar(state === "waiting" ? "caution-soft-text" : "text-tertiary"),
        border: active ? "1.5px solid " + cssVar("text-tertiary") : undefined,
        borderTopColor: active ? cssVar("text") : undefined,
      }}
    />
  )
}

export const StepIcon = ({ state }: { readonly state: TicketState }) => {
  const done = state === "done"
  if (!done && state !== "ready") return <Mark state={state} />
  return (
    <span
      style={{
        display: "grid",
        placeItems: "center",
        boxSizing: "border-box",
        width: 14,
        height: 14,
        borderRadius: "50%",
        border: done ? undefined : "1px solid " + cssVar("text-tertiary"),
        background: done ? cssVar("text-tertiary") : undefined,
        color: cssVar("surface"),
      }}
    >
      {done && <Icon name="check" size={11} />}
    </span>
  )
}

export const ErrorMessage = ({ error }: { readonly error: string }) =>
  error === "" ? null : (
    <div role="alert" style={{ ...line, color: cssVar("danger-soft-text") }}>
      <Icon name="error" size={15} />
      <span style={{ flex: 1 }}>{error}</span>
    </div>
  )

export const LoadMore = ({ board, view }: PanelProps) =>
  view.more ? (
    <Button variant="ghost" disabled={view.busy} onClick={board.loadMore}>
      Charger plus de tickets
    </Button>
  ) : null

export const QueueHelp = ({
  view,
  progress,
}: {
  readonly view: TrackingView
  readonly progress: TicketProgress
}) => {
  if (view.worktreesAvailable !== true || !canDelegate(view.protectedSession)) return null
  if (progress.state !== "ready" || !progress.steps.some((step) => step.attempt > 0)) return null
  return (
    <details style={secondary}>
      <summary style={{ cursor: "pointer" }}>Pourquoi cette attente ?</summary>
      <div style={{ marginTop: 4 }}>
        L’étape suivante nécessite une place libre. Si l’agent précédent détient encore la branche,
        il faut aussi attendre la libération de son worktree. La fin du tour ne confirme pas cette
        libération.
      </div>
    </details>
  )
}

const Capacity = ({
  value,
  change,
  disabled,
}: {
  readonly value: string
  readonly change: (value: string) => void
  readonly disabled: boolean
}) => (
  <div style={{ ...stack, gap: 6, marginBottom: 10 }}>
    <strong>Capacité de la nouvelle session</strong>
    <SegmentedControl
      block
      label="Capacité de la nouvelle session"
      value={value}
      onChange={change}
      options={["Codex", "12", "24", "48"].map((label) => ({
        value: label,
        label,
        "aria-label": label === "Codex" ? "Par défaut dans Codex" : label + " agents",
        disabled,
      }))}
    />
    <span>
      Les agents archivés peuvent encore compter. Le nombre de tâches simultanées reste celui du
      projet.
    </span>
  </div>
)

const GuardActions = ({ board, view }: PanelProps) => {
  const [capacity, setCapacity] = useState("Codex")
  const local = board.localGuard
  if (!local)
    return (
      <Button size="sm" disabled={view.busy} onClick={board.protect}>
        Session protégée distincte
      </Button>
    )
  return (
    <details style={secondary}>
      <summary style={{ cursor: "pointer" }}>Session distincte avec contrôle local</summary>
      <p>
        Le nouveau chat démarre en lecture seule. Un hook PowerShell local limite les outils du
        parent à la création d’agents. Les enfants peuvent écrire dans leurs worktrees autorisés.
      </p>
      <p>
        Le parent peut répondre en texte libre. Les autres clients et les outils hébergés restent
        hors de ce contrôle. Après redémarrage, vérifiez que le contrôle local est actif.
      </p>
      <Capacity value={capacity} change={setCapacity} disabled={view.busy} />
      <div style={{ ...line, flexWrap: "wrap" }}>
        <Button
          size="sm"
          disabled={view.busy}
          onClick={() => {
            local.create(capacity === "Codex" ? undefined : Number(capacity))
          }}
        >
          Créer la session encadrée
        </Button>
        <Button size="sm" disabled={view.busy} onClick={local.resume}>
          Reprendre la dernière session
        </Button>
      </div>
    </details>
  )
}

export const Status = ({ board, view }: PanelProps) => {
  const { protectedSession, error } = view
  const blocked = !canDelegate(protectedSession)
  const notice = executionBlock(view)
  const local = protectedSession?.status === "guarded"
  const needsAccess = !blocked && view.worktreesAvailable === false
  if (!local && !blocked && !needsAccess && error === "") return null
  return (
    <div style={{ ...stack, gap: 8, margin: "6px 4px 8px" }}>
      {local && (
        <details style={secondary}>
          <summary style={{ cursor: "pointer" }}>
            <span role="status">Contrôle local actif</span>
          </summary>
          <div style={{ marginTop: 4 }}>{protectedSession.reason}</div>
        </details>
      )}
      {blocked && (
        <div style={{ ...between, ...secondary }}>
          <div style={{ ...line, flex: "1 1 200px", flexWrap: "nowrap" }}>
            <Icon name="lock" size={15} />
            <div role="status">
              <strong>Exécution bloquée. </strong>
              <span>{notice}</span>
              <div>Vous pouvez préparer les tickets. Le chat d’origine reste inchangé.</div>
            </div>
          </div>
          <GuardActions board={board} view={view} />
        </div>
      )}
      {needsAccess && (
        <div style={secondary}>
          Au lancement, confirmez l’accès au dépôt pour que chaque agent travaille dans sa propre
          copie.
        </div>
      )}
      {error.trim() !== notice && <ErrorMessage error={error} />}
    </div>
  )
}
