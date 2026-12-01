import {
  configureLogging,
  localizeRsbuildMessage,
  registerBuildSummary,
  configureInfrastructureLogging,
} from "./logging.js";
import { ArchError } from "@micro-arch/core";
import type { BuildContext, NativeValidator } from "./config.js";
import { prepareConfig } from "./compose-config.js";
import { validateOutputDirectory } from "./output.js";
export { composeConfig } from "./compose-config.js";

async function withBuildDiagnostics<Result>(
  action: () => Promise<Result>,
): Promise<Result> {
  try {
    return await action();
  } catch (cause) {
    if (cause instanceof ArchError) {
      throw cause;
    }
    const original = cause instanceof Error ? cause.message : String(cause);
    const message = localizeRsbuildMessage(original);
    throw new ArchError(
      message === original ? `Ошибка сборщика:\n${message}` : message,
      1,
      { cause },
    );
  }
}

export function createBackend(context: BuildContext) {
  return withBuildDiagnostics(() => initializeBackend(context));
}

async function initializeBackend(context: BuildContext) {
  const { config, nativeValidators } = await prepareConfig(context);
  configureLogging(config, context.logger);
  const { createRsbuild } = await import("@rsbuild/core");
  const rsbuild = await createRsbuild({
    cwd: context.root,
    callerName: "micro-arch",
    config,
  });
  registerBuildSummary(rsbuild);
  // Initialize native hooks before opening ports or writing assets, then check their result.
  const native = await rsbuild.initConfigs({
    action:
      context.command === "dev"
        ? "dev"
        : context.command === "preview"
          ? "preview"
          : "build",
  });
  const normalized = rsbuild.getNormalizedConfig();
  if (normalized.root !== context.root || normalized.mode !== config.mode) {
    throw new ArchError("Нативный плагин изменил защищённые root/mode");
  }
  if (normalized.server.strictPort !== true) {
    throw new ArchError("Нативный плагин отключил strictPort");
  }
  for (const field of ["port", "host"] as const) {
    if (
      context.overrides[field] !== undefined &&
      normalized.server[field] !== context.overrides[field]
    ) {
      throw new ArchError(`Нативный плагин изменил параметр CLI ${field}`);
    }
  }
  if (
    context.overrides["out-dir"] !== undefined &&
    native.some(
      (nativeConfig) => nativeConfig.output?.path !== context.config.output.dir,
    )
  ) {
    throw new ArchError("Нативный плагин изменил параметр CLI out-dir");
  }
  const validateOutput: NativeValidator = (configs) => {
    for (const nativeConfig of configs) {
      if (!nativeConfig.output?.path) {
        throw new ArchError("Не задан каталог вывода компилятора");
      }
      validateOutputDirectory(
        context.root,
        nativeConfig.output.path,
        context.config.app.entry,
      );
      if (
        context.overrides["out-dir"] !== undefined &&
        nativeConfig.output.path !== context.config.output.dir
      ) {
        throw new ArchError("Нативный плагин изменил параметр CLI out-dir");
      }
    }
  };
  validateOutput(native);
  // Register after native plugin setup, at the end of the compiler-creation hook phase.
  rsbuild.onBeforeCreateCompiler({
    order: "post",
    handler: ({ bundlerConfigs }) => {
      configureInfrastructureLogging(bundlerConfigs, rsbuild.logger);
      validateOutput(bundlerConfigs);
      for (const validate of nativeValidators) {
        validate(bundlerConfigs);
      }
    },
  });

  let close: (() => Promise<void>) | undefined;
  return {
    async build() {
      const result = await withBuildDiagnostics(() => rsbuild.build());
      close = result.close;
    },
    async startDev() {
      const result = await withBuildDiagnostics(() => rsbuild.startDevServer());
      close = () => result.server.close();
      return result;
    },
    async preview() {
      const result = await withBuildDiagnostics(() => rsbuild.preview());
      close = () => result.server.close();
      return result;
    },
    async close() {
      const closeResource = close;
      close = undefined;
      await closeResource?.();
      if (closeResource && context.command !== "build") {
        rsbuild.logger.info("Сервер остановлен.");
      }
    },
  };
}
