import { Command } from "commander";
import type { CommandDefinition } from "@micro-arch/core";
import { createCommandParser } from "./options.js";

function createHelpProgram(): Command {
  return new Command("arch")
    .description("Micro Arch — modular tooling for microfrontends")
    .option("--root <directory>", "Project root")
    .option("--config <file>", "Configuration file relative to root")
    .option("--mode <name>", "Environment mode")
    .option("--debug", "Show error details")
    .option("--project", "Load project plugins for help")
    .option("-v, --version", "Print version")
    .addHelpText(
      "after",
      "\nUse arch help --project for plugin commands (executes project config).\nConfig changes require restarting Arch.",
    );
}

export function projectHelp(
  commands: Iterable<{ definition: CommandDefinition }>,
): string {
  const program = createHelpProgram();
  for (const definition of new Set(
    [...commands].map((command) => command.definition),
  )) {
    program.command(definition.name).description(definition.description);
  }
  return program.helpInformation();
}

export function commandHelp(definition: CommandDefinition): string {
  return createCommandParser(definition.options)
    .name(`arch ${definition.name}`)
    .description(definition.description)
    .addHelpText("after", "\nGlobal: --root --config --mode --help --debug")
    .helpInformation();
}

const program = createHelpProgram();
program.command("build").description("Build production assets");
program.command("dev").description("Start development server");
program.command("preview").description("Preview existing build");
export const globalHelp = program.helpInformation();
