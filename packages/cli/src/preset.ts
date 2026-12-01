import { createElysiaPlugin } from "@micro-arch/plugin-elysia";
import { createRsbuildPlugin } from "@micro-arch/plugin-rsbuild";
import { createFederationPlugin } from "@micro-arch/plugin-module-federation";
import type { ArchConfig, ArchPreset } from "./configuration/types";

export function createDefaultPreset(
  config: Pick<ArchConfig, "federation"> = {},
): ArchPreset {
  return [
    createRsbuildPlugin(),
    createElysiaPlugin(),
    ...(config.federation === false
      ? []
      : [createFederationPlugin(config.federation ?? {})]),
  ];
}

export function resolveProjectPlugins(config: ArchConfig): ArchPreset {
  return [
    ...(config.preset ?? createDefaultPreset(config)),
    ...(config.plugins ?? []),
  ];
}
