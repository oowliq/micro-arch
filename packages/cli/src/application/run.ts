import { resolve } from "node:path";
import {
  ChefError,
  createChefLogger,
  captureConsole,
  createRegistry,
  createSession,
  loadConfig,
  resolvePlugins,
  type ChefPlugin,
  type Registry,
  type Logger,
} from "@micro-chef/core";
import { rsbuildPluginId } from "@micro-chef/plugin-rsbuild";
import { registerTypesCommand } from "./types-command";
import { bootstrap, reservedGlobalFlags } from "./bootstrap";
import { parseCommandOptions } from "./options";
import { globalHelp, projectHelp, commandHelp } from "./help";
import { installSignals } from "./signals";
import { createEnvironment, loadEnvironment } from "./environment";
import { loadRemoteEnvironment } from "./remote-environment";
import { createHelp, parseCreateOptions } from "../create/options";
import type {
  ChefConfigContext,
  ChefConfigTransformContext,
} from "../configuration/types";

const reservedCommandOwners = new Map([
  ["create", "chef:cli"],
  ["types", "chef:cli"],
  ["build", rsbuildPluginId],
  ["dev", rsbuildPluginId],
  ["preview", rsbuildPluginId],
]);

export interface CliServices<
  Input,
  Configuration extends { app: { scope: string; name: string } },
> {
  version: string;
  resolve(
    input: Input,
    overrides: Readonly<Record<string, unknown>>,
    context: ChefConfigContext,
  ): Configuration;
  plugins(input: Input): readonly ChefPlugin[];
  prepare(input: unknown, context: ChefConfigTransformContext): Promise<Input>;
  logger?: Logger;
}

function setupPlugins(
  plugins: readonly ChefPlugin[],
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
        throw new ChefError("setup должен выполняться синхронно");
      }
    } catch (cause) {
      // Only Chef diagnostics are public. Production logging follows nested causes.
      if (cause instanceof ChefError) {
        throw new ChefError(cause.message, cause.exitCode);
      }

      throw new ChefError(`Не удалось настроить плагин: ${plugin.id}`);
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
  let logger = services.logger ?? createChefLogger();
  let debug = false;
  let restoreConsole: (() => void) | undefined;
  let signals: ReturnType<typeof installSignals> | undefined;
  const environment = createEnvironment();

  try {
    const { globals, command, args } = bootstrap(argv);
    debug = globals.debug ?? false;
    logger = services.logger ?? createChefLogger({ debug });
    const writeOutput = (logger.raw ?? logger.info).bind(logger);

    if (globals.version) {
      writeOutput(services.version);

      return 0;
    }

    if (!command) {
      if (args.length) {
        throw new ChefError("Укажите команду");
      }

      writeOutput(globalHelp);

      return 0;
    }

    const root = resolve(globals.root ?? process.cwd());

    if (command === "create") {
      if (globals.help) {
        writeOutput(createHelp());
        return 0;
      }
      const options = parseCreateOptions(args);
      restoreConsole = captureConsole(logger);
      signals = installSignals();
      const { runCreate } = await import("../create/run");
      await runCreate(options, { root, logger, signal: signals.signal });
      return signals.code ?? 0;
    }

    if (command === "help" && !globals.project) {
      writeOutput(globalHelp);

      return 0;
    }

    const context = {
      root,
      configFile: resolve(root, globals.config ?? "chef.config.ts"),
      command,
      target: globals.target,
      mode:
        globals.mode ??
        (command === "dev" || command === "storybook"
          ? "development"
          : "production"),
    };

    restoreConsole = captureConsole(logger);
    signals = installSignals();
    environment.apply(await loadEnvironment(root, context.mode));
    const remoteVariables = await loadRemoteEnvironment({
      root,
      mode: context.mode,
      target: context.target,
      command,
      signal: signals.signal,
    });
    if (remoteVariables) {
      environment.apply(remoteVariables);
    }

    const loaded = await loadConfig<unknown>(context.configFile, context);
    const input = await services.prepare(loaded, {
      ...context,
      signal: signals.signal,
      logger,
    });
    const registry = createRegistry(reservedCommandOwners, reservedGlobalFlags);
    registerTypesCommand(registry.api("chef:cli"));
    setupPlugins(services.plugins(input), registry);
    const registered = registry.commands.get(command);
    const showingHelp = globals.help || command === "help";
    const options =
      registered && !showingHelp
        ? parseCommandOptions(args, registered.definition.options)
        : {};
    const overrides = registered?.owner === rsbuildPluginId ? options : {};
    const config = services.resolve(input, overrides, context);

    if (command === "help" && globals.project) {
      if (args.length) {
        throw new ChefError("Лишний аргумент команды справки");
      }

      writeOutput(projectHelp(registry.commands.values()));

      return 0;
    }

    if (!registered) {
      throw new ChefError(`Неизвестная команда: ${command}`);
    }

    if (globals.help) {
      writeOutput(commandHelp(registered.definition));

      return 0;
    }

    restoreConsole();
    logger =
      logger.child?.(`@${config.app.scope}/${config.app.name}`) ?? logger;
    restoreConsole = captureConsole(logger);

    const session = createSession({
      ...context,
      app: config.app,
      config,
      signal: signals.signal,
      logger,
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
      error instanceof ChefError
        ? error.message
        : `Не удалось выполнить команду: ${error instanceof Error ? error.message : String(error)}`,
      {
        error:
          (debug || process.env.NODE_ENV === "production") &&
          error instanceof Error
            ? error
            : undefined,
      },
    );

    return error instanceof ChefError ? error.exitCode : 1;
  } finally {
    restoreConsole?.();
    environment.dispose();
    signals?.dispose();
  }
}
