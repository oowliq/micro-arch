import { createElysiaPlugin } from "@micro-chef/plugin-elysia";
import {
  createRsbuildPlugin,
  type BuildConfig,
} from "@micro-chef/plugin-rsbuild";
import { createFederationPlugin } from "@micro-chef/plugin-module-federation";
import { resolvePlugins } from "@micro-chef/core";
import type {
  ChefConfig,
  ChefConfigValues,
  ChefPreset,
  ResolvedChefConfig,
} from "./configuration/types";

export function createDefaultPreset(
  config: Pick<ChefConfig, "federation"> = {},
): ChefPreset {
  const federation = (configuration: BuildConfig) => {
    // CLI supplies ResolvedChefConfig; the backend contract intentionally omits MF types.
    return (configuration as ResolvedChefConfig).federation || {};
  };

  return {
    ...config,
    plugins: [
      createRsbuildPlugin(),
      createElysiaPlugin(),
      createFederationPlugin(federation),
    ],
  };
}

export function resolveProjectPlugins(config: ChefConfigValues) {
  const plugins = config.plugins ?? [];

  if (config.federation !== false) {
    return plugins;
  }

  // Disabled plugins must not conceal invalid metadata or duplicate registrations.
  resolvePlugins(plugins);

  return plugins.filter((plugin) => plugin.id !== "chef:federation");
}
