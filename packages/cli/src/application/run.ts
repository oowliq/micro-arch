import { resolve } from "node:path";
import {
  ChefError,
  createChefLogger,
  captureConsole,
  createRegistry,
  createSession,
  loadConfig,
  resolvePlugins,
  startStep,
  traceStep,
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
  plugins(input: Input, logger: Logger): readonly ChefPlugin[];
  prepare(input: unknown, context: ChefConfigTransformContext): Promise<Input>;
  logger?: Logger;
}

function setupPlugins(
  plugins: readonly ChefPlugin[],
  registry: Registry,
  logger: Logger,
): void {
  for (const plugin of resolvePlugins(plugins)) {
    const finish = startStep(logger, `setup · ${plugin.id}`);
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
      finish?.("success");
    } catch (cause) {
      finish?.("failure");
      // Only Chef diagnostics are public. Production logging follows nested causes.
      if (cause instanceof ChefError) {
        throw new ChefError(
          `setup · ${plugin.id} · ${cause.message}`,
          cause.exitCode,
        );
      }

      throw new ChefError(`Не удалось настроить плагин: ${plugin.id} (setup)`);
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
  let invocation: string | undefined;
  let stage = "Запуск CLI";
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
      const { signal } = signals;
      const { runCreate } = await import("../create/run");
      await traceStep(logger, "Создание проекта", () =>
        runCreate(options, { root, logger, signal }),
      );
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
    const { signal } = signals;
    invocation = `${command} · режим ${context.mode} · цель ${context.target}`;
    if (debug) {
      logger.debug?.(invocation);
    }

    const runStage = <T>(name: string, run: () => T | Promise<T>) => {
      stage = name;
      return traceStep(logger, name, run);
    };

    const localVariables = await runStage("Загрузка локального окружения", () =>
      loadEnvironment(root, context.mode),
    );
    environment.apply(localVariables);

    stage = "Загрузка chef.env.ts";
    const remoteVariables = await loadRemoteEnvironment(
      {
        root,
        mode: context.mode,
        target: context.target,
        command,
        signal,
      },
      logger,
    );
    if (remoteVariables) {
      environment.apply(remoteVariables);
    }

    const loaded = await runStage("Загрузка конфигурации", () =>
      loadConfig<unknown>(context.configFile, context),
    );
    const input = await runStage("Подготовка конфигурации", () =>
      services.prepare(loaded, { ...context, signal, logger }),
    );

    stage = "Регистрация плагинов";
    const registry = createRegistry(
      reservedCommandOwners,
      reservedGlobalFlags,
      () => logger,
    );
    registerTypesCommand(registry.api("chef:cli"));
    setupPlugins(services.plugins(input, logger), registry, logger);

    stage = "Разбор параметров команды";
    const registered = registry.commands.get(command);
    const showingHelp = globals.help || command === "help";
    const options =
      registered && !showingHelp
        ? parseCommandOptions(args, registered.definition.options)
        : {};
    const overrides = registered?.owner === rsbuildPluginId ? options : {};
    if (debug) {
      const flags = Object.keys(overrides).map((name) => `--${name}`);
      if (flags.length) {
        logger.debug?.(`Параметры CLI: ${flags.join(", ")}`);
      }
    }

    const config = await runStage("Итоговая конфигурация", () =>
      services.resolve(input, overrides, context),
    );

    stage = "Выбор команды";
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
      signal,
      logger,
      registry,
    });

    stage = "Подготовка команды";
    await session.execute(async (ctx) => {
      const handler = await runStage(
        `Загрузка команды · ${registered.owner}`,
        () => registered.definition.load(),
      );
      ctx.signal.throwIfAborted();
      await runStage(`Команда ${command} · ${registered.owner}`, () =>
        handler.run(ctx, options),
      );
      stage = "Завершение команды";
    });

    return signals.code ?? 0;
  } catch (error) {
    if (signals?.code) {
      return signals.code;
    }

    const message =
      error instanceof ChefError
        ? error.message
        : `Не удалось выполнить команду: ${error instanceof Error ? error.message : String(error)}`;
    logger.error(
      invocation ? `${message}\nЭтап: ${stage} · ${invocation}` : message,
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
