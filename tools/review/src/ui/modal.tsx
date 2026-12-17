import { X } from "lucide-react"
import { useEffect, useRef, type ReactNode } from "react"

export const Modal = ({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) => {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog className="manager" ref={ref} aria-label={title} onCancel={close}>
      <div className="row">
        <h2>{title}</h2>
        <button title="Fermer" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}
