/** Fichiers d'un dossier Codex jetable relié au modèle scripté. */
interface CodexHomeSeed {
  readonly "config.toml": string
  readonly "auth.json": string
}

const loopback = new Set(["127.0.0.1", "localhost", "[::1]"])
const tomlString = (value: string) => JSON.stringify(value)

/**
 * Contenu d'un dossier Codex neuf qui envoie le fournisseur OpenAI intégré vers `url`.
 * `config.toml` choisit le modèle (`gpt-5.5` par défaut, présent dans le catalogue intégré),
 * fixe `openai_base_url` et coupe la recherche de mise à jour, l'analytique et les retours.
 * `auth.json` contient la clé de test `sk-local-test`. Cette clé ne part que vers le serveur de la
 * boucle locale, car une adresse hors de la boucle locale est refusée avec une erreur.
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
