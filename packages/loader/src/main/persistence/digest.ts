import { createHash } from "node:crypto"

/** JSON tuple encoding is part of the on-disk identity of tickets and worktree receipts. */
export const digest = (...parts: readonly string[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex")
