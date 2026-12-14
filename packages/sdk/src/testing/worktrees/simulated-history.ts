import type { WorktreeReply, WorktreeRequest } from "../../worktrees/worktrees.ts"

type Integrate = Extract<WorktreeRequest, { _tag: "Integrate" }>
const conflict = { _tag: "Error", code: "Conflict" } as const
export const invalid = { _tag: "Error", code: "InvalidRequest" } as const

interface Graph {
  readonly parents: Map<string, readonly string[]>
  readonly main: { branch: string; head: string; dirty: boolean }
  readonly conflicting: Set<string>
  readonly flags: { legacy: boolean }
}

// A stable 40-digit identifier, so that two keys of one ticket share the same merge.
export const stableId = (...parts: readonly string[]) => {
  let hash = 0x81_1c_9d_c5
  let id = ""
  for (let round = 0; id.length < 40; round++) {
    for (const char of parts.join("+") + String(round)) {
      hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01_00_01_93) >>> 0
    }
    id += hash.toString(16).padStart(8, "0")
  }
  return id.slice(0, 40)
}

const contains = ({ parents }: Graph, revision: string, target: string) => {
  const stack = [target]
  const seen = new Set<string>()
  while (stack.length > 0) {
    const next = stack.pop()
    if (next === undefined || seen.has(next)) continue
    if (next === revision) return true
    seen.add(next)
    stack.push(...(parents.get(next) ?? []))
  }
  return false
}

const record = ({ parents }: Graph, revision: string, parent: string) => {
  if (!parents.has(revision)) parents.set(revision, [parent])
}

// Same rules as the host. Contained revisions are skipped and a single descendant is reused.
const baseFor = (graph: Graph, bases: readonly string[]): string | WorktreeReply => {
  let current = graph.main.head
  for (const revision of [...new Set(bases)].toSorted()) {
    if (!graph.parents.has(revision)) return invalid
    if (contains(graph, revision, current)) continue
    if (contains(graph, current, revision)) {
      current = revision
      continue
    }
    if (graph.conflicting.has(revision)) return conflict
    const merged = stableId(current, revision)
    graph.parents.set(merged, [current, revision])
    current = merged
  }
  return current
}

const integrate = (graph: Graph, branchHead: string | undefined, request: Integrate) => {
  const { main } = graph
  if (graph.flags.legacy) return invalid
  if (branchHead !== request.revision) return conflict
  if (main.dirty) return { _tag: "Error", code: "Dirty" } as const
  const done = { _tag: "Integrated", branch: main.branch } as const
  if (contains(graph, request.revision, main.head)) return { ...done, head: main.head }
  if (!contains(graph, main.head, request.revision)) return conflict
  main.head = request.revision
  return { ...done, head: main.head }
}

const controlsOf = (graph: Graph) => ({
  /** Parents of a simulated revision. A merge has two parents. */
  parents: (revision: string) => graph.parents.get(revision) ?? [],
  /** Branch and head checked out in the simulated main checkout. */
  main: () => ({ ...graph.main }),
  /** Leave local changes in the main checkout. Integration then answers Dirty. */
  editMain: (dirty = true) => {
    graph.main.dirty = dirty
  },
  /** Move the main checkout's branch, as a person would after a manual commit. */
  commitMain: (revision: string) => {
    record(graph, revision, graph.main.head)
    graph.main.head = revision
  },
  /** Merging this revision with a diverged base answers Conflict. */
  conflicting: (revision: string) => {
    graph.conflicting.add(revision)
  },
  /** Answer InvalidRequest to bases and Integrate, like a host older than this contract. */
  legacyHost: (value = true) => {
    graph.flags.legacy = value
  },
})

/** Simulated commit graph and main checkout. Merges are deterministic and never touch main. */
export const history = () => {
  const root = "0".repeat(40)
  const graph: Graph = {
    parents: new Map([[root, []]]),
    main: { branch: "main", head: root, dirty: false },
    conflicting: new Set(),
    flags: { legacy: false },
  }
  return {
    main: graph.main,
    flags: graph.flags,
    record: (revision: string, parent: string) => {
      record(graph, revision, parent)
    },
    baseFor: (bases: readonly string[]) => baseFor(graph, bases),
    integrate: (branchHead: string | undefined, request: Integrate): WorktreeReply =>
      integrate(graph, branchHead, request),
    controls: controlsOf(graph),
  }
}
