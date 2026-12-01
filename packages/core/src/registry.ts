import { ArchError } from "./errors.js";
import { registerCommand, type RegisteredCommand } from "./command-registry.js";
import type { ExtensionPoint, Contributor } from "./extensions.js";
import type { Hook, HookName } from "./hooks.js";
import type { PluginAPI } from "./plugin-types.js";

export function createRegistry() {
  let sealed = false;
  const commands = new Map<string, RegisteredCommand>();
  const contributions = new Map<
    string,
    Array<{ owner: string; run: Contributor<unknown, unknown> }>
  >();
  const hooks: Record<HookName, Hook[]> = {
    beforeCommand: [],
    afterCommand: [],
    onCommandError: [],
  };
  const ensureRegistrationOpen = () => {
    if (sealed) {
      throw new ArchError("Регистрация плагинов уже завершена");
    }
  };
  return {
    commands,
    hooks,
    api(owner: string): PluginAPI {
      return {
        commands: {
          register(definition) {
            ensureRegistrationOpen();
            registerCommand(commands, owner, definition);
          },
        },
        extensions: {
          contribute(point, run) {
            ensureRegistrationOpen();
            const list = contributions.get(point.id) ?? [];
            // Heterogeneous extension points share storage; registration retains their typed contract.
            list.push({ owner, run: run as Contributor<unknown, unknown> });
            contributions.set(point.id, list);
          },
        },
        hooks: {
          register(name, hook) {
            ensureRegistrationOpen();
            hooks[name].push(hook);
          },
        },
      };
    },
    seal() {
      sealed = true;
    },
    async apply<T, C>(
      point: ExtensionPoint<T, C>,
      value: T,
      context: C,
    ): Promise<T> {
      for (const item of contributions.get(point.id) ?? []) {
        try {
          value = (await item.run(value, context)) as T;
        } catch (cause) {
          throw new ArchError(
            `Ошибка расширения ${point.id} (плагин ${item.owner})`,
            1,
            { cause },
          );
        }
      }
      return value;
    },
  };
}
export type Registry = ReturnType<typeof createRegistry>;
