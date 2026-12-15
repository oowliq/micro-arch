import { createElysiaPlugin } from "@micro-chef/plugin-elysia";
import {
  createRsbuildPlugin,
  type BuildConfig,
} from "@micro-chef/plugin-rsbuild";
import {
  createFederationPlugin,
  federationPluginId,
} from "@micro-chef/plugin-module-federation";
import { resolvePlugins, traceSkip, type Logger } from "@micro-chef/core";
import type {
  ChefConfig,
  ChefConfigValues,
  ChefPreset,
} from "./configuration/types";

export function createDefaultPreset(
  config: Pick<ChefConfig, "federation"> = {},
): ChefPreset {
  const federation = (
    configuration: BuildConfig & Pick<ChefConfigValues, "federation">,
  ) => configuration.federation || {};

  return {
    ...config,
    plugins: [
      createRsbuildPlugin(),
      createElysiaPlugin(),
      createFederationPlugin(federation),
    ],
  };
}

export function resolveProjectPlugins(
  config: ChefConfigValues,
  logger?: Logger,
) {
  const plugins = config.plugins ?? [];

  if (config.federation !== false) {
    return plugins;
  }

  // Disabled plugins must not conceal invalid metadata or duplicate registrations.
  resolvePlugins(plugins);

  const active = plugins.filter((plugin) => plugin.id !== federationPluginId);
  if (active.length !== plugins.length) {
    traceSkip(logger, federationPluginId, "federation: false");
  }
  return active;
}
