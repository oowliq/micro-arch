import type { RsbuildConfig } from '@rsbuild/core';
import type { CommandContext, Registry } from '@micro-arch/core';
export interface RsbuildOptions {
  configure?: (
    config: RsbuildConfig,
    context: BuildContext,
  ) => void | RsbuildConfig | Promise<void | RsbuildConfig>;
}
export interface BuildConfig {
  app: { name: string; entry: string };
  server: { port: number; host: string };
  output: { dir: string; assetPrefix: string };
  rsbuild: RsbuildOptions;
}
export interface BuildContext extends CommandContext<BuildConfig> {
  registry: Registry;
  overrides: Readonly<Record<string, unknown>>;
}
export type { RsbuildConfig };
