import type {
  RuntimeConfigBindings,
  BackendProxy,
  SecurityOptions,
  ServerAddress,
  ServerOptions,
  ServerConfiguration,
} from "@micro-chef/server";
import type { ChefPlugin, ConfigContext, Logger } from "@micro-chef/core";
import type { FederationOptions } from "@micro-chef/plugin-module-federation";
import type { RsbuildOptions } from "@micro-chef/plugin-rsbuild";

export const chefTargets = ["standalone", "kubernetes"] as const;

export type ChefTarget = (typeof chefTargets)[number];

export interface ChefConfigContext extends Readonly<ConfigContext> {
  readonly target: ChefTarget;
}

/** Values composed before validation; presets or transformers may supply app fields. */
export interface ChefConfigValues {
  attributes?: Record<string, string>;
  runtimeConfig?: RuntimeConfigBindings;
  security?: SecurityOptions;
  basePath?: string;
  backends?: readonly BackendProxy[];
  app?: {
    scope?: string;
    name?: string;
    entry?: string;
    attributes?: Record<string, string>;
  };
  server?: ServerOptions;
  dev?: Partial<ServerAddress>;
  output?: { dir?: string; assetPrefix?: string };
  federation?: FederationOptions | false;
  plugins?: readonly ChefPlugin[];
  rsbuild?: RsbuildOptions;
}

export interface ChefConfigTransformContext extends ChefConfigContext {
  readonly configFile: string;
  readonly signal: AbortSignal;
  readonly logger: Logger;
}

export type ChefConfigTransformer = (
  config: ChefConfigValues,
  context: ChefConfigTransformContext,
) => ChefConfigValues | Promise<ChefConfigValues>;

/** A configuration fragment that may inherit one parent preset. */
export interface ChefPreset extends ChefConfigValues {
  extends?: ChefPreset;
  configTransformers?: readonly ChefConfigTransformer[];
}

/** An explicit preset replaces the implicit standard preset. */
export interface ChefConfig extends ChefConfigValues {
  preset?: ChefPreset;
  configTransformers?: readonly ChefConfigTransformer[];
}

export function definePreset<Preset extends ChefPreset>(
  preset: Preset,
): Preset {
  return preset;
}

/** Configuration available to commands after defaults, CLI overrides and path resolution. */
export interface ResolvedChefConfig {
  attributes?: Readonly<Record<string, string>>;
  runtimeConfig?: RuntimeConfigBindings;
  security: Readonly<SecurityOptions>;
  basePath: string;
  backends: readonly BackendProxy[];
  app: Readonly<{
    scope: string;
    name: string;
    entry: string;
    attributes?: Readonly<Record<string, string>>;
  }>;
  server: Readonly<ServerConfiguration>;
  dev: ServerAddress;
  output: Readonly<{ dir: string; assetPrefix: string }>;
  federation: FederationOptions | false;
  rsbuild: RsbuildOptions;
}

export type ChefConfigExport =
  | ChefConfig
  | ((context: ChefConfigContext) => ChefConfig | Promise<ChefConfig>);

export function defineConfig<Configuration extends ChefConfigExport>(
  configuration: Configuration,
): Configuration {
  return configuration;
}
