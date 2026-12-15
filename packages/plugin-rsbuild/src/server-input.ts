import { join } from "node:path";
import { ChefError } from "@micro-chef/core";
import { normalizeDeploymentPrefix } from "@micro-chef/runtime/internal";
import type {
  ResourceProxy,
  ServerLogLevel,
  ServerProvider,
} from "@micro-chef/server";
import type {
  BuildResult,
  NormalizedConfig,
  RsbuildInstance,
} from "@rsbuild/core";
import type { BuildConfig, BuildContext } from "./config";
import { buildMetadataFile } from "./build-metadata";
import { collectPublicFiles, validateBuildInputs } from "./output";

export function serverLogLevel(
  level: RsbuildInstance["logger"]["level"],
): ServerLogLevel {
  return level === "log" ? "info" : level;
}

export function mountResourceProxies(
  serverBase: string,
  resourceProxies: readonly ResourceProxy[],
) {
  const base = normalizeDeploymentPrefix(serverBase);
  return resourceProxies.map((proxy) => {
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
    return {
      ...proxy,
      prefix: `${base}${proxy.prefix}`,
      server: proxy.server
        ? { ...proxy.server, prefix: `${base}${proxy.server.prefix}` }
        : undefined,
    };
  });
}

export function corsOrigins(
  cors: NormalizedConfig["server"]["cors"],
): string[] {
  if (cors === true) {
    return ["*"];
  }
  if (!cors || typeof cors !== "object") {
    return [];
  }
  const { origin } = cors;
  if (typeof origin === "string") {
    return [origin];
  }
  return Array.isArray(origin) &&
    origin.every((value) => typeof value === "string")
    ? origin
    : [];
}

export function productionSettings(
  config: BuildConfig,
  server: NormalizedConfig["server"],
  runtimeAssets: ReadonlySet<string>,
  logLevel: ServerLogLevel,
) {
  const { runtimeConfig, server: settings } = config;
  return {
    logLevel,
    silent:
      logLevel === "silent" || logLevel === "error" || logLevel === "warn",
    runtimeConfig: runtimeConfig && {
      variables: runtimeConfig,
      assets: [...runtimeAssets].sort(),
    },
    responseHeaders: settings.headers,
    modules: settings.modules,
    options: settings.options ?? {},
    host: server.host,
    port: server.port,
    headers: Object.fromEntries(
      Object.entries(server.headers ?? {}).map(([key, value]) => [
        key,
        Array.isArray(value) ? value.join(", ") : value,
      ]),
    ),
  };
}

export async function prepareBuildFiles(
  context: BuildContext,
  provider: ServerProvider,
  normalized: NormalizedConfig,
) {
  const configFile = context.configFile ?? join(context.root, "chef.config.ts");
  const inputFiles = await provider.resolveBuildInputs?.(
    context.root,
    context.config.server,
  );
  validateBuildInputs(context.root, context.config.output.dir, [
    configFile,
    ...(inputFiles ?? []),
  ]);
  const publicAssets = await collectPublicFiles(
    normalized,
    context.config.output.dir,
    [...(provider.reservedOutputPaths ?? []), buildMetadataFile],
  );

  return { configFile, inputFiles, publicAssets };
}

export function collectBuildAssets(
  stats: BuildResult["stats"],
  publicAssets: Set<string>,
) {
  if (!stats) {
    throw new ChefError("Сборщик не вернул список созданных файлов", 1);
  }
  const compilations = "stats" in stats ? stats.stats : [stats];
  const immutableAssets: string[] = [];
  for (const { compilation } of compilations) {
    for (const { name, info } of compilation.getAssets()) {
      publicAssets.add(name);
      if (info.immutable && info.contenthash && !info.copied) {
        immutableAssets.push(name);
      }
    }
  }

  return { publicAssets: [...publicAssets].sort(), immutableAssets };
}
