import { ChefError } from "./errors";
import type { CommandDefinition, OptionDefinitions } from "./commands";

export interface RegisteredCommand {
  owner: string;
  definition: CommandDefinition;
}

/** Validate every name before publishing any aliases, so registration is atomic. */
export function registerCommand<
  const Definitions extends OptionDefinitions,
  Configuration,
>(
  commands: Map<string, RegisteredCommand>,
  owner: string,
  command: CommandDefinition<Definitions, Configuration>,
  reservedCommandOwners: ReadonlyMap<string, string>,
  reservedFlags: ReadonlySet<string>,
): void {
  const names = [command.name, ...(command.aliases ?? [])];

  for (const name of names) {
    if (
      !/^[a-z][a-z0-9:-]*$/.test(name) ||
      ["help", "version"].includes(name)
    ) {
      throw new ChefError(`Недопустимая команда ${name} (${owner})`);
    }

    const reservedOwner = reservedCommandOwners.get(name);

    if (reservedOwner !== undefined && owner !== reservedOwner) {
      throw new ChefError(`Зарезервированная команда ${name} (${owner})`);
    }

    const previous = commands.get(name);

    if (previous) {
      throw new ChefError(
        `Конфликт команды ${name}: плагины ${previous.owner} и ${owner}`,
      );
    }
  }

  if (new Set(names).size !== names.length) {
    throw new ChefError(`Повторяющийся псевдоним команды (${owner})`);
  }

  for (const [name, option] of Object.entries(command.options)) {
    if (reservedFlags.has(name) || !/^[a-z][a-z0-9-]*$/.test(name)) {
      throw new ChefError(
        `Зарезервированный или недопустимый параметр ${name} (${owner})`,
      );
    }

    if (
      !["boolean", "string", "number"].includes(option.type) ||
      (option.default !== undefined && typeof option.default !== option.type)
    ) {
      throw new ChefError(`Недопустимый параметр ${name} (${owner})`);
    }
  }

  const definition = Object.freeze({
    ...command,
    options: Object.freeze(
      Object.fromEntries(
        Object.entries(command.options).map(([name, option]) => [
          name,
          Object.freeze({ ...option }),
        ]),
      ),
    ),
  }) as unknown as CommandDefinition;

  for (const name of names) {
    commands.set(name, { owner, definition });
  }
}
