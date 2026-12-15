import { parse } from "devalue";
import { mergeRsbuildConfig, type RsbuildConfig } from "@rsbuild/core";
import {
  createApplicationAddressingPlugin,
  createComponentConfig,
  createRuntimeConfigPlugin,
} from "@micro-chef/plugin-rsbuild";
import type { PreviewSettings } from "./settings";

interface ComponentModule {
  configureComponents(
    config: RsbuildConfig,
    root: string,
  ): Promise<RsbuildConfig>;
}

/** Runs in Storybook's Node process, after the framework presets. */
export async function chefRsbuild(
  config: RsbuildConfig,
): Promise<RsbuildConfig> {
  const settings = process.env.CHEF_STORYBOOK_SETTINGS;
  if (!settings) {
    throw new Error(
      "Запустите Storybook через chef storybook или chef storybook-build",
    );
  }
  const {
    mode,
    alias,
    runtimeConfig,
    publicUrl,
    federation,
    modules,
  }: PreviewSettings = parse(settings);
  const { source, plugins } = await createComponentConfig();
  plugins.push(createApplicationAddressingPlugin(publicUrl));
  if (runtimeConfig) {
    plugins.push(createRuntimeConfigPlugin(runtimeConfig, true, new Set()));
  }
  if (federation) {
    const { pluginModuleFederation } =
      await import("@module-federation/rsbuild-plugin");
    // Storybook owns the entry, so the host must initialize shared React asynchronously.
    plugins.push(
      pluginModuleFederation({
        ...federation,
        experiments: { asyncStartup: true },
        manifest: false,
        dts: false,
        dev: false,
      }),
    );
  }
  const development = mode === "development";
  if (development) {
    // Includes forced termination of the Bun parent on Windows.
    process.once("disconnect", () => process.exit(0));
    plugins.push({
      name: "chef:storybook-ready",
      setup(api) {
        api.onAfterStartDevServer(() => {
          process.send?.("chef:storybook:ready");
        });
      },
    });
  } else {
    process.send?.("chef:storybook:ready");
  }
  let preview = mergeRsbuildConfig(config, {
    plugins,
    source,
    ...(alias ? { resolve: { alias } } : {}),
    mode,
    // Lazy compilation can reload the iframe during the first refresh of a federated story.
    ...(development && federation
      ? { tools: { rspack: { lazyCompilation: false } } }
      : {}),
  });
  for (const url of modules) {
    const { configureComponents }: ComponentModule = await import(url);
    preview = await configureComponents(preview, process.cwd());
  }
  return preview;
}
