/** Classify a plugin workspace from its group folder, its name and its optional bundled flag. */
export const distribution = (group: string, name: string, bundled?: boolean) => ({
  example: group === "plugins/examples" || (group === "apps" && name === "preview"),
  bundled: group !== "plugins" || bundled === true,
})
