import type { ArchPlugin, ConfigContext } from "@micro-arch/core";
import type { FederationOptions } from "@micro-arch/plugin-module-federation";
import type { RsbuildOptions } from "@micro-arch/plugin-rsbuild";

/** Project settings accepted by arch.config.ts. Paths are relative to the project root. */
export interface ArchConfig {
  app: { name: string; entry?: string };
  server?: { port?: number; host?: string };
  output?: { dir?: string; assetPrefix?: string };
  federation?: FederationOptions | false;
  plugins?: readonly ArchPlugin[];
  rsbuild?: RsbuildOptions;
}

/** Configuration available to commands after defaults, CLI overrides and path resolution. */
export interface ResolvedArchConfig {
  app: Readonly<{ name: string; entry: string }>;
  server: Readonly<{ port: number; host: string }>;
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
