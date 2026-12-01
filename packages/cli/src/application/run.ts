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
import { bootstrap } from "./bootstrap";
import { parseCommandOptions } from "./options";
import { globalHelp, projectHelp, commandHelp } from "./help";
import { installSignals } from "./signals";
import { createEnvironment, loadEnvironment } from "./environment";
import { loadRemoteEnvironment } from "./remote-environment";

export interface CliServices<
  Input,
  Configuration extends { app: { scope: string; name: string } },
> {
  version: string;
  validate(input: unknown): asserts input is Input;
  resolve(
    input: Input,
    overrides: Readonly<Record<string, unknown>>,
    context: ConfigContext,
  ): Configuration;
  preset(input: Input): readonly ArchPlugin[];
  logger?: Logger;
}

function setupPlugins(
  plugins: readonly ArchPlugin[],
  registry: Registry,
): void {
  for (const plugin of resolvePlugins(plugins)) {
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
}

export async function runCli<
  Input,
  Configuration extends { app: { scope: string; name: string } },
>(
  argv: readonly string[],
  services: CliServices<Input, Configuration>,
): Promise<number> {
  let logger = services.logger ?? createArchLogger();
  let debug = false;
  let signals: ReturnType<typeof installSignals> | undefined;
  const environment = createEnvironment();

  try {
    const { globals, command, args } = bootstrap(argv);
    debug = globals.debug ?? false;
    logger = services.logger ?? createArchLogger({ debug });
    const writeOutput = (logger.raw ?? logger.info).bind(logger);

    if (globals.version) {
      writeOutput(services.version);

      return 0;
    }

    if (!command) {
      if (args.length) {
        throw new ArchError("Укажите команду");
      }

      writeOutput(globalHelp);

      return 0;
    }

    const root = resolve(globals.root ?? process.cwd());

    if (command === "help" && !globals.project) {
      writeOutput(globalHelp);

      return 0;
    }

    const context = {
      root,
      configFile: resolve(root, globals.config ?? "arch.config.ts"),
      command,
      mode: globals.mode ?? (command === "dev" ? "development" : "production"),
    };

    signals = installSignals();
    environment.apply(await loadEnvironment(root, context.mode));
    const remoteVariables = await loadRemoteEnvironment({
      root,
      mode: context.mode,
      command,
      signal: signals.signal,
    });
    if (remoteVariables) {
      environment.apply(remoteVariables);
    }

    const input = await loadConfig<unknown>(context.configFile, context);
    services.validate(input);

    const registry = createRegistry();
    setupPlugins(services.preset(input), registry);

    if (command === "help" && globals.project) {
      if (args.length) {
        throw new ArchError("Лишний аргумент команды справки");
      }

      writeOutput(projectHelp(registry.commands.values()));

      return 0;
    }

    const registered = registry.commands.get(command);

    if (!registered) {
      throw new ArchError(`Неизвестная команда: ${command}`);
    }

    if (globals.help) {
      writeOutput(commandHelp(registered.definition));

      return 0;
    }

    const options = parseCommandOptions(args, registered.definition.options);
    const overrides = registered.owner === "arch:rsbuild" ? options : {};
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
    environment.dispose();
    signals?.dispose();
  }
}
