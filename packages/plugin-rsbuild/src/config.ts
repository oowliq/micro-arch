import type {
  BackendProxy,
  RuntimeConfigBindings,
  ServerConfiguration,
  ServerAddress,
  SecurityOptions,
  ResourceProxy,
  RemoteConnection,
} from "@micro-chef/server";
import type { RsbuildConfig, RsbuildPlugin, Rspack } from "@rsbuild/core";
import type { CommandContext, ExtensionExecutor } from "@micro-chef/core";

export interface RsbuildOptions {
  configure?: (
    config: RsbuildConfig,
    context: CommandContext<BuildConfig>,
  ) => undefined | RsbuildConfig | Promise<undefined | RsbuildConfig>;
}

export interface BuildConfig {
  attributes?: Readonly<Record<string, string>>;
  runtimeConfig?: RuntimeConfigBindings;
  security?: SecurityOptions;
  basePath: string;
  backends?: readonly BackendProxy[];
  app: {
    scope: string;
    name: string;
    entry: string;
    attributes?: Readonly<Record<string, string>>;
  };
  server: ServerConfiguration;
  dev: ServerAddress;
  output: { dir: string; assetPrefix: string };
  rsbuild: RsbuildOptions;
}

export interface BuildContext extends CommandContext<BuildConfig> {
  readonly target?: string;
  extensions: ExtensionExecutor;
  overrides: Readonly<Record<string, unknown>>;
}

export type { RsbuildConfig };

export type NativeValidator = (configs: Rspack.Configuration[]) => void;

export interface ContributionContext extends CommandContext<BuildConfig> {
  readonly proxyRemotes: boolean;
  addResourceProxy(proxy: ResourceProxy): void;
  addRemote(remote: RemoteConnection): void;
  protectPlugin(plugin: RsbuildPlugin, validateNative?: NativeValidator): void;
}
