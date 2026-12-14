import type { RsbuildInstance, NormalizedConfig, Rspack } from "@rsbuild/core";
import { captureConsole, ChefError } from "@micro-chef/core";
import { filterServerLogger } from "@micro-chef/server";
import type { BuildContext } from "./config";
import type { PreparedConfig } from "./compose-config";
import { configureCsp, validateCspHeaders } from "./csp";
import { configureInfrastructureLogging } from "./logging";
import {
  createOutputValidationPlugin,
  validateOutputDirectory,
  validateOutputRoot,
} from "./output";
import { mountResourceProxies, serverLogLevel } from "./server-input";

function validateCompilerOutput(
  context: BuildContext,
  normalized: NormalizedConfig,
  configs: Rspack.Configuration[],
) {
  // Rsbuild cleans its own output roots independently of Rspack's output.path.
  for (const outputConfig of [
    normalized,
    ...Object.values(normalized.environments),
  ]) {
    validateOutputRoot(
      context.root,
      outputConfig.output.distPath.root,
      context.config.output.dir,
    );
  }

  for (const nativeConfig of configs) {
    if (!nativeConfig.output?.path) {
      throw new ChefError("Не задан каталог вывода компилятора");
    }

    validateOutputDirectory(
      context.root,
      nativeConfig.output.path,
      context.config.app.entry,
    );

    validateOutputRoot(
      context.root,
      nativeConfig.output.path,
      context.config.output.dir,
    );
  }
}

export async function initializeCompiler(
  rsbuild: RsbuildInstance,
  context: BuildContext,
  prepared: PreparedConfig,
  reservedOutputPaths?: readonly string[],
) {
  // Initialize native hooks before opening ports or writing assets, then check their result.
  const native = await rsbuild.initConfigs({
    action: context.command === "dev" ? "dev" : "build",
  });
  const normalized = rsbuild.getNormalizedConfig();
  context.onDispose(
    captureConsole(
      filterServerLogger(context.logger, serverLogLevel(rsbuild.logger.level)),
    ),
  );

  const resourceProxies = mountResourceProxies(
    normalized.server.base,
    prepared.resourceProxies,
  );
  const cspHeader = configureCsp(normalized, context, prepared.cspHeader);

  if (
    normalized.root !== context.root ||
    normalized.mode !== prepared.config.mode
  ) {
    throw new ChefError("Нативный плагин изменил защищённые root/mode");
  }

  if (normalized.server.strictPort !== true) {
    throw new ChefError("Нативный плагин отключил strictPort");
  }

  for (const field of ["port", "host"] as const) {
    if (
      context.overrides[field] !== undefined &&
      normalized.server[field] !== context.overrides[field]
    ) {
      throw new ChefError(`Нативный плагин изменил параметр CLI ${field}`);
    }
  }

  validateCompilerOutput(context, normalized, native);

  // Register after native plugin setup, at the end of the compiler-creation hook phase.
  rsbuild.onBeforeCreateCompiler({
    order: "post",
    handler: ({ bundlerConfigs }) => {
      validateCspHeaders(normalized.server.headers, cspHeader);
      configureInfrastructureLogging(bundlerConfigs, rsbuild.logger);
      validateCompilerOutput(context, normalized, bundlerConfigs);

      for (const validate of prepared.nativeValidators) {
        validate(bundlerConfigs);
      }

      for (const nativeConfig of bundlerConfigs) {
        nativeConfig.plugins ??= [];
        nativeConfig.plugins.push(
          createOutputValidationPlugin(
            context.root,
            context.config.output.dir,
            reservedOutputPaths,
          ),
        );
      }
    },
  });

  return { normalized, cspHeader, resourceProxies };
}
