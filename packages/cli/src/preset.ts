import { createRsbuildPlugin } from "@micro-arch/plugin-rsbuild";
import { createFederationPlugin } from "@micro-arch/plugin-module-federation";
import type { Registry } from "@micro-arch/core";
import type { ArchConfig } from "./config.js";
export function createDefaultPreset(
  config: ArchConfig,
  registry: Registry,
  overrides: Readonly<Record<string, unknown>>,
) {
  return [
    createRsbuildPlugin(registry, overrides),
    ...(config.federation === false
      ? []
      : [createFederationPlugin(config.federation ?? {})]),
    ...(config.plugins ?? []),
  ];
}
