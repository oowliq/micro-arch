import { createElysiaPlugin } from "@micro-chef/plugin-elysia";
import { createRsbuildPlugin } from "@micro-chef/plugin-rsbuild";
import { createFederationPlugin } from "@micro-chef/plugin-module-federation";
import type { ChefConfig, ChefPreset } from "./configuration/types";

export function createDefaultPreset(
  config: Pick<ChefConfig, "federation"> = {},
): ChefPreset {
  return [
    createRsbuildPlugin(),
    createElysiaPlugin(),
    ...(config.federation === false
      ? []
      : [createFederationPlugin(config.federation ?? {})]),
  ];
}

export function resolveProjectPlugins(config: ChefConfig): ChefPreset {
  return [
    ...(config.preset ?? createDefaultPreset(config)),
    ...(config.plugins ?? []),
  ];
}
