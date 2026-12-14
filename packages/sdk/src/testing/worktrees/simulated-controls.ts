import type { WorktreeFeature, WorktreeRequest } from "../../worktrees/worktrees.ts"
import { asRecord, changedPaths } from "./simulated-files.ts"
import { stableId } from "./simulated-history.ts"
import { type Copy, isDirty, type SimulatedShelve } from "./simulated-saves.ts"
import { allFeatures, type SimulatedAcquisition, type State } from "./simulated-state.ts"

const checkout = (owners: ReadonlyMap<string, Copy>, id: string) => {
  const tree = owners.get(id)
  if (!tree) throw new Error("Missing simulated checkout for " + id)
  return tree
}

const writableIn = (store: State, readOnly: ReadonlySet<string>) => (id: string) => {
  if (readOnly.has(id)) throw new Error("Read-only worktree turn")
  return checkout(store.owners, id)
}

const editControls = (store: State, readOnly: ReadonlySet<string>) => {
  const { owners, graph, currentHead, counter } = store
  const writable = writableIn(store, readOnly)
  const update = (id: string, change: (files: Map<string, string>, tree: Copy) => void) => {
    const tree = writable(id)
    const files = new Map(tree.files)
    change(files, tree)
    counter.change++
    owners.set(id, { ...tree, files, change: counter.change })
  }
  return {
    /** Leave an edit of `file.txt` in this agent's copy, or restore the head's files. */
    dirty: (id: string, value = true) => {
      update(id, (files, tree) => {
        if (value) {
          files.set("file.txt", "change " + String(counter.change + 1) + "\n")
          return
        }
        files.clear()
        for (const [path, text] of graph.files(currentHead(tree.branch))) files.set(path, text)
      })
    },
    /** Write a file in this agent's copy, as the agent would. */
    write: (id: string, path: string, content: string) => {
      update(id, (files) => {
        files.set(path, content)
      })
    },
    /** Remove a file from this agent's copy. */
    remove: (id: string, path: string) => {
      update(id, (files) => {
        files.delete(path)
      })
    },
  }
}

const readControls = (store: State, readOnly: ReadonlySet<string>) => {
  const { owners, graph, currentHead, heads } = store
  const writable = writableIn(store, readOnly)
  return {
    /** Files of this agent's copy, path → content. */
    files: (id: string) => asRecord(checkout(owners, id).files),
    /** Record the copy's files as a commit made by the agent itself. */
    commit: (id: string, revision: string) => {
      const tree = writable(id)
      graph.record(revision, currentHead(tree.branch), tree.files)
      heads.set(tree.branch, revision)
    },
    head: (id: string) => currentHead(checkout(owners, id).branch),
    active: () =>
      [...owners.values()].map((copy) => ({
        id: copy.id,
        branch: copy.branch,
        cwd: copy.cwd,
        base: copy.base,
        change: copy.change,
        dirty: isDirty(store, copy),
      })),
  }
}

const records = (store: State) => ({
  released: store.released as readonly string[],
  /** Every Acquire request with the bases it carried and the head chosen for a first checkout. */
  acquisitions: store.acquisitions as readonly SimulatedAcquisition[],
  /** Every Integrate request, accepted or not. */
  integrations: store.integrations as readonly Extract<WorktreeRequest, { _tag: "Integrate" }>[],
  /** Every Shelve request with the changes it saved. */
  shelves: store.shelves as readonly SimulatedShelve[],
  /** Every confirmed Checkpoint, with the agent that asked. */
  checkpoints: store.checkpoints as State["checkpoints"] extends (infer T)[] ? readonly T[] : never,
  /** Ignored files moved out of a copy, with the agent that asked. */
  parked: store.parked as State["parked"] extends (infer T)[] ? readonly T[] : never,
  /** Saved revisions removed by DropSaved. */
  dropped: store.dropped as readonly string[],
})

export const controlsFor = (store: State, readOnly: ReadonlySet<string>) => {
  const { graph, heads, features } = store
  return {
    ...records(store),
    /** Leave files ignored by Git in this agent's copy. Shelve, Release and Preflight refuse. */
    ignoredFiles: (id: string, value = true) => {
      if (value) store.ignored.add(id)
      else store.ignored.delete(id)
    },
    ...graph.controls,
    /** Answer InvalidRequest to bases, Integrate and every newer request, like an older host. */
    legacyHost: (value = true) => {
      graph.controls.legacyHost(value)
      features.clear()
      if (!value) for (const feature of allFeatures) features.add(feature)
    },
    /** Remove or restore announced capabilities. Their requests then answer InvalidRequest. */
    capabilities: (options: Partial<Record<WorktreeFeature, boolean>>) => {
      for (const feature of allFeatures) {
        if (options[feature] === true) features.add(feature)
        if (options[feature] === false) features.delete(feature)
      }
    },
    /** Apply the next request of this kind, then answer as if its reply were lost. */
    loseNextReply: (operation: WorktreeRequest["_tag"]) => {
      store.lost.add(operation)
    },
    /** Commit changes to these paths on the branch of a key, as another agent would. */
    divergeBranch: (key: string, paths: readonly string[]) => {
      const branch = [...heads.keys()].find((name) =>
        name.endsWith("," + JSON.stringify(key) + "]"),
      )
      if (branch === undefined) throw new Error("No simulated branch for " + key)
      const head = store.currentHead(branch)
      const files = new Map(graph.files(head))
      for (const path of paths) files.set(path, "diverged " + path + "\n")
      const revision = stableId("diverge", head, ...paths)
      graph.record(revision, head, files)
      heads.set(branch, revision)
      return revision
    },
    /** Paths changed between two simulated revisions. */
    changed: (from: string, to: string) => changedPaths(graph.files(from), graph.files(to)),
    ...editControls(store, readOnly),
    ...readControls(store, readOnly),
  }
}
