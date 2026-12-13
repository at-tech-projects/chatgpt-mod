import { expect, test } from "bun:test"

import { MarkdownEditor } from "@chatgpt-mod/ui"
import { fireEvent, render, within } from "@testing-library/react"

import { useDom, user } from "../dom.ts"

useDom()

const editor = (initial = "") => {
  const changes: string[] = []
  const attachments: File[][] = []
  const field = (value: string, disabled: boolean, label = "Description") => (
    <MarkdownEditor
      label={label}
      value={value}
      disabled={disabled}
      onChange={(text) => {
        changes.push(text)
      }}
      onFiles={(files) => {
        attachments.push(Array.from(files))
      }}
    />
  )
  const view = render(field(initial, false))
  const input = (name = "Description") => view.getByRole("textbox", { name })
  return {
    changes,
    attachments,
    input,
    update: (value: string, disabled = false, label?: string) => {
      view.rerender(field(value, disabled, label))
    },
    paste: (data: Record<string, string>, files: File[] = []) => {
      const clipboardData = new DataTransfer()
      for (const [type, text] of Object.entries(data)) clipboardData.setData(type, text)
      for (const file of files) clipboardData.items.add(file)
      expect(fireEvent.paste(input(), { clipboardData })).toBe(false)
    },
  }
}

const roundTrip = (
  markdown: string,
  check: (document: HTMLElement) => void,
  type: "text/plain" | "text/markdown" = "text/markdown",
) => {
  const { input, paste, changes, update } = editor(markdown)
  const verify = () => {
    expect(input().querySelectorAll("img[src], img[srcset], source")).toHaveLength(0)
    check(input())
  }
  verify()
  update("")
  paste({ [type]: markdown })
  verify()
  // Force a fresh parse instead of echoing the value already held by the editor.
  update("")
  update(changes[0] ?? "")
  verify()
  expect(changes).toHaveLength(1)
  return changes[0]
}

test("initial Markdown renders as a labelled document and a task edit returns Markdown", async () => {
  const value = "## Release\n\n**Review** the [guide](https://example.org)\n\n- [ ] Publish"
  const { input, changes } = editor(value)
  const doc = within(input())
  expect(input().getAttribute("aria-multiline")).toBe("true")
  expect(doc.getByRole("heading", { level: 2 }).textContent).toBe("Release")
  expect(doc.getByText("Review").tagName).toBe("STRONG")
  expect(doc.getByRole("link", { name: "guide" }).getAttribute("href")).toBe("https://example.org")
  expect(changes).toEqual([])

  await user().click(doc.getByRole("checkbox", { checked: false }))
  expect(changes).toEqual([value.replace("[ ]", "[x]")])
})

test("pasting plain text converts Markdown directly and emits one Markdown value", () => {
  const { input, paste, changes } = editor()
  const markdown = "## Plan\n\n**Run** `check`\n\n- First\n- Second"
  paste({ "text/plain": markdown, "text/html": "<button>Ignore me</button>" })

  const doc = within(input())
  expect(doc.getByRole("heading", { level: 2 }).textContent).toBe("Plan")
  expect(doc.getByText("Run").tagName).toBe("STRONG")
  expect(doc.getByText("check").tagName).toBe("CODE")
  expect(doc.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["First", "Second"])
  expect(input().textContent).toBe("PlanRun checkFirstSecond")
  expect(changes).toEqual([markdown])
})

test("Markdown takes precedence and keeps literal HTML and remote images inert", () => {
  const { input, paste, changes } = editor()
  const image = "![Diagram](https://example.invalid/chart.png)"
  paste({
    "text/markdown": `**Note** <button>Keep</button> ${image}`,
    "text/plain": "Fallback",
    "text/html": "<button>Ignore me</button>",
  })

  expect(input().textContent).toBe("Note <button>Keep</button> Diagram")
  expect(input().querySelector("button, img[src], img[srcset], source")).toBeNull()
  expect(changes).toHaveLength(1)
  expect(changes[0]).toContain("**Note**")
  expect(changes[0]).toContain(image)
})

test("initial and replacement values display remote references without image sources", () => {
  const { input, update, changes } = editor("![Preview](https://example.invalid/preview.png)")
  expect(input().textContent).toBe("Preview")
  expect(input().querySelector("img[src], img[srcset], source")).toBeNull()

  const html = '<img src="https://example.invalid/raw.png">'
  update(html)
  expect(input().textContent).toBe(html)
  expect(input().querySelector("img[src], img[srcset], source")).toBeNull()
  expect(changes).toEqual([])
})

test.each(["a", "![a](https://example.invalid/a)"])(
  "pasting an image paragraph after %s preserves both paragraphs on reload",
  (first) => {
    const markdown = `${first}\n\n![b](https://example.invalid/b)`
    const result = roundTrip(markdown, (doc) => {
      expect(Array.from(doc.children, (child) => [child.tagName, child.textContent])).toEqual([
        ["P", "a"],
        ["P", "b"],
      ])
    })
    expect(result).toBe(markdown)
  },
)

test.each(["~~~\n<b>\n~~~", "  ~~~~html\r\n<b>\r\n  ~~~~~"])(
  "code fences preserve literal tags when pasted and reloaded (%s)",
  (markdown) => {
    const result = roundTrip(
      markdown,
      (doc) => {
        expect(doc.querySelector("pre code")?.textContent).toBe("<b>")
      },
      "text/plain",
    )
    expect(result).toContain("\n<b>\n")
  },
)

test.each([
  '<img src="https://example.invalid/raw.png">',
  '<span><img src="https://example.invalid/first"><img src="https://example.invalid/second"></span>',
  '<img\n src="https://example.invalid/raw.png">',
  '<a href="https://example.invalid">https://example.invalid</a>',
])("URLs inside literal HTML remain inert when pasted and reloaded (%s)", (html) => {
  const result = roundTrip(
    html,
    (doc) => {
      expect(doc.textContent).toBe(html)
      expect(doc.querySelectorAll("a, img")).toHaveLength(0)
    },
    "text/plain",
  )
  expect(result).toBe(html.replaceAll("<", "&lt;").replaceAll(">", "&gt;"))
})

test("literal tags after code leave explicit Markdown links intact", () => {
  const link = "[guide](https://example.org)"
  const html = '<img src="https://example.invalid/raw.png">'
  const markdown = `~~~~html\n~~~\n<b>\n~~~~\n\n${html} <b>${link}</b> \`<i>\``
  roundTrip(markdown, (doc) => {
    expect(doc.querySelector("pre code")?.textContent).toBe("~~~\n<b>")
    expect(doc.querySelector("p")?.textContent).toBe(`${html} <b>guide</b> <i>`)
    expect(within(doc).getByRole("link").getAttribute("href")).toBe("https://example.org")
  })
})

test("changing the label preserves the existing textbox and pending edit", () => {
  const { input, paste, changes, update } = editor()
  const original = input()
  paste({ "text/plain": "Draft" })
  update("", false, "Notes")
  expect(original.getAttribute("aria-label")).toBe("Notes")
  expect(input("Notes")).toBe(original)
  expect(original.textContent).toBe("Draft")
  expect(changes).toEqual(["Draft"])
})

test("HTML alone cannot insert elements or change the document", () => {
  const { input, paste, changes } = editor("Draft")
  paste({ "text/html": "<button>Ignored</button>" })
  expect(input().textContent).toBe("Draft")
  expect(input().querySelector("button")).toBeNull()
  expect(changes).toEqual([])
})

test("pasted files reach onFiles together in order instead of inserting clipboard text", () => {
  const { input, paste, attachments, changes } = editor("Draft")
  const image = new File(["image"], "capture.png", { type: "image/png" })
  const notes = new File(["notes"], "notes.txt", { type: "text/plain" })
  paste({ "text/plain": "capture.png", "text/markdown": "**Notes**" }, [image, notes])

  expect(attachments).toHaveLength(1)
  expect(attachments[0]).toHaveLength(2)
  expect(attachments[0]?.[0]).toBe(image)
  expect(attachments[0]?.[1]).toBe(notes)
  expect(input().textContent).toBe("Draft")
  expect(changes).toEqual([])
})

test("external Markdown replaces an edit and can be cleared without echoing onChange", () => {
  const { input, paste, update, changes } = editor()
  paste({ "text/plain": "**Draft**" })
  update("**Draft**")
  update("## Published")
  expect(within(input()).getByRole("heading", { level: 2 }).textContent).toBe("Published")
  expect(input().textContent).toBe("Published")
  update("")
  expect(input().textContent).toBe("")
  expect(changes).toEqual(["**Draft**"])
})

test("disabling blocks text and file pastes until editing resumes", () => {
  const { input, paste, update, changes, attachments } = editor("Draft")
  const file = new File(["notes"], "notes.txt")
  update("Draft", true)
  expect(input().getAttribute("contenteditable")).toBe("false")
  paste({ "text/plain": "**Ignored**" })
  paste({}, [file])
  expect(input().textContent).toBe("Draft")
  expect(changes).toEqual([])
  expect(attachments).toEqual([])

  update("")
  expect(input().getAttribute("contenteditable")).toBe("true")
  paste({}, [file])
  expect(attachments).toEqual([[file]])
  paste({ "text/plain": "**Ready**" })
  expect(changes).toEqual(["**Ready**"])
})
