import { resolve } from "node:path";
import {
  ArchError,
  createArchLogger,
  createRegistry,
  createSession,
  loadConfig,
  resolvePlugins,
  type ArchPlugin,
  type ConfigContext,
  type Registry,
  type Logger,
} from "@micro-arch/core";
import { bootstrap } from "./bootstrap.js";
import { parseCommandOptions } from "./options.js";
import { globalHelp, projectHelp, commandHelp } from "./help.js";
import { installSignals } from "./signals.js";
export interface CliServices<
  I,
  T extends { app: { scope: string; name: string } },
> {
  version: string;
  validate(input: unknown): asserts input is I;
  resolve(
    input: I,
    overrides: Readonly<Record<string, unknown>>,
    context: ConfigContext,
  ): T;
  preset(
    input: I,
    registry: Registry,
    overrides: Readonly<Record<string, unknown>>,
  ): readonly ArchPlugin[];
  logger?: Logger;
}
export async function runCli<
  I,
  T extends { app: { scope: string; name: string } },
>(argv: readonly string[], services: CliServices<I, T>): Promise<number> {
  let logger = services.logger ?? createArchLogger();
  let debug = false;
  let signals: ReturnType<typeof installSignals> | undefined;
  try {
    const boot = bootstrap(argv);
    debug = boot.globals.debug ?? false;
    logger = services.logger ?? createArchLogger({ debug });
    if (boot.globals.version) {
      (logger.raw ?? logger.info).call(logger, services.version);
      return 0;
    }
    if (!boot.command) {
      if (boot.args.length) {
        throw new ArchError("Укажите команду");
      }
      (logger.raw ?? logger.info).call(logger, globalHelp);
      return 0;
    }
    const root = resolve(boot.globals.root ?? process.cwd());
    const command = boot.command;
    if (command === "help" && !boot.globals.project) {
      (logger.raw ?? logger.info).call(logger, globalHelp);
      return 0;
    }
    const context = {
      root,
      configFile: resolve(root, boot.globals.config ?? "arch.config.ts"),
      command,
      mode:
        boot.globals.mode ?? (command === "dev" ? "development" : "production"),
    };
    signals = installSignals();
    const input = await loadConfig<unknown>(
      resolve(root, boot.globals.config ?? "arch.config.ts"),
      context,
    );
    services.validate(input);
    const registry = createRegistry();
    const overrides: Record<string, string | number | boolean | undefined> = {};
    for (const plugin of resolvePlugins(
      services.preset(input, registry, overrides),
    )) {
      try {
        const returned: unknown = plugin.setup(registry.api(plugin.id));
        if (
          returned &&
          typeof returned === "object" &&
          "then" in returned &&
          typeof returned.then === "function"
        ) {
          throw new ArchError("setup должен выполняться синхронно");
        }
      } catch (cause) {
        if (cause instanceof ArchError) {
          throw cause;
        }
        throw new ArchError(`Не удалось настроить плагин: ${plugin.id}`, 2, {
          cause,
        });
      }
    }
    registry.seal();
    if (command === "help" && boot.globals.project) {
      if (boot.args.length) {
        throw new ArchError("Лишний аргумент команды справки");
      }
      (logger.raw ?? logger.info).call(
        logger,
        projectHelp(registry.commands.values()),
      );
      return 0;
    }
    const registered = registry.commands.get(command);
    if (!registered) {
      throw new ArchError(`Неизвестная команда: ${command}`);
    }
    if (boot.globals.help) {
      (logger.raw ?? logger.info).call(
        logger,
        commandHelp(registered.definition),
      );
      return 0;
    }
    const options = parseCommandOptions(
      boot.args,
      registered.definition.options,
    );
    if (registered.owner === "arch:rsbuild") {
      Object.assign(overrides, options);
    }
    Object.freeze(overrides);
    const config = services.resolve(input, overrides, context);
    const session = createSession({
      ...context,
      app: config.app,
      config,
      signal: signals.signal,
      logger:
        logger.child?.(`@${config.app.scope}/${config.app.name}`) ?? logger,
      registry,
    });
    await session.execute(async (ctx) => {
      const handler = await registered.definition.load();
      ctx.signal.throwIfAborted();
      await handler.run(ctx, options);
    });
    return signals.code ?? 0;
  } catch (error) {
    if (signals?.code) {
      return signals.code;
    }
    logger.error(
      error instanceof ArchError
        ? error.message
        : `Не удалось выполнить команду: ${error instanceof Error ? error.message : String(error)}`,
    );
    if (debug && error instanceof Error) {
      logger.error(error.stack ?? "");
      if (error.cause instanceof Error) {
        logger.error(error.cause.stack ?? error.cause.message);
      }
    }
    return error instanceof ArchError ? error.exitCode : 1;
  } finally {
    signals?.dispose();
  }
}
