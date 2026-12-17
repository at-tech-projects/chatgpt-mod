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
export function useProbe(
  name: string,
  source: string,
  component: ComponentType<object>,
  props: object,
) {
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
  const child = createElement(component, props)
  if (outlet) return createPortal(child, outlet)
  return (
    <div ref={ref} style={{ display: "contents" }}>
      {child}
    </div>
  )
}

// The probe itself uses display: contents. Text children need their own layout range.
const visibleChild = (node: ChildNode): boolean => {
  if (node instanceof Element) {
    if (getComputedStyle(node).display === "contents")
      return [...node.childNodes].some(visibleChild)
    if (!node.checkVisibility({ visibilityProperty: true })) return false
    const box = node.getBoundingClientRect()
    return box.width > 0 && box.height > 0
  }
  if (
    !(node instanceof Text) ||
    !node.parentElement ||
    getComputedStyle(node.parentElement).visibility !== "visible"
  )
    return false
  const range = document.createRange()
  range.selectNodeContents(node)
  const box = range.getBoundingClientRect()
  return box.width > 0 && box.height > 0
}

const choose = (target: Element) => {
  const candidates = [...instances]
  const visible = candidates.filter((i) => [...i.host.childNodes].some(visibleChild))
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
