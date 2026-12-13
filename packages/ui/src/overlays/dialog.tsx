import { type ReactNode, type SyntheticEvent, useEffect, useRef } from "react"

import { IconButton } from "../controls/button.tsx"
import { withVars } from "../internal/cx.ts"
import { useSafeId } from "../internal/state.ts"
import { UiStyles } from "../styles/index.tsx"

export interface DialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly title: ReactNode
  readonly description?: ReactNode | undefined
  readonly children?: ReactNode | undefined
  /** Actions at the bottom right (Buttons). */
  readonly footer?: ReactNode | undefined
  /** Width in pixels (default 450, sheets 380). */
  readonly width?: number | undefined
  /** Escape, the close button and a click on the backdrop close it (default true). */
  readonly dismissible?: boolean | undefined
  /**
   * Modal (default): the rest of the window is inert. Non-modal keeps the app usable next to it
   * (inspectors, previews); it then floats above the app without a backdrop.
   */
  readonly modal?: boolean | undefined
}

interface FrameProps extends DialogProps {
  readonly sheet?: "left" | "right" | undefined
}

/** Opens the native dialog (top layer when modal) and gives focus back when it closes. */
const useNativeDialog = (open: boolean, modal: boolean) => {
  const dialog = useRef<HTMLDialogElement>(null)
  const restore = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (open && !element.open) {
      const active = element.ownerDocument.activeElement
      restore.current = active instanceof HTMLElement ? active : null
      if (modal) element.showModal()
      else element.show()
    }
    if (!open && element.open) {
      element.close()
      restore.current?.focus()
    }
  }, [open, modal])
  return dialog
}

const DialogHeader = (props: {
  readonly id: string
  readonly title: ReactNode
  readonly description: ReactNode
  readonly onClose: (() => void) | undefined
}) => (
  <div className="cgm-dialog__header">
    <div className="cgm-dialog__titles">
      <h2 id={`${props.id}-title`} className="cgm-dialog__title">
        {props.title}
      </h2>
      {props.description === undefined ? null : (
        <p id={`${props.id}-description`} className="cgm-dialog__description">
          {props.description}
        </p>
      )}
    </div>
    {props.onClose === undefined ? null : (
      <IconButton icon="close" label="Close" tooltip={false} onClick={props.onClose} />
    )}
  </div>
)

const DialogFrame = ({ sheet, dismissible = true, modal = true, ...props }: FrameProps) => {
  const dialog = useNativeDialog(props.open, modal)
  const id = useSafeId("cgm-dialog")
  const dismiss = () => {
    if (dismissible) props.onOpenChange(false)
  }
  const cancel = (event: SyntheticEvent) => {
    event.preventDefault()
    dismiss()
  }
  return (
    <dialog
      ref={dialog}
      className="cgm-dialog"
      data-sheet={sheet}
      data-modal={modal ? undefined : "false"}
      aria-labelledby={`${id}-title`}
      aria-describedby={props.description === undefined ? undefined : `${id}-description`}
      style={withVars({ "--_d-width": props.width === undefined ? undefined : `${props.width}px` })}
      onCancel={cancel}
      onKeyDown={(event) => {
        if (event.key === "Escape") cancel(event)
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss()
      }}
    >
      <UiStyles />
      {props.open ? (
        <>
          <DialogHeader
            id={id}
            title={props.title}
            description={props.description}
            onClose={dismissible ? dismiss : undefined}
          />
          <div className="cgm-dialog__body">{props.children}</div>
          {props.footer === undefined ? null : (
            <div className="cgm-dialog__footer">{props.footer}</div>
          )}
        </>
      ) : null}
    </dialog>
  )
}

/** Modal dialog: the rest of the window is inert while it is open. */
export const Dialog = (props: DialogProps) => <DialogFrame {...props} />

export interface SheetProps extends DialogProps {
  readonly side?: "left" | "right" | undefined
}

/** Modal panel docked to a side of the window (details, inspectors, long forms). */
export const Sheet = ({ side = "right", ...props }: SheetProps) => (
  <DialogFrame {...props} sheet={side} />
)
