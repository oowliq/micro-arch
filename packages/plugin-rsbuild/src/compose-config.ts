import { createRuntimeConfigPlugin } from "./runtime-config";
import { configureCsp } from "./csp";
import { createApplicationAddressingPlugin } from "./application-addressing";
import { createBuildMetadataPlugin } from "./build-metadata";
import { configureHtmlAssets } from "./html-assets";
import { createMappedConfig } from "./mapped-config";
import type { RsbuildPlugin } from "@rsbuild/core";
import { ChefError, traceStep } from "@micro-chef/core";
import type { ResourceProxy, RemoteConnection } from "@micro-chef/server";
import type { RsbuildConfig, BuildContext, NativeValidator } from "./config";
import { rsbuildConfigPoint } from "./extension";
import { validateOutputRoot } from "./output";

async function flattenPlugins(
  plugins: RsbuildConfig["plugins"],
): Promise<RsbuildPlugin[]> {
  const resolvedPlugins: RsbuildPlugin[] = [];

  for (const plugin of plugins ?? []) {
    const resolvedPlugin = await plugin;

    if (Array.isArray(resolvedPlugin)) {
      resolvedPlugins.push(...(await flattenPlugins(resolvedPlugin)));
    } else if (resolvedPlugin) {
      resolvedPlugins.push(resolvedPlugin as RsbuildPlugin);
    }
  }

  return resolvedPlugins;
}

export type PreparedConfig = Awaited<ReturnType<typeof prepareConfig>>;

export async function prepareConfig(context: BuildContext) {
  const { extensions, overrides, ...publicContext } = context;
  const protectedPlugins: RsbuildPlugin[] = [];
  const nativeValidators: NativeValidator[] = [];
  const resourceProxies: ResourceProxy[] = [];
  const remotes: RemoteConnection[] = [];
  let config = await createMappedConfig(context);
  const mode = config.mode;

  config = await extensions.apply(rsbuildConfigPoint, config, {
    ...publicContext,
    proxyRemotes:
      context.command === "build" && overrides["proxy-remotes"] === true,

    addRemote(remote) {
      remotes.push({ ...remote });
    },

    addResourceProxy(proxy) {
      resourceProxies.push({ ...proxy });
    },

    protectPlugin(plugin, validateNative) {
      protectedPlugins.push(Object.freeze(plugin));

      if (validateNative) {
        nativeValidators.push(validateNative);
      }
    },
  });
  config.plugins = await flattenPlugins(config.plugins);
  const { rsbuild } = context.config;
  if (rsbuild.configure) {
    try {
      const configured = await traceStep(
        context.logger,
        "rsbuild.configure",
        () => rsbuild.configure?.(config, publicContext),
      );
      config = configured ?? config;
    } catch (cause) {
      if (cause instanceof ChefError) {
        throw new ChefError(
          `rsbuild.configure: ${cause.message}`,
          cause.exitCode,
        );
      }
      throw new ChefError("Ошибка выполнения rsbuild.configure", 1);
    }
  }

  if (config.root !== context.root) {
    throw new ChefError("rsbuild.configure изменил защищённый root");
  }

  if (config.mode !== mode) {
    throw new ChefError("rsbuild.configure изменил защищённый mode");
  }

  if (config.server?.strictPort !== true) {
    throw new ChefError("rsbuild.configure должен сохранять server.strictPort");
  }

  for (const field of ["port", "host"] as const) {
    if (
      overrides[field] !== undefined &&
      config.server?.[field] !== overrides[field]
    ) {
      throw new ChefError(`rsbuild.configure изменил параметр CLI ${field}`);
    }
  }

  const outputRoot =
    typeof config.output?.distPath === "string"
      ? config.output.distPath
      : (config.output?.distPath?.root ?? "dist");

  validateOutputRoot(context.root, outputRoot, context.config.output.dir);

  const finalPlugins = await flattenPlugins(config.plugins);

  config.plugins = finalPlugins;

  for (const plugin of protectedPlugins) {
    const matchingPlugins = finalPlugins.filter(
      (resolvedPlugin) => resolvedPlugin.name === plugin.name,
    );

    if (matchingPlugins.length !== 1 || matchingPlugins[0] !== plugin) {
      throw new ChefError(
        `Удалён или продублирован управляемый плагин: ${plugin.name}`,
      );
    }
  }

  configureHtmlAssets(config, context.command);
  config.plugins.push(
    createApplicationAddressingPlugin(context.config.server.publicUrl),
    createBuildMetadataPlugin(context),
  );
  const runtimeAssets = new Set<string>();
  if (
    context.config.runtimeConfig !== undefined &&
    context.command !== "preview"
  ) {
    config.plugins.push(
      createRuntimeConfigPlugin(
        context.config.runtimeConfig,
        context.command === "dev",
        runtimeAssets,
      ),
    );
    if (context.command === "dev") {
      config.server = {
        ...config.server,
        headers: { ...config.server?.headers, "Cache-Control": "no-store" },
      };
    }
  }
  const cspHeader = configureCsp(config, context);

  return {
    config,
    nativeValidators,
    cspHeader,
    resourceProxies,
    remotes,
    runtimeAssets,
  };
}

export async function composeConfig(
  context: BuildContext,
): Promise<RsbuildConfig> {
  return (await prepareConfig(context)).config;
}
