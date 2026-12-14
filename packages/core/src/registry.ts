import { ChefError } from "./errors";
import { globalFlags } from "./commands";
import { registerCommand, type RegisteredCommand } from "./command-registry";
import type { ExtensionPoint, Contributor } from "./extensions";
import type { Hook, HookName } from "./hooks";
import type { PluginAPI } from "./plugin-types";

export function createRegistry(
  reservedCommandOwners: ReadonlyMap<string, string> = new Map(),
  additionalReservedFlags: Iterable<string> = [],
) {
  let sealed = false;
  const reservedFlags = new Set([...globalFlags, ...additionalReservedFlags]);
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
      throw new ChefError("Регистрация плагинов уже завершена");
    }
  };

  async function apply<T, C>(
    point: ExtensionPoint<T, C>,
    value: T,
    context: C,
  ): Promise<T> {
    for (const contribution of contributions.get(point.id) ?? []) {
      try {
        value = (await contribution.run(value, context)) as T;
      } catch (cause) {
        const message = `Ошибка расширения ${point.id} (плагин ${contribution.owner})`;

        throw new ChefError(
          cause instanceof ChefError ? `${message}: ${cause.message}` : message,
          cause instanceof ChefError ? cause.exitCode : 1,
        );
      }
    }

    return value;
  }

  return {
    commands,
    hooks,

    api(owner: string): PluginAPI {
      return {
        commands: {
          register(definition) {
            ensureRegistrationOpen();
            registerCommand(
              commands,
              owner,
              definition,
              reservedCommandOwners,
              reservedFlags,
            );
          },
        },
        extensions: {
          async apply(point, value, context) {
            if (!sealed) {
              throw new ChefError(
                "Расширения можно выполнять только после завершения setup всех плагинов",
              );
            }

            return apply(point, value, context);
          },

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

    apply,
  };
}

export type Registry = ReturnType<typeof createRegistry>;
