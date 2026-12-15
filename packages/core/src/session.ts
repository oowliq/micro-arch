import { traceStep } from "./trace";
import { createResourceStack } from "./resources";
import { pluginError, type Registry } from "./registry";
import type { Logger } from "./logger";

export type { Logger } from "./logger";

export interface CommandContext<T = unknown> {
  readonly root: string;
  readonly configFile?: string;
  readonly command: string;
  readonly mode: string;
  readonly app: Readonly<{ scope: string; name: string }>;
  readonly config: Readonly<T>;
  readonly signal: AbortSignal;
  readonly logger: Logger;
  onDispose(callback: () => void | Promise<void>): void;
}

export type SessionInput<T> = Omit<CommandContext<T>, "onDispose"> & {
  registry: Registry;
};

export function createSession<T>(input: SessionInput<T>) {
  const resources = createResourceStack();
  const { registry, ...values } = input;
  const context: CommandContext<T> = Object.freeze({
    ...values,
    onDispose: resources.add,
  });
  const dispose = resources.dispose;

  return {
    context,
    dispose,

    async execute(handler: (ctx: CommandContext<T>) => Promise<void>) {
      let primaryError: unknown;
      let failed = false;
      let activeHook: string | undefined;

      try {
        context.signal.throwIfAborted();

        // Without before hooks the handler must start synchronously.
        for (const hook of registry.hooks.beforeCommand) {
          activeHook = hook.stage;
          await traceStep(context.logger, hook.stage, () => hook(context));
        }
        activeHook = undefined;

        context.signal.throwIfAborted();
        await handler(context);

        for (const hook of registry.hooks.afterCommand) {
          activeHook = hook.stage;
          await traceStep(context.logger, hook.stage, () => hook(context));
        }
      } catch (error) {
        failed = true;
        // Error hooks receive the original exception. Only the CLI gets a public diagnostic.
        primaryError = activeHook
          ? pluginError(`Ошибка обработчика ${activeHook}`, error)
          : error;

        for (const hook of registry.hooks.onCommandError) {
          try {
            await traceStep(context.logger, hook.stage, () =>
              hook(context, error),
            );
          } catch (cause) {
            context.logger.error(
              pluginError(`Ошибка обработчика ${hook.stage}`, cause).message,
            );
          }
        }
      } finally {
        try {
          await traceStep(context.logger, "Освобождение ресурсов", dispose);
        } catch (error) {
          if (!failed) {
            failed = true;
            primaryError = error;
          } else {
            context.logger.error(
              "Дополнительно произошла ошибка освобождения ресурсов",
            );
          }
        }
      }

      if (failed) {
        throw primaryError;
      }
    },
  };
}
