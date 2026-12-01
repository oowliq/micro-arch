import type { BackendProxy } from "@micro-arch/server";
import type {
  ServerOptions,
  ServerConfiguration,
} from "@micro-arch/plugin-elysia";
import type { ArchPlugin, ConfigContext } from "@micro-arch/core";
import type { FederationOptions } from "@micro-arch/plugin-module-federation";
import type { RsbuildOptions } from "@micro-arch/plugin-rsbuild";

/** A complete plugin set; project plugins are appended before dependency resolution. */
export type ArchPreset = readonly ArchPlugin[];

/** Project settings accepted by arch.config.ts. Paths are relative to the project root. */
export interface ArchConfig {
  basePath?: string;
  backends?: readonly BackendProxy[];
  app: { scope: string; name: string; entry?: string };
  server?: ServerOptions;
  /** Replaces the entire default plugin set; an empty preset is valid. */
  preset?: ArchPreset;
  output?: { dir?: string; assetPrefix?: string };
  federation?: FederationOptions | false;
  plugins?: readonly ArchPlugin[];
  rsbuild?: RsbuildOptions;
}

/** Configuration available to commands after defaults, CLI overrides and path resolution. */
export interface ResolvedArchConfig {
  basePath: string;
  backends: readonly BackendProxy[];
  app: Readonly<{ scope: string; name: string; entry: string }>;
  server: Readonly<ServerConfiguration>;
  output: Readonly<{ dir: string; assetPrefix: string }>;
  federation: FederationOptions | false;
  rsbuild: RsbuildOptions;
}

export type ArchConfigExport =
  ArchConfig | ((context: ConfigContext) => ArchConfig | Promise<ArchConfig>);

export function defineConfig<Configuration extends ArchConfigExport>(
  configuration: Configuration,
): Configuration {
  return configuration;
}
