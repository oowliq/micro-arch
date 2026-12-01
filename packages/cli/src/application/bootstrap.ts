import { Command } from "commander";
import { ArchError } from "@micro-arch/core";

interface GlobalOptions {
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
  const parser = new Command("arch")
    .helpOption(false)
    .allowUnknownOption()
    .exitOverride()
    .configureOutput({ writeErr() {}, writeOut() {} })
    .option("--root <directory>")
    .option("--config <file>")
    .option("--mode <name>")
    .option("-h, --help")
    .option("-v, --version")
    .option("--debug")
    .option("--project");

  const seen = new Set<string>();
  for (const option of parser.options) {
    parser.on(`option:${option.name()}`, () => {
      if (seen.has(option.name())) {
        throw new ArchError(`Duplicate option --${option.name()}`);
      }
      seen.add(option.name());
    });
  }

  try {
    const { operands, unknown } = parser.parseOptions([...argv]);
    const remaining = [...operands, ...unknown];
    return {
      globals: parser.opts<GlobalOptions>(),
      command: remaining[0],
      args: remaining.slice(1),
    };
  } catch (cause) {
    if (cause instanceof ArchError) {
      throw cause;
    }
    throw new ArchError(
      cause instanceof Error ? cause.message : "Invalid global options",
      2,
      { cause },
    );
  }
}
