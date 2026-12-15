import {
  type BuildConfig,
  type RsbuildConfig,
  componentModulesPoint,
  createMappedConfig,
  mountResourceProxies,
} from "@micro-chef/plugin-rsbuild";
import {
  ChefError,
  type CommandContext,
  type ExtensionExecutor,
} from "@micro-chef/core";
import {
  resolveFederationHost,
  type FederationOptions,
} from "@micro-chef/plugin-module-federation";
import type { StorybookOptions } from "./index";

export interface StorybookConfig extends BuildConfig {
  federation: FederationOptions | false;
}

export type StorybookContext = CommandContext<StorybookConfig> & {
  target?: string;
};

export interface PreviewSettings {
  mode: "development" | "production";
  modules: readonly string[];
  alias?: NonNullable<RsbuildConfig["resolve"]>["alias"];
  runtimeConfig?: BuildConfig["runtimeConfig"];
  publicUrl?: string;
  federation?: ReturnType<typeof resolveFederationHost>["host"];
}

export async function resolveSettings(
  ctx: StorybookContext,
  extensions: ExtensionExecutor,
  options: StorybookOptions,
) {
  const { config, root } = ctx;
  const application = `@${ctx.app.scope}/${ctx.app.name}`;
  if (options.federation && !config.federation) {
    throw new ChefError(
      "Для Storybook с federation: true включите federation в chef.config.ts",
    );
  }
  const dev = ctx.command === "storybook";
  const mode = dev ? "development" : "production";
  const federation =
    options.federation && config.federation
      ? resolveFederationHost({
          application,
          options: config.federation,
          root,
          dev,
          mode,
        })
      : undefined;
  let alias: PreviewSettings["alias"];
  if (config.rsbuild.configure) {
    const draft = await createMappedConfig({
      root,
      config,
      mode,
      command: dev ? "dev" : "build",
    });
    const configured = (await config.rsbuild.configure(draft, ctx)) ?? draft;
    alias = configured.resolve?.alias;
  }

  // Keep backend addresses, headers and server options out of the preview settings.
  const preview: PreviewSettings = {
    mode,
    modules: await extensions.apply(componentModulesPoint, [], undefined),
    alias,
    runtimeConfig: config.runtimeConfig,
    publicUrl: dev ? config.basePath || "/" : (config.server.publicUrl ?? "/"),
    federation: federation?.host,
  };
  return {
    application,
    preview,
    resourceProxies: mountResourceProxies(
      config.basePath,
      federation?.resourceProxies ?? [],
    ),
  };
}
