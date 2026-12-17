import { ArrowLeftRight, Hand, Maximize, MessageSquarePlus, Minus, Plus, Scan } from "lucide-react"

import type { Shot } from "../model.ts"
import { Mode } from "./isolation.tsx"
type Controls = {
  isolated: boolean
  change: () => void
  highlight: boolean
  highlighting: (value: boolean) => void
  pan: boolean
  hand: (v: boolean) => void
  zoom: number
  set: (v: number) => void
  step: (n: number) => void
  shot: Shot
  compare: boolean
  toggle: (v: boolean) => void
}
export const Toolbar = (props: Controls) => {
  const { shot, compare, toggle, set } = props
  return (
    <div className="tools">
      <Mode
        isolated={props.isolated}
        disabled={!shot.paired}
        change={() => {
          props.change()
          set(0)
        }}
      />
      {!props.isolated && <Switch {...props} />}
      <i />
      <Tools {...props} />
      <Zoom {...props} /> <i />
      <button
        className={compare ? "on" : ""}
        disabled={shot.previous === null}
        title={
          shot.previous === null
            ? "Disponible après une modification du rendu"
            : "Comparer les versions"
        }
        onClick={() => {
          toggle(!compare)
          set(0)
        }}
      >
        <ArrowLeftRight />
        Comparer
      </button>
    </div>
  )
}
const Zoom = ({ step, set, zoom }: Controls) => (
  <>
    {" "}
    <i />
    <button
      onClick={() => {
        step(-0.15)
      }}
      title="Réduire"
    >
      <Minus />
    </button>
    <button
      onClick={() => {
        set(1)
      }}
      title="Taille réelle"
    >
      {zoom ? Math.round(zoom * 100) + " %" : "Ajusté"}
    </button>
    <button
      onClick={() => {
        step(0.15)
      }}
      title="Agrandir"
    >
      <Plus />
    </button>
    <button
      title="Ajuster"
      onClick={() => {
        set(0)
      }}
    >
      <Maximize />
    </button>
  </>
)

const Switch = ({ highlight, highlighting, shot }: Controls) => (
  <button
    className="locate"
    aria-pressed={highlight && shot.bounds !== null}
    disabled={!shot.bounds}
    title={
      shot.bounds
        ? highlight
          ? "Masquer la cible"
          : "Afficher la cible"
        : "Aucune cible enregistrée pour cette capture"
    }
    onClick={() => {
      highlighting(!highlight)
    }}
  >
    <Scan />
    Cible
  </button>
)

const Tools = ({ pan, hand }: Controls) => (
  <>
    {" "}
    <button
      className={pan ? "" : "on"}
      onClick={() => {
        hand(false)
      }}
      title="Annoter"
    >
      <MessageSquarePlus />
      Annoter
    </button>
    <button
      className={pan ? "on" : ""}
      onClick={() => {
        hand(true)
      }}
      title="Déplacer"
    >
      <Hand />
    </button>
  </>
)
