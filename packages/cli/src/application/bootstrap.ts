import { commandLineError } from "./localization";
import { Command, Option } from "commander";
import { ChefError } from "@micro-chef/core";
import { chefTargets, type ChefTarget } from "../configuration/types";

interface GlobalOptions {
  target: ChefTarget;
  root?: string;
  config?: string;
  mode?: string;
  help?: boolean;
  version?: boolean;
  debug?: boolean;
  project?: boolean;
}

/** Parse only globals; project-specific options remain untouched until plugin setup. */
export function bootstrap(argv: readonly string[]) {
  const parser = new Command("chef")
    .helpOption(false)
    .allowUnknownOption()
    .exitOverride()
    .configureOutput({ writeErr() {}, writeOut() {} })
    .option("--root <directory>")
    .option("--config <file>")
    .option("--mode <name>")
    .addOption(
      new Option("--target <name>").choices(chefTargets).default("standalone"),
    )
    .option("-h, --help")
    .option("-v, --version")
    .option("--debug")
    .option("--project");

  const seen = new Set<string>();

  for (const option of parser.options) {
    parser.on(`option:${option.name()}`, () => {
      if (seen.has(option.name())) {
        throw new ChefError(`Параметр указан повторно --${option.name()}`);
      }

      seen.add(option.name());
    });
  }

  try {
    const { operands, unknown } = parser.parseOptions([...argv]);
    const remaining = [...operands, ...unknown];

    if (remaining[0] === "create") {
      for (const name of ["config", "mode", "target", "project"]) {
        if (parser.getOptionValueSource(name) === "cli") {
          throw new ChefError(
            `Параметр --${name} не используется командой create`,
          );
        }
      }
    }

    return {
      globals: parser.opts<GlobalOptions>(),
      command: remaining[0],
      args: remaining.slice(1),
    };
  } catch (cause) {
    throw commandLineError(cause);
  }
}
