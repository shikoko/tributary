// What the custom command tests share: a command, the values it fills in, and a repository to run it in.
import { type CommandRepository, type CommandValues, type CustomCommand } from "../lib/customCommands";

export const command = (more: Partial<CustomCommand> = {}): CustomCommand => ({
  id: "deploy",
  name: "Deploy to staging",
  kind: "run",
  program: "./tools/deploy.sh",
  args: ["staging", "{branch}"],
  places: ["branch", "palette"],
  repositories: [],
  quiet: false,
  direct: false,
  confirm: true,
  ...more,
});

export const values = (more: Partial<CommandValues> = {}): CommandValues => ({
  sha: "8257b84f00c1a2b3c4d5e6f708192a3b4c5d6e7f",
  branch: "feature/export",
  remote: "git@github.com:acme-studio/notebook.git",
  folder: "/work/notebook",
  repository: "notebook",
  asked: {},
  ...more,
});

export const notebook: CommandRepository = {
  path: "/work/notebook",
  headCommit: "8257b84f00c1a2b3c4d5e6f708192a3b4c5d6e7f",
  headBranch: "main",
  upstream: "origin/main",
  remotes: ["origin", "upstream"],
};
