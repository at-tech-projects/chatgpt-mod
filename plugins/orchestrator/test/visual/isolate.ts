// Hide unrelated SDK mounts without hiding portals opened later by the component.
export const isolate = (element: HTMLElement, width: number, center = true) => {
  for (let node = element; node.parentElement; node = node.parentElement) {
    if (node.style.display === "none") node.style.display = ""
    for (const sibling of Array.from(node.parentElement.children))
      if (sibling !== node && sibling instanceof HTMLElement) sibling.style.display = "none"
  }
  element.style.width = String(width) + "px"
  if (center) element.style.margin = "20px auto"
}
