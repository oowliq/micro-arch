import { ArchError } from "./errors.js";
import {
  globalFlags,
  type CommandDefinition,
  type OptionDefinitions,
} from "./commands.js";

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
): void {
  const names = [command.name, ...(command.aliases ?? [])];
  for (const name of names) {
    if (
      !/^[a-z][a-z0-9:-]*$/.test(name) ||
      ["help", "version"].includes(name)
    ) {
      throw new ArchError(`Invalid command ${name} (${owner})`);
    }
    if (
      ["build", "dev", "preview"].includes(name) &&
      owner !== "arch:rsbuild"
    ) {
      throw new ArchError(`Reserved command ${name} (${owner})`);
    }
    const previous = commands.get(name);
    if (previous) {
      throw new ArchError(
        `Command ${name} conflicts: ${previous.owner} and ${owner}`,
      );
    }
  }
  if (new Set(names).size !== names.length) {
    throw new ArchError(`Duplicate alias (${owner})`);
  }
  for (const [name, option] of Object.entries(command.options)) {
    if (globalFlags.has(name) || !/^[a-z][a-z0-9-]*$/.test(name)) {
      throw new ArchError(`Reserved/invalid option ${name} (${owner})`);
    }
    if (
      !["boolean", "string", "number"].includes(option.type) ||
      (option.default !== undefined && typeof option.default !== option.type)
    ) {
      throw new ArchError(`Invalid option ${name} (${owner})`);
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
