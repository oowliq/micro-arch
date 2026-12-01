import { commandLineError } from "./localization";
import { Command, Option } from "commander";
import {
  ChefError,
  type OptionDefinitions,
  type Options,
} from "@micro-chef/core";

/** Preserve exact Chef keys, including explicitly declared names beginning with no-. */
class ChefOption extends Option {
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

/** Adapt Chef's public option contract to Commander without exposing parser internals. */
export function createCommandParser(definitions: OptionDefinitions): Command {
  const command = new Command("chef")
    .helpOption(false)
    .allowExcessArguments(false)
    .exitOverride()
    .configureOutput({ writeErr() {}, writeOut() {} });

  for (const [name, definition] of Object.entries(definitions)) {
    const argument =
      definition.type === "boolean" ? " [true|false]" : " <значение>";
    const option = new ChefOption(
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
          throw new ChefError(`Ожидалось конечное число для --${name}`);
        }

        return number;
      }

      if (definition.type === "boolean") {
        if (value !== "true" && value !== "false") {
          throw new ChefError(`Ожидалось true или false для --${name}`);
        }

        return value === "true";
      }

      return value;
    });
    command.addOption(option);

    if (definition.type === "boolean" && !definitions[`no-${name}`]) {
      command.addOption(
        new ChefOption(`--no-${name}`, `Отключить ${name}`, name, true),
      );
    }
  }

  return command;
}

/** Commander permits repeated options; Chef deliberately rejects ambiguous invocations. */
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
      throw new ChefError(`Параметр указан повторно --${name}`);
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
    throw commandLineError(cause);
  }

  const options: Record<string, unknown> = {};
  const values = parser.opts<Record<string, unknown>>();

  for (const [name, definition] of Object.entries(definitions)) {
    // Negated boolean options introduce Commander defaults. Only Chef defaults are public.
    if (
      parser.getOptionValueSource(name) === "cli" ||
      definition.default !== undefined
    ) {
      options[name] = values[name];
    }
  }

  for (const [name, definition] of Object.entries(definitions)) {
    if (definition.required && options[name] === undefined) {
      throw new ChefError(`Не указан обязательный параметр --${name}`);
    }
  }

  return Object.freeze(options) as Options<Definitions>;
}
