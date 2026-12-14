import { commandLineError } from "./localization";
import { Command, Option } from "commander";
import {
  ChefError,
  type OptionDefinitions,
  type Options,
} from "@micro-chef/core";

export function rejectRepeatedFlags(
  parser: Command,
  repeatable?: string,
): void {
  const seen = new Set<string>();
  for (const option of parser.options) {
    const name = option.name();
    // Generated --no-flag aliases write to the same key as --flag.
    const key = option.negate ? option.attributeName() : name;
    if (key === repeatable) {
      continue;
    }

    parser.on(`option:${name}`, () => {
      if (seen.has(key)) {
        throw new ChefError(`Параметр указан повторно --${key}`);
      }
      seen.add(key);
    });
  }
}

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

export function parseCommandOptions<
  const Definitions extends OptionDefinitions,
>(args: readonly string[], definitions: Definitions): Options<Definitions> {
  const parser = createCommandParser(definitions);
  rejectRepeatedFlags(parser);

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
