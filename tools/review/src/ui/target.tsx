import { useLayoutEffect, useRef } from "react"

import type { Shot, Zone } from "../model.ts"

export const Target = ({ shot, zone }: { shot: Shot; zone: Zone }) => {
  const frame = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    frame.current?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [shot.id])
  const edge = zone.x < 0.01 || zone.y < 0.01 || zone.x + zone.w > 0.99 || zone.y + zone.h > 0.99
  const below = zone.y < 0.07 && zone.y + zone.h < 0.93
  const style = {
    outlineOffset: edge ? "-2px" : undefined,
    left: zone.x * 100 + "%",
    top: zone.y * 100 + "%",
    width: zone.w * 100 + "%",
    height: zone.h * 100 + "%",
  }
  return (
    <div className="spotlight" aria-hidden="true">
      <div className="focus-box" ref={frame} style={style}>
        <span
          style={{
            right: zone.x > 0.65 ? 0 : undefined,
            left: zone.x > 0.65 ? undefined : 0,
            top: below ? "calc(100% + 5px)" : undefined,
            bottom: below ? undefined : "calc(100% + 5px)",
            transform: !below && zone.y < 0.07 ? "translateY(calc(100% + 5px))" : undefined,
          }}
        >
          Cible · {shot.title.split(" · ")[0]}
        </span>
      </div>
    </div>
  )
}
