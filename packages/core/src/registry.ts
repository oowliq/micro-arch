import { traceSkip, traceStep } from "./trace";
import type { Logger } from "./logger";
import { ChefError } from "./errors";
import { globalFlags } from "./commands";
import { registerCommand, type RegisteredCommand } from "./command-registry";
import type { ExtensionPoint, Contributor } from "./extensions";
import type { Hook, HookName } from "./hooks";
import type { PluginAPI } from "./plugin-types";

// Expose only diagnostics the plugin intended to publish, never arbitrary causes.
export function pluginError(message: string, cause: unknown): ChefError {
  if (cause instanceof ChefError) {
    return new ChefError(`${message}: ${cause.message}`, cause.exitCode);
  }
  return new ChefError(message, 1);
}

export function createRegistry(
  reservedCommandOwners: ReadonlyMap<string, string> = new Map(),
  additionalReservedFlags: Iterable<string> = [],
  getLogger?: () => Logger,
) {
  let sealed = false;
  const reservedFlags = new Set([...globalFlags, ...additionalReservedFlags]);
  const commands = new Map<string, RegisteredCommand>();
  const contributions = new Map<
    string,
    Array<{ owner: string; run: Contributor<unknown, unknown> }>
  >();
  const hooks: Record<HookName, Array<Hook & { stage: string }>> = {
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
    const logger = getLogger?.();
    const registered = contributions.get(point.id);
    if (!registered) {
      traceSkip(logger, point.id, "нет обработчиков");
      return value;
    }

    for (const contribution of registered) {
      try {
        value = (await traceStep(
          logger,
          `${point.id} · ${contribution.owner}`,
          () => contribution.run(value, context),
        )) as T;
      } catch (cause) {
        throw pluginError(
          `Ошибка расширения ${point.id} (плагин ${contribution.owner})`,
          cause,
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
            // The same function may be registered by multiple plugins.
            const run: Hook = (...args) => hook(...args);
            hooks[name].push(
              Object.assign(run, { stage: `${name} · ${owner}` }),
            );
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
