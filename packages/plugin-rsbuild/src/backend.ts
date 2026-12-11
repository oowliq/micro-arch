import {
  normalizeDeploymentPrefix,
  prefixDeploymentPath,
} from "@micro-chef/runtime/internal";
import { configureCsp, validateCspHeaders } from "./csp";
import { join } from "node:path";
import {
  resolveServerProvider,
  filterServerLogger,
  formatCommandSummary,
  formatDestination,
  type ServerProvider,
} from "@micro-chef/server";
import {
  configureLogging,
  localizeRsbuildMessage,
  registerBuildSummary,
  configureInfrastructureLogging,
} from "./logging";
import { captureConsole, ChefError } from "@micro-chef/core";
import type { BuildContext, NativeValidator, RsbuildConfig } from "./config";
import { prepareConfig } from "./compose-config";
import {
  createOutputValidationPlugin,
  validateOutputDirectory,
  validateOutputRoot,
} from "./output";
import { createRsdoctorPlugin } from "./rsdoctor";
import type { Rspack } from "@rsbuild/core";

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
  const {
    config,
    nativeValidators,
    cspHeader: initialCspHeader,
    resourceProxies,
    remotes,
    runtimeAssets,
  } = await prepareConfig(context);

  if (context.command === "build" && context.overrides.rsdoctor === true) {
    config.plugins = [
      ...(config.plugins ?? []),
      await createRsdoctorPlugin(context.root),
    ];
  }

  const deploymentPrefix =
    context.command === "dev"
      ? normalizeDeploymentPrefix(process.env.CHEF_DEPLOYMENT_PREFIX ?? "")
      : "";
  const appPrefix =
    context.command === "dev"
      ? normalizeDeploymentPrefix(process.env.CHEF_APP_PREFIX ?? "")
      : "";
  const externalPrefix = `${deploymentPrefix}${appPrefix}`;
  let websocketPath = "/rsbuild-hmr";

  if (context.command === "dev") {
    config.dev = {
      ...config.dev,
      client: {
        ...config.dev?.client,
        path:
          config.dev?.client?.path ??
          `${(config.server?.base ?? "").replace(/\/+$/, "")}/rsbuild-hmr`,
      },
    };
    config.server = { ...config.server, middlewareMode: true };
    config.plugins ??= [];
    config.plugins.push({
      name: "chef:hmr-address",
      setup(api) {
        api.modifyRsbuildConfig({
          order: "post",
          handler(finalConfig: RsbuildConfig) {
            websocketPath = finalConfig.dev?.client?.path ?? "/rsbuild-hmr";
            finalConfig.dev = {
              ...finalConfig.dev,
              client: {
                ...finalConfig.dev?.client,
                path: prefixDeploymentPath(externalPrefix, websocketPath),
              },
            };
          },
        });
      },
    });
  }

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

  // Initialize native hooks before opening ports or writing assets, then check their result.
  const native = await rsbuild.initConfigs({
    action: context.command === "dev" ? "dev" : "build",
  });
  const normalized = rsbuild.getNormalizedConfig();
  context.onDispose(
    captureConsole(
      filterServerLogger(
        context.logger,
        rsbuild.logger.level === "log" ? "info" : rsbuild.logger.level,
      ),
    ),
  );
  const base = normalizeDeploymentPrefix(normalized.server.base);
  for (const proxy of resourceProxies) {
    const publicPath = proxy.server?.publicPath;
    if (
      base &&
      publicPath &&
      (publicPath === base ||
        publicPath.startsWith(`${base}/`) ||
        base.startsWith(`${publicPath}/`))
    ) {
      throw new ChefError(
        `Публичный путь remote ${proxy.name} пересекается с basePath приложения; задайте разные пути`,
      );
    }
  }
  const mountedProxies = resourceProxies.map((proxy) => ({
    ...proxy,
    prefix: `${base}${proxy.prefix}`,
    server: proxy.server
      ? { ...proxy.server, prefix: `${base}${proxy.server.prefix}` }
      : undefined,
  }));
  const origin =
    normalized.server.cors === true
      ? "*"
      : typeof normalized.server.cors === "object"
        ? normalized.server.cors.origin
        : undefined;
  const origins =
    typeof origin === "string"
      ? [origin]
      : Array.isArray(origin) &&
          origin.every((value) => typeof value === "string")
        ? origin
        : [];

  const cspHeader = configureCsp(normalized, context, initialCspHeader);

  if (normalized.root !== context.root || normalized.mode !== config.mode) {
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

  const validateOutput: NativeValidator = (configs) => {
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
  };

  validateOutput(native);

  // Register after native plugin setup, at the end of the compiler-creation hook phase.
  rsbuild.onBeforeCreateCompiler({
    order: "post",
    handler: ({ bundlerConfigs }) => {
      validateCspHeaders(normalized.server.headers, cspHeader);
      configureInfrastructureLogging(bundlerConfigs, rsbuild.logger);
      validateOutput(bundlerConfigs);

      for (const validate of nativeValidators) {
        validate(bundlerConfigs);
      }

      for (const nativeConfig of bundlerConfigs) {
        nativeConfig.plugins ??= [];
        nativeConfig.plugins.push(
          createOutputValidationPlugin(
            context.root,
            context.config.output.dir,
            provider.reservedOutputPaths,
          ),
        );
      }
    },
  });

  const summary = {
    application: `@${context.config.app.scope}/${context.config.app.name}`,
    mode: context.mode,
    target: context.target,
    base: normalized.server.base.replace(/\/+$/, "") || "/",
    backends: context.config.backends,
    resourceProxies: mountedProxies,
    remotes,
  };
  let close: (() => Promise<void>) | undefined;

  return {
    async build() {
      rsbuild.logger.info(
        formatCommandSummary({
          ...summary,
          command: "build",
          details: [["Каталог сборки", context.config.output.dir]],
        }),
      );
      const started = performance.now();
      const result = await withBuildDiagnostics(() => rsbuild.build());

      close = result.close;
      validateCspHeaders(normalized.server.headers, cspHeader);
      let compilations: Rspack.Stats[] = [];
      if (result.stats) {
        compilations =
          "stats" in result.stats ? result.stats.stats : [result.stats];
      }
      const immutableAssets = compilations.flatMap(({ compilation }) =>
        compilation
          .getAssets()
          .filter(
            ({ info }) => info.immutable && info.contenthash && !info.copied,
          )
          .map(({ name }) => name),
      );

      await provider.build({
        root: context.root,
        configFile: context.configFile ?? join(context.root, "chef.config.ts"),
        outputDirectory: context.config.output.dir,
        settings: {
          immutableAssets,
          logLevel:
            rsbuild.logger.level === "log" ? "info" : rsbuild.logger.level,
          application: summary.application,
          target: summary.target,
          remotes,
          runtimeConfig:
            context.config.runtimeConfig === undefined
              ? undefined
              : {
                  variables: context.config.runtimeConfig,
                  assets: [...runtimeAssets].sort(),
                },
          resourceProxies: mountedProxies,
          csp: cspHeader,
          responseHeaders: context.config.server.headers,
          modules: context.config.server.modules,
          options: context.config.server.options ?? {},
          backends: context.config.backends ?? [],
          base: normalized.server.base.replace(/\/+$/, "") || "/",
          port: normalized.server.port,
          host: normalized.server.host,
          mode: context.mode,
          origins,
          headers: Object.fromEntries(
            Object.entries(normalized.server.headers ?? {}).map(
              ([key, value]) => [
                key,
                Array.isArray(value) ? value.join(", ") : value,
              ],
            ),
          ),
          silent:
            rsbuild.logger.level === "silent" ||
            rsbuild.logger.level === "error" ||
            rsbuild.logger.level === "warn",
        },
      });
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

      const runningServer = await provider.startDev({
        application: summary.application,
        base: normalized.server.base,
        resourceProxies: mountedProxies,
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
          logLevel:
            rsbuild.logger.level === "log" ? "info" : rsbuild.logger.level,
          options: context.config.server.options ?? {},
        },
        bridge: server,
        websocketPath,
        backends: context.config.backends,
      });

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
        formatDestination(new URL(summary.base, url).href),
      ]);
      details.push(["HMR", normalized.dev.hmr ? "включён" : "выключен"]);
      if (externalPrefix) {
        details.push([
          "Внешний путь (ingress)",
          `${externalPrefix}${summary.base}`,
        ]);
      }
      rsbuild.logger.info(
        formatCommandSummary({ ...summary, command: "dev", details }),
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
