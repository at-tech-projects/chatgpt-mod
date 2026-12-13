/** Common checks before a project can be granted a Git root (ADR 0030).
 * Paths are relative to .git. Each host checks file identities and HEAD itself.
 */
export const repositoryMetadata = {
  requiredDirectories: ["objects", "refs"],
  optionalDirectories: ["objects/info", "refs/heads", "worktrees"],
  forbiddenEntries: [
    "commondir",
    "gitdir",
    "config.worktree",
    "objects/info/alternates",
    "objects/info/http-alternates",
  ],
  acceptsConfig: (text: string) =>
    /^\s*\[core\]/imu.test(text) &&
    !/^\s*(?:\[\s*include(?:if)?\b|worktree\b|bare\b(?!\s*=\s*false\s*$))/imu.test(text),
} as const
