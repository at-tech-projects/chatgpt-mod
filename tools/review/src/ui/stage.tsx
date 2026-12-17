import { useRef, useState, type PointerEvent } from "react"

import { box, type Shot, type Note, type Zone } from "../model.ts"
import { Target } from "./target.tsx"
import { Toolbar } from "./toolbar.tsx"

type Props = {
  change: () => void
  shot: Shot
  notes: readonly Note[]
  add: (zone: Zone) => void
  focus: (id: string) => void
  selected: string
}
type Point = { x: number; y: number }
const clamp = (v: number) => Math.min(1, Math.max(0, v))
const point = (e: PointerEvent<HTMLDivElement>) => {
  const bounds = e.currentTarget.getBoundingClientRect()

  return {
    x: clamp((e.clientX - bounds.left) / bounds.width),
    y: clamp((e.clientY - bounds.top) / bounds.height),
  }
}
const style = (z: Zone) => ({
  left: z.x * 100 + "%",
  top: z.y * 100 + "%",
  width: z.w * 100 + "%",
  height: z.h * 100 + "%",
})
const Marks = ({ notes, focus, selected }: SheetProps) => (
  <>
    {notes.map(({ zone, id }, i) => {
      return (
        zone && (
          <button
            key={id}
            aria-label={"Repère " + String(i + 1)}
            style={style(zone)}
            className={"mark " + (id === selected ? "selected" : "")}
            onPointerDown={(e) => {
              e.stopPropagation()
            }}
            onClick={() => {
              focus(id)
            }}
          >
            <span>{i + 1}</span>
          </button>
        )
      )
    })}
  </>
)

type SheetProps = Props & {
  highlight: boolean
  zoom: number
  pan: boolean
  move: (x: number, y: number) => void
}
const Sheet = (props: SheetProps) => {
  const { shot, zoom, pan } = props
  const { width, height } = shot
  const start = useRef<Point | null>(null)
  const [draft, draw] = useState<Zone | null>(null)
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (pan || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current = point(e)
  }
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    draw(box(start.current, point(e)))
  }
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    const area = box(start.current, point(e))
    start.current = null
    draw(null)
    if (!pan)
      props.add(area.w * width < 4 || area.h * height < 4 ? { ...point(e), w: 0, h: 0 } : area)
  }
  return (
    <div
      className="sheet"
      style={{
        width: zoom ? width * zoom : "100%",
        maxWidth: zoom ? "none" : width,
        aspectRatio: width + "/" + height,
      }}
      onPointerDown={down}
      onPointerMove={drag}
      onPointerUp={up}
      onPointerCancel={() => {
        start.current = null
        draw(null)
      }}
    >
      <div className="picture">
        <img src={"/image/" + shot.hash} alt={shot.title} draggable={false} />
      </div>
      {props.highlight && shot.bounds && <Target shot={shot} zone={shot.bounds} />}
      <Marks {...props} />
      {draft && <div className="mark" style={style(draft)} />}
    </div>
  )
}
export const Stage = (props: Props) => {
  const { shot } = props
  const [highlight, highlighting] = useState(true)
  const [zoom, set] = useState(0)
  const [pan, hand] = useState(false)
  const [compare, toggle] = useState(false)
  const { isolated, width, height } = shot
  const container = useRef<HTMLDivElement>(null)
  const move = (x: number, y: number) => container.current?.scrollBy(x, y)
  const step = (delta: number) => {
    const fit =
      (container.current?.querySelector(".sheet")?.getBoundingClientRect().width ?? width) / width
    const scale = zoom || fit
    if (delta < 0 && scale <= 0.25) return
    set(Math.min(3, Math.max(0.25, scale + delta)))
  }
  return (
    <div className="workspace">
      <Toolbar
        isolated={isolated}
        change={props.change}
        {...{ highlight, highlighting, pan, hand, zoom, set, compare, toggle, step, shot }}
      />
      <div
        className={isolated ? "canvas isolated" : "canvas"}
        key={String(isolated)}
        ref={container}
      >
        <Sheets
          {...props}

          highlight={highlight && !isolated}
          zoom={zoom}
          pan={pan}
          move={move}
          compare={compare}
        />
      </div>
      <Hint pan={pan} width={width} height={height} />
    </div>
  )
}

const Hint = ({ pan, width, height }: { pan: boolean; width: number; height: number }) => (
  <footer>
    {pan ? "Glisse pour déplacer la capture" : "Clique pour poser un repère ou trace un rectangle."}
    <span>
      {Math.round(width)} × {Math.round(height)} px
    </span>
  </footer>
)

const Sheets = (props: SheetProps & { compare: boolean }) => {
  const { shot, compare, zoom } = props
  const [previousWidth, measure] = useState(shot.width)
  const column = (width: number) => (zoom ? width * zoom + "px" : "minmax(0," + width + "fr)")
  return (
    <div
      className={"sheets " + (compare ? "compare " : "") + (props.pan ? "pan" : "")}
      onPointerDown={(e) => {
        if (props.pan && e.button === 0) e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (props.pan && e.currentTarget.hasPointerCapture(e.pointerId))
          props.move(-e.movementX, -e.movementY)
      }}
      style={
        compare
          ? { gridTemplateColumns: column(previousWidth) + " " + column(shot.width) }
          : undefined
      }
    >
      {compare && (
        <div>
          <b>Avant</b>
          <img
            style={{ maxWidth: zoom ? "none" : previousWidth, margin: "auto" }}
            onLoad={(event) => {
              measure(event.currentTarget.naturalWidth)
            }}
            src={"/image/" + shot.previous}
            alt="Avant"
            draggable={false}
          />
        </div>
      )}
      <div>
        {compare && <b>Maintenant</b>}
        <Sheet {...props} />
      </div>
    </div>
  )
}
