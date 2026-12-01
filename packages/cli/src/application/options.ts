import { Command, Option } from "commander";
import {
  ArchError,
  type OptionDefinitions,
  type Options,
} from "@micro-arch/core";

/** Preserve exact Arch keys, including explicitly declared names beginning with no-. */
class ArchOption extends Option {
  constructor(
    flags: string,
    description: string | undefined,
    private readonly key: string,
    negated = false,
  ) {
    super(flags, description);
    this.negate = negated;
  }

  override attributeName(): string {
    return this.key;
  }
}

/** Adapt Arch's public option contract to Commander without exposing parser internals. */
export function createCommandParser(definitions: OptionDefinitions): Command {
  const command = new Command("arch")
    .helpOption(false)
    .allowExcessArguments(false)
    .exitOverride()
    .configureOutput({ writeErr() {}, writeOut() {} });

  for (const [name, definition] of Object.entries(definitions)) {
    const argument = definition.type === "boolean" ? " [boolean]" : " <value>";
    const option = new ArchOption(
      `--${name}${argument}`,
      definition.description,
      name,
    );
    option.default(definition.default);
    option.makeOptionMandatory(definition.required ?? false);
    option.argParser((value: string) => {
      if (definition.type === "number") {
        const number = Number(value);
        if (!value.trim() || !Number.isFinite(number)) {
          throw new ArchError(`Invalid number --${name}`);
        }
        return number;
      }
      if (definition.type === "boolean") {
        if (value !== "true" && value !== "false") {
          throw new ArchError(`Invalid boolean --${name}`);
        }
        return value === "true";
      }
      return value;
    });
    command.addOption(option);
    if (definition.type === "boolean" && !definitions[`no-${name}`]) {
      command.addOption(
        new ArchOption(`--no-${name}`, `Disable ${name}`, name, true),
      );
    }
  }
  return command;
}

/** Commander permits repeated options; Arch deliberately rejects ambiguous invocations. */
function rejectDuplicateOptions(
  args: readonly string[],
  definitions: OptionDefinitions,
): void {
  const seen = new Set<string>();
  for (const argument of args) {
    if (!argument.startsWith("--")) {
      continue;
    }
    let name = argument.slice(2).split("=")[0] ?? "";
    if (name.startsWith("no-") && !definitions[name]) {
      name = name.slice(3);
    }
    if (seen.has(name)) {
      throw new ArchError(`Duplicate option --${name}`);
    }
    seen.add(name);
  }
}

export function parseCommandOptions<
  const Definitions extends OptionDefinitions,
>(args: readonly string[], definitions: Definitions): Options<Definitions> {
  rejectDuplicateOptions(args, definitions);
  const parser = createCommandParser(definitions);
  try {
    parser.parse([...args], { from: "user" });
  } catch (cause) {
    if (cause instanceof ArchError) {
      throw cause;
    }
    throw new ArchError(
      cause instanceof Error ? cause.message : "Invalid command options",
      2,
      { cause },
    );
  }

  const result: Record<string, unknown> = {};
  const values = parser.opts<Record<string, unknown>>();
  for (const [name, definition] of Object.entries(definitions)) {
    const option = parser.options.find(
      (candidate) => candidate.long === `--${name}`,
    );
    if (!option) {
      throw new ArchError(`Missing parser definition --${name}`);
    }
    const attribute = option.attributeName();
    // Negated boolean options introduce Commander defaults. Only Arch defaults are public.
    if (
      parser.getOptionValueSource(attribute) === "cli" ||
      definition.default !== undefined
    ) {
      result[name] = values[attribute];
    }
  }
  for (const [name, definition] of Object.entries(definitions)) {
    if (definition.required && result[name] === undefined) {
      throw new ArchError(`Required option --${name}`);
    }
  }
  return Object.freeze(result) as Options<Definitions>;
}
