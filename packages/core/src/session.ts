import type { Registry } from './plugin.js';
export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}
export interface CommandContext<T = unknown> {
  readonly root: string;
  readonly command: string;
  readonly mode: string;
  readonly app: Readonly<{ name: string }>;
  readonly config: Readonly<T>;
  readonly signal: AbortSignal;
  readonly logger: Logger;
  onDispose(callback: () => void | Promise<void>): void;
}
export type SessionInput<T> = Omit<CommandContext<T>, 'onDispose'> & { registry: Registry };
export function createSession<T>(input: SessionInput<T>) {
  const disposers: Array<() => void | Promise<void>> = [];
  let disposal: Promise<void> | undefined;
  let closed = false;
  const { registry, ...values } = input;
  const context: CommandContext<T> = Object.freeze({
    ...values,
    onDispose(callback: () => void | Promise<void>) {
      if (closed) throw new Error('Session is disposed');
      disposers.push(callback);
    },
  });
  const dispose = (): Promise<void> => {
    if (disposal) return disposal;
    closed = true;
    disposal = (async () => {
      const errors: unknown[] = [];
      for (const fn of disposers.reverse()) {
        try {
          await fn();
        } catch (e) {
          errors.push(e);
        }
      }
      if (errors.length) throw new AggregateError(errors, 'Resource cleanup failed');
    })();
    return disposal;
  };
  return {
    context,
    dispose,
    async execute(handler: (ctx: CommandContext<T>) => Promise<void>) {
      let primary: unknown;
      let failed = false;
      try {
        context.signal.throwIfAborted();
        for (const hook of registry.hooks.beforeCommand) await hook(context);
        context.signal.throwIfAborted();
        await handler(context);
        for (const hook of registry.hooks.afterCommand) await hook(context);
      } catch (e) {
        failed = true;
        primary = e;
        for (const hook of registry.hooks.onCommandError) {
          try {
            await hook(context, e);
          } catch {
            context.logger.error('Error hook failed');
          }
        }
      } finally {
        try {
          await dispose();
        } catch (e) {
          if (!failed) {
            failed = true;
            primary = e;
          } else context.logger.error('Resource cleanup also failed');
        }
      }
      if (failed) throw primary;
    },
  };
}
