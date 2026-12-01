import { configureHtmlAssets } from "./html-assets.js";
import { createMappedConfig } from "./mapped-config.js";
import type { RsbuildPlugin } from "@rsbuild/core";
import { ArchError } from "@micro-arch/core";
import type { RsbuildConfig, BuildContext, NativeValidator } from "./config.js";
import { rsbuildConfigPoint } from "./extension.js";

async function flattenPlugins(
  plugins: RsbuildConfig["plugins"],
): Promise<RsbuildPlugin[]> {
  const resolvedPlugins: RsbuildPlugin[] = [];
  for (const item of plugins ?? []) {
    const resolvedPlugin = await item;
    if (Array.isArray(resolvedPlugin)) {
      resolvedPlugins.push(...(await flattenPlugins(resolvedPlugin)));
    } else if (resolvedPlugin) {
      resolvedPlugins.push(resolvedPlugin as RsbuildPlugin);
    }
  }
  return resolvedPlugins;
}

export async function prepareConfig(context: BuildContext) {
  const { registry, overrides, ...publicContext } = context;
  const protectedPlugins: RsbuildPlugin[] = [];
  const nativeValidators: NativeValidator[] = [];
  let config = await createMappedConfig(context);
  const mode = config.mode;
  config = await context.registry.apply(rsbuildConfigPoint, config, {
    ...publicContext,
    protectPlugin(plugin, validateNative) {
      protectedPlugins.push(Object.freeze(plugin));
      if (validateNative) {
        nativeValidators.push(validateNative);
      }
    },
  });
  const initialPlugins = await flattenPlugins(config.plugins);
  config.plugins = initialPlugins;
  const configured = await context.config.rsbuild.configure?.(
    config,
    publicContext,
  );
  if (configured) {
    config = configured;
  }
  if (config.root !== context.root) {
    throw new ArchError("rsbuild.configure изменил защищённый root");
  }
  if (config.mode !== mode) {
    throw new ArchError("rsbuild.configure изменил защищённый mode");
  }
  if (config.server?.strictPort !== true) {
    throw new ArchError("rsbuild.configure должен сохранять server.strictPort");
  }
  for (const field of ["port", "host"] as const) {
    if (
      context.overrides[field] !== undefined &&
      config.server?.[field] !== context.overrides[field]
    ) {
      throw new ArchError(`rsbuild.configure изменил параметр CLI ${field}`);
    }
  }
  if (
    context.overrides["out-dir"] !== undefined &&
    (typeof config.output?.distPath === "string"
      ? config.output.distPath
      : config.output?.distPath?.root) !== context.config.output.dir
  ) {
    throw new ArchError("rsbuild.configure изменил параметр CLI out-dir");
  }
  const finalPlugins = await flattenPlugins(config.plugins);
  config.plugins = finalPlugins;
  for (const plugin of protectedPlugins) {
    const matchingPlugins = finalPlugins.filter(
      (resolvedPlugin) => resolvedPlugin.name === plugin.name,
    );
    if (matchingPlugins.length !== 1 || matchingPlugins[0] !== plugin) {
      throw new ArchError(
        `Удалён или продублирован управляемый плагин: ${plugin.name}`,
      );
    }
  }
  configureHtmlAssets(config, context.command);
  return { config, nativeValidators };
}
export async function composeConfig(
  context: BuildContext,
): Promise<RsbuildConfig> {
  return (await prepareConfig(context)).config;
}
