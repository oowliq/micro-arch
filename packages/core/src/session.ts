import { createResourceStack } from "./resources";
import type { Registry } from "./registry";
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

      try {
        context.signal.throwIfAborted();

        for (const hook of registry.hooks.beforeCommand) {
          await hook(context);
        }

        context.signal.throwIfAborted();
        await handler(context);

        for (const hook of registry.hooks.afterCommand) {
          await hook(context);
        }
      } catch (error) {
        failed = true;
        primaryError = error;

        for (const hook of registry.hooks.onCommandError) {
          try {
            await hook(context, error);
          } catch {
            context.logger.error("Ошибка обработчика onCommandError");
          }
        }
      } finally {
        try {
          await dispose();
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
