import { ChefError, traceStep } from "@micro-chef/core";
import {
  resolveServerProvider,
  formatCommandSummary,
  formatDestination,
  type ServerProvider,
} from "@micro-chef/server";
import {
  configureLogging,
  localizeRsbuildMessage,
  registerBuildSummary,
} from "./logging";
import type { BuildContext } from "./config";
import { prepareConfig } from "./compose-config";
import { initializeCompiler } from "./compiler";
import { validateCspHeaders } from "./csp";
import { configureHmr } from "./hmr";
import {
  corsOrigins,
  serverLogLevel,
  productionSettings,
  prepareBuildFiles,
  collectBuildAssets,
} from "./server-input";
import { createRsdoctorPlugin } from "./rsdoctor";

export { composeConfig } from "./compose-config";

async function withBuildDiagnostics<Result>(
  action: () => Promise<Result>,
): Promise<Result> {
  try {
    return await action();
  } catch (cause) {
    if (cause instanceof ChefError) {
      throw cause;
    }

    const original = cause instanceof Error ? cause.message : String(cause);
    const message = localizeRsbuildMessage(original);

    throw new ChefError(
      message === original ? `Ошибка сборщика:\n${message}` : message,
      1,
      { cause },
    );
  }
}

export function createBackend(context: BuildContext) {
  return withBuildDiagnostics(async () => {
    const provider = await resolveServerProvider(context.extensions);

    return initializeBackend(context, provider);
  });
}

async function initializeBackend(
  context: BuildContext,
  provider: ServerProvider,
) {
  const prepared = await traceStep(context.logger, "Конфигурация Rsbuild", () =>
    prepareConfig(context),
  );
  const { config, remotes, runtimeAssets } = prepared;

  if (context.command === "build" && context.overrides.rsdoctor === true) {
    config.plugins = [
      ...(config.plugins ?? []),
      await createRsdoctorPlugin(context.root),
    ];
  }

  const hmr = configureHmr(config, context.command);
  let serverUrls: string[] = [];
  configureLogging(config, context.logger, (urls) => {
    serverUrls = urls;
  });

  const { createRsbuild } = await import("@rsbuild/core");
  const rsbuild = await createRsbuild({
    cwd: context.root,
    callerName: "micro-chef",
    config,
  });

  registerBuildSummary(rsbuild);

  const { normalized, cspHeader, resourceProxies } = await initializeCompiler(
    rsbuild,
    context,
    prepared,
    provider.reservedOutputPaths,
  );
  const origins = corsOrigins(normalized.server.cors);
  const applicationSettings = {
    application: `@${context.config.app.scope}/${context.config.app.name}`,
    mode: context.mode,
    target: context.target,
    base: normalized.server.base.replace(/\/+$/, "") || "/",
    backends: context.config.backends ?? [],
    resourceProxies,
    remotes,
  };
  let close: (() => Promise<void>) | undefined;

  return {
    async build() {
      const { configFile, inputFiles, publicAssets } = await prepareBuildFiles(
        context,
        provider,
        normalized,
      );
      context.signal.throwIfAborted();

      rsbuild.logger.info(
        formatCommandSummary({
          ...applicationSettings,
          command: "build",
          details: [["Каталог сборки", context.config.output.dir]],
        }),
      );
      const started = performance.now();
      const result = await traceStep(context.logger, "Сборка клиента", () =>
        withBuildDiagnostics(() => rsbuild.build()),
      );

      close = result.close;
      validateCspHeaders(normalized.server.headers, cspHeader);

      const assets = collectBuildAssets(result.stats, publicAssets);
      await traceStep(context.logger, `Сборка сервера · ${provider.id}`, () =>
        provider.build({
          root: context.root,
          configFile,
          inputFiles,
          publicAssets: assets.publicAssets,
          outputDirectory: context.config.output.dir,
          settings: {
            ...applicationSettings,
            ...productionSettings(
              context.config,
              normalized.server,
              runtimeAssets,
              serverLogLevel(rsbuild.logger.level),
            ),
            immutableAssets: assets.immutableAssets,
            origins,
            csp: cspHeader,
          },
        }),
      );
      rsbuild.logger.success(
        `Клиент и сервер собраны за ${((performance.now() - started) / 1000).toFixed(2)} с\nКаталог сборки: ${context.config.output.dir}`,
      );
    },

    async startDev() {
      const server = await withBuildDiagnostics(() =>
        rsbuild.createDevServer(),
      );

      close = () => server.close();
      validateCspHeaders(normalized.server.headers, cspHeader);

      const runningServer = await traceStep(
        context.logger,
        `Запуск dev · ${provider.id}`,
        () =>
          provider.startDev({
            application: applicationSettings.application,
            base: normalized.server.base,
            resourceProxies,
            csp: cspHeader,
            root: context.root,
            server: {
              ...context.config.server,
              host: normalized.server.host,
              port: normalized.server.port,
            },
            context: {
              command: "dev",
              target: context.target,
              mode: context.mode,
              logger: context.logger,
              logLevel: serverLogLevel(rsbuild.logger.level),
              options: context.config.server.options ?? {},
            },
            bridge: server,
            websocketPath: hmr.websocketPath,
            backends: context.config.backends,
          }),
      );

      close = async () => {
        try {
          await runningServer.close();
        } finally {
          await server.close();
        }
      };

      validateCspHeaders(normalized.server.headers, cspHeader);
      // Rsbuild also discovers URLs before compilation; report readiness only after listen.
      server.printUrls();
      const details: [string, string][] = serverUrls.map((url) => [
        "Адрес сервера",
        formatDestination(new URL(applicationSettings.base, url).href),
      ]);
      details.push(["HMR", normalized.dev.hmr ? "включён" : "выключен"]);
      if (hmr.externalPrefix) {
        details.push([
          "Внешний путь (ingress)",
          `${hmr.externalPrefix}${applicationSettings.base}`,
        ]);
      }
      rsbuild.logger.info(
        formatCommandSummary({
          ...applicationSettings,
          command: "dev",
          details,
        }),
      );

      return runningServer;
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
