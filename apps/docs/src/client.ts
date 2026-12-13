import { type Entry, search } from "./content/search.ts"

const doc = document.documentElement
const system = globalThis.matchMedia("(prefers-color-scheme: dark)")
const setTheme = (dark: boolean) => {
  doc.dataset["theme"] = dark ? "dark" : "light"
}

try {
  const saved = localStorage.getItem("docs-theme")
  setTheme(saved === null ? system.matches : saved === "dark")
} catch {
  setTheme(system.matches)
}

const isEntry = (entry: unknown): entry is Entry =>
  typeof entry === "object" &&
  entry !== null &&
  "href" in entry &&
  typeof entry.href === "string" &&
  /^\/[^/\\]/u.test(entry.href) &&
  "title" in entry &&
  typeof entry.title === "string" &&
  "section" in entry &&
  typeof entry.section === "string" &&
  "text" in entry &&
  typeof entry.text === "string"

const results = (list: HTMLElement, items: readonly Entry[]) => {
  list.replaceChildren()
  if (items.length === 0)
    list.textContent = "Aucun résultat. Essayez un nom de service ou de composant."
  for (const item of items) {
    const link = document.createElement("a")
    link.href = item.href
    link.textContent = item.title
    const label = document.createElement("small")
    label.textContent = item.section
    link.append(label)
    list.append(link)
  }
}

const arrows = (e: KeyboardEvent, list: HTMLElement) => {
  const links = [...list.querySelectorAll("a")]
  const current = links.findIndex((a) => a === document.activeElement)
  if (e.key === "Enter" && current === -1) links[0]?.click()
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
  e.preventDefault()
  const next = e.key === "ArrowDown" ? current + 1 : (current <= 0 ? links.length : current) - 1
  links[next % links.length]?.focus()
}

const setupSearch = () => {
  const modal = document.querySelector<HTMLDialogElement>("#search")
  const input = modal?.querySelector("input")
  const list = document.querySelector<HTMLElement>("#results")
  if (!modal || !input || !list) return
  let entries: Entry[] | undefined
  const filter = () => {
    if (entries !== undefined) results(list, search(entries, input.value))
  }
  const open = () => {
    modal.showModal()
    input.select()
    if (entries !== undefined) return
    list.textContent = "Chargement…"
    void fetch("/search.json")
      .then((response) => response.json())
      .then((data: unknown) => {
        entries = Array.isArray(data) ? data.filter(isEntry) : []
        filter()
        return entries
      })
      .catch(() => {
        list.textContent = "Index indisponible. Rouvrez la recherche pour réessayer."
      })
  }
  input.addEventListener("input", filter)
  list.addEventListener("click", () => {
    modal.close()
  })
  modal.addEventListener("keydown", (event) => {
    arrows(event, list)
  })
  document.querySelector("#open")?.addEventListener("click", open)
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault()
      open()
    }
  })
}

const menu = () => {
  const button = document.querySelector("#toggle")
  const close = () => {
    delete doc.dataset["menu"]
    button?.setAttribute("aria-expanded", "false")
  }
  button?.addEventListener("click", () => {
    if (Object.hasOwn(doc.dataset, "menu")) close()
    else {
      doc.dataset["menu"] = ""
      button.setAttribute("aria-expanded", "true")
    }
  })
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close()
  })
  document.querySelector("#rail a[aria-current]")?.scrollIntoView({ block: "nearest" })
  document.querySelector("#theme")?.addEventListener("click", () => {
    setTheme(doc.dataset["theme"] !== "dark")
    try {
      localStorage.setItem("docs-theme", doc.dataset["theme"] ?? "light")
    } catch {
      /* Session only. */
    }
  })
}

const copy = (button: HTMLButtonElement) => {
  const label = button.querySelector("span")
  const code = button.closest(".sample")?.querySelector("code")
  if (!label || !code) return
  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(code.textContent)
      label.textContent = "Copié"
    } catch {
      label.textContent = "Copie indisponible"
    }
  }
  button.addEventListener("click", () => {
    void copyText()
  })
  button.addEventListener("blur", () => {
    label.textContent = "Copier"
  })
}

const outline = () => {
  const topics = [...document.querySelectorAll<HTMLAnchorElement>(".toc nav a")]
  const sections = topics.map((link) => ({
    link,
    heading: document.querySelector(`#${CSS.escape(decodeURIComponent(link.hash.slice(1)))}`),
  }))
  const mark = () => {
    const active = sections.findLast(
      (item) => (item.heading?.getBoundingClientRect().top ?? Infinity) < 140,
    )?.link
    for (const link of topics) link.classList.toggle("current", link === active)
  }
  document.addEventListener("scroll", mark, { passive: true })
  mark()
}

const expandDiagram = (button: HTMLButtonElement) => {
  const image = button.querySelector("img")
  if (!image) return
  const viewer = document.createElement("dialog")
  viewer.className = "diagram-viewer"
  viewer.setAttribute("aria-label", "Diagramme agrandi")
  const close = document.createElement("button")
  close.textContent = "Fermer"
  close.addEventListener("click", () => {
    viewer.close()
  })
  const zoom = document.createElement("button")
  zoom.textContent = "Agrandir"
  zoom.addEventListener("click", () => {
    zoom.textContent = viewer.classList.toggle("zoom") ? "Ajuster à la largeur" : "Agrandir"
  })
  const bar = document.createElement("div")
  bar.append(zoom, close)
  const scroll = document.createElement("div")
  scroll.tabIndex = 0
  scroll.append(image.cloneNode())
  viewer.append(bar, scroll)
  viewer.addEventListener(
    "close",
    () => {
      viewer.remove()
    },
    { once: true },
  )
  document.body.append(viewer)
  viewer.showModal()
  if (viewer.clientWidth < 680) zoom.click()
}

document.addEventListener("DOMContentLoaded", () => {
  for (const button of document.querySelectorAll<HTMLButtonElement>(".mermaid-figure .expand"))
    button.addEventListener("click", () => {
      expandDiagram(button)
    })
  setupSearch()
  menu()
  outline()
  for (const button of document.querySelectorAll<HTMLButtonElement>(".copy")) copy(button)
})
