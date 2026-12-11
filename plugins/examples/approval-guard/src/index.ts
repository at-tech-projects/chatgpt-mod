import {
  Approval,
  Approvals,
  defineSetting,
  definePlugin,
  onApproval,
  readSetting,
  Settings,
  settingsSection,
  Slots,
} from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

/**
 * Approvals: read-only commands from an allow list are approved once, commands containing a
 * denied fragment are refused, everything else is left to Codex's own approval card.
 */
const Allowed = defineSetting(
  "allowed",
  Schema.String,
  "echo, dir, ls, pwd, git status, git log, git diff, Get-ChildItem, Get-Location",
  {
    label: "Commandes approuvées",
    description: "Débuts de commande approuvés une fois, sans opérateur de shell (virgules).",
  },
)
const Denied = defineSetting("denied", Schema.String, "rm -rf, Remove-Item, del /s, format ", {
  label: "Commandes refusées",
  description: "Toute commande qui contient un de ces fragments est refusée (virgules).",
})

const list = (text: string) =>
  text
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== "")

/** Chaining, redirections and substitutions make a command unsafe to approve blindly. */
const SHELL_OPERATORS = /[;&|<>`$(){}]/u

const judge = (command: string, allowed: string, denied: string) => {
  const line = command.trim().toLowerCase()
  if (list(denied).some((fragment) => line.includes(fragment))) {
    return Approval.deny("commande de la liste des refus")
  }
  const known = list(allowed).some((prefix) => line === prefix || line.startsWith(`${prefix} `))
  return known && !SHELL_OPERATORS.test(line)
    ? Approval.allow("commande de la liste des approbations")
    : Approval.ask()
}

export const plugin = definePlugin({
  id: "example-approval-guard",
  name: "Example: approval guard",
  inject: [Approvals, Settings, Slots],
  config: Schema.Struct({}),
  setup: () =>
    Effect.all([
      onApproval((request) =>
        request.kind === "command"
          ? Effect.map(
              Effect.all([readSetting(Allowed), readSetting(Denied)]),
              ([allowed, denied]) => judge(request.command, allowed, denied),
            )
          : Effect.succeed(Approval.ask()),
      ),
      settingsSection([Allowed, Denied]),
    ]),
})
