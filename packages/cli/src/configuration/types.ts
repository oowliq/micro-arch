import type { BackendProxy } from "@micro-chef/server";
import type {
  ServerOptions,
  ServerConfiguration,
} from "@micro-chef/plugin-elysia";
import type { ChefPlugin, ConfigContext } from "@micro-chef/core";
import type { FederationOptions } from "@micro-chef/plugin-module-federation";
import type { RsbuildOptions } from "@micro-chef/plugin-rsbuild";

/** A complete plugin set; project plugins are appended before dependency resolution. */
export type ChefPreset = readonly ChefPlugin[];

/** Project settings accepted by chef.config.ts. Paths are relative to the project root. */
export interface ChefConfig {
  basePath?: string;
  backends?: readonly BackendProxy[];
  app: { scope: string; name: string; entry?: string };
  server?: ServerOptions;
  /** Replaces the entire default plugin set; an empty preset is valid. */
  preset?: ChefPreset;
  output?: { dir?: string; assetPrefix?: string };
  federation?: FederationOptions | false;
  plugins?: readonly ChefPlugin[];
  rsbuild?: RsbuildOptions;
}

/** Configuration available to commands after defaults, CLI overrides and path resolution. */
export interface ResolvedChefConfig {
  basePath: string;
  backends: readonly BackendProxy[];
  app: Readonly<{ scope: string; name: string; entry: string }>;
  server: Readonly<ServerConfiguration>;
  output: Readonly<{ dir: string; assetPrefix: string }>;
  federation: FederationOptions | false;
  rsbuild: RsbuildOptions;
}

export type ChefConfigExport =
  ChefConfig | ((context: ConfigContext) => ChefConfig | Promise<ChefConfig>);

export function defineConfig<Configuration extends ChefConfigExport>(
  configuration: Configuration,
): Configuration {
  return configuration;
}
