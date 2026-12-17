import { captures, sources } from "./report.ts"

export const capture = async (dir: string, run: (pending: string) => Promise<number>) => {
  const pending = dir + "/pending-" + crypto.randomUUID() + ".json"
  const file = Bun.file(pending)
  let published = false
  try {
    if ((await run(pending)) !== 0)
      throw new Error("Component tests failed. Previous review preserved.")
    const rows = captures(await file.json(), sources(), new Date().toISOString())
    await Bun.write(dir + "/tests.json", file)
    published = true
    return rows
  } finally {
    await file.unlink().catch((error: unknown) => {
      // A failed runner may not have written a report. Keep the original failure.
      if (published) throw error
    })
  }
}
