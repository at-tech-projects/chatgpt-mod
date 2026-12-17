import { createElement, useLayoutEffect, useRef, useState, type ComponentType } from "react"
import { createPortal, flushSync } from "react-dom"

type Instance = {
  name: string
  source: string
  host: HTMLElement
  mount: (node: HTMLElement) => void
}
const instances = new Set<Instance>()

// The fresh portal keeps React providers (including the simulator's services) but no host layout.
/** @public */
export const probe = (name: string, source: string, component: () => ComponentType<object>) => {
  function Probe(props: object) {
    const ref = useRef<HTMLDivElement>(null)
    const [outlet, mount] = useState<HTMLElement>()
    useLayoutEffect(() => {
      const host = ref.current
      if (!host) return
      const instance = { name, source, host, mount }
      instances.add(instance)
      return () => {
        instances.delete(instance)
      }
    }, [])
    const child = createElement(component(), props)
    if (outlet) return createPortal(child, outlet)
    return (
      <div ref={ref} style={{ display: "contents" }}>
        {child}
      </div>
    )
  }
  return Probe
}

const choose = (target: Element) => {
  const candidates = [...instances]
  const visible = candidates.filter((i) =>
    [...i.host.children].some((el) => el.getClientRects().length > 0),
  )
  return (
    candidates.find((i) => i.host.contains(target)) ??
    visible.find((i) => target.contains(i.host)) ??
    visible[0] ??
    candidates[0]
  )
}

const isolate = (target: Element) => {
  const instance = choose(target)
  if (!instance) throw new Error("Component was not mounted in the scene")
  const body = document.createElement("body")
  const outlet = document.createElement("section")
  outlet.setAttribute("aria-label", "Composant isolé · " + instance.name)
  outlet.style.cssText =
    "box-sizing:border-box;margin:24px auto;width:fit-content;max-width:calc(100% - 48px);min-width:0"
  const width = instance.host.firstElementChild?.getBoundingClientRect().width ?? 0
  if (width > 0 && instance.host.childElementCount === 1)
    outlet.style.width = Math.ceil(width) + "px"
  body.append(outlet)
  document.body.replaceWith(body)
  flushSync(() => {
    instance.mount(outlet)
  })
  return { name: instance.name, source: instance.source }
}
Object.assign(globalThis, { __isolateComponent: isolate })
