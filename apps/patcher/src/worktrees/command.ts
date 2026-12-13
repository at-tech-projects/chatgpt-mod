import { Console, Effect } from "effect"
import { Argument, Command } from "effect/cli"

import { changeProject, listProjects } from "./projects.ts"

const print = (value: unknown) => Console.log(JSON.stringify(value, null, 2))

const projectId = Argument.String("project-id")
const list = () => listProjects.pipe(Effect.flatMap(print))

export const worktreesCommand = Command.make("worktrees", {}, list).pipe(
  Command.withDescription("List or manage authorized local Git roots for agent worktrees"),
  Command.withSubcommands([
    Command.make("list", {}, list).pipe(Command.withDescription("List authorized project roots")),
    Command.make("allow", { projectId, root: Argument.String("absolute-root") }, (args) =>
      changeProject(args.projectId, args.root).pipe(Effect.flatMap(print)),
    ).pipe(Command.withDescription("Authorize a local Git repository for a project")),
    Command.make("revoke", { projectId }, (args) =>
      changeProject(args.projectId).pipe(Effect.flatMap(print)),
    ).pipe(Command.withDescription("Revoke a project's authorization without deleting files")),
  ]),
)
