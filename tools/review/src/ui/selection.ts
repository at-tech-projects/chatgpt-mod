import { useEffect, useState } from "react"

import type { Shot } from "../model.ts"
import type { Journal } from "./journal.ts"
import { last, positionKey } from "./local.ts"
import { filters, subset, type Filters } from "./navigation.tsx"
function available(shots: Shot[], next: Filters, active: Shot) {
  const group = shots.filter((s) => s.plugin === next.plugin)
  const theme = group.some((s) => s.theme === next.theme)
    ? next.theme
    : (group[0]?.theme ?? "default")
  const variants = group.filter((s) => s.theme === theme)
  const current = variants.filter((s) => s.group === active.group)
  const candidates = theme !== active.theme && current.length > 0 ? current : variants
  const isolated = candidates.some((s) => s.isolated === next.isolated)
    ? next.isolated
    : !next.isolated
  return { ...next, theme, isolated }
}
function useFragment(j: Journal, update: (value: Filters) => void, select: (id: string) => void) {
  useEffect(() => {
    const follow = () => {
      const target = location.hash.slice(1)
      if (!j.shots.some((s) => s.id === target)) return
      update(filters(j.shots))
      select(target)
    }
    window.addEventListener("hashchange", follow)
    return () => {
      window.removeEventListener("hashchange", follow)
    }
  }, [j, update, select])
}
export function useSelection(j: Journal) {
  const [f, update] = useState(() => filters(j.shots))
  const [id, select] = useState(last())
  useFragment(j, update, select)
  const list = subset(j.shots, f, j)
  const fallback = j.shots.find((s) => s.id === id) ?? j.shots[0]
  if (!fallback) throw new Error("Aucune vue")
  const active = list.find((s) => s.group === fallback.group) ?? list[0] ?? fallback
  const go = (s: Shot) => {
    select(s.id)
  }
  const set = (next: Filters) => {
    const fresh = available(j.shots, next, active)
    const options = subset(j.shots, fresh, j)
    const match = options.find((s) => s.group === active.group) ?? options[0]
    if (match) go(match)
    update(fresh)
  }
  const move = (step: number) => {
    const n = list[(list.indexOf(active) + step + list.length) % list.length]
    if (n) go(n)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        (e.target instanceof HTMLElement && e.target.matches("input,textarea,select")) ||
        document.querySelector("dialog[open]")
      )
        return
      if (e.key === "ArrowLeft") move(-1)
      if (e.key === "ArrowRight") move(1)
    }
    window.addEventListener("keydown", key)
    return () => {
      window.removeEventListener("keydown", key)
    }
  })
  useEffect(() => {
    const session = j.snapshot().session.id
    history.replaceState(null, "", "/?session=" + session + "#" + active.id)
    localStorage.setItem(positionKey(session), active.id)
    document.querySelector("nav [aria-current=true]")?.scrollIntoView({ block: "nearest" })
  }, [active.id, j])
  return { j, f, set, go, list, active, move, update }
}
export type Selection = ReturnType<typeof useSelection>
