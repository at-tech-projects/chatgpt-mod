import { BunFileSystem } from "@effect/platform-bun"
import type { Browser, Page, TestInfo } from "@playwright/test"
import { Effect, FileSystem } from "effect"

import { runCommand } from "./patcher.ts"
import { outputDir, repositoryPath, slug } from "./platform.ts"

// One worker walks the selection. Keep the notes outside the disposable test output.
const batch = outputDir + "/reviews/" + new Date().toISOString().replaceAll(":", "-")
const report = batch + "/review.md"

const cli = async (...args: string[]) => {
  const result = await Effect.runPromise(
    runCommand(
      [Bun.argv[0] ?? "bun", "x", "--bun", "playwright", "cli", ...args],
      args.includes("--annotate") ? 3_600_000 : 30_000,
    ),
  )
  if (result.code !== 0 || result.timedOut)
    throw new Error(result.timedOut ? "Playwright CLI timed out" : result.stderr || result.stdout)
  return result.stdout.trim()
}

// Attach only to this worker's named pipe. Detaching leaves the test in charge of the browser.
export const collectFeedback = async (
  browser: Pick<Browser, "bind" | "unbind">,
  session: string,
  config: string,
  command: typeof cli = cli,
) => {
  await browser.bind(session)
  try {
    await command("attach", session, "--config=" + config)
    try {
      return await command("-s=" + session, "show", "--annotate")
    } finally {
      await command("-s=" + session, "detach")
    }
  } finally {
    await browser.unbind()
  }
}

/** Pause only a requested interactive review, on the page after the last render check. */
export const reviewComponent = async (page: Page, info: TestInfo) => {
  if (Bun.env["CHATGPT_MOD_REVIEW"] !== "1") return
  if (info.config.workers !== 1 || info.project.name !== "components")
    throw new Error("Component review requires --project=components --workers=1")
  const browser = page.context().browser()
  if (!browser) throw new Error("Missing browser for component review")
  const session = "review-" + crypto.randomUUID().slice(0, 12)
  const directory = batch + "/" + slug(info.title) + "-" + session
  const config = directory + "/cli.json"
  await Bun.write(config, JSON.stringify({ outputDir: directory }))
  await Bun.write(Bun.stdout, "Review " + info.title + " → " + report + "\n")
  const feedback = await collectFeedback(browser, session, config)
  const note = ["## " + info.title, repositoryPath(info.file), feedback, ""].join("\n\n")
  await Effect.runPromise(
    FileSystem.FileSystem.pipe(
      Effect.flatMap((fs) => fs.writeFileString(report, note, { flag: "a" })),
      // This Playwright callback owns the lifetime of the file write.
      // oxlint-disable-next-line effecttsgo/strict-effect-provide
      Effect.provide(BunFileSystem.layer),
    ),
  )
  await info.attach("Review", { body: note, contentType: "text/markdown" })
}
