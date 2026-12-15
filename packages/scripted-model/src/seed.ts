/** Files of a disposable Codex home wired to the scripted model. */
interface CodexHomeSeed {
  readonly "config.toml": string
  readonly "auth.json": string
}

const loopback = new Set(["127.0.0.1", "localhost", "[::1]"])
const tomlString = (value: string) => JSON.stringify(value)

/**
 * Contents of a fresh Codex home that sends the built-in OpenAI provider to `url`. `config.toml`
 * picks the model (`gpt-5.5` by default, which the built-in catalog lists), sets
 * `openai_base_url` and turns off the update check, analytics and feedback. `auth.json` holds the
 * test key `sk-local-test`. That key only goes to the loopback server, because an address off
 * loopback is refused with an error.
 */
export const codexHomeSeed = (url: string, options: { readonly model?: string } = {}) => {
  const target = new URL(url)
  if (target.protocol !== "http:" || !loopback.has(target.hostname))
    throw new Error(`The scripted model must listen on loopback, got ${url}`)
  const config = [
    `model = ${tomlString(options.model ?? "gpt-5.5")}`,
    `openai_base_url = ${tomlString(url)}`,
    "check_for_update_on_startup = false",
    "",
    "[analytics]",
    "enabled = false",
    "",
    "[feedback]",
    "enabled = false",
    "",
  ].join("\n")
  const seed: CodexHomeSeed = {
    "config.toml": config,
    "auth.json": JSON.stringify({ OPENAI_API_KEY: "sk-local-test" }),
  }
  return seed
}
